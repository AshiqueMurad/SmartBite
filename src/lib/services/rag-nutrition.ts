import { BANGLADESH_FOOD_CATALOG, type FoodItemDefinition, type GroceryCategory } from "./bangladesh-food-db";
import { matchIngredient, singularize } from "./ingredient-matcher";
import { quoteIngredientPortion, type PriceSource } from "./pricing-engine";
import type { PricingSnapshot } from "@/lib/purchase-cost";
import { filterCatalogFoods } from "./catalog-preferences";
import { summarizeMarketCost, type MarketCostCoverage } from "./market-cost";
import { calculateTargets, type UserProfile } from "@/lib/nutrition";
import { reportedNutriScore, unavailableMealAssessment, type MealAssessmentAvailability, type NutriScoreGrade, type ReportedNutriScore } from "@/lib/meal-assessment";
import { expandRetrievalQuery, normalizeLocalizedText } from "@/lib/localized-food";
import { BANGLADESH_DIETARY_GUIDELINES_2025, EVIDENCE_REVIEW_DATE, existingEvidenceMetadata, type EvidenceMetadata } from "@/lib/evidence-metadata";
import { FCTB_SOURCE_URL, foodNutritionProvenance, summarizeCatalogNutrition, type CatalogNutritionProvenance, type CatalogNutritionSummary } from "@/lib/nutrition-provenance";

/**
 * RAG (Retrieval-Augmented Generation) ingredient and dietary-guideline service.
 * 
 * Provides:
 * 1. BM25 retrieval over a curated guideline collection with source metadata.
 * 2. Related Open Food Facts product records, explicitly unconfirmed against the scan.
 * 3. Explicit unavailable states for unvalidated personal metabolic predictions.
 * 4. Detected ingredient matches mapped to local estimated market baskets.
 */

export interface KnowledgeDocument {
  id: string;
  title: string;
  category: "guideline" | "metabolic_telemetry" | "culinary_pivot" | "additives_upf" | "seasonal_produce" | "food_composition";
  keywords: string[];
  content: string;
  actionablePivot: string;
  source: string;
  /** Verified link to the guideline document, or null when no source was verified. */
  sourceUrl: string | null;
  /** "cited" only when sourceUrl backs the claim; everything else is general guidance. */
  evidence: "cited" | "general_guidance";
  metadata?: EvidenceMetadata;
}

export interface RetrievedKnowledgeChunk {
  document: KnowledgeDocument;
  score: number;
}

export interface ExternalFoodFacts {
  productName: string;
  novaGroup?: number; // 1 = unprocessed, 4 = ultra-processed
  nutriscoreGrade?: NutriScoreGrade | null;
  nutriscoreStatus?: ReportedNutriScore["status"];
  productCode?: string | null;
  sourceUrl?: string | null;
  fetchedAt?: string;
  /** A text search cannot establish that this is the photographed product. */
  matchStatus?: "unconfirmed_search_result";
  allergens?: string[];
  additives?: string[];
  source: string;
}

export interface DietaryPivot {
  catalogNutrition?: CatalogNutritionSummary;
  originalDetectedItem: string;
  detectedType: "cooked_meal" | "raw_ingredients" | "restaurant_menu";
  metabolicRiskProfile: {
    glycemicLoad: null;
    glycemicLoadScore: null;
    satietyIndex: null;
    assessmentAvailability: MealAssessmentAvailability;
    novaCategory: number; // 1-4
    novaBasis: "name_based_estimate";
    novaLabel: string;
    flaggedAdditives: string[];
    metabolicObservation: string;
  };
  restaurantPivotRecommendation?: {
    orderSwapText: string;
    diningCustomizations: string[];
  };
  localizedMarketPivot: {
    title: string;
    description: string;
    suggestedIngredients: {
      foodId: string;
      genericName: string;
      genericNameBn: string;
      quantity: number;
      unit: string;
      estPriceBdt: number;
      priceSource?: PriceSource;
      pricing?: PricingSnapshot;
      metabolicRole: string;
      nutritionProvenance?: CatalogNutritionProvenance;
    }[];
    /** Estimated sum of the listed standard ingredient quantities; null when none can be priced. */
    totalEstCostBdt: number | null;
    costCoverage: MarketCostCoverage;
    priceBasis: "standard_ingredient_portions";
    /** Positive savings only for a complete basket and a confirmed comparable restaurant serving. */
    estCostSavingsBdt: number | null;
    savingsBasis: "restaurant_price" | "unavailable";
    /** Ingredients removed by the user's allergy, intolerance, diet or dislike settings. */
    excludedIngredients: { name: string; foodId: string }[];
    /** Ingredients the catalog cannot match exactly, so no price is shown for them. */
    unmatchedIngredients: string[];
  };
  ragEvidence: {
    guidelineTitle: string;
    source: string;
    sourceUrl: string | null;
    evidence: "cited" | "general_guidance";
    summary: string;
    metadata?: EvidenceMetadata;
  }[];
}

// Regional and dietary knowledge base. Only entries with a verified sourceUrl are "cited";
// the rest are labelled general guidance so the UI never presents them as guideline facts.
const CURATED_KNOWLEDGE_DOCUMENTS: KnowledgeDocument[] = [
  {
    id: "bd_balanced_meals_2025", category: "guideline",
    keywords: ["bangladesh", "bangladeshi", "balanced", "variety", "diversity", "meal", "rice", "dal", "vegetables", "fruit", "food", "diet"],
    content: "Bangladesh's 2025 general guidelines advise varied, balanced meals. This supports food-choice discussion, without replacing individual portion or nutrient targets.",
    actionablePivot: "Consider variety among foods permitted by the person's preferences.",
    ...BANGLADESH_DIETARY_GUIDELINES_2025, title: "Bangladesh 2025: Varied, Balanced Meals", evidence: "cited",
  },
  {
    id: "bd_oil_preparation_2025", category: "culinary_pivot",
    keywords: ["bangladesh", "oil", "fat", "fried", "bhuna", "cooking", "preparation", "frying", "tel"],
    content: "The 2025 general guidelines advise limiting high-fat foods and cooking fats, and using appropriate preparation and cooking methods.",
    actionablePivot: "Ask how the dish is prepared and how much oil is used.",
    ...BANGLADESH_DIETARY_GUIDELINES_2025, title: "Bangladesh 2025: Oil and Food Preparation", evidence: "cited",
  },
  {
    id: "bd_salt_sugar_2025", category: "guideline",
    keywords: ["bangladesh", "salt", "sodium", "iodized", "iodine", "condiment", "sugar", "sweet", "drink", "mishti", "lobon"],
    content: "The 2025 general guidance limits salt and condiments, specifies iodized salt, and advises reducing sugars, sweets and sweetened drinks.",
    actionablePivot: "Review salt and sweetening practices; catalogue data cannot verify intake limits.",
    ...BANGLADESH_DIETARY_GUIDELINES_2025, title: "Bangladesh 2025: Salt, Iodization and Sweetened Foods", evidence: "cited",
  },
  {
    id: "bd_food_safety_2025", category: "guideline",
    keywords: ["bangladesh", "safe", "clean", "food", "water", "drink", "hygiene", "preparation", "storage", "pani"],
    content: "Bangladesh's 2025 general guidance emphasizes safe drinking water and clean, safe food and beverages. This app does not assess contamination.",
    actionablePivot: "Check food handling and water safety independently of a photo scan.",
    ...BANGLADESH_DIETARY_GUIDELINES_2025, title: "Bangladesh 2025: Safe Food and Drinking Water", evidence: "cited",
  },
  {
    id: "fctb_food_matching_2013", title: "Bangladesh Food Composition Table: Using the Correct Food Record", category: "food_composition",
    keywords: ["bangladesh", "fctb", "infs", "composition", "database", "raw", "cooked", "edible", "nutrients", "fibre", "carbohydrate"],
    content: "FCTB 2013 reports food-specific values per100g edible portion. Raw and cooked records differ; available carbohydrate excludes fibre. Some fibre entries use a crude-fibre substitute. A guideline citation does not establish a catalogue number.",
    actionablePivot: "Use an identified food record, its preparation state and compatible nutrient definitions; keep untraced values approximate.",
    source: "INFS / CARS, University of Dhaka, Food Composition Table for Bangladesh (2013)", sourceUrl: FCTB_SOURCE_URL, evidence: "cited",
    metadata: { publicationYear: 2013, verifiedAt: EVIDENCE_REVIEW_DATE, verification: "primary_source_reviewed", geography: "Bangladesh", population: "Food-composition reference users", applicationScope: "Food-record matching and nutrient definitions only; this is not a dietary prescription or proof that all catalog numbers were imported.", locator: "Explanatory notes, printed pages xi and xiv" },
  },
  {
    id: "who_free_sugars",
    title: "WHO Guideline on Free Sugars Intake",
    category: "guideline",
    keywords: ["sugar", "sugars", "sweet", "sweets", "sweetened", "drink", "soda", "dessert", "free", "added", "diabetes", "weight"],
    content:
      "WHO recommends keeping free sugars below 10% of daily energy intake, and suggests below 5% for additional benefit. Free sugars include added sugars and sugars in honey, syrups, fruit juices and concentrates; they are not the same as total sugars. A single meal's total sugar cannot establish compliance with this daily guideline.",
    actionablePivot: "Replace sugary drinks and sweets with plain water, unsweetened tea or fresh fruit, and check labels for added sugar.",
    source: "WHO Guideline: sugars intake for adults and children (2015)",
    sourceUrl: "https://www.who.int/publications/i/item/9789241549028",
    evidence: "cited",
  },
  {
    id: "who_fruit_vegetables",
    title: "WHO Healthy Diet: Fruit, Vegetables and Fibre",
    category: "guideline",
    keywords: ["fruit", "fruits", "vegetable", "vegetables", "veg", "salad", "shak", "fibre", "fiber", "greens", "whole", "grain", "legume", "lentil", "dal"],
    content:
      "WHO advises people older than 10 to aim for at least 400 g of fruit and vegetables a day; younger children need age-appropriate amounts. Whole grains, vegetables, fruit and pulses are preferred carbohydrate sources.",
    actionablePivot: "Add a vegetable or fruit portion to each main meal and use lentils or whole grains in place of some refined carbohydrate.",
    source: "WHO Healthy diet fact sheet",
    sourceUrl: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet",
    evidence: "cited",
  },
  {
    id: "icmr_dgi_2024",
    title: "ICMR-NIN Dietary Guidelines for Indians (2024)",
    category: "guideline",
    keywords: ["guideline", "guidelines", "dietary", "icmr", "nin", "salt", "sugar", "oil", "fat", "activity", "indian"],
    content:
      "The 2024 Dietary Guidelines for Indians recommend restricting salt, using oils and fats in moderation, minimising sugar and ultra-processed foods, and doing regular physical activity.",
    actionablePivot: "Follow the ICMR-NIN 2024 guidance: limit added salt, sugar and ultra-processed foods, and use oil in moderation.",
    source: "ICMR-NIN Dietary Guidelines for Indians 2024",
    sourceUrl: "https://nin.res.in/dietaryguidelines/pdfjs/locale/DGI_2024.pdf",
    evidence: "cited",
  },
  {
    id: "upf_nova_additives",
    title: "NOVA Classification: Ultra-Processed Foods",
    category: "additives_upf",
    keywords: ["processed", "ultra", "fast food", "burger", "pizza", "packaged", "instant", "additive", "sugar", "nova", "restaurant"],
    content:
      "In the NOVA classification, ultra-processed foods are industrial formulations made mostly from ingredients rarely used in home cooking, such as additives and certain sugars and fats, and are designed to be very palatable.",
    actionablePivot: "Prefer freshly made home-cooked dishes over packaged or fast food.",
    source: "Monteiro et al. 2019, Public Health Nutrition (NOVA)",
    sourceUrl: "https://www.cambridge.org/core/product/E6D744D714B1FF09D5BCA3E74D53A185",
    evidence: "cited",
  },
  {
    id: "cardiovascular_sodium",
    title: "WHO Sodium and Salt Recommendation",
    category: "metabolic_telemetry",
    keywords: ["hypertension", "bp", "blood", "pressure", "heart", "sodium", "salt", "cardiovascular"],
    content:
      "WHO recommends adults eat less than 5 g of salt (under 2,000 mg sodium) per day, and the 2024 Dietary Guidelines for Indians also advise restricting salt.",
    actionablePivot: "Flavour dishes with garlic, ginger and lemon, and add salt sparingly.",
    source: "WHO Salt reduction fact sheet",
    sourceUrl: "https://www.who.int/en/news-room/fact-sheets/detail/salt-reduction",
    evidence: "cited",
  },
  {
    id: "birdem_diabetes_gl",
    title: "Grain Choices and Glycemic Uncertainty",
    category: "metabolic_telemetry",
    keywords: ["diabetes", "glucose", "insulin", "rice", "blood sugar", "glycemic", "biryani", "roti", "paratha", "atta"],
    content:
      "Grain type, portions and preparation should be confirmed when reviewing a meal. This knowledge base has no validated meal-level glycemic-index or glycemic-load calculation, and a food name does not establish an individual's glucose response.",
    actionablePivot: "Confirm the grain and portion, and review permitted whole-grain choices with the cited dietary sources.",
    source: "General dietary advice (no guideline document verified)",
    sourceUrl: null,
    evidence: "general_guidance",
  },
  {
    id: "icmr_protein_satiety",
    title: "Protein Sources and Meal Planning",
    category: "guideline",
    keywords: ["protein", "muscle", "satiety", "chicken", "eggs", "egg", "rui", "fish", "dal", "lentil", "leucine"],
    content:
      "Consider protein sources that fit the person's food preferences and existing nutrient targets. The estimated protein in a meal does not supply a measured satiety score, nutrient-absorption rate or prediction of hours of fullness.",
    actionablePivot: "Review permitted protein ingredients and portions against the existing protein target.",
    source: "General nutrition guidance",
    sourceUrl: null,
    evidence: "general_guidance",
  },
  {
    id: "seasonal_produce_dhaka",
    title: "Seasonal Local Produce",
    category: "seasonal_produce",
    keywords: ["seasonal", "market", "vegetables", "winter", "summer", "monsoon", "shak", "lau", "potol"],
    content:
      "Seasonal tags are approximate planning context. They do not establish today's local stock, freshness or price.",
    actionablePivot: "Check dated stock and price observations before choosing seasonal produce.",
    source: "General guidance (seasonal availability varies by year)",
    sourceUrl: null,
    evidence: "general_guidance",
  },
  {
    id: "nocturnal_eating_mitigation",
    title: "Evening Hunger and Snacking",
    category: "metabolic_telemetry",
    keywords: ["night", "craving", "late", "snack", "sleep", "hunger", "evening", "biscuit", "bread"],
    content:
      "An evening snack can be discussed using the person's permitted foods, confirmed portions and existing targets. This app cannot predict fullness from the food name.",
    actionablePivot: "Review snack portions and compatible food choices without predicting appetite or hours of fullness.",
    source: "General guidance",
    sourceUrl: null,
    evidence: "general_guidance",
  },
];

export const RAG_KNOWLEDGE_BASE: KnowledgeDocument[] = CURATED_KNOWLEDGE_DOCUMENTS.map(document => ({
  ...document,
  metadata: document.metadata ?? existingEvidenceMetadata(document.id, document.evidence === "cited"),
}));

// ---------------------------------------------------------------------------
// BM25 retrieval with stopword removal. The index is built once when the module loads.
// ---------------------------------------------------------------------------

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have", "in", "is", "it",
  "its", "of", "on", "or", "that", "the", "this", "to", "was", "were", "with", "you", "your", "i",
  "my", "me", "we", "our", "they", "their", "them", "not", "but", "if", "so", "do", "does", "can",
  "will", "than", "then", "into", "over", "about", "more", "most", "some", "any", "each", "also",
  "may", "such", "which", "who", "what", "when", "where", "how", "all", "no", "yes", "up", "down",
  "out", "off", "only", "very", "just", "per", "one", "two", "like", "get", "use",
]);

const BM25_K1 = 1.2;
const BM25_B = 0.75;

export function tokenizeForRetrieval(text: string): string[] {
  return normalizeLocalizedText(text)
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(singularize);
}

interface IndexedDoc {
  doc: KnowledgeDocument;
  termFreq: Map<string, number>;
  length: number;
}

interface Bm25Index {
  docs: IndexedDoc[];
  docFreq: Map<string, number>;
  avgLength: number;
}

function buildBm25Index(docs: KnowledgeDocument[]): Bm25Index {
  const indexed: IndexedDoc[] = docs.map((doc) => {
    // Title is weighted twice and keywords three times; content counts once.
    const tokens = [
      ...tokenizeForRetrieval(doc.title),
      ...tokenizeForRetrieval(doc.title),
      ...doc.keywords.flatMap((k) => [...tokenizeForRetrieval(k), ...tokenizeForRetrieval(k), ...tokenizeForRetrieval(k)]),
      ...tokenizeForRetrieval(doc.content),
    ];
    const termFreq = new Map<string, number>();
    for (const t of tokens) termFreq.set(t, (termFreq.get(t) ?? 0) + 1);
    return { doc, termFreq, length: tokens.length };
  });
  const docFreq = new Map<string, number>();
  for (const d of indexed) for (const term of d.termFreq.keys()) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
  const avgLength = indexed.reduce((a, d) => a + d.length, 0) / Math.max(1, indexed.length);
  return { docs: indexed, docFreq, avgLength };
}

const BM25_INDEX = buildBm25Index(RAG_KNOWLEDGE_BASE);

export function scoreBm25(query: string, index: Bm25Index = BM25_INDEX): { doc: KnowledgeDocument; score: number }[] {
  const queryTerms = [...new Set(tokenizeForRetrieval(expandRetrievalQuery(query)))];
  const N = index.docs.length;
  return index.docs
    .map((d) => {
      let score = 0;
      for (const term of queryTerms) {
        const tf = d.termFreq.get(term);
        if (!tf) continue;
        const df = index.docFreq.get(term) ?? 0;
        const idf = Math.log((N - df + 0.5) / (df + 0.5) + 1);
        const norm = tf + BM25_K1 * (1 - BM25_B + (BM25_B * d.length) / index.avgLength);
        score += idf * ((tf * (BM25_K1 + 1)) / norm);
      }
      return { doc: d.doc, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

/** One serving of an ingredient, in the catalog's standard unit. */
function portionQuantity(food: FoodItemDefinition): number {
  if (food.id.startsWith("eggs_")) return 2;
  if (food.standardUnit === "pcs" || food.standardUnit === "bunch") return 1;
  if (food.standardUnit === "litre") return 0.1;
  if (food.category === "grains") return 0.15;
  if (food.category === "lentils_legumes") return 0.05;
  if (food.category === "protein_fish" || food.category === "protein_poultry_meat") return 0.25;
  return 0.2;
}

function metabolicRoleFor(category: GroceryCategory): string {
  switch (category) {
    case "protein_fish":
    case "protein_poultry_meat":
      return "Protein source";
    case "eggs_dairy":
      return "Complete protein and micronutrients";
    case "grains":
      return "Grain-based carbohydrate source";
    case "lentils_legumes":
      return "Plant protein and soluble fibre";
    case "vegetables":
      return "Fibre and micronutrients with few calories";
    case "fruits":
      return "Natural potassium and fibre";
    default:
      return "Cooking base and flavour";
  }
}

export class RAGNutritionService {
  /**
   * Retrieves the top guideline entries for a query using BM25 with stopword removal.
   * Allergies are not part of the query: they filter foods, not evidence.
   */
  retrieveGuidelines(query: string, condition?: string, topK = 3): RetrievedKnowledgeChunk[] {
    return scoreBm25(`${query} ${condition || ""}`)
      .slice(0, topK)
      .map((r) => ({ document: r.doc, score: r.score }));
  }

  /**
   * Finds a related product record. Its grade belongs to that record, not the scanned meal.
   */
  async queryOpenFoodFacts(term: string): Promise<ExternalFoodFacts | null> {
    try {
      const query = term.trim().slice(0, 200);
      const tokens = (value: string) => value.toLowerCase().split(/[^a-z0-9\u0980-\u09ff]+/).filter(Boolean).map(singularize);
      const queryTokens = tokens(query).filter(word => !["and", "with", "the", "menu", "meal"].includes(word));
      if (!queryTokens.length) return null;
      const cleanTerm = encodeURIComponent(query);
      const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${cleanTerm}&search_simple=1&action=process&json=1&page_size=5&fields=product_name,code,nova_group,nutriscore_grade,allergens_tags,additives_tags`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const data = await res.json();
      const products: Record<string, unknown>[] = Array.isArray(data?.products)
        ? data.products.filter((value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value)) : [];
      const product = products.find(candidate => {
        if (typeof candidate.product_name !== "string" || !candidate.product_name.trim()) return false;
        const words = new Set(tokens(candidate.product_name));
        return queryTokens.every(word => words.has(word));
      });
      if (!product) return null;
      const score = reportedNutriScore(product.nutriscore_grade);
      const productCode = typeof product.code === "string" && /^\d{8,14}$/.test(product.code) ? product.code : null;
      const nova = typeof product.nova_group === "number" ? product.nova_group : Number.NaN;
      return {
        productName: String(product.product_name),
        novaGroup: Number.isInteger(nova) && nova >= 1 && nova <= 4 ? nova : undefined,
        nutriscoreGrade: score.grade,
        nutriscoreStatus: score.status,
        productCode,
        sourceUrl: productCode ? `https://world.openfoodfacts.org/product/${productCode}` : null,
        fetchedAt: new Date().toISOString(),
        matchStatus: "unconfirmed_search_result",
        allergens: Array.isArray(product.allergens_tags) ? product.allergens_tags.filter((value): value is string => typeof value === "string") : [],
        additives: Array.isArray(product.additives_tags) ? product.additives_tags.filter((value): value is string => typeof value === "string") : [],
        source: "Open Food Facts community product record",
      };
    } catch {
      return null;
    }
  }

  /**
   * Builds an intelligent, localized Dietary Pivot & Metabolic Report
   * from any visual scan (cooked meal, raw ingredients, or restaurant menu).
   */
  generateDietaryPivot(params: {
    mealName: string;
    ingredients: string[];
    userGoal?: string;
    metabolicCondition?: string;
    isMenuScan?: boolean;
    allergies?: string[];
    intolerances?: string[];
    dietaryRestrictions?: string[];
    dislikedFoods?: string[];
    /** Current validated profile; its existing target policy is preserved in coaching. */
    profile?: UserProfile | null;
    /** Real menu price for the dish, if known. Savings are only computed when this is given. */
    restaurantPriceBdt?: number;
    /** Explicit confirmation that the restaurant price covers these same ingredient portions. */
    restaurantServingComparable?: boolean;
  }): DietaryPivot {
    const {
      mealName = "Meal",
      ingredients = [],
      userGoal = "",
      metabolicCondition = "",
      isMenuScan = false,
      allergies = [],
      intolerances = [],
      dietaryRestrictions = [],
      dislikedFoods = [],
      profile = null,
      restaurantPriceBdt,
      restaurantServingComparable = false,
    } = params || {};
    const safeMealName = String(mealName || "Meal").trim();
    const safeIngredients = Array.isArray(ingredients) ? ingredients : [];
    const nameLower = safeMealName.toLowerCase();
    const allText = `${nameLower} ${safeIngredients.join(" ").toLowerCase()}`;

    // 1. Retrieve clinical RAG knowledge
    const retrieved = this.retrieveGuidelines(allText, `${userGoal} ${metabolicCondition}`);

    // Legacy processing labels are name-based estimates, not a verified product classification.
    const isHighCarbRefined =
      allText.includes("biryani") ||
      allText.includes("naan") ||
      allText.includes("paratha") ||
      allText.includes("burger") ||
      allText.includes("pizza") ||
      allText.includes("pasta") ||
      allText.includes("sugar") ||
      allText.includes("dessert");

    // NOVA Category. Only clear ultra-processed markers (fast food, packaged or instant
    // products) make a dish NOVA 4. A home-cooked bhuna or curry is classified by its ingredients.
    const isUltraProcessed =
      /(fast food|burger|pizza|nugget|sausage|hot dog|chips|instant|noodle|soft drink|packaged|frozen)/.test(allText);

    let novaCategory = 1;
    let novaLabel = "Possible NOVA 1 — name-based estimate; confirm ingredients and processing";
    const flaggedAdditives: string[] = [];

    if (isUltraProcessed) {
      novaCategory = 4;
      novaLabel = "Possible NOVA 4 — name-based estimate; confirm the product ingredient list";
    } else if (isHighCarbRefined) {
      novaCategory = 3;
      novaLabel = "Possible NOVA 3 — name-based estimate; confirm ingredients and processing";
    }

    // 4. Localized market pivot: a basket built from the detected ingredients, filtered by the
    // user's allergies, intolerances, diet and dislikes, and priced from the catalog.
    const allowedIds = new Set(
      filterCatalogFoods(allergies, intolerances, dietaryRestrictions, dislikedFoods)
        .map((f) => f.id)
    );
    const sourceNames = safeIngredients.length ? safeIngredients : [safeMealName];
    const seenIds = new Set<string>();
    const unmatchedIngredients: string[] = [];
    const excludedIngredients: { name: string; foodId: string }[] = [];
    const marketPivotIngredients: DietaryPivot["localizedMarketPivot"]["suggestedIngredients"] = [];

    for (const raw of sourceNames) {
      const food = matchIngredient(raw);
      if (!food) {
        unmatchedIngredients.push(raw);
        continue;
      }
      if (seenIds.has(food.id)) continue;
      seenIds.add(food.id);
      if (!allowedIds.has(food.id)) {
        excludedIngredients.push({ name: raw, foodId: food.id });
        continue;
      }
      const quantity = portionQuantity(food);
      const quote = quoteIngredientPortion(food, quantity);
      if (!Number.isFinite(quote.itemTotal) || quote.itemTotal <= 0) {
        unmatchedIngredients.push(raw);
        continue;
      }
      marketPivotIngredients.push({
        foodId: food.id,
        genericName: food.genericName,
        genericNameBn: food.genericNameBn,
        quantity,
        unit: food.standardUnit,
        estPriceBdt: quote.itemTotal,
        priceSource: quote.priceSource,
        pricing: quote.pricing,
        metabolicRole: metabolicRoleFor(food.category),
        nutritionProvenance: foodNutritionProvenance(food),
      });
    }

    const marketCost = summarizeMarketCost({
      items: marketPivotIngredients,
      unmatchedCount: unmatchedIngredients.length,
      excludedCount: excludedIngredients.length,
      restaurantPriceBdt,
      restaurantServingComparable,
    });

    // These are filtered matches for this particular meal, not a fixed list of supposedly
    // healthier substitutes. Do not infer an individual's glucose response from a food name.
    const eligibleNames = marketPivotIngredients.map((item) => item.genericName);
    const choices = eligibleNames.join(", ");
    const targets = profile ? calculateTargets(profile) : null;
    const metabolicObservation = eligibleNames.length
      ? `For ${safeMealName}, the catalog matches that fit your saved food preferences are ${choices}. Ingredient amounts and preparation still need confirmation; a photo does not measure your individual metabolic response.`
      : `No eligible catalog ingredients could be confirmed for ${safeMealName}. Review the detected ingredients and your food preferences before choosing an alternative.`;
    const diningCustomizations: string[] = [];
    if (eligibleNames.length) {
      diningCustomizations.push(`Confirm the portions of ${choices}; the listed market quantities are standard estimates.`);
    }
    if (excludedIngredients.length) {
      diningCustomizations.push(`${excludedIngredients.length} detected ingredient(s) were excluded by your saved food preferences. Check sauces and garnishes for the same restrictions.`);
    }
    if (unmatchedIngredients.length) {
      diningCustomizations.push(`${unmatchedIngredients.length} ingredient(s) could not be matched or priced. Clarify them before treating this as a complete meal plan.`);
    }
    if (targets) {
      diningCustomizations.push(`Keep your current daily targets of ${targets.dailyCalories} kcal and ${targets.protein} g protein; this ingredient basket does not replace them.`);
    }
    if (!diningCustomizations.length) {
      diningCustomizations.push("Confirm the ingredient names and portions before requesting another recommendation.");
    }
    const restaurantPivotRecommendation = {
      orderSwapText: eligibleNames.length
        ? isMenuScan
          ? `Ask whether this dish can be prepared with the eligible matches: ${choices}. Confirm the remaining ingredients before ordering.`
          : `Plan this meal using the eligible local matches: ${choices}. Confirm portions and any unrecognized ingredients before recreating it.`
        : "No replacement ingredients are confirmed for this meal. Review the scan and food preferences before choosing a substitute.",
      diningCustomizations: diningCustomizations.slice(0, 3),
    };

    return {
      catalogNutrition: summarizeCatalogNutrition(marketPivotIngredients, BANGLADESH_FOOD_CATALOG),
      originalDetectedItem: mealName,
      detectedType: isMenuScan ? "restaurant_menu" : ingredients.length > 2 ? "raw_ingredients" : "cooked_meal",
      metabolicRiskProfile: {
        glycemicLoad: null,
        glycemicLoadScore: null,
        satietyIndex: null,
        assessmentAvailability: unavailableMealAssessment(),
        novaCategory,
        novaBasis: "name_based_estimate",
        novaLabel,
        flaggedAdditives,
        metabolicObservation,
      },
      restaurantPivotRecommendation,
      localizedMarketPivot: {
        title: "Estimated ingredient basket (Dhaka market)",
        description: `Estimated local ingredient basket for ${safeMealName}, using standard quantities.`,
        suggestedIngredients: marketPivotIngredients,
        ...marketCost,
        priceBasis: "standard_ingredient_portions",
        excludedIngredients,
        unmatchedIngredients,
      },
      ragEvidence: retrieved.map((r) => ({
        guidelineTitle: r.document.title,
        source: r.document.source,
        sourceUrl: r.document.sourceUrl,
        evidence: r.document.evidence,
        summary: r.document.content,
        metadata: r.document.metadata,
      })),
    };
  }
}

export const ragNutritionService = new RAGNutritionService();

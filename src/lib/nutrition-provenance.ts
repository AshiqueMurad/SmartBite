/** Curated source records are independent of callers' saved or generated provenance claims. */
export const CATALOG_NUTRITION_REVIEW_DATE = "2026-11-30"; // Bangladesh local date, not a food sampling date.
export const FCTB_SOURCE_URL = "https://www.fao.org/fileadmin/templates/food_composition/documents/FCT_10_2_14_final_version.pdf";

interface CatalogFoodValues {
  id: string;
  genericName: string;
  caloriesPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  fiberPer100g: number;
  edibleYield: number;
}

export interface FoodCompositionReference {
  foodId: string;
  foodCode: string;
  foodName: string;
  foodNameBn: string;
  printedPage: number;
  pdfPage: number;
  state: "raw_dried" | "raw_ripe";
  energyKcal: number;
  proteinG: number;
  fatG: number;
  availableCarbohydrateG: number;
  totalDietaryFibreG: number;
  edibleFraction: number;
}

/**
 * Source: FCTB 2013, printed pp17 and78; page numbers below are one-based.
 * All amounts are per100g edible portion (p xi). These rows have total dietary fibre,
 * not the bracketed crude-fibre substitute. Energy is the table's calculated value.
 * p xiv defines available carbohydrate by difference excluding fibre; our derived
 * carbohydrate including fibre adds FIBTG. No source for any other catalog row is implied.
 */
export const FCTB_REFERENCE_RECORDS: readonly FoodCompositionReference[] = [
  { foodId: "dal_masoor", foodCode: "02_0008", foodName: "Lentil, dried, raw", foodNameBn: "Mosur dal", printedPage: 17, pdfPage: 42, state: "raw_dried", energyKcal: 317, proteinG: 27.7, fatG: 0.8, availableCarbohydrateG: 43.2, totalDietaryFibreG: 13.2, edibleFraction: 1 },
  { foodId: "fruit_papaya_pepe", foodCode: "08_0035", foodName: "Papaya, ripe, raw", foodNameBn: "Pepe, paka", printedPage: 78, pdfPage: 103, state: "raw_ripe", energyKcal: 33, proteinG: 0.6, fatG: 0.1, availableCarbohydrateG: 6.5, totalDietaryFibreG: 1.7, edibleFraction: 0.75 },
  { foodId: "watermelon_tormuj", foodCode: "08_0042", foodName: "Watermelon, ripe, raw", foodNameBn: "Tarmuz, lal, paka", printedPage: 78, pdfPage: 103, state: "raw_ripe", energyKcal: 22, proteinG: 0.5, fatG: 0.2, availableCarbohydrateG: 4.4, totalDietaryFibreG: 0.4, edibleFraction: 0.78 },
];

export interface CatalogNutritionProvenance {
  status: "reference_table" | "approximate_untraced";
  basis: "per_100g_edible_portion";
  source: {
    title: string;
    publisher: string;
    publicationYear: number;
    sourceUrl: string;
    record: FoodCompositionReference;
  } | null;
  /** Review of the transcription, not observation of the user's food or retailer batch. */
  valuesVerifiedAt: string | null;
  provenanceReviewedAt: string;
  carbohydrateDefinition: "available_plus_total_dietary_fibre" | "unspecified";
  fibreDefinition: "total_dietary_fibre" | "unspecified";
  derivation: string | null;
  limitations: string[];
}

export interface CatalogNutritionSummary {
  status: "reference" | "mixed" | "approximate" | "unavailable";
  catalogFoodCount: number;
  catalogReferenceFoodCount: number;
  foodCount: number;
  referenceFoodCount: number;
  approximateFoodCount: number;
  unknownFoodCount: number;
  items: { foodId: string; name: string; provenance: CatalogNutritionProvenance | null }[];
  notes: string[];
}

function referenceValues(record: FoodCompositionReference) {
  return {
    caloriesPer100g: record.energyKcal,
    proteinPer100g: record.proteinG,
    fatPer100g: record.fatG,
    carbsPer100g: Number((record.availableCarbohydrateG + record.totalDietaryFibreG).toFixed(1)),
    fiberPer100g: record.totalDietaryFibreG,
    edibleYield: record.edibleFraction,
  };
}

/** Exact source/value correspondence is checked; a caller cannot claim a source via metadata. */
export function foodNutritionProvenance(food: CatalogFoodValues): CatalogNutritionProvenance {
  const record = FCTB_REFERENCE_RECORDS.find(entry => entry.foodId === food.id);
  const values = record ? referenceValues(record) : null;
  const matches = values && Object.entries(values).every(([key, value]) => food[key as keyof typeof values] === value);
  if (record && matches) {
    return {
      status: "reference_table", basis: "per_100g_edible_portion",
      source: { title: "Food Composition Table for Bangladesh, first edition", publisher: "INFS / CARS, University of Dhaka", publicationYear: 2013, sourceUrl: `${FCTB_SOURCE_URL}#page=${record.pdfPage}`, record: { ...record } },
      valuesVerifiedAt: CATALOG_NUTRITION_REVIEW_DATE, provenanceReviewedAt: CATALOG_NUTRITION_REVIEW_DATE,
      carbohydrateDefinition: "available_plus_total_dietary_fibre", fibreDefinition: "total_dietary_fibre",
      derivation: "Carbohydrate including fibre = published available carbohydrate + total dietary fibre. Energy remains the table's published calculated kcal value.",
      limitations: [
        "Published generic-food reference means, not a measurement of a purchased batch or a clinical validation.",
        record.state === "raw_dried" ? "Applies to raw dried lentils; cooked dal and recipes require different weights and composition." : "Applies to raw ripe fruit; variety, ripeness and edible yield can differ.",
      ],
    };
  }
  return {
    status: "approximate_untraced", basis: "per_100g_edible_portion", source: null,
    valuesVerifiedAt: null, provenanceReviewedAt: CATALOG_NUTRITION_REVIEW_DATE,
    carbohydrateDefinition: "unspecified", fibreDefinition: "unspecified", derivation: null,
    limitations: ["Approximate catalog values and edible-yield assumptions. No verified food-composition record establishes these numbers; they must not be attributed to FCTB, USDA or clinical measurement."],
  };
}

/** Only this bounded, reviewed reference set changes existing nutrient values. */
export function applyCatalogNutritionReference<T extends CatalogFoodValues>(food: T): T & { nutritionProvenance: CatalogNutritionProvenance } {
  const record = FCTB_REFERENCE_RECORDS.find(entry => entry.foodId === food.id);
  const updated = record ? { ...food, ...referenceValues(record) } : { ...food };
  return { ...updated, nutritionProvenance: foodNutritionProvenance(updated) };
}

/** Bounded model-prose guard: source metadata cannot authorize fabricated lab/clinical claims. */
export function hasUnsupportedCatalogClaim(text: string, foods: readonly CatalogFoodValues[]): boolean {
  const normalized = text.normalize("NFKC").toLowerCase().replace(/[-_]+/g, " ");
  if (/\b(?:clinically (?:validated|verified|proven)|lab(?:oratory)? (?:tested|verified|validated)|measured nutrient|clinically accurate)\b|ক্লিনিক্যালি (?:যাচাই|প্রমাণ)|পরীক্ষাগারে (?:যাচাই|পরীক্ষিত)/.test(normalized)) return true;
  if (/\busda\b|ইউএসডিএ/.test(normalized)) return true; // No catalog row is traced to USDA.
  const citesFctb = /\bfctb\b|\binfs\b|food composition table (?:for|of) bangladesh|এফসিটিবি|ইনফস/.test(normalized);
  return citesFctb && (foods.length === 0 || foods.some(food => foodNutritionProvenance(food).status !== "reference_table")
    || /\b(?:entire|whole|full|all) catalog\b|সব খাবার|সম্পূর্ণ ক্যাটালগ/.test(normalized));
}

/** Rebuild from canonical catalog values, never from a saved list's claimed provenance. */
export function summarizeCatalogNutrition(
  items: readonly { foodId: string; quantity?: number }[],
  catalog: readonly CatalogFoodValues[]
): CatalogNutritionSummary {
  const map = new Map(catalog.map(food => [food.id, food]));
  const ids = [...new Set(items.filter(item => item.quantity === undefined || (Number.isFinite(item.quantity) && item.quantity > 0)).map(item => item.foodId))];
  const rows = ids.map(foodId => {
    const food = map.get(foodId);
    return { foodId, name: food?.genericName ?? foodId, provenance: food ? foodNutritionProvenance(food) : null };
  });
  const referenceFoodCount = rows.filter(item => item.provenance?.status === "reference_table").length;
  const approximateFoodCount = rows.filter(item => item.provenance?.status === "approximate_untraced").length;
  const unknownFoodCount = rows.filter(item => !item.provenance).length;
  return {
    status: !rows.length ? "unavailable" : referenceFoodCount === rows.length ? "reference" : referenceFoodCount > 0 ? "mixed" : approximateFoodCount > 0 ? "approximate" : "unavailable",
    catalogFoodCount: catalog.length, catalogReferenceFoodCount: catalog.filter(food => foodNutritionProvenance(food).status === "reference_table").length,
    foodCount: rows.length, referenceFoodCount, approximateFoodCount, unknownFoodCount, items: rows,
    notes: [
      "Guideline citations support dietary guidance; they do not verify catalog nutrient numbers.",
      "Basket totals remain estimates. Edible yields, unit-to-weight assumptions and cooking changes can affect actual intake.",
      ...(approximateFoodCount ? ["The carbohydrate and fibre definitions of untraced rows are not established; mixed-basket totals are approximate."] : []),
    ],
  };
}

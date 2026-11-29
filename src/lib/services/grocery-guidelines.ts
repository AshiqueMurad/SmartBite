import { BANGLADESH_FOOD_CATALOG, type FoodItemDefinition } from "./bangladesh-food-db";
import type { RetrievedKnowledgeChunk } from "./rag-nutrition";
import type { EvidenceMetadata } from "@/lib/evidence-metadata";

export interface GuidelineEvidence {
  id: string;
  title: string;
  source: string;
  sourceUrl: string | null;
  evidence: "cited" | "general_guidance";
  /** The exact curated passage supplied to the planner, not a generated paraphrase. */
  summary: string;
  score: number;
  metadata?: EvidenceMetadata;
}

export interface GuidelineCheck {
  ruleId: string;
  label: string;
  status: "met" | "unmet" | "not_applicable" | "unsupported";
  sourceIds: string[];
  details: string;
  matchedFoodIds: string[];
  /** Options left after the user's food restrictions and known stock exclusions. */
  eligibleFoodIds: string[];
}

export interface GuidelineSupport {
  scope: "qualitative_food_selection";
  status: "met" | "partial" | "unavailable";
  summary: string;
  evidence: GuidelineEvidence[];
  checks: GuidelineCheck[];
}

interface FoodSelectionRule {
  ruleId: string;
  label: string;
  matches: (food: FoodItemDefinition) => boolean;
}

// These inclusion preferences implement only the food-group/whole-grain statements in
// who_fruit_vegetables. They are not a diet prescription or numerical nutrient limits.
const WHO_FOOD_SELECTION_RULES: FoodSelectionRule[] = [
  {
    ruleId: "vegetable_variety",
    label: "Include a non-starchy vegetable option",
    matches: (food) => food.category === "vegetables"
      && !["veg_alu_potato", "sweet_corn_bhutta"].includes(food.id),
  },
  {
    ruleId: "fruit_variety",
    label: "Include a fruit option",
    matches: (food) => food.category === "fruits",
  },
  {
    ruleId: "whole_grain_choice",
    label: "Include a whole-grain staple",
    matches: (food) => ["rice_red_coarse", "atta_whole_wheat", "oats_rolled"].includes(food.id),
  },
  {
    ruleId: "legume_variety",
    label: "Include a legume option",
    matches: (food) => food.category === "lentils_legumes",
  },
];

const FOOD_NAMES = new Map(BANGLADESH_FOOD_CATALOG.map((food) => [food.id, food.genericName]));
const FOOD_CATEGORIES = new Map(BANGLADESH_FOOD_CATALOG.map((food) => [food.id, food.category]));

/** Map only retrieved, cited evidence to checks that the current food catalogue can support. */
export function prepareGroceryGuidelines(
  retrieved: readonly RetrievedKnowledgeChunk[],
  eligibleFoods: readonly FoodItemDefinition[]
): GuidelineSupport {
  const seen = new Set<string>();
  const evidence: GuidelineEvidence[] = [];
  for (const { document, score } of retrieved) {
    if (seen.has(document.id)) continue;
    seen.add(document.id);
    evidence.push({
      id: document.id,
      title: document.title,
      source: document.source,
      sourceUrl: document.sourceUrl,
      evidence: document.evidence,
      summary: document.content,
      score,
      metadata: document.metadata,
    });
  }
  const citedIds = new Set(evidence
    .filter((entry) => entry.evidence === "cited" && Boolean(entry.sourceUrl?.startsWith("https://")))
    .map((entry) => entry.id));
  const checks: GuidelineCheck[] = [];

  if (citedIds.has("bd_balanced_meals_2025")) {
    const candidates = eligibleFoods.filter(food => food.category !== "pantry_essentials");
    const possible = new Set(candidates.map(food => food.category)).size >= 2;
    checks.push({
      ruleId: "bd_food_group_variety", label: "Food-group variety (Bangladesh guidance)",
      status: possible ? "unmet" : "not_applicable", sourceIds: ["bd_balanced_meals_2025"],
      details: possible
        ? "Planning proxy: more than one eligible food group. The national guidance recommends variety; this app's count is not an official serving threshold."
        : "Fewer than two eligible food groups remain; this planning preference cannot be applied.",
      matchedFoodIds: [], eligibleFoodIds: possible ? candidates.map(food => food.id) : [],
    });
  }

  if (citedIds.has("who_fruit_vegetables")) {
    for (const rule of WHO_FOOD_SELECTION_RULES) {
      const eligibleFoodIds = eligibleFoods.filter(rule.matches).map((food) => food.id);
      checks.push({
        ruleId: rule.ruleId,
        label: rule.label,
        status: eligibleFoodIds.length ? "unmet" : "not_applicable",
        sourceIds: ["who_fruit_vegetables"],
        details: eligibleFoodIds.length
          ? "No eligible option is currently included."
          : "No matching foods remain after allergy, diet, dislike and stock exclusions; this preference was not applied.",
        matchedFoodIds: [],
        eligibleFoodIds,
      });
    }
  }

  const unsupported = (ruleId: string, label: string, sourceIds: string[], details: string) => {
    if (!sourceIds.length) return;
    checks.push({ ruleId, label, status: "unsupported", sourceIds, details, matchedFoodIds: [], eligibleFoodIds: [] });
  };
  const citedAmong = (...ids: string[]) => ids.filter((id) => citedIds.has(id));
  unsupported(
    "daily_diet_adequacy", "Daily serving and nutrient adequacy",
    citedAmong("who_fruit_vegetables", "bd_balanced_meals_2025"),
    "Food-group inclusion is checked, but age-specific serving amounts, micronutrient adequacy, cooking changes and actual daily intake are not assessed."
  );
  unsupported(
    "sodium_limit", "Sodium limits",
    citedAmong("cardiovascular_sodium", "icmr_dgi_2024", "bd_salt_sugar_2025"),
    "The grocery catalogue has no sodium measurements or recipe salt amounts, so a low-sodium limit cannot be verified."
  );
  unsupported(
    "free_sugar_limit", "Free-sugar limits",
    citedAmong("who_free_sugars", "icmr_dgi_2024", "bd_salt_sugar_2025"),
    "The grocery catalogue does not distinguish free sugars from total sugars, so a free-sugar limit cannot be verified."
  );
  unsupported(
    "iodized_salt", "Iodized salt verification", citedAmong("bd_salt_sugar_2025"),
    "The catalogue has no confirmed salt-label iodine information; iodization is not inferred from a product name."
  );
  unsupported(
    "recipe_oil", "Recipe oil and preparation", citedAmong("bd_oil_preparation_2025"),
    "Basket quantities do not establish oil absorbed during cooking or the final recipe's preparation."
  );
  unsupported(
    "food_safety", "Food and drinking-water safety", citedAmong("bd_food_safety_2025"),
    "Photos, stock checks and grocery lists do not verify contamination, storage conditions or safe drinking water."
  );
  unsupported(
    "processing_level", "Processing and additives",
    citedAmong("upf_nova_additives", "icmr_dgi_2024"),
    "Product ingredients, additives and processing records are unavailable; processing classifications are not inferred from a food name."
  );
  unsupported(
    "glycemic_response", "Personal glycemic response",
    evidence.filter((entry) => entry.id === "birdem_diabetes_gl").map((entry) => entry.id),
    "The retrieved glycemic note is general guidance. The catalogue cannot verify a glycemic index, load or an individual's glucose response."
  );

  return refreshGuidelineSupport({
    scope: "qualitative_food_selection",
    status: "unavailable",
    summary: "",
    evidence,
    checks,
  }, []);
}

/** Only supported, applicable food preferences participate in optimization. */
export function guidelineFoodGroups(report: GuidelineSupport): Set<string>[] {
  return report.checks
    .filter((check) => check.status === "met" || check.status === "unmet")
    .map((check) => new Set(check.eligibleFoodIds));
}

/** Revalidate the actual final basket, including subsequent quantity/removal edits in the UI. */
export function refreshGuidelineSupport(
  report: GuidelineSupport,
  items: readonly { foodId: string; quantity: number }[]
): GuidelineSupport {
  const present = new Set(items
    .filter((item) => Number.isFinite(item.quantity) && item.quantity > 0)
    .map((item) => item.foodId));
  const checks = report.checks.map((check): GuidelineCheck => {
    if (check.status === "not_applicable" || check.status === "unsupported") return check;
    const matchedFoodIds = check.eligibleFoodIds.filter((id) => present.has(id));
    const isVarietyCheck = check.ruleId === "bd_food_group_variety";
    const met = isVarietyCheck
      ? new Set(matchedFoodIds.map(id => FOOD_CATEGORIES.get(id)).filter(Boolean)).size >= 2
      : matchedFoodIds.length > 0;
    return {
      ...check,
      status: met ? "met" : "unmet",
      matchedFoodIds,
      details: met
        ? `Included: ${matchedFoodIds.map((id) => FOOD_NAMES.get(id) || id).join(", ")}. ${isVarietyCheck ? "The more-than-one-group check is this app's planning proxy, not an official serving threshold. " : ""}This checks food-group presence, not adequate serving amounts or clinical suitability.`
        : isVarietyCheck ? "Fewer than two eligible food groups are included. This is a qualitative planning proxy for variety, not a clinical adequacy assessment."
        : "No eligible option is included in this basket. Profile targets, budget, food restrictions and selected ingredients take priority over this preference.",
    };
  });
  const supported = checks.filter((check) => check.status === "met" || check.status === "unmet");
  const met = supported.filter((check) => check.status === "met").length;
  const status = supported.length === 0 ? "unavailable" : met === supported.length ? "met" : "partial";
  const summary = supported.length === 0
    ? "No applicable source-backed food-selection checks are available for this basket."
    : `${met} of ${supported.length} supported food-selection checks are met. This is a qualitative basket review, not full dietary or clinical guideline compliance.`;
  return { ...report, checks, status, summary };
}

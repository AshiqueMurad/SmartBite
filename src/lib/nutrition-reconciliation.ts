import { assessFoodMatch, cleanIngredientQuery, ingredientFoodState, ingredientNutritionQuery, type FoodState } from "./nutrition-identity";
import { normalizeLocalizedQuantity } from "./localized-food";
import type { SourcedFood } from "./nutrition-types";

export const MEAL_NUTRIENTS = ["kcal", "protein", "carbs", "fat", "fiber", "sugar"] as const;
export type MealNutrient = typeof MEAL_NUTRIENTS[number];
export type NutritionBasis = "database" | "mixed" | "model_estimate" | "unknown";

export interface NutritionIngredientInput {
  name: string;
  quantity?: string;
  estimatedGrams?: unknown;
  foodState?: unknown;
  calories?: unknown;
  protein?: unknown;
  carbs?: unknown;
  fat?: unknown;
  fiber?: unknown;
  sugar?: unknown;
}

export interface CalculatedNutrient {
  value: number | null;
  basis: NutritionBasis;
  databaseIngredientCount: number;
  /** A subtotal is evidence about identified components, never an entire meal total. */
  databaseSubtotal: number | null;
}

export interface IngredientNutritionCalculation {
  name: string;
  massGrams: number | null;
  massBasis: "model_estimate" | "unknown";
  massSource: "model_grams" | "quantity_text" | "unavailable";
  foodState: FoodState;
  matchStatus: "matched" | "unmatched" | "ambiguous_identity" | "incompatible_state" | "unknown_state" | "unknown_basis" | "unverified_product" | "missing_mass" | "menu";
  sourceRef?: string;
  source?: string;
  sourceUrl?: string;
  fetchedAt?: string;
  matchedName?: string;
  reason?: string;
  nutrients: Record<MealNutrient, { value: number | null; basis: "database" | "model_estimate" | "unknown" }>;
}

export interface NutritionCalculation {
  status: "database" | "partial" | "model_estimate" | "unknown";
  scope: "identified_ingredients";
  canLog: boolean;
  ingredientCount: number;
  databaseIngredientCount: number;
  nutrients: Record<MealNutrient, CalculatedNutrient>;
  ingredients: IngredientNutritionCalculation[];
  notes: string[];
}

export function finiteNutrient(value: unknown): number | null {
  // Matches the finite nonnegative numeric range accepted by account-data's diary schema.
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100000 ? value : null;
}

function rounded(value: number): number { return Number(value.toFixed(1)); }

/** Does not convert cups, pieces, ml, ranges, or whole-meal mass to ingredient grams. */
export function photoIngredientMass(ingredient: NutritionIngredientInput): Pick<IngredientNutritionCalculation, "massGrams" | "massBasis" | "massSource"> {
  const unknown = { massGrams: null, massBasis: "unknown", massSource: "unavailable" } as const;
  const text = normalizeLocalizedQuantity(ingredient.quantity ?? "");
  // Reject ranges/multiple masses instead of silently using one endpoint or a per-piece weight.
  const hasRange = /\d\s*(?:[-–—]|to)\s*\d/i.test(text);
  const matches = [...text.matchAll(/(?<![\d.])((?:\d+(?:\.\d+)?|\.\d+))\s*(kg|kilograms?|g|gm|grams?)\b/gi)];
  if (hasRange || matches.length > 1 || /\d\s*[,।٫·]\s*\d|\d\s*[ex×]\s*[+\-]?\d|\b(each|per|x|times|under|over)\b|less than|more than|at least|up to|[×/<>]|[-−]\s*\d+(?:\.\d+)?\s*(?:kg|g|gm|grams?)\b/i.test(text)) return unknown;
  const explicit = finiteNutrient(ingredient.estimatedGrams);
  const fromText = matches.length === 1 ? Number(matches[0][1]) * (/^k/i.test(matches[0][2]) ? 1000 : 1) : null;
  // Processing limit for one photographed ingredient, not a dietary recommendation.
  const maximumSupportedGrams = 10000;
  if (explicit !== null && explicit > 0 && explicit <= maximumSupportedGrams) {
    // Disagreeing representations are not a basis for a precise-looking database calculation.
    if (fromText !== null && Math.abs(explicit - fromText) > 0.1) return unknown;
    return { massGrams: explicit, massBasis: "model_estimate", massSource: "model_grams" };
  }
  if (ingredient.estimatedGrams !== undefined && ingredient.estimatedGrams !== null && (explicit === null || explicit <= 0 || explicit > maximumSupportedGrams)) return unknown;
  if (fromText !== null && Number.isFinite(fromText) && fromText > 0 && fromText <= maximumSupportedGrams) {
    return { massGrams: fromText, massBasis: "model_estimate", massSource: "quantity_text" };
  }
  return unknown;
}

const REASONS: Record<IngredientNutritionCalculation["matchStatus"], string | undefined> = {
  matched: undefined,
  unmatched: "No usable database match was returned for this ingredient.",
  ambiguous_identity: "The database food does not establish the same food identity or preparation.",
  incompatible_state: "Raw and cooked food records cannot be interchanged.",
  unknown_state: "The raw or cooked state is not established on both sides of this match.",
  unknown_basis: "A per-100-gram basis is not established; volume is not converted to mass.",
  unverified_product: "A text search does not establish that this packaged product is the photographed food.",
  missing_mass: "An ingredient gram estimate is missing or ambiguous; household units were not converted.",
  menu: "A menu does not establish the amount actually eaten.",
};

/** Uses independently sourced values only for a compatible identity, state and explicit mass. */
export function reconcileMealNutrition(input: {
  ingredients: NutritionIngredientInput[];
  modelTotals: Partial<Record<MealNutrient, unknown>>;
  sourced: SourcedFood[];
  isMenu?: boolean;
}): NutritionCalculation {
  const ingredients = input.ingredients.map((ingredient): IngredientNutritionCalculation => {
    const mass = photoIngredientMass(ingredient);
    const query = ingredientNutritionQuery(ingredient);
    const candidates = input.sourced.filter(food => cleanIngredientQuery(food.query) === cleanIngredientQuery(query)
      || cleanIngredientQuery(food.query) === cleanIngredientQuery(ingredient.name));
    const food = candidates.find(candidate => candidate.identity === "name_match" && candidate.basis === "per_100g"
      && assessFoodMatch(ingredient.name, candidate.matchedName, ingredient.foodState) === "matched") ?? candidates[0];
    let matchStatus: IngredientNutritionCalculation["matchStatus"] = "unmatched";
    if (input.isMenu) matchStatus = "menu";
    else if (!mass.massGrams) matchStatus = "missing_mass";
    else if (food) {
      if (food.identity === "unverified_product") matchStatus = "unverified_product";
      else if (food.identity !== "name_match") matchStatus = "ambiguous_identity";
      else if (food.basis !== "per_100g") matchStatus = "unknown_basis";
      else matchStatus = assessFoodMatch(ingredient.name, food.matchedName, ingredient.foodState);
    }
    const nutrients = Object.fromEntries(MEAL_NUTRIENTS.map(nutrient => {
      const per100g = matchStatus === "matched" ? finiteNutrient(food?.per100g?.[nutrient]) : null;
      const calculated = per100g !== null && mass.massGrams ? finiteNutrient(per100g * mass.massGrams / 100) : null;
      const fallback = input.isMenu ? null : finiteNutrient(ingredient[nutrient === "kcal" ? "calories" : nutrient]);
      return [nutrient, calculated !== null
        ? { value: calculated, basis: "database" as const }
        : fallback !== null ? { value: fallback, basis: "model_estimate" as const } : { value: null, basis: "unknown" as const }];
    })) as IngredientNutritionCalculation["nutrients"];
    return {
      name: ingredient.name, ...mass, foodState: ingredientFoodState(ingredient.name, ingredient.foodState), matchStatus,
      ...(food ? { source: food.source, sourceRef: food.sourceRef, sourceUrl: food.sourceUrl, fetchedAt: food.fetchedAt, matchedName: food.matchedName } : {}),
      ...(REASONS[matchStatus] ? { reason: REASONS[matchStatus] } : {}), nutrients,
    };
  });
  const nutrients = Object.fromEntries(MEAL_NUTRIENTS.map(nutrient => {
    const databaseParts = ingredients.filter(item => item.nutrients[nutrient].basis === "database");
    const subtotal = databaseParts.length ? databaseParts.reduce((sum, item) => sum + item.nutrients[nutrient].value!, 0) : null;
    const allPartsKnown = ingredients.length > 0 && ingredients.every(item => item.nutrients[nutrient].value !== null);
    const fallback = input.isMenu ? null : finiteNutrient(input.modelTotals[nutrient]);
    let value: number | null = null;
    let basis: NutritionBasis = "unknown";
    if (allPartsKnown && databaseParts.length > 0) {
      value = finiteNutrient(ingredients.reduce((sum, item) => sum + item.nutrients[nutrient].value!, 0));
      if (value !== null) basis = databaseParts.length === ingredients.length ? "database" : "mixed";
    } else if (fallback !== null) { value = fallback; basis = "model_estimate"; }
    else if (allPartsKnown) {
      value = finiteNutrient(ingredients.reduce((sum, item) => sum + item.nutrients[nutrient].value!, 0));
      if (value !== null) basis = "model_estimate";
    }
    return [nutrient, {
      value: value === null ? null : rounded(value), basis,
      databaseIngredientCount: databaseParts.length,
      databaseSubtotal: subtotal !== null && Number.isFinite(subtotal) ? rounded(subtotal) : null,
    }];
  })) as Record<MealNutrient, CalculatedNutrient>;
  const databaseIngredientCount = ingredients.filter(item => MEAL_NUTRIENTS.some(n => item.nutrients[n].basis === "database")).length;
  const hasValues = MEAL_NUTRIENTS.some(n => nutrients[n].value !== null);
  const status: NutritionCalculation["status"] = MEAL_NUTRIENTS.every(n => nutrients[n].basis === "database") ? "database"
    : databaseIngredientCount > 0 ? "partial" : hasValues ? "model_estimate" : "unknown";
  const canLog = !input.isMenu && ingredients.length > 0 && (["kcal", "protein", "carbs", "fat"] as const).every(n => nutrients[n].value !== null);
  const notes = ["Portions are visual estimates, not measured weights. Database calculations cover identified ingredients and may miss hidden ingredients or preparation details."];
  if (input.isMenu) notes.push("Menu nutrition is unavailable until a dish and consumed portion are confirmed.");
  if (status === "partial") notes.push("Database coverage is partial. Each nutrient states whether its whole-meal total is database-based, mixed, a model estimate, or unknown; database subtotals are not meal totals.");
  if (status === "model_estimate") notes.push("No compatible database calculation was available. Reported meal totals remain model estimates.");
  if (!canLog) notes.push("At least one main meal total is unknown. Confirm the food and portion before logging this meal.");
  return { status, scope: "identified_ingredients", canLog, ingredientCount: ingredients.length, databaseIngredientCount, nutrients, ingredients, notes };
}

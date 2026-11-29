export type NutritionSourceName = "Nutritics" | "USDA FoodData Central" | "Open Food Facts" | "Edamam";

/** Missing nutrient values stay unknown. Zero is valid only when explicitly supplied. */
export interface Per100g {
  kcal: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fiber: number | null;
  sugar: number | null;
  sodiumMg: number | null;
}

export interface SourcedFood {
  query: string;
  matchedName: string;
  source: NutritionSourceName;
  sourceRef: string;
  sourceUrl?: string;
  fetchedAt: string;
  per100g: Per100g;
  /** OFF's legacy _100g fields can actually describe 100 ml; never assume density=1. */
  basis?: "per_100g" | "per_100ml" | "unknown";
  identity?: "name_match" | "unverified_product" | "unverified";
  allergens: string[];
}

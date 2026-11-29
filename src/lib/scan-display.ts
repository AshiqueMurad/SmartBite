import type { MealNutrient, NutritionCalculation } from "./nutrition-reconciliation";

export interface ScanNutritionDisplay {
  totalCalories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  isMenu?: boolean;
  nutritionCalculation?: NutritionCalculation;
}

/** Explicit unknown metadata takes precedence over the legacy numeric compatibility fields. */
export function scanNutrientValue(result: ScanNutritionDisplay, nutrient: MealNutrient): number | null {
  const value = result.isMenu ? null : result.nutritionCalculation
    ? result.nutritionCalculation.nutrients[nutrient]?.value
    : result[nutrient === "kcal" ? "totalCalories" : nutrient];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100000 ? value : null;
}

export function scanIngredientCalories(result: ScanNutritionDisplay & { ingredients: { calories: number }[] }, index: number): number | null {
  const value = result.isMenu ? null : result.nutritionCalculation
    ? result.nutritionCalculation.ingredients[index]?.nutrients.kcal.value
    : result.ingredients[index]?.calories;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100000 ? value : null;
}

export function canLogScan(result: ScanNutritionDisplay): boolean {
  if (result.isMenu || result.nutritionCalculation?.canLog === false) return false;
  return (["kcal", "protein", "carbs", "fat"] as const).every(nutrient => {
    const value = scanNutrientValue(result, nutrient);
    return value !== null && value <= 100000;
  });
}

export function scanEstimateLabel(calculation: NutritionCalculation | undefined, lang: "en" | "bn" = "en"): string {
  if (lang === "bn") {
    if (calculation?.status === "database") return "ডেটাবেসের পুষ্টিমান × ছবির আনুমানিক ওজন";
    if (calculation?.status === "partial") return "ডেটাবেসের তথ্য আংশিক; বাকি মান অনুমান বা অজানা";
    if (calculation?.status === "unknown") return "পুষ্টির তথ্য পাওয়া যায়নি";
    return calculation ? "ছবি থেকে মডেলের অনুমান" : "আনুমানিক তথ্য; উৎসের বিস্তারিত নেই";
  }
  if (calculation?.status === "database") return "Database values × estimated photo portions";
  if (calculation?.status === "partial") return "Partial database coverage; other values are estimated or unknown";
  if (calculation?.status === "unknown") return "Nutrition unavailable";
  return calculation ? "Visual model estimate" : "Estimate; source details unavailable";
}

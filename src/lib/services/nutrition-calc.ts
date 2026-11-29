import { BANGLADESH_FOOD_CATALOG, FoodItemDefinition } from "./bangladesh-food-db";
import { calculateTargets, type UserProfile } from "@/lib/nutrition";

export interface BasketMacroSummary {
  basketCalories: number;
  basketProtein: number; // grams
  basketCarbs: number;   // grams
  basketFat: number;     // grams
  basketFiber: number;   // grams
  
  dailyCalories: number;
  dailyProtein: number;
  dailyCarbs: number;
  dailyFat: number;
  dailyFiber: number;
  
  durationDays: number;
  hasEstimatedData: boolean;
  label: string;
}

export interface BasketItemInput {
  foodId: string;
  quantity: number; // e.g. 2 (kg, pcs, etc.)
  customEdibleWeightGrams?: number;
}

/**
 * Converts a standard unit quantity into raw edible grams,
 * deducting inedible portions (bones, shells, peel, refuse).
 */
export function calculateRawEdibleGrams(
  food: FoodItemDefinition,
  quantity: number
): number {
  let grossGrams = 0;
  if (food.standardUnit === "kg") {
    grossGrams = quantity * 1000;
  } else if (food.standardUnit === "litre") {
    // 1 litre cow milk ~ 1030g, mustard oil ~ 920g; default ~1000g
    grossGrams = quantity * 1000;
  } else if (food.standardUnit === "pcs") {
    if (food.id.startsWith("eggs_")) {
      grossGrams = quantity * 55; // 1 medium egg ~55g gross
    } else if (food.id.startsWith("fruit_banana")) {
      grossGrams = quantity * 120; // 1 banana ~120g gross
    } else if (food.id.startsWith("veg_lau")) {
      grossGrams = quantity * 1400; // 1 medium bottle gourd ~1.4kg
    } else {
      grossGrams = quantity * 100;
    }
  } else if (food.standardUnit === "bunch") {
    // Shak bunch ~250g-300g gross
    grossGrams = quantity * 280;
  } else {
    grossGrams = quantity * 1000;
  }

  // Multiply by edible portion yield factor (0.0 to 1.0)
  const edibleGrams = grossGrams * food.edibleYield;
  return Math.round(edibleGrams);
}

/**
 * Aggregates the nutritional values of all items in the grocery basket,
 * computing total basket macros and estimated daily averages.
 */
export function calculateBasketNutrition(
  items: { foodId: string; quantity: number }[],
  durationDays: number
): BasketMacroSummary {
  const days = Math.max(1, durationDays || 7);
  let totalCal = 0;
  let totalProtein = 0;
  let totalCarbs = 0;
  let totalFat = 0;
  let totalFiber = 0;
  let hasEstimated = false;

  const catalogMap = new Map<string, FoodItemDefinition>(
    BANGLADESH_FOOD_CATALOG.map((f) => [f.id, f])
  );

  for (const item of items) {
    const food = catalogMap.get(item.foodId);
    if (!food) {
      hasEstimated = true;
      continue;
    }
    // Published reference means are not measurements of this basket either. Quantity/yield
    // conversions and all untraced values remain estimates, regardless of source coverage.
    hasEstimated = true;

    const edibleGrams = calculateRawEdibleGrams(food, item.quantity);
    const factor = edibleGrams / 100;

    totalCal += food.caloriesPer100g * factor;
    totalProtein += food.proteinPer100g * factor;
    totalCarbs += food.carbsPer100g * factor;
    totalFat += food.fatPer100g * factor;
    totalFiber += food.fiberPer100g * factor;
  }

  // Decimal food-table values can land one binary floating-point step below .5
  // (for example 8.2 g × 7.5 = 61.49999999999999); preserve normal half-up rounding.
  const rounded = (value: number) => Math.round(value + Number.EPSILON * Math.max(1, Math.abs(value)));

  return {
    basketCalories: rounded(totalCal),
    basketProtein: rounded(totalProtein),
    basketCarbs: rounded(totalCarbs),
    basketFat: rounded(totalFat),
    basketFiber: rounded(totalFiber),

    dailyCalories: rounded(totalCal / days),
    dailyProtein: rounded(totalProtein / days),
    dailyCarbs: rounded(totalCarbs / days),
    dailyFat: rounded(totalFat / days),
    dailyFiber: rounded(totalFiber / days),

    durationDays: days,
    hasEstimatedData: hasEstimated,
    label: "Estimated Daily Average (Catalog references and approximate values)",
  };
}

/** Adapts the shared profile targets to the grocery response's field names. */
export function calculateUserProfileTargets(profile: UserProfile) {
  const targets = calculateTargets(profile);
  return {
    targetCalories: targets.dailyCalories,
    targetProtein: targets.protein,
    targetCarbs: targets.carbs,
    targetFat: targets.fat,
  };
}

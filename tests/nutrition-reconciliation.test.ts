import { describe, expect, it } from "vitest";
import { assessFoodMatch, ingredientFoodState } from "../src/lib/nutrition-identity";
import { finiteNutrient, photoIngredientMass, reconcileMealNutrition } from "../src/lib/nutrition-reconciliation";
import type { SourcedFood } from "../src/lib/nutrition-types";

const rice: SourcedFood = {
  query: "cooked rice", matchedName: "Rice, cooked", source: "USDA FoodData Central", sourceRef: "fdc:1",
  sourceUrl: "https://fdc.nal.usda.gov/food-details/1/nutrients", fetchedAt: "2026-11-29T00:00:00.000Z",
  basis: "per_100g", identity: "name_match", allergens: [],
  per100g: { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4, sugar: 0.1, sodiumMg: null },
};
const cucumber: SourcedFood = {
  ...rice, query: "raw cucumber", matchedName: "Cucumber, raw", sourceRef: "fdc:2",
  per100g: { kcal: 15, protein: 0.7, carbs: 3.6, fat: 0.1, fiber: 0.5, sugar: 1.7, sodiumMg: null },
};
const portion = { name: "Cooked rice", quantity: "200 g", calories: 700 };
const modelTotals = { kcal: 700, protein: 10, carbs: 140, fat: 7, fiber: 3, sugar: 5 };

describe("photo portion mass", () => {
  it.each(["200g", "about 200 g", "one bowl (200 grams)", "0.2 kg"])("uses explicit grams as an estimate, never a measured weight: %s", quantity => {
    expect(photoIngredientMass({ name: "rice", quantity })).toEqual({ massGrams: 200, massBasis: "model_estimate", massSource: "quantity_text" });
  });

  it("distinguishes a structured model mass from a household quantity", () => {
    expect(photoIngredientMass({ name: "rice", quantity: "one bowl", estimatedGrams: 180 })).toMatchObject({ massGrams: 180, massBasis: "model_estimate", massSource: "model_grams" });
    expect(photoIngredientMass({ name: "rice", quantity: "one bowl" }).massGrams).toBeNull();
  });

  it.each(["1 cup", "2 pieces", "250 ml", "100-150g", "100–150 g", "100 to 150 g", "2 x 100 g", "2x100g", "2 × 100 g", "100g each", "1,200g", "1/2 kg", "100g / 2 portions", "up to 100g", "less than 100g", "<100g", "1e3 g", "1e309g", "-100g", "0g", "10001g", "100g rice + 50g dal"])("does not turn ambiguous or unsupported text into exact grams: %s", quantity => {
    expect(photoIngredientMass({ name: "rice", quantity }).massGrams).toBeNull();
  });

  it("rejects conflicting or invalid explicit gram metadata", () => {
    expect(photoIngredientMass({ name: "rice", quantity: "200g", estimatedGrams: 100 }).massGrams).toBeNull();
    expect(photoIngredientMass({ name: "rice", quantity: "200g", estimatedGrams: Infinity }).massGrams).toBeNull();
    expect(photoIngredientMass({ name: "rice", quantity: "200g", estimatedGrams: 0 }).massGrams).toBeNull();
    expect(photoIngredientMass({ name: "rice", estimatedGrams: 100000000 }).massGrams).toBeNull();
  });
});

describe("food and preparation identity", () => {
  it.each([
    ["Cooked rice", "Rice, white, long grain, cooked"],
    ["Raw egg", "Egg, whole, raw"],
    ["Boiled rice", "Rice, white, cooked, boiled"],
  ])("allows a compatible generic database estimate: %s / %s", (query, match) => {
    expect(assessFoodMatch(query, match)).toBe("matched");
  });

  it.each([
    ["Cooked rice", "Rice, raw"],
    ["Rice", "Rice, raw"],
    ["Cooked rice", "Rice flour, cooked"],
    ["Cooked rice", "Rice chicken dish, cooked"],
    ["Cooked rice", "Rice chicken, cooked"],
    ["Cooked egg", "Egg, yolk, cooked"],
    ["Cooked egg", "Egg, white, cooked"],
    ["Raw coconut", "Coconut milk, raw"],
    ["Cooked chicken", "Chicken breast, cooked"],
    ["Boiled chicken", "Chicken, roasted"],
    ["Cooked rice", "Rice, fried"],
    ["Raw brown rice", "Rice, white, raw"],
  ])("rejects an unestablished identity or state: %s / %s", (query, match) => {
    expect(assessFoodMatch(query, match)).not.toBe("matched");
  });

  it("does not let model state override contradictory food-name evidence", () => {
    expect(ingredientFoodState("raw cooked rice", "cooked")).toBe("unknown");
    expect(assessFoodMatch("raw cooked rice", "Rice, cooked", "cooked")).not.toBe("matched");
  });
});

describe("database meal reconciliation", () => {
  it("replaces the model totals with the sum of each compatible mass times per100g", () => {
    const result = reconcileMealNutrition({ ingredients: [portion, { name: "Raw cucumber", quantity: "100g", calories: 100 }], modelTotals, sourced: [rice, cucumber] });
    expect(result.status).toBe("database");
    expect(Object.fromEntries(Object.entries(result.nutrients).map(([key, value]) => [key, value.value]))).toEqual({ kcal: 275, protein: 6.1, carbs: 59.6, fat: 0.7, fiber: 1.3, sugar: 1.9 });
    expect(result.canLog).toBe(true);
    expect(result.databaseIngredientCount).toBe(2);
    expect(result.ingredients[0]).toMatchObject({ massGrams: 200, massBasis: "model_estimate", source: "USDA FoodData Central", sourceRef: "fdc:1", fetchedAt: rice.fetchedAt, matchedName: rice.matchedName, nutrients: { kcal: { value: 260, basis: "database" } } });
  });

  it("honours structured food state and explicit gram estimates without household conversion", () => {
    const result = reconcileMealNutrition({ ingredients: [{ name: "rice", quantity: "one bowl", foodState: "cooked", estimatedGrams: 150 }], modelTotals, sourced: [{ ...rice, query: "rice cooked" }] });
    expect(result.nutrients.kcal).toMatchObject({ value: 195, basis: "database" });
    expect(result.ingredients[0].massSource).toBe("model_grams");
  });

  it("sums repeated ingredient portions, while sharing a database lookup", () => {
    const result = reconcileMealNutrition({ ingredients: [portion, { ...portion, quantity: "100g" }], modelTotals, sourced: [rice] });
    expect(result.nutrients.kcal.value).toBe(390);
  });

  it("mixes only complete ingredient values and keeps whole-meal fallback separate from a partial subtotal", () => {
    const result = reconcileMealNutrition({ ingredients: [portion, { name: "Sauce", quantity: "one spoon", calories: 90 }], modelTotals, sourced: [rice] });
    expect(result.status).toBe("partial");
    expect(result.nutrients.kcal).toEqual({ value: 350, basis: "mixed", databaseIngredientCount: 1, databaseSubtotal: 260 });
    expect(result.nutrients.protein).toEqual({ value: 10, basis: "model_estimate", databaseIngredientCount: 1, databaseSubtotal: 5.4 });
    expect(result.canLog).toBe(true);
  });

  it("never presents an unmatched partial subtotal as the whole meal", () => {
    const result = reconcileMealNutrition({ ingredients: [portion, { name: "Sauce", quantity: "one spoon" }], modelTotals: {}, sourced: [rice] });
    expect(result.nutrients.kcal).toEqual({ value: null, basis: "unknown", databaseIngredientCount: 1, databaseSubtotal: 260 });
    expect(result.canLog).toBe(false);
  });

  it("keeps missing fibre/sugar unknown and distinguishes explicit database zero", () => {
    const result = reconcileMealNutrition({ ingredients: [portion], modelTotals: {}, sourced: [{ ...rice, per100g: { ...rice.per100g, fiber: null, sugar: 0 } }] });
    expect(result.nutrients.fiber).toMatchObject({ value: null, basis: "unknown" });
    expect(result.nutrients.sugar).toMatchObject({ value: 0, basis: "database" });
    expect(result.canLog).toBe(true); // Diary preserves nullable ancillary nutrients.
  });

  it.each([
    { ...rice, matchedName: "Rice, raw" },
    { ...rice, basis: "per_100ml" as const },
    { ...rice, basis: undefined },
    { ...rice, identity: "unverified_product" as const },
    { ...rice, identity: undefined },
  ])("falls back explicitly instead of using an incompatible database candidate (%j)", source => {
    const result = reconcileMealNutrition({ ingredients: [portion], modelTotals, sourced: [source] });
    expect(result.status).toBe("model_estimate");
    expect(result.nutrients.kcal).toMatchObject({ value: 700, basis: "model_estimate", databaseSubtotal: null });
    expect(result.ingredients[0].matchStatus).not.toBe("matched");
  });

  it("does not convert an unknown household portion using a database record", () => {
    const result = reconcileMealNutrition({ ingredients: [{ ...portion, quantity: "one cup" }], modelTotals, sourced: [rice] });
    expect(result.ingredients[0].matchStatus).toBe("missing_mass");
    expect(result.nutrients.kcal.basis).toBe("model_estimate");
  });

  it("marks a failed lookup as model fallback and a missing result as unknown", () => {
    const estimated = reconcileMealNutrition({ ingredients: [portion], modelTotals, sourced: [] });
    expect(estimated.status).toBe("model_estimate");
    expect(estimated.canLog).toBe(true);
    const unknown = reconcileMealNutrition({ ingredients: [{ name: "Unknown food" }], modelTotals: {}, sourced: [] });
    expect(unknown.status).toBe("unknown");
    expect(unknown.nutrients.sugar.value).toBeNull();
    expect(unknown.canLog).toBe(false);
  });

  it("does not treat menu estimates as amounts consumed", () => {
    const result = reconcileMealNutrition({ ingredients: [portion], modelTotals, sourced: [rice], isMenu: true });
    expect(result.status).toBe("unknown");
    expect(result.canLog).toBe(false);
    expect(result.nutrients.kcal.value).toBeNull();
    expect(result.ingredients[0].matchStatus).toBe("menu");
  });

  it.each([-1, NaN, Infinity, -Infinity, 100001, "100", null, undefined])("treats invalid or out-of-range model nutrients as unknown: %s", value => {
    expect(finiteNutrient(value)).toBeNull();
    const result = reconcileMealNutrition({ ingredients: [{ name: "rice" }], modelTotals: { ...modelTotals, kcal: value }, sourced: [] });
    expect(result.nutrients.kcal.value).toBeNull();
    expect(result.canLog).toBe(false);
  });
});

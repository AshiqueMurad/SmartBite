import { describe, expect, it } from "vitest";
import { ragNutritionService } from "../src/lib/services/rag-nutrition";

const recommendation = (ingredients: string[], options = {}) => ragNutritionService.generateDietaryPivot({
  mealName: ingredients.join(" and "), ingredients, ...options,
});

describe("meal-specific deterministic coaching", () => {
  it("names the permitted ingredients for each meal instead of repeating fixed replacement foods", () => {
    const rice = recommendation(["rice", "dal"]);
    const chicken = recommendation(["chicken", "tomato"]);
    expect(rice.restaurantPivotRecommendation!.orderSwapText).not.toBe(chicken.restaurantPivotRecommendation!.orderSwapText);
    for (const result of [rice, chicken]) {
      const order = result.restaurantPivotRecommendation!.orderSwapText;
      for (const item of result.localizedMarketPivot.suggestedIngredients) expect(order).toContain(item.genericName);
      expect(order).not.toMatch(/Tandoori|white naan|whole wheat roti|mixed salad/);
      expect(result.restaurantPivotRecommendation!.diningCustomizations.join(" ")).not.toMatch(/double fresh lemon|Borhani|slow starch digestion/);
      expect(result.metabolicRiskProfile.metabolicObservation).not.toMatch(/glycemic surge|buffer insulin|sustained glucose control/);
    }
  });

  it("does not recommend animal ingredients when the current meal is filtered for a vegan user", () => {
    const result = recommendation(["chicken", "dal", "rice"], { dietaryRestrictions: ["vegan"] });
    const text = JSON.stringify(result.restaurantPivotRecommendation);
    expect(text).toContain("Masoor");
    expect(text).not.toMatch(/chicken|grilled protein|Tandoori/i);
    expect(text).toContain("excluded");
  });

  it("does not reintroduce an excluded allergen in its fallback recommendation", () => {
    const result = recommendation(["egg", "rice"], { allergies: ["egg"] });
    expect(JSON.stringify(result.restaurantPivotRecommendation)).not.toMatch(/egg/i);
    expect(result.localizedMarketPivot.excludedIngredients[0].foodId).toBe("eggs_farm_dozen");
  });

  it("reports unavailable choices rather than inventing an alternative when all ingredients are excluded", () => {
    const result = recommendation(["egg"], { allergies: ["egg"] });
    expect(result.localizedMarketPivot.suggestedIngredients).toEqual([]);
    expect(result.localizedMarketPivot.totalEstCostBdt).toBeNull();
    expect(result.restaurantPivotRecommendation!.orderSwapText).toContain("No replacement ingredients are confirmed");
  });

  it("reports unmatched ingredients as incomplete context", () => {
    const result = recommendation(["rice", "dragonfruit"]);
    expect(result.restaurantPivotRecommendation!.diningCustomizations.join(" ")).toContain("could not be matched or priced");
    expect(result.localizedMarketPivot.costCoverage).toBe("partial");
  });

  it("preserves the canonical profile targets in fallback coaching", () => {
    const result = recommendation(["rice"], { profile: {
      gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 75,
      activityLevel: "moderate", goal: "muscle",
    } });
    expect(result.restaurantPivotRecommendation!.diningCustomizations.join(" ")).toContain("2902 kcal and 254 g protein");
  });

  it("keeps retrieved sources distinct from unverified general guidance", () => {
    const result = recommendation(["rice", "dal"]);
    for (const source of result.ragEvidence) {
      if (source.evidence === "cited") expect(source.sourceUrl).toMatch(/^https:\/\//);
      else expect(source.sourceUrl).toBeNull();
    }
  });
});

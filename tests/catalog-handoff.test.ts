import { describe, expect, it } from "vitest";
import { marketIngredientsForTransfer } from "../src/lib/dietary-pivot-request";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { resolveIngredient } from "../src/lib/services/ingredient-matcher";
import { ragNutritionService } from "../src/lib/services/rag-nutrition";

describe("catalog identities survive scanner-to-grocery handoff", () => {
  it.each(BANGLADESH_FOOD_CATALOG)("resolves the exact English display name for $id", (food) => {
    expect(resolveIngredient(food.genericName).food?.id).toBe(food.id);
  });

  it.each(BANGLADESH_FOOD_CATALOG)("resolves the exact Bangla display name for $id", (food) => {
    expect(resolveIngredient(food.genericNameBn).food?.id).toBe(food.id);
  });

  it("keeps detected eggs as eggs through the actual market-name transfer", () => {
    const pivot = ragNutritionService.generateDietaryPivot({
      mealName: "Egg and rice", ingredients: ["egg", "rice"], dietaryRestrictions: ["vegetarian"],
    });
    const names = marketIngredientsForTransfer(pivot);
    expect(names).toContain("Brown Farm Chicken Eggs");
    const matches = names.map((name) => resolveIngredient(name).food?.id);
    expect(matches).toContain("eggs_farm_dozen");
    expect(matches).not.toContain("chicken_broiler");
  });

  it("normalizes case, spacing and punctuation before exact catalog-name matching", () => {
    expect(resolveIngredient("  BROWN farm CHICKEN eggs!!!  ").food?.id).toBe("eggs_farm_dozen");
  });

  it.each([
    ["boiled egg", "eggs_farm_dozen"],
    ["grilled chicken", "chicken_broiler"],
    ["Rui fish curry", "fish_rui_medium"],
    ["cooked red rice", "rice_red_coarse"],
    ["fresh eggplant", "veg_begun_eggplant"],
  ])("keeps loose raw-description matching for %s", (description, foodId) => {
    expect(resolveIngredient(description).food?.id).toBe(foodId);
  });
});

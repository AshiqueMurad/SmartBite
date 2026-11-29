import { afterEach, describe, expect, it, vi } from "vitest";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { optimizeBasket, type OptimizerConstraints } from "../src/lib/services/basket-optimizer";
import {
  guidelineFoodGroups,
  prepareGroceryGuidelines,
  refreshGuidelineSupport,
} from "../src/lib/services/grocery-guidelines";
import { ragNutritionService, type RetrievedKnowledgeChunk } from "../src/lib/services/rag-nutrition";
import { aiGroceryPlannerService, type GroceryPlannerInput } from "../src/lib/services/ai-grocery";
import { calculateUserProfileTargets } from "../src/lib/services/nutrition-calc";
import { buildBasketContext } from "../src/lib/services/basket-context";
import { filterCatalogFoods } from "../src/lib/services/catalog-preferences";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const food = (id: string) => BANGLADESH_FOOD_CATALOG.find((item) => item.id === id)!;
const whiteRice = food("rice_miniket");
const wholeRice = food("rice_red_coarse");
const grains = [whiteRice, wholeRice];

function retrievedFoodGuidance(): RetrievedKnowledgeChunk[] {
  return ragNutritionService.retrieveGuidelines("fruit vegetables whole grain lentils legumes fibre", undefined, 1);
}

const constraints = (over: Partial<OptimizerConstraints> = {}): OptimizerConstraints => ({
  days: 1,
  targetDailyCalories: 1050,
  targetDailyProtein: 23,
  budgetLimitBdt: 100,
  tolerance: 0.1,
  pool: grains,
  coreGroups: [new Set(grains.map((item) => item.id))],
  ...over,
});

describe("retrieved evidence changes grocery food selection", () => {
  it("selects a whole-grain staple under the same target and budget when retrieved guidance is applied", () => {
    const retrieved = retrievedFoodGuidance();
    expect(retrieved[0].document.id).toBe("who_fruit_vegetables");
    const policy = prepareGroceryGuidelines(retrieved, grains);
    const initial = [{ food: whiteRice, quantity: 0.3, locked: false }];

    const withoutGuidance = optimizeBasket(initial, constraints());
    const withGuidance = optimizeBasket(initial, constraints({ guidelineGroups: guidelineFoodGroups(policy) }));

    expect(withoutGuidance.lines.map((line) => line.food.id)).toEqual(["rice_miniket"]);
    expect(withGuidance.lines.some((line) => line.food.id === "rice_red_coarse")).toBe(true);
    expect(withGuidance.score.targetViolation).toBe(0);
    expect(withGuidance.score.budgetOverBdt).toBe(0);
    const finalReview = refreshGuidelineSupport(policy, withGuidance.lines.map((line) => ({ foodId: line.food.id, quantity: line.quantity })));
    expect(finalReview.checks.find((check) => check.ruleId === "whole_grain_choice")).toMatchObject({
      status: "met", sourceIds: ["who_fruit_vegetables"], matchedFoodIds: ["rice_red_coarse"],
    });
  });

  it("keeps the budget authoritative and reports an unmet food preference rather than violating it", () => {
    const policy = prepareGroceryGuidelines(retrievedFoodGuidance(), grains);
    const result = optimizeBasket([{ food: whiteRice, quantity: 0.3, locked: false }], constraints({
      // One full white-rice pack costs 72; the whole-grain pack costs 85.
      budgetLimitBdt: 72, guidelineGroups: guidelineFoodGroups(policy),
    }));

    expect(result.score.budgetOverBdt).toBe(0);
    expect(result.score.totalCostBdt).toBeLessThanOrEqual(72);
    expect(result.score.targetViolation).toBe(0);
    const review = refreshGuidelineSupport(policy, result.lines.map((line) => ({ foodId: line.food.id, quantity: line.quantity })));
    expect(review.status).toBe("partial");
    expect(review.checks.find((check) => check.ruleId === "whole_grain_choice")?.status).toBe("unmet");
  });

  it("does not turn general guidance into an enforced source-backed rule", () => {
    const retrieved = retrievedFoodGuidance();
    const generalOnly = [{
      ...retrieved[0],
      document: { ...retrieved[0].document, evidence: "general_guidance" as const, sourceUrl: null },
    }];
    const policy = prepareGroceryGuidelines(generalOnly, grains);
    expect(guidelineFoodGroups(policy)).toEqual([]);
    expect(policy.status).toBe("unavailable");
    expect(policy.evidence[0].evidence).toBe("general_guidance");
  });

  it("preserves excluded options and selected foods instead of satisfying guidance at their expense", () => {
    const filtered = filterCatalogFoods(["gluten"], [], ["vegan"], ["red rice", "oats"])
      .filter((item) => item.id !== "rice_red_coarse"); // also model a known out-of-stock whole grain
    const policy = prepareGroceryGuidelines(retrievedFoodGuidance(), filtered);
    const wholeGrain = policy.checks.find((check) => check.ruleId === "whole_grain_choice")!;
    expect(wholeGrain.status).toBe("not_applicable");
    expect(wholeGrain.eligibleFoodIds).toEqual([]);

    const availablePolicy = prepareGroceryGuidelines(retrievedFoodGuidance(), grains);
    const result = optimizeBasket([{ food: whiteRice, quantity: 0.3, locked: true }], constraints({
      guidelineGroups: guidelineFoodGroups(availablePolicy),
    }));
    expect(result.lines.some((line) => line.food.id === whiteRice.id && line.locked)).toBe(true);
    expect(result.score.targetViolation).toBe(0);
  });
});

describe("honest final-basket evidence review", () => {
  it("rechecks quantity/removal edits and preserves unavailable and unsupported checks", () => {
    const policy = prepareGroceryGuidelines(retrievedFoodGuidance(), grains);
    const met = refreshGuidelineSupport(policy, [{ foodId: wholeRice.id, quantity: 0.3 }]);
    const removed = refreshGuidelineSupport(met, [{ foodId: wholeRice.id, quantity: 0 }]);
    expect(removed.checks.find((check) => check.ruleId === "whole_grain_choice")?.status).toBe("unmet");
    expect(removed.checks.find((check) => check.ruleId === "fruit_variety")?.status).toBe("not_applicable");
    expect(removed.checks.find((check) => check.ruleId === "daily_diet_adequacy")?.status).toBe("unsupported");
    expect(removed.evidence).toEqual(policy.evidence);
  });

  it("keeps sodium, free-sugar and glycemic checks unsupported despite matching food groups", () => {
    const relevant = ragNutritionService.retrieveGuidelines("sodium salt blood pressure free sugar diabetes glucose glycemic", undefined, 9);
    const policy = prepareGroceryGuidelines([...relevant, ...retrievedFoodGuidance()], BANGLADESH_FOOD_CATALOG);
    const review = refreshGuidelineSupport(policy, BANGLADESH_FOOD_CATALOG.map((item) => ({ foodId: item.id, quantity: 1 })));

    for (const ruleId of ["sodium_limit", "free_sugar_limit", "glycemic_response", "daily_diet_adequacy"]) {
      expect(review.checks.find((check) => check.ruleId === ruleId)?.status).toBe("unsupported");
    }
    expect(review.summary).toContain("not full dietary or clinical guideline compliance");
    expect(review.evidence.find((entry) => entry.id === "who_fruit_vegetables")?.summary)
      .toBe(retrievedFoodGuidance()[0].document.content);
  });

  it("reports missing evidence instead of manufacturing a guideline recommendation", () => {
    const policy = prepareGroceryGuidelines([], BANGLADESH_FOOD_CATALOG);
    expect(policy.status).toBe("unavailable");
    expect(policy.evidence).toEqual([]);
    expect(guidelineFoodGroups(policy)).toEqual([]);
  });
});

describe("grocery generation uses evidence before the model and validates the final result", () => {
  it("passes the retrieved passages and rule IDs to Gemini while keeping the canonical targets", async () => {
    const input: GroceryPlannerInput = {
      userContext: { gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 72, activityLevel: "moderate", goal: "maintain" },
      healthGoal: "Guideline information about sodium and free sugar; muscle gain words are only a food focus.",
      durationDays: 1, budgetMode: "max", budgetLimitBdt: 500,
      foodInspirations: [],
      preferences: { allergies: ["gluten"], intolerances: [], dietaryRestrictions: ["halal"], dislikedFoods: [] },
    };
    const retrieval = vi.spyOn(ragNutritionService, "retrieveGuidelines");
    const model = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(retrieval).toHaveBeenCalledTimes(2);
      const prompt = JSON.parse(JSON.parse(String(init?.body)).contents[0].parts[0].text);
      const source = prompt.retrievedGuidelines.find((entry: { id: string }) => entry.id === "who_fruit_vegetables");
      expect(source).toMatchObject({ evidence: "cited", sourceUrl: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet" });
      expect(prompt.guidelineFoodPreferences.find((rule: { ruleId: string }) => rule.ruleId === "whole_grain_choice").sourceIds)
        .toEqual(["who_fruit_vegetables"]);
      expect(prompt.guidelineFoodPreferences.flatMap((rule: { eligibleFoodIds: string[] }) => rule.eligibleFoodIds))
        .not.toContain("atta_whole_wheat");
      expect(prompt.dailyTargets).toEqual(calculateUserProfileTargets(input.userContext));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: [{ foodId: "rice_miniket", quantity: 0.4 }] }) }] } }] }));
    });
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubGlobal("fetch", model);

    const plan = await aiGroceryPlannerService.generatePlan(input);
    expect(plan.guidelineSupport).toBeDefined();
    expect(plan.guidelineSupport).toEqual(refreshGuidelineSupport(plan.guidelineSupport!, plan.items));
    expect(plan.targetComparison).toMatchObject({
      targetDailyCalories: calculateUserProfileTargets(input.userContext).targetCalories,
      targetDailyProtein: calculateUserProfileTargets(input.userContext).targetProtein,
    });
    expect(plan.budgetAnalysis.totalActualCostBdt).toBeLessThanOrEqual(500);
    expect(plan.items.some((item) => item.foodId === "atta_whole_wheat")).toBe(false);

    const context = await buildBasketContext(plan.items, plan.guidelineSupport, {});
    expect(context.tip).toBe(plan.guidelineSupport!.summary);
    expect(model).toHaveBeenCalledTimes(1); // No unrelated post-generation guideline request.
  });
});

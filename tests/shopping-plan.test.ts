import { describe, expect, it } from "vitest";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import type { CleanGroceryItem } from "../src/lib/services/pricing-engine";
import { calculateTargets, type GoalType, type UserProfile } from "../src/lib/nutrition";
import { DEFAULT_FOOD_PREFERENCES, type FoodPreferences } from "../src/lib/food-preferences";
import { recalculateShoppingPlan, restoreSavedShoppingPlan, type SavedShoppingPlan } from "../src/lib/shopping-plan";
import { prepareGroceryGuidelines, refreshGuidelineSupport } from "../src/lib/services/grocery-guidelines";
import { RAG_KNOWLEDGE_BASE } from "../src/lib/services/rag-nutrition";
import { calculateBasketNutrition } from "../src/lib/services/nutrition-calc";
import { UnsupportedNutritionCapabilityError } from "../src/lib/services/nutrition-capabilities";

const profile: UserProfile = { gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 75, activityLevel: "moderate", goal: "maintain" };
const prefs = (change: Partial<FoodPreferences> = {}): FoodPreferences => ({ ...DEFAULT_FOOD_PREFERENCES, ...change });

function item(foodId: string, quantity = 1, unitPrice = 100): CleanGroceryItem {
  const food = BANGLADESH_FOOD_CATALOG.find((entry) => entry.id === foodId)!;
  return {
    id: `item-${foodId}`, foodId, genericName: food.genericName, genericNameBn: food.genericNameBn,
    category: food.category, quantity, unit: food.standardUnit, unitPrice, itemTotal: Math.round(quantity * unitPrice),
    isPriceEditable: true, selectionReason: "Whole-food variety", selectionReasonBn: "বৈচিত্র্যপূর্ণ খাবার",
    expandedExplanation: "Part of the original food selection.", expandedExplanationBn: "মূল খাদ্য তালিকার অংশ।", purchased: false,
  };
}

function saved(change: Partial<SavedShoppingPlan> = {}): SavedShoppingPlan {
  return {
    id: "saved-one", title: "Historical groceries", durationDays: 1, budgetMode: "max", budgetLimit: 150,
    actualCost: 9999, healthGoal: "Balanced food choices", dailyCalories: 9999, dailyProtein: 999,
    dailyCarbs: 999, dailyFat: 999, createdAt: "2026-11-20T12:00:00.000Z", items: [item("rice_miniket")],
    ...change,
  };
}

describe("restored grocery plans use the current profile and actual saved budget", () => {
  it("keeps a saved ৳150 ceiling and charges two whole packs for a 1.25kg allocation", () => {
    const original = saved({ actualCost: 150, items: [{ ...item("rice_miniket", 1.25, 200), itemTotal: 1 }] });
    const restored = restoreSavedShoppingPlan(original, profile, prefs(), { en: "Estimated food planning", bn: "আনুমানিক খাদ্য পরিকল্পনা" });
    expect(restored.items[0].itemTotal).toBe(400);
    expect(restored.items[0].purchase).toMatchObject({ purchaseQuantity: 2, surplusQuantity: 0.75, totalBdt: 400 });
    expect(restored.budgetAnalysis).toMatchObject({ budgetLimitBdt: 150, totalActualCostBdt: 400, remainingBudgetBdt: 0, isBudgetExceeded: true });
    expect(restored.targetsUnmet?.reason).toContain("above your ৳150 budget");
    expect(restored.targetsUnmet?.reason).not.toContain("cheapest");
    expect(restored.nutrition).toEqual(calculateBasketNutrition(restored.items, 1));
    expect(restored.nutrition.dailyCalories).not.toBe(original.dailyCalories);
    expect(restored.disclaimerBn).toBe("আনুমানিক খাদ্য পরিকল্পনা");
    expect(restored.generatedAt).toBe(original.createdAt);
    expect(original.items[0].itemTotal).toBe(1);
  });

  it.each<GoalType>(["lose", "maintain", "gain", "muscle", "overall"])("uses the canonical %s targets, ignoring historical nutrition and goal prose", (goal) => {
    const current = { ...profile, goal };
    const restored = restoreSavedShoppingPlan(saved({ healthGoal: "Muscle gain and weight-loss words only guide food choices" }), current, prefs(), "Estimate");
    const targets = calculateTargets(current);
    expect(restored.targetComparison).toEqual({
      targetDailyCalories: targets.dailyCalories, targetDailyProtein: targets.protein,
      targetDailyCarbs: targets.carbs, targetDailyFat: targets.fat,
    });
  });

  it.each([null, undefined])("keeps an unavailable old maximum budget (%s) unknown instead of substituting actualCost", budgetLimit => {
    const restored = restoreSavedShoppingPlan(saved({ budgetLimit }), profile, prefs(), "Estimate");
    expect(restored.budgetAnalysis.reviewStatus).toBe("limit_unknown");
    expect(restored.budgetAnalysis.budgetLimitBdt).toBeUndefined();
    expect(restored.budgetAnalysis.remainingBudgetBdt).toBeUndefined();
    expect(restored.targetsUnmet?.reason).toContain("maximum budget is unknown");
    expect(restored.targetsUnmet?.reason).not.toContain("within your");
  });

  it("does not apply a historical ceiling when the saved mode has no budget limit", () => {
    const restored = restoreSavedShoppingPlan(saved({ budgetMode: "none", budgetLimit: 10 }), profile, prefs(), "Estimate");
    expect(restored.budgetAnalysis.budgetLimitBdt).toBeUndefined();
    expect(restored.budgetAnalysis.remainingBudgetBdt).toBeUndefined();
    expect(restored.budgetAnalysis.isBudgetExceeded).toBe(false);
  });

  it("supports the existing 60-day UI/API duration", () => {
    const restored = restoreSavedShoppingPlan(saved({ durationDays: 60 }), profile, prefs(), "Estimate");
    expect(restored.nutrition.durationDays).toBe(60);
    expect(restored.nutrition).toEqual(calculateBasketNutrition(restored.items, 60));
  });

  it("never substitutes generic targets or assumes preferences were loaded", () => {
    expect(() => restoreSavedShoppingPlan(saved(), null as unknown as UserProfile, prefs(), "Estimate")).toThrow("complete current profile");
    expect(() => restoreSavedShoppingPlan(saved(), profile, {} as FoodPreferences, "Estimate")).toThrow("Load your saved food preferences");
  });
});

describe("restored food and recommendation compatibility", () => {
  it.each([
    { foodId: "eggs_farm_dozen", preferences: prefs({ allergies: ["egg"] }) },
    { foodId: "nuts_mixed", preferences: prefs({ allergies: ["groundnuts"] }) },
    { foodId: "milk_cow_liquid", preferences: prefs({ dietaryRestrictions: ["vegan"] }) },
    { foodId: "veg_begun_eggplant", preferences: prefs({ dislikedFoods: ["brinjal"] }) },
  ])("rejects $foodId when current restrictions exclude it", ({ foodId, preferences }) => {
    expect(() => restoreSavedShoppingPlan(saved({ items: [item(foodId)] }), profile, preferences, "Estimate")).toThrow("conflicts with your current food preferences");
  });

  it("rejects unsupported saved health goals and current FODMAP restrictions", () => {
    expect(() => restoreSavedShoppingPlan(saved({ healthGoal: "diabetic-friendly basket" }), profile, prefs(), "Estimate")).toThrow(UnsupportedNutritionCapabilityError);
    expect(() => restoreSavedShoppingPlan(saved(), profile, prefs({ intolerances: ["fodmap"] }), "Estimate")).toThrow(UnsupportedNutritionCapabilityError);
  });

  it.each([
    { selectionReason: "This rice is diabetic-friendly and low-GI." },
    { expandedExplanation: "Add milk and curd to increase protein." },
    { selectionReasonBn: "কম সোডিয়াম খাবার।" },
    { expandedExplanationBn: "দুধ যোগ করুন।" },
  ])("withholds legacy unsafe English/Bangla text while retaining an allowed food: %j", (text) => {
    const original = saved({ items: [{ ...item("rice_miniket"), ...text }] });
    const restored = restoreSavedShoppingPlan(original, profile, prefs({ dietaryRestrictions: ["vegan"] }), "Estimate");
    expect(restored.items[0].foodId).toBe("rice_miniket");
    expect(restored.items[0].selectionReason).toContain("previous explanation was withheld");
    expect(restored.items[0].expandedExplanation).toBe(restored.items[0].selectionReason);
    expect(restored.items[0].expandedExplanationBn).toBe(restored.items[0].selectionReasonBn);
    expect(original.items[0]).toMatchObject(text);
  });

  it("restores catalogue identity and preserves safe explanations and historical dates", () => {
    const original = saved({ items: [{ ...item("rice_miniket"), genericName: "Wrong old label", category: "wrong", stockStatus: "Unverified" }] });
    const restored = restoreSavedShoppingPlan(original, profile, prefs(), "Estimate");
    expect(restored.items[0].genericName).toBe("Miniket Rice (Medium Grain)");
    expect(restored.items[0].selectionReason).toBe(original.items[0].selectionReason);
    expect(restored.items[0].stockStatus).toBe("Unverified");
  });

  it.each([
    { foodId: "unknown-food" }, { quantity: -1 }, { quantity: Number.NaN }, { unitPrice: Number.POSITIVE_INFINITY }, { unit: "wrong-unit" },
  ])("rejects invalid historical item content: %j", (change) => {
    expect(() => restoreSavedShoppingPlan(saved({ items: [{ ...item("rice_miniket"), ...change }] }), profile, prefs(), "Estimate")).toThrow(/Generate a new plan/);
  });
});

describe("quantity, price and removal edits recompute every dependent summary", () => {
  const completeItems = () => [item("rice_red_coarse", 0.3, 85), item("dal_masoor", 0.1, 120), item("veg_tomato_ripe", 0.5, 100), item("fruit_banana_shobri", 2, 10)];

  function reviewedPlan() {
    const items = completeItems();
    const document = RAG_KNOWLEDGE_BASE.find((entry) => entry.id === "who_fruit_vegetables")!;
    const report = refreshGuidelineSupport(prepareGroceryGuidelines([{ document, score: 1 }], BANGLADESH_FOOD_CATALOG), items);
    return restoreSavedShoppingPlan(saved({ items, guidelineSupport: report, budgetLimit: 300 }), profile, prefs(), "Estimate");
  }

  it("sets and clears budget flags after price edits, using recalculated line totals", () => {
    const before = reviewedPlan();
    expect(before.budgetAnalysis.isBudgetExceeded).toBe(false);
    const editedItems = before.items.map((entry) => entry.foodId === "veg_tomato_ripe" ? { ...entry, unitPrice: 500 } : entry);
    const expensive = recalculateShoppingPlan(before, editedItems);
    expect(expensive.items.find((entry) => entry.foodId === "veg_tomato_ripe")!.itemTotal).toBe(500);
    expect(expensive.items.find((entry) => entry.foodId === "veg_tomato_ripe")!.purchase?.purchaseQuantity).toBe(1);
    expect(expensive.budgetAnalysis.isBudgetExceeded).toBe(true);
    expect(expensive.budgetAnalysis.remainingBudgetBdt).toBe(0);
    expect(expensive.targetsUnmet?.reason).toContain("above your ৳300 budget");
    expect(expensive.nutrition).toEqual(before.nutrition);
    const cheaper = recalculateShoppingPlan(expensive, before.items);
    expect(cheaper.budgetAnalysis.isBudgetExceeded).toBe(false);
    expect(cheaper.budgetAnalysis.remainingBudgetBdt).toBe(300 - cheaper.budgetAnalysis.totalActualCostBdt);
    expect(cheaper.targetsUnmet?.reason).not.toContain("above your");
  });

  it("recomputes nutrition, targets and guideline checks after quantity changes and removal", () => {
    const original = reviewedPlan();
    const before = { ...original, targetComparison: { ...original.targetComparison, targetDailyCalories: original.nutrition.dailyCalories, targetDailyProtein: original.nutrition.dailyProtein } };
    const matching = recalculateShoppingPlan(before, before.items);
    expect(matching.targetsUnmet).toBeNull();
    expect(matching.guidelineSupport?.status).toBe("met");
    const reduced = recalculateShoppingPlan(matching, matching.items.map((entry) => ({ ...entry, quantity: entry.quantity / 2 })));
    expect(reduced.targetsUnmet).not.toBeNull();
    expect(reduced.nutrition.dailyCalories).toBeLessThan(matching.nutrition.dailyCalories);
    expect(reduced.budgetAnalysis.totalActualCostBdt).toBe(matching.budgetAnalysis.totalActualCostBdt);
    expect(reduced.targetComparison).toEqual(matching.targetComparison);
    const removed = recalculateShoppingPlan(reduced, reduced.items.filter((entry) => entry.foodId !== "veg_tomato_ripe"));
    expect(removed.guidelineSupport?.checks.find((check) => check.ruleId === "vegetable_variety")?.status).toBe("unmet");
    expect(removed.budgetAnalysis.totalActualCostBdt).toBe(removed.items.reduce((sum, entry) => sum + entry.itemTotal, 0));
    expect(original.guidelineSupport?.status).toBe("met");
    expect(original.items[0].quantity).toBe(0.3);
  });

  it("reports empty baskets honestly after all items are removed", () => {
    const plan = recalculateShoppingPlan(reviewedPlan(), []);
    expect(plan.nutrition.dailyCalories).toBe(0);
    expect(plan.nutrition.dailyProtein).toBe(0);
    expect(plan.budgetAnalysis.totalActualCostBdt).toBe(0);
    expect(plan.budgetAnalysis.remainingBudgetBdt).toBe(300);
    expect(plan.targetsUnmet).not.toBeNull();
    expect(plan.guidelineSupport?.checks.some((check) => check.status === "met")).toBe(false);
  });
});

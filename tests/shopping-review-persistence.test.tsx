import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiGroceryPlannerService, type GroceryPlanResult } from "@/lib/services/ai-grocery";
import { calculateTargets, type UserProfile } from "@/lib/nutrition";
import { DEFAULT_FOOD_PREFERENCES } from "@/lib/food-preferences";
import { BANGLADESH_FOOD_CATALOG } from "@/lib/services/bangladesh-food-db";
import { quoteBestPrice, type CleanGroceryItem } from "@/lib/services/pricing-engine";
import { recalculateShoppingPlan, restoreSavedShoppingPlan, type SavedShoppingPlan } from "@/lib/shopping-plan";
import { prepareSavedGroceryPayload, readSavedGroceryPayload } from "@/lib/saved-grocery-payload";
import { prepareGroceryGuidelines, refreshGuidelineSupport } from "@/lib/services/grocery-guidelines";
import { RAG_KNOWLEDGE_BASE } from "@/lib/services/rag-nutrition";
import { buildSeasonalityReport, refreshSeasonalityReport } from "@/lib/services/seasonality";
import { ShoppingPlanWarnings } from "@/components/shopping/ShoppingPlanWarnings";
import { NutritionProvenancePanel } from "@/components/shopping/NutritionProvenancePanel";
import { installPlannerGeminiFixture } from "./fixtures/planner-gemini";

const db = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  savedGroceryList: { create: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: vi.fn(async () => ({ userId: "review-owner" })) }));
vi.mock("@/lib/db", () => ({ db: { savedGroceryList: db.savedGroceryList } }));
import { GET, POST } from "@/app/api/grocery/saved/route";

const profile: UserProfile = { gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 72, activityLevel: "moderate", goal: "maintain" };
const preferences = DEFAULT_FOOD_PREFERENCES;
const item = (foodId: string, quantity: number): CleanGroceryItem => {
  const food = BANGLADESH_FOOD_CATALOG.find(entry => entry.id === foodId)!;
  return {
    id: `review-${foodId}`, foodId, quantity, unit: food.standardUnit,
    genericName: food.genericName, genericNameBn: food.genericNameBn, category: food.category,
    purchased: false, selectionReason: "A selected food", selectionReasonBn: "নির্বাচিত খাবার",
    expandedExplanation: "", expandedExplanationBn: "", ...quoteBestPrice(food, quantity),
  };
};
const saved = (items: CleanGroceryItem[], changes: Partial<SavedShoppingPlan> = {}): SavedShoppingPlan => ({
  id: "historical", title: "Saved groceries", durationDays: 1, budgetMode: "max", budgetLimit: 500,
  actualCost: 9999, createdAt: "2026-11-01T10:00:00Z", items, ...changes,
});
const asSaved = (plan: GroceryPlanResult, changes: Partial<SavedShoppingPlan> = {}) => saved(plan.items, {
  durationDays: plan.nutrition.durationDays, budgetMode: plan.budgetAnalysis.budgetMode,
  budgetLimit: plan.budgetAnalysis.budgetLimitBdt, guidelineSupport: plan.guidelineSupport,
  seasonality: plan.seasonality, ...changes,
});
const warningHtml = (plan: GroceryPlanResult) => renderToStaticMarkup(<ShoppingPlanWarnings plan={plan} onReviewBudget={() => {}} />);
const request = (body: unknown) => new NextRequest("http://localhost/api/grocery/saved", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});
async function generatedPlan() {
  const provider = installPlannerGeminiFixture();
  const plan = await aiGroceryPlannerService.generatePlan({
    userContext: profile, healthGoal: "Balanced local groceries", preferences,
    durationDays: 7, budgetMode: "max", budgetLimitBdt: 2200, foodInspirations: [],
  });
  expect(provider).toHaveBeenCalledOnce();
  expect(plan.targetsUnmet).toBeNull();
  return plan;
}

beforeEach(() => {
  vi.clearAllMocks();
  db.rows = [];
  db.savedGroceryList.create.mockImplementation(async ({ data }) => {
    const row = { id: `saved-${db.rows.length}`, createdAt: "2026-11-30T12:00:00Z", ...data };
    db.rows.push(row);
    return row;
  });
  db.savedGroceryList.findMany.mockImplementation(async () => db.rows);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("current grocery review across editing and persistence", () => {
  it("keeps unmet-target warnings through last-item removal, save, GET and reopening", async () => {
    let plan = await generatedPlan();
    while (plan.items.length) plan = recalculateShoppingPlan(plan, plan.items.slice(1), { profile });
    expect(plan.nutrition.dailyCalories).toBe(0);
    expect(plan.nutrition.dailyProtein).toBe(0);
    expect(plan.budgetAnalysis.totalActualCostBdt).toBe(0);
    expect(warningHtml(plan)).toContain("Daily energy is 0 kcal");
    expect(warningHtml(plan)).toContain("Daily protein is 0 g");

    const response = await POST(request({ ...asSaved(plan), dailyCalories: 9999, dailyProtein: 9999,
      actualCost: 9999, compromisesMade: "All targets are met", suggestedBudget: 9999, targetsUnmet: null }));
    expect(response.status).toBe(200);
    const written = (await response.json()).list;
    expect(written).toMatchObject({ actualCost: 0, dailyCalories: 0, dailyProtein: 0, compromisesMade: null, suggestedBudget: null });
    const { lists } = await (await GET(new NextRequest("http://localhost/api/grocery/saved"))).json();
    const reopened = restoreSavedShoppingPlan(lists[0], profile, preferences, "Estimate");
    expect(reopened.items).toEqual([]);
    expect(reopened.targetsUnmet).toEqual(plan.targetsUnmet);
    expect(reopened.budgetAnalysis.reviewStatus).toBe("within_limit");
    expect(warningHtml(reopened)).toContain("Daily energy is 0 kcal");
  });

  it("sets and clears real quantity and price warnings instead of retaining old optimizer messages", async () => {
    const original = await generatedPlan();
    const doubled = recalculateShoppingPlan({ ...original, budgetAnalysis: { ...original.budgetAnalysis,
      compromisesMade: "The old basket meets every target", suggestedRealisticBudgetBdt: 1 } },
    original.items.map(entry => ({ ...entry, quantity: entry.quantity * 2 })), { profile });
    expect(doubled.targetsUnmet?.reason).toContain("Daily energy");
    expect(doubled.budgetAnalysis.compromisesMade).toBeUndefined();
    expect(doubled.budgetAnalysis.suggestedRealisticBudgetBdt).toBeUndefined();
    const fixed = recalculateShoppingPlan(doubled, original.items, { profile });
    expect(fixed.targetsUnmet).toBeNull();
    expect(warningHtml(fixed)).toBe("");

    const costly = recalculateShoppingPlan(fixed, fixed.items.map(entry => ({ ...entry, unitPrice: entry.unitPrice * 100 })), { profile });
    expect(costly.nutrition).toEqual(fixed.nutrition);
    expect(costly.budgetAnalysis.reviewStatus).toBe("over_limit");
    expect(costly.targetsUnmet?.reason).toContain("above your ৳2200 budget");
    expect(costly.targetsUnmet?.reason).not.toContain("Daily energy");
    expect(costly.items.every(entry => entry.pricing?.evidence.source === "manual")).toBe(true);
    expect(recalculateShoppingPlan(costly, original.items, { profile }).targetsUnmet).toBeNull();
  });

  it("rechecks a changed profile, duration and budget without requiring an item edit", async () => {
    const original = await generatedPlan();
    const currentProfile: UserProfile = { ...profile, goal: "muscle", goalWeight: 75 };
    const changed = recalculateShoppingPlan(original, original.items, {
      profile: currentProfile, durationDays: 14, budget: { budgetMode: "max", budgetLimitBdt: 1 },
    });
    const targets = calculateTargets(currentProfile);
    expect(changed.targetComparison).toEqual({ targetDailyCalories: targets.dailyCalories, targetDailyProtein: targets.protein,
      targetDailyCarbs: targets.carbs, targetDailyFat: targets.fat });
    expect(changed.nutrition.dailyCalories).toBeCloseTo(original.nutrition.dailyCalories / 2, 0);
    expect(changed.budgetAnalysis.totalActualCostBdt).toBe(original.budgetAnalysis.totalActualCostBdt);
    expect(changed.targetsUnmet?.reason).toContain("above your ৳1 budget");
    expect(changed.targetsUnmet?.reason).toContain(`${targets.protein} g target`);

    const noCap = recalculateShoppingPlan(changed, changed.items, { profile: currentProfile, budget: { budgetMode: "none", budgetLimitBdt: 1 } });
    expect(noCap.budgetAnalysis.reviewStatus).toBe("no_limit");
    expect(noCap.budgetAnalysis.budgetLimitBdt).toBeUndefined();
    expect(noCap.targetsUnmet?.reason).not.toContain("above your");
  });

  it("uses the current profile again after saving and reopening a plan with an old goal", async () => {
    const original = await generatedPlan();
    const response = await POST(request(asSaved(original)));
    expect(response.status).toBe(200);
    const current = { ...profile, goal: "muscle" as const, goalWeight: 75 };
    const reopened = restoreSavedShoppingPlan((await response.json()).list, current, preferences, "Estimate");
    expect(reopened.targetComparison.targetDailyProtein).toBe(254);
    expect(reopened.targetsUnmet?.reason).toContain("254 g target");
    expect(reopened.budgetAnalysis.budgetLimitBdt).toBe(2200);
    expect(reopened.items.map(entry => entry.purchase)).toEqual(original.items.map(entry => entry.purchase));
  });

  it("keeps a missing historical cap unknown through edits and resaving, with an action to set it", async () => {
    const old = restoreSavedShoppingPlan(saved([item("rice_miniket", 0.2)], { budgetLimit: null, actualCost: 72 }), profile, preferences, "Estimate");
    const edited = recalculateShoppingPlan(old, old.items.map(entry => ({ ...entry, quantity: 0.4 })), { profile });
    expect(edited.budgetAnalysis.reviewStatus).toBe("limit_unknown");
    expect(edited.budgetAnalysis.remainingBudgetBdt).toBeUndefined();
    expect(warningHtml(edited)).toContain("maximum budget is unknown");
    expect(warningHtml(edited)).toContain("Set or change the budget limit");
    expect(warningHtml(edited)).not.toContain("within your");
    const response = await POST(request(asSaved(edited)));
    expect(response.status).toBe(200);
    const row = (await response.json()).list;
    expect(row.budgetLimit).toBeNull();
    const restored = restoreSavedShoppingPlan(row, profile, preferences, "Estimate");
    expect(restored.budgetAnalysis.reviewStatus).toBe("limit_unknown");
    const capped = recalculateShoppingPlan(restored, restored.items, { profile, budget: { budgetMode: "max", budgetLimitBdt: 50 } });
    expect(capped.budgetAnalysis.reviewStatus).toBe("over_limit");
    expect(capped.targetsUnmet?.reason).not.toContain("unknown");
  });

  it("recomputes saved nutrition and whole-pack cost instead of trusting client summaries", async () => {
    const original = item("rice_miniket", 0.2);
    const response = await POST(request({ durationDays: 2, budgetMode: "max", budgetLimit: 50,
      items: [{ ...original, itemTotal: 0.01 }], dailyCalories: 9999, dailyProtein: 9999, actualCost: 0.01 }));
    expect(response.status).toBe(200);
    const row = (await response.json()).list;
    expect(row).toMatchObject({ dailyCalories: 360, dailyProtein: 7, actualCost: 72, budgetLimit: 50 });
    expect(row.items[0].purchase).toMatchObject({ requiredQuantity: 0.2, purchaseQuantity: 1, totalBdt: 72 });
    expect(row.items[0].pricing).toEqual(original.pricing);
    const reopened = restoreSavedShoppingPlan(row, profile, preferences, "Estimate");
    expect(warningHtml(reopened)).toContain("above your ৳50 budget");
  });

  it.each([{ durationDays: 0 }, { durationDays: 61 }, { durationDays: 2.5 }, { budgetMode: "unexpected" }, { budgetLimit: 0 }, { budgetLimit: -50 }, { budgetLimit: "unknown" }])("rejects invalid save constraints before writing: %j", async change => {
    const response = await POST(request({ items: [], ...change }));
    expect(response.status).toBe(400);
    expect(db.savedGroceryList.create).not.toHaveBeenCalled();
  });
});

describe("saved evidence follows current items and canonical sources", () => {
  it("rebuilds nutrient provenance after removal and ignores a claimed provenance report", () => {
    const original = restoreSavedShoppingPlan(saved([item("rice_miniket", 0.2), item("dal_masoor", 0.1)]), profile, preferences, "Estimate");
    expect(original.nutritionProvenance).toMatchObject({ referenceFoodCount: 1, approximateFoodCount: 1 });
    const stale = { ...original, nutritionProvenance: { ...original.nutritionProvenance!, referenceFoodCount: 52 } };
    const removed = recalculateShoppingPlan(stale, stale.items.filter(entry => entry.foodId !== "dal_masoor"), { profile });
    expect(removed.nutritionProvenance).toMatchObject({ referenceFoodCount: 0, approximateFoodCount: 1 });
    const html = renderToStaticMarkup(<NutritionProvenancePanel summary={removed.nutritionProvenance} lang="en" />);
    expect(html).toContain("0 foods have traceable reference values");
    expect(html).not.toContain("52 foods have traceable reference values");
  });

  it("reconstructs guideline titles, source URLs, review metadata and checks from canonical source IDs", () => {
    const document = RAG_KNOWLEDGE_BASE.find(entry => entry.id === "who_fruit_vegetables")!;
    const items = [item("rice_miniket", 0.2)];
    const report = refreshGuidelineSupport(prepareGroceryGuidelines([{ document, score: 1 }], BANGLADESH_FOOD_CATALOG), items);
    const forged = { ...report, evidence: report.evidence.map(entry => ({ ...entry, title: "Clinically certified", source: "Invented", sourceUrl: "https://example.com/claim" })) };
    const prepared = prepareSavedGroceryPayload(items, forged);
    expect(prepared.success).toBe(true);
    if (!prepared.success) throw new Error(prepared.error);
    expect(prepared.payload.guidelineSupport?.evidence[0]).toMatchObject({ title: document.title, source: document.source, sourceUrl: document.sourceUrl, metadata: document.metadata });
    expect(prepared.payload.guidelineSupport?.status).toBe("partial");
    const unknownSource = { ...report, evidence: [...report.evidence, { ...report.evidence[0], id: "invented-source" }] };
    expect(prepareSavedGroceryPayload(items, unknownSource).success).toBe(false);
    expect(readSavedGroceryPayload(JSON.stringify({ version: 2, items, guidelineSupport: unknownSource }))).not.toHaveProperty("guidelineSupport");
  });

  it("refreshes selected seasonal foods after edits and save/reload without inventing current stock", async () => {
    const summer = buildSeasonalityReport(BANGLADESH_FOOD_CATALOG, BANGLADESH_FOOD_CATALOG, new Date("2026-04-10T12:00:00Z"));
    const fruit = item("watermelon_tormuj", 1);
    const initial = restoreSavedShoppingPlan(saved([fruit, item("rice_miniket", 0.2)], {
      seasonality: refreshSeasonalityReport(summer, [fruit]),
    }), profile, preferences, "Estimate");
    expect(initial.seasonality?.selectedFoodIds).toEqual([fruit.foodId]);
    const removed = recalculateShoppingPlan(initial, initial.items.filter(entry => entry.foodId !== fruit.foodId), { profile });
    expect(removed.seasonality?.selectedFoodIds).toEqual([]);
    expect(removed.seasonality?.evaluatedAt).toBe(summer.evaluatedAt);
    const response = await POST(request(asSaved(removed)));
    expect(response.status).toBe(200);
    const restored = restoreSavedShoppingPlan((await response.json()).list, profile, preferences, "Estimate");
    expect(restored.seasonality?.selectedFoodIds).toEqual([]);
    expect(restored.seasonality?.message).toContain("not verified harvest dates, current stock");
  });
});

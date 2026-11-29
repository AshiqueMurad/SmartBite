import { afterEach, expect, it, vi } from "vitest";
import { purchaseFromSnapshot } from "../src/lib/purchase-cost";
import { prepareSavedGroceryPayload, readSavedGroceryPayload } from "../src/lib/saved-grocery-payload";
import { aiGroceryPlannerService, type GroceryPlannerInput } from "../src/lib/services/ai-grocery";
import { clearHistoricalPrices, setHistoricalPrices } from "../src/lib/services/historical-prices";
import { clearStockCache } from "../src/lib/services/stock-check";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  clearHistoricalPrices();
  clearStockCache();
});

it("keeps the request's source through optimization and saving, and withholds invented live claims", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  let sentCatalog: { id: string; priceSource: string; packOptions: unknown[] }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const envelope = JSON.parse(String(init.body));
    sentCatalog = JSON.parse(envelope.contents[0].parts[0].text).catalog;
    // A concurrent update during model generation must not silently change the
    // source used by optimization or the final basket after the prompt was sent.
    setHistoricalPrices(new Map([["rice_miniket", {
      foodId: "rice_miniket", commodity: "Rice", unitPriceBdt: 1000,
      sampleSize: 1, windowStart: "2020-01-01", windowEnd: "2020-01-01",
    }]]));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      items: [{ foodId: "rice_miniket", quantity: 0.2, reasonEn: "Available now at a guaranteed live price.", reasonBn: "ভাতের উপকরণ।" }],
    }) }] } }] }), { status: 200 });
  }));
  const input: GroceryPlannerInput = {
    userContext: { age: 30, gender: "female", height: 160, currentWeight: 60, goalWeight: 60, activityLevel: "moderate", goal: "maintain" },
    healthGoal: "Balanced meals", durationDays: 1, budgetMode: "max", budgetLimitBdt: 1000,
    foodInspirations: ["rice"],
    preferences: { allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [] },
  };
  const plan = await aiGroceryPlannerService.generatePlan(input);
  const sentRice = sentCatalog.find(food => food.id === "rice_miniket");
  expect(sentRice).toMatchObject({ priceSource: "static_benchmark" });
  expect(sentRice?.packOptions).toEqual([{ size: 1, priceBdt: 72 }, { size: 5, priceBdt: 350 }]);
  const rice = plan.items.find(item => item.foodId === "rice_miniket")!;
  expect(rice.pricing?.evidence.source).toBe("static_benchmark");
  expect(rice.pricing?.evidence.observedAt).toBeNull();
  expect(rice.purchase).toEqual(purchaseFromSnapshot(rice.quantity, rice.pricing!));
  expect(rice.itemTotal).toBe(rice.purchase?.totalBdt);
  expect(rice.selectionReason).toMatch(/^Selected from your allowed foods/);
  expect(rice.selectionReason).not.toMatch(/live price|available now/i);
  expect(plan.budgetAnalysis.totalActualCostBdt).toBeLessThanOrEqual(1000);

  const saved = prepareSavedGroceryPayload(plan.items, plan.guidelineSupport);
  expect(saved.success).toBe(true);
  if (!saved.success) throw new Error(saved.error);
  const restored = readSavedGroceryPayload(JSON.stringify(saved.payload));
  const restoredRice = restored.items.find(item => Boolean(item && typeof item === "object" && "foodId" in item && item.foodId === "rice_miniket"));
  expect(restoredRice).toMatchObject({ pricing: rice.pricing, purchase: rice.purchase, itemTotal: rice.itemTotal });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ generatePlan: vi.fn(), inventory: vi.fn() }));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: async () => ({ userId: "profile-user" }) }));
vi.mock("@/lib/auth/rate-limit", () => ({ aiRateLimit: async () => null }));
vi.mock("@/lib/services/price-history", () => ({ ensureHistoricalPrices: () => {} }));
vi.mock("@/lib/services/stock-check", () => ({ getInventorySnapshot: mocks.inventory }));
vi.mock("@/lib/services/basket-context", () => ({ buildBasketContext: async () => ({ tip: "", offers: [] }) }));
vi.mock("@/lib/services/ai-grocery", () => ({ aiGroceryPlannerService: { generatePlan: mocks.generatePlan } }));
vi.mock("@/lib/services/rag-nutrition", () => ({ ragNutritionService: {} }));
vi.mock("@/lib/db", () => ({ db: { userFoodPreference: { findUnique: async () => null } } }));

import { POST } from "../src/app/api/grocery/generate/route";
import { handleMCPToolCall, SMARTBITE_MCP_TOOLS } from "../src/lib/mcp/server";

const profile = {
  gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 75,
  activityLevel: "moderate", goal: "muscle",
};
const request = (userContext: unknown, extra: Record<string, unknown> = {}) => new NextRequest("http://localhost/api/grocery/generate", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ healthGoal: "weight loss", userContext, durationDays: 7, budgetMode: "none", ...extra }),
});

beforeEach(() => {
  mocks.generatePlan.mockReset();
  mocks.generatePlan.mockResolvedValue({ items: [] });
  mocks.inventory.mockReset().mockResolvedValue({ stockByFoodId: {}, summary: undefined });
});

describe("grocery API structured-profile validation", () => {
  it("keeps the supplied structured goal despite conflicting free text and stale targets", async () => {
    const response = await POST(request({ ...profile, dailyCalories: 2602, protein: 130 }, { mealContext: "  tofu bowl  " }));
    expect(response.status).toBe(200);
    expect(mocks.generatePlan.mock.calls[0][0]).toMatchObject({
      userContext: profile, healthGoal: "weight loss", mealContext: "tofu bowl",
    });
    expect(mocks.generatePlan.mock.calls[0][0].userContext).toEqual(profile);
  });

  it.each([undefined, {}, { ...profile, goal: undefined }, { ...profile, goal: "weight loss" },
    { ...profile, goalWeight: undefined }, { ...profile, gender: "unknown" },
    { ...profile, activityLevel: "unknown" }, { ...profile, age: 0 },
  ])("rejects an incomplete or invalid profile instead of deriving a goal from text", async userContext => {
    const response = await POST(request(userContext));
    expect(response.status).toBe(400);
    expect(mocks.generatePlan).not.toHaveBeenCalled();
  });
});

describe("MCP grocery profile contract", () => {
  it("requires the full user context in the advertised tool schema", () => {
    const tool = SMARTBITE_MCP_TOOLS.find(tool => tool.name === "generate_localized_grocery_plan")!;
    expect(tool.parameters.required).toContain("userContext");
  });

  it("rejects missing profiles rather than inventing a default person", async () => {
    await expect(handleMCPToolCall("generate_localized_grocery_plan", { healthGoal: "muscle gain" }, "profile-user")).rejects.toThrow("userContext");
    expect(mocks.generatePlan).not.toHaveBeenCalled();
  });

  it("passes a validated structured profile to the same grocery service", async () => {
    await handleMCPToolCall("generate_localized_grocery_plan", { healthGoal: "weight loss", userContext: profile }, "profile-user");
    expect(mocks.generatePlan.mock.calls[0][0].userContext).toEqual(profile);
  });
});

describe("HTTP and MCP share trusted inventory ingestion", () => {
  const stock = {
    foodId: "rice_miniket", name: "Miniket Rice", url: "https://shop.example.org/rice", status: "Out of stock",
    checkedAt: "2026-11-29T12:00:00Z", observedAt: "2026-11-29T11:59:00Z", expiresAt: Date.parse("2026-11-29T12:10:00Z"),
    freshness: "fresh", source: { id: "test-store", name: "Test retailer", kind: "retailer_feed", url: "https://shop.example.org/", storeId: "dhaka-store", storeName: "Dhaka test store", locality: { country: "BD", city: "Dhaka" } },
    productId: "RICE-5", productName: "Miniket Rice 5kg", packPriceBdt: 350, packSize: 5, standardUnit: "kg",
  };
  const snapshot = {
    stockByFoodId: { rice_miniket: stock },
    summary: { catalogCount: 52, mappedCount: 1, verifiedCount: 1, inStockCount: 0, outOfStockCount: 1, staleCount: 0, unverifiedCount: 51, checkedAt: stock.checkedAt, locality: stock.source.locality, sources: [] },
  };
  it.each(["http", "mcp"])("passes the same source/expiry/status metadata through %s and ignores client stock claims", async (transport) => {
    mocks.inventory.mockResolvedValue(snapshot);
    const spoofed = { stockByFoodId: { rice_miniket: "In stock" }, inventorySummary: { verifiedCount: 52 } };
    if (transport === "http") expect((await POST(request(profile, spoofed))).status).toBe(200);
    else await handleMCPToolCall("generate_localized_grocery_plan", { userContext: profile, healthGoal: "balanced food choices", ...spoofed }, "profile-user");
    expect(mocks.inventory).toHaveBeenCalledTimes(1);
    expect(mocks.inventory.mock.calls[0][0]).toHaveLength(52);
    expect(mocks.generatePlan.mock.calls[0][0]).toMatchObject({
      stockByFoodId: { rice_miniket: "Out of stock" }, stockInfoByFoodId: snapshot.stockByFoodId, inventorySummary: snapshot.summary,
    });
  });
});

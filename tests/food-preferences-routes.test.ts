import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createSessionToken, SESSION_COOKIE } from "../src/lib/auth/session";

const mocks = vi.hoisted(() => ({
  db: { user: { findUnique: vi.fn() }, userFoodPreference: { findUnique: vi.fn(), upsert: vi.fn() } },
  generatePlan: vi.fn(), generateDietaryPivot: vi.fn(), stock: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: mocks.db }));
vi.mock("@/lib/auth/rate-limit", () => ({ aiRateLimit: async () => null }));
vi.mock("@/lib/services/price-history", () => ({ ensureHistoricalPrices: () => {} }));
vi.mock("@/lib/services/stock-check", () => ({ getInventorySnapshot: mocks.stock }));
vi.mock("@/lib/services/basket-context", () => ({ buildBasketContext: async () => ({ tip: "", offers: [] }) }));
vi.mock("@/lib/services/ai-grocery", () => ({ aiGroceryPlannerService: { generatePlan: mocks.generatePlan } }));
vi.mock("@/lib/services/rag-nutrition", () => ({ ragNutritionService: { generateDietaryPivot: mocks.generateDietaryPivot } }));

import { GET, PUT } from "../src/app/api/grocery/preferences/route";
import { POST as generate } from "../src/app/api/grocery/generate/route";
import { POST as mcp } from "../src/app/api/mcp/route";
import { DEFAULT_FOOD_PREFERENCES, type FoodPreferences } from "../src/lib/food-preferences";

const profile = {
  gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 75,
  activityLevel: "moderate", goal: "muscle",
};
const savedPreferences: FoodPreferences = {
  allergies: ["egg"], intolerances: ["lactose"], dietaryRestrictions: ["halal"], dislikedFoods: ["okra"], defaultBudgetMode: "cheapest",
};
const stored = (preferences: FoodPreferences = savedPreferences) => ({
  userId: "account-a",
  allergies: JSON.stringify(preferences.allergies),
  intolerances: JSON.stringify(preferences.intolerances),
  dietaryRestrictions: JSON.stringify(preferences.dietaryRestrictions),
  dislikedFoods: JSON.stringify(preferences.dislikedFoods),
  defaultBudgetMode: preferences.defaultBudgetMode,
});
let savedRows: Map<string, ReturnType<typeof stored>>;

const request = (path: string, method: string, body?: unknown) => new NextRequest(`http://localhost${path}`, {
  method,
  headers: { "content-type": "application/json", cookie: `${SESSION_COOKIE}=${createSessionToken("account-a")}` },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const generateRequest = (extra: Record<string, unknown> = {}) => request("/api/grocery/generate", "POST", {
  userContext: profile, healthGoal: "muscle gain", durationDays: 7, budgetMode: "none", foodInspirations: ["eggs"], ...extra,
});
const mcpRequest = (tool: string, extra: Record<string, unknown> = {}) => request("/api/mcp", "POST", {
  tool, arguments: { userContext: profile, healthGoal: "muscle gain", mealName: "Eggs and rice", ingredients: ["eggs", "rice"], ...extra },
});

beforeEach(() => {
  vi.clearAllMocks();
  savedRows = new Map([["account-a", stored()], ["account-b", stored({ ...savedPreferences, allergies: ["fish"] })]]);
  mocks.db.user.findUnique.mockImplementation(async ({ where }) => savedRows.has(where.id) ? { id: where.id } : null);
  mocks.db.userFoodPreference.findUnique.mockImplementation(async ({ where }) => savedRows.get(where.userId) ?? null);
  mocks.db.userFoodPreference.upsert.mockImplementation(async ({ where, create, update }) => {
    const prior = savedRows.get(where.userId);
    const next = prior ? { ...prior, ...update } : create;
    savedRows.set(where.userId, next);
    return next;
  });
  mocks.generatePlan.mockReset().mockResolvedValue({ items: [] });
  mocks.generateDietaryPivot.mockReset().mockReturnValue({ localizedMarketPivot: { suggestedIngredients: [] } });
  mocks.stock.mockReset().mockResolvedValue({ stockByFoodId: {}, summary: undefined });
});

describe("preferences API read and save behavior", () => {
  it("loads only the session account, ignoring an alternate account in the URL", async () => {
    const response = await GET(request("/api/grocery/preferences?userId=account-b", "GET"));
    expect(response.status).toBe(200);
    expect((await response.json()).preferences).toEqual(savedPreferences);
    expect(mocks.db.userFoodPreference.findUnique).toHaveBeenCalledWith({ where: { userId: "account-a" } });
  });

  it("returns valid defaults for an account without a saved preference record", async () => {
    mocks.db.userFoodPreference.findUnique.mockResolvedValue(null);
    const response = await GET(request("/api/grocery/preferences", "GET"));
    expect(response.status).toBe(200);
    expect((await response.json()).preferences).toEqual(DEFAULT_FOOD_PREFERENCES);
  });

  it.each(["read_failure", "corrupt_json", "malformed_list"])("returns an explicit 503 for %s instead of defaults", async scenario => {
    if (scenario === "read_failure") mocks.db.userFoodPreference.findUnique.mockRejectedValue(new Error("unavailable"));
    else mocks.db.userFoodPreference.findUnique.mockResolvedValue({ ...stored(), allergies: scenario === "corrupt_json" ? "broken" : "{}" });
    const response = await GET(request("/api/grocery/preferences", "GET"));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false, code: "PREFERENCES_UNAVAILABLE" });
  });

  it("accepts an intentional complete empty save and keeps it empty on the next read", async () => {
    const empty = { allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [], defaultBudgetMode: "none" };
    const response = await PUT(request("/api/grocery/preferences", "PUT", empty));
    expect(response.status).toBe(200);
    expect((await response.json()).preferences).toEqual(empty);
    expect((await (await GET(request("/api/grocery/preferences", "GET"))).json()).preferences).toEqual(empty);
  });

  it("saves only for the session account and preserves budget mode when omitted", async () => {
    const { defaultBudgetMode: _omitted, ...update } = savedPreferences;
    const response = await PUT(request("/api/grocery/preferences", "PUT", { ...update, allergies: [" shellfish "], userId: "account-b" }));
    expect(response.status).toBe(200);
    expect((await response.json()).preferences).toEqual({ ...savedPreferences, allergies: ["shellfish"] });
    expect(savedRows.get("account-b")?.allergies).toBe('["fish"]');
    expect(mocks.db.userFoodPreference.upsert.mock.calls[0][0].where).toEqual({ userId: "account-a" });
  });

  it.each([
    { allergies: [] },
    { ...savedPreferences, allergies: "egg" },
    { ...savedPreferences, intolerances: null },
    { ...savedPreferences, dislikedFoods: [42] },
    { ...savedPreferences, defaultBudgetMode: "invalid" },
  ])("rejects a malformed or incomplete save without changing the stored preferences", async body => {
    const before = stored();
    const response = await PUT(request("/api/grocery/preferences", "PUT", body));
    expect(response.status).toBe(400);
    expect(mocks.db.userFoodPreference.upsert).not.toHaveBeenCalled();
    expect(savedRows.get("account-a")).toEqual(before);
  });

  it("rejects invalid JSON without a write", async () => {
    const response = await PUT(new NextRequest("http://localhost/api/grocery/preferences", {
      method: "PUT", headers: { cookie: `${SESSION_COOKIE}=${createSessionToken("account-a")}` }, body: "{bad json",
    }));
    expect(response.status).toBe(400);
    expect(mocks.db.userFoodPreference.upsert).not.toHaveBeenCalled();
  });

  it("makes save failure observable and leaves existing preferences intact", async () => {
    mocks.db.userFoodPreference.upsert.mockRejectedValue(new Error("write unavailable"));
    const response = await PUT(request("/api/grocery/preferences", "PUT", { ...savedPreferences, allergies: [] }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false, code: "PREFERENCES_SAVE_FAILED" });
    expect(savedRows.get("account-a")).toEqual(stored());
  });
});

describe("generation always uses the authenticated saved snapshot", () => {
  it.each([{ allergies: [] }, { allergies: ["fish"] }])("ignores client allergy overrides $allergies and a client account ID", async ({ allergies }) => {
    const response = await generate(generateRequest({
      userId: "account-b", preferences: { allergies, intolerances: [], dietaryRestrictions: [], dislikedFoods: [] },
    }));
    expect(response.status).toBe(200);
    expect(mocks.generatePlan.mock.calls[0][0]).toMatchObject({
      userId: "account-a", userContext: profile, preferences: savedPreferences,
    });
    expect(mocks.generatePlan.mock.calls[0][0].preferences.allergies).toEqual(["egg"]);
  });

  it.each(["read_failure", "corrupt_json"])("stops generation before stock or AI calls for %s", async scenario => {
    if (scenario === "read_failure") mocks.db.userFoodPreference.findUnique.mockRejectedValue(new Error("unavailable"));
    else mocks.db.userFoodPreference.findUnique.mockResolvedValue({ ...stored(), allergies: "not JSON" });
    const response = await generate(generateRequest({ preferences: DEFAULT_FOOD_PREFERENCES }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false, code: "PREFERENCES_UNAVAILABLE" });
    expect(mocks.stock).not.toHaveBeenCalled();
    expect(mocks.generatePlan).not.toHaveBeenCalled();
  });

  it("allows a valid empty saved preference record without restoring defaults", async () => {
    const empty: FoodPreferences = { allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [], defaultBudgetMode: "none" };
    savedRows.set("account-a", stored(empty));
    const response = await generate(generateRequest());
    expect(response.status).toBe(200);
    expect(mocks.generatePlan.mock.calls[0][0].preferences).toEqual(empty);
  });

  it("passes session-owned saved restrictions into MCP grocery generation", async () => {
    const response = await mcp(mcpRequest("generate_localized_grocery_plan", { userId: "account-b", preferences: DEFAULT_FOOD_PREFERENCES }));
    expect(response.status).toBe(200);
    expect(mocks.generatePlan.mock.calls[0][0]).toMatchObject({ userId: "account-a", userContext: profile, preferences: savedPreferences });
  });

  it("passes session-owned saved restrictions into MCP meal pivots", async () => {
    const response = await mcp(mcpRequest("get_dietary_pivot", { userId: "account-b", allergies: [], preferences: DEFAULT_FOOD_PREFERENCES }));
    expect(response.status).toBe(200);
    expect(mocks.generateDietaryPivot.mock.calls[0][0]).toMatchObject({
      allergies: ["egg"], intolerances: ["lactose"], dietaryRestrictions: ["halal"], dislikedFoods: ["okra"],
    });
    expect(mocks.db.userFoodPreference.findUnique).toHaveBeenCalledWith({ where: { userId: "account-a" } });
  });

  it.each(["generate_localized_grocery_plan", "get_dietary_pivot"])("returns 503 and skips MCP tool %s on a failed preference read", async tool => {
    mocks.db.userFoodPreference.findUnique.mockRejectedValue(new Error("unavailable"));
    const response = await mcp(mcpRequest(tool));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false, code: "PREFERENCES_UNAVAILABLE" });
    expect(mocks.generatePlan).not.toHaveBeenCalled();
    expect(mocks.generateDietaryPivot).not.toHaveBeenCalled();
  });

  it("preserves and reports an unsupported saved restriction instead of accepting empty client arrays", async () => {
    savedRows.set("account-a", stored({ ...savedPreferences, intolerances: ["FODMAP"] }));
    const response = await generate(generateRequest({ preferences: DEFAULT_FOOD_PREFERENCES }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      success: false, code: "UNSUPPORTED_NUTRITION_CAPABILITY", unsupportedCapabilities: ["fodmap"], messageBn: expect.any(String),
    });
    expect(mocks.stock).not.toHaveBeenCalled();
    expect(mocks.generatePlan).not.toHaveBeenCalled();
  });

  it.each(["generate_localized_grocery_plan", "get_dietary_pivot"])("forwards unsupported saved restrictions through MCP tool %s", async tool => {
    savedRows.set("account-a", stored({ ...savedPreferences, dietaryRestrictions: ["low-FODMAP"] }));
    const response = await mcp(mcpRequest(tool, { preferences: DEFAULT_FOOD_PREFERENCES }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "UNSUPPORTED_NUTRITION_CAPABILITY", unsupportedCapabilities: ["fodmap"] });
    expect(mocks.generatePlan).not.toHaveBeenCalled();
    expect(mocks.generateDietaryPivot).not.toHaveBeenCalled();
  });

  it("rejects an explicit unsupported health goal before grocery generation", async () => {
    const response = await generate(generateRequest({ healthGoal: "low-sodium meal plan" }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "UNSUPPORTED_NUTRITION_CAPABILITY", unsupportedCapabilities: ["sodium_limits"] });
    expect(mocks.generatePlan).not.toHaveBeenCalled();
  });

  it("rejects unsupported coaching goals through the MCP meal tool", async () => {
    const response = await mcp(mcpRequest("get_dietary_pivot", { userGoal: "diabetic-friendly meals" }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "UNSUPPORTED_NUTRITION_CAPABILITY", unsupportedCapabilities: ["glycemic_management"] });
    expect(mocks.generateDietaryPivot).not.toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  sharp: vi.fn(),
  enrich: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { userFoodPreference: { findUnique: mocks.findUnique } } }));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: async () => ({ userId: "preference-owner" }) }));
vi.mock("@/lib/auth/rate-limit", () => ({ aiRateLimit: async () => null }));
vi.mock("@/lib/services/free-vision", () => ({ recognizeFoodsScored: vi.fn() }));
vi.mock("@/lib/services/price-history", () => ({ ensureHistoricalPrices: () => {} }));
vi.mock("@/lib/services/nutrition-sources", () => ({ enrichIngredients: mocks.enrich }));
vi.mock("sharp", () => ({ default: mocks.sharp }));

import { POST as scan } from "../src/app/api/scan-meal/route";
import { POST as pivot } from "../src/app/api/dietary-pivot/route";

const profile = {
  gender: "male", age: 30, height: 170, currentWeight: 80, goalWeight: 85,
  activityLevel: "moderate", goal: "muscle", dailyCalories: 999, protein: 1, carbs: 1, fat: 1,
};
const meal = {
  mealName: "Rice bowl", portionSize: "one bowl", confidence: 0.8,
  totalCalories: 700, protein: 6, carbs: 140, fat: 2, sugar: 0, fiber: 2,
  ingredients: [{ name: "rice", quantity: "one bowl", calories: 700 }],
  insights: ["Confirm the portion size."],
};
function saved(overrides: Record<string, unknown> = {}) {
  return { allergies: "[]", intolerances: "[]", dietaryRestrictions: "[]", dislikedFoods: "[]", defaultBudgetMode: "max", ...overrides };
}
const request = (route: "scan" | "pivot", extra: Record<string, unknown> = {}) => new NextRequest(`http://localhost/api/${route === "scan" ? "scan-meal" : "dietary-pivot"}`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify(route === "scan"
    ? { image: "data:image/png;base64,aW1hZ2U=", profile, ...extra }
    : { mealName: "Rice bowl", ingredients: ["rice"], profile, ...extra }),
});
const modelReply = (result: unknown) => {
  const network = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }] })));
  vi.stubGlobal("fetch", network);
  return network;
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.findUnique.mockResolvedValue(saved());
  mocks.enrich.mockResolvedValue([]);
  mocks.sharp.mockImplementation(() => {
    const chain = { rotate: () => chain, resize: () => chain, jpeg: () => chain, toBuffer: async () => Buffer.from("normalized") };
    return chain;
  });
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("GOOGLE_API_KEY", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe.each(["scan", "pivot"] as const)("%s requires authoritative preferences", route => {
  const post = route === "scan" ? scan : pivot;

  it("fails explicitly before any image/provider request when the preference read fails", async () => {
    mocks.findUnique.mockRejectedValue(new Error("database temporarily offline"));
    const network = modelReply(meal);
    const response = await post(request(route));
    const data = await response.json();
    expect(response.status).toBe(503);
    expect(data.code).toBe("PREFERENCES_UNAVAILABLE");
    expect(data.error).toContain("saved food preferences could not be loaded");
    expect(network).not.toHaveBeenCalled();
    expect(mocks.sharp).not.toHaveBeenCalled();
  });

  it.each([
    { allergies: "not-json" },
    { intolerances: '{"milk":true}' },
    { dietaryRestrictions: '["vegan", 5]' },
    { dislikedFoods: "null" },
  ])("does not turn corrupt preferences into an empty safe-looking set (%j)", async corrupted => {
    mocks.findUnique.mockResolvedValue(saved(corrupted));
    const network = modelReply(meal);
    const response = await post(request(route));
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe("PREFERENCES_UNAVAILABLE");
    expect(network).not.toHaveBeenCalled();
    expect(mocks.sharp).not.toHaveBeenCalled();
  });

  it("rejects a saved low-FODMAP restriction before generating advice", async () => {
    mocks.findUnique.mockResolvedValue(saved({ dietaryRestrictions: '["low-FODMAP"]' }));
    const network = modelReply(meal);
    const response = await post(request(route));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ success: false, code: "UNSUPPORTED_NUTRITION_CAPABILITY", unsupportedCapabilities: ["fodmap"] });
    expect(network).not.toHaveBeenCalled();
    expect(mocks.sharp).not.toHaveBeenCalled();
  });

  it.each(["low sodium", "diabetic-friendly"])("does not treat an unsupported %s request as implemented", async healthGoal => {
    const network = modelReply(meal);
    const response = await post(request(route, { healthGoal }));
    expect(response.status).toBe(422);
    expect((await response.json()).code).toBe("UNSUPPORTED_NUTRITION_CAPABILITY");
    expect(network).not.toHaveBeenCalled();
  });
});

describe("scan model output preference checks", () => {
  it("uses the same current profile targets in the model prompt and deterministic result", async () => {
    const network = modelReply(meal);
    const data = await (await scan(request("scan"))).json();
    const call = network.mock.calls[0] as unknown as [string, RequestInit];
    const prompt = JSON.parse(String(call[1].body)).systemInstruction.parts[0].text;
    expect(prompt).toContain("Daily targets: 2962 kcal, protein 259 g");
    expect(prompt).not.toContain("999 kcal");
    expect(data.result.personalization.dailyTargets).toEqual({ kcal: 2962, protein: 259 });
  });

  it("rejects incomplete profiles before asking the vision model for personal advice", async () => {
    const network = modelReply(meal);
    const response = await scan(request("scan", { profile: { goal: "muscle" } }));
    expect(response.status).toBe(400);
    expect(network).not.toHaveBeenCalled();
  });

  it("removes forbidden model protein suggestions and fixed fallbacks for a vegan with egg/fish allergies", async () => {
    mocks.findUnique.mockResolvedValue(saved({ allergies: '["egg","fish"]', dietaryRestrictions: '["vegan"]' }));
    modelReply({ ...meal, insights: ["Confirm the portion size.", "Add eggs, fish, chicken or dal for protein."], dietaryPivot: { orderSwap: "Add chicken.", marketStaples: ["rice", "egg", "fish", "milk"] } });
    const response = await scan(request("scan", { userId: "someone-else", allergies: [], dietaryRestrictions: [] }));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(mocks.findUnique).toHaveBeenCalledWith({ where: { userId: "preference-owner" } });
    expect(data.result.insights).toContain("Confirm the portion size.");
    expect(data.result.insights.join(" ")).not.toMatch(/Add eggs|Add chicken|fish, chicken/);
    expect(data.result.insights.find((text: string) => text.startsWith("Protein is low"))).not.toMatch(/egg|fish|chicken|milk/i);
    expect(data.result.dietaryPivot.marketStaples).toEqual(["Miniket Rice (Medium Grain)"]);
    expect(data.result.dietaryPivot.orderSwap).toBeUndefined();
  });

  it("suppresses even unnamed praise of a meal that conflicts with an allergy", async () => {
    mocks.findUnique.mockResolvedValue(saved({ allergies: '["egg"]' }));
    modelReply({ ...meal, mealName: "Egg and rice", ingredients: [{ name: "egg", quantity: "one", calories: 80 }], insights: ["This is perfect for you. Eat it every day."], dietaryPivot: { orderSwap: "Enjoy this whole dish.", marketStaples: ["rice"] } });
    const data = await (await scan(request("scan"))).json();
    expect(data.result.insights.join(" ")).toContain("Do not eat this meal");
    expect(data.result.insights.join(" ")).not.toMatch(/perfect for you|Eat it every day|Enjoy this/);
    expect(data.result.dietaryPivot).toBeUndefined();
    expect(data.result.ingredients[0].name).toBe("egg");
  });

  it("uses the meal name and sourced allergens when the model ingredient list omits a conflict", async () => {
    mocks.findUnique.mockResolvedValue(saved({ allergies: '["fish"]' }));
    modelReply({ ...meal, mealName: "Fish with rice", insights: ["Eat this daily."] });
    const data = await (await scan(request("scan"))).json();
    expect(data.result.personalization.allergyAlerts.length).toBeGreaterThan(0);
    expect(data.result.insights).not.toContain("Eat this daily.");
  });

  it.each([
    { preferences: { dietaryRestrictions: '["vegan"]' }, advice: "Add butter and cream to the rice." },
    { preferences: { intolerances: '["lactose"]' }, advice: "Stir cheese into the rice." },
    { preferences: { dislikedFoods: '["tomato"]' }, advice: "Add tomatoes to the rice." },
  ])("suppresses dairy/diet/dislike contradictions in otherwise compatible scans (%j)", async ({ preferences, advice }) => {
    mocks.findUnique.mockResolvedValue(saved(preferences));
    modelReply({ ...meal, insights: ["Confirm the portion size.", advice], dietaryPivot: { orderSwap: advice } });
    const data = await (await scan(request("scan"))).json();
    expect(data.result.insights).not.toContain(advice);
    expect(data.result.insights).toContain("Confirm the portion size.");
    expect(data.result.dietaryPivot).toBeUndefined();
  });

  it("does not supply a generic animal-protein recommendation when the model leaves its pivot empty", async () => {
    mocks.findUnique.mockResolvedValue(saved({ dietaryRestrictions: '["vegan"]' }));
    modelReply({ ...meal, dietaryPivot: {} });
    const data = await (await scan(request("scan"))).json();
    expect(data.result.dietaryPivot).toBeUndefined();
    expect(JSON.stringify(data.result)).not.toMatch(/Sonali Chicken|Choose grilled protein/);
  });
});

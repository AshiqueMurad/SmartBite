import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/require-user", () => ({ requireUser: vi.fn(async () => ({ userId: "test-user" })) }));
vi.mock("@/lib/auth/rate-limit", () => ({ aiRateLimit: vi.fn(async () => null) }));
vi.mock("@/lib/services/user-context", () => ({
  loadUserContext: vi.fn(async () => ({ profile: null, allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [] })),
  describeUserContext: vi.fn(() => ""),
}));
vi.mock("@/lib/services/price-history", () => ({ ensureHistoricalPrices: vi.fn() }));
import { POST } from "../src/app/api/dietary-pivot/route";

function request(body: unknown) {
  return new NextRequest("http://localhost/api/dietary-pivot", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("lightweight market estimate route", () => {
  it("returns a calculated ingredient basket without calling an LLM or external food search", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const response = await POST(request({ mode: "market", mealName: "Dal and rice", ingredients: ["rice", "dal"] }));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.mode).toBe("market");
    expect(data.personalized).toBe(false);
    expect(data.pivot.localizedMarketPivot.totalEstCostBdt).toBe(data.pivot.localizedMarketPivot.suggestedIngredients.reduce((sum: number, item: { estPriceBdt: number }) => sum + item.estPriceBdt, 0));
    expect(data.pivot.localizedMarketPivot.estCostSavingsBdt).toBeNull();
    expect(network).not.toHaveBeenCalled();
  });

  it.each(["marketplace", "", null, true, 0, {}, []])("rejects invalid modes instead of running full AI (%j)", async (mode) => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const response = await POST(request({ mode, ingredients: ["rice"] }));
    expect(response.status).toBe(400);
    expect(network).not.toHaveBeenCalled();
  });

  it("does not coerce string/boolean restaurant prices or comparison flags into proof of savings", async () => {
    for (const fields of [
      { restaurantPriceBdt: "300", restaurantServingComparable: true },
      { restaurantPriceBdt: true, restaurantServingComparable: true },
      { restaurantPriceBdt: 300, restaurantServingComparable: "true" },
    ]) {
      const response = await POST(request({ mode: "market", ingredients: ["rice"], ...fields }));
      const data = await response.json();
      expect(data.pivot.localizedMarketPivot.estCostSavingsBdt).toBeNull();
    }
  });

  it("preserves full-report mode when omitted", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    const network = vi.fn(async () => new Response(JSON.stringify({ products: [] })));
    vi.stubGlobal("fetch", network);
    const response = await POST(request({ mealName: "Rice", ingredients: ["rice"] }));
    const data = await response.json();
    expect(data.mode).toBe("full");
    expect(data.pivot.ragEvidence.length).toBeGreaterThan(0);
    expect(network).toHaveBeenCalledTimes(1);
  });
});

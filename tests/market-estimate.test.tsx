import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MarketEstimate } from "../src/components/scanner/MarketEstimate";
import { summarizeMarketCost } from "../src/lib/services/market-cost";
import { ragNutritionService } from "../src/lib/services/rag-nutrition";
import { DietaryPivotRequests, type PivotRequestInput } from "../src/lib/dietary-pivot-request";

const pivot = (ingredients: string[], options = {}) => ragNutritionService.generateDietaryPivot({
  mealName: ingredients.join(" and "), ingredients, ...options,
});
const baseCost = { items: [{ estPriceBdt: 35 }, { estPriceBdt: 15 }], unmatchedCount: 0, excludedCount: 0 };

describe("market cost and comparability", () => {
  it("uses the actual ingredient line sum and varies with the meal", () => {
    const rice = pivot(["rice", "dal"]).localizedMarketPivot;
    const chicken = pivot(["chicken", "tomato"]).localizedMarketPivot;
    for (const market of [rice, chicken]) {
      expect(market.totalEstCostBdt).toBe(market.suggestedIngredients.reduce((sum, line) => sum + line.estPriceBdt, 0));
      expect(market.costCoverage).toBe("complete");
      expect(market.estCostSavingsBdt).toBeNull();
    }
    expect(rice.totalEstCostBdt).not.toBe(chicken.totalEstCostBdt);
    expect(rice.suggestedIngredients.map((item) => item.foodId)).not.toEqual(chicken.suggestedIngredients.map((item) => item.foodId));
  });

  it("returns unavailable instead of zero for empty, unmatched and fully excluded baskets", () => {
    expect(summarizeMarketCost({ ...baseCost, items: [] }).totalEstCostBdt).toBeNull();
    for (const result of [pivot(["dragonfruit"]), pivot(["egg"], { allergies: ["egg"] })]) {
      expect(result.localizedMarketPivot.costCoverage).toBe("unavailable");
      expect(result.localizedMarketPivot.totalEstCostBdt).toBeNull();
      expect(result.localizedMarketPivot.estCostSavingsBdt).toBeNull();
    }
  });

  it("marks unmatched and excluded ingredients partial and does not claim savings", () => {
    for (const result of [
      pivot(["rice", "dragonfruit"], { restaurantPriceBdt: 500, restaurantServingComparable: true }),
      pivot(["rice", "egg"], { allergies: ["egg"], restaurantPriceBdt: 500, restaurantServingComparable: true }),
    ]) {
      expect(result.localizedMarketPivot.costCoverage).toBe("partial");
      expect(result.localizedMarketPivot.totalEstCostBdt).toBeGreaterThan(0);
      expect(result.localizedMarketPivot.estCostSavingsBdt).toBeNull();
    }
  });

  it("requires both a real comparison price and confirmation of matching servings", () => {
    expect(summarizeMarketCost(baseCost).estCostSavingsBdt).toBeNull();
    expect(summarizeMarketCost({ ...baseCost, restaurantPriceBdt: 200 }).estCostSavingsBdt).toBeNull();
    expect(summarizeMarketCost({ ...baseCost, restaurantPriceBdt: 200, restaurantServingComparable: true })).toMatchObject({
      totalEstCostBdt: 50, estCostSavingsBdt: 150, savingsBasis: "restaurant_price",
    });
  });

  it.each([0, -10, NaN, Infinity, -Infinity, "200", true, null, undefined])("rejects invalid restaurant price %s", (price) => {
    expect(summarizeMarketCost({ ...baseCost, restaurantPriceBdt: price, restaurantServingComparable: true }).estCostSavingsBdt).toBeNull();
  });

  it.each([20, 50])("does not present a negative or zero difference as savings (%s)", (price) => {
    expect(summarizeMarketCost({ ...baseCost, restaurantPriceBdt: price, restaurantServingComparable: true })).toMatchObject({
      estCostSavingsBdt: null, savingsBasis: "unavailable",
    });
  });
});

describe("market estimate display", () => {
  const markup = (overrides: Partial<React.ComponentProps<typeof MarketEstimate>> = {}) => renderToStaticMarkup(
    <MarketEstimate market={null} loading={false} busy={false} error={null} onEstimate={() => {}} {...overrides} />,
  );

  it("offers an explicit action before calculating and displays loading or retry states", () => {
    expect(markup()).toContain("Estimate ingredient cost");
    expect(markup()).not.toContain("৳");
    expect(markup({ loading: true, busy: true })).toContain('role="status"');
    expect(markup({ error: "Connection failed" })).toContain("Retry estimate");
    expect(markup({ error: "Connection failed" })).toContain('role="alert"');
  });

  it("shows computed items and quantities rather than the previous fixed staples and savings", () => {
    const market = pivot(["rice", "dal"]).localizedMarketPivot;
    const html = markup({ market });
    expect(html).toContain(String(market.totalEstCostBdt));
    for (const item of market.suggestedIngredients) expect(html).toContain(item.genericName);
    expect(html).toContain("standard quantities");
    expect(html).not.toContain("Sonali Chicken");
    expect(html).not.toContain("Save");
    expect(html).not.toContain("৳280");
  });

  it("shows unavailable and partial coverage without inventing a free meal", () => {
    const empty = markup({ market: pivot(["dragonfruit"]).localizedMarketPivot });
    expect(empty).toContain("Price unavailable");
    expect(empty).not.toContain("৳0");
    expect(empty).toContain("dragonfruit");
    const partial = markup({ market: pivot(["rice", "egg"], { allergies: ["egg"] }).localizedMarketPivot });
    expect(partial).toContain("Partial estimate");
    expect(partial).toContain("Excluded by your food preferences: egg");
  });
});

describe("lookup cancellation and request reuse", () => {
  const input: PivotRequestInput = { mealName: "Rice", ingredients: ["rice"], profile: null };
  const reply = (ingredients: string[]) => new Response(JSON.stringify({ success: true, pivot: pivot(ingredients), externalFacts: null, personalized: false, personalNote: null }));
  function deferred() {
    let resolve!: (value: Response) => void;
    const promise = new Promise<Response>((done) => { resolve = done; });
    return { promise, resolve };
  }

  it("reuses an in-flight request for repeated clicks and for cost while a full report is loading", async () => {
    const pending = deferred();
    const fetcher = vi.fn(() => pending.promise);
    const requests = new DietaryPivotRequests(fetcher);
    const first = requests.request("meal-a/profile-a", "full", input);
    expect(requests.request("meal-a/profile-a", "full", input)).toBe(first);
    expect(requests.request("meal-a/profile-a", "market", input)).toBe(first);
    pending.resolve(reply(["rice"]));
    expect((await first)?.mode).toBe("full");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("drops the previous response when a different meal or profile replaces it", async () => {
    const previous = deferred();
    const latest = deferred();
    const fetcher = vi.fn<typeof fetch>().mockImplementationOnce(() => previous.promise).mockImplementationOnce(() => latest.promise);
    const requests = new DietaryPivotRequests(fetcher);
    const oldRequest = requests.request("meal-a/profile-a", "market", input);
    const newRequest = requests.request("meal-b/profile-b", "market", { ...input, mealName: "Chicken", ingredients: ["chicken"] });
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    latest.resolve(reply(["chicken"]));
    const result = await newRequest;
    previous.resolve(reply(["rice"]));
    expect(await oldRequest).toBeNull();
    expect(result?.pivot.localizedMarketPivot.suggestedIngredients[0].foodId).toBe("chicken_broiler");
  });

  it("aborts and ignores a pending estimate after reset/unmount", async () => {
    const pending = deferred();
    const fetcher = vi.fn<typeof fetch>(() => pending.promise);
    const requests = new DietaryPivotRequests(fetcher);
    const request = requests.request("meal-a/profile-a", "market", input);
    requests.cancel();
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    pending.resolve(reply(["rice"]));
    expect(await request).toBeNull();
  });

  it("surfaces failed responses for retry instead of displaying a cost", async () => {
    const requests = new DietaryPivotRequests(vi.fn(async () => new Response(JSON.stringify({ success: false, error: "Estimate unavailable" }), { status: 503 })));
    await expect(requests.request("meal-a", "market", input)).rejects.toThrow("Estimate unavailable");
  });
});

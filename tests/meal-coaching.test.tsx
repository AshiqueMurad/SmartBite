import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MealCoaching } from "../src/components/scanner/MealCoaching";
import { ragNutritionService } from "../src/lib/services/rag-nutrition";
import { DietaryPivotRequests, marketIngredientsForTransfer, type PivotResponse } from "../src/lib/dietary-pivot-request";

function responseFor(mealName = "Rice and dal", ingredients = ["rice", "dal"]): PivotResponse {
  const pivot = ragNutritionService.generateDietaryPivot({ mealName, ingredients });
  pivot.metabolicRiskProfile.metabolicObservation = `Observation for ${mealName}.`;
  pivot.restaurantPivotRecommendation = {
    orderSwapText: `Specific change for ${mealName}.`,
    diningCustomizations: [`Preparation detail for ${mealName}.`, "Confirm your serving amount."],
  };
  pivot.ragEvidence = [{
    guidelineTitle: "WHO Healthy Diet", source: "World Health Organization",
    sourceUrl: "https://www.who.int/news-room/fact-sheets/detail/healthy-diet",
    evidence: "cited", summary: "Retrieved dietary guidance.",
  }];
  return {
    success: true, mode: "full", pivot, personalized: true, coachingStatus: "generated",
    personalNote: `Goal note for ${mealName}.`, externalFacts: null,
  };
}

const markup = (overrides: Partial<React.ComponentProps<typeof MealCoaching>> = {}) => renderToStaticMarkup(
  <MealCoaching response={null} loading={false} busy={false} error={null} onGenerate={() => {}} {...overrides} />,
);

describe("primary meal coaching", () => {
  it("renders every generated coaching field directly with its retrieved source attribution", () => {
    const response = responseFor();
    const html = markup({ response });
    expect(html).toContain("Observation for Rice and dal.");
    expect(html).toContain("Specific change for Rice and dal.");
    expect(html).toContain("Preparation detail for Rice and dal.");
    expect(html).toContain("Confirm your serving amount.");
    expect(html).toContain("Goal note for Rice and dal.");
    expect(html).toContain("Sources retrieved for this meal");
    expect(html).toContain('href="https://www.who.int/news-room/fact-sheets/detail/healthy-diet"');
    expect(html).toContain("World Health Organization");
    expect(html).not.toContain("Sonali Chicken");
    expect(html).not.toContain("Palong Shak");
  });

  it("changes the displayed coaching for a different meal", () => {
    const html = markup({ response: responseFor("Fish and tomato", ["fish", "tomato"]) });
    expect(html).toContain("Specific change for Fish and tomato.");
    expect(html).not.toContain("Specific change for Rice and dal.");
  });

  it("does not display market-only results as generated coaching", () => {
    const response = { ...responseFor(), mode: "market" as const, coachingStatus: "not_requested" as const };
    const html = markup({ response });
    expect(html).toContain("Get meal guidance");
    expect(html).not.toContain("Specific change");
    expect(html).not.toContain("AI guidance with retrieved sources");
  });

  it("provides loading and retry feedback without inserting a fixed fallback recommendation", () => {
    const idle = markup();
    expect(idle).toContain("Get meal guidance");
    expect(idle).not.toContain("grilled/tandoori");
    const loading = markup({ loading: true, busy: true });
    expect(loading).toContain('role="status"');
    expect(loading).toContain("Preparing guidance");
    expect(loading).toContain('disabled=""');
    const failed = markup({ error: "Meal guidance is unavailable." });
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("Retry meal guidance");
  });

  it("labels failed generation as general guidance and offers a retry", () => {
    const html = markup({ response: { ...responseFor(), personalized: false, coachingStatus: "generation_failed", personalNote: null } });
    expect(html).toContain("General ingredient guidance");
    expect(html).toContain("Personalized AI coaching could not be completed");
    expect(html).toContain("Retry meal guidance");
    expect(html).not.toContain("For your goal:");
  });

  it("explains why conflicted-meal coaching was withheld without offering a blind retry", () => {
    const html = markup({ response: { ...responseFor(), personalized: false, coachingStatus: "preference_conflict", personalNote: null } });
    expect(html).toContain('role="alert"');
    expect(html).toContain("This meal conflicts with your saved food preferences");
    expect(html).toContain("do not make the original meal suitable");
    expect(html).not.toContain("Retry meal guidance");
  });

  it("distinguishes uncited snippets and no matching evidence", () => {
    const response = responseFor();
    response.pivot.ragEvidence = [{ guidelineTitle: "Regional meal tip", source: "General guidance", sourceUrl: null, evidence: "general_guidance", summary: "A general tip." }];
    let html = markup({ response });
    expect(html).toContain("Only general guidance was retrieved");
    expect(html).toContain("General AI guidance");
    expect(html).toContain("Regional meal tip · General guidance");
    expect(html).not.toContain("href=");
    response.pivot.ragEvidence = [];
    html = markup({ response });
    expect(html).toContain("No matching dietary guideline was retrieved");
  });

  it("does not turn a missing or unsafe URL into a cited source link", () => {
    const response = responseFor();
    response.pivot.ragEvidence[0].sourceUrl = "javascript:alert(1)";
    const html = markup({ response });
    expect(html).not.toContain("href=");
    expect(html).toContain("WHO Healthy Diet · General guidance");
  });
});

describe("meal-specific ingredient handoff", () => {
  it("transfers only actual catalog matches and changes with the meal", () => {
    const rice = responseFor().pivot;
    const fish = responseFor("Fish and tomato", ["fish", "tomato"]).pivot;
    expect(marketIngredientsForTransfer(rice)).toEqual(rice.localizedMarketPivot.suggestedIngredients.map((item) => item.genericName));
    expect(marketIngredientsForTransfer(fish)).not.toEqual(marketIngredientsForTransfer(rice));
    expect(marketIngredientsForTransfer(rice).join(" ")).not.toContain("Sonali Chicken");
  });

  it("never reintroduces excluded foods or supplies generic staples for an empty basket", () => {
    const filtered = ragNutritionService.generateDietaryPivot({ mealName: "Egg with rice", ingredients: ["egg", "rice"], allergies: ["egg"] });
    const names = marketIngredientsForTransfer(filtered);
    expect(names.length).toBe(1);
    expect(names.join(" ").toLowerCase()).not.toContain("egg");
    const empty = ragNutritionService.generateDietaryPivot({ mealName: "Unknown", ingredients: ["dragonfruit"] });
    expect(marketIngredientsForTransfer(empty)).toEqual([]);
    const noEligible = ragNutritionService.generateDietaryPivot({ mealName: "Egg", ingredients: ["egg"], allergies: ["egg"] });
    expect(marketIngredientsForTransfer(noEligible)).toEqual([]);
  });
});

describe("full guidance requests", () => {
  const input = { mealName: "Rice and dal", ingredients: ["rice", "dal"], profile: null };

  it("upgrades a market lookup without letting its stale response replace full coaching", async () => {
    let finishMarket!: (value: Response) => void;
    const market = new Promise<Response>((resolve) => { finishMarket = resolve; });
    const full = responseFor();
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(() => market)
      .mockResolvedValueOnce(new Response(JSON.stringify(full)));
    const requests = new DietaryPivotRequests(fetcher);
    const old = requests.request("same-meal/profile", "market", input);
    const response = await requests.request("same-meal/profile", "full", input);
    finishMarket(new Response(JSON.stringify({ ...full, mode: "market" })));
    expect(await old).toBeNull();
    expect(response?.personalNote).toBe(full.personalNote);
    expect(response?.mode).toBe("full");
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("allows retry after a failed coaching request", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: "Coach unavailable" }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(responseFor())));
    const requests = new DietaryPivotRequests(fetcher);
    await expect(requests.request("same-meal", "full", input)).rejects.toThrow("Coach unavailable");
    expect((await requests.request("same-meal", "full", input))?.personalized).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("loads current saved preferences on a new scanner mount instead of sharing the old response cache", async () => {
    const old = responseFor("Egg and rice", ["egg", "rice"]);
    const updated = responseFor("Egg and rice", ["rice"]);
    updated.personalized = false;
    updated.coachingStatus = "preference_conflict";
    updated.pivot.metabolicRiskProfile.metabolicObservation = "Allergy alert: egg. Do not eat this meal.";
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(old)))
      .mockResolvedValueOnce(new Response(JSON.stringify(updated)));
    const previousMount = new DietaryPivotRequests(fetcher);
    expect((await previousMount.request("same-account-meal-profile", "full", input))?.personalized).toBe(true);
    previousMount.cancel();
    const newMount = new DietaryPivotRequests(fetcher);
    const fresh = await newMount.request("same-account-meal-profile", "full", input);
    expect(fresh?.coachingStatus).toBe("preference_conflict");
    expect(fresh?.pivot.localizedMarketPivot.suggestedIngredients.map(food => food.foodId)).toEqual(["rice_miniket"]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([503, 422])("keeps preference and capability errors visible on a later request (%s)", async status => {
    const message = status === 503 ? "Your saved food preferences could not be loaded." : "Low-FODMAP planning is unsupported.";
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(responseFor())))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: message }), { status }));
    const requests = new DietaryPivotRequests(fetcher);
    expect((await requests.request("same-meal", "full", input))?.personalized).toBe(true);
    await expect(requests.request("same-meal", "full", input)).rejects.toThrow(message);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

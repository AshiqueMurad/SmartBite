import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const state = vi.hoisted(() => ({
  preferences: { allergies: [] as string[], intolerances: [] as string[], dietaryRestrictions: [] as string[], dislikedFoods: [] as string[] },
}));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: async () => ({ userId: "coaching-user" }) }));
vi.mock("@/lib/auth/rate-limit", () => ({ aiRateLimit: async () => null }));
vi.mock("@/lib/services/price-history", () => ({ ensureHistoricalPrices: () => {} }));
vi.mock("@/lib/services/user-context", () => ({
  loadUserContext: async (_userId: string, profile: unknown) => ({ profile, ...state.preferences }),
  describeUserContext: (context: unknown) => JSON.stringify(context),
}));

import { POST } from "../src/app/api/dietary-pivot/route";
import { ragNutritionService } from "../src/lib/services/rag-nutrition";

const profile = {
  gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 75,
  activityLevel: "moderate", goal: "muscle", dailyCalories: 2602, protein: 130, carbs: 359, fat: 72,
};
const coaching = {
  metabolicObservation: "Rice is a confirmed ingredient in this meal; its portion still needs confirmation.",
  orderSwapText: "Measure the rice portion before adding it to your plan.",
  diningCustomizations: ["Confirm how the rice was prepared before logging its portion."],
  personalNote: "Keep your muscle goal and existing targets of 2902 kcal and 254 g protein.",
  recommendedFoodIds: ["rice_miniket"], sourceTitles: [] as string[],
};
const req = (extra: Record<string, unknown> = {}) => new NextRequest("http://localhost/api/dietary-pivot", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ mealName: "Rice bowl", ingredients: ["rice"], profile, ...extra }),
});
const mockNetwork = (modelResult: unknown = coaching, modelStatus = 200) => {
  const fetcher = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) => String(url).includes("openfoodfacts")
    ? new Response(JSON.stringify({ products: [] }))
    : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(modelResult) }] } }] }), { status: modelStatus }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};

beforeEach(() => {
  state.preferences = { allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [] };
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("GOOGLE_API_KEY", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("full coaching response", () => {
  it("returns validated generated coaching in the primary recommendation fields", async () => {
    const fetcher = mockNetwork();
    const response = await POST(req());
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.coachingStatus).toBe("generated");
    expect(data.personalized).toBe(true);
    expect(data.pivot.metabolicRiskProfile.metabolicObservation).toBe(coaching.metabolicObservation);
    expect(data.pivot.restaurantPivotRecommendation).toEqual({
      orderSwapText: coaching.orderSwapText, diningCustomizations: coaching.diningCustomizations,
    });
    expect(data.personalNote).toBe(coaching.personalNote);
    const modelCall = fetcher.mock.calls.find(([url]) => String(url).includes("generativelanguage"))!;
    const prompt = JSON.parse(String(modelCall[1]?.body)).contents[0].parts[0].text;
    expect(prompt).toContain('"foodId":"rice_miniket"');
    expect(prompt).toContain('"dailyCalories":2902');
    expect(prompt).toContain('"protein":254');
    expect(prompt).toContain("GENERAL GUIDANCE");
    expect(data.usedSourceTitles).toEqual([]);
  });

  it.each([{}, null, { ...coaching, diningCustomizations: "add something" },
    { ...coaching, recommendedFoodIds: ["invented_food"] },
    { ...coaching, sourceTitles: ["An invented guideline"] },
  ])("does not label invalid or unsupported model output as generated coaching", async modelResult => {
    mockNetwork(modelResult);
    const data = await (await POST(req())).json();
    expect(data.coachingStatus).toBe("generation_failed");
    expect(data.personalized).toBe(false);
    expect(data.pivot.restaurantPivotRecommendation.orderSwapText).toContain("eligible local matches");
    expect(data.usedSourceTitles).toEqual([]);
  });

  it("returns only source titles selected from the evidence actually retrieved for this meal", async () => {
    const retrieved = ragNutritionService.generateDietaryPivot({
      mealName: "Rice bowl", ingredients: ["rice"], userGoal: "muscle gain", metabolicCondition: "muscle",
    }).ragEvidence;
    const selectedTitle = retrieved[0].guidelineTitle;
    mockNetwork({ ...coaching, sourceTitles: [selectedTitle] });
    const data = await (await POST(req())).json();
    expect(data.coachingStatus).toBe("generated");
    expect(data.usedSourceTitles).toEqual([selectedTitle]);
    expect(data.pivot.ragEvidence.find((source: { guidelineTitle: string }) => source.guidelineTitle === selectedTitle)).toEqual(retrieved[0]);
  });

  it("supplies source applicability and untraced catalog provenance to the coaching prompt", async () => {
    const network = mockNetwork();
    const data = await (await POST(req({ mealName: "Bangladesh balanced rice meal" }))).json();
    const call = network.mock.calls.find(([url]) => String(url).includes("generativelanguage"))!;
    const prompt = JSON.parse(String(call[1]?.body)).contents[0].parts[0].text;
    expect(prompt).toContain('"publicationYear":2025');
    expect(prompt).toContain('"geography":"Bangladesh"');
    expect(prompt).toContain('"status":"approximate_untraced"');
    expect(prompt).toContain("A dietary guideline citation does not verify nutrient numbers");
    expect(data.pivot.catalogNutrition).toMatchObject({ referenceFoodCount: 0, approximateFoodCount: 1 });
  });

  it.each([
    "These rice values are USDA verified.", "This rice is clinically validated.",
    "The rice nutrient numbers were imported from FCTB.",
  ])("rejects unsupported catalog provenance in generated coaching: %s", personalNote => {
    mockNetwork({ ...coaching, personalNote });
    return POST(req()).then(response => response.json()).then(data => {
      expect(data.coachingStatus).toBe("generation_failed");
      expect(data.personalized).toBe(false);
      expect(data.personalNote).not.toBe(personalNote);
    });
  });

  it("rejects named food additions outside the approved meal choices", async () => {
    state.preferences.dietaryRestrictions = ["vegan"];
    const network = mockNetwork({ ...coaching, orderSwapText: "Add chicken to the rice portion." });
    const data = await (await POST(req({ ingredients: ["rice", "chicken"] }))).json();
    expect(data.coachingStatus).toBe("preference_conflict");
    expect(JSON.stringify(data.pivot.restaurantPivotRecommendation)).not.toMatch(/chicken/i);
    expect(network.mock.calls.some(([url]) => String(url).includes("generativelanguage"))).toBe(false);
  });

  it.each([
    { restrictions: ["vegan"], intolerances: [], dislikes: [], text: "Mix cream and cheese into the rice." },
    { restrictions: [], intolerances: ["lactose"], dislikes: [], text: "Mix butter into the rice." },
    { restrictions: [], intolerances: [], dislikes: ["tomato"], text: "Add tomatoes to the rice." },
  ])("rejects noncatalog dairy and dislike contradictions in generated text (%j)", async ({ restrictions, intolerances, dislikes, text }) => {
    state.preferences.dietaryRestrictions = restrictions;
    state.preferences.intolerances = intolerances;
    state.preferences.dislikedFoods = dislikes;
    mockNetwork({ ...coaching, orderSwapText: text });
    const data = await (await POST(req())).json();
    expect(data.coachingStatus).toBe("generation_failed");
    expect(data.personalized).toBe(false);
    expect(data.pivot.restaurantPivotRecommendation.orderSwapText).not.toBe(text);
    expect(data.pivot.localizedMarketPivot.suggestedIngredients.map((food: { foodId: string }) => food.foodId)).toEqual(["rice_miniket"]);
  });

  it("withholds pronoun-only praise of a meal that contains an excluded ingredient", async () => {
    state.preferences.allergies = ["egg"];
    const network = mockNetwork({ ...coaching, metabolicObservation: "This is perfect for you. Eat it daily." });
    const data = await (await POST(req({ mealName: "Egg and rice", ingredients: ["rice", "egg"] }))).json();
    expect(data.coachingStatus).toBe("preference_conflict");
    expect(data.personalized).toBe(false);
    expect(data.usedSourceTitles).toEqual([]);
    expect(data.pivot.metabolicRiskProfile.metabolicObservation).toContain("Do not eat this meal");
    expect(data.pivot.restaurantPivotRecommendation.orderSwapText).toContain("For a different meal");
    expect(data.pivot.restaurantPivotRecommendation.orderSwapText).toContain("does not establish that the original meal is suitable");
    expect(JSON.stringify(data)).not.toContain("Eat it daily");
    expect(network.mock.calls.some(([url]) => String(url).includes("generativelanguage"))).toBe(false);
  });

  it("does not let a general request acquire an unsupported treatment claim from the model", async () => {
    mockNetwork({ ...coaching, personalNote: "This is a diabetic-friendly, low-GI meal for your goal." });
    const data = await (await POST(req())).json();
    expect(data.coachingStatus).toBe("generation_failed");
    expect(data.personalNote).not.toContain("diabetic-friendly");
  });

  it("does not let a generic permitted grain hide an unapproved more-specific replacement", async () => {
    mockNetwork({ ...coaching, orderSwapText: "Replace it with red rice." });
    const data = await (await POST(req())).json();
    expect(data.coachingStatus).toBe("generation_failed");
  });

  it("returns a clear fallback when generation is unavailable", async () => {
    mockNetwork(coaching, 503);
    const data = await (await POST(req())).json();
    expect(data.coachingStatus).toBe("generation_failed");
    expect(data.personalized).toBe(false);
    expect(data.personalNote).toContain("2902 kcal and 254 g protein");
  });

  it("distinguishes a missing provider from a successful personalized answer", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const network = mockNetwork();
    const data = await (await POST(req())).json();
    expect(data.coachingStatus).toBe("not_configured");
    expect(data.personalized).toBe(false);
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("does not invent replacements or call the model when every detected ingredient is excluded", async () => {
    state.preferences.allergies = ["egg"];
    const network = mockNetwork();
    const data = await (await POST(req({ mealName: "Egg", ingredients: ["egg"] }))).json();
    expect(data.coachingStatus).toBe("no_eligible_ingredients");
    expect(data.personalized).toBe(false);
    expect(data.pivot.localizedMarketPivot.suggestedIngredients).toEqual([]);
    expect(data.pivot.localizedMarketPivot.totalEstCostBdt).toBeNull();
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("keeps market-only estimates separate from coaching", async () => {
    const network = mockNetwork();
    const data = await (await POST(req({ mode: "market" }))).json();
    expect(data.coachingStatus).toBe("not_requested");
    expect(data.personalized).toBe(false);
    expect(data.personalNote).toBeNull();
    expect(data.usedSourceTitles).toEqual([]);
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    "This rice will cause a rapid glucose spike.",
    "The rice has a glycemic load of 28.",
    "This rice keeps you full for 4 hours.",
    "This rice contains 20 g of free sugar and exceeds the WHO daily limit.",
    "Rice ensures optimal nutrient absorption.",
    "This meal improves nutrient absorption.",
    "This rice has Nutri-Score B.",
    "Glycemic response is unknown, but this rice guarantees steady insulin response.",
  ])("withholds unsupported meal predictions from generated RAG coaching: %s", metabolicObservation => {
    mockNetwork({ ...coaching, metabolicObservation });
    return POST(req()).then(response => response.json()).then(data => {
      expect(data.coachingStatus).toBe("generation_failed");
      expect(data.personalized).toBe(false);
      expect(data.pivot.metabolicRiskProfile.metabolicObservation).not.toBe(metabolicObservation);
      expect(data.pivot.metabolicRiskProfile.glycemicLoadScore).toBeNull();
      expect(data.pivot.metabolicRiskProfile.satietyIndex).toBeNull();
    });
  });

  it("allows a clear statement that the unavailable prediction cannot be made", async () => {
    mockNetwork({ ...coaching, metabolicObservation: "Glucose response cannot be predicted from a photo." });
    const data = await (await POST(req())).json();
    expect(data.coachingStatus).toBe("generated");
    expect(data.pivot.metabolicRiskProfile.metabolicObservation).toBe("Glucose response cannot be predicted from a photo.");
  });

  it("rejects an invalid structured profile instead of changing the target policy", async () => {
    const network = mockNetwork();
    const response = await POST(req({ profile: { ...profile, goal: "fat loss" } }));
    expect(response.status).toBe(400);
    expect(network).not.toHaveBeenCalled();
  });
});

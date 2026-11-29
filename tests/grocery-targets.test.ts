import { afterEach, describe, expect, it, vi } from "vitest";
import { aiGroceryPlannerService, type GroceryPlannerInput } from "../src/lib/services/ai-grocery";

const userContext: GroceryPlannerInput["userContext"] = {
  age: 28, gender: "male", height: 175, currentWeight: 72, goalWeight: 75,
  activityLevel: "moderate", goal: "muscle",
};

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("grocery generation preserves the structured profile goal", () => {
  it.each([
    "Weight loss with lean protein",
    "Dietary Pivot: Directly transferred from a visual scan of tofu and edamame",
    "High-protein muscle recovery and balanced energy on a budget",
  ])("keeps the same targets when the food/coaching focus is %s", async healthGoal => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const request = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{
      text: JSON.stringify({ items: [{ foodId: "rice_miniket", quantity: 1, reasonEn: "Rice for this basket" }] }),
    }] } }] }), { status: 200 }));
    vi.stubGlobal("fetch", request);

    const plan = await aiGroceryPlannerService.generatePlan({
      userContext, healthGoal, mealContext: "A scanned meal described as a weight-loss pivot",
      durationDays: 1, budgetMode: "none", foodInspirations: [],
      preferences: { allergies: [], intolerances: [], dietaryRestrictions: ["halal"], dislikedFoods: [] },
    });

    const requestArgs = request.mock.calls as unknown as [string, RequestInit][];
    const prompt = JSON.parse(JSON.parse(String(requestArgs[0][1].body)).contents[0].parts[0].text);
    expect(prompt.profile).toEqual(userContext);
    expect(prompt.goal).toBe(healthGoal);
    expect(prompt.mealContext).toBe("A scanned meal described as a weight-loss pivot");
    expect(prompt.dailyTargets).toEqual({
      targetCalories: 2902, targetProtein: 254, targetCarbs: 326, targetFat: 64,
    });
    expect(plan.targetComparison).toEqual({
      targetDailyCalories: 2902, targetDailyProtein: 254, targetDailyCarbs: 326, targetDailyFat: 64,
    });
  });
});

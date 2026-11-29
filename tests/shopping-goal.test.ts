import { describe, expect, it } from "vitest";
import { calculateTargets, type GoalType, type UserProfile } from "../src/lib/nutrition";
import {
  applyShoppingMealHandoff,
  buildShoppingRequestContext,
  resolveShoppingFocus,
  type ShoppingDraft,
} from "../src/lib/shopping-goal";

const profile: UserProfile = {
  gender: "male",
  age: 26,
  height: 172,
  currentWeight: 68,
  goalWeight: 62,
  activityLevel: "moderate",
  goal: "lose",
};

const emptyDraft = (): ShoppingDraft => ({ focus: null, foodInspirations: [], market: null });

const photoMarket: NonNullable<ShoppingDraft["market"]> = {
  title: "Photo meal inspiration",
  description: "High-calorie muscle-gain biryani with chicken and rice.",
  suggestedIngredients: [],
  totalEstCostBdt: null,
  costCoverage: "unavailable",
  priceBasis: "standard_ingredient_portions",
  estCostSavingsBdt: null,
  savingsBasis: "unavailable",
  excludedIngredients: [],
  unmatchedIngredients: ["biryani"],
};

describe("shopping goal continuity", () => {
  it("derives the personal focus when the profile hydrates, without a muscle default", () => {
    const draft = emptyDraft();
    expect(resolveShoppingFocus(draft.focus, "user-1", null)).toBe("");

    const hydrated = buildShoppingRequestContext(profile, "user-1", draft);
    expect(hydrated.healthGoal).toContain("weight-loss");
    expect(hydrated.healthGoal).not.toContain("muscle");
    expect(hydrated.userContext).toEqual(profile);
    expect(hydrated.userContext.goalWeight).toBe(62);
  });

  it("keeps the full personal goal and edited food focus during a photo handoff", () => {
    const before: ShoppingDraft = {
      ...emptyDraft(),
      focus: { userId: "user-1", profileGoal: "lose", text: "Affordable meals with more vegetables." },
    };
    const ingredients = ["chicken", "rice"];
    const after = applyShoppingMealHandoff(before, ingredients, photoMarket);
    const request = buildShoppingRequestContext(profile, "user-1", after);

    expect(request.userContext).toEqual(profile);
    expect(request.healthGoal).toBe("Affordable meals with more vegetables.");
    expect(request.mealContext).toBe(photoMarket.description);
    expect(request.foodInspirations).toEqual(ingredients);
    expect(after.market).toEqual(photoMarket);
    expect(before.foodInspirations).toEqual([]);
    expect(calculateTargets(request.userContext)).toEqual(calculateTargets(profile));
  });

  it.each<GoalType>(["lose", "maintain", "gain", "muscle", "overall"])(
    "keeps the %s profile targets when meal or coaching text suggests another goal",
    (goal) => {
      const personalProfile = { ...profile, goal };
      const draft: ShoppingDraft = {
        ...emptyDraft(),
        focus: { userId: "user-1", profileGoal: goal, text: "Muscle gain and fat loss; select affordable foods." },
      };
      const afterScan = applyShoppingMealHandoff(draft, ["rice"], photoMarket);
      const request = buildShoppingRequestContext(personalProfile, "user-1", afterScan);

      expect(request.userContext.goal).toBe(goal);
      expect(calculateTargets(request.userContext)).toEqual(calculateTargets(personalProfile));
    }
  );

  it("adopts an updated profile goal and avoids stale focus from another account", () => {
    const draft: ShoppingDraft = {
      ...emptyDraft(),
      focus: { userId: "user-1", profileGoal: "lose", text: "Old weight-loss focus" },
    };
    const changedProfile: UserProfile = { ...profile, goal: "gain", goalWeight: 75, currentWeight: 70 };
    const changed = buildShoppingRequestContext(changedProfile, "user-1", draft);
    expect(changed.userContext).toEqual(changedProfile);
    expect(changed.healthGoal).toContain("weight-gain");
    expect(changed.healthGoal).not.toContain("Old");

    const differentAccount = buildShoppingRequestContext(profile, "user-2", draft);
    expect(differentAccount.healthGoal).not.toBe("Old weight-loss focus");
  });

  it("keeps a custom focus through body-measurement updates and clears only meal inspiration", () => {
    const draft: ShoppingDraft = {
      ...emptyDraft(),
      focus: { userId: "user-1", profileGoal: "lose", text: "More vegetables and dal" },
    };
    const transferred = applyShoppingMealHandoff(draft, ["rice", "chicken"], photoMarket);
    const cleared = applyShoppingMealHandoff(transferred, [], null);
    const updatedProfile = { ...profile, currentWeight: 66 };
    const request = buildShoppingRequestContext(updatedProfile, "user-1", cleared);

    expect(request.userContext.currentWeight).toBe(66);
    expect(request.healthGoal).toBe("More vegetables and dal");
    expect(request.foodInspirations).toEqual([]);
    expect(request.mealContext).toBeUndefined();
    expect(calculateTargets(request.userContext)).toEqual(calculateTargets(updatedProfile));
  });

  it("uses the personal goal when the food focus is blank, rather than the scanned meal text", () => {
    const draft: ShoppingDraft = {
      ...emptyDraft(),
      focus: { userId: "user-1", profileGoal: "lose", text: "   " },
    };
    const afterScan = applyShoppingMealHandoff(draft, ["chicken"], photoMarket);
    const request = buildShoppingRequestContext(profile, "user-1", afterScan);

    expect(request.healthGoal).toContain("weight-loss");
    expect(request.healthGoal).not.toBe(photoMarket.description);
    expect(request.mealContext).toBe(photoMarket.description);
    expect(request.userContext.goal).toBe("lose");
  });
});

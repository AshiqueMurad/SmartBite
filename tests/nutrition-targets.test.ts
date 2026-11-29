import { describe, expect, it } from "vitest";
import { calculateTargets, type UserProfile } from "../src/lib/nutrition";
import { profilePayload } from "../src/lib/profile-payload";
import { calculateUserProfileTargets } from "../src/lib/services/nutrition-calc";
import { personalizeMeal } from "../src/lib/services/personalization";

const demoProfile: UserProfile = {
  gender: "male", age: 28, height: 175, currentWeight: 72, goalWeight: 75,
  activityLevel: "moderate", goal: "muscle",
};
const staleTargets = { dailyCalories: 2602, protein: 130, carbs: 359, fat: 72 };
const variants = (["male", "female", "prefer_not_to_say"] as const).flatMap(gender =>
  (["lose", "maintain", "gain", "muscle", "overall"] as const).flatMap(goal =>
    (["sedentary", "light", "moderate", "very", "extreme"] as const).map(activityLevel => ({
      ...demoProfile, gender, goal, activityLevel,
    }))
  )
);

describe("one set of nutrition targets across the application", () => {
  it("keeps the demo profile at the existing dashboard targets: 2902 kcal and 254 g protein", () => {
    expect(calculateTargets(demoProfile)).toMatchObject({
      dailyCalories: 2902, protein: 254, carbs: 326, fat: 64,
    });
    expect(calculateUserProfileTargets(demoProfile)).toEqual({
      targetCalories: 2902, targetProtein: 254, targetCarbs: 326, targetFat: 64,
    });
  });

  it.each(variants)("shares $gender / $goal / $activityLevel targets between dashboard, scan and groceries", profile => {
    const expected = calculateTargets(profile);
    const payload = profilePayload(profile, staleTargets)!;
    const grocery = calculateUserProfileTargets(profile);
    const scan = personalizeMeal(
      { totalCalories: 420, protein: 32, sugar: 2, ingredientNames: ["Tofu"], sourced: [] },
      { profile: payload, allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [] }
    );

    expect(payload).toMatchObject({
      dailyCalories: expected.dailyCalories, protein: expected.protein, carbs: expected.carbs, fat: expected.fat,
    });
    expect(grocery).toEqual({
      targetCalories: expected.dailyCalories, targetProtein: expected.protein,
      targetCarbs: expected.carbs, targetFat: expected.fat,
    });
    expect(scan.dailyTargets).toEqual({ kcal: expected.dailyCalories, protein: expected.protein });
  });

  it("recalculates changed profiles even when callers supply the old stored targets", () => {
    const changed: UserProfile = { ...demoProfile, currentWeight: 65, goalWeight: 65, goal: "maintain" };
    const payload = profilePayload(changed, calculateTargets(demoProfile))!;
    const expected = calculateTargets(changed);
    expect(payload.dailyCalories).toBe(expected.dailyCalories);
    expect(payload.protein).toBe(expected.protein);
    expect(payload.dailyCalories).not.toBe(2902);
  });

  it("does not invent a profile when onboarding is missing", () => {
    expect(profilePayload(null, staleTargets)).toBeNull();
  });
});

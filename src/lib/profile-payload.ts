import { calculateTargets, type ActivityLevel, type GoalType, type Gender } from "@/lib/nutrition";

/** Profile data the client sends to the server so AI answers can be personalized. */
export interface ProfilePayload {
  gender: Gender;
  age: number;
  height: number;
  currentWeight: number;
  goalWeight: number;
  activityLevel: ActivityLevel;
  goal: GoalType;
  dailyCalories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

export const GOAL_LABELS: Record<GoalType, string> = {
  lose: "weight loss",
  maintain: "weight maintenance",
  gain: "healthy weight gain",
  muscle: "muscle gain",
  overall: "overall metabolic health",
};

interface ProfileLike {
  gender: Gender;
  age: number;
  height: number;
  currentWeight: number;
  goalWeight: number;
  activityLevel: ActivityLevel;
  goal: GoalType;
}

interface TargetsLike {
  dailyCalories: number;
  protein: number;
  carbs: number;
  fat: number;
}

/** Recalculates targets from the current profile, so stale stored values are never sent. */
export function profilePayload(
  profile: ProfileLike | null | undefined,
  _storedTargets?: TargetsLike | null
): ProfilePayload | null {
  if (!profile) return null;
  const targets = calculateTargets(profile);
  return {
    gender: profile.gender,
    age: profile.age,
    height: profile.height,
    currentWeight: profile.currentWeight,
    goalWeight: profile.goalWeight,
    activityLevel: profile.activityLevel,
    goal: profile.goal,
    dailyCalories: targets.dailyCalories,
    protein: targets.protein,
    carbs: targets.carbs,
    fat: targets.fat,
  };
}

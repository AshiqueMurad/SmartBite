import type { GoalType, UserProfile } from "@/lib/nutrition";
import type { GroceryPlannerInput } from "@/lib/services/ai-grocery";
import type { DietaryPivot } from "@/lib/services/rag-nutrition";

export interface ShoppingFocusDraft {
  userId: string | null;
  profileGoal: GoalType | null;
  text: string;
}

export interface ShoppingDraft {
  focus: ShoppingFocusDraft | null;
  foodInspirations: string[];
  market: DietaryPivot["localizedMarketPivot"] | null;
}

const DEFAULT_FOCUS: Record<GoalType, string> = {
  lose: "Choose filling local foods with lean protein and fiber to support my weight-loss goal.",
  maintain: "Choose a balanced variety of local foods to support my weight-maintenance goal.",
  gain: "Choose nourishing, energy-dense local foods to support my healthy weight-gain goal.",
  muscle: "Choose protein-rich local foods and balanced meals to support my muscle-building goal.",
  overall: "Choose varied local foods, vegetables and whole grains for my overall health goal.",
};

/** Derive the default after profile hydration; reset old drafts when the account or goal changes. */
export function resolveShoppingFocus(
  draft: ShoppingFocusDraft | null,
  userId: string | null,
  profileGoal: GoalType | null
): string {
  if (draft && draft.userId === userId && draft.profileGoal === profileGoal) return draft.text;
  return profileGoal ? DEFAULT_FOCUS[profileGoal] : "";
}

/** A meal supplies ingredients and meal context, while the user's dietary focus stays intact. */
export function applyShoppingMealHandoff(
  draft: ShoppingDraft,
  foodInspirations: readonly string[],
  market: DietaryPivot["localizedMarketPivot"] | null
): ShoppingDraft {
  return { ...draft, foodInspirations: [...foodInspirations], market };
}

/** Keep the canonical profile separate from all free-text food and photo context. */
export function buildShoppingRequestContext(
  profile: UserProfile,
  userId: string | null,
  draft: ShoppingDraft
): Pick<GroceryPlannerInput, "userContext" | "healthGoal" | "foodInspirations" | "mealContext"> {
  const focus = resolveShoppingFocus(draft.focus, userId, profile.goal).trim();
  const mealContext = draft.market?.description.trim().slice(0, 2000);
  return {
    userContext: {
      gender: profile.gender,
      age: profile.age,
      height: profile.height,
      currentWeight: profile.currentWeight,
      goalWeight: profile.goalWeight,
      activityLevel: profile.activityLevel,
      goal: profile.goal,
    },
    healthGoal: focus || DEFAULT_FOCUS[profile.goal],
    foodInspirations: [...draft.foodInspirations],
    ...(mealContext ? { mealContext } : {}),
  };
}

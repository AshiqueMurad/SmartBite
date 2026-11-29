import { z } from "zod";

const preferenceList = z.array(z.string().trim().min(1).max(100)).max(100);
const preferenceFields = {
  allergies: preferenceList,
  intolerances: preferenceList,
  dietaryRestrictions: preferenceList,
  dislikedFoods: preferenceList,
};
const budgetMode = z.enum(["max", "cheapest", "none"]);

/** The validated shape returned by the preferences API and used by clients. */
export const foodPreferencesSchema = z.object({
  ...preferenceFields,
  defaultBudgetMode: budgetMode,
});
export type FoodPreferences = z.infer<typeof foodPreferencesSchema>;

/** Every restriction list is required, so an incomplete save cannot clear it. */
export const foodPreferencesUpdateSchema = z.object({
  ...preferenceFields,
  defaultBudgetMode: budgetMode.optional(),
});

/** Only a user with no saved preference record receives these defaults. */
export const DEFAULT_FOOD_PREFERENCES: FoodPreferences = {
  allergies: [],
  intolerances: [],
  dietaryRestrictions: ["halal"],
  dislikedFoods: [],
  defaultBudgetMode: "max",
};

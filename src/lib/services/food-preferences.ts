import { db } from "@/lib/db";
import { DEFAULT_FOOD_PREFERENCES, foodPreferencesSchema, type FoodPreferences } from "@/lib/food-preferences";

export class PreferencesUnavailableError extends Error {
  readonly status = 503;
  readonly code = "PREFERENCES_UNAVAILABLE";

  constructor() {
    super("Your saved food preferences could not be loaded. Please retry before generating recommendations.");
    this.name = "PreferencesUnavailableError";
  }
}

/** Stored JSON must be a valid string array; corrupt data is never a default. */
export function parseStoredFoodPreferences(record: unknown): FoodPreferences {
  if (!record || typeof record !== "object") throw new PreferencesUnavailableError();
  const stored = record as Record<string, unknown>;
  try {
    const fields = ["allergies", "intolerances", "dietaryRestrictions", "dislikedFoods"] as const;
    const lists = Object.fromEntries(fields.map(field => {
      if (typeof stored[field] !== "string") throw new PreferencesUnavailableError();
      return [field, JSON.parse(stored[field])];
    }));
    return foodPreferencesSchema.parse({ ...lists, defaultBudgetMode: stored.defaultBudgetMode });
  } catch {
    throw new PreferencesUnavailableError();
  }
}

/** The authenticated account's saved preferences are the generation authority. */
export async function loadFoodPreferences(userId: string): Promise<FoodPreferences> {
  if (!userId || typeof userId !== "string") throw new PreferencesUnavailableError();
  try {
    const saved = await db.userFoodPreference.findUnique({ where: { userId } });
    return saved === null
      ? foodPreferencesSchema.parse(DEFAULT_FOOD_PREFERENCES)
      : parseStoredFoodPreferences(saved);
  } catch {
    throw new PreferencesUnavailableError();
  }
}

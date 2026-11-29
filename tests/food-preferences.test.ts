import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ userFoodPreference: { findUnique: vi.fn() } }));
vi.mock("@/lib/db", () => ({ db }));

import { DEFAULT_FOOD_PREFERENCES, foodPreferencesSchema, foodPreferencesUpdateSchema } from "../src/lib/food-preferences";
import { loadFoodPreferences, parseStoredFoodPreferences, PreferencesUnavailableError } from "../src/lib/services/food-preferences";
import { loadUserContext } from "../src/lib/services/user-context";

const row = (changes: Record<string, unknown> = {}) => ({
  allergies: '["egg"]', intolerances: '["lactose"]',
  dietaryRestrictions: '["halal"]', dislikedFoods: '["okra"]',
  defaultBudgetMode: "cheapest", ...changes,
});

beforeEach(() => {
  db.userFoodPreference.findUnique.mockReset();
  db.userFoodPreference.findUnique.mockResolvedValue(null);
});

describe("complete food preference contracts", () => {
  it("requires an explicit list for each field on saves", () => {
    for (const key of ["allergies", "intolerances", "dietaryRestrictions", "dislikedFoods"]) {
      const partial: Record<string, unknown> = { ...DEFAULT_FOOD_PREFERENCES };
      delete partial[key];
      expect(foodPreferencesUpdateSchema.safeParse(partial).success).toBe(false);
    }
  });

  it.each([null, "egg", [null], [42], [{}], ["   "], ["x".repeat(101)]].map(allergies => ({ allergies })))("rejects malformed allergy values $allergies instead of coercing them", ({ allergies }) => {
    expect(foodPreferencesUpdateSchema.safeParse({ ...DEFAULT_FOOD_PREFERENCES, allergies }).success).toBe(false);
  });

  it("accepts explicit empty restrictions and trims saved entries", () => {
    expect(foodPreferencesUpdateSchema.parse({
      allergies: [" egg "], intolerances: [], dietaryRestrictions: [], dislikedFoods: [],
    })).toEqual({ allergies: ["egg"], intolerances: [], dietaryRestrictions: [], dislikedFoods: [] });
  });

  it("requires a valid budget mode in the full response but permits omission in an update", () => {
    const { defaultBudgetMode: _omitted, ...preferences } = DEFAULT_FOOD_PREFERENCES;
    expect(foodPreferencesSchema.safeParse(preferences).success).toBe(false);
    expect(foodPreferencesUpdateSchema.safeParse(preferences).success).toBe(true);
    expect(foodPreferencesUpdateSchema.safeParse({ ...preferences, defaultBudgetMode: "unknown" }).success).toBe(false);
  });

  it("keeps unsupported restriction names for an explicit capability decision, rather than dropping them", () => {
    const parsed = foodPreferencesSchema.parse({ ...DEFAULT_FOOD_PREFERENCES, intolerances: ["FODMAP"] });
    expect(parsed.intolerances).toEqual(["FODMAP"]);
  });
});

describe("strict saved preference loading", () => {
  it("uses defaults only when no record exists, with independent returned arrays", async () => {
    const first = await loadFoodPreferences("account-a");
    first.allergies.push("egg");
    expect(await loadFoodPreferences("account-a")).toEqual(DEFAULT_FOOD_PREFERENCES);
    expect(db.userFoodPreference.findUnique).toHaveBeenCalledWith({ where: { userId: "account-a" } });
  });

  it("preserves a deliberately saved empty diet instead of reintroducing halal", async () => {
    db.userFoodPreference.findUnique.mockResolvedValue(row({ allergies: "[]", intolerances: "[]", dietaryRestrictions: "[]", dislikedFoods: "[]" }));
    expect(await loadFoodPreferences("account-a")).toEqual({
      allergies: [], intolerances: [], dietaryRestrictions: [], dislikedFoods: [], defaultBudgetMode: "cheapest",
    });
  });

  it.each(["allergies", "intolerances", "dietaryRestrictions", "dislikedFoods"])("rejects corrupt stored JSON in %s", async field => {
    db.userFoodPreference.findUnique.mockResolvedValue(row({ [field]: "[broken json" }));
    await expect(loadFoodPreferences("account-a")).rejects.toMatchObject({
      name: "PreferencesUnavailableError", status: 503, code: "PREFERENCES_UNAVAILABLE",
    });
  });

  it.each(["null", "{}", '"egg"', "[42]", '[" "]', null, undefined])("rejects a malformed stored list %j", allergies => {
    expect(() => parseStoredFoodPreferences(row({ allergies }))).toThrow(PreferencesUnavailableError);
  });

  it.each([undefined, "", "unknown"])("does not repair an invalid saved budget mode %j by guessing", defaultBudgetMode => {
    expect(() => parseStoredFoodPreferences(row({ defaultBudgetMode }))).toThrow(PreferencesUnavailableError);
  });

  it("reports a database read failure instead of returning empty restrictions", async () => {
    db.userFoodPreference.findUnique.mockRejectedValue(new Error("database offline"));
    await expect(loadFoodPreferences("account-a")).rejects.toBeInstanceOf(PreferencesUnavailableError);
  });

  it("does not interpret an unexpected undefined DB result as a missing record", async () => {
    db.userFoodPreference.findUnique.mockResolvedValue(undefined);
    await expect(loadFoodPreferences("account-a")).rejects.toBeInstanceOf(PreferencesUnavailableError);
  });

  it("refuses an absent account identity before reading the database", async () => {
    await expect(loadFoodPreferences("")).rejects.toBeInstanceOf(PreferencesUnavailableError);
    expect(db.userFoodPreference.findUnique).not.toHaveBeenCalled();
  });

  it("passes the saved snapshot to user context and propagates a failed read", async () => {
    db.userFoodPreference.findUnique.mockResolvedValue(row());
    expect(await loadUserContext("account-a")).toEqual({
      profile: null, allergies: ["egg"], intolerances: ["lactose"], dietaryRestrictions: ["halal"], dislikedFoods: ["okra"],
    });
    db.userFoodPreference.findUnique.mockRejectedValue(new Error("database offline"));
    await expect(loadUserContext("account-a")).rejects.toBeInstanceOf(PreferencesUnavailableError);
  });
});

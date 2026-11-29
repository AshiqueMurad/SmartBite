import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/require-user";
import { foodPreferencesUpdateSchema } from "@/lib/food-preferences";
import { loadFoodPreferences, parseStoredFoodPreferences, PreferencesUnavailableError } from "@/lib/services/food-preferences";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  try {
    const preferences = await loadFoodPreferences(auth.userId);
    return NextResponse.json({ success: true, preferences });
  } catch {
    const error = new PreferencesUnavailableError();
    return NextResponse.json({ success: false, code: error.code, error: error.message }, { status: error.status });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Provide valid JSON containing all four food preference lists." }, { status: 400 });
  }
  const parsed = foodPreferencesUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({
      success: false,
      error: "Provide allergies, intolerances, dietaryRestrictions and dislikedFoods as complete lists of nonempty strings, and a valid budget mode when included.",
    }, { status: 400 });
  }

  try {
    const preferences = parsed.data;
    // Ownership comes only from the authenticated session. An omitted budget
    // mode preserves the stored mode; restriction lists are always explicit.
    const data = {
      allergies: JSON.stringify(preferences.allergies),
      intolerances: JSON.stringify(preferences.intolerances),
      dietaryRestrictions: JSON.stringify(preferences.dietaryRestrictions),
      dislikedFoods: JSON.stringify(preferences.dislikedFoods),
      ...(preferences.defaultBudgetMode === undefined ? {} : { defaultBudgetMode: preferences.defaultBudgetMode }),
    };
    const saved = await db.userFoodPreference.upsert({
      where: { userId: auth.userId },
      create: { userId: auth.userId, ...data, defaultBudgetMode: preferences.defaultBudgetMode ?? "max" },
      update: data,
    });
    return NextResponse.json({ success: true, preferences: parseStoredFoodPreferences(saved) });
  } catch {
    return NextResponse.json({
      success: false,
      code: "PREFERENCES_SAVE_FAILED",
      error: "Your food preferences could not be saved. Please retry before generating recommendations.",
    }, { status: 503 });
  }
}

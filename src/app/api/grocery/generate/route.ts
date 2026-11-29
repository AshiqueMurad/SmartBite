import { buildBasketContext } from "@/lib/services/basket-context";
import { NextRequest, NextResponse } from "next/server";
import { aiGroceryPlannerService, GroceryPlannerInput } from "@/lib/services/ai-grocery";
import { BANGLADESH_FOOD_CATALOG } from "@/lib/services/bangladesh-food-db";
import { getInventorySnapshot } from "@/lib/services/stock-check";
import { ensureHistoricalPrices } from "@/lib/services/price-history";
import { requireUser } from "@/lib/auth/require-user";
import { aiRateLimit } from "@/lib/auth/rate-limit";
import { profileSchema } from "@/lib/account-data";
import { loadFoodPreferences, PreferencesUnavailableError } from "@/lib/services/food-preferences";
import { assertSupportedNutritionRequest, nutritionCapabilityErrorPayload, UnsupportedNutritionCapabilityError } from "@/lib/services/nutrition-capabilities";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  ensureHistoricalPrices();
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  const limited = await aiRateLimit(req, auth.userId, "grocery-generate", { perUser: 30, perIp: 90 });
  if (limited) return limited;

  try {
    const body = (await req.json()) as Partial<GroceryPlannerInput>;

    if (!body.healthGoal || typeof body.healthGoal !== "string" || !body.healthGoal.trim()) {
      return NextResponse.json({ success: false, error: "Health goal is required." }, { status: 400 });
    }

    const durationDays = Math.max(1, Math.min(60, Number(body.durationDays) || 7));
    const budgetMode = body.budgetMode === "cheapest" || body.budgetMode === "none" ? body.budgetMode : "max";
    const budgetLimitBdt = body.budgetLimitBdt ? Number(body.budgetLimitBdt) : undefined;

    if (budgetMode === "max" && (!Number.isFinite(budgetLimitBdt) || !budgetLimitBdt || budgetLimitBdt <= 0)) {
      return NextResponse.json({ success: false, error: "Enter a positive total budget in BDT." }, { status: 400 });
    }
    const profile = profileSchema.safeParse(body.userContext);
    if (!profile.success) {
      return NextResponse.json({ success: false, error: "Complete a valid age, gender, height, current weight, goal weight, activity level and goal in your profile first." }, { status: 400 });
    }
    // Saved restrictions are authoritative. Client arrays may be stale or
    // incomplete and must never erase a saved allergy during generation.
    const preferences = await loadFoodPreferences(auth.userId);
    assertSupportedNutritionRequest({ preferences, healthGoal: body.healthGoal });
    const input: GroceryPlannerInput = {
      // Identity comes from the session. Any userId the client sends is ignored.
      userId: auth.userId,
      userContext: profile.data,
      healthGoal: body.healthGoal.trim(),
      mealContext: typeof body.mealContext === "string" ? body.mealContext.trim().slice(0, 2000) || undefined : undefined,
      durationDays,
      budgetMode,
      budgetLimitBdt,
      foodInspirations: Array.isArray(body.foodInspirations) ? body.foodInspirations : [],
      preferences,
    };

    // The same scoped feed/page ingestion path is used by HTTP and MCP.
    const inventory = await getInventorySnapshot(BANGLADESH_FOOD_CATALOG);
    const stock = inventory.stockByFoodId;
    input.stockByFoodId = Object.fromEntries(Object.entries(stock).map(([id, info]) => [id, info.status]));
    input.stockInfoByFoodId = stock;
    input.inventorySummary = inventory.summary;

    const result = await aiGroceryPlannerService.generatePlan(input);

    return NextResponse.json({
      success: true,
      data: { ...result, context: await buildBasketContext(result.items, result.guidelineSupport, stock) },
    });
  } catch (err) {
    if (err instanceof UnsupportedNutritionCapabilityError) {
      return NextResponse.json({ success: false, ...nutritionCapabilityErrorPayload(err) }, { status: err.status });
    }
    if (err instanceof PreferencesUnavailableError) {
      return NextResponse.json({ success: false, code: err.code, error: err.message }, { status: err.status });
    }
    console.error("[api/grocery/generate] error:", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Internal grocery planner error" },
      { status: 500 }
    );
  }
}

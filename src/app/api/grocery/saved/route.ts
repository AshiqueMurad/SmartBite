import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/require-user";
import { prepareSavedGroceryPayload, readSavedGroceryPayload, savedGroceryTotal } from "@/lib/saved-grocery-payload";
import { reviewShoppingItems, SavedShoppingPlanError } from "@/lib/shopping-plan";
import { calculateBasketNutrition } from "@/lib/services/nutrition-calc";
import { BANGLADESH_FOOD_CATALOG } from "@/lib/services/bangladesh-food-db";
import type { CleanGroceryItem } from "@/lib/services/pricing-engine";
import { z } from "zod";

export const runtime = "nodejs";

const saveRequestSchema = z.object({
  title: z.string().trim().max(200).optional(),
  durationDays: z.number().int().min(1).max(60).default(7),
  budgetMode: z.enum(["max", "cheapest", "none"]).default("max"),
  // Null/omitted is retained for old capped lists whose original limit is unknown.
  budgetLimit: z.number().finite().positive().max(1_000_000_000).nullable().optional(),
  healthGoal: z.string().trim().max(2000).default(""),
  items: z.array(z.unknown()).max(500).default([]),
  guidelineSupport: z.unknown().optional(),
  seasonality: z.unknown().optional(),
});

function normalizeSavedItems(items: unknown[]): CleanGroceryItem[] {
  const catalog = new Map(BANGLADESH_FOOD_CATALOG.map(food => [food.id, food]));
  return reviewShoppingItems(items.map((value, index) => {
    const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
    const food = typeof item.foodId === "string" ? catalog.get(item.foodId) : undefined;
    // Older clients may lack display fields. Identity, quantity and a usable price are
    // still required; never infer a unit price from a possibly fractional line total.
    return {
      ...item,
      id: item.id ?? `saved-${index}-${food?.id ?? "unknown"}`,
      unit: item.unit ?? food?.standardUnit,
      purchased: typeof item.purchased === "boolean" ? item.purchased : false,
      isPriceEditable: typeof item.isPriceEditable === "boolean" ? item.isPriceEditable : true,
    } as CleanGroceryItem;
  }));
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  try {
    const lists = await db.savedGroceryList.findMany({
      where: { userId: auth.userId },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({
      success: true,
      lists: lists.map((l) => ({ ...l, ...readSavedGroceryPayload(l.rawItemsJson) })),
    });
  } catch (err) {
    console.error("[api/grocery/saved GET] error:", err);
    return NextResponse.json({ success: false, error: "Failed to fetch saved lists" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ success: false, error: "Provide a valid grocery plan." }, { status: 400 });
  }
  const parsed = saveRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ success: false, error: "Provide a duration of 1–60 whole days, a valid budget mode and a positive budget limit when known." }, { status: 400 });

  try {
    const { title, durationDays, budgetMode, budgetLimit, healthGoal, guidelineSupport, seasonality } = parsed.data;
    const prepared = prepareSavedGroceryPayload(parsed.data.items, guidelineSupport, { seasonality });
    if (!prepared.success) {
      return NextResponse.json({ success: false, error: prepared.error }, { status: 400 });
    }
    // Price snapshots are authoritative for current-format clients. Rebuild their purchase
    // first so stale client totals cannot masquerade as a manual price/source change.
    const reviewedItems = normalizeSavedItems(prepared.payload.items);
    const payload = { ...prepared.payload, items: reviewedItems };
    const purchaseTotal = savedGroceryTotal(payload.items);
    if (purchaseTotal === null) {
      return NextResponse.json({ success: false, error: "Valid grocery line totals are required." }, { status: 400 });
    }
    const nutrition = calculateBasketNutrition(reviewedItems, durationDays);
    if (Object.values(nutrition).some(value => typeof value === "number" && !Number.isFinite(value))) {
      return NextResponse.json({ success: false, error: "The grocery quantities cannot be reviewed." }, { status: 400 });
    }

    const listTitle = title || `Grocery Plan (${durationDays} Days - ৳${purchaseTotal})`;

    const saved = await db.savedGroceryList.create({
      data: {
        userId: auth.userId,
        title: listTitle,
        durationDays,
        budgetMode,
        budgetLimit: budgetMode === "max" ? budgetLimit ?? null : null,
        actualCost: purchaseTotal,
        healthGoal,
        compromisesMade: null,
        suggestedBudget: null,
        dailyCalories: nutrition.dailyCalories,
        dailyProtein: nutrition.dailyProtein,
        dailyCarbs: nutrition.dailyCarbs,
        dailyFat: nutrition.dailyFat,
        rawItemsJson: JSON.stringify(payload),
      },
    });

    return NextResponse.json({
      success: true,
      list: { ...saved, items: payload.items, ...(payload.guidelineSupport ? { guidelineSupport: payload.guidelineSupport } : {}), ...(payload.seasonality ? { seasonality: payload.seasonality } : {}) },
    });
  } catch (err) {
    if (err instanceof SavedShoppingPlanError) return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    console.error("[api/grocery/saved POST] error:", err);
    return NextResponse.json({ success: false, error: "Failed to save grocery list" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;

  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "List ID is required." }, { status: 400 });
    }

    // Ownership is checked against the session user, so one user cannot delete another's list.
    const existing = await db.savedGroceryList.findFirst({ where: { id, userId: auth.userId } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "List not found or unauthorized." }, { status: 404 });
    }

    await db.savedGroceryList.delete({ where: { id } });
    return NextResponse.json({ success: true, message: "Deleted successfully" });
  } catch (err) {
    console.error("[api/grocery/saved DELETE] error:", err);
    return NextResponse.json({ success: false, error: "Failed to delete list" }, { status: 500 });
  }
}

import { z } from "zod";
import { prepareGroceryGuidelines, refreshGuidelineSupport, type GuidelineSupport } from "./services/grocery-guidelines";
import { isCatalogPurchasePricing, pricingSnapshotSchema, purchaseFromSnapshot } from "./purchase-cost";
import { BANGLADESH_FOOD_CATALOG } from "./services/bangladesh-food-db";
import { RAG_KNOWLEDGE_BASE } from "./services/rag-nutrition";
import { evidenceMetadataSchema } from "./evidence-metadata";
import { buildSeasonalityReport, refreshSeasonalityReport, seasonalityReportSchema, type SeasonalityReport } from "./services/seasonality";

const catalogById = new Map(BANGLADESH_FOOD_CATALOG.map(food => [food.id, food]));

const text = z.string().min(1);
const secureUrl = z.string().url().refine((value) => {
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}, "Source URLs must use HTTPS.");
const evidenceSchema = z.object({
  id: text,
  title: text,
  source: text,
  sourceUrl: secureUrl.nullable(),
  evidence: z.enum(["cited", "general_guidance"]),
  summary: text,
  score: z.number().finite().nonnegative(),
  metadata: evidenceMetadataSchema.optional(),
}).refine((entry) => entry.evidence !== "cited" || entry.sourceUrl !== null, "A cited source needs a source URL.");

const guidelineSupportSchema = z.object({
  scope: z.literal("qualitative_food_selection"),
  status: z.enum(["met", "partial", "unavailable"]),
  summary: z.string(),
  evidence: z.array(evidenceSchema),
  checks: z.array(z.object({
    ruleId: text,
    label: text,
    status: z.enum(["met", "unmet", "not_applicable", "unsupported"]),
    sourceIds: z.array(text).min(1),
    details: z.string(),
    matchedFoodIds: z.array(text),
    eligibleFoodIds: z.array(text),
  })),
}).superRefine((report, ctx) => {
  const evidence = new Map(report.evidence.map((entry) => [entry.id, entry]));
  if (evidence.size !== report.evidence.length) ctx.addIssue({ code: "custom", message: "Evidence IDs must be unique." });
  const rules = new Set<string>();
  report.checks.forEach((check, index) => {
    const invalid = (message: string) => ctx.addIssue({ code: "custom", path: ["checks", index], message });
    if (rules.has(check.ruleId)) invalid("Rule IDs must be unique.");
    rules.add(check.ruleId);
    if (check.sourceIds.some((id) => !evidence.has(id))) invalid("Check sources must reference saved evidence.");
    const eligible = new Set(check.eligibleFoodIds);
    if (eligible.size !== check.eligibleFoodIds.length) invalid("Eligible food IDs must be unique.");
    if (check.matchedFoodIds.some((id) => !eligible.has(id))) invalid("Matched foods must be eligible choices.");
    if (check.status === "met" || check.status === "unmet") {
      if (!eligible.size) invalid("Applicable checks need eligible food choices.");
      if (!check.sourceIds.some((id) => evidence.get(id)?.evidence === "cited")) invalid("Applicable checks need cited evidence.");
    } else if (eligible.size || check.matchedFoodIds.length) {
      invalid("Unavailable or unsupported checks cannot contain eligible or matched choices.");
    }
  });
});

export interface SavedGroceryPayload {
  version: 2;
  items: unknown[];
  guidelineSupport?: GuidelineSupport;
  seasonality?: SeasonalityReport;
}
export interface ReadSavedGroceryPayload {
  items: unknown[];
  guidelineSupport?: GuidelineSupport;
  seasonality?: SeasonalityReport;
}

export function savedGroceryTotal(items: unknown[]): number | null {
  let total = 0;
  for (const item of items) {
    if (!item || typeof item !== "object" || !("itemTotal" in item) || typeof item.itemTotal !== "number" || !Number.isFinite(item.itemTotal) || item.itemTotal < 0) return null;
    total += item.itemTotal;
  }
  return Number.isFinite(total) ? Math.round((total + Number.EPSILON) * 100) / 100 : null;
}

/** Validate a new snapshot, then recompute review results from the basket actually being saved. */
export function prepareSavedGroceryPayload(items: unknown, guidelineSupport?: unknown, metadata: { seasonality?: unknown } = {}):
  | { success: true; payload: SavedGroceryPayload }
  | { success: false; error: string } {
  if (!Array.isArray(items)) return { success: false, error: "Grocery items must be an array." };
  const pricedItems: unknown[] = [];
  for (const item of items) {
    if (item && typeof item === "object" && "pricing" in item && item.pricing !== undefined) {
      const parsed = pricingSnapshotSchema.safeParse(item.pricing);
      if (!parsed.success || !("quantity" in item) || typeof item.quantity !== "number" || !Number.isFinite(item.quantity) || item.quantity < 0) {
        return { success: false, error: "The supplied price source, pack data or quantity is invalid." };
      }
      const food = "foodId" in item && typeof item.foodId === "string" ? catalogById.get(item.foodId) : undefined;
      if (food && !isCatalogPurchasePricing(parsed.data, food)) {
        return { success: false, error: "This catalog food requires complete pack purchase pricing." };
      }
      try {
        const purchase = purchaseFromSnapshot(item.quantity, parsed.data);
        pricedItems.push({
          ...item, pricing: parsed.data, purchase, priceSource: parsed.data.evidence.source,
          unitPrice: purchase.purchaseQuantity > 0 ? Math.round(purchase.totalBdt / purchase.purchaseQuantity * 100) / 100 : parsed.data.unitRateBdt,
          itemTotal: purchase.totalBdt,
        });
      } catch {
        return { success: false, error: "The supplied purchase quantity cannot be priced." };
      }
    } else pricedItems.push(item);
  }
  const payload: SavedGroceryPayload = { version: 2, items: pricedItems };
  if (guidelineSupport === undefined && metadata.seasonality === undefined) return { success: true, payload };

  const reviewItems: { foodId: string; quantity: number }[] = [];
  for (const item of pricedItems) {
    if (!item || typeof item !== "object" || !("foodId" in item) || typeof item.foodId !== "string" || !item.foodId.trim()
      || !("quantity" in item) || typeof item.quantity !== "number" || !Number.isFinite(item.quantity) || item.quantity < 0) {
      return { success: false, error: "Guideline review requires valid food IDs and quantities for the saved items." };
    }
    reviewItems.push({ foodId: item.foodId, quantity: item.quantity });
  }
  if (guidelineSupport !== undefined) {
    const parsed = guidelineSupportSchema.safeParse(guidelineSupport);
    if (!parsed.success) return { success: false, error: "The supplied guideline review is invalid." };
    const documents = new Map(RAG_KNOWLEDGE_BASE.map(document => [document.id, document]));
    if (parsed.data.evidence.some(entry => !documents.has(entry.id))) return { success: false, error: "The guideline review references an unknown source." };
    const eligibleIds = new Set(parsed.data.checks.flatMap(check => check.eligibleFoodIds));
    if ([...eligibleIds].some(id => !catalogById.has(id))) return { success: false, error: "The guideline review references an unknown catalog food." };
    // Source IDs select canonical passages, URLs and metadata. A caller's source label or
    // claimed rule-to-food mapping is not evidence that those facts were reviewed.
    const canonical = prepareGroceryGuidelines(
      parsed.data.evidence.map(entry => ({ document: documents.get(entry.id)!, score: entry.score })),
      BANGLADESH_FOOD_CATALOG.filter(food => eligibleIds.has(food.id))
    );
    payload.guidelineSupport = refreshGuidelineSupport(canonical, reviewItems);
  }
  if (metadata.seasonality !== undefined) {
    const parsed = seasonalityReportSchema.safeParse(metadata.seasonality);
    if (!parsed.success) return { success: false, error: "The supplied seasonal context is invalid." };
    const canonical = buildSeasonalityReport(
      BANGLADESH_FOOD_CATALOG,
      BANGLADESH_FOOD_CATALOG.filter(food => parsed.data.preferredFoodIds.includes(food.id)),
      new Date(parsed.data.evaluatedAt),
      parsed.data.costMode === "cost_first"
    );
    payload.seasonality = refreshSeasonalityReport(canonical, reviewItems);
  }
  return { success: true, payload };
}

/** Legacy arrays remain readable. Malformed historical metadata never invents a guideline review. */
export function readSavedGroceryPayload(rawItemsJson: string | null | undefined): ReadSavedGroceryPayload {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawItemsJson || "[]");
  } catch {
    return { items: [] };
  }
  if (Array.isArray(decoded)) return { items: decoded };
  if (!decoded || typeof decoded !== "object" || !("version" in decoded) || decoded.version !== 2
    || !("items" in decoded) || !Array.isArray(decoded.items)) return { items: [] };

  const items = decoded.items;
  const prepared = prepareSavedGroceryPayload(items, "guidelineSupport" in decoded ? decoded.guidelineSupport : undefined, { seasonality: "seasonality" in decoded ? decoded.seasonality : undefined });
  return prepared.success
    ? { items: prepared.payload.items, ...(prepared.payload.guidelineSupport ? { guidelineSupport: prepared.payload.guidelineSupport } : {}), ...(prepared.payload.seasonality ? { seasonality: prepared.payload.seasonality } : {}) }
    : { items };
}

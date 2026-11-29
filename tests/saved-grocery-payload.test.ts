import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { prepareSavedGroceryPayload, readSavedGroceryPayload } from "../src/lib/saved-grocery-payload";
import { prepareGroceryGuidelines, refreshGuidelineSupport, type GuidelineSupport } from "../src/lib/services/grocery-guidelines";
import { RAG_KNOWLEDGE_BASE } from "../src/lib/services/rag-nutrition";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { quoteBestPrice } from "../src/lib/services/pricing-engine";

const completeItems = ["veg_tomato_ripe", "fruit_banana_shobri", "rice_red_coarse", "dal_masoor"]
  .map((foodId) => {
    const food = BANGLADESH_FOOD_CATALOG.find(entry => entry.id === foodId)!;
    return {
      id: `item-${foodId}`, foodId, quantity: 1, purchased: false,
      genericName: food.genericName, genericNameBn: food.genericNameBn, category: food.category, unit: food.standardUnit,
      selectionReason: "", selectionReasonBn: "", expandedExplanation: "", expandedExplanationBn: "",
      ...quoteBestPrice(food, 1),
    };
  });

function support(): GuidelineSupport {
  const document = RAG_KNOWLEDGE_BASE.find((entry) => entry.id === "who_fruit_vegetables")!;
  const report = prepareGroceryGuidelines([{ document, score: 2 }], BANGLADESH_FOOD_CATALOG);
  return refreshGuidelineSupport(report, completeItems);
}

describe("saved grocery payload compatibility", () => {
  it("round-trips a v2 envelope with evidence and eligible choices while retaining item fields", () => {
    const prepared = prepareSavedGroceryPayload(completeItems, support());
    expect(prepared.success).toBe(true);
    if (!prepared.success) throw new Error(prepared.error);
    expect(prepared.payload.version).toBe(2);
    const restored = readSavedGroceryPayload(JSON.stringify(prepared.payload));
    expect(restored.items).toEqual(completeItems);
    expect(restored.guidelineSupport?.status).toBe("met");
    expect(restored.guidelineSupport?.evidence).toEqual(support().evidence);
    expect(restored.guidelineSupport?.checks[0].eligibleFoodIds).toEqual(support().checks[0].eligibleFoodIds);
  });

  it("rechecks stale met flags against removed or zero-quantity foods on both save and restore", () => {
    const items = completeItems.map((item) => ({ ...item, quantity: item.foodId === "rice_red_coarse" ? 1 : 0 }));
    const prepared = prepareSavedGroceryPayload(items, support());
    expect(prepared.success).toBe(true);
    if (!prepared.success) throw new Error(prepared.error);
    expect(prepared.payload.guidelineSupport?.status).toBe("partial");
    expect(prepared.payload.guidelineSupport?.checks.filter((check) => check.status === "met").map((check) => check.ruleId)).toEqual(["whole_grain_choice"]);
    const restored = readSavedGroceryPayload(JSON.stringify({ version: 2, items: [], guidelineSupport: support() }));
    expect(restored.guidelineSupport?.checks.some((check) => check.status === "met")).toBe(false);
  });

  it("reads legacy arrays without manufacturing guideline support", () => {
    expect(readSavedGroceryPayload(JSON.stringify(completeItems))).toEqual({ items: completeItems });
    const prepared = prepareSavedGroceryPayload(completeItems);
    expect(prepared).toEqual({ success: true, payload: { version: 2, items: completeItems } });
  });

  it("keeps items but omits invalid historical metadata", () => {
    const invalid = { ...support(), scope: "clinical_certification" };
    expect(readSavedGroceryPayload(JSON.stringify({ version: 2, items: completeItems, guidelineSupport: invalid }))).toEqual({ items: completeItems });
    expect(readSavedGroceryPayload("broken-json")).toEqual({ items: [] });
    expect(readSavedGroceryPayload(JSON.stringify({ version: 99, items: completeItems, guidelineSupport: support() }))).toEqual({ items: [] });
  });

  it("rejects malformed support, unsafe source URLs, broken references and missing eligible choices", () => {
    const invalidReports: unknown[] = [
      null,
      { ...support(), status: "certified" },
      { ...support(), checks: [{ ...support().checks[0], eligibleFoodIds: null }] },
      { ...support(), checks: [{ ...support().checks[0], sourceIds: ["unknown-source"] }] },
      { ...support(), evidence: support().evidence.map((entry) => ({ ...entry, sourceUrl: "javascript:alert(1)" })) },
      { ...support(), evidence: support().evidence.map((entry) => ({ ...entry, sourceUrl: "not a url" })) },
      { ...support(), evidence: support().evidence.map((entry) => ({ ...entry, sourceUrl: null })) },
    ];
    for (const invalid of invalidReports) expect(prepareSavedGroceryPayload(completeItems, invalid).success).toBe(false);
  });

  it("does not retain a review for malformed item quantities", () => {
    const badItems = [{ foodId: "rice_red_coarse", quantity: "1" }];
    expect(prepareSavedGroceryPayload(badItems, support()).success).toBe(false);
    expect(readSavedGroceryPayload(JSON.stringify({ version: 2, items: badItems, guidelineSupport: support() }))).toEqual({ items: badItems });
  });
});

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(async () => ({ userId: "session-owner" })),
  savedGroceryList: { findMany: vi.fn(), create: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/db", () => ({ db: { savedGroceryList: mocks.savedGroceryList } }));
import { GET, POST } from "../src/app/api/grocery/saved/route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireUser.mockResolvedValue({ userId: "session-owner" });
  mocks.savedGroceryList.create.mockImplementation(async ({ data }) => ({ id: "saved-1", ...data }));
});
const postRequest = (body: unknown) => new NextRequest("http://localhost/api/grocery/saved", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

describe("saved grocery route guideline persistence", () => {
  it("preserves price evidence and full pack costs instead of trusting a stale client total", async () => {
    const food = BANGLADESH_FOOD_CATALOG.find(entry => entry.id === "curd_tok_doi")!;
    const quote = quoteBestPrice(food, 0.1);
    const item = { foodId: food.id, quantity: 0.1, ...quote, itemTotal: 15, purchase: { ...quote.purchase, totalBdt: 15 } };
    const response = await POST(postRequest({ items: [item], actualCost: 15 }));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.list.actualCost).toBe(75);
    expect(data.list.items[0].itemTotal).toBe(75);
    expect(data.list.items[0].purchase).toMatchObject({ purchaseQuantity: 0.5, surplusQuantity: 0.4, totalBdt: 75 });
    const read = readSavedGroceryPayload(JSON.stringify({ version: 2, items: [item] }));
    expect(read.items[0]).toMatchObject({ itemTotal: 75, pricing: quote.pricing });
  });

  it("rejects invalid price source or pack metadata before saving", async () => {
    const food = BANGLADESH_FOOD_CATALOG.find(entry => entry.id === "curd_tok_doi")!;
    const quote = quoteBestPrice(food, 0.1);
    const response = await POST(postRequest({ items: [{ foodId: food.id, quantity: 0.1, ...quote, pricing: { ...quote.pricing, packOptions: [] } }] }));
    expect(response.status).toBe(400);
    expect(mocks.savedGroceryList.create).not.toHaveBeenCalled();
  });

  it("writes a versioned envelope and returns the recomputed review under session ownership", async () => {
    const items = completeItems.filter((item) => item.foodId === "rice_red_coarse");
    const response = await POST(postRequest({ userId: "someone-else", title: "Saved plan", items, guidelineSupport: support() }));
    expect(response.status).toBe(200);
    const data = await response.json();
    const written = mocks.savedGroceryList.create.mock.calls[0][0].data;
    expect(written.userId).toBe("session-owner");
    expect(JSON.parse(written.rawItemsJson).version).toBe(2);
    expect(data.list.items).toEqual(items);
    expect(data.list.guidelineSupport.status).toBe("partial");
  });

  it("returns 400 for invalid supplied metadata before writing", async () => {
    const response = await POST(postRequest({ items: completeItems, guidelineSupport: { ...support(), scope: "unsupported_scope" } }));
    expect(response.status).toBe(400);
    expect(mocks.savedGroceryList.create).not.toHaveBeenCalled();
  });

  it("reads only the session user's lists and supports old, current and invalid-metadata records", async () => {
    mocks.savedGroceryList.findMany.mockResolvedValue([
      { id: "old", rawItemsJson: JSON.stringify(completeItems) },
      { id: "current", rawItemsJson: JSON.stringify({ version: 2, items: [], guidelineSupport: support() }) },
      { id: "invalid", rawItemsJson: JSON.stringify({ version: 2, items: completeItems, guidelineSupport: { status: "met" } }) },
    ]);
    const response = await GET(new NextRequest("http://localhost/api/grocery/saved?userId=someone-else"));
    expect(response.status).toBe(200);
    expect(mocks.savedGroceryList.findMany.mock.calls[0][0].where).toEqual({ userId: "session-owner" });
    const { lists } = await response.json();
    expect(lists[0].items).toEqual(completeItems);
    expect(lists[0]).not.toHaveProperty("guidelineSupport");
    expect(lists[1].guidelineSupport.status).toBe("partial");
    expect(lists[1].guidelineSupport.checks.some((check: { status: string }) => check.status === "met")).toBe(false);
    expect(lists[2].items).toEqual(completeItems);
    expect(lists[2]).not.toHaveProperty("guidelineSupport");
  });
});

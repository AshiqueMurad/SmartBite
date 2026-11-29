import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalizeFoodText, expandRetrievalQuery, normalizeLocalizedQuantity, normalizeLocalizedText } from "../src/lib/localized-food";
import { assessFoodMatch, cleanIngredientQuery, ingredientFoodState } from "../src/lib/nutrition-identity";
import { photoIngredientMass, reconcileMealNutrition } from "../src/lib/nutrition-reconciliation";
import type { SourcedFood } from "../src/lib/nutrition-types";
import { resolveIngredient } from "../src/lib/services/ingredient-matcher";
import { filterCatalogFoods, preferenceTextConflicts } from "../src/lib/services/catalog-preferences";
import { clearNutritionCache, lookupFood } from "../src/lib/services/nutrition-sources";

beforeEach(() => clearNutritionCache());
afterEach(() => { clearNutritionCache(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Unicode food names and bounded local aliases", () => {
  it("keeps unknown Bangla names and combining marks instead of an empty query", () => {
    const unknown = "অপরিচিত শস্য";
    expect(cleanIngredientQuery(unknown)).toBe(normalizeLocalizedText(unknown));
    expect(normalizeLocalizedText(" কাঁঠাল ")).toBe("কাঁঠাল");
    expect(canonicalizeFoodText("অপরিচিত শস্য, raw")).toBe("অপরিচিত শস্য, raw");
    expect(assessFoodMatch(unknown, "Rice, raw", "raw")).not.toBe("matched");
  });

  it.each([
    ["ডিম", "eggs_farm_dozen"], ["deem", "eggs_farm_dozen"],
    ["বেগুন", "veg_begun_eggplant"], ["begun", "veg_begun_eggplant"],
    ["পালং শাক", "veg_palong_shak"], ["palong shaak", "veg_palong_shak"],
    ["মসুর ডাল", "dal_masoor"], ["mosur dal", "dal_masoor"],
    ["ঢেঁড়স", "veg_dherosh_okra"], ["শসা", "veg_cucumber_shosha"],
    ["রুই মাছ", "fish_rui_medium"], ["rui mach", "fish_rui_medium"],
    ["লাল চাল", "rice_red_coarse"], ["lal chaal", "rice_red_coarse"],
    ["আটা", "atta_whole_wheat"], ["সরিষার তেল", "oil_mustard"],
  ])("maps a supported local ingredient %s without changing catalog identity", (name, id) => {
    expect(resolveIngredient(name).food?.id).toBe(id);
  });

  it.each(["নারকেলের দুধ", "narkel dudh", "almond milk", "সয়া দুধ"])("does not turn an unsupported plant drink into cow milk: %s", name => {
    expect(resolveIngredient(name).food).toBeNull();
  });
  it.each(["ডিম ও মাছ", "dim ar mach", "egg and fish", "আলু, ফুলকপি"])("does not resolve a multi-food phrase to only its first ingredient: %s", name => {
    expect(resolveIngredient(name).food).toBeNull();
  });

  it.each([
    ["মুরগির ভুনা", null, "Chicken, raw"],
    ["ডিম ভুনা", "eggs_farm_dozen", "Egg, whole, cooked"],
  ])("does not turn an unsupported prepared phrase into a nutrient identity: %s", (name, groceryId, sourceName) => {
    // A known component may inform groceries, but this is not a recipe decomposition.
    expect(resolveIngredient(name as string).food?.id ?? null).toBe(groceryId);
    expect(cleanIngredientQuery(name as string)).toContain("ভুনা");
    expect(assessFoodMatch(name as string, sourceName as string)).not.toBe("matched");
  });

  it("distinguishes generic uncooked rice names from intrinsically cooked bhat", () => {
    expect(cleanIngredientQuery("কাঁচা চাল")).toBe("raw rice");
    expect(cleanIngredientQuery("ভাত")).toBe("cooked rice");
    expect(cleanIngredientQuery("bhat")).toBe("cooked rice");
    expect(ingredientFoodState("চাল", undefined)).toBe("unknown");
    expect(ingredientFoodState("কাঁচা ভাত", "cooked")).toBe("unknown");
    expect(ingredientFoodState("ranna kora dim", undefined)).toBe("cooked");
  });

  it.each([
    ["ভাত", "Rice, cooked"], ["bhat", "Rice, cooked"],
    ["সেদ্ধ ভাত", "Rice, cooked, boiled"], ["কাঁচা ডিম", "Egg, whole, raw"],
    ["kancha begun", "Eggplant, raw"],
  ])("allows a compatible database food after explicit translation: %s", (query, matched) => {
    expect(assessFoodMatch(query, matched)).toBe("matched");
  });

  it.each([
    ["ভাত", "Rice, raw"], ["কাঁচা চাল", "Rice, cooked"],
    ["সেদ্ধ মুরগি", "Chicken, roasted"], ["রান্না করা ডিম", "Egg, yolk, cooked"],
    ["কাঁচা পেঁপে", "Papaya, ripe, raw"], ["নারকেল", "Coconut milk, raw"],
  ])("retains preparation and food-part safety after translation: %s", (query, matched) => {
    expect(assessFoodMatch(query, matched, "raw")).not.toBe("matched");
  });

  it("expands guideline concepts while retaining the user's Bangla text", () => {
    const query = "প্রোটিন, শাকসবজি, লবণ এবং আঁশ";
    const expanded = expandRetrievalQuery(query);
    expect(expanded).toContain(normalizeLocalizedText(query));
    for (const term of ["protein", "vegetables", "sodium", "fiber"]) expect(expanded).toContain(term);
    expect(expandRetrievalQuery("ojon komate lobon kom, palong shaak")).toContain("weight loss");
    expect(expandRetrievalQuery("ojon komate lobon kom, palong shaak")).toContain("spinach");
    expect(expandRetrievalQuery("পালং শাক")).toContain("vegetables");
    expect(canonicalizeFoodText("ওজন কমাতে অপরিচিত খাবার")).toContain("অপরিচিত খাবার");
  });
});

describe("Bangla quantity notation keeps mass uncertainty", () => {
  it.each([
    ["১০০গ্রাম", 100], ["১০০.৫ গ্রাম", 100.5], ["০.৫ কেজি", 500],
    ["প্রায় ২০০ গ্রাম", 200], ["১ বাটি (১০০গ্রাম)", 100], ["100.৫ গ্রাম", 100.5],
  ])("recognizes explicit estimated grams %s", (quantity, grams) => {
    expect(photoIngredientMass({ name: "ভাত", quantity: String(quantity) })).toMatchObject({ massGrams: grams, massBasis: "model_estimate" });
  });

  it.each([
    "১ কাপ", "২ পিস", "১০০মিলি", "১ লিটার", "১০০–১৫০গ্রাম", "১০০থেকে২০০গ্রাম",
    "২x১০০গ্রাম", "২ গুণ ১০০ গ্রাম", "১০০ গ্রাম প্রতি বাটি", "১০০ গ্রাম করে",
    "১/২ কেজি", "½ কেজি", "১০০,৫গ্রাম", "১০০।৫গ্রাম", "১০০·৫ গ্রাম",
    "১০০ গ্রাম পর্যন্ত", "১০০ গ্রামের কম", "-১০০গ্রাম", "১e৩গ্রাম",
  ])("does not convert unsupported household or ambiguous quantity %s", quantity => {
    expect(photoIngredientMass({ name: "ভাত", quantity }).massGrams).toBeNull();
  });

  it("preserves unknown modifiers and conflicting structured gram estimates", () => {
    expect(normalizeLocalizedQuantity("অপরিচিত ১০০গ্রাম")).toContain("অপরিচিত");
    expect(photoIngredientMass({ name: "ভাত", quantity: "১০০গ্রাম", estimatedGrams: 200 }).massGrams).toBeNull();
  });
});

describe("localized restrictions stay authoritative", () => {
  it.each([
    ["egg", "ডিম", "dim"], ["fish", "মাছ", "mach"],
    ["milk", "দুধে অ্যালার্জি", "doodh"], ["peanut", "চিনা বাদাম", "cinabadam"],
    ["soy", "সয়া", "soyabean"], ["gluten", "গ্লুটেন", "atta"],
  ])("preserves the exclusions for English/Bangla/Banglish %s", (english, bangla, banglish) => {
    const ids = (allergy: string) => filterCatalogFoods([allergy]).map(food => food.id);
    expect(ids(bangla)).toEqual(ids(english));
    expect(ids(banglish)).toEqual(ids(english));
  });

  it("applies cow-milk allergy to dairy foods while retaining the plant-milk caveat", () => {
    const ids = filterCatalogFoods(["গরুর দুধ"]).map(food => food.id);
    expect(ids).not.toContain("milk_cow_liquid"); expect(ids).not.toContain("curd_tok_doi");
    expect(preferenceTextConflicts("গরুর দুধ খান", { dietaryRestrictions: ["ভেগান"] })).not.toEqual([]);
    expect(preferenceTextConflicts("নারকেলের দুধ", { dietaryRestrictions: ["ভেগান"] })).toEqual([]);
    expect(preferenceTextConflicts("কাঠবাদামের দুধ", { allergies: ["almond"] })).not.toEqual([]);
  });

  it("filters disliked local foods and never mistakes eggplant for an egg", () => {
    expect(filterCatalogFoods([], [], [], ["বেগুন"]).some(food => food.id === "veg_begun_eggplant")).toBe(false);
    expect(preferenceTextConflicts("বেগুন", { allergies: ["ডিম"] })).toEqual([]);
    expect(preferenceTextConflicts("ডিম খান", { allergies: ["egg"] })).not.toEqual([]);
    expect(preferenceTextConflicts("cinabadam", { allergies: ["peanut"] })).not.toEqual([]);
    expect(filterCatalogFoods([], [], ["ভেগান ডায়েট"]).map(food => food.id)).toEqual(filterCatalogFoods([], [], ["vegan"]).map(food => food.id));
    expect(filterCatalogFoods([], [], ["niramish"]).map(food => food.id)).toEqual(filterCatalogFoods([], [], ["vegetarian"]).map(food => food.id));
    expect(filterCatalogFoods(["ডিম ও মাছ"]).map(food => food.id)).toEqual(filterCatalogFoods(["egg", "fish"]).map(food => food.id));
    expect(preferenceTextConflicts("dim", { allergies: ["dim ar mach"] })).not.toEqual([]);
    expect(preferenceTextConflicts("mach", { allergies: ["dim ar mach"] })).not.toEqual([]);
  });
});

describe("localized nutrition lookup and reconciliation", () => {
  it("looks up and calculates a Bangla food while preserving raw/cooked source selection", async () => {
    vi.stubEnv("NUTRITION_LOOKUP_ENABLED", "true");
    const fetcher = vi.fn(async (url: string) => {
      expect(new URL(url).searchParams.get("query")).toBe("cooked rice");
      return Response.json({ foods: ["Rice, raw", "Rice, cooked"].map((description, index) => ({
        fdcId: index + 1, description, dataType: "Foundation", foodNutrients: [
          { nutrientId: 1008, value: index ? 130 : 360, unitName: "kcal" },
          { nutrientId: 1003, value: 2.7, unitName: "g" }, { nutrientId: 1005, value: 28, unitName: "g" },
          { nutrientId: 1004, value: 0.3, unitName: "g" },
        ],
      })) });
    });
    vi.stubGlobal("fetch", fetcher);
    const sourced = await lookupFood("ভাত");
    expect(sourced?.matchedName).toBe("Rice, cooked");
    const result = reconcileMealNutrition({ ingredients: [{ name: "ভাত", quantity: "২০০গ্রাম" }], modelTotals: {}, sourced: [sourced as SourcedFood] });
    expect(result.nutrients.kcal).toMatchObject({ value: 260, basis: "database" });
    expect(result.nutrients.sugar.value).toBeNull();
    expect(result.ingredients[0].massBasis).toBe("model_estimate");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

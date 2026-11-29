/**
 * Live nutrition lookups from public food databases.
 *
 * Order of sources: Nutritics (only when configured), then USDA FoodData Central
 * (raw and generic foods), then Open Food Facts (packaged products), then Edamam (only when
 * credentials are configured). Every value keeps
 * its source and fetch time. Results are cached in memory, each request has a timeout, and a
 * source that fails or returns nothing relevant is skipped rather than guessed.
 */

import { mapNutriticsFoods } from "./data-parsers";
import { assessFoodMatch, cleanIngredientQuery, isRelevantMatch } from "@/lib/nutrition-identity";
import type { Per100g, SourcedFood } from "@/lib/nutrition-types";
export { cleanIngredientQuery, isRelevantMatch } from "@/lib/nutrition-identity";
export type { NutritionSourceName, Per100g, SourcedFood } from "@/lib/nutrition-types";

const REQUEST_TIMEOUT_MS = 4000;
const POSITIVE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 60 * 60 * 1000;

const cache = new Map<string, { value: SourcedFood | null; expiresAt: number }>();
const inflight = new Map<string, Promise<SourcedFood | null>>();

function toNumber(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Rejects values no real food can have, such as more than 900 kcal per 100 g of a whole food. */
function isPlausible(p: Per100g): boolean {
  const values = Object.values(p).filter((v): v is number => v !== null);
  return values.length > 0 && values.every(v => Number.isFinite(v) && v >= 0)
    && (p.kcal === null || p.kcal <= 900)
    && [p.protein, p.carbs, p.fat, p.fiber, p.sugar].every(v => v === null || v <= 100)
    && (p.sodiumMg === null || p.sodiumMg <= 100000)
    && (p.protein ?? 0) + (p.carbs ?? 0) + (p.fat ?? 0) <= 105;
}

function usableForCalculation(food: SourcedFood): boolean {
  return food.identity === "name_match" && food.basis === "per_100g" && assessFoodMatch(food.query, food.matchedName) === "matched";
}

function preferredMatch(foods: SourcedFood[]): SourcedFood | null {
  return foods.find(usableForCalculation) ?? foods[0] ?? null;
}

async function fetchJson(url: string, init?: RequestInit): Promise<any | null> {
  try {
    const res = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// USDA FoodData Central nutrient IDs.
const USDA_NUTRIENT = { kcal: 1008, kcalGeneral: 2047, kcalSpecific: 2048, protein: 1003, fat: 1004, carbs: 1005, fiber: 1079, sugar: 2000, sugarLegacy: 1063, sodium: 1093 };

async function lookupUsda(query: string): Promise<SourcedFood | null> {
  const key = process.env.USDA_API_KEY || "DEMO_KEY";
  const url =
    `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}` +
    `&query=${encodeURIComponent(query)}&pageSize=5&dataType=${encodeURIComponent("Foundation,SR Legacy")}`;
  const data = await fetchJson(url);
  const foods: any[] = Array.isArray(data?.foods) ? data.foods : [];
  const matches: SourcedFood[] = [];

  for (const food of foods) {
    const name = String(food.description ?? "");
    if (!isRelevantMatch(query, name)) continue;
    if (!Number.isInteger(Number(food.fdcId)) || Number(food.fdcId) <= 0) continue;
    if (food.dataType && !["Foundation", "SR Legacy"].includes(food.dataType)) continue;

    const nutrients = new Map<number, number>();
    for (const n of Array.isArray(food.foodNutrients) ? food.foodNutrients : []) {
      const id = Number(n.nutrientId);
      const value = toNumber(n.value);
      const expectedUnit = [1008, 2047, 2048].includes(id) ? "kcal" : id === USDA_NUTRIENT.sodium ? "mg" : "g";
      // A limit-of-quantification zero is not evidence of an exact zero amount.
      if (value !== null && String(n.unitName ?? "").toLowerCase() === expectedUnit && !(toNumber(n.loq) ?? 0)) nutrients.set(id, value);
    }

    const per100g: Per100g = {
      kcal: nutrients.get(USDA_NUTRIENT.kcalSpecific) ?? nutrients.get(USDA_NUTRIENT.kcalGeneral) ?? nutrients.get(USDA_NUTRIENT.kcal) ?? null,
      protein: nutrients.get(USDA_NUTRIENT.protein) ?? null,
      carbs: nutrients.get(USDA_NUTRIENT.carbs) ?? null,
      fat: nutrients.get(USDA_NUTRIENT.fat) ?? null,
      fiber: nutrients.get(USDA_NUTRIENT.fiber) ?? null,
      sugar: nutrients.get(USDA_NUTRIENT.sugar) ?? nutrients.get(USDA_NUTRIENT.sugarLegacy) ?? null,
      sodiumMg: nutrients.get(USDA_NUTRIENT.sodium) ?? null,
    };
    if (!isPlausible(per100g)) continue;

    matches.push({
      query,
      matchedName: name,
      source: "USDA FoodData Central",
      sourceRef: `fdc:${food.fdcId}`,
      sourceUrl: `https://fdc.nal.usda.gov/food-details/${food.fdcId}/nutrients`,
      fetchedAt: new Date().toISOString(),
      per100g,
      basis: "per_100g",
      identity: "name_match",
      allergens: [],
    });
  }
  return preferredMatch(matches);
}

async function lookupOpenFoodFacts(query: string): Promise<SourcedFood | null> {
  const url =
    `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}` +
    `&search_simple=1&action=process&json=1&page_size=5`;
  const data = await fetchJson(url);
  const products: any[] = Array.isArray(data?.products) ? data.products : [];

  for (const p of products) {
    const name = String(p.product_name ?? "");
    if (!name || !isRelevantMatch(query, name)) continue;
    const n = p.nutriments ?? {};

    const kcal = toNumber(n["energy-kcal_100g"]);
    const protein = toNumber(n["proteins_100g"]);
    const carbs = toNumber(n["carbohydrates_100g"]);
    const fat = toNumber(n["fat_100g"]);
    const sodiumG = toNumber(n["sodium_100g"]);
    const per100g: Per100g = {
      kcal,
      protein,
      carbs,
      fat,
      fiber: toNumber(n["fiber_100g"]),
      sugar: toNumber(n["sugars_100g"]),
      sodiumMg: sodiumG === null ? null : Math.round(sodiumG * 1000),
    };
    if (!isPlausible(per100g)) continue;

    return {
      query,
      matchedName: name,
      source: "Open Food Facts",
      sourceRef: `off:${p.code ?? "unknown"}`,
      ...(/^\d+$/.test(String(p.code ?? "")) ? { sourceUrl: `https://world.openfoodfacts.org/product/${p.code}` } : {}),
      fetchedAt: new Date().toISOString(),
      per100g,
      basis: /^(g|kg)$/i.test(String(p.product_quantity_unit ?? "")) ? "per_100g"
        : /^(ml|l)$/i.test(String(p.product_quantity_unit ?? "")) ? "per_100ml" : "unknown",
      identity: "unverified_product",
      allergens: Array.isArray(p.allergens_tags) ? p.allergens_tags.map((t: string) => t.replace(/^en:/, "")) : [],
    };
  }
  return null;
}

async function lookupEdamam(query: string): Promise<SourcedFood | null> {
  const appId = process.env.EDAMAM_APP_ID;
  const appKey = process.env.EDAMAM_APP_KEY;
  if (!appId || !appKey) return null;

  // Asking for exactly 100 g makes the returned totals per-100g values.
  const url =
    `https://api.edamam.com/api/nutrition-data?app_id=${encodeURIComponent(appId)}` +
    `&app_key=${encodeURIComponent(appKey)}&ingr=${encodeURIComponent(`100 g ${query}`)}`;
  const data = await fetchJson(url);
  const totals = data?.totalNutrients;
  const weight = toNumber(data?.totalWeight);
  if (!totals || !weight || weight <= 0) return null;

  const scale = 100 / weight;
  const q = (key: string, expectedUnit = "g"): number | null => {
    if (String(totals[key]?.unit ?? "").toLowerCase() !== expectedUnit) return null;
    const v = toNumber(totals[key]?.quantity);
    return v === null ? null : v * scale;
  };
  const kcal = q("ENERC_KCAL", "kcal");
  const protein = q("PROCNT");
  const carbs = q("CHOCDF");
  const fat = q("FAT");
  const per100g: Per100g = {
    kcal,
    protein,
    carbs,
    fat,
    fiber: q("FIBTG"),
    sugar: q("SUGAR"),
    sodiumMg: q("NA", "mg"),
  };
  if (!isPlausible(per100g)) return null;
  const parsedIngredients = Array.isArray(data.ingredients)
    ? data.ingredients.flatMap((ingredient: any) => Array.isArray(ingredient?.parsed) ? ingredient.parsed : []) : [];
  // Some plans omit parsed identity. Echoing the requested query would falsely verify the match.
  const parsedFood = parsedIngredients.length === 1 ? parsedIngredients[0] : null;
  const matchedName = typeof parsedFood?.food === "string" ? parsedFood.food
    : typeof parsedFood?.food?.label === "string" ? parsedFood.food.label
    : typeof parsedFood?.foodMatch === "string" ? parsedFood.foodMatch : "Unverified ingredient";

  return {
    query,
    matchedName,
    source: "Edamam",
    sourceRef: `edamam:${query}`,
    fetchedAt: new Date().toISOString(),
    per100g,
    basis: "per_100g",
    identity: parsedFood && isRelevantMatch(query, matchedName) ? "name_match" : "unverified",
    allergens: [],
  };
}

/**
 * Configured Nutritics adapter. Enabled only when both
 * NUTRITICS_SEARCH_URL and NUTRITICS_API_KEY are set. The URL is a template with {query} and
 * {key} placeholders, because the account's endpoint and auth scheme come from its own
 * documentation and are not assumed here.
 */
async function lookupNutritics(query: string): Promise<SourcedFood | null> {
  const template = process.env.NUTRITICS_SEARCH_URL;
  const key = process.env.NUTRITICS_API_KEY;
  if (!template || !key) return null;
  const url = template
    .replace("{query}", encodeURIComponent(query))
    .replace("{key}", encodeURIComponent(key));
  const data = await fetchJson(url);
  const matches: SourcedFood[] = [];
  for (const food of mapNutriticsFoods(data)) {
    if (!isRelevantMatch(query, food.name) || !isPlausible(food.per100g)) continue;
    matches.push({
      query,
      matchedName: food.name,
      source: "Nutritics",
      sourceRef: `nutritics:${food.name}`,
      fetchedAt: new Date().toISOString(),
      per100g: food.per100g,
      basis: "per_100g",
      identity: "name_match",
      allergens: food.allergens,
    });
  }
  return preferredMatch(matches);
}

/** Looks up one food. Tries each source in order and returns the first relevant, plausible hit. */
export async function lookupFood(rawQuery: string): Promise<SourcedFood | null> {
  if (process.env.NUTRITION_LOOKUP_ENABLED === "false") return null;
  const query = cleanIngredientQuery(rawQuery);
  if (!query) return null;

  const hit = cache.get(query);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const pending = inflight.get(query);
  if (pending) return pending;

  const work = (async () => {
    let value: SourcedFood | null = null;
    for (const lookup of [lookupNutritics, lookupUsda, lookupOpenFoodFacts, lookupEdamam]) {
      const candidate = await lookup(query);
      if (!candidate) continue;
      if (!value) value = candidate;
      if (usableForCalculation(candidate)) { value = candidate; break; }
    }
    cache.set(query, { value, expiresAt: Date.now() + (value ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS) });
    return value;
  })().finally(() => {
    inflight.delete(query);
  });

  inflight.set(query, work);
  return work;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise
      .then((v) => resolve(v))
      .catch(() => resolve(null))
      .finally(() => clearTimeout(timer));
  });
}

/**
 * Looks up several ingredients in parallel with a per-item time budget. Items that do not
 * finish in time are left out, and their lookups still finish in the background for the cache.
 */
export async function enrichIngredients(names: string[], perItemMs = 4500, maxItems = 8): Promise<SourcedFood[]> {
  const unique = [...new Set(names.map(cleanIngredientQuery).filter(Boolean))].slice(0, maxItems);
  const results = await Promise.all(unique.map((n) => withTimeout(lookupFood(n), perItemMs)));
  return results.filter((r): r is SourcedFood => r !== null);
}

/** Clears the cache. Used by tests. */
export function clearNutritionCache(): void {
  cache.clear();
  inflight.clear();
}

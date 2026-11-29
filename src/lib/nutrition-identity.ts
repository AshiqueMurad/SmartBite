/** Pure, conservative food-name and preparation checks shared by lookups and reconciliation. */
import { canonicalizeFoodText, normalizeLocalizedQuantity } from "./localized-food";

export type FoodState = "raw" | "cooked" | "unknown";

const STOPWORDS = new Set(["raw", "uncooked", "cooked", "fresh", "with", "and", "the", "of", "style", "plain", "boiled", "steamed", "roasted", "grilled", "baked", "poached"]);

export function cleanIngredientQuery(raw: string): string {
  return canonicalizeFoodText(normalizeLocalizedQuantity(raw))
    .replace(/\([^)]*\)/g, " ")
    .replace(/\d+(\.\d+)?\s*(g|gm|kg|ml|l|pcs|piece|pieces|cup|cups|tbsp|tsp|bowl|plate)\b/gi, " ")
    .replace(/[^\p{L}\p{M}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim().toLowerCase().split(" ").filter(Boolean).slice(0, 8).join(" ");
}

function stem(word: string): string {
  if (word === "potatoes") return "potato";
  if (word === "tomatoes") return "tomato";
  if (word === "leaves") return "leaf";
  return word.length > 3 ? word.replace(/s$/, "") : word;
}

function identityTokens(text: string): string[] {
  return canonicalizeFoodText(text).split(/[^\p{L}\p{M}]+/u)
    .filter(t => (t.length > 2 || /\p{Script=Bengali}/u.test(t)) && !STOPWORDS.has(t)).map(stem);
}

/** Search relevance is not sufficient evidence to calculate a meal. */
export function isRelevantMatch(query: string, matchedName: string): boolean {
  const terms = identityTokens(query);
  const matched = new Set(identityTokens(matchedName));
  return terms.length > 0 && terms.every(term => matched.has(term));
}

export function inferFoodState(name: string): FoodState {
  name = canonicalizeFoodText(name);
  const raw = /\b(raw|uncooked)\b/i.test(name);
  const cooked = /\b(cooked|boiled|steamed|fried|roasted|grilled|baked|poached|stewed)\b/i.test(name);
  return raw === cooked ? "unknown" : raw ? "raw" : "cooked";
}

export function ingredientFoodState(name: string, explicitState: unknown): FoodState {
  name = canonicalizeFoodText(name);
  if (typeof explicitState === "string") explicitState = canonicalizeFoodText(explicitState);
  if (/\b(raw|uncooked)\b/i.test(name) && /\b(cooked|boiled|steamed|fried|roasted|grilled|baked|poached|stewed)\b/i.test(name)) return "unknown";
  const inferred = inferFoodState(name);
  if (explicitState !== "raw" && explicitState !== "cooked") return inferred;
  return inferred !== "unknown" && inferred !== explicitState ? "unknown" : explicitState;
}

export function ingredientNutritionQuery(ingredient: { name: string; foodState?: unknown }): string {
  const state = ingredientFoodState(ingredient.name, ingredient.foodState);
  const name = cleanIngredientQuery(ingredient.name);
  return state !== "unknown" && inferFoodState(name) === "unknown" ? `${name} ${state}` : name;
}

export type FoodMatchStatus = "matched" | "ambiguous_identity" | "incompatible_state" | "unknown_state";

// These forms and edible parts are not interchangeable nutrient records. Unspecified varieties
// can remain generic estimates, but a shared word must not turn rice into rice flour or soup.
const DISTINCT_FORMS = [
  /\b(fried|deep[- ]fried|stir[- ]fried)\b/i,
  /\b(dried|dehydrated|dry)\b/i,
  /\bcanned\b/i, /\bdrained\b/i,
  /\bflour\b/i, /\bpowder\b/i, /\bjuice\b/i, /\bpaste\b/i,
  /\bsoup\b/i, /\bstew\b/i, /\bcurry\b/i, /\bsauce\b/i,
  /\bpudding\b/i, /\bporridge\b/i, /\b(bread|cake|pie)\b/i,
  /\b(noodle|noodles|pasta)\b/i, /\b(oil|butter)\b/i,
  /\b(skin|skinless)\b/i, /\b(breast|thigh|wing|leg|liver)\b/i,
  /\b(yolk|yolks)\b/i, /\begg[, ]+whites?\b/i, /\bwhites?[, ]+egg\b/i,
  /\b(dish|mixture|mix|salad|biryani|pilaf)\b/i,
  /\b(salmon|tilapia|tuna|cod|rohu|hilsa|sardine|mackerel|catfish|carp|trout)\b/i,
];

const GENERIC_DESCRIPTORS = new Set(["white", "brown", "red", "green", "black", "yellow", "long", "medium", "short", "grain", "whole"]);

export function assessFoodMatch(query: string, matchedName: string, explicitState?: unknown): FoodMatchStatus {
  query = canonicalizeFoodText(query);
  matchedName = canonicalizeFoodText(matchedName);
  if (!isRelevantMatch(query, matchedName)) return "ambiguous_identity";
  if (DISTINCT_FORMS.some(form => form.test(query) !== form.test(matchedName))) return "ambiguous_identity";
  const queryTerms = new Set(identityTokens(query));
  const sourceHead = identityTokens(matchedName.split(/[,;(]/, 1)[0]);
  if (sourceHead.some(term => !queryTerms.has(term) && !GENERIC_DESCRIPTORS.has(term))) return "ambiguous_identity";
  const methods = (text: string) => (text.toLowerCase().match(/\b(boiled|steamed|fried|roasted|grilled|baked|poached|stewed)\b/g) ?? []).sort().join(",");
  if (methods(query) && methods(query) !== methods(matchedName)) return "ambiguous_identity";
  // A mixed dish cannot be substituted for one component merely because its name contains it.
  if (/\b(with|and)\b/i.test(matchedName) && !/\b(with|and)\b/i.test(query)) return "ambiguous_identity";
  const queryState = ingredientFoodState(query, explicitState);
  const sourceState = inferFoodState(matchedName);
  if (queryState === "unknown" || sourceState === "unknown") return "unknown_state";
  return queryState === sourceState ? "matched" : "incompatible_state";
}

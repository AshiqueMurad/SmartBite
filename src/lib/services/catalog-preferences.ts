import { BANGLADESH_FOOD_CATALOG, type FoodItemDefinition, type GroceryCategory } from "./bangladesh-food-db";
import { normalizeTerm, resolveIngredient, singularize } from "./ingredient-matcher";
import { assertSupportedPreferences, type CapabilityPreferences } from "./nutrition-capabilities";
import { canonicalizeFoodText } from "@/lib/localized-food";

export type FoodPreferences = CapabilityPreferences;

export interface PreferenceConflict {
  reason: "allergy" | "intolerance" | "diet" | "dislike";
  preference: string;
  matchedTerm: string;
  foodIds: string[];
}

function canonical(raw: string): string {
  return normalizeTerm(canonicalizeFoodText(raw)).split(" ").filter(Boolean).map(singularize).join(" ");
}

const hasPhrase = (text: string, phrase: string) => Boolean(phrase) && ` ${text} `.includes(` ${phrase} `);
const firstTerm = (text: string, terms: readonly string[]) => terms.find((term) => hasPhrase(text, canonical(term)));
const preferenceParts = (value: string) => canonicalizeFoodText(value).split(/[,;+/&]|\band\b/u).map(part => part.trim()).filter(Boolean);

const DAIRY_TERMS = ["milk", "cow milk", "cow's milk", "dairy", "lactose", "cheese", "butter", "ghee", "curd", "yogurt", "yoghurt", "paneer", "cream", "lassi", "whey", "casein", "caseinate", "dudh", "doi", "দুধ", "দই", "ঘি", "পনির"];
const EGG_TERMS = ["egg", "egg white", "egg yolk", "albumen", "ovalbumin", "omelet", "omelette", "mayonnaise", "mayo", "dim", "ডিম"];
const FISH_TERMS = ["fish", "rui", "rohu", "hilsa", "ilish", "katla", "tilapia", "pangas", "pangash", "tuna", "salmon", "sardine", "anchovy", "মাছ", "রুই", "ইলিশ", "কাতলা", "পাঙ্গাস", "তেলাপিয়া"];
const SHELLFISH_TERMS = ["shellfish", "shrimp", "prawn", "crab", "lobster", "crayfish", "mussel", "oyster", "scallop", "clam", "chingri", "galda", "চিংড়ি", "চিংড়ি", "কাঁকড়া"];
const PEANUT_TERMS = ["peanut", "groundnut", "ground nut", "monkey nut", "arachis", "china badam", "chinabadam", "চিনাবাদাম", "চিনা বাদাম"];
const TREE_NUT_TERMS = ["tree nut", "almond", "cashew", "walnut", "pistachio", "hazelnut", "pecan", "brazil nut", "macadamia", "kaju", "কাজু", "কাঠবাদাম"];
const NUT_TERMS = ["nut", "mixed nut", "badam", "বাদাম", ...PEANUT_TERMS, ...TREE_NUT_TERMS];
const GLUTEN_TERMS = ["gluten", "wheat", "atta", "maida", "barley", "rye", "bread", "pasta", "noodle", "roti", "chapati", "paratha", "গম", "আটা", "ময়দা", "ময়দা", "রুটি", "পরোটা"];
const SOY_TERMS = ["soy", "soya", "soybean", "soy bean", "tofu", "edamame", "সয়া", "সয়া", "সয়াবিন", "সয়াবিন", "টোফু"];
const MEAT_TERMS = ["meat", "poultry", "chicken", "beef", "mutton", "lamb", "goat", "duck", "turkey", "pork", "bacon", "ham", "lard", "gelatin", "gelatine", "murgi", "মাংস", "মুরগি", "গরু", "খাসি", "শূকর"];
const HALAL_CONCERN_TERMS = ["pork", "bacon", "ham", "lard", "gelatin", "gelatine", "alcohol", "wine", "beer", "rum", "শূকর", "মদ"];

interface AllergenDefinition {
  aliases: readonly string[];
  tags: readonly string[];
  terms: readonly string[];
  dairy?: boolean;
}

// Peanut and tree-nut text checks stay distinct. The catalogue's mixed-nut item
// does not specify every constituent, so either restriction conservatively excludes it.
const ALLERGEN_DEFINITIONS: readonly AllergenDefinition[] = [
  { aliases: EGG_TERMS, tags: ["egg"], terms: EGG_TERMS },
  { aliases: FISH_TERMS, tags: ["fish"], terms: FISH_TERMS },
  { aliases: SHELLFISH_TERMS, tags: ["shellfish"], terms: SHELLFISH_TERMS },
  { aliases: ["seafood", "sea food"], tags: ["fish", "shellfish"], terms: [...FISH_TERMS, ...SHELLFISH_TERMS] },
  { aliases: DAIRY_TERMS, tags: ["dairy"], terms: DAIRY_TERMS, dairy: true },
  { aliases: PEANUT_TERMS, tags: ["nuts"], terms: PEANUT_TERMS },
  { aliases: TREE_NUT_TERMS, tags: ["nuts"], terms: TREE_NUT_TERMS },
  { aliases: ["nut", "nuts", "mixed nuts", "badam", "বাদাম"], tags: ["nuts"], terms: NUT_TERMS },
  { aliases: GLUTEN_TERMS, tags: ["gluten"], terms: GLUTEN_TERMS },
  { aliases: SOY_TERMS, tags: ["soy"], terms: SOY_TERMS },
  { aliases: ["sesame", "sesame seed", "til", "তিল"], tags: ["sesame"], terms: ["sesame", "til", "তিল"] },
];

const ALLERGEN_BY_ALIAS = new Map(ALLERGEN_DEFINITIONS.flatMap((definition) =>
  definition.aliases.map((alias) => [canonical(alias), definition] as const)
));

function allergenDefinition(preference: string): AllergenDefinition | undefined {
  const key = canonical(preference)
    .replace(/^(?:allergic to|allergy to|intolerant to) /, "")
    .replace(/ (?:allergy|intolerance|sensitivity)$/, "");
  const plantMilkAllergen = key === "almond milk" ? "almond" : ["soy milk", "soya milk"].includes(key) ? "soy" : key;
  return ALLERGEN_BY_ALIAS.get(plantMilkAllergen);
}

function dietType(value: string): "vegan" | "vegetarian" | "pescatarian" | "halal" | undefined {
  const key = canonical(value).replace(/ (?:diet|খাবার|খাদ্য)$/, "");
  if (["vegan", "plant based", "plantbased"].includes(key)) return "vegan";
  if (["vegetarian", "veg", "নিরামিষ"].includes(key)) return "vegetarian";
  if (["pescatarian", "pescetarian"].includes(key)) return "pescatarian";
  if (["halal", "হালাল"].includes(key)) return "halal";
  return undefined;
}

const VEGAN_EXCLUDED_CATEGORIES = new Set<GroceryCategory>(["protein_fish", "protein_poultry_meat", "eggs_dairy"]);
const VEGETARIAN_EXCLUDED_CATEGORIES = new Set<GroceryCategory>(["protein_fish", "protein_poultry_meat"]);

function foodMatchesAllergen(food: FoodItemDefinition, preference: string): boolean {
  const parts = preferenceParts(preference);
  if (parts.length > 1) return parts.some(part => foodMatchesAllergen(food, part));
  const definition = allergenDefinition(preference);
  if (definition) return Boolean(food.allergyTags?.some((tag) => definition.tags.includes(tag.toLowerCase())));
  return foodMatchesName(food, preference);
}

function foodMatchesName(food: FoodItemDefinition, preference: string): boolean {
  const term = canonical(preference);
  const resolved = resolveIngredient(preference).food;
  if (resolved?.id === food.id) return true;
  // "Chicken" describes the source of these eggs, not a poultry-meat ingredient.
  if (food.id.startsWith("eggs_") && resolved?.category === "protein_poultry_meat") return false;
  return hasPhrase(canonical(`${food.id} ${food.genericName} ${food.genericNameBn}`), term);
}

function foodMatchesDislike(food: FoodItemDefinition, dislike: string): boolean {
  return foodMatchesAllergen(food, dislike);
}

function foodConflicts(food: FoodItemDefinition, preferences: FoodPreferences): PreferenceConflict[] {
  const conflicts: PreferenceConflict[] = [];
  const add = (reason: PreferenceConflict["reason"], preference: string) =>
    conflicts.push({ reason, preference, matchedTerm: food.genericName, foodIds: [food.id] });
  for (const allergy of preferences.allergies ?? []) if (foodMatchesAllergen(food, allergy)) add("allergy", allergy);
  for (const intolerance of preferences.intolerances ?? []) if (foodMatchesAllergen(food, intolerance)) add("intolerance", intolerance);
  for (const restriction of preferences.dietaryRestrictions ?? []) {
    const diet = dietType(restriction);
    if (
      (diet === "vegan" && VEGAN_EXCLUDED_CATEGORIES.has(food.category)) ||
      (diet === "vegetarian" && VEGETARIAN_EXCLUDED_CATEGORIES.has(food.category)) ||
      (diet === "pescatarian" && food.category === "protein_poultry_meat")
    ) add("diet", restriction);
  }
  for (const dislike of preferences.dislikedFoods ?? []) if (foodMatchesDislike(food, dislike)) add("dislike", dislike);
  return conflicts;
}

/**
 * Filters known catalogue foods only. Portion-dependent unsupported restrictions throw
 * instead of returning an apparently compliant unfiltered catalogue.
 */
export function filterCatalogFoods(
  allergies: readonly string[] = [],
  intolerances: readonly string[] = [],
  dietaryRestrictions: readonly string[] = [],
  dislikedFoods: readonly string[] = []
): FoodItemDefinition[] {
  const preferences = { allergies, intolerances, dietaryRestrictions, dislikedFoods };
  assertSupportedPreferences(preferences);
  return BANGLADESH_FOOD_CATALOG.filter((food) => foodConflicts(food, preferences).length === 0);
}

const CATALOG_LABELS = BANGLADESH_FOOD_CATALOG.flatMap((food) =>
  [food.genericName, food.genericNameBn].map((name) => ({ food, name, normalized: canonical(name) }))
).sort((a, b) => b.normalized.length - a.normalized.length);

function withoutPlantMilk(text: string): string {
  let result = ` ${text} `;
  for (const prefix of ["soy", "soya", "almond", "oat", "coconut", "rice", "plant", "plant based"]) {
    result = result.replaceAll(` ${prefix} milk `, " ");
  }
  return result.trim();
}

/**
 * Finds known conflicting food mentions, for scan warnings and conservative generated-
 * recommendation review. It is not ingredient certification or negation interpretation:
 * even a generated sentence saying "avoid milk" can be withheld for a milk restriction.
 * Exact catalogue names are resolved before loose words (eg. chicken eggs are not meat).
 */
export function preferenceTextConflicts(text: string, preferences: FoodPreferences): PreferenceConflict[] {
  assertSupportedPreferences(preferences);
  let remainder = canonical(text);
  const conflicts: PreferenceConflict[] = [];
  for (const entry of CATALOG_LABELS) {
    if (!hasPhrase(remainder, entry.normalized)) continue;
    conflicts.push(...foodConflicts(entry.food, preferences).map((conflict) => ({ ...conflict, matchedTerm: entry.name })));
    remainder = ` ${remainder} `.replaceAll(` ${entry.normalized} `, " ").trim();
  }

  const add = (reason: PreferenceConflict["reason"], preference: string, matchedTerm: string) => {
    const foodIds = BANGLADESH_FOOD_CATALOG.filter((food) => foodConflicts(food, {
      allergies: reason === "allergy" ? [preference] : [],
      intolerances: reason === "intolerance" ? [preference] : [],
      dietaryRestrictions: reason === "diet" ? [preference] : [],
      dislikedFoods: reason === "dislike" ? [preference] : [],
    }).length > 0).map((food) => food.id);
    conflicts.push({ reason, preference, matchedTerm, foodIds });
  };

  for (const [reason, values] of [["allergy", preferences.allergies], ["intolerance", preferences.intolerances]] as const) {
    for (const preference of values ?? []) {
      for (const part of preferenceParts(preference)) {
        const definition = allergenDefinition(part);
        const terms = definition?.terms ?? [part];
        const term = firstTerm(definition?.dairy ? withoutPlantMilk(remainder) : remainder, terms);
        if (term) add(reason, preference, term);
      }
    }
  }
  for (const preference of preferences.dietaryRestrictions ?? []) {
    const diet = dietType(preference);
    const meatTerms = diet === "pescatarian" ? MEAT_TERMS : [...MEAT_TERMS, ...FISH_TERMS, ...SHELLFISH_TERMS];
    let term: string | undefined;
    if (diet === "halal") term = firstTerm(remainder, HALAL_CONCERN_TERMS);
    if (diet === "vegetarian" || diet === "vegan" || diet === "pescatarian") term = firstTerm(remainder, meatTerms);
    if (diet === "vegan" && !term) term = firstTerm(remainder, [...EGG_TERMS, "honey", "মধু"]) ?? firstTerm(withoutPlantMilk(remainder), DAIRY_TERMS);
    if (term) add("diet", preference, term);
  }

  // Scan each bounded phrase, because a recommendation may name more than one food.
  const mentionedIds = new Map<string, string>();
  const words = remainder.split(" ").filter(Boolean);
  for (let size = Math.min(3, words.length); size > 0; size--) {
    for (let offset = 0; offset + size <= words.length; offset++) {
      const phrase = words.slice(offset, offset + size).join(" ");
      const food = resolveIngredient(phrase).food;
      if (food && !mentionedIds.has(food.id)) mentionedIds.set(food.id, phrase);
    }
  }
  for (const preference of preferences.dislikedFoods ?? []) {
    const term = firstTerm(remainder, allergenDefinition(preference)?.terms ?? [preference]);
    const mentioned = BANGLADESH_FOOD_CATALOG.find((food) => mentionedIds.has(food.id) && foodMatchesDislike(food, preference));
    if (term || mentioned) add("dislike", preference, term ?? mentionedIds.get(mentioned!.id)!);
  }
  const seen = new Set<string>();
  return conflicts.filter((conflict) => {
    const key = `${conflict.reason}:${canonical(conflict.preference)}:${canonical(conflict.matchedTerm)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

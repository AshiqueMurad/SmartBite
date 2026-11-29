/**
 * Deterministic personalization of a meal against the user's own data: saved targets (or
 * targets calculated from height, weight, age and goal), allergies, intolerances, dislikes and
 * dietary rules. Nothing here is random or model-generated, so the same inputs always give the
 * same warnings.
 */

import { calculateTargets } from "@/lib/nutrition";
import type { ProfilePayload } from "@/lib/profile-payload";
import type { SourcedFood } from "@/lib/services/nutrition-sources";
import { filterCatalogFoods, preferenceTextConflicts, type FoodPreferences } from "./catalog-preferences";
import { matchIngredient } from "./ingredient-matcher";
import { assertSupportedNutritionRequest, getUnsupportedNutritionCapabilities } from "./nutrition-capabilities";

export interface UserPersonalContext {
  profile: ProfilePayload | null;
  allergies: string[];
  intolerances: string[];
  dietaryRestrictions: string[];
  dislikedFoods: string[];
}

export interface MealFitInput {
  totalCalories: number | null;
  protein: number | null;
  /** Estimated total sugar in this meal, never free/added sugar. Null/missing means unknown. */
  sugar?: number | null;
  ingredientNames: string[];
  sourced: SourcedFood[];
}

export interface PersonalizedMealFit {
  targetBasis: "profile" | "no_profile";
  dailyTargets: { kcal: number; protein: number } | null;
  shareOfDailyKcalPct: number | null;
  shareOfDailyProteinPct: number | null;
  totalSugarGrams: number | null;
  /** No measured free-sugar amount is supplied by the photo or current nutrient sources. */
  freeSugarGrams: null;
  /** Descriptive share of this meal's energy from total sugar; not a daily guideline test. */
  sugarSharePct: number | null;
  allergyAlerts: string[];
  intoleranceWarnings: string[];
  dislikeHits: string[];
  dietaryFlags: string[];
  notes: string[];
  dataSources: string[];
}

type MealPreferenceWarnings = Pick<PersonalizedMealFit, "allergyAlerts" | "intoleranceWarnings" | "dislikeHits" | "dietaryFlags">;

/** The same preference policy is used for observed foods, suggested foods and market baskets. */
export function mealPreferenceWarnings(
  ingredientNames: string[],
  sourced: SourcedFood[],
  preferences: FoodPreferences
): MealPreferenceWarnings {
  const warnings: MealPreferenceWarnings = {
    allergyAlerts: [], intoleranceWarnings: [], dislikeHits: [], dietaryFlags: [],
  };
  const checked = new Set<string>();
  const observations = [
    ...ingredientNames.map(name => ({ label: name, text: name })),
    ...sourced.map(food => ({ label: food.matchedName, text: `${food.matchedName} ${food.allergens.join(" ")}` })),
  ];
  for (const observation of observations) {
    for (const conflict of preferenceTextConflicts(observation.text, preferences)) {
      const key = `${conflict.reason}:${conflict.preference.toLowerCase()}`;
      if (checked.has(key)) continue;
      checked.add(key);
      const detail = `matched "${observation.label}" via "${conflict.matchedTerm}"`;
      if (conflict.reason === "allergy") {
        warnings.allergyAlerts.push(`Allergy alert: ${conflict.preference} (${detail}). Do not eat this meal.`);
      } else if (conflict.reason === "intolerance") {
        warnings.intoleranceWarnings.push(`Avoid: ${conflict.preference} intolerance, ${detail}.`);
      } else if (conflict.reason === "diet") {
        warnings.dietaryFlags.push(`Dietary restriction: "${observation.label}" does not fit your diet (${conflict.preference}; ${conflict.matchedTerm}).`);
      } else {
        warnings.dislikeHits.push(`Avoid: "${observation.label}" matches your disliked food ${conflict.preference}.`);
      }
    }
  }
  return warnings;
}

export function hasMealPreferenceConflict(warnings: MealPreferenceWarnings): boolean {
  return [warnings.allergyAlerts, warnings.intoleranceWarnings, warnings.dietaryFlags, warnings.dislikeHits]
    .some(items => items.length > 0);
}

/** Names are selected from the permitted catalog, never from a fixed animal-protein list. */
export function proteinSuggestion(preferences: FoodPreferences, separateMeal = false): string {
  assertSupportedNutritionRequest({ preferences });
  const categories = new Set(["protein_fish", "protein_poultry_meat", "eggs_dairy", "lentils_legumes"]);
  const candidates = filterCatalogFoods(preferences.allergies, preferences.intolerances, preferences.dietaryRestrictions, preferences.dislikedFoods)
    .filter(food => categories.has(food.category) && food.proteinPer100g > 0)
    .sort((a, b) => b.proteinPer100g - a.proteinPer100g);
  const choices: typeof candidates = [];
  for (const food of candidates) {
    if (!choices.some(choice => choice.category === food.category)) choices.push(food);
    if (choices.length === 3) break;
  }
  for (const food of candidates) {
    if (choices.length === 3) break;
    if (!choices.includes(food)) choices.push(food);
  }
  if (!choices.length) return "No compatible protein option was found in the current catalog for your saved preferences.";
  return `${separateMeal ? "For a different meal" : "For more protein"}, catalog options that fit your saved preferences include ${choices.map(food => food.genericName).join(", ")}.`;
}

export interface GeneratedMealAdvice {
  insights: string[];
  dietaryPivot?: { orderSwap?: string; marketStaples?: string[] };
}

/**
 * The available meal data does not establish free-sugar amounts, glycemic response,
 * nutrient absorption or satiety.
 * Nutri-Score belongs to sourced product metadata, not a model-written grade for a meal.
 * Keep those assertions out of model prose as well as the structured UI. This is a bounded,
 * conservative topic check, not a claim that arbitrary medical prose has been verified.
 * Short uncertainty statements are allowed; a disclaimer cannot authorize a later claim.
 */
export function hasUnsupportedMealClaim(raw: string): boolean {
  const text = raw.normalize("NFKC").toLowerCase().replace(/[_\-‐‑–—]+/g, " ").replace(/\s+/g, " ").trim();
  const hasSugar = /\bsugars?\b|শর্করা|চিনি/.test(text);
  const hasSugarGuidance = /\b(?:who|world health organi[sz]ation|guidelines?|limits?|allowances?|budgets?|daily|per day|per meal|day['’]s)\b|দৈনিক|সীমা/.test(text);
  if (hasSugar && hasSugarGuidance) return true;

  const unmeasuredSubject = "(?:(?:free|added) sugars?|(?:(?:your|individual) )?(?:glyc(?:em|aem)ic(?: (?:response|impact|load|index))?|blood (?:sugar|glucose)(?: response)?|(?:glucose|insulin)(?: response)?|nutrient (?:absorption|bioavailability)|satiety|fullness)(?: (?:score|index))?)";
  const uncertaintyOnly = new RegExp(`^${unmeasuredSubject} (?:(?:is|are|remains?) (?:unknown|unavailable|not known|not measured)|cannot be (?:predicted|measured|determined|estimated)(?: from (?:a|this) (?:photo|image|scan))?)$`);
  const clauses = text.split(/[.!?;]+|\b(?:but|however|although|yet)\b/).map(clause => clause.trim()).filter(Boolean);
  return clauses.some(clause => {
    if (uncertaintyOnly.test(clause)) return false;
    if (/\b(?:free|added) sugars?\b|মুক্ত (?:শর্করা|চিনি)|যোগ করা (?:শর্করা|চিনি)/.test(clause)) return true;
    if (/\bnutri ?score\b/.test(clause)) return true;
    if (/\b(?:absorption|bioavailability)\b|পুষ্টি.{0,25}শোষণ/.test(clause)) return true;
    if (/\b(?:glycemic|glycaemic|glycemia|glycaemia|glucose|insulin|blood sugar|satiety|fullness|satiation|satiating)\b|গ্লাইসেমিক|গ্লুকোজ|ইনসুলিন|রক্তে শর্করা/.test(clause)) return true;
    if (/\b(?:low|lower|medium|moderate|high|higher|estimated) (?:gi|gl)\b|\b(?:gi|gl)\s*(?:[=:]|\d|(?:score|index|load|impact|rating|is)\b)/.test(clause)) return true;
    return /\b(?:keep\w*|leave\w*|make\w*|stay\w*|remain\w*|feel\w*)\b.{0,50}\b(?:full|fuller|satiated|satisfied)\b|\b(?:filling|not hungry)\b|\b(?:reduce\w*|prevent\w*|suppress\w*|delay\w*|control\w*|curb\w*)\b.{0,40}\b(?:hunger|appetite)\b|পেট (?:ভরা|ভরে)/.test(clause);
  });
}

/**
 * An unsafe detected meal can be praised without naming the allergen ("eat this daily").
 * Withhold all free-form model advice in that case, while retaining the detected foods and
 * deterministic warnings. Otherwise remove whole conflicting blocks and require catalog
 * matches for the structured shopping suggestions.
 */
export function filterGeneratedMealAdvice(
  advice: GeneratedMealAdvice,
  preferences: FoodPreferences,
  mealWarnings: MealPreferenceWarnings
): GeneratedMealAdvice & { suppressed: boolean } {
  assertSupportedNutritionRequest({ preferences });
  if (hasMealPreferenceConflict(mealWarnings)) {
    return { insights: [], dietaryPivot: undefined, suppressed: advice.insights.length > 0 || Boolean(advice.dietaryPivot) };
  }
  const permitted = (text: string) => preferenceTextConflicts(text, preferences).length === 0
    && getUnsupportedNutritionCapabilities({ healthGoal: text }).length === 0
    && !hasUnsupportedMealClaim(text);
  const insights = advice.insights.filter(permitted);
  const orderSwap = advice.dietaryPivot?.orderSwap && permitted(advice.dietaryPivot.orderSwap)
    ? advice.dietaryPivot.orderSwap : undefined;
  const allowedIds = new Set(filterCatalogFoods(preferences.allergies, preferences.intolerances, preferences.dietaryRestrictions, preferences.dislikedFoods).map(food => food.id));
  const marketStaples: string[] = [];
  let excludedStaples = 0;
  for (const name of advice.dietaryPivot?.marketStaples ?? []) {
    const food = matchIngredient(name);
    if (!food || !allowedIds.has(food.id) || !permitted(name)) {
      excludedStaples++;
      continue;
    }
    if (!marketStaples.includes(food.genericName)) marketStaples.push(food.genericName);
  }
  return {
    insights,
    dietaryPivot: orderSwap || marketStaples.length ? { orderSwap, marketStaples } : undefined,
    suppressed: insights.length !== advice.insights.length || excludedStaples > 0
      || Boolean(advice.dietaryPivot?.orderSwap && !orderSwap),
  };
}

function pct(part: number, whole: number): number | null {
  if (!Number.isFinite(whole) || whole <= 0 || !Number.isFinite(part)) return null;
  return Math.round((part / whole) * 100);
}

function knownNonnegative(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Targets come from the user's current profile fields, using the same formula as the dashboard
 * (calculateTargets in lib/nutrition). A client-sent dailyCalories value is ignored: it can be
 * stale after the profile changes.
 */
function resolveTargets(profile: ProfilePayload | null): {
  basis: PersonalizedMealFit["targetBasis"];
  targets: { kcal: number; protein: number } | null;
} {
  if (!profile) return { basis: "no_profile", targets: null };
  const t = calculateTargets({
    gender: profile.gender,
    age: profile.age,
    height: profile.height,
    currentWeight: profile.currentWeight,
    goalWeight: profile.goalWeight,
    activityLevel: profile.activityLevel,
    goal: profile.goal,
  });
  return { basis: "profile", targets: { kcal: t.dailyCalories, protein: t.protein } };
}

export function personalizeMeal(meal: MealFitInput, ctx: UserPersonalContext): PersonalizedMealFit {
  assertSupportedNutritionRequest({ preferences: ctx });
  const { basis, targets } = resolveTargets(ctx.profile);
  const notes: string[] = [];
  const warnings = mealPreferenceWarnings(meal.ingredientNames, meal.sourced, ctx);
  const hasConflict = hasMealPreferenceConflict(warnings);

  const totalCalories = knownNonnegative(meal.totalCalories);
  const protein = knownNonnegative(meal.protein);
  const totalSugarGrams = knownNonnegative(meal.sugar);
  const shareKcal = targets && totalCalories !== null ? pct(totalCalories, targets.kcal) : null;
  const shareProtein = targets && protein !== null ? pct(protein, targets.protein) : null;
  const sugarSharePct = totalSugarGrams !== null && totalCalories !== null ? pct(totalSugarGrams * 4, totalCalories) : null;

  if (targets && shareKcal !== null && shareProtein !== null) {
    const source = " (from your profile: height, weight, age, activity and goal)";
    notes.push(
      `This meal is about ${shareKcal}% of your ${targets.kcal} kcal daily target${source} and covers ${shareProtein}% of your ${targets.protein} g protein target.`
    );
    if (shareKcal >= 40 && !hasConflict) {
      notes.push("This meal is a large share of your day, so keep the rest of your meals lighter.");
    }
    if (shareKcal >= 20 && shareProtein < 15) {
      notes.push(`Protein is low for this many calories. ${proteinSuggestion(ctx, hasConflict)}`);
    }
    if (shareProtein >= 25 && !hasConflict) {
      notes.push("Good protein for a single meal.");
    }
  }

  // WHO's recommendation concerns free sugars across total DAILY energy, not total sugar in
  // one meal. Intrinsic sugars in fresh fruit/vegetables and milk are not free sugars.
  // https://www.who.int/news-room/fact-sheets/detail/healthy-diet (Sugars)
  // https://www.who.int/news/item/04-03-2015-who-calls-on-countries-to-reduce-sugars-intake-among-adults-and-children
  // Neither a total-sugar value nor an ingredient name establishes the free-sugar quantity.
  const sugarDescription = totalSugarGrams === null
    ? "Total sugar is unknown for this scan."
    : `Estimated total sugar: ${Number(totalSugarGrams.toFixed(1))} g${sugarSharePct === null ? "" : `, about ${sugarSharePct}% of this meal's estimated energy`}.`;
  notes.push(`${sugarDescription} Free sugar is unknown; this scan does not assess whether daily free-sugar guidance is met.`);

  const dataSources = [...new Set(meal.sourced.map((s) => s.source))];
  if (dataSources.length) {
    notes.push(`Nutrition for ingredients checked against ${dataSources.join(", ")}.`);
  }

  return {
    targetBasis: basis,
    dailyTargets: targets,
    shareOfDailyKcalPct: shareKcal,
    shareOfDailyProteinPct: shareProtein,
    totalSugarGrams,
    freeSugarGrams: null,
    sugarSharePct,
    ...warnings,
    notes: [...warnings.allergyAlerts, ...warnings.intoleranceWarnings, ...warnings.dietaryFlags, ...warnings.dislikeHits, ...notes],
    dataSources,
  };
}

import { profileSchema } from "./account-data";
import { foodPreferencesUpdateSchema, type FoodPreferences } from "./food-preferences";
import { calculateTargets, type UserProfile } from "./nutrition";
import { evaluateTargetsUnmet, reviewGroceryBudget, type GroceryBudgetMode } from "./grocery-target-review";
import type { GroceryPlanResult } from "./services/ai-grocery";
import { BANGLADESH_FOOD_CATALOG } from "./services/bangladesh-food-db";
import { filterCatalogFoods, preferenceTextConflicts } from "./services/catalog-preferences";
import { refreshGuidelineSupport, type GuidelineSupport } from "./services/grocery-guidelines";
import { calculateBasketNutrition } from "./services/nutrition-calc";
import {
  assertSupportedNutritionRequest,
  getUnsupportedNutritionCapabilities,
  NUTRITION_CAPABILITIES,
} from "./services/nutrition-capabilities";
import type { CleanGroceryItem } from "./services/pricing-engine";
import { isCatalogPurchasePricing, legacyPricingSnapshot, manualPricingSnapshot, pricingSnapshotSchema, purchaseFromSnapshot } from "./purchase-cost";
import { summarizeCatalogNutrition } from "./nutrition-provenance";
import { refreshSeasonalityReport, type SeasonalityReport } from "./services/seasonality";

/** Saved summary values are historical; restored totals and targets are recalculated. */
export interface SavedShoppingPlan {
  id: string;
  title: string;
  durationDays: number;
  budgetMode: string;
  budgetLimit?: number | null;
  actualCost: number;
  healthGoal?: string | null;
  compromisesMade?: string | null;
  suggestedBudget?: number | null;
  dailyCalories?: number;
  dailyProtein?: number;
  dailyCarbs?: number;
  dailyFat?: number;
  createdAt: string;
  items: CleanGroceryItem[];
  guidelineSupport?: GuidelineSupport;
  seasonality?: SeasonalityReport;
}

export class SavedShoppingPlanError extends Error {
  readonly code = "SAVED_PLAN_REVIEW_REQUIRED";
  constructor(message: string, readonly messageBn: string) {
    super(message);
    this.name = "SavedShoppingPlanError";
  }
}

const CATALOG_BY_ID = new Map(BANGLADESH_FOOD_CATALOG.map((food) => [food.id, food]));
const nonnegative = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const positive = (value: unknown): value is number => nonnegative(value) && value > 0;

function durationDays(value: unknown): number {
  if (!positive(value) || !Number.isInteger(value) || value > 60) {
    throw new SavedShoppingPlanError(
      "This list has an invalid duration. Generate a new plan for 1–60 days.",
      "এই তালিকার সময়সীমা সঠিক নয়। ১–৬০ দিনের নতুন পরিকল্পনা তৈরি করুন।"
    );
  }
  return value;
}

/** Canonical names and units prevent an old display label from hiding a different food ID. */
export function reviewShoppingItems(items: readonly CleanGroceryItem[]): CleanGroceryItem[] {
  if (!Array.isArray(items)) throw new SavedShoppingPlanError("The saved grocery items are invalid. Generate a new plan.", "সংরক্ষিত পণ্যের তথ্য সঠিক নয়। নতুন পরিকল্পনা তৈরি করুন।");
  const seen = new Set<string>();
  return items.map((item) => {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id.trim() || seen.has(item.id)) {
      throw new SavedShoppingPlanError("This list contains an invalid or duplicate item. Generate a new plan.", "এই তালিকায় ভুল বা পুনরাবৃত্ত পণ্য রয়েছে। নতুন পরিকল্পনা তৈরি করুন।");
    }
    seen.add(item.id);
    const food = CATALOG_BY_ID.get(item.foodId);
    if (!food) throw new SavedShoppingPlanError("This saved list contains a food outside the current catalogue. Generate a new plan.", "এই সংরক্ষিত তালিকায় বর্তমান খাদ্যতথ্যের বাইরের খাবার রয়েছে। নতুন পরিকল্পনা তৈরি করুন।");
    if (!nonnegative(item.quantity) || !nonnegative(item.unitPrice) || item.unit !== food.standardUnit
      || !Number.isFinite(item.quantity * item.unitPrice)) {
      throw new SavedShoppingPlanError("This list has an invalid quantity, price or unit. Generate a new plan.", "এই তালিকার পরিমাণ, দাম বা একক সঠিক নয়। নতুন পরিকল্পনা তৈরি করুন।");
    }
    const parsed = pricingSnapshotSchema.safeParse(item.pricing ?? legacyPricingSnapshot(item.unitPrice, food.packSizes));
    if (!parsed.success || !isCatalogPurchasePricing(parsed.data, food)) throw new SavedShoppingPlanError("The saved price source or pack data is invalid. Generate a new plan.", "সংরক্ষিত দামের উৎস বা প্যাকের তথ্য সঠিক নয়। নতুন পরিকল্পনা তৈরি করুন।");
    let pricing = parsed.data;
    const previousPurchase = item.purchase ?? purchaseFromSnapshot(item.quantity, pricing);
    const previousRate = positive(previousPurchase.purchaseQuantity) && nonnegative(previousPurchase.totalBdt)
      ? Math.round(previousPurchase.totalBdt / previousPurchase.purchaseQuantity * 100) / 100 : pricing.unitRateBdt;
    if (item.pricing && Math.abs(item.unitPrice - previousRate) > 0.005) pricing = manualPricingSnapshot(item.unitPrice, pricing);
    const purchase = purchaseFromSnapshot(item.quantity, pricing);
    return {
      ...item,
      genericName: food.genericName,
      genericNameBn: food.genericNameBn,
      category: food.category,
      unit: food.standardUnit,
      unitPrice: purchase.purchaseQuantity > 0 ? Math.round(purchase.totalBdt / purchase.purchaseQuantity * 100) / 100 : pricing.unitRateBdt,
      itemTotal: purchase.totalBdt,
      pricing,
      purchase,
      priceSource: pricing.evidence.source,
      selectionReason: typeof item.selectionReason === "string" ? item.selectionReason : "",
      selectionReasonBn: typeof item.selectionReasonBn === "string" ? item.selectionReasonBn : "",
      expandedExplanation: typeof item.expandedExplanation === "string" ? item.expandedExplanation : "",
      expandedExplanationBn: typeof item.expandedExplanationBn === "string" ? item.expandedExplanationBn : "",
    };
  });
}

export interface ShoppingPlanReviewOptions {
  /** Active UI flows always supply the current structured profile. */
  profile?: UserProfile | null;
  preferences?: FoodPreferences;
  durationDays?: number;
  budget?: { budgetMode: GroceryBudgetMode; budgetLimitBdt?: number | null };
}

/** Recheck the actual basket; current profile/constraints take priority over old plan summaries. */
export function recalculateShoppingPlan(plan: GroceryPlanResult, items: readonly CleanGroceryItem[], options: ShoppingPlanReviewOptions = {}): GroceryPlanResult {
  const days = durationDays(options.durationDays ?? plan?.nutrition?.durationDays);
  let targets = plan?.targetComparison;
  if ("profile" in options) {
    const current = profileSchema.safeParse(options.profile);
    if (!current.success) throw new SavedShoppingPlanError("A complete current profile is required to review this plan.", "এই পরিকল্পনা যাচাই করতে বর্তমান সম্পূর্ণ প্রোফাইল প্রয়োজন।");
    const canonical = calculateTargets(current.data);
    targets = {
      targetDailyCalories: canonical.dailyCalories, targetDailyProtein: canonical.protein,
      targetDailyCarbs: canonical.carbs, targetDailyFat: canonical.fat,
    };
  }
  if (!targets || ![targets.targetDailyCalories, targets.targetDailyProtein, targets.targetDailyCarbs, targets.targetDailyFat].every(positive)) {
    throw new SavedShoppingPlanError("The nutrition targets are unavailable. Reload your profile and generate a new plan.", "পুষ্টির লক্ষ্য পাওয়া যাচ্ছে না। প্রোফাইল পুনরায় লোড করে নতুন পরিকল্পনা তৈরি করুন।");
  }
  const budget = options.budget ?? plan?.budgetAnalysis;
  if (!budget || !["max", "cheapest", "none"].includes(budget.budgetMode)) {
    throw new SavedShoppingPlanError("The saved budget mode is invalid. Generate a new plan.", "সংরক্ষিত বাজেটের ধরন সঠিক নয়। নতুন পরিকল্পনা তৈরি করুন।");
  }
  const ceiling = budget.budgetMode === "max" ? budget.budgetLimitBdt ?? undefined : undefined;
  if (ceiling !== undefined && !positive(ceiling)) {
    throw new SavedShoppingPlanError("The budget limit is invalid. Enter a positive budget limit.", "বাজেটের সীমা সঠিক নয়। একটি ধনাত্মক বাজেটের সীমা লিখুন।");
  }
  const reviewedItems = reviewShoppingItems(items);
  if (options.preferences) {
    const preferences = foodPreferencesUpdateSchema.safeParse(options.preferences);
    if (!preferences.success) throw new SavedShoppingPlanError("Load your saved food preferences before reviewing this plan.", "এই পরিকল্পনা যাচাই করার আগে সংরক্ষিত খাদ্য পছন্দ লোড করুন।");
    const allowed = new Set(filterCatalogFoods(preferences.data.allergies, preferences.data.intolerances, preferences.data.dietaryRestrictions, preferences.data.dislikedFoods).map(food => food.id));
    if (reviewedItems.some(item => !allowed.has(item.foodId))) throw new SavedShoppingPlanError("This list conflicts with your current saved food preferences. Generate a new plan.", "এই তালিকা বর্তমান সংরক্ষিত খাদ্য পছন্দের সাথে মেলে না। নতুন পরিকল্পনা তৈরি করুন।");
  }
  const nutrition = calculateBasketNutrition(reviewedItems, days);
  const totalCost = Math.round(reviewedItems.reduce((sum, item) => sum + item.itemTotal, 0) * 100) / 100;
  if (!Number.isFinite(totalCost) || Object.entries(nutrition).some(([, value]) => typeof value === "number" && !Number.isFinite(value))) {
    throw new SavedShoppingPlanError("This list has quantities or prices that cannot be calculated. Generate a new plan.", "এই তালিকার পরিমাণ বা দামের হিসাব করা সম্ভব নয়। নতুন পরিকল্পনা তৈরি করুন।");
  }
  const guidelineSupport = plan.guidelineSupport ? refreshGuidelineSupport(plan.guidelineSupport, reviewedItems) : undefined;
  return {
    ...plan,
    items: reviewedItems,
    nutrition,
    targetComparison: targets,
    guidelineSupport,
    nutritionProvenance: summarizeCatalogNutrition(reviewedItems, BANGLADESH_FOOD_CATALOG),
    seasonality: plan.seasonality ? refreshSeasonalityReport(plan.seasonality, reviewedItems) : undefined,
    context: plan.context && guidelineSupport ? { ...plan.context, tip: guidelineSupport.summary } : plan.context,
    budgetAnalysis: {
      ...reviewGroceryBudget(totalCost, budget.budgetMode, ceiling),
      // Optimizer moves and a suggested generation budget are historical, not a review of
      // this edited basket. The current checks below replace those potentially stale claims.
      compromisesMade: undefined,
      suggestedRealisticBudgetBdt: undefined,
    },
    targetsUnmet: evaluateTargetsUnmet({
      dailyCalories: nutrition.dailyCalories,
      dailyProtein: nutrition.dailyProtein,
      totalCostBdt: totalCost,
      targetCalories: targets.targetDailyCalories,
      targetProtein: targets.targetDailyProtein,
      budgetLimitBdt: ceiling,
      budgetMode: budget.budgetMode,
    }),
  };
}

/**
 * Restoring a historical plan is a fresh compatibility check, not proof that old
 * recommendations still satisfy today's profile, restrictions or budget.
 */
export function restoreSavedShoppingPlan(
  saved: SavedShoppingPlan,
  profile: UserProfile,
  preferences: FoodPreferences,
  disclaimer: string | { en: string; bn: string }
): GroceryPlanResult {
  const currentProfile = profileSchema.safeParse(profile);
  if (!currentProfile.success) throw new SavedShoppingPlanError("A complete current profile is required to review a saved plan.", "সংরক্ষিত তালিকা যাচাই করতে বর্তমান সম্পূর্ণ প্রোফাইল প্রয়োজন।");
  const currentPreferences = foodPreferencesUpdateSchema.safeParse(preferences);
  if (!currentPreferences.success) throw new SavedShoppingPlanError("Load your saved food preferences before opening this plan.", "এই পরিকল্পনা খোলার আগে সংরক্ষিত খাদ্য পছন্দ লোড করুন।");
  assertSupportedNutritionRequest({ preferences: currentPreferences.data, healthGoal: saved.healthGoal ?? "" });
  const days = durationDays(saved.durationDays);
  const items = reviewShoppingItems(saved.items).map(item => ({
    ...item,
    pricing: item.pricing ? { ...item.pricing, evidence: { ...item.pricing.evidence, savedSnapshot: true } } : undefined,
  }));
  const allowed = new Set(filterCatalogFoods(
    currentPreferences.data.allergies,
    currentPreferences.data.intolerances,
    currentPreferences.data.dietaryRestrictions,
    currentPreferences.data.dislikedFoods
  ).map((food) => food.id));
  const excluded = items.find((item) => !allowed.has(item.foodId));
  if (excluded) {
    throw new SavedShoppingPlanError(
      `This saved list contains ${excluded.genericName}, which conflicts with your current food preferences. Generate a new plan.`,
      `এই সংরক্ষিত তালিকার ${excluded.genericNameBn} আপনার বর্তমান খাদ্য পছন্দের সাথে মেলে না। নতুন পরিকল্পনা তৈরি করুন।`
    );
  }
  const reviewedItems = items.map((item) => {
    const unsafe = [item.selectionReason, item.selectionReasonBn, item.expandedExplanation, item.expandedExplanationBn].some((text) =>
      preferenceTextConflicts(text, currentPreferences.data).length > 0 || getUnsupportedNutritionCapabilities({ healthGoal: text }).length > 0
    );
    if (!unsafe) return item;
    const en = "The previous explanation was withheld because it conflicts with current preferences or makes an unsupported clinical claim.";
    const bn = "আগের ব্যাখ্যাটি বর্তমান খাদ্য পছন্দের সাথে মেলে না বা অসমর্থিত চিকিৎসাগত দাবি করে, তাই সেটি দেখানো হচ্ছে না।";
    return { ...item, selectionReason: en, selectionReasonBn: bn, expandedExplanation: en, expandedExplanationBn: bn };
  });
  const targets = calculateTargets(currentProfile.data);
  return recalculateShoppingPlan({
    items: reviewedItems,
    guidelineSupport: saved.guidelineSupport,
    seasonality: saved.seasonality,
    nutritionCapabilities: NUTRITION_CAPABILITIES,
    nutrition: calculateBasketNutrition(reviewedItems, days),
    targetComparison: {
      targetDailyCalories: targets.dailyCalories,
      targetDailyProtein: targets.protein,
      targetDailyCarbs: targets.carbs,
      targetDailyFat: targets.fat,
    },
    budgetAnalysis: {
      budgetMode: saved.budgetMode as GroceryPlanResult["budgetAnalysis"]["budgetMode"],
      budgetLimitBdt: saved.budgetLimit ?? undefined,
      totalActualCostBdt: 0,
      isBudgetExceeded: false,
      compromisesMade: saved.compromisesMade ?? undefined,
    },
    targetsUnmet: null,
    stockExcluded: [],
    unmatchedInspirations: [],
    disclaimer: typeof disclaimer === "string" ? disclaimer : disclaimer.en,
    disclaimerBn: typeof disclaimer === "string" ? disclaimer : disclaimer.bn,
    generatedAt: saved.createdAt,
  }, reviewedItems);
}

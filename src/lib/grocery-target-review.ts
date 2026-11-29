/** Pure target and budget review shared by generated, edited and restored baskets. */
/** Daily kcal and protein must land within this relative band of the target. */
export const TARGET_TOLERANCE = 0.1;

export type GroceryBudgetMode = "max" | "cheapest" | "none";
export type GroceryBudgetReviewStatus = "within_limit" | "over_limit" | "no_limit" | "limit_unknown";

/** A missing historical cap is different from a plan that deliberately has no cap. */
export function reviewGroceryBudget(totalCostBdt: number, budgetMode: GroceryBudgetMode, budgetLimitBdt?: number | null) {
  if (!Number.isFinite(totalCostBdt) || totalCostBdt < 0) throw new Error("The basket cost must be finite and nonnegative.");
  const totalActualCostBdt = Math.round((totalCostBdt + Number.EPSILON) * 100) / 100;
  const ceiling = budgetMode === "max" ? budgetLimitBdt ?? undefined : undefined;
  if (ceiling !== undefined && (!Number.isFinite(ceiling) || ceiling <= 0)) throw new Error("The maximum budget must be a positive amount.");
  const reviewStatus: GroceryBudgetReviewStatus = budgetMode !== "max" ? "no_limit"
    : ceiling === undefined ? "limit_unknown" : totalActualCostBdt > ceiling ? "over_limit" : "within_limit";
  return {
    budgetMode,
    budgetLimitBdt: ceiling,
    totalActualCostBdt,
    remainingBudgetBdt: ceiling === undefined ? undefined : Math.round(Math.max(0, ceiling - totalActualCostBdt) * 100) / 100,
    isBudgetExceeded: reviewStatus === "over_limit",
    reviewStatus,
  };
}

export interface TargetsUnmet {
  reason: string;
  reasonBn: string;
  achievedDailyCalories: number;
  achievedDailyProtein: number;
  targetDailyCalories: number;
  targetDailyProtein: number;
}

function withinTolerance(actual: number, target: number): boolean {
  return Math.abs(actual - target) / target <= TARGET_TOLERANCE;
}

export interface TargetsEvaluationInput {
  dailyCalories: number;
  dailyProtein: number;
  totalCostBdt: number;
  targetCalories: number;
  targetProtein: number;
  /** Undefined when no budget ceiling applies. */
  budgetLimitBdt?: number;
  /** A capped legacy plan can have an unknown ceiling; never assume its cost was the cap. */
  budgetMode?: GroceryBudgetMode;
  /** Protein-rich foods left after filtering; used only to explain a protein shortfall. */
  proteinFoodCount?: number;
}

/**
 * Explains which daily targets a basket misses and why. Returns null when kcal and
 * protein are within tolerance and the budget holds. Pure, so the UI can re-check a
 * basket after the user edits it.
 */
export function evaluateTargetsUnmet(input: TargetsEvaluationInput): TargetsUnmet | null {
  const kcalOk = withinTolerance(input.dailyCalories, input.targetCalories);
  const proteinOk = withinTolerance(input.dailyProtein, input.targetProtein);
  const budget = reviewGroceryBudget(input.totalCostBdt, input.budgetMode ?? (input.budgetLimitBdt === undefined ? "none" : "max"), input.budgetLimitBdt);
  const overBudget = budget.reviewStatus === "over_limit";
  const budgetUnknown = budget.reviewStatus === "limit_unknown";
  if (kcalOk && proteinOk && !overBudget && !budgetUnknown) return null;

  const en: string[] = [];
  const bn: string[] = [];
  const kcal = Math.round(input.dailyCalories);
  const protein = Math.round(input.dailyProtein);

  if (overBudget && budget.budgetLimitBdt !== undefined) {
    en.push(`This basket costs ৳${budget.totalActualCostBdt}, above your ৳${budget.budgetLimitBdt} budget.`);
    bn.push(`এই তালিকার দাম ৳${budget.totalActualCostBdt}, যা আপনার ৳${budget.budgetLimitBdt} বাজেটের বেশি।`);
  }
  if (budgetUnknown) {
    en.push("The maximum budget is unknown, so this basket's cost cannot be checked against it. Enter a budget limit to review affordability.");
    bn.push("সর্বোচ্চ বাজেট জানা নেই, তাই এই তালিকার খরচ বাজেটের মধ্যে আছে কি না যাচাই করা যাচ্ছে না। যাচাই করতে বাজেটের সীমা লিখুন।");
  }
  if (!kcalOk) {
    en.push(`Daily energy is ${kcal} kcal, outside ±10% of your ${input.targetCalories} kcal target.`);
    bn.push(`দৈনিক শক্তি ${kcal} kcal, যা আপনার ${input.targetCalories} kcal লক্ষ্যের ±১০% সীমার বাইরে।`);
  }
  if (!proteinOk) {
    en.push(`Daily protein is ${protein} g, outside ±10% of your ${input.targetProtein} g target.`);
    bn.push(`দৈনিক প্রোটিন ${protein} g, যা আপনার ${input.targetProtein} g লক্ষ্যের ±১০% সীমার বাইরে।`);
    if (input.proteinFoodCount !== undefined && input.proteinFoodCount <= 4) {
      en.push(`Only ${input.proteinFoodCount} protein-rich foods remain after your allergy, diet and dislike filters.`);
      bn.push(`আপনার অ্যালার্জি, খাদ্যাভ্যাস ও অপছন্দের ফিল্টারের পর মাত্র ${input.proteinFoodCount}টি প্রোটিন-সমৃদ্ধ খাবার অবশিষ্ট আছে।`);
    }
  }
  if (budget.reviewStatus === "within_limit") {
    en.push(`The purchase estimate stays within your ৳${budget.budgetLimitBdt} budget, but the current food choices and quantities do not meet the energy and protein targets. Review the choices, quantities or budget.`);
    bn.push(`কেনার আনুমানিক খরচ আপনার ৳${budget.budgetLimitBdt} বাজেটের মধ্যে আছে, কিন্তু বর্তমান খাবার ও পরিমাণে শক্তি ও প্রোটিনের সব লক্ষ্য পূরণ হয়নি। খাবার, পরিমাণ বা বাজেট আবার দেখুন।`);
  }

  return {
    reason: en.join(" "),
    reasonBn: bn.join(" "),
    achievedDailyCalories: kcal,
    achievedDailyProtein: protein,
    targetDailyCalories: input.targetCalories,
    targetDailyProtein: input.targetProtein,
  };
}


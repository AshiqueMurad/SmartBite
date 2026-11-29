import { ShieldAlert } from "lucide-react";
import type { GroceryPlanResult } from "@/lib/services/ai-grocery";

/** Render only the recalculated review, never a generation-time success or compromise string. */
export function ShoppingPlanWarnings({ plan, lang = "en", onReviewBudget }: {
  plan: Pick<GroceryPlanResult, "targetsUnmet" | "budgetAnalysis">;
  lang?: "en" | "bn";
  onReviewBudget?: () => void;
}) {
  if (!plan.targetsUnmet) return null;
  return <div role="alert" className="rounded-2xl border border-[#E06D53] bg-[#FFF4F1] p-3 text-xs text-[#8A3B2A] flex items-start gap-2">
    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
    <div>
      <span className="font-bold">{lang === "bn" ? "পরিকল্পনা আবার দেখুন: " : "Plan needs review: "}</span>
      {lang === "bn" ? plan.targetsUnmet.reasonBn : plan.targetsUnmet.reason}
      {onReviewBudget && plan.budgetAnalysis.budgetMode === "max" && <button type="button" onClick={onReviewBudget} className="block mt-2 font-semibold underline">
        {lang === "bn" ? "বাজেটের সীমা লিখুন বা বদলান" : "Set or change the budget limit"}
      </button>}
    </div>
  </div>;
}

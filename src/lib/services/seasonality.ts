import { z } from "zod";
import type { FoodItemDefinition } from "./bangladesh-food-db";

export type BangladeshSeason = "winter" | "summer" | "monsoon" | "post_monsoon";

// BMD/Met Norway, The future Climate of Bangladesh (2025), p17: climate calendar only.
// The source does not verify any food's harvest dates or the catalogue's seasonal tags.
const CALENDAR_SOURCE_URL = "https://server6.bmd.gov.bd/file/2025/11/20/pdf/195905.pdf";

export const seasonalityReportSchema = z.object({
  version: z.literal(1), basis: z.literal("catalog_estimate"), region: z.literal("Bangladesh"),
  evaluatedAt: z.string().datetime({ offset: true }), month: z.number().int().min(1).max(12),
  season: z.enum(["winter", "summer", "monsoon", "post_monsoon"]),
  catalogFoodCount: z.number().int().nonnegative().max(10000),
  taggedFoodCount: z.number().int().nonnegative().max(10000),
  preferredFoodIds: z.array(z.string().min(1).max(100)).max(10000),
  selectedFoodIds: z.array(z.string().min(1).max(100)).max(10000),
  priority: z.literal("after_constraints_and_selections"),
  costMode: z.enum(["cost_first", "season_before_cost"]),
  message: z.string().max(1200), messageBn: z.string().max(1200),
  calendarSourceUrl: z.literal(CALENDAR_SOURCE_URL),
}).superRefine((report, ctx) => {
  if (report.taggedFoodCount > report.catalogFoodCount || report.preferredFoodIds.length > report.taggedFoodCount) {
    ctx.addIssue({ code: "custom", message: "Seasonal coverage cannot exceed the tagged catalogue." });
  }
  if (new Set(report.preferredFoodIds).size !== report.preferredFoodIds.length || new Set(report.selectedFoodIds).size !== report.selectedFoodIds.length
    || report.selectedFoodIds.some(id => !report.preferredFoodIds.includes(id))) {
    ctx.addIssue({ code: "custom", message: "Selected seasonal foods must belong to the unique preferred-food list." });
  }
  if (bangladeshSeason(report.month) !== report.season) ctx.addIssue({ code: "custom", message: "The season does not match its calendar month." });
});

export type SeasonalityReport = z.infer<typeof seasonalityReportSchema>;

export function bangladeshSeason(month: number): BangladeshSeason {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error("A valid calendar month is required for seasonal guidance.");
  if (month >= 3 && month <= 5) return "summer";
  if (month >= 6 && month <= 9) return "monsoon";
  if (month >= 10 && month <= 11) return "post_monsoon";
  return "winter";
}

function messages(report: Pick<SeasonalityReport, "taggedFoodCount" | "catalogFoodCount" | "preferredFoodIds" | "costMode">): Pick<SeasonalityReport, "message" | "messageBn"> {
  const limit = `Seasonal tags cover ${report.taggedFoodCount} of ${report.catalogFoodCount} catalog foods. They are estimates, not verified harvest dates, current stock, freshness or prices.`;
  const limitBn = `ক্যাটালগের ${report.catalogFoodCount}টি খাবারের মধ্যে ${report.taggedFoodCount}টির মৌসুমি তথ্য আছে। এগুলো অনুমান; ফসল ওঠার সময়, বর্তমান মজুত, সতেজতা বা দামের নিশ্চয়তা নয়।`;
  const preference = report.preferredFoodIds.length
    ? (report.costMode === "cost_first" ? "Seasonal choices break ties after cost and the plan's constraints. " : "Seasonal choices are a secondary preference after restrictions, stock, budget, targets and your selections. ")
    : "No permitted food has a matching seasonal tag for this calendar period. ";
  const preferenceBn = report.preferredFoodIds.length
    ? (report.costMode === "cost_first" ? "খরচ ও পরিকল্পনার শর্ত সমান থাকলে মৌসুমি খাবার অগ্রাধিকার পায়। " : "খাদ্যনিষেধ, মজুত, বাজেট, পুষ্টির লক্ষ্য ও আপনার নির্বাচন মেনে মৌসুমি খাবারকে বাড়তি অগ্রাধিকার দেওয়া হয়। ")
    : "এই সময়ের জন্য অনুমোদিত খাবারে মিলযুক্ত মৌসুমি তথ্য নেই। ";
  return { message: preference + limit, messageBn: preferenceBn + limitBn };
}

/** Static tags can prefer an allowed choice; they never assert availability or exclude a food. */
export function buildSeasonalityReport(
  catalog: readonly FoodItemDefinition[], eligibleFoods: readonly FoodItemDefinition[],
  date = new Date(), costFirst = false,
): SeasonalityReport {
  const month = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Dhaka", month: "numeric" }).format(date));
  const season = bangladeshSeason(month);
  const report: SeasonalityReport = {
    version: 1, basis: "catalog_estimate", region: "Bangladesh", evaluatedAt: date.toISOString(), month, season,
    catalogFoodCount: catalog.length, taggedFoodCount: catalog.filter(food => food.seasonality).length,
    preferredFoodIds: eligibleFoods.filter(food => food.seasonality === "year_round" || food.seasonality === season).map(food => food.id),
    selectedFoodIds: [], priority: "after_constraints_and_selections", costMode: costFirst ? "cost_first" : "season_before_cost",
    calendarSourceUrl: CALENDAR_SOURCE_URL, message: "", messageBn: "",
  };
  return { ...report, ...messages(report) };
}

/** Preserve the original evaluation period; refresh only the positive foods still selected. */
export function refreshSeasonalityReport(
  report: SeasonalityReport, items: readonly { foodId: string; quantity: number }[],
): SeasonalityReport {
  const present = new Set(items.filter(item => Number.isFinite(item.quantity) && item.quantity > 0).map(item => item.foodId));
  return { ...report, selectedFoodIds: report.preferredFoodIds.filter(id => present.has(id)), ...messages(report) };
}

import type { ProfilePayload } from "./profile-payload";
import type { DietaryPivot, ExternalFoodFacts } from "./services/rag-nutrition";

export type PivotRequestMode = "market" | "full";
export interface PivotRequestInput {
  mealName: string;
  ingredients: string[];
  profile: ProfilePayload | null;
  isMenuScan?: boolean;
}
export interface PivotResponse {
  success: true;
  mode: PivotRequestMode;
  pivot: DietaryPivot;
  externalFacts: ExternalFoodFacts | null;
  personalized: boolean;
  personalNote: string | null;
  coachingStatus?: "generated" | "not_configured" | "generation_failed" | "no_eligible_ingredients" | "preference_conflict" | "not_requested";
  /** Model-declared source titles, validated against the retrieved set; not claim-level verification. */
  usedSourceTitles?: string[];
}

/** Shopping receives only the eligible catalog matches returned for this meal. */
export function marketIngredientsForTransfer(pivot: DietaryPivot): string[] {
  const market = pivot.localizedMarketPivot;
  const excluded = new Set(market.excludedIngredients.map((item) => item.foodId));
  return [...new Set(market.suggestedIngredients
    .filter((item) => !excluded.has(item.foodId))
    .map((item) => item.genericName.trim())
    .filter(Boolean))];
}

interface PendingRequest {
  key: string;
  mode: PivotRequestMode;
  controller: AbortController;
  promise: Promise<PivotResponse | null>;
}

/** One active lookup per results screen. A new meal/profile cancels the previous lookup. */
export class DietaryPivotRequests {
  private active: PendingRequest | null = null;

  constructor(private readonly fetcher: typeof fetch = fetch) {}

  request(key: string, mode: PivotRequestMode, input: PivotRequestInput): Promise<PivotResponse | null> {
    if (this.active?.key === key && (this.active.mode === "full" || mode === "market")) {
      return this.active.promise;
    }
    this.cancel();
    const pending: PendingRequest = {
      key, mode, controller: new AbortController(), promise: Promise.resolve(null),
    };
    this.active = pending;
    pending.promise = this.perform(pending, input);
    return pending.promise;
  }

  cancel(): void {
    this.active?.controller.abort();
    this.active = null;
  }

  private async perform(pending: PendingRequest, input: PivotRequestInput): Promise<PivotResponse | null> {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      pending.controller.abort();
    }, pending.mode === "market" ? 15000 : 55000);
    try {
      const response = await this.fetcher("/api/dietary-pivot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, mode: pending.mode }),
        signal: pending.controller.signal,
      });
      const data = await response.json();
      if (this.active !== pending) return null;
      if (!response.ok || data.success !== true || !data.pivot?.localizedMarketPivot) {
        throw new Error(typeof data.error === "string" ? data.error : pending.mode === "full"
          ? "Could not load meal guidance. Please try again."
          : "Could not calculate this ingredient estimate. Please try again.");
      }
      return { ...data, mode: pending.mode } as PivotResponse;
    } catch (error) {
      if (this.active !== pending) return null;
      if (timedOut) throw new Error(pending.mode === "full"
        ? "Meal guidance took too long. Please try again."
        : "This estimate took too long. Please try again.");
      if (pending.controller.signal.aborted) return null;
      throw error;
    } finally {
      clearTimeout(timer);
      if (this.active === pending) this.active = null;
    }
  }
}

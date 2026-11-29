import type { DietaryPivot } from "@/lib/services/rag-nutrition";
import { priceFreshness } from "@/lib/purchase-cost";

type MarketBasket = DietaryPivot["localizedMarketPivot"];

const money = (value: number) => `৳${value.toLocaleString("en-BD", { maximumFractionDigits: 2 })}`;
const SOURCE_LABELS = {
  live_retailer: "Retailer quote",
  historical_median: "Historical price estimate",
  static_benchmark: "Benchmark estimate",
  manual: "Manual estimate",
  saved_estimate: "Saved estimate",
};

const observedTime = (value: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }).format(new Date(value));

/** The ingredient list and displayed amount always come from the same calculated basket. */
export function MarketEstimate({
  market,
  loading,
  busy,
  error,
  onEstimate,
}: {
  market: MarketBasket | null;
  loading: boolean;
  busy: boolean;
  error: string | null;
  onEstimate: () => void;
}) {
  return (
    <section aria-label="Local ingredient cost estimate" className="border-t border-white/10 pt-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-white">🛒 Local ingredient cost estimate</h4>
        {!market && (
          <button
            type="button"
            onClick={onEstimate}
            disabled={busy}
            className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-lime hover:bg-white/15 disabled:opacity-50"
          >
            {loading ? "Calculating…" : error ? "Retry estimate" : "Estimate ingredient cost"}
          </button>
        )}
      </div>

      {loading && <p role="status" className="text-xs text-white/75">Calculating prices for this meal’s matched ingredients…</p>}
      {error && <p role="alert" className="text-xs text-amber-200">{error}</p>}
      {!market && !loading && !error && (
        <p className="text-xs text-white/70">Estimate the cost of standard ingredient quantities for this meal.</p>
      )}

      {market && (
        <>
          {market.costCoverage === "unavailable" || market.totalEstCostBdt === null ? (
            <p className="text-xs text-white/80">Price unavailable for this meal. No eligible ingredients could be priced.</p>
          ) : (
            <>
              <p className="text-sm font-bold text-lime">
                {market.costCoverage === "partial" ? "Partial estimate" : "Estimated ingredient total"}: {money(market.totalEstCostBdt)}
              </p>
              <ul className="space-y-2">
                {market.suggestedIngredients.map((item) => {
                  const evidence = item.pricing?.evidence;
                  const expired = item.pricing && priceFreshness(item.pricing, Date.now()) === "expired";
                  return (
                  <li key={item.foodId} className="flex items-start justify-between gap-3 text-xs">
                    <div>
                      <span className="text-white/90">{item.genericName}</span>
                      <span className="text-white/65"> · {item.quantity} {item.unit}</span>
                      <div className="mt-0.5 text-[10px] text-white/55">
                        {expired ? "Expired retailer quote" : SOURCE_LABELS[item.priceSource ?? "static_benchmark"]}
                        {evidence?.observedAt && Number.isFinite(Date.parse(evidence.observedAt)) && ` · Observed ${observedTime(evidence.observedAt)} (Dhaka time)`}
                        {evidence?.historicalWindow && ` · ${evidence.historicalWindow.start} to ${evidence.historicalWindow.end}`}
                        {evidence?.source === "static_benchmark" && " · No observation date"}
                        {evidence?.sourceUrl?.startsWith("https://") && <a href={evidence.sourceUrl} target="_blank" rel="noopener noreferrer" className="ml-1 underline">Price source</a>}
                      </div>
                    </div>
                    <span className="shrink-0 tabular-nums text-white/90">{money(item.estPriceBdt)}</span>
                  </li>
                );})}
              </ul>
              <p className="text-[11px] text-white/65">
                Uses the standard quantities listed above. Your photographed portion, package sizes and final purchase cost may differ.
              </p>
            </>
          )}

          {market.costCoverage === "partial" && (
            <p className="text-xs text-amber-200">Partial estimate: unpriced or excluded ingredients are not included in this amount.</p>
          )}
          {market.unmatchedIngredients.length > 0 && (
            <p className="text-[11px] text-white/70">Not priced: {market.unmatchedIngredients.join(", ")}.</p>
          )}
          {market.excludedIngredients.length > 0 && (
            <p className="text-[11px] text-white/70">Excluded by your food preferences: {market.excludedIngredients.map((item) => item.name).join(", ")}.</p>
          )}
          {market.costCoverage === "complete" && market.savingsBasis === "restaurant_price"
            && typeof market.estCostSavingsBdt === "number" && Number.isFinite(market.estCostSavingsBdt)
            && market.estCostSavingsBdt > 0 && (
              <p className="text-xs text-lime">Estimated ingredient savings against the confirmed restaurant serving: {money(market.estCostSavingsBdt)}.</p>
            )}
        </>
      )}
    </section>
  );
}

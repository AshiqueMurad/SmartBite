import type { PivotResponse } from "@/lib/dietary-pivot-request";
import { EvidenceMetadataLine } from "@/components/EvidenceMetadataLine";

function sourceLink(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Displays the full coaching response; a market-only calculation cannot stand in for coaching. */
export function MealCoaching({
  response,
  loading,
  busy,
  error,
  onGenerate,
}: {
  response: PivotResponse | null;
  loading: boolean;
  busy: boolean;
  error: string | null;
  onGenerate: () => void;
}) {
  const coaching = response?.mode === "full" ? response : null;
  const evidence = coaching?.pivot.ragEvidence ?? [];
  const cited = evidence.filter((item) => item.evidence === "cited" && sourceLink(item.sourceUrl));
  const fallback = Boolean(coaching && !coaching.personalized);
  const noEligibleFoods = coaching?.coachingStatus === "no_eligible_ingredients";
  const retryAvailable = Boolean(error) || coaching?.coachingStatus === "generation_failed";
  const recommendation = coaching?.pivot.restaurantPivotRecommendation;
  const usedTitles = new Set(coaching?.usedSourceTitles ?? []);

  return (
    <section aria-label="Meal guidance" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-lime">Your meal guidance</h4>
        {coaching && (
          <span className="rounded-full bg-white/10 px-2 py-1 text-[10px] font-semibold text-white/75">
            {fallback ? "General ingredient guidance" : cited.length ? "AI guidance with retrieved sources" : "General AI guidance"}
          </span>
        )}
      </div>

      {loading && <p role="status" className="text-xs text-white/80">Reviewing this meal with your profile and available dietary sources…</p>}
      {error && <p role="alert" className="text-xs text-amber-200">{error}</p>}
      {!coaching && !loading && !error && (
        <p className="text-xs text-white/75">Get guidance for this meal using your profile, food preferences and the dietary sources available.</p>
      )}

      {coaching && (
        <>
          {coaching.coachingStatus === "preference_conflict" ? (
            <p role="alert" className="text-xs text-amber-200">This meal conflicts with your saved food preferences. AI coaching was withheld; the filtered ingredients below are for a different meal, and do not make the original meal suitable.</p>
          ) : noEligibleFoods ? (
            <p className="text-xs text-white/75">No eligible local ingredients were found. Review the unmatched or excluded ingredients below.</p>
          ) : fallback && (
            <p className="text-xs text-white/75">
              {coaching.coachingStatus === "generation_failed"
                ? "Personalized AI coaching could not be completed. General guidance from your matched ingredients is shown below."
                : "Personalized AI coaching is unavailable. General guidance from your matched ingredients is shown below."}
            </p>
          )}

          {coaching.pivot.metabolicRiskProfile.metabolicObservation && (
            <p className="text-sm leading-relaxed text-white/90">{coaching.pivot.metabolicRiskProfile.metabolicObservation}</p>
          )}
          {recommendation?.orderSwapText && (
            <div className="space-y-1">
              <h5 className="text-xs font-semibold text-lime">Suggested change</h5>
              <p className="text-sm leading-relaxed text-white/90">{recommendation.orderSwapText}</p>
            </div>
          )}
          {Boolean(recommendation?.diningCustomizations.length) && (
            <ul aria-label="Preparation and ordering suggestions" className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-white/85">
              {recommendation!.diningCustomizations.map((suggestion, index) => <li key={`${index}-${suggestion}`}>{suggestion}</li>)}
            </ul>
          )}
          {coaching.personalNote && (
            <p className="rounded-xl border border-lime/20 bg-lime/10 p-3 text-xs leading-relaxed text-white/90">
              <span className="font-semibold text-lime">For your goal: </span>{coaching.personalNote}
            </p>
          )}

          <div className="space-y-2 border-t border-white/10 pt-3">
            <p className="text-[11px] font-semibold text-white/80">Sources retrieved for this meal</p>
            {cited.length === 0 && (
              <p className="text-[11px] text-white/65">
                {evidence.length
                  ? "Only general guidance was retrieved; no cited dietary guideline matched this meal."
                  : "No matching dietary guideline was retrieved. This is general meal guidance."}
              </p>
            )}
            {evidence.length > 0 && (
              <ul className="space-y-1.5 text-[11px]">
                {evidence.map((item, index) => {
                  const url = item.evidence === "cited" ? sourceLink(item.sourceUrl) : null;
                  return (
                    <li key={`${index}-${item.guidelineTitle}`}>
                      {url ? (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="text-lime underline decoration-lime/50 underline-offset-2">
                          {item.guidelineTitle}
                        </a>
                      ) : (
                        <span className="text-white/75">{item.guidelineTitle} · General guidance</span>
                      )}
                      <span className="block text-white/55">{item.source}</span>
                      <EvidenceMetadataLine metadata={item.metadata} className="text-white/55" />
                      {usedTitles.has(item.guidelineTitle) && (
                        <span className="block text-lime/80">Selected for this guidance</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}

      {(!coaching || retryAvailable) && (
        <button
          type="button"
          onClick={onGenerate}
          disabled={busy}
          className="rounded-xl border border-lime/25 bg-lime/15 px-3 py-2 text-xs font-semibold text-lime hover:bg-lime/20 disabled:opacity-50"
        >
          {loading ? "Preparing guidance…" : retryAvailable ? "Retry meal guidance" : "Get meal guidance"}
        </button>
      )}
    </section>
  );
}

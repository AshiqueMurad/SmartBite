import type { FoodPreferencesSnapshot } from "@/lib/food-preferences-client";

export function PreferenceStatus({ state, lang, onRetry, onSave }: {
  state: FoodPreferencesSnapshot;
  lang: "en" | "bn";
  onRetry: () => void;
  onSave: () => void;
}) {
  const bn = lang === "bn";
  if (state.phase === "ready" && !state.error && !state.dirty) return null;
  const busy = state.phase === "loading" || state.phase === "saving";
  const loadFailed = state.phase === "error";
  return (
    <div role={state.error ? "alert" : "status"} className="rounded-2xl border border-[#DCE4E1] bg-[#FFFBEA] p-3 text-xs text-[#5A6E69] space-y-2">
      <p>{state.error || (state.phase === "loading"
        ? (bn ? "সংরক্ষিত অ্যালার্জি ও খাদ্য পছন্দ লোড হচ্ছে…" : "Loading your saved allergies and food preferences…")
        : state.phase === "saving"
          ? (bn ? "খাদ্য পছন্দ সংরক্ষণ হচ্ছে…" : "Saving your food preferences…")
          : state.phase === "idle"
            ? (bn ? "খাদ্য পছন্দ লোড করতে সাইন ইন করুন।" : "Sign in to load your saved food preferences.")
            : (bn ? "খাদ্য পছন্দে পরিবর্তন আছে। পরিকল্পনা তৈরির আগে সংরক্ষণ করুন।" : "You have unsaved food preferences. Save them before generating a plan."))}</p>
      {!busy && (loadFailed || state.dirty || state.error) && (
        <button type="button" onClick={loadFailed ? onRetry : onSave} className="rounded-lg bg-[#1E4D3B] px-3 py-2 text-xs font-semibold text-white">
          {loadFailed ? (bn ? "আবার লোড করুন" : "Retry loading preferences") : (bn ? "পছন্দ সংরক্ষণ করুন" : "Save preferences")}
        </button>
      )}
    </div>
  );
}

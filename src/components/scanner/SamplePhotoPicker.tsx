import { SCANNER_SAMPLES, type ScannerImageState, type ScannerSampleId } from "@/lib/scanner-image-input";

export function SamplePhotoPicker({ state, onSelect, onRetry, onClear, lang }: {
  state: ScannerImageState;
  onSelect: (id: ScannerSampleId) => void;
  onRetry: () => void;
  onClear: () => void;
  lang: "en" | "bn";
}) {
  const bn = lang === "bn";
  return (
    <div className="mt-5 space-y-3 border-t border-forest/10 pt-4">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span className="text-xs text-forest/60">{bn ? "অথবা ডেমো ছবি ব্যবহার করুন:" : "Or try a demo photo:"}</span>
        {SCANNER_SAMPLES.map(sample => (
          <button
            key={sample.id}
            type="button"
            onClick={() => onSelect(sample.id)}
            disabled={state.phase === "loading"}
            className="rounded-full bg-forest/8 px-2.5 py-1 text-xs font-semibold text-forest transition-colors hover:bg-lime/20 disabled:opacity-50"
          >
            {bn ? sample.nameBn : sample.name}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-forest/50">{bn
        ? "এটি একটি নমুনা ছবি। বিশ্লেষণ চালানোর আগে পুষ্টি বা শনাক্তকরণের কোনো ফলাফল দেখানো হয় না।"
        : "This is a sample input. Nutrition and recognition results are produced only when you run a scan."}</p>
      {state.phase === "loading" && (
        <div role="status" className="space-y-2 text-xs text-forest/70">
          <p>{state.selection?.kind === "sample"
            ? (bn ? "ডেমো ছবির প্রিভিউ তৈরি হচ্ছে…" : "Preparing the demo photo for preview…")
            : (bn ? "ছবির প্রিভিউ তৈরি হচ্ছে…" : "Preparing your photo for preview…")}</p>
          <button type="button" onClick={onClear} className="underline underline-offset-2">{bn ? "বাতিল করুন" : "Cancel image loading"}</button>
        </div>
      )}
      {state.phase === "error" && (
        <div role="alert" className="space-y-2 rounded-xl border border-fat/20 bg-fat/10 p-3 text-xs text-forest">
          <p>{state.error}</p>
          <div className="flex justify-center gap-3">
            <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-2">{bn ? "ছবি আবার লোড করুন" : "Retry image loading"}</button>
            <button type="button" onClick={onClear} className="underline underline-offset-2">{bn ? "ছবি সরান" : "Clear selection"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

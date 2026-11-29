import type { GuidelineSupport } from "@/lib/services/grocery-guidelines";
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

export function GuidelineSupportPanel({
  support,
  lang,
}: {
  support?: GuidelineSupport;
  lang: "en" | "bn";
}) {
  const bn = lang === "bn";
  const statusLabels = {
    met: bn ? "অন্তর্ভুক্ত" : "Included",
    unmet: bn ? "অন্তর্ভুক্ত হয়নি" : "Not included",
    not_applicable: bn ? "উপযুক্ত বিকল্প নেই" : "No eligible option",
    unsupported: bn ? "যাচাই করা যায়নি" : "Not checked",
  };

  return (
    <section aria-label={bn ? "খাদ্য নির্দেশিকার পর্যালোচনা" : "Food guideline review"} className="rounded-2xl border border-[#DCE4E1] bg-[#F4F7F6] p-4 space-y-3">
      <h3 className="font-bold text-sm text-[#1E4D3B]">
        {bn ? "খাবার নির্বাচনে ব্যবহৃত নির্দেশিকা" : "Guidelines used for food choices"}
      </h3>
      {!support ? (
        <p className="text-xs text-[#5A6E69]">
          {bn
            ? "এই সংরক্ষিত তালিকার নির্দেশিকা পর্যালোচনা পাওয়া যাচ্ছে না। উৎসসহ পর্যালোচনা পেতে নতুন তালিকা তৈরি করুন।"
            : "A guideline review is not available for this saved basket. Generate a new plan to see its food-choice checks and sources."}
        </p>
      ) : (
        <>
          <p className="text-xs text-[#5A6E69]">{support.summary}</p>
          <p className="text-xs text-[#5A6E69]">
            {bn
              ? "এই পর্যালোচনা তালিকায় কোন ধরনের খাবার আছে তা দেখে। পরিমাণ বা সম্পূর্ণ দৈনিক পুষ্টির চাহিদা পূরণ হয়েছে—এমন দাবি করে না।"
              : "These checks cover food choices in this basket. They do not confirm serving amounts or complete daily nutritional adequacy."}
          </p>
          {support.checks.length > 0 && (
            <ul className="space-y-3">
              {support.checks.map((check) => (
                <li key={check.ruleId} className="rounded-xl border border-[#DCE4E1] bg-white p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#1E4D3B]">{check.label}</span>
                    <span className={check.status === "met"
                      ? "rounded-full bg-[#E5ECE9] px-2 py-0.5 text-[10px] font-semibold text-[#1E4D3B]"
                      : "rounded-full bg-[#FFFBEA] px-2 py-0.5 text-[10px] font-semibold text-[#856404]"}>
                      {statusLabels[check.status]}
                    </span>
                  </div>
                  <p className="text-xs text-[#5A6E69]">{check.details}</p>
                  {check.sourceIds.map((id) => {
                    const evidence = support.evidence.find((item) => item.id === id);
                    if (!evidence) return null;
                    const href = evidence.evidence === "cited" ? sourceLink(evidence.sourceUrl) : null;
                    return href ? (
                      <a key={id} href={href} target="_blank" rel="noreferrer" className="block text-[11px] underline text-[#1E4D3B]">
                        {evidence.title}
                      </a>
                    ) : (
                      <p key={id} className="text-[11px] text-[#5A6E69]">
                        {evidence.title} · {evidence.evidence === "general_guidance"
                          ? (bn ? "সাধারণ পরামর্শ" : "General guidance")
                          : (bn ? "উৎসের লিংক পাওয়া যায়নি" : "Source link unavailable")}
                      </p>
                    );
                  })}
                </li>
              ))}
            </ul>
          )}
          {support.evidence.length > 0 && (
            <details className="text-xs text-[#5A6E69]">
              <summary className="cursor-pointer font-semibold text-[#1E4D3B]">
                {bn ? "উদ্ধার করা নির্দেশিকার অংশ" : "Retrieved guidance passages"} ({support.evidence.length})
              </summary>
              <ul className="mt-3 space-y-3">
                {support.evidence.map((evidence) => {
                  const href = evidence.evidence === "cited" ? sourceLink(evidence.sourceUrl) : null;
                  return (
                    <li key={evidence.id} className="space-y-1">
                      {href
                        ? <a href={href} target="_blank" rel="noreferrer" className="font-semibold underline text-[#1E4D3B]">{evidence.title}</a>
                        : <span className="font-semibold">{evidence.title}</span>}
                      <p>{evidence.source} · {evidence.evidence === "cited"
                        ? (href ? (bn ? "উৎসসহ নির্দেশিকা" : "Cited guidance") : (bn ? "উৎসের লিংক পাওয়া যায়নি" : "Source link unavailable"))
                        : (bn ? "সাধারণ পরামর্শ" : "General guidance")}</p>
                      <p>{evidence.summary}</p>
                      <EvidenceMetadataLine metadata={evidence.metadata} lang={lang} />
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

import type { CatalogNutritionSummary } from "@/lib/nutrition-provenance";

function sourceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

/** Dietary citations, catalog nutrient references and actual food measurements are distinct. */
export function NutritionProvenancePanel({ summary, lang }: { summary?: CatalogNutritionSummary; lang: "en" | "bn" }) {
  const bn = lang === "bn";
  return <section aria-label="Catalog nutrient provenance" className="rounded-2xl border border-[#DCE4E1] bg-[#F4F7F6] p-4 space-y-2">
    <h3 className="font-bold text-sm text-[#1E4D3B]">{bn ? "পুষ্টিমানের তথ্যসূত্র" : "Where the nutrient values come from"}</h3>
    {!summary ? <p className="text-xs text-[#5A6E69]">{bn ? "এই তালিকার পুষ্টিমানের উৎসের বিস্তারিত নেই; সংখ্যাগুলো আনুমানিক।" : "Source details are unavailable for this list; treat its nutrient numbers as estimates."}</p> : <>
      <p className="text-xs text-[#5A6E69]">{bn
        ? `এই তালিকা: ${summary.referenceFoodCount}টি খাবারের প্রকাশিত reference আছে, ${summary.approximateFoodCount}টির মান অনুমান, ${summary.unknownFoodCount}টির উৎস অজানা।`
        : `This list: ${summary.referenceFoodCount} foods have traceable reference values, ${summary.approximateFoodCount} use untraced approximations, ${summary.unknownFoodCount} are unknown.`}</p>
      <p className="text-xs text-[#5A6E69]">{bn
        ? `সম্পূর্ণ ক্যাটালগে ${summary.catalogFoodCount}টির মধ্যে ${summary.catalogReferenceFoodCount}টি খাবারের মান source record-এর সঙ্গে মিলিয়ে নেওয়া হয়েছে।`
        : `Across the catalog, ${summary.catalogReferenceFoodCount} of ${summary.catalogFoodCount} foods have values matched to published source records.`}</p>
      <p className="text-xs text-[#5A6E69]">{bn
        ? "প্রকাশিত reference-ও গড় মান—আপনার কেনা খাবারের পরীক্ষা নয়। রান্না, পরিমাণ ও খাওয়ার উপযোগী অংশ অনুযায়ী প্রকৃত মান বদলাতে পারে। খাদ্য নির্দেশিকার citation পুষ্টির সংখ্যা যাচাই করে না।"
        : "Published references are food averages, not tests of your purchased food. Cooking, quantities and edible portions can change actual intake. Dietary guideline citations do not verify nutrient numbers."}</p>
      {summary.items.length > 0 && <details className="text-xs text-[#5A6E69]">
        <summary className="cursor-pointer font-semibold text-[#1E4D3B]">{bn ? "খাবারভিত্তিক উৎস ও সীমাবদ্ধতা" : "Food records and limitations"}</summary>
        <ul className="mt-3 space-y-3">{summary.items.map(item => {
          const reference = item.provenance?.source;
          const url = reference ? sourceUrl(reference.sourceUrl) : null;
          return <li key={item.foodId} className="rounded-xl border border-[#DCE4E1] bg-white p-3 space-y-1">
            <p className="font-semibold text-[#1E4D3B]">{item.name}</p>
            {reference && item.provenance?.status === "reference_table" ? <>
              <p>{reference.title} · {reference.publicationYear} · {reference.publisher}</p>
              <p>{reference.record.foodCode} · {reference.record.foodName} · {bn ? "মুদ্রিত পৃষ্ঠা" : "printed page"} {reference.record.printedPage}</p>
              <p>{bn ? "প্রতি100g খাওয়ার উপযোগী অংশের মান; রান্না করা খাবারের ওজনের জন্য নয়।" : "Per100g edible portion in the named raw state; not a cooked-meal weight conversion."}</p>
              <p>{bn ? "কার্বোহাইড্রেট = প্রকাশিত available carbohydrate + total dietary fibre; এটি স্পষ্টভাবে হিসাব করা মান।" : "Carbohydrate including fibre is derived from the source's available carbohydrate plus total dietary fibre."}</p>
              <p>{bn ? "মানের transcription পর্যালোচনা" : "Value transcription reviewed"}: {item.provenance.valuesVerifiedAt} · {bn ? "এটি খাদ্য পরীক্ষার তারিখ নয়" : "not a food sampling date"}</p>
              {url && <a href={url} target="_blank" rel="noopener noreferrer" className="underline text-[#1E4D3B]">{bn ? "প্রকাশিত source record দেখুন" : "Open published source record"}</a>}
            </> : item.provenance ? <p>{bn ? "আনুমানিক ক্যাটালগ মান; কোনো যাচাইকৃত FCTB/USDA source record নেই।" : "Approximate catalog values; no verified FCTB/USDA record establishes these numbers."}</p>
              : <p>{bn ? "ক্যাটালগে পরিচিত record নেই; পুষ্টিমানের উৎস অজানা।" : "No recognized catalog record; nutrient provenance is unavailable."}</p>}
          </li>;
        })}</ul>
      </details>}
    </>}
  </section>;
}

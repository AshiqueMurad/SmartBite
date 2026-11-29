import { reportedNutriScore } from "@/lib/meal-assessment";
import type { ExternalFoodFacts as FoodFacts } from "@/lib/services/rag-nutrition";

function productLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "world.openfoodfacts.org" && !url.username && !url.password && /^\/product\/\d{8,14}(?:\/|$)/.test(url.pathname) ? url.href : null;
  } catch { return null; }
}

/** A product's reported grade is not a grade for an unconfirmed photo or homemade meal. */
export function ExternalFoodFacts({ facts, lang = "en" }: { facts: FoodFacts | null; lang?: "en" | "bn" }) {
  const score = reportedNutriScore(facts?.nutriscoreGrade);
  const notApplicable = score.status === "not_applicable" || (!score.grade && facts?.nutriscoreStatus === "not_applicable");
  const url = productLink(facts?.sourceUrl);
  return (
    <section aria-label="Related product information" className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1">
      <h5 className="font-bold text-white">{lang === "bn" ? "সংশ্লিষ্ট পণ্যের তথ্য" : "Related product record"}</h5>
      {facts?.productName && <p className="text-white/85">{facts.productName}</p>}
      <p className="text-white/85">
        {score.grade
          ? (lang === "bn" ? `এই product record-এর Nutri-Score: ${score.grade}` : `This product record reports Nutri-Score ${score.grade}`)
          : notApplicable
          ? (lang === "bn" ? "এই পণ্যে Nutri-Score প্রযোজ্য নয়" : "Nutri-Score is not applicable to this product")
          : (lang === "bn" ? "Nutri-Score পাওয়া যায়নি" : "Nutri-Score unavailable")}
      </p>
      <p className="text-white/65">{lang === "bn" ? "ছবির খাবারের সঙ্গে এই পণ্যের পরিচয় নিশ্চিত করা হয়নি। এটি আপনার পুরো খাবারের grade নয়।" : "The product identity has not been confirmed against your photo. This is not a grade for your whole meal."}</p>
      {facts && <p className="text-white/55">{lang === "bn" ? "উৎস: Open Food Facts product record" : "Source: Open Food Facts product record"}</p>}
      {url && <a href={url} target="_blank" rel="noopener noreferrer" className="text-lime underline">{lang === "bn" ? "মূল product record দেখুন" : "Open the product record"}</a>}
    </section>
  );
}

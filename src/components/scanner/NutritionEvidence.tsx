import { MEAL_NUTRIENTS, type NutritionBasis, type NutritionCalculation } from "@/lib/nutrition-reconciliation";
import { scanEstimateLabel } from "@/lib/scan-display";

function sourceLink(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function NutritionEvidence({ calculation, lang = "en" }: { calculation?: NutritionCalculation; lang?: "en" | "bn" }) {
  const names = lang === "bn"
    ? { kcal: "ক্যালরি", protein: "প্রোটিন", carbs: "কার্বোহাইড্রেট", fat: "চর্বি", fiber: "আঁশ", sugar: "মোট চিনি" }
    : { kcal: "Calories", protein: "Protein", carbs: "Carbohydrates", fat: "Fat", fiber: "Fibre", sugar: "Total sugar" };
  const basisLabels: Record<NutritionBasis, string> = lang === "bn"
    ? { database: "ডেটাবেস × আনুমানিক ওজন", mixed: "ডেটাবেস ও মডেলের অনুমান", model_estimate: "মডেলের অনুমান", unknown: "অজানা" }
    : { database: "Database × estimated weight", mixed: "Database and model estimates", model_estimate: "Model estimate", unknown: "Unknown" };
  return (
    <section aria-label="Nutrition calculation sources" className="mt-4 rounded-2xl border border-forest/10 bg-forest/5 p-4 space-y-2">
      <h4 className="text-sm font-bold text-forest">{scanEstimateLabel(calculation, lang)}</h4>
      <p className="text-xs text-forest/65">{lang === "bn" ? "ছবির পরিমাণ আনুমানিক। হিসাবটি শনাক্ত উপকরণের জন্য; অদৃশ্য উপকরণ ও রান্নার সব তথ্য নিশ্চিত নয়।" : "Photo portions are estimates. The calculation covers identified ingredients; hidden ingredients and preparation details may be missing."}</p>
      {calculation && <p className="text-xs font-medium text-forest/70">{lang === "bn" ? `${calculation.ingredientCount}টি উপকরণের মধ্যে ${calculation.databaseIngredientCount}টির হিসাবে ডেটাবেসের মান ব্যবহৃত হয়েছে।` : `Database values used for ${calculation.databaseIngredientCount} of ${calculation.ingredientCount} identified ingredients.`}</p>}
      {calculation && <details className="text-xs text-forest/75">
        <summary className="cursor-pointer font-semibold text-forest">{lang === "bn" ? "পুষ্টিমানের উৎস ও পরিমাণ দেখুন" : "View nutrient sources and portions"}</summary>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
          {MEAL_NUTRIENTS.map(nutrient => {
            const entry = calculation.nutrients[nutrient];
            const known = typeof entry.value === "number" && Number.isFinite(entry.value);
            return <div key={nutrient} className="rounded-lg border border-forest/8 bg-white/70 p-2">
              <dt className="font-semibold">{names[nutrient]}</dt>
              <dd>{known ? `${entry.value} ${nutrient === "kcal" ? "kcal" : "g"}` : (lang === "bn" ? "অজানা" : "Unknown")} · {basisLabels[entry.basis]}</dd>
            </div>;
          })}
        </dl>
        <p className="mt-2">{lang === "bn" ? "মোট চিনি থেকে free sugar-এর পরিমাণ বা দৈনিক সীমা মানা হয়েছে কি না নির্ধারণ করা হয়নি।" : "Total sugar does not establish free-sugar intake or compliance with a daily limit."}</p>
        <ul className="space-y-2 mt-3">
          {calculation.ingredients.map((ingredient, index) => {
            const url = sourceLink(ingredient.sourceUrl);
            const used = Object.values(ingredient.nutrients).some(nutrient => nutrient.basis === "database");
            return <li key={`${index}-${ingredient.name}`} className="rounded-lg border border-forest/8 bg-white/70 p-2 space-y-1">
              <p className="font-semibold">{ingredient.name}</p>
              <p>{ingredient.massGrams === null ? (lang === "bn" ? "ওজন জানা যায়নি" : "Gram portion unavailable") : (lang === "bn" ? `আনুমানিক ${ingredient.massGrams} g` : `Estimated ${ingredient.massGrams} g`)}</p>
              {ingredient.source && <p>{used ? (lang === "bn" ? "ব্যবহৃত উৎস: " : "Source used: ") : (lang === "bn" ? "এই record-এর মান ব্যবহার করা হয়নি: " : "Candidate record not used: ")}{ingredient.source}{ingredient.matchedName ? ` · ${ingredient.matchedName}` : ""}</p>}
              {ingredient.reason && <p>{ingredient.reason}</p>}
              {url && <a href={url} target="_blank" rel="noopener noreferrer" className="text-forest underline">{lang === "bn" ? "উৎসের record দেখুন" : "Open source record"}</a>}
            </li>;
          })}
        </ul>
      </details>}
    </section>
  );
}

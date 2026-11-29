/** The current scanner has no validated model for personal glucose response or satiety duration. */
export function MealAssessment({ result, lang = "en" }: { result: { novaGroup?: number | null }; lang?: "en" | "bn" }) {
  const group = Number.isInteger(result.novaGroup) && Number(result.novaGroup) >= 1 && Number(result.novaGroup) <= 4 ? Number(result.novaGroup) : null;
  const labels = lang === "bn"
    ? ["অপ্রক্রিয়াজাত বা সামান্য প্রক্রিয়াজাত", "প্রক্রিয়াজাত রান্নার উপকরণ", "প্রক্রিয়াজাত খাবার", "অতি-প্রক্রিয়াজাত খাবার"]
    : ["Unprocessed or minimally processed", "Processed culinary ingredients", "Processed food", "Ultra-processed food"];
  return (
    <section aria-label={lang === "bn" ? "খাবারের মূল্যায়ন ও সীমা" : "Meal assessment and limits"} className="grid grid-cols-1 sm:grid-cols-3 gap-3 relative z-10">
      <div className="bg-white/10 rounded-2xl p-3.5 border border-white/10">
        <h4 className="text-[11px] text-white/60 font-semibold mb-1">{lang === "bn" ? "গ্লুকোজ প্রতিক্রিয়া" : "Glucose response"}</h4>
        <p className="text-sm font-bold text-white">{lang === "bn" ? "মূল্যায়ন করা যায়নি" : "Not assessed"}</p>
        <p className="text-[11px] text-white/70 mt-1">{lang === "bn" ? "ছবি ও আনুমানিক ম্যাক্রো থেকে ব্যক্তিগত গ্লুকোজ প্রতিক্রিয়া বা যাচাইকৃত glycemic load জানা যায় না।" : "A photo and estimated macros do not provide a measured glucose response or a validated glycemic-load calculation."}</p>
      </div>
      <div className="bg-white/10 rounded-2xl p-3.5 border border-white/10">
        <h4 className="text-[11px] text-white/60 font-semibold mb-1">{lang === "bn" ? "খাবারের প্রক্রিয়াজাতকরণ" : "Food processing estimate"}</h4>
        <p className="text-sm font-bold text-white">{group === null ? (lang === "bn" ? "মূল্যায়ন করা যায়নি" : "Not assessed") : `NOVA ${group}: ${labels[group - 1]}`}</p>
        <p className="text-[11px] text-white/70 mt-1">{lang === "bn" ? "মডেলের অনুমান। উপকরণ ও তৈরির তথ্য দিয়ে যাচাই করুন; ছবি থেকে additives নিশ্চিত করা হয়নি।" : "Model estimate. Confirm the ingredient list and preparation; additives were not verified from the photo."}</p>
      </div>
      <div className="bg-white/10 rounded-2xl p-3.5 border border-white/10">
        <h4 className="text-[11px] text-white/60 font-semibold mb-1">{lang === "bn" ? "পেট ভরা থাকার সময়" : "Fullness duration"}</h4>
        <p className="text-sm font-bold text-white">{lang === "bn" ? "পূর্বাভাস দেওয়া যায়নি" : "Not predicted"}</p>
        <p className="text-[11px] text-white/70 mt-1">{lang === "bn" ? "শুধু প্রোটিন ও আঁশের পরিমাণ দিয়ে কত ঘণ্টা পেট ভরা থাকবে বা কত পুষ্টি শোষিত হবে নির্ধারণ করা যায় না।" : "Protein and fibre amounts alone do not establish hours of fullness or nutrient absorption."}</p>
      </div>
    </section>
  );
}

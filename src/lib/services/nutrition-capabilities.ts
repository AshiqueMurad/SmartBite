import { normalizeLocalizedText } from "@/lib/localized-food";

/**
 * Capability boundaries shared by the UI, HTTP routes, MCP and the underlying services.
 * This module deliberately has no server, model or database dependencies.
 */
export interface CapabilityPreferences {
  allergies?: readonly string[];
  intolerances?: readonly string[];
  dietaryRestrictions?: readonly string[];
  dislikedFoods?: readonly string[];
}

export type NutritionCapabilityId = "fodmap" | "sodium_limits" | "glycemic_management" | "free_sugar_limits";

export interface NutritionCapability {
  id: NutritionCapabilityId;
  supported: false;
  label: string;
  labelBn: string;
  reason: string;
  reasonBn: string;
  sourceUrl?: string;
}

const UNSUPPORTED_CAPABILITIES: readonly NutritionCapability[] = [
  {
    id: "fodmap", supported: false,
    label: "Low-FODMAP planning", labelBn: "লো-FODMAP পরিকল্পনা",
    reason: "FODMAP suitability depends on tested portions and individual tolerance. SmartBite has no validated FODMAP portion data, so it cannot generate a plan or personalized advice while this restriction is selected. Keep the saved restriction if you need it; remove it only if it does not apply to this request.",
    reasonBn: "FODMAP উপযোগিতা পরীক্ষিত পরিমাণ ও ব্যক্তিগত সহনশীলতার উপর নির্ভর করে। SmartBite-এ যাচাইকৃত FODMAP পরিমাণের তথ্য নেই, তাই এই শর্ত নির্বাচিত থাকলে পরিকল্পনা বা ব্যক্তিগত পরামর্শ দেওয়া সম্ভব নয়। প্রয়োজন হলে সংরক্ষিত শর্তটি রাখুন; এই অনুরোধে প্রযোজ্য না হলেই কেবল সরান।",
    sourceUrl: "https://www.monashfodmap.com/about-fodmap-and-ibs/frequently-asked-questions/",
  },
  {
    id: "sodium_limits", supported: false,
    label: "Low-sodium or blood-pressure treatment plans", labelBn: "কম সোডিয়াম বা রক্তচাপ চিকিৎসার পরিকল্পনা",
    reason: "SmartBite has no verified sodium values or recipe salt amounts for this grocery catalogue. It cannot enforce a sodium limit or claim a basket treats blood pressure. General balanced food planning is available without that guarantee.",
    reasonBn: "এই বাজার তালিকার জন্য SmartBite-এ যাচাইকৃত সোডিয়াম বা রান্নায় ব্যবহৃত লবণের তথ্য নেই। তাই সোডিয়ামের সীমা নিশ্চিত করা বা রক্তচাপের চিকিৎসার উপযোগী তালিকা দাবি করা সম্ভব নয়। এমন নিশ্চয়তা ছাড়া সাধারণ সুষম খাদ্য পরিকল্পনা করা যায়।",
  },
  {
    id: "glycemic_management", supported: false,
    label: "Diabetes or low-GI treatment plans", labelBn: "ডায়াবেটিস বা কম GI চিকিৎসার পরিকল্পনা",
    reason: "SmartBite has no validated glycemic-index, recipe-response or individual glucose-response data. It cannot certify diabetic-friendly or low-GI baskets or prescribe blood-sugar management. General food-group guidance remains available without that guarantee.",
    reasonBn: "SmartBite-এ যাচাইকৃত গ্লাইসেমিক ইনডেক্স, রান্না করা খাবারের প্রতিক্রিয়া বা ব্যক্তিগত গ্লুকোজ প্রতিক্রিয়ার তথ্য নেই। তাই ডায়াবেটিস-উপযোগী বা কম GI তালিকা নিশ্চিত করা বা রক্তে শর্করা নিয়ন্ত্রণের ব্যবস্থাপত্র দেওয়া সম্ভব নয়। এমন নিশ্চয়তা ছাড়া সাধারণ খাদ্যগোষ্ঠীর নির্দেশনা পাওয়া যায়।",
  },
  {
    id: "free_sugar_limits", supported: false,
    label: "Verified free-sugar limits", labelBn: "যাচাইকৃত মুক্ত শর্করার সীমা",
    reason: "The catalogue does not distinguish measured free or added sugars from total sugars. SmartBite cannot enforce a free-sugar limit. Qualitative choices such as fewer sugary drinks can guide food selection without a quantified compliance claim.",
    reasonBn: "এই খাদ্যতথ্যে মোট শর্করা থেকে মুক্ত বা যোগ করা শর্করার যাচাইকৃত পরিমাণ আলাদা করা নেই। তাই মুক্ত শর্করার সীমা নিশ্চিত করা সম্ভব নয়। পরিমাণের নিশ্চয়তা ছাড়া মিষ্টি পানীয় কম বেছে নেওয়ার মতো সাধারণ পছন্দ ব্যবহার করা যায়।",
  },
];

export const NUTRITION_CAPABILITIES = {
  supported: [
    { id: "profile_targets", scope: "Estimated calorie and macro targets from the structured profile." },
    { id: "catalog_exclusions", scope: "Known catalogue allergen, dietary and dislike exclusions; no cross-contact or certification guarantee." },
    { id: "qualitative_food_groups", scope: "Source-backed food-group preferences, reviewed against the actual basket." },
  ],
  unsupported: UNSUPPORTED_CAPABILITIES,
} as const;

export interface NutritionCapabilityRequest {
  preferences?: CapabilityPreferences;
  healthGoal?: string;
  metabolicCondition?: string;
}

const CAPABILITY_LANGUAGE: readonly [string, readonly string[]][] = [
  ["diabetes", ["ডায়াবেটিস", "ডায়াবেটিস", "ডায়বেটিস", "ডায়বেটিস", "ডায়াবেটিসের", "ডায়াবেটিসের", "diabetis", "diabetics"]],
  ["diabetic", ["ডায়াবেটিক", "ডায়াবেটিক"]],
  ["low", ["কম", "নিম্ন", "লো", "kom"]],
  ["sodium", ["সোডিয়াম", "সোডিয়াম"]], ["salt", ["লবণ", "লবনের", "লবণের", "নুন", "lobon", "laban"]],
  ["blood pressure", ["রক্তচাপ", "roktochap"]],
  ["blood sugar", ["রক্তে শর্করা", "rokter sugar"]],
  ["control", ["নিয়ন্ত্রণ", "নিয়ন্ত্রণ", "niyontron", "niyontrone"]],
  ["diet", ["ডায়েট", "ডায়েট", "খাদ্যতালিকা"]], ["plan", ["পরিকল্পনা"]],
  ["friendly", ["বান্ধব", "উপযোগী"]],
  ["gi", ["জিআই", "জি আই"]], ["glycemic", ["গ্লাইসেমিক"]],
  ["free sugar", ["মুক্ত শর্করা", "মুক্ত শর্করার", "মুক্ত চিনি", "মুক্ত চিনির"]],
  ["added sugar", ["যোগ করা শর্করা", "যোগ করা শর্করার", "যোগ করা চিনি", "যোগ করা চিনির"]],
  ["sugar free", ["চিনিমুক্ত", "চিনিহীন"]], ["salt free", ["লবণহীন", "লবণমুক্ত"]],
  ["sugar", ["চিনি", "চিনির", "chini"]], ["free", ["ছাড়া", "ছাড়া", "chara", "chhara"]],
  ["limit", ["সীমা", "shima", "shimar"]],
];
const capabilityTranslations = new Map(CAPABILITY_LANGUAGE.flatMap(([word, aliases]) => aliases.map(alias => [normalizeLocalizedText(alias), word])));
const capabilityTranslationPattern = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${[...capabilityTranslations.keys()]
  .sort((a, b) => b.length - a.length).map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{M}\\p{N}])`, "gu");

function normalized(raw: string): string {
  // Translate explicit requirement words only. Retrieval expansion would add medical
  // concepts to ordinary food queries and must not be used as a capability decision.
  return normalizeLocalizedText(raw).replace(/[_\-‐‑–—]+/g, " ")
    .replace(capabilityTranslationPattern, term => capabilityTranslations.get(term) ?? term)
    .replace(/\s+/g, " ").trim();
}

/** Match explicit requested capabilities, not incidental words such as "heart" or "sugar". */
function capabilityIdsInText(raw: string, structuredRestriction = false): NutritionCapabilityId[] {
  const text = normalized(raw);
  const ids: NutritionCapabilityId[] = [];
  if (/\bfodmaps?\b/.test(text) || /ফডম্যাপ|ফোডম্যাপ/.test(text)) ids.push("fodmap");
  if (
    /\b(?:low|lower|reduced|restricted|controlled|zero|no) (?:sodium|salt)\b/.test(text) ||
    /\b(?:sodium|salt) (?:free|restricted|controlled|limit|restriction|target)\b/.test(text) ||
    /\b(?:sodium|salt) low\b/.test(text) ||
    /\b(?:limit|restrict|cap)(?: my)? (?:daily )?(?:sodium|salt)\b/.test(text) ||
    /\b(?:sodium|salt)\s*(?:below|under|less than|at most|[<≤])\s*\d/.test(text) ||
    /\b\d+(?:\.\d+)?\s*(?:mg|g|grams?|milligrams?)\s*(?:of )?(?:sodium|salt)\b/.test(text) ||
    /\b(?:treat|manage|control|reduce|lower)(?: my)? (?:hypertension|blood pressure)\b/.test(text) ||
    /\bblood pressure (?:management|control|treatment)\b/.test(text) ||
    /\b(?:hypertension|hypertensive) (?:diet|plan|management|control|treatment)\b/.test(text) ||
    /কম (?:সোডিয়াম|সোডিয়াম|লবণ)|রক্তচাপ (?:নিয়ন্ত্রণ|নিয়ন্ত্রণ|চিকিৎসা)/.test(text) ||
    (structuredRestriction && /^(?:hypertension|high blood pressure|low sodium|low salt)$/.test(text))
  ) ids.push("sodium_limits");
  if (
    /\bdiabet(?:ic|es) (?:friendly|safe|suitable|diet|plan|basket|menu|meal|management|control|treatment)\b/.test(text) ||
    /\b(?:safe|suitable|food|diet|plan|basket|meal)s? (?:for )?(?:people with )?diabet(?:ic|ics|es)\b/.test(text) ||
    /\b(?:manage|managing|treat|treating|control|controlling|reverse|prevent)(?: my)? diabetes\b/.test(text) ||
    /\blow (?:gi|gl|glycemic|glycaemic)\b/.test(text) ||
    /\b(?:gi|gl|glycemic index|glycaemic index|glycemic load|glycaemic load)\s*(?:below|under|less than|at most|limit|target|[<≤])/.test(text) ||
    /\b(?:glycemic|glycaemic|glucose|blood sugar) (?:management|control|controlled|treatment|target)\b/.test(text) ||
    /\b(?:manage|control|stabili[sz]e|lower)(?: my)? (?:blood sugar|glucose)\b/.test(text) ||
    /ডায়াবেটিস[- ]?(?:বান্ধব|উপযোগী|নিয়ন্ত্রণ)|ডায়াবেটিস[- ]?(?:বান্ধব|উপযোগী|নিয়ন্ত্রণ)|কম (?:জিআই|গ্লাইসেমিক)|রক্তে শর্করা (?:নিয়ন্ত্রণ|নিয়ন্ত্রণ)/.test(text) ||
    /^(?:diabetes|diabetic|type [12] diabetes)$/.test(text) ||
    (structuredRestriction && /\b(?:diabet(?:es|ic)|glycemic|glycaemic)\b/.test(text))
  ) ids.push("glycemic_management");
  if (
    /\b(?:low|reduced|controlled|restricted|zero|no) (?:free|added) sugars?\b/.test(text) ||
    /\b(?:free|added) sugars? (?:free|limit|limits|target|restriction|controlled)\b/.test(text) ||
    /\b(?:limit|restrict|cap)(?: my)? (?:daily )?(?:free|added) sugars?\b/.test(text) ||
    /\bsugar free\b|\b(?:zero|no) sugar\b/.test(text) ||
    /\b(?:free|added) sugars?\s*(?:below|under|less than|at most|[<≤])\s*\d/.test(text) ||
    /\b(?:below|under|less than|at most)\s*\d+(?:\.\d+)?\s*(?:g|grams?|%|percent)\s*(?:of (?:daily )?energy (?:from )?)?(?:free|added) sugars?\b/.test(text) ||
    /\b\d+(?:\.\d+)?\s*(?:g|grams?|%|percent)\s*(?:of (?:daily )?energy (?:from )?)?(?:free|added) sugars?\b/.test(text) ||
    /মুক্ত শর্করার সীমা|যোগ করা শর্করার সীমা/.test(text)
  ) ids.push("free_sugar_limits");
  return ids;
}

/** Non-throwing capability query suitable for UI messaging and service output review. */
export function getUnsupportedNutritionCapabilities(request: NutritionCapabilityRequest): NutritionCapability[] {
  const ids = new Set<NutritionCapabilityId>();
  const prefs = request.preferences;
  for (const value of [...(prefs?.allergies ?? []), ...(prefs?.intolerances ?? []), ...(prefs?.dietaryRestrictions ?? [])]) {
    for (const id of capabilityIdsInText(value, true)) ids.add(id);
  }
  for (const id of capabilityIdsInText(request.healthGoal ?? "")) ids.add(id);
  for (const id of capabilityIdsInText(request.metabolicCondition ?? "", true)) ids.add(id);
  return UNSUPPORTED_CAPABILITIES.filter((capability) => ids.has(capability.id));
}

export class UnsupportedNutritionCapabilityError extends Error {
  readonly status = 422;
  readonly code = "UNSUPPORTED_NUTRITION_CAPABILITY";
  readonly unsupportedCapabilities: NutritionCapabilityId[];
  readonly messageBn: string;

  constructor(readonly capabilities: NutritionCapability[]) {
    super(capabilities.map((capability) => capability.reason).join(" "));
    this.name = "UnsupportedNutritionCapabilityError";
    this.unsupportedCapabilities = capabilities.map((capability) => capability.id);
    this.messageBn = capabilities.map((capability) => capability.reasonBn).join(" ");
  }
}

export function assertSupportedNutritionRequest(request: NutritionCapabilityRequest): void {
  const unsupported = getUnsupportedNutritionCapabilities(request);
  if (unsupported.length) throw new UnsupportedNutritionCapabilityError(unsupported);
}

export function assertSupportedPreferences(preferences: CapabilityPreferences): void {
  assertSupportedNutritionRequest({ preferences });
}

export function nutritionCapabilityErrorPayload(error: UnsupportedNutritionCapabilityError) {
  return {
    error: error.message,
    code: error.code,
    messageBn: error.messageBn,
    unsupportedCapabilities: error.unsupportedCapabilities,
    capabilities: error.capabilities,
  };
}

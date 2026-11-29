/** Small, explicit language mappings. Unknown words remain present; this is not a translator. */
export function normalizeLocalizedText(text: string): string {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6))
    .replace(/[\u200c\u200d]/g, "").replace(/\s+/g, " ").trim();
}

type AliasGroup = readonly [canonical: string, aliases: readonly string[]];

const FOOD_ALIASES: readonly AliasGroup[] = [
  ["egg white", ["ডিমের সাদা অংশ", "dimer sada ongsho"]],
  ["egg yolk", ["ডিমের কুসুম", "dimer kusum"]],
  ["egg", ["ডিম", "ডিমে", "ডিমের", "মুরগির ডিম", "dim", "deem", "chicken egg", "chicken eggs"]],
  ["chicken", ["মুরগি", "মুরগী", "মুরগির মাংস", "মুরগীর মাংস", "murgi", "murghi", "murgir mangsho"]],
  ["sonali chicken", ["সোনালি মুরগি", "সোনালী মুরগি", "sonali murgi"]],
  ["fish", ["মাছ", "মাছে", "মাছের", "mach", "maach", "machh"]],
  ["rohu", ["রুই", "rui"]], ["catla", ["কাতলা", "katla"]],
  ["tilapia", ["তেলাপিয়া", "তেলাপিয়া", "telapia"]],
  ["pangasius", ["পাঙ্গাস", "পাংগাস", "pangas", "pangash"]],
  ["hilsa", ["ইলিশ", "ilish"]],
  ["shrimp", ["চিংড়ি", "চিংড়ি", "চিংড়িতে", "চিংড়িতে", "chingri", "chingry"]],
  ["beef", ["গরুর মাংস", "gorur mangsho", "gorur mangso"]],
  ["meat", ["মাংস", "mangsho", "mangso"]],
  ["milk", ["দুধ", "দুধে", "dudh", "dud", "doodh"]],
  ["cow milk", ["গরুর দুধ", "gorur dudh"]],
  ["coconut milk", ["নারকেলের দুধ", "নারিকেলের দুধ", "নারকেল দুধ", "narkel dudh"]],
  ["almond milk", ["কাঠবাদামের দুধ", "kathbadamer dudh"]],
  ["soy milk", ["সয়া দুধ", "সয়া দুধ", "সয়াবিনের দুধ", "soya dudh"]],
  ["yogurt", ["দই", "টক দই", "doi", "tok doi"]],
  ["ghee", ["ঘি", "ghi"]], ["cheese", ["পনির", "ponir"]],
  ["tofu", ["টোফু", "তোফু"]],
  ["soy", ["সয়া", "সয়া", "সয়াবিন", "সয়াবিন", "soyabean"]],
  ["cooked rice", ["ভাত", "bhat", "bhaat", "vat"]],
  ["rice", ["চাল", "চাউল", "chal", "chaal", "chaul"]],
  ["red rice", ["লাল চাল", "লালচাল", "lal chal", "lal chaal"]],
  ["brown rice", ["বাদামি চাল", "বাদামী চাল"]],
  ["miniket", ["মিনিকেট"]], ["nazirshail", ["নাজিরশাইল"]],
  ["wheat flour", ["আটা", "গমের আটা", "atta"]],
  ["wheat", ["গম", "gom"]], ["flour", ["ময়দা", "ময়দা", "maida"]],
  ["roti", ["রুটি", "ruti"]], ["oats", ["ওটস", "ওট"]],
  ["lentil", ["ডাল", "dal", "daal"]],
  ["red lentil", ["মসুর", "মসুর ডাল", "মসুরের ডাল", "masoor", "mosur", "mosur dal", "masoor dal"]],
  ["mung bean", ["মুগ", "মুগ ডাল", "মুগের ডাল", "moong", "mung", "moong dal", "mug dal"]],
  ["chickpea", ["ছোলা", "বুট", "chola", "chhola", "chana"]],
  ["potato", ["আলু", "alu", "aloo"]],
  ["bottle gourd", ["লাউ", "lau"]],
  ["spinach", ["পালং", "পালং শাক", "palong", "palong shak", "palong shaak"]],
  ["red amaranth", ["লাল শাক", "লালশাক", "lal shak", "lal shaak", "lalshak"]],
  ["pointed gourd", ["পটল", "পটোল", "potol", "patol"]],
  ["eggplant", ["বেগুন", "begun", "brinjal"]],
  ["tomato", ["টমেটো", "টমাটো", "tomatoe"]],
  ["okra", ["ঢেঁড়স", "ঢেঁড়স", "ঢেরস", "dherosh", "dheros", "dherosh"]],
  ["cucumber", ["শসা", "শশা", "shosha", "sosha"]],
  ["green bean", ["শিম", "shim", "sheem"]],
  ["lettuce", ["লেটুস"]], ["corn", ["ভুট্টা", "bhutta"]],
  ["cabbage", ["বাঁধাকপি", "বাধাকপি", "badhakopi"]],
  ["carrot", ["গাজর", "gajor", "gajer"]],
  ["broccoli", ["ব্রকলি", "ব্রোকলি"]],
  ["cauliflower", ["ফুলকপি", "ফুল কপি", "phulkopi", "fulkopi", "phool kopi"]],
  ["mushroom", ["মাশরুম"]], ["capsicum", ["ক্যাপসিকাম"]],
  ["pumpkin", ["কুমড়া", "কুমড়া", "মিষ্টি কুমড়া", "মিষ্টি কুমড়া", "kumra"]],
  ["banana", ["কলা", "kola"]], ["guava", ["পেয়ারা", "পেয়ারা", "peara", "peyara"]],
  ["papaya", ["পেঁপে", "pepe"]], ["apple", ["আপেল", "apel"]],
  ["unripe papaya", ["কাঁচা পেঁপে", "কাচা পেঁপে", "kacha pepe", "kancha pepe"]],
  ["unripe mango", ["কাঁচা আম", "কাচা আম", "kacha aam", "kancha aam"]],
  ["unripe banana", ["কাঁচা কলা", "কাচা কলা", "kacha kola", "kancha kola"]],
  ["orange", ["কমলা", "kamla", "komola"]],
  ["mango", ["আম", "aam"]], ["watermelon", ["তরমুজ", "tormuj", "tormuz"]],
  ["grape", ["আঙ্গুর", "আঙুর", "angur"]],
  ["coconut", ["নারকেল", "নারিকেল", "narkel"]],
  ["nut", ["বাদাম", "বাদামে", "badam"]],
  ["peanut", ["চিনাবাদাম", "চিনা বাদাম", "চিনেবাদাম", "চীনাবাদাম", "china badam", "chinabadam", "cinabadam"]],
  ["cashew", ["কাজু", "কাজুবাদাম", "কাজু বাদাম", "kaju"]],
  ["almond", ["কাঠবাদাম", "কাঠ বাদাম", "kathbadam"]], ["sesame", ["তিল", "til"]],
  ["mustard oil", ["সরিষার তেল", "সরষের তেল", "shorishar tel", "sorishar tel"]],
  ["oil", ["তেল", "tel"]], ["onion", ["পেঁয়াজ", "পেঁয়াজ", "পিয়াজ", "peyaj", "piyaj"]],
  ["garlic", ["রসুন", "roshun", "roshoon", "rosun"]],
  ["raw", ["কাঁচা", "কাচা", "kacha", "kancha"]],
  ["cooked", ["রান্না করা", "রান্না", "ranna kora", "ranna"]],
  ["boiled", ["সিদ্ধ", "সেদ্ধ", "siddho", "shiddho", "seddho"]],
  ["steamed", ["ভাপা", "ভাপে রান্না", "bhapa", "vapa"]],
  ["fried", ["ভাজা", "bhaja", "vaja"]], ["roasted", ["রোস্ট", "roast"]],
  ["grilled", ["গ্রিল", "grill"]], ["dried", ["শুকনো", "শুকনা", "shukna", "shukno"]],
  ["curry", ["তরকারি", "ঝোল", "torkari", "jhol"]],
  ["soup", ["স্যুপ", "সুপ"]], ["biryani", ["বিরিয়ানি", "বিরিয়ানি", "বিরানি", "biriyani"]],
  ["khichuri", ["খিচুড়ি", "খিচুড়ি", "khichdi"]],
  ["white", ["সাদা", "shada", "sada"]], ["red", ["লাল", "lal"]],
  ["ripe", ["পাকা", "paka"]],
  ["without", ["ছাড়া", "ছাড়া", "chara", "chhara"]],
  ["with", ["সহ", "দিয়ে", "দিয়ে", "diye"]], ["and", ["এবং", "ও", "আর", "ebong", "ar", "aar"]],
  ["vegetarian", ["নিরামিষ", "niramish", "niramishashi"]],
  ["vegan", ["ভেগান", "ভিগান"]], ["halal", ["হালাল"]],
  ["lactose", ["ল্যাকটোজ", "ল্যাক্টোজ"]], ["gluten", ["গ্লুটেন"]],
  ["allergy", ["অ্যালার্জি", "এলার্জি", "অ্যালার্জি আছে", "এলার্জি আছে"]],
  ["intolerance", ["অসহিষ্ণুতা"]],
  ["diet", ["ডায়েট", "ডায়েট"]],
];

function makeAliases(groups: readonly AliasGroup[]): Map<string, string> {
  return new Map(groups.flatMap(([canonical, aliases]) => aliases.map(alias => [normalizeLocalizedText(alias), canonical])));
}

const FOOD_MAP = makeAliases(FOOD_ALIASES);

function replaceAliases(text: string, aliases: ReadonlyMap<string, string>): string {
  const normalized = normalizeLocalizedText(text);
  const tokens = [...normalized.matchAll(/[\p{L}\p{M}\p{N}]+/gu)];
  let output = "";
  let cursor = 0;
  for (let index = 0; index < tokens.length;) {
    let replacement: string | undefined;
    let length = 1;
    for (let count = Math.min(5, tokens.length - index); count > 0; count--) {
      const end = tokens[index + count - 1].index! + tokens[index + count - 1][0].length;
      const phrase = normalized.slice(tokens[index].index!, end);
      replacement = aliases.get(phrase);
      if (replacement) { length = count; break; }
    }
    if (replacement) {
      const start = tokens[index].index!;
      output += normalized.slice(cursor, start) + replacement;
      cursor = tokens[index + length - 1].index! + tokens[index + length - 1][0].length;
    }
    index += length;
  }
  return output + normalized.slice(cursor);
}

/** Used for identity checks: aliases replace known phrases; unknown qualifiers are never dropped. */
export function canonicalizeFoodText(text: string): string { return replaceAliases(text, FOOD_MAP); }

const RETRIEVAL_ALIASES: readonly AliasGroup[] = [
  ["healthy diet nutrition", ["সুষম খাবার", "সুষম খাদ্য", "স্বাস্থ্যকর", "পুষ্টি", "pusti", "pushti", "sushom khabar"]],
  ["fruit vegetables diversity", ["ফল সবজি", "ফলমূল", "শাকসবজি", "শাক সবজি", "সবজি", "shak sobji", "shakshobji", "sobji", "shobji"]],
  ["vegetables leafy greens", ["spinach", "red amaranth", "শাক", "shak", "shaak"]],
  ["whole grain fiber", ["পূর্ণ শস্য", "আঁশ", "আশ", "ফাইবার", "ash", "aansh"]],
  ["protein muscle", ["প্রোটিন", "আমিষ", "পেশি", "পেশী", "protein", "amish", "peshi"]],
  ["sodium salt blood pressure", ["লবণ", "নুন", "সোডিয়াম", "সোডিয়াম", "রক্তচাপ", "lobon", "laban", "nun", "roktochap"]],
  ["sugar free sugar", ["চিনি", "মিষ্টি", "চিনিযুক্ত", "chini", "mishti"]],
  ["diabetes glucose glycemic", ["ডায়াবেটিস", "ডায়াবেটিস", "ডায়াবেটিক", "ডায়াবেটিক", "রক্তে শর্করা", "diabetis", "diabetic", "blood sugar"]],
  ["weight loss energy", ["ওজন কমানো", "ওজন কমাতে", "ওজন কম", "ojon komano", "ojon komate", "weight komano"]],
  ["weight gain protein", ["ওজন বাড়ানো", "ওজন বাড়ানো", "ojon barano"]],
  ["seasonal market", ["মৌসুমি", "মৌসুমী", "বাজার", "স্থানীয়", "স্থানীয়", "moushumi", "mousumi", "bazar"]],
  ["winter", ["শীত", "sheet", "shitkal"]], ["summer", ["গ্রীষ্ম", "গরমকাল", "grishmo", "goromkal"]],
  ["monsoon", ["বর্ষা", "borsha"]],
];
const RETRIEVAL_MAP = makeAliases(RETRIEVAL_ALIASES);

/** Retrieval expansion is not an identity match or evidence that a medical restriction is supported. */
export function expandRetrievalQuery(text: string): string {
  const original = normalizeLocalizedText(text);
  const food = canonicalizeFoodText(original);
  const concepts = replaceAliases(original, RETRIEVAL_MAP);
  const foodConcepts = replaceAliases(food, RETRIEVAL_MAP);
  return [...new Set([original, food, concepts, foodConcepts].filter(Boolean))].join(" ");
}

/** Translate only the notation; all existing mass ambiguity checks still run afterwards. */
export function normalizeLocalizedQuantity(text: string): string {
  let value = normalizeLocalizedText(text).replace(/[⁄÷]/g, "/");
  const units: readonly AliasGroup[] = [
    ["kg", ["কিলোগ্রাম", "কেজি"]], ["g", ["গ্রাম", "গ্রামের"]],
    ["ml", ["মিলিলিটার", "মিলি"]], ["l", ["লিটার"]],
    [" to ", ["থেকে"]], [" x ", ["গুণ"]],
  ];
  for (const [canonical, aliases] of units) for (const alias of aliases) {
    value = value.replace(new RegExp(`(?<![\\p{L}\\p{M}])${normalizeLocalizedText(alias)}(?![\\p{L}\\p{M}])`, "gu"), canonical);
  }
  return replaceAliases(value, makeAliases([
    ["per", ["প্রতি", "করে"]], ["each", ["প্রতিটি"]], ["x", ["গুণ"]],
    ["to", ["থেকে"]], ["under", ["কম", "কমে"]], ["over", ["বেশি"]],
    ["up to", ["পর্যন্ত", "সর্বোচ্চ"]], ["at least", ["কমপক্ষে", "অন্তত"]],
    ["about", ["প্রায়", "প্রায়"]], ["cup", ["কাপ"]], ["piece", ["পিস", "টুকরা"]], ["bowl", ["বাটি"]],
  ]));
}

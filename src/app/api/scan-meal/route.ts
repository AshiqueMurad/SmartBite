import { recognizeFoodsScored } from "@/lib/services/free-vision";
import { buildNutritionFromCaption, captionToLabels } from "@/lib/services/clip-nutrition";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth/require-user";
import { aiRateLimit } from "@/lib/auth/rate-limit";
import sharp from "sharp";
import { loadUserContext, describeUserContext } from "@/lib/services/user-context";
import { enrichIngredients } from "@/lib/services/nutrition-sources";
import { filterGeneratedMealAdvice, personalizeMeal } from "@/lib/services/personalization";
import { PreferencesUnavailableError } from "@/lib/services/food-preferences";
import { assertSupportedNutritionRequest, nutritionCapabilityErrorPayload, UnsupportedNutritionCapabilityError } from "@/lib/services/nutrition-capabilities";
import { profilePayload } from "@/lib/profile-payload";
import { profileSchema } from "@/lib/account-data";
import { finiteNutrient, reconcileMealNutrition, type NutritionCalculation, type NutritionIngredientInput } from "@/lib/nutrition-reconciliation";
import { ingredientNutritionQuery, type FoodState } from "@/lib/nutrition-identity";
import { unavailableMealAssessment, type MealAssessmentAvailability } from "@/lib/meal-assessment";

export const runtime = "nodejs";
export const maxDuration = 60;

export interface Ingredient {
  name: string;
  quantity: string;
  calories: number;
  estimatedGrams?: number | null;
  foodState?: FoodState;
  calorieStatus?: "database" | "model_estimate" | "unknown";
}

export interface MealAnalysisResult {
  mealName: string;
  confidence: number; // 0-1
  confidenceStatus?: "reported" | "unknown";
  totalCalories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  ingredients: Ingredient[];
  insights: string[];
  portionSize: string;
  provider?: string;
  isMenu?: boolean;
  glycemicImpact?: null;
  assessmentAvailability?: MealAssessmentAvailability;
  nutritionCalculation?: NutritionCalculation;
  novaGroup?: number;
  dietaryPivot?: {
    orderSwap?: string;
    marketStaples?: string[];
  };
}

const SYSTEM_PROMPT = `You are SmartBite's food-image assistant. Identify visible foods and provide a structured, explicitly approximate nutrition estimate. An image cannot measure ingredient weights, hidden recipe details, individual glucose response, or satiety.

Your job:
1. Determine whether the image contains food, drinks, edible ingredients, or a restaurant menu. Menus identify choices, not a consumed meal: use null for nutrition and portion grams when isMenu is true.
2. Identify the visible food and its separate, non-overlapping ingredients. Do not list both an entire dish and its components as separate portions. Do not invent unseen ingredients or recipe details.
3. For each ingredient, report raw/cooked state only if supported, otherwise unknown. If a gram estimate is reasonable, give estimatedGrams for the whole edible ingredient portion, excluding bones or packaging; otherwise null. These are model estimates, never measured weights. Do not assume ml equals g or infer exact grams from cups, pieces, or bowls.
4. Give approximate whole-meal and per-ingredient kcal, protein, carbs, fat, fibre and total sugar when supportable. Use null when unknown; do not replace missing nutrients with zero. Total sugar is not free or added sugar. Keep per-ingredient values consistent with the total estimate.
5. Give 2-4 short observations about visible ingredients and preparation uncertainty. Do not repeat numeric nutrient or daily-target claims in prose: the application recalculates those after database matching.
6. A dietaryPivot may suggest a preparation change or local ingredients only when compatible with the user's saved preferences. Keep detected ingredients separate from recommendations.

Return ONLY a valid JSON object with this exact schema (no markdown, no commentary):
{
  "mealName": "concise dish name, ingredient spread name, Menu: [Key Item], or Unknown for non-food",
  "portionSize": "approximate visible portion description; unknown if not established",
  "confidence": number (0-1) or null,
  "totalCalories": number or null,
  "protein": number (grams) or null,
  "carbs": number (grams) or null,
  "fat": number (grams) or null,
  "fiber": number (grams) or null,
  "sugar": number (total sugar grams) or null,
  "isMenu": boolean,
  "ingredients": [
    { "name": "food name", "quantity": "approximate whole edible portion description", "estimatedGrams": number or null, "foodState": "raw" | "cooked" | "unknown", "calories": number or null, "protein": number or null, "carbs": number or null, "fat": number or null, "fiber": number or null, "sugar": number or null }
  ],
  "insights": ["string", "string"],
  "dietaryPivot": {
    "orderSwap": "optional compatible ordering or preparation change",
    "marketStaples": ["string", "string"]
  }
}

Guidelines:
- If no food or menu is visible, return {"mealName":"Unknown","confidence":0,"ingredients":[],"insights":["We could not identify food in this image. Please upload a clear photo of a meal, grocery ingredients, or a restaurant menu."]}.
- Do not provide glycemic-impact/GL/GI scores, glucose or insulin predictions, satiety scores, fullness duration, clinical benefit promises, a meal Nutri-Score, or a free-sugar guideline assessment. The system has no validated measurement for these.
- State uncertainty plainly. A photo estimate and a database match are not a measured recipe or a medical assessment.`;

function hasServerLLMKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY);
}

function buildSystemPrompt(userContext: string): string {
  if (!userContext) return SYSTEM_PROMPT;
  return (
    SYSTEM_PROMPT +
    "\n\nPERSONALIZATION (mandatory):\n" + userContext + "\n" +
    "Rules: the application will compare reconciled nutrient totals with daily targets; do not write numeric target comparisons in model prose. " +
    "If any detected item matches an allergy, intolerance, or disliked food, add an insight starting with 'Allergy alert:' or 'Avoid:'. " +
    "Do not recommend or praise a meal that conflicts with any allergy, intolerance, dietary restriction or dislike. " +
    "Never add excluded foods as protein suggestions. Keep detected ingredients separate from recommended foods. " +
    "Make dietaryPivot match the user's goal and saved food preferences. Base every insight on items actually visible in the photo."
  );
}

async function normalizeImageToJpeg(dataUrl: string): Promise<{
  jpegBuffer: Buffer;
  jpegBase64: string;
  jpegDataUrl: string;
}> {
  const match = dataUrl.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,([\s\S]+)$/);
  const base64Raw = match ? match[1] : dataUrl;
  const inputBuffer = Buffer.from(base64Raw, "base64");

  const jpegBuffer = await sharp(inputBuffer)
    .rotate()
    .resize(800, 800, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();

  const jpegBase64 = jpegBuffer.toString("base64");
  const jpegDataUrl = `data:image/jpeg;base64,${jpegBase64}`;
  return { jpegBuffer, jpegBase64, jpegDataUrl };
}

async function callGeminiVision(jpegBase64: string, apiKey: string, systemPrompt: string): Promise<string> {
  const deadline = Date.now() + 35000;
  const models = [...new Set([
    process.env.GEMINI_MODEL,
    "gemini-flash-lite-latest",
    "gemini-3-flash-preview",
    "gemini-flash-latest",
  ].filter(Boolean) as string[])];
  let lastErr: Error | null = null;

  for (const model of models) {
    const remaining = deadline - Date.now();
    if (remaining < 1000) break;
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(Math.min(12000, remaining)),
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: "Analyze this photo of food or ingredients carefully. If it is a cooked meal, name the dish. If it is an arrangement of raw ingredients, groceries, or whole foods (e.g. avocado, eggs, meat, fish, berries, veggies), identify it accurately as a Whole Foods & Ingredient Spread and list all the ingredients you see with realistic quantities and nutrition. Return ONLY the valid JSON report.",
                },
                { inlineData: { mimeType: "image/jpeg", data: jpegBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        lastErr = new Error(`Gemini model ${model} error (${res.status}): ${errText.slice(0, 150)}`);
        continue;
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text) return text;
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e));
    }
  }

  throw lastErr || new Error("Gemini Vision failed across candidate models");
}

async function callGroqVision(jpegDataUrl: string, apiKey: string, systemPrompt: string): Promise<string> {
  const model =
    process.env.GROQ_VISION_MODEL ||
    "meta-llama/llama-4-scout-17b-16e-instruct";

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Analyze this meal photo and return the nutrition report as JSON.",
            },
            { type: "image_url", image_url: { url: jpegDataUrl } },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Groq API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

async function callOpenRouterVision(jpegDataUrl: string, apiKey: string, systemPrompt: string): Promise<string> {
  const model =
    process.env.OPENROUTER_VISION_MODEL || "google/gemini-2.0-flash-exp:free";

  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Analyze this meal photo and return the nutrition report as JSON.",
            },
            { type: "image_url", image_url: { url: jpegDataUrl } },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OpenRouter API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

/**
 * Step 1 of Free Keyless Vision Pipeline:
 * Uses Microsoft Florence-2 Vision model hosted on HuggingFace Spaces to generate
 * a rich, accurate visual description of the uploaded image.
 */
async function captionImageWithFlorence2(jpegBuffer: Buffer): Promise<string> {
  const spaces = [
    {
      host: "https://prithivmlmods-florence-2-image-caption.hf.space",
      endpoint: "/describe_image",
      buildPayload: (fileData: unknown) => [fileData, "Florence-2-base"],
    },
    {
      host: "https://prithivmlmods-florence2-vision-models.hf.space",
      endpoint: "/run_florence2_inference",
      buildPayload: (fileData: unknown) => [
        "Florence-2-base",
        fileData,
        "<MORE_DETAILED_CAPTION>",
        1024,
        3,
      ],
    },
  ];

  let lastError: Error | null = null;

  for (const space of spaces) {
    try {
      const form = new FormData();
      form.append(
        "files",
        new Blob([new Uint8Array(jpegBuffer)], { type: "image/jpeg" }),
        "meal.jpg"
      );

      const upRes = await fetch(`${space.host}/gradio_api/upload`, {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(4000),
      });
      if (!upRes.ok) {
        throw new Error(`Upload to ${space.host} failed (${upRes.status})`);
      }

      const upFiles = await upRes.json();
      const uploadedPath = upFiles?.[0];
      if (!uploadedPath) {
        throw new Error(`No file path returned from ${space.host}`);
      }

      const fileData = {
        path: uploadedPath,
        url: `${space.host}/gradio_api/file=${uploadedPath}`,
        orig_name: "meal.jpg",
        size: jpegBuffer.length,
        mime_type: "image/jpeg",
        meta: { _type: "gradio.FileData" },
      };

      const callRes = await fetch(
        `${space.host}/gradio_api/call${space.endpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: space.buildPayload(fileData) }),
          signal: AbortSignal.timeout(4000),
        }
      );
      if (!callRes.ok) {
        throw new Error(`Call to ${space.endpoint} failed (${callRes.status})`);
      }

      const callJson = await callRes.json();
      if (!callJson?.event_id) {
        throw new Error(`Missing event_id from ${space.host}`);
      }

      const sseRes = await fetch(
        `${space.host}/gradio_api/call${space.endpoint}/${callJson.event_id}`,
        { signal: AbortSignal.timeout(4000) }
      );
      const sseText = await sseRes.text();

      for (const line of sseText.split("\n")) {
        if (line.startsWith("data: ")) {
          const payload = line.slice(6).trim();
          if (!payload || payload === "null") continue;
          const arr = JSON.parse(payload);
          if (Array.isArray(arr) && typeof arr[0] === "string" && arr[0].trim()) {
            return arr[0].trim();
          }
        }
      }
      throw new Error(`Empty caption from ${space.host}`);
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
      console.warn(`[scan-meal] Vision space ${space.host} failed:`, lastError.message);
    }
  }

  throw lastError || new Error("All free vision captioning endpoints failed");
}

const FOOD_KEYWORDS = [
  "food", "meal", "dish", "plate", "bowl", "salad", "soup", "chicken", "beef",
  "meat", "fish", "seafood", "shrimp", "prawn", "salmon", "tuna", "egg", "tofu",
  "paneer", "cheese", "milk", "yogurt", "curd", "rice", "biryani", "pulao",
  "khichuri", "bread", "toast", "roti", "chapati", "paratha", "naan", "pasta",
  "noodle", "spaghetti", "pizza", "burger", "sandwich", "wrap", "taco", "burrito",
  "fries", "potato", "sweet potato", "vegetable", "veggie", "greens", "lettuce",
  "spinach", "kale", "cabbage", "broccoli", "cauliflower", "carrot", "tomato",
  "cucumber", "onion", "garlic", "corn", "pea", "beans", "lentil", "dal", "daal",
  "chickpea", "chana", "curry", "bhuna", "masala", "stew", "gravy", "sauce",
  "fruit", "banana", "apple", "orange", "mango", "berry", "strawberry", "grape",
  "watermelon", "avocado", "lemon", "lime", "nut", "almond", "cashew", "walnut",
  "peanut", "seed", "pumpkin", "cake", "pastry", "cookie", "dessert", "ice cream",
  "chocolate", "pancake", "waffle", "oat", "porridge", "cereal", "coffee", "tea",
  "juice", "smoothie", "wine", "drink", "beverage", "steak", "pork", "lamb",
  "turkey", "duck", "sausage", "bacon", "sushi", "dumpling", "momo", "samosa",
];

const NON_FOOD_INDICATORS = [
  "screenshot", "webpage", "website", "homepage", "browser", "toolbar",
  "search bar", "menu bar", "text box", "dialog box", "button", "icon",
  "computer screen", "laptop", "smartphone", "source code", "diagram",
  "flowchart", "document", "invoice", "receipt",
];

function matchesWholeWord(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

function isCaptionFoodRelated(caption: string): boolean {
  const hasNonFoodIndicator = NON_FOOD_INDICATORS.some((kw) =>
    matchesWholeWord(caption, kw)
  );
  if (hasNonFoodIndicator) return false;
  return FOOD_KEYWORDS.some((kw) => matchesWholeWord(caption, kw));
}

/**
 * Step 2A of Free Keyless Vision Pipeline:
 * Converts the Florence-2 visual description into the structured nutrition JSON
 * using Pollinations free OpenAI reasoning model (gpt-oss-20b).
 */
async function analyzeCaptionWithFreeLLM(visualDescription: string, systemPrompt: string): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 1500));
    }
    const res = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai",
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Visual description of the photo:\n${visualDescription}\n\nReturn ONLY the valid JSON nutrition report object.`,
          },
        ],
      }),
    });

    if (res.status === 429 || res.status === 402) {
      continue;
    }
    if (!res.ok) {
      throw new Error(`Pollinations LLM returned status ${res.status}`);
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (content && typeof content === "string") {
      return content;
    }
  }
  throw new Error("Free text LLM rate-limited");
}


function parseMealJson(rawContent: string): Partial<MealAnalysisResult> | null {
  let jsonStr = rawContent.trim();
  const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) {
    jsonStr = fenceMatch[1].trim();
  }
  const firstBrace = jsonStr.indexOf("{");
  const lastBrace = jsonStr.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1) {
    jsonStr = jsonStr.slice(firstBrace, lastBrace + 1);
  }
  try {
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  const limited = await aiRateLimit(req, auth.userId, "scan-meal", { perUser: 20, perIp: 60 });
  if (limited) return limited;

  try {
    const body = await req.json();
    if ([body.healthGoal, body.metabolicCondition].some(value => value != null && typeof value !== "string")) {
      return NextResponse.json({ success: false, error: "Health goal and metabolic condition must be text." }, { status: 400 });
    }
    // Identity comes from the session. Any userId in the body is ignored.
    const { image } = body as {
      image?: string;
      apiKey?: string;
      provider?: "gemini" | "groq" | "openrouter";
    };

    if (!image || typeof image !== "string") {
      return NextResponse.json(
        { error: "Image data is required (base64 data URL)." },
        { status: 400 }
      );
    }

    if (!image.startsWith("data:image/")) {
      return NextResponse.json(
        { error: "Image must be a base64 data URL." },
        { status: 400 }
      );
    }

    const parsedProfile = body.profile == null ? null : profileSchema.safeParse(body.profile);
    if (parsedProfile && !parsedProfile.success) {
      return NextResponse.json({ success: false, error: "Complete a valid profile before requesting a personalized scan." }, { status: 400 });
    }
    const profile = parsedProfile?.success ? profilePayload(parsedProfile.data) : null;

    // Saved preferences are required before image processing or any provider request.
    const userCtx = await loadUserContext(auth.userId, profile);
    assertSupportedNutritionRequest({
      preferences: userCtx,
      healthGoal: body.healthGoal,
      metabolicCondition: body.metabolicCondition,
    });
    // Normalize any image format (AVIF, WebP, PNG, JPEG, etc.) to standard JPEG.
    const { jpegBase64 } = await normalizeImageToJpeg(image);
    const systemPrompt = buildSystemPrompt(describeUserContext(userCtx));

    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      return NextResponse.json({ success: false, error: "Food scanning is temporarily unavailable. Please try again later." }, { status: 503 });
    }
    let rawContent: string;
    const usedProvider = "gemini";
    try {
      rawContent = await callGeminiVision(jpegBase64, geminiKey, systemPrompt);
    } catch {
      return NextResponse.json({ success: false, error: "Gemini could not complete this scan. Please try again shortly." }, { status: 503 });
    }

    const parsed = parseMealJson(rawContent);
    if (!parsed) {
      return NextResponse.json(
        { success: false, error: "Could not parse meal nutrition response. Please try again." },
        { status: 500 }
      );
    }

    const mealName = typeof parsed.mealName === "string" && parsed.mealName.trim() ? parsed.mealName.trim() : "Unknown";
    const reportedConfidence = finiteNutrient(parsed.confidence);
    const confidenceKnown = reportedConfidence !== null && reportedConfidence <= 1;
    const confidence = confidenceKnown ? reportedConfidence : 0;

    // Check if the image is not food
    if (
      mealName.toLowerCase() === "unknown" ||
      mealName.toLowerCase() === "not food"
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            parsed.insights?.[0] ||
            `We could not detect any food in this image. Please upload a clear photo of a meal.`,
        },
        { status: 422 }
      );
    }

    const isMenu = parsed.isMenu === true || mealName.toLowerCase().startsWith("menu:");

    const dietaryPivot = parsed.dietaryPivot && typeof parsed.dietaryPivot === "object"
      ? {
          orderSwap: typeof parsed.dietaryPivot.orderSwap === "string" ? parsed.dietaryPivot.orderSwap.trim() : undefined,
          marketStaples: Array.isArray(parsed.dietaryPivot.marketStaples)
            ? parsed.dietaryPivot.marketStaples.filter((name): name is string => typeof name === "string")
            : [],
        }
      : undefined;

    const inputIngredients: NutritionIngredientInput[] = Array.isArray(parsed.ingredients)
      ? parsed.ingredients.map(ingredient => {
          const record = ingredient && typeof ingredient === "object" ? ingredient : {};
          return {
            ...record,
            name: "name" in record && typeof record.name === "string" && record.name.trim() ? record.name.trim() : "Unidentified ingredient",
            quantity: "quantity" in record && typeof record.quantity === "string" ? record.quantity : "Unknown portion",
          };
        }) : [];
    const ingredientNames = inputIngredients.map(ingredient => ingredient.name);
    const sourcedNutrition = isMenu ? [] : await enrichIngredients(inputIngredients.map(ingredientNutritionQuery));
    const nutritionCalculation = reconcileMealNutrition({
      ingredients: inputIngredients,
      modelTotals: { kcal: parsed.totalCalories, protein: parsed.protein, carbs: parsed.carbs, fat: parsed.fat, fiber: parsed.fiber, sugar: parsed.sugar },
      sourced: sourcedNutrition,
      isMenu,
    });
    const nutrientTotals = nutritionCalculation.nutrients;
    // Legacy numeric keys are kept for API compatibility. A zero placeholder is never evidence:
    // the calculation metadata carries null, and consumers must check canLog / nutrient.value.
    const result: MealAnalysisResult = {
      mealName,
      portionSize: typeof parsed.portionSize === "string" && parsed.portionSize.trim() ? parsed.portionSize.trim() : "Unknown portion",
      confidence,
      confidenceStatus: confidenceKnown ? "reported" : "unknown",
      totalCalories: nutrientTotals.kcal.value ?? 0,
      protein: nutrientTotals.protein.value ?? 0,
      carbs: nutrientTotals.carbs.value ?? 0,
      fat: nutrientTotals.fat.value ?? 0,
      fiber: nutrientTotals.fiber.value ?? 0,
      sugar: nutrientTotals.sugar.value ?? 0,
      isMenu,
      glycemicImpact: null,
      assessmentAvailability: unavailableMealAssessment(),
      nutritionCalculation,
      dietaryPivot,
      ingredients: inputIngredients.map((ingredient, index) => ({
        name: ingredient.name,
        quantity: ingredient.quantity ?? "Unknown portion",
        calories: nutritionCalculation.ingredients[index].nutrients.kcal.value ?? 0,
        calorieStatus: nutritionCalculation.ingredients[index].nutrients.kcal.basis,
        estimatedGrams: nutritionCalculation.ingredients[index].massGrams,
        foodState: nutritionCalculation.ingredients[index].foodState,
      })),
      insights: Array.isArray(parsed.insights)
        ? parsed.insights.filter((insight): insight is string => typeof insight === "string")
        : [],
      provider: usedProvider,
    };

    // Personalization uses the reconciled, nullable values, never the compatibility placeholders.
    const personalization = personalizeMeal(
      {
        totalCalories: nutrientTotals.kcal.value,
        protein: nutrientTotals.protein.value,
        sugar: nutrientTotals.sugar.value,
        // The meal name can reveal an excluded food missing from the ingredient array.
        ingredientNames: [result.mealName, ...ingredientNames],
        sourced: sourcedNutrition,
      },
      userCtx
    );
    const safeAdvice = filterGeneratedMealAdvice(result, userCtx, personalization);
    // Model prose was generated before reconciliation. Quantitative claims cannot be retained
    // as if they described the database-derived totals; current comparisons come from above.
    const numericNutritionClaim = /\d+(?:\.\d+)?\s*(?:kcal|calories?|grams?|g\b|%|percent)/i;
    const reconciledInsights = safeAdvice.insights.filter(text => !numericNutritionClaim.test(text));
    const safeOrderSwap = safeAdvice.dietaryPivot?.orderSwap;
    const quantifiedSwap = Boolean(safeOrderSwap && numericNutritionClaim.test(safeOrderSwap));
    const validatedPivot = safeAdvice.dietaryPivot ? { ...safeAdvice.dietaryPivot, orderSwap: quantifiedSwap ? undefined : safeOrderSwap } : undefined;

    return NextResponse.json({
      success: true,
      result: {
        ...result,
        dietaryPivot: validatedPivot,
        insights: [
          ...personalization.notes,
          ...reconciledInsights,
          ...(safeAdvice.suppressed || quantifiedSwap || reconciledInsights.length !== safeAdvice.insights.length ? ["Some generated advice was withheld because it could not be validated against your saved food preferences, the current nutrition totals, or the supported nutrition guidance."] : []),
        ],
        personalization,
        sourcedNutrition,
      },
    });
  } catch (err) {
    if (err instanceof PreferencesUnavailableError) {
      return NextResponse.json({ success: false, error: err.message, code: err.code }, { status: err.status });
    }
    if (err instanceof UnsupportedNutritionCapabilityError) {
      return NextResponse.json({ success: false, ...nutritionCapabilityErrorPayload(err) }, { status: err.status });
    }
    console.error("[scan-meal] error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      {
        success: false,
        error: `We couldn't analyze your image. ${message}`,
      },
      { status: 500 }
    );
  }
}

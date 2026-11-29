import { vi } from "vitest";

type PromptFood = { id: string; unit: string };

/**
 * Reproducible model boundary for planner integration tests. Only the Gemini
 * response is faked: profile targets, catalog exclusions, stock, pricing and
 * basket optimization all run through the production implementation.
 */
export function installPlannerGeminiFixture() {
  vi.stubEnv("GEMINI_API_KEY", "unit-test-gemini-key");
  vi.stubEnv("GEMINI_MODEL", "unit-test-planner-model");
  const preferredIds = [
    "rice_miniket", "dal_masoor", "eggs_farm_dozen", "fish_rui_medium",
    "chicken_broiler", "veg_palong_shak", "fruit_banana_shobri",
  ];
  const request = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (!String(url).startsWith("https://generativelanguage.googleapis.com/")) {
      throw new Error(`Unexpected network request in planner test: ${String(url)}`);
    }
    const envelope = JSON.parse(String(init?.body));
    const prompt = JSON.parse(envelope.contents[0].parts[0].text) as { days: number; catalog: PromptFood[] };
    const allowed = new Map(prompt.catalog.map(food => [food.id, food]));
    const selected = preferredIds.map(id => allowed.get(id)).filter((food): food is PromptFood => Boolean(food));
    const foods = selected.length ? selected : prompt.catalog.slice(0, 1);
    const items = foods.map(food => ({
      foodId: food.id,
      quantity: food.unit === "pcs" || food.unit === "bunch" ? Math.max(1, Math.round(prompt.days)) : Math.max(0.1, Math.round(prompt.days * 0.1 * 10) / 10),
      reasonEn: "A permitted ingredient in the deterministic test proposal.",
      reasonBn: "পরীক্ষার তালিকায় অনুমোদিত উপকরণ।",
    }));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] }), { status: 200 });
  });
  vi.stubGlobal("fetch", request);
  return request;
}

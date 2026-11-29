import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";

vi.mock("@/lib/db", () => ({ db: { userFoodPreference: { findUnique: async () => null } } }));
vi.mock("@/lib/auth/require-user", () => ({ requireUser: async () => ({ userId: "demo-owner" }) }));
vi.mock("@/lib/auth/rate-limit", () => ({ aiRateLimit: async () => null }));
vi.mock("@/lib/services/free-vision", () => ({ recognizeFoodsScored: vi.fn() }));
vi.mock("@/lib/services/nutrition-sources", () => ({ enrichIngredients: async () => [] }));

import { loadScannerSample, SCANNER_SAMPLES } from "@/lib/scanner-image-input";
import { POST } from "@/app/api/scan-meal/route";

const request = (image: string) => new NextRequest("http://localhost/api/scan-meal", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }),
});
const prepareSample = () => loadScannerSample(SCANNER_SAMPLES[0].id, undefined,
  vi.fn<typeof fetch>().mockResolvedValue(new Response(readFileSync("public/scanner-samples/mixed-food-bowl.jpg"), { headers: { "Content-Type": "image/jpeg" } })),
);
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("demo input uses the normal scan boundary", () => {
  it("normalizes the bundled sample and submits actual image bytes to the configured vision provider", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    const generated = {
      mealName: "New analysis of a mixed bowl", portionSize: "one bowl", confidence: 0.71,
      totalCalories: 500, protein: 25, carbs: 50, fat: 12, fiber: 6, sugar: 4,
      ingredients: [{ name: "cucumber", quantity: "50g", calories: 8 }],
      insights: ["Confirm the ingredient identities and portion sizes."],
    };
    const network = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(generated) }] } }] })));
    vi.stubGlobal("fetch", network);
    const photo = await prepareSample();
    const response = await POST(request(photo.dataUrl));
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.result.mealName).toBe(generated.mealName);
    expect(data.result.confidence).toBe(generated.confidence);
    expect(network).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(network.mock.calls[0][1]?.body));
    const image = body.contents[0].parts.find((part: { inlineData?: unknown }) => part.inlineData).inlineData;
    expect(image.mimeType).toBe("image/jpeg");
    expect(await sharp(Buffer.from(image.data, "base64")).metadata()).toMatchObject({ format: "jpeg", width: 600, height: 600 });
  });

  it.each(["https://example.com/meal.jpg", "/scanner-samples/mixed-food-bowl.jpg"])("continues rejecting URL input at the scan endpoint (%s)", async url => {
    const network = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", network);
    const response = await POST(request(url));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("base64 data URL");
    expect(network).not.toHaveBeenCalled();
  });

  it("keeps missing-provider errors visible instead of fabricating a sample result", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const network = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", network);
    const photo = await prepareSample();
    const response = await POST(request(photo.dataUrl));
    const data = await response.json();
    expect(response.status).toBe(503);
    expect(data.success).toBe(false);
    expect(data.result).toBeUndefined();
    expect(network).not.toHaveBeenCalled();
  });
});

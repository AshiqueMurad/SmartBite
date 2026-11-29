import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_FOOD_DIARY, type FoodItem } from "../src/lib/sample-data";

const view = vi.hoisted(() => ({
  lang: "en" as "en" | "bn",
  state: { foodDiary: [] as FoodItem[], targets: null, user: null, setView: vi.fn(), removeFood: vi.fn() },
}));
vi.mock("@/store/useAppStore", () => ({ useAppStore: (select: (state: typeof view.state) => unknown) => select(view.state) }));
vi.mock("@/components/providers/AppProvider", () => ({
  useI18n: () => ({ lang: view.lang, t: (key: string) => key === "common.grams" ? "g" : key }),
}));
vi.mock("@/components/dashboard/AppShell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { FoodDiaryScreen } from "../src/components/fooddiary/FoodDiaryScreen";

const food = (id: string, fiber: number | null, loggedOn = "2026-11-29"): FoodItem => ({
  ...SAMPLE_FOOD_DIARY[0], id, fiber, loggedOn,
});
const markup = () => renderToStaticMarkup(<FoodDiaryScreen />);
const fiberProgress = (html: string) => /role="progressbar" aria-label="Fiber"/.test(html);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
  view.lang = "en";
  view.state.foodDiary = [];
});
afterEach(() => vi.useRealTimers());

describe("diary fibre data completeness", () => {
  it("labels a mixed day as partial and does not show complete fibre progress", () => {
    view.state.foodDiary = [food("known", 6), food("unknown", null)];
    const html = markup();
    expect(html).toContain("Partial: 6 g known");
    expect(html).toContain("Fiber is unknown for 1 of 2 logged meals");
    expect(html).toContain("The daily total is incomplete");
    expect(fiberProgress(html)).toBe(false);
    expect(html).toContain('aria-label="dash.protein.title"');
  });

  it("shows unknown when no logged meal has fibre data", () => {
    view.state.foodDiary = [food("unknown", null)];
    const html = markup();
    expect(html).toContain(">Unknown</span>");
    expect(html).toContain("Fiber is unknown for 1 of 1 logged meals");
    expect(html).not.toContain("0/30g");
    expect(fiberProgress(html)).toBe(false);
  });

  it("keeps genuine numeric zero distinct from unknown", () => {
    view.state.foodDiary = [food("zero", 0)];
    const html = markup();
    expect(html).toContain("0/30g");
    expect(html).not.toContain("total is incomplete");
    expect(fiberProgress(html)).toBe(true);
  });

  it("retains numeric progress for existing complete historical values", () => {
    view.state.foodDiary = [food("first", 6), food("second", 3)];
    const html = markup();
    expect(html).toContain("9/30g");
    expect(html).not.toContain("Partial:");
    expect(html).toContain('aria-label="Fiber" aria-valuenow="30"');
  });

  it("does not let a different day's unknown fibre make today incomplete", () => {
    view.state.foodDiary = [food("today", 6), food("yesterday", null, "2026-11-28")];
    const html = markup();
    expect(html).toContain("6/30g");
    expect(html).not.toContain("total is incomplete");
    expect(fiberProgress(html)).toBe(true);
  });

  it("labels partial data in Bangla too", () => {
    view.lang = "bn";
    view.state.foodDiary = [food("known", 0), food("unknown", null)];
    const html = markup();
    expect(html).toContain("আংশিক: 0 গ্রাম জানা আছে");
    expect(html).toContain("দিনের মোট পরিমাণ অসম্পূর্ণ");
  });
});

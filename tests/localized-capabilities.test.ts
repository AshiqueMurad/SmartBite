import { describe, expect, it } from "vitest";
import { assertSupportedNutritionRequest, getUnsupportedNutritionCapabilities } from "@/lib/services/nutrition-capabilities";

describe("capability limits survive Bangla and common Banglish requirements", () => {
  it.each([
    ["ডায়াবেটিস", "glycemic_management"],
    ["ডায়াবেটিস", "glycemic_management"],
    ["ডায়াবেটিক", "glycemic_management"],
    ["diabetis", "glycemic_management"],
    ["ডায়াবেটিসের ডায়েট", "glycemic_management"],
    ["ডায়াবেটিস উপযোগী", "glycemic_management"],
    ["কম জিআই", "glycemic_management"],
    ["রক্তে শর্করা নিয়ন্ত্রণ", "glycemic_management"],
    ["kom lobon", "sodium_limits"],
    ["লবণ কম", "sodium_limits"],
    ["কম সোডিয়াম", "sodium_limits"],
    ["roktochap niyontron", "sodium_limits"],
    ["মুক্ত শর্করার সীমা", "free_sugar_limits"],
    ["যোগ করা চিনির সীমা", "free_sugar_limits"],
    ["মুক্ত চিনির সীমা", "free_sugar_limits"],
    ["চিনিমুক্ত", "free_sugar_limits"],
    ["লবণহীন", "sodium_limits"],
    ["৫০ mg sodium", "sodium_limits"],
    ["চিনি ছাড়া", "free_sugar_limits"],
    ["chini chara", "free_sugar_limits"],
    ["লো ফডম্যাপ", "fodmap"],
  ])("retains the unsupported boundary for %s", (restriction, capability) => {
    const request = { preferences: { dietaryRestrictions: [restriction] } };
    expect(getUnsupportedNutritionCapabilities(request).map(item => item.id)).toContain(capability);
    expect(() => assertSupportedNutritionRequest(request)).toThrow();
  });

  it.each(["ডায়াবেটিস", "diabetis", "ডায়াবেটিসের ডায়েট", "রক্তচাপ নিয়ন্ত্রণ", "kom lobon"])("checks healthGoal and metabolicCondition consistently for %s", value => {
    expect(getUnsupportedNutritionCapabilities({ healthGoal: value }).length).toBeGreaterThan(0);
    expect(getUnsupportedNutritionCapabilities({ metabolicCondition: value }).length).toBeGreaterThan(0);
  });

  it.each(["চিনি কম খেতে চাই", "মিষ্টি পানীয় কম", "chini kom", "শাকসবজি বাড়াতে চাই", "মসুর ডাল", "নিরামিষ", "ভেগান", "হালাল"])("keeps ordinary food preferences and qualitative advice available: %s", text => {
    expect(getUnsupportedNutritionCapabilities({ healthGoal: text })).toEqual([]);
  });
});

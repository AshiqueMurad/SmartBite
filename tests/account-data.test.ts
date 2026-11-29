import {describe,it,expect} from "vitest";
import {emptyAccountData,mergeAccountData,accountDataSchema} from "../src/lib/account-data";
import {dailyTotals,recentMeals} from "../src/lib/dashboard-metrics";
import {SAMPLE_FOOD_DIARY} from "../src/lib/sample-data";

const meal=(id:string,loggedOn:string,time="12:00")=>({...SAMPLE_FOOD_DIARY[0],id,loggedOn,time});
describe("daily dashboard",()=>{
 it("excludes yesterday and future entries",()=>{
  expect(dailyTotals([meal("a","2026-11-27"),meal("b","2026-11-28"),meal("c","2026-11-29")],new Date(2026,10,28)).calories).toBe(420);
 });
 it("rolls totals over at midnight",()=>{
  expect(dailyTotals([meal("a","2026-11-28")],new Date(2026,10,29)).calories).toBe(0);
 });
 it("sorts recent meals by date and time without mutating the diary",()=>{
  const rows=[meal("a","2026-11-27"),meal("b","2026-11-28","08:00"),meal("c","2026-11-28","13:00")];
  expect(recentMeals(rows).map(x=>x.id)).toEqual(["c","b","a"]);
  expect(rows[0].id).toBe("a");
 });
});
describe("cross-device merging",()=>{
 it("preserves independent additions",()=>{
  const base=emptyAccountData();
  const local={...base,foodDiary:[meal("a","2026-11-28")]};
  const remote={...base,foodDiary:[meal("b","2026-11-28")]};
  expect(mergeAccountData(base,local,remote).foodDiary.map(x=>x.id)).toEqual(["b","a"]);
 });
 it("does not resurrect remotely deleted meals when local data is unchanged",()=>{
  const base={...emptyAccountData(),foodDiary:[meal("a","2026-11-28")]};
  expect(mergeAccountData(base,base,emptyAccountData()).foodDiary).toEqual([]);
 });
 it("applies local deletion without removing new remote entries",()=>{
  const base={...emptyAccountData(),foodDiary:[meal("a","2026-11-28")]};
  const remote={...base,foodDiary:[...base.foodDiary,meal("b","2026-11-28")]};
  expect(mergeAccountData(base,emptyAccountData(),remote).foodDiary.map(x=>x.id)).toEqual(["b"]);
 });
 it("merges profile fields changed on different devices",()=>{
  const profile={age:25,height:170,currentWeight:70,goalWeight:65,gender:"male" as const,activityLevel:"moderate" as const,goal:"lose" as const};
  const base={...emptyAccountData(),onboardingProfile:profile};
  const result=mergeAccountData(base,{...base,onboardingProfile:{...profile,currentWeight:68}},{...base,onboardingProfile:{...profile,age:26}});
  expect(result.onboardingProfile).toMatchObject({currentWeight:68,age:26});
 });
 it("rejects malformed nutritional data before saving",()=>{
  const data={...emptyAccountData(),foodDiary:[{...meal("a","2026-11-28"),calories:-5}]};
  expect(accountDataSchema.safeParse(data).success).toBe(false);
 });
});

describe("unknown diary nutrients", () => {
 it("round-trips unknown values separately from numeric historical values and genuine zero", () => {
  const unknown = {
   ...meal("unknown", "2026-11-28"), fiber: null, sugar: null,
   ingredients: [{ name: "Unresolved ingredient", nameBn: "", quantity: "estimated portion", calories: null }],
  };
  const zero = {
   ...meal("zero", "2026-11-28"), fiber: 0, sugar: 0,
   ingredients: [{ name: "Water", nameBn: "", quantity: "1 glass", calories: 0 }],
  };
  const historical = meal("historical", "2026-11-28");
  const data = { ...emptyAccountData(), foodDiary: [unknown, zero, historical] };
  const restored = accountDataSchema.parse(JSON.parse(JSON.stringify(data)));
  expect(restored.foodDiary).toEqual([unknown, zero, historical]);
 });

 it("preserves unknown values through independent device changes", () => {
  const historical = meal("historical", "2026-11-28");
  const unknown = { ...meal("unknown", "2026-11-28"), fiber: null, sugar: null };
  const base = { ...emptyAccountData(), foodDiary: [historical] };
  const result = mergeAccountData(base, { ...base, foodDiary: [...base.foodDiary, unknown] }, {
   ...base, foodDiary: [{ ...historical, sugar: 0 }],
  });
  expect(result.foodDiary).toEqual([{ ...historical, sugar: 0 }, unknown]);
 });

 it.each(["calories", "protein", "carbs", "fat"])("still requires numeric core %s", nutrient => {
  const data = { ...emptyAccountData(), foodDiary: [{ ...meal("a", "2026-11-28"), [nutrient]: null }] };
  expect(accountDataSchema.safeParse(data).success).toBe(false);
 });

 it.each(["fiber", "sugar"])("does not accept negative %s as unknown", nutrient => {
  const data = { ...emptyAccountData(), foodDiary: [{ ...meal("a", "2026-11-28"), [nutrient]: -1 }] };
  expect(accountDataSchema.safeParse(data).success).toBe(false);
 });

 it("does not accept negative ingredient calories as unknown", () => {
  const data = { ...emptyAccountData(), foodDiary: [{ ...meal("a", "2026-11-28"), ingredients: [
   { name: "Ingredient", nameBn: "", quantity: "100 g", calories: -1 },
  ] }] };
  expect(accountDataSchema.safeParse(data).success).toBe(false);
 });
});

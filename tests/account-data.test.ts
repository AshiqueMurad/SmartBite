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

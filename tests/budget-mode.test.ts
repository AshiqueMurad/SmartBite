import { describe, it, expect } from "vitest";
import { BANGLADESH_FOOD_CATALOG } from "../src/lib/services/bangladesh-food-db";
import { evaluateBasket, isBetter, optimizeBasket, type OptimizerConstraints } from "../src/lib/services/basket-optimizer";
const rice = BANGLADESH_FOOD_CATALOG.find(f=>f.id==="rice_miniket")!;
const lines = [{food:rice,quantity:2,locked:false}];
const base: OptimizerConstraints = {days:7,targetDailyCalories:1000,targetDailyProtein:20,tolerance:.1,pool:[rice],coreGroups:[new Set([rice.id])],budgetLimitBdt:2200};
describe("budget modes",()=>{
 it("does not prefer cheaper baskets solely for cost in maximum-budget mode",()=>{
 const score=evaluateBasket(lines,{...base,minimizeCost:false});
 expect(isBetter({...score,totalCostBdt:score.totalCostBdt-20},score)).toBe(false);
 });
 it("still rewards lower cost in cheapest mode",()=>{
 const score=evaluateBasket(lines,{...base,minimizeCost:true});
 expect(isBetter({...score,totalCostBdt:score.totalCostBdt-20,costObjective:score.costObjective!-20},score)).toBe(true);
 });
 it("does not count a token weekly grain purchase as coverage",()=>{
 expect(evaluateBasket([{food:rice,quantity:.1,locked:false}],base).missingCoreGroups).toBe(1);
 });
 it("retains a feasible proposal rather than cutting it to the cheapest edge of tolerance",()=>{
 const actual=evaluateBasket(lines,base);
 const c={...base,targetDailyCalories:actual.dailyCalories,targetDailyProtein:actual.dailyProtein,minimizeCost:false,preferredIds:new Set([rice.id])};
 const result=optimizeBasket(lines,c);
 expect(result.lines[0].quantity).toBe(2);
 expect(result.score.budgetOverBdt).toBe(0);
 });
});

import { evaluateTargetsUnmet } from "../src/lib/services/ai-grocery";

describe("reported 2200 taka weekly basket",()=>{
 const find=(id:string)=>BANGLADESH_FOOD_CATALOG.find(f=>f.id===id)!;
 const basket=[["atta_whole_wheat",3],["eggs_farm_dozen",2],["dal_masoor",1.9],["veg_alu_potato",3],["veg_palong_shak",4],["pantry_onion_peyaj",1],["fruit_banana_shobri",1]].map(([id,q])=>({food:find(String(id)),quantity:Number(q),locked:false}));
 const pool=BANGLADESH_FOOD_CATALOG.filter(f=>["atta_whole_wheat","rice_miniket","eggs_farm_dozen","dal_masoor","veg_alu_potato","veg_palong_shak","pantry_onion_peyaj","fruit_banana_shobri","chicken_broiler","oil_mustard","nuts_mixed"].includes(f.id));
 const c:OptimizerConstraints={days:7,targetDailyCalories:3055,targetDailyProtein:135,targetDailyCarbs:438,targetDailyFat:85,budgetLimitBdt:2200,tolerance:.1,pool,coreGroups:[new Set(["atta_whole_wheat","rice_miniket"]),new Set(["eggs_farm_dozen","chicken_broiler"]),new Set(["veg_palong_shak","veg_alu_potato"]),new Set(["fruit_banana_shobri"]),new Set(["oil_mustard","nuts_mixed"])],minimizeCost:false};
 it("rejects the low-fat screenshot as meeting targets",()=>{
  expect(evaluateTargetsUnmet({dailyCalories:2788,dailyProtein:136,dailyCarbs:552,dailyFat:13,targetCalories:3055,targetProtein:135,targetCarbs:438,targetFat:85,totalCostBdt:894,budgetLimitBdt:2200})?.reason).toContain("Daily fat");
 });
 it("balances the screenshot basket within budget with practical weekly portions",()=>{
  const result=optimizeBasket(basket,c);
  console.log("WEEKLY_REGRESSION",JSON.stringify({score:result.score,items:result.lines.map(l=>({id:l.food.id,quantity:l.quantity}))}));
  expect(result.score.budgetOverBdt).toBe(0);
  expect(result.score.targetViolation).toBeLessThan(.05);
  expect(result.score.dailyFat).toBeGreaterThanOrEqual(76.5);
  expect(result.score.dailyCarbs).toBeLessThanOrEqual(481.8);
  expect(result.score.tokenLines).toBe(0);
  expect(result.lines.find(l=>l.food.id==="fruit_banana_shobri")!.quantity).toBeGreaterThanOrEqual(4);
  expect(result.lines.find(l=>l.food.id==="dal_masoor")?.quantity ?? 0).toBeLessThanOrEqual(.9);
 });
});

describe("budget-responsive variety",()=>{
 const seed=()=>[["rice_miniket",2.5],["chicken_broiler",1.4],["dal_masoor",.5],["veg_palong_shak",3],["fruit_banana_shobri",7],["oil_mustard",.2]].map(([id,q])=>({food:BANGLADESH_FOOD_CATALOG.find(f=>f.id===id)!,quantity:Number(q),locked:false}));
 const pool=BANGLADESH_FOOD_CATALOG;
 it.each([800,2200,4000])("respects a %i BDT weekly ceiling and produces clean quantities",budget=>{
 const c:OptimizerConstraints={days:7,targetDailyCalories:3055,targetDailyProtein:135,targetDailyCarbs:438,targetDailyFat:85,budgetLimitBdt:budget,tolerance:.1,pool,coreGroups:[],minimizeCost:false,useBudgetForVariety:true};
 const r=optimizeBasket(seed(),c);
 console.log("BUDGET_MATRIX",JSON.stringify({budget,cost:r.score.totalCostBdt,violation:r.score.targetViolation,variety:r.score.varietyGap,items:r.lines.length}));
 expect(r.score.budgetOverBdt).toBe(0);
 for(const line of r.lines)expect(line.quantity).toBe(Number(line.quantity.toFixed(3)));
 if(budget>=2200){expect(r.score.targetViolation).toBeLessThan(.05);expect(r.score.totalCostBdt).toBeGreaterThanOrEqual(budget*.8);}
 },30000);
});

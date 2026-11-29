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

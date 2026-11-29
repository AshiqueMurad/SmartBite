import {describe,it,expect,vi,beforeEach} from "vitest";
import {NextRequest} from "next/server";
import {emptyAccountData} from "../src/lib/account-data";
import {SAMPLE_FOOD_DIARY} from "../src/lib/sample-data";
import {createSessionToken,SESSION_COOKIE} from "../src/lib/auth/session";
const db=vi.hoisted(()=>({
 user:{findUnique:vi.fn(),create:vi.fn()},
 accountData:{findUnique:vi.fn(),create:vi.fn(),updateMany:vi.fn()},
 rateLimitBucket:{upsert:vi.fn(),deleteMany:vi.fn()},
}));
vi.mock("@/lib/db",()=>({db}));
import {GET,PUT} from "../src/app/api/account-data/route";
import {POST as demo} from "../src/app/api/auth/demo/route";
beforeEach(()=>{
 vi.clearAllMocks();
 db.user.findUnique.mockResolvedValue({id:"user-a",email:"a@example.com"});
 db.accountData.findUnique.mockResolvedValue(null);
 db.accountData.create.mockResolvedValue({});
 db.accountData.updateMany.mockResolvedValue({count:1});
 db.rateLimitBucket.upsert.mockResolvedValue({count:1});
 db.rateLimitBucket.deleteMany.mockResolvedValue({});
 db.user.create.mockImplementation(async({data})=>({...data,id:data.email,createdAt:new Date()}));
});
function req(body?:unknown,cookie=true) {
 return new NextRequest("http://localhost/api/account-data",{
 method:body ? "PUT":"GET",headers:{"Content-Type":"application/json",...(cookie?{cookie:SESSION_COOKIE+"="+createSessionToken("user-a")}:{})},
 ...(body?{body:JSON.stringify(body)}:{}),
 });
}
describe("account storage",()=>{
 it("requires authentication",async()=>expect((await GET(req(undefined,false))).status).toBe(401));
 it("ignores spoofed ownership and stores under the session user",async()=>{
  const data=emptyAccountData();
  expect((await PUT(req({base:data,data,userId:"user-b"}))).status).toBe(200);
  expect(db.accountData.create.mock.calls[0][0].data.userId).toBe("user-a");
 });
 it("retries a revision conflict before saving",async()=>{
  db.accountData.findUnique.mockResolvedValue({data:emptyAccountData(),revision:1});
  db.accountData.updateMany.mockResolvedValueOnce({count:0}).mockResolvedValueOnce({count:1});
  const data=emptyAccountData();
  expect((await PUT(req({base:data,data}))).status).toBe(200);
  expect(db.accountData.updateMany).toHaveBeenCalledTimes(2);
 });
 it("rejects invalid profile values",async()=>{
  const data=emptyAccountData();
  expect((await PUT(req({base:data,data:{...data,onboardingProfile:{age:-1}}}))).status).toBe(400);
 });
 it("saves and returns unknown diary nutrients without converting them to zero", async () => {
  const base = emptyAccountData();
  const data = { ...base, foodDiary: [{
   ...SAMPLE_FOOD_DIARY[0], loggedOn: "2026-11-28", fiber: null, sugar: null,
   ingredients: [
    { name: "Unresolved ingredient", nameBn: "", quantity: "estimated", calories: null },
    { name: "Water", nameBn: "", quantity: "1 glass", calories: 0 },
   ],
  }] };
  const response = await PUT(req({base, data}));
  expect(response.status).toBe(200);
  expect((await response.json()).data).toEqual(data);
  expect(db.accountData.create.mock.calls[0][0].data.data).toEqual(data);
  db.accountData.findUnique.mockResolvedValue({ data, revision: 1 });
  expect((await (await GET(req())).json()).data).toEqual(data);
 });
 it("rejects legacy shared demo sessions",async()=>{
  db.user.findUnique.mockResolvedValue({id:"shared",email:"demo@smartbite.ai"});
  expect((await GET(req())).status).toBe(401);
 });
 it("creates different demo identities without reusable passwords",async()=>{
  const r=()=>new NextRequest("http://localhost/api/auth/demo",{method:"POST"});
  expect((await demo(r())).status).toBe(200);
  expect((await demo(r())).status).toBe(200);
  const calls=db.user.create.mock.calls;
  expect(calls[0][0].data.email).not.toBe(calls[1][0].data.email);
  expect(calls[0][0].data.passwordHash).toBeUndefined();
  expect(calls[0][0].data.isDemo).toBe(true);
 });
});

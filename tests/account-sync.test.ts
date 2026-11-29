import {describe,it,expect,vi,beforeEach,afterEach} from "vitest";
import {useAppStore,loadAccountData,syncAccountData} from "../src/store/useAppStore";
import {emptyAccountData} from "../src/lib/account-data";
import {SAMPLE_FOOD_DIARY} from "../src/lib/sample-data";
const user={id:"a",fullName:"A",email:"a@example.com",createdAt:new Date().toISOString()};
const response=(data:unknown)=>new Response(JSON.stringify({data}),{status:200});
beforeEach(()=>useAppStore.setState({
 user,isAuthed:true,lastUserId:"a",...emptyAccountData(),syncBase:null,syncReady:false,syncError:null,targets:null,
}));
afterEach(()=>vi.unstubAllGlobals());
describe("account sync and sign-out",()=>{
 it("loads saved data on a different device",async()=>{
  const saved={...emptyAccountData(),foodDiary:[{...SAMPLE_FOOD_DIARY[0],loggedOn:"2026-11-28"}]};
  const fetcher=vi.fn(async()=>response(saved));vi.stubGlobal("fetch",fetcher);
  await loadAccountData();
  expect(useAppStore.getState().foodDiary).toEqual(saved.foodDiary);
  expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it("syncs and reloads null nutrients separately from genuine zero", async () => {
  const unknown = { ...SAMPLE_FOOD_DIARY[0], id: "unknown", loggedOn: "2026-11-28", fiber: null, sugar: null,
   ingredients: [{ name: "Unresolved", nameBn: "", quantity: "estimated", calories: null }] };
  const zero = { ...SAMPLE_FOOD_DIARY[1], id: "zero", loggedOn: "2026-11-28", fiber: 0, sugar: 0,
   ingredients: [{ name: "Water", nameBn: "", quantity: "1 glass", calories: 0 }] };
  let serverData = emptyAccountData();
  vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init?: RequestInit) => {
   if (init?.method === "PUT") serverData = JSON.parse(String(init.body)).data;
   return response(serverData);
  }));
  useAppStore.setState({ syncReady: true, syncBase: emptyAccountData(), foodDiary: [unknown, zero] });
  await syncAccountData();
  expect(serverData.foodDiary).toEqual([unknown, zero]);
  useAppStore.setState({ foodDiary: [], syncReady: false, syncBase: null });
  await loadAccountData();
  expect(useAppStore.getState().foodDiary).toEqual([unknown, zero]);
  expect(useAppStore.getState().syncBase?.foodDiary).toEqual([unknown, zero]);
 });
 it("uploads existing browser data on first migration",async()=>{
  const food={...SAMPLE_FOOD_DIARY[0],loggedOn:"2026-11-28"};
  useAppStore.setState({foodDiary:[food]});
  const fetcher=vi.fn(async(_url:unknown,init?:RequestInit)=>
   init?.method==="PUT" ? response(JSON.parse(String(init.body)).data) : response(null));
  vi.stubGlobal("fetch",fetcher);
  await loadAccountData();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(useAppStore.getState().syncBase?.foodDiary).toEqual([food]);
 });
 it("retains edits and auth state when saving fails",async()=>{
  useAppStore.setState({syncReady:true,syncBase:emptyAccountData(),foodDiary:[{...SAMPLE_FOOD_DIARY[0],loggedOn:"2026-11-28"}]});
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("",{status:503})));
  await expect(useAppStore.getState().signOut()).rejects.toThrow("have not synced");
  expect(useAppStore.getState().isAuthed).toBe(true);
  expect(useAppStore.getState().foodDiary).toHaveLength(1);
 });
 it("does not claim logout when the logout endpoint fails",async()=>{
  useAppStore.setState({syncReady:true,syncBase:emptyAccountData()});
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("",{status:500})));
  await expect(useAppStore.getState().signOut()).rejects.toThrow("Could not sign out");
  expect(useAppStore.getState().isAuthed).toBe(true);
 });
 it("clears auth only after confirmed logout",async()=>{
  useAppStore.setState({syncReady:true,syncBase:emptyAccountData()});
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("{}",{status:200})));
  await useAppStore.getState().signOut();
  expect(useAppStore.getState().isAuthed).toBe(false);
 });
 it("keeps edits made while a save is in flight",async()=>{
  useAppStore.setState({syncReady:true,syncBase:emptyAccountData(),foodDiary:[{...SAMPLE_FOOD_DIARY[0],loggedOn:"2026-11-28"}]});
  let release:()=>void=()=>{};
  const gate=new Promise<void>(resolve=>{release=resolve;});
  let calls=0;
  vi.stubGlobal("fetch",vi.fn(async(_url,init)=>{
   const data=JSON.parse(String(init.body)).data;
   if(++calls===1) await gate;
   return response(data);
  }));
  const saving=syncAccountData();
  useAppStore.getState().addFood({...SAMPLE_FOOD_DIARY[1],loggedOn:"2026-11-28"});
  release();await saving;
  expect(calls).toBe(2);
  expect(useAppStore.getState().syncBase?.foodDiary).toHaveLength(2);
 });
});

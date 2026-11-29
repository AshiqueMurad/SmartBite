import {describe,it,expect} from "vitest";
import {accountDataSchema,emptyAccountData,mergeAccountData} from "../src/lib/account-data";
const photo="data:image/jpeg;base64,/9j/2Q==";
describe("profile pictures",()=>{
 it("accepts existing accounts without a photo field",()=>{
  const {profilePicture,...legacy}=emptyAccountData();
  expect(accountDataSchema.parse(legacy).profilePicture).toBeNull();
 });
 it("saves JPEG thumbnails",()=>expect(accountDataSchema.parse({...emptyAccountData(),profilePicture:photo}).profilePicture).toBe(photo));
 it("rejects scripts, SVGs and external URLs",()=>{
  for(const profilePicture of ["javascript:alert(1)","data:image/svg+xml;base64,AAAA","https://example.com/photo.jpg"])
   expect(accountDataSchema.safeParse({...emptyAccountData(),profilePicture}).success).toBe(false);
 });
 it("rejects oversized thumbnails",()=>expect(accountDataSchema.safeParse({...emptyAccountData(),profilePicture:"data:image/jpeg;base64,"+"A".repeat(150000)}).success).toBe(false));
 it("preserves a remote photo when another device edits weight",()=>{
  const base=emptyAccountData();
  expect(mergeAccountData(base,{...base,weightLog:[{date:"2026-11-29",kg:70}]},{...base,profilePicture:photo}).profilePicture).toBe(photo);
 });
 it("syncs removal without affecting other data",()=>{
  const base={...emptyAccountData(),profilePicture:photo};
  expect(mergeAccountData(base,{...base,profilePicture:null},{...base,weightLog:[{date:"2026-11-29",kg:70}]})).toMatchObject({profilePicture:null,weightLog:[{date:"2026-11-29",kg:70}]});
 });
});

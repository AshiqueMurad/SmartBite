import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/require-user";
import { accountDataSchema, emptyAccountData, mergeAccountData } from "@/lib/account-data";
import { z } from "zod";

export const runtime = "nodejs";
const requestSchema = z.object({ base: accountDataSchema, data: accountDataSchema });
export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  try {
    const row = await db.accountData.findUnique({where:{userId:auth.userId}});
    return NextResponse.json({data:row?.data ?? null},{headers:{"Cache-Control":"no-store"}});
  } catch {
    return NextResponse.json({error:"Could not load your saved data."},{status:503});
  }
}
export async function PUT(req: NextRequest) {
  const auth = await requireUser(req);
  if ("error" in auth) return auth.error;
  let parsed;
  try {
    const raw = await req.text();
    if (raw.length > 3000000) return NextResponse.json({error:"Saved data is too large."},{status:413});
    parsed = requestSchema.safeParse(JSON.parse(raw));
  } catch { return NextResponse.json({error:"Invalid saved data."},{status:400}); }
  if (!parsed.success) return NextResponse.json({error:"Invalid saved data."},{status:400});
  for (let attempt=0; attempt<5; attempt++) {
    try {
      const row = await db.accountData.findUnique({where:{userId:auth.userId}});
      const data = accountDataSchema.parse(mergeAccountData(parsed.data.base, parsed.data.data,
        row ? accountDataSchema.parse(row.data) : emptyAccountData()));
      if (!row) {
        await db.accountData.create({data:{userId:auth.userId,data}});
      } else {
        const changed = await db.accountData.updateMany({
          where:{userId:auth.userId,revision:row.revision},
          data:{data,revision:{increment:1}},
        });
        if (!changed.count) continue;
      }
      return NextResponse.json({data});
    } catch (error) {
      if ((error as {code?:string}).code === "P2002") continue;
      return NextResponse.json({error:"Could not save your data. Please retry."},{status:503});
    }
  }
  return NextResponse.json({error:"Your data changed on another device. Please retry."},{status:409});
}

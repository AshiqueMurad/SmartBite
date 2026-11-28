import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { db } from "@/lib/db";

/** Atomic, shared database counter. A fixed time bucket works across server instances. */
export async function rateLimited(key: string, max = 10, windowMs = 15 * 60 * 1000): Promise<boolean> {
  const now = Date.now();
  const window = Math.floor(now / windowMs);
  const digest = createHash("sha256").update(key).digest("hex");
  try {
    const hit = await db.rateLimitBucket.upsert({
      where: {key: `${digest}:${windowMs}:${window}`},
      create: {key:`${digest}:${windowMs}:${window}`,count:1,resetAt:new Date((window+1)*windowMs)},
      update: {count:{increment:1}},
    });
    // Opportunistic cleanup; failure never changes the counter decision.
    if (Math.random() < .01)
      await db.rateLimitBucket.deleteMany({where:{resetAt:{lt:new Date(now-86400000)}}}).catch(()=>{});
    return hit.count > max;
  } catch {
    // Fail closed: a database outage must not turn off AI quota protection.
    return true;
  }
}
export function clientKey(req: NextRequest): string {
  const parts = (req.headers.get("x-forwarded-for") ?? "").split(",").map(x=>x.trim()).filter(Boolean);
  return parts[parts.length-1] ?? "unknown";
}
export async function aiRateLimit(req: NextRequest,userId: string,scope: string,
  limits: {perUser:number;perIp:number;windowMs?:number} = {perUser:20,perIp:60}
): Promise<NextResponse | null> {
  const windowMs=limits.windowMs ?? 3600000;
  const [overUser,overIp]=await Promise.all([
    rateLimited(`ai:${scope}:user:${userId}`,limits.perUser,windowMs),
    rateLimited(`ai:${scope}:ip:${clientKey(req)}`,limits.perIp,windowMs),
  ]);
  return overUser || overIp ? NextResponse.json(
    {success:false,error:"Requests are temporarily limited. Please try again later."},
    {status:429,headers:{"Retry-After":String(Math.ceil(windowMs/1000))}}
  ) : null;
}

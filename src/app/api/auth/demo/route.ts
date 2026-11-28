import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { publicUser } from "@/lib/auth/user";
import { clientKey, rateLimited } from "@/lib/auth/rate-limit";
import { DEMO_PROFILE } from "@/lib/sample-data";

export const runtime = "nodejs";

// The demo account looks like it has been used for two weeks, so the Food Diary has history.
const DEMO_HISTORY_DAYS = 14;

/**
 * Starts a real session for the isolated demo account, creating the account on first use. No
 * password is needed. Set DEMO_ACCOUNT_ENABLED=false to turn this off (for example, in production).
 */
export async function POST(req: NextRequest) {
  if (process.env.DEMO_ACCOUNT_ENABLED === "false") {
    return NextResponse.json({ error: "The demo account is not available." }, { status: 404 });
  }
  if (await rateLimited(`demo:${clientKey(req)}`, 60)) {
    return NextResponse.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }

  try {
    const user = await db.user.create({
      data: {
        email: 'demo-' + randomUUID() + '@demo.smartbite.invalid',
        name: DEMO_PROFILE.fullName,
        isDemo: true,
        createdAt: new Date(Date.now() - DEMO_HISTORY_DAYS * 86400000),
      },
    });
    const res = NextResponse.json({ user: publicUser(user) });
    res.cookies.set(SESSION_COOKIE, createSessionToken(user.id), sessionCookieOptions());
    return res;
  } catch (err) {
    console.error("[auth/demo] error:", err);
    return NextResponse.json({ error: "Could not open the demo. Please try again." }, { status: 500 });
  }
}

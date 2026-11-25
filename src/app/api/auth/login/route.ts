import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  createSessionToken,
  isAuthConfigured,
  verifyPasswordConstantTime,
} from "@/lib/auth/session";
import { isRequestHttps } from "@/lib/time/market-hours";

const LoginBodySchema = z.object({
  password: z.string().min(1, "Please enter your password."),
});

const MAX_ATTEMPTS = 10;
const WINDOW_MS = 5 * 60 * 1000;
const attemptBuckets = new Map<string, { count: number; resetAt: number }>();

function getClientKey(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const firstIp = forwarded?.split(",")[0]?.trim();
  return firstIp || "local";
}

function checkRateLimit(clientKey: string, now: number): { allowed: boolean; retrySec?: number } {
  const bucket = attemptBuckets.get(clientKey);
  if (!bucket || now >= bucket.resetAt) {
    return { allowed: true };
  }
  if (bucket.count >= MAX_ATTEMPTS) {
    return {
      allowed: false,
      retrySec: Math.ceil((bucket.resetAt - now) / 1000),
    };
  }
  return { allowed: true };
}

function recordFailure(clientKey: string, now: number): void {
  const bucket = attemptBuckets.get(clientKey);
  if (!bucket || now >= bucket.resetAt) {
    attemptBuckets.set(clientKey, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    bucket.count += 1;
  }
}

export async function POST(req: NextRequest) {
  if (!isAuthConfigured()) {
    return NextResponse.json(
      {
        error:
          "Login is not configured yet. Set APP_PASSWORD and SESSION_SECRET (16+ chars) in .env.local and restart the server.",
      },
      { status: 503 }
    );
  }

  const now = Date.now();
  const clientKey = getClientKey(req);
  const limit = checkRateLimit(clientKey, now);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Too many login attempts. Please wait ${limit.retrySec} seconds and try again.` },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = LoginBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Please enter your password." },
      { status: 400 }
    );
  }

  const expected = process.env.APP_PASSWORD ?? "";
  const ok = await verifyPasswordConstantTime(parsed.data.password, expected);
  if (!ok) {
    recordFailure(clientKey, now);
    return NextResponse.json({ error: "Incorrect password. Please try again." }, { status: 401 });
  }

  attemptBuckets.delete(clientKey);
  const secret = process.env.SESSION_SECRET ?? "";
  const token = await createSessionToken(secret, now);

  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: isRequestHttps(req),
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });

  return response;
}

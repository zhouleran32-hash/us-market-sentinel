import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  DETAIL_MODE_COOKIE_NAME,
  THEME_COOKIE_NAME,
  TZ_COOKIE_NAME,
  getUiPreferences,
  saveUiPreferencesToDb,
} from "@/lib/preferences";
import { isRequestHttps } from "@/lib/time/market-hours";

const PreferencesPatchSchema = z.object({
  timezone: z.enum(["Asia/Hong_Kong", "America/New_York"]).optional(),
  theme: z.enum(["dark", "light"]).optional(),
  detailMode: z.enum(["simple", "detailed"]).optional(),
});

export async function PATCH(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = PreferencesPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid preference values." }, { status: 400 });
  }

  const current = await getUiPreferences();
  const nextPrefs = {
    timezone: parsed.data.timezone ?? current.timezone,
    theme: parsed.data.theme ?? current.theme,
    detailMode: parsed.data.detailMode ?? current.detailMode,
  };

  saveUiPreferencesToDb(nextPrefs);

  const response = NextResponse.json(nextPrefs);
  const secure = isRequestHttps(req);
  const oneYear = 60 * 60 * 24 * 365;

  response.cookies.set({
    name: TZ_COOKIE_NAME,
    value: nextPrefs.timezone,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: oneYear,
  });
  response.cookies.set({
    name: THEME_COOKIE_NAME,
    value: nextPrefs.theme,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: oneYear,
  });
  response.cookies.set({
    name: DETAIL_MODE_COOKIE_NAME,
    value: nextPrefs.detailMode,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: oneYear,
  });

  return response;
}

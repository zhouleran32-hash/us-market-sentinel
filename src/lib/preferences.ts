import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { settings } from "@/db/schema";
import { parseDisplayTimezone, type DisplayTimezone } from "@/lib/time/market-hours";

export type ThemeMode = "dark" | "light";
export type DetailMode = "simple" | "detailed";

export const TZ_COOKIE_NAME = "crcc_tz";
export const THEME_COOKIE_NAME = "crcc_theme";
export const DETAIL_MODE_COOKIE_NAME = "crcc_detail_mode";

const PREF_KEY = "ui_preferences";

export interface UiPreferences {
  timezone: DisplayTimezone;
  theme: ThemeMode;
  detailMode: DetailMode;
}

export function parseThemeMode(value: string | undefined): ThemeMode {
  return value === "light" ? "light" : "dark";
}

export function parseDetailMode(value: string | undefined): DetailMode {
  return value === "detailed" ? "detailed" : "simple";
}

export async function getUiPreferences(): Promise<UiPreferences> {
  const cookieStore = await cookies();
  const tzCookie = cookieStore.get(TZ_COOKIE_NAME)?.value;
  const themeCookie = cookieStore.get(THEME_COOKIE_NAME)?.value;
  const detailCookie = cookieStore.get(DETAIL_MODE_COOKIE_NAME)?.value;

  if (tzCookie || themeCookie || detailCookie) {
    return {
      timezone: parseDisplayTimezone(tzCookie),
      theme: parseThemeMode(themeCookie),
      detailMode: parseDetailMode(detailCookie),
    };
  }

  try {
    const db = getDb();
    const row = db.select().from(settings).where(eq(settings.key, PREF_KEY)).get();
    if (row) {
      const parsed = JSON.parse(row.valueJson) as Partial<UiPreferences>;
      return {
        timezone: parseDisplayTimezone(parsed.timezone),
        theme: parseThemeMode(parsed.theme),
        detailMode: parseDetailMode(parsed.detailMode),
      };
    }
  } catch {
    // Fall back safely to HKT + dark + simple mode if DB is not initialized yet.
  }

  return {
    timezone: "Asia/Hong_Kong",
    theme: "dark",
    detailMode: "simple",
  };
}

export function saveUiPreferencesToDb(prefs: UiPreferences): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.insert(settings)
    .values({
      key: PREF_KEY,
      valueJson: JSON.stringify(prefs),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        valueJson: JSON.stringify(prefs),
        updatedAt: now,
      },
    })
    .run();
}

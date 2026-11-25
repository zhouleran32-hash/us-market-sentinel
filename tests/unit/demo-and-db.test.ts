import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createDbConnection } from "@/db";
import { settings } from "@/db/schema";
import { getAppMode, loadDemoSnapshot } from "@/lib/mode";

describe("DEMO snapshot and Drizzle SQLite foundation", () => {
  it("loads and validates the bundled DEMO snapshot", () => {
    const snapshot = loadDemoSnapshot();
    expect(snapshot.mode).toBe("DEMO");
    expect(snapshot.phaseStatus.currentPhase).toBe(0);
    expect(snapshot.sampleTiles.length).toBeGreaterThan(0);
  });

  it("uses DEMO when forced and LIVE when APP_MODE is auto", () => {
    expect(getAppMode({ NODE_ENV: "test", APP_MODE: "demo", FRED_API_KEY: "abc" }).mode).toBe(
      "DEMO"
    );
    const liveNoFred = getAppMode({ NODE_ENV: "test" });
    expect(liveNoFred.mode).toBe("LIVE");
    expect(liveNoFred.hasFredKey).toBe(false);

    const liveWithFred = getAppMode({ NODE_ENV: "test", FRED_API_KEY: "test-key" });
    expect(liveWithFred.mode).toBe("LIVE");
    expect(liveWithFred.hasFredKey).toBe(true);
  });

  it("performs idempotent read/write round-trips in SQLite via Drizzle", () => {
    const { db, sqlite } = createDbConnection(":memory:");
    try {
      const payload = JSON.stringify({ timezone: "Asia/Hong_Kong", theme: "dark" });
      db.insert(settings)
        .values({
          key: "ui_preferences",
          valueJson: payload,
          updatedAt: "2026-11-25T12:00:00.000Z",
        })
        .onConflictDoUpdate({
          target: settings.key,
          set: { valueJson: payload, updatedAt: "2026-11-25T12:05:00.000Z" },
        })
        .run();

      const row = db.select().from(settings).where(eq(settings.key, "ui_preferences")).get();
      expect(row?.valueJson).toBe(payload);
    } finally {
      sqlite.close();
    }
  });
});

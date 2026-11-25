import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getNysePreOpenScheduleHkt, isInsideQuietHoursHkt } from "@/config/alerts";
import { createDbConnection } from "@/db";
import * as schema from "@/db/schema";
import {
  evaluateAndDispatchAlerts,
  fireTestAlertEvent,
  loadAlertsDashboardPayload,
  saveAlertChannelSettings,
} from "@/lib/alerts/engine";
import { deleteCustomCalendarEvent, loadCalendarDashboardPayload } from "@/lib/calendar/events";
import { loadPredictionDashboardPayload, resolveDuePredictions } from "@/lib/predictions/engine";

describe("Phase 7: Alerts, Briefings, Prediction Auto-Resolution & Calendar", () => {
  it("evaluates risk alert rules with cooldowns, respects quiet hours, and fires a test alert cleanly", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-mon-p7-"));
    const dbPath = path.join(tmpDir, "test.db");
    const { db, sqlite } = createDbConnection(dbPath);

    try {
      // Quiet hours helper handles overnight wrapping (23:00 -> 07:00 HKT)
      expect(isInsideQuietHoursHkt(1, 23, 7)).toBe(true);
      expect(isInsideQuietHoursHkt(23, 23, 7)).toBe(true);
      expect(isInsideQuietHoursHkt(14, 23, 7)).toBe(false);

      // DST-aware pre-open schedule check (summer EDT vs winter EST)
      const julySummer = getNysePreOpenScheduleHkt(new Date("2026-07-15T12:00:00Z"));
      const decWinter = getNysePreOpenScheduleHkt(new Date("2026-12-15T12:00:00Z"));
      expect(julySummer.isEdt).toBe(true);
      expect(julySummer.preOpenHktLabel).toContain("21:00 HKT");
      expect(decWinter.isEdt).toBe(false);
      expect(decWinter.preOpenHktLabel).toContain("22:00 HKT");

      saveAlertChannelSettings(
        {
          inAppEnabled: true,
          telegramEnabled: true,
          emailEnabled: true,
          quietHoursEnabled: false,
        },
        db
      );

      // Fire manual test alert
      const testEvt = await fireTestAlertEvent({ db, sqlite });
      expect(testEvt.isTest).toBe(true);
      expect(testEvt.deliveryStatus.in_app).toBe("delivered_in_app");

      // Trigger breached rules using explicit metric overrides (HY OAS 4.7%, VIX 31.2)
      const eval1 = await evaluateAndDispatchAlerts({
        db,
        sqlite,
        metricOverrides: {
          hy_oas_pct: 4.7,
          vix_level: 31.2,
          curve_inversion: -0.2,
        },
      });
      expect(eval1.firedCount).toBeGreaterThanOrEqual(4); // hy_400, hy_450, vix_25, vix_30

      // Re-evaluating immediately must be blocked by rule cooldowns
      const eval2 = await evaluateAndDispatchAlerts({
        db,
        sqlite,
        metricOverrides: {
          hy_oas_pct: 4.7,
          vix_level: 31.2,
        },
      });
      expect(eval2.firedCount).toBe(0);

      const dash = loadAlertsDashboardPayload({ db, sqlite });
      expect(dash.rules.length).toBeGreaterThanOrEqual(12);
      expect(dash.events.length).toBeGreaterThanOrEqual(5);
    } finally {
      sqlite.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("automatically resolves a past-due prediction against S&P 500 history and computes Brier score", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-mon-pred-"));
    const dbPath = path.join(tmpDir, "test.db");
    const { db, sqlite } = createDbConnection(dbPath);

    try {
      // Seed 180 trading days of SPX history in DEMO-independent DB fixture via real yahoo:^GSPC rows
      sqlite
        .prepare(
          "INSERT OR IGNORE INTO series (id, provider, external_id, name, category, unit, frequency, source_name, source_url, is_delayed, last_verified_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )
        .run(
          "yahoo:^GSPC",
          "yahoo",
          "^GSPC",
          "S&P 500",
          "Trend and Momentum",
          "pts",
          "daily",
          "Yahoo Finance",
          "https://finance.yahoo.com",
          1,
          "2026-01-01",
          "2026-01-01T00:00:00.000Z"
        );
      const startMs = Date.parse("2026-01-01T00:00:00Z");
      for (let i = 0; i < 180; i++) {
        const dt = new Date(startMs + i * 86_400_000).toISOString().slice(0, 10);
        // Drop -14% mid-way around day 20..35, then recover
        const drawdownFactor = i >= 15 && i <= 35 ? 0.85 : 1.02;
        const px = 5000 * drawdownFactor;
        sqlite
          .prepare(
            "INSERT INTO series_points (series_id, observed_at, value, raw_unit, fetched_at) VALUES (?, ?, ?, ?, ?)"
          )
          .run("yahoo:^GSPC", `${dt}T00:00:00.000Z`, px, "pts", "2026-01-01T00:00:00.000Z");
      }

      // Insert a past model prediction at day 5 (2026-01-06) expecting 60% chance of >=10% drop in 30d
      const pastDate = "2026-01-06";
      const spxAtEntry = 5100;
      db.insert(schema.predictionLog)
        .values({
          asOfDate: pastDate,
          loggedAtUtc: `${pastDate}T21:05:00.000Z`,
          compositeScore: 6.8,
          quantScore: 6.5,
          spxLevel: spxAtEntry,
          qqqLevel: 440,
          p10_1m: 60,
          p10_3m: 65,
          p20_3m: 18,
          p10_6m: 70,
          p20_12m: 25,
          scenarioProbabilitiesJson: JSON.stringify({ A: 20, B: 15, C: 47, D: 15, E: 3 }),
          status: "pending",
        })
        .run();

      // Insert a past personal journal forecast expecting 80% chance of >=10% drop in 30 days
      db.insert(schema.userPredictions)
        .values({
          createdAtUtc: `${pastDate}T21:10:00.000Z`,
          asOfDate: pastDate,
          horizonDays: 30,
          callType: "drawdown_10pct",
          predictedProbPct: 80,
          spxAtEntry,
          thesisNote: "Credit widening test prediction",
          status: "pending",
        })
        .run();

      const res = resolveDuePredictions({ db, sqlite });
      expect(res.resolvedModelCount).toBe(1);
      expect(res.resolvedUserCount).toBe(1);

      const payload = loadPredictionDashboardPayload({ db, sqlite });
      const resolvedModel = payload.entries.find((e) => e.asOfDate === pastDate);
      expect(resolvedModel).toBeDefined();
      expect(resolvedModel!.hit10_1m).toBe(true);
      expect(resolvedModel!.outcome1mMaxDdPct!).toBeLessThanOrEqual(-10);

      const resolvedUser = payload.userJournal[0]!;
      expect(resolvedUser.status).toBe("resolved");
      expect(resolvedUser.outcomeHit).toBe(true);
      // (0.80 - 1)^2 = 0.04
      expect(resolvedUser.brierScore).toBeCloseTo(0.04, 4);
      expect(payload.reliabilityBins.length).toBe(5);
    } finally {
      sqlite.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("merges FOMC, projected BLS/BEA macro releases, and custom SQLite calendar events", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "stock-mon-cal-"));
    const dbPath = path.join(tmpDir, "test.db");
    const { db, sqlite } = createDbConnection(dbPath);

    try {
      const inserted = db
        .insert(schema.calendarEvents)
        .values({
          title: "Custom Portfolio Expiry Check",
          eventDate: "2026-12-01",
          eventTimeHkt: "21:30",
          category: "custom",
          ticker: "SPY",
          impactLevel: "high",
          note: "Monthly hedge review",
          createdAtUtc: new Date().toISOString(),
        })
        .returning()
        .get();

      const cal = loadCalendarDashboardPayload({ db, nowDate: "2026-11-26" });
      expect(cal.events.some((e) => e.category === "fomc")).toBe(true);
      expect(cal.events.some((e) => e.category === "macro_release")).toBe(true);
      expect(cal.events.some((e) => e.title === "Custom Portfolio Expiry Check")).toBe(true);
      expect(cal.next7DaysEvents.length).toBeGreaterThanOrEqual(1);

      expect(deleteCustomCalendarEvent(inserted.id, db)).toBe(true);
    } finally {
      sqlite.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

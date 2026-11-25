import cron, { type ScheduledTask } from "node-cron";
import { getSqlite } from "@/db";
import { runIngestionSync } from "@/lib/ingestion/sync";
import { getUsMarketStatus } from "@/lib/time/market-hours";

declare global {
  var __crccSchedulerStarted: boolean | undefined;
  var __crccSchedulerTasks: ScheduledTask[] | undefined;
  var __crccLastMarketSyncMs: number | undefined;
}

export function isSchedulerRunning(): boolean {
  return Boolean(globalThis.__crccSchedulerStarted);
}

/**
 * Start in-process node-cron jobs matching SPEC.md 2.3 cadences.
 * Safe against Next.js hot-reloads via globalThis guard.
 */
export function startScheduler(): void {
  if (globalThis.__crccSchedulerStarted) return;
  if (process.env.APP_MODE?.trim().toLowerCase() === "demo") return;
  if (process.env.NODE_ENV === "test") return;

  globalThis.__crccSchedulerStarted = true;
  const tasks: ScheduledTask[] = [];

  // Every 3 minutes: sync market prices/yields during US market hours, hourly outside.
  tasks.push(
    cron.schedule("*/3 * * * *", async () => {
      const market = getUsMarketStatus();
      const nowMs = Date.now();
      const lastSync = globalThis.__crccLastMarketSyncMs ?? 0;
      const intervalMs = market.state === "open" ? 2.5 * 60 * 1000 : 55 * 60 * 1000;
      if (nowMs - lastSync < intervalMs) return;

      globalThis.__crccLastMarketSyncMs = nowMs;
      await runIngestionSync("yahoo", { marketLookbackDays: 30 }).catch(() => undefined);
    })
  );

  // FRED daily series every 2 hours on weekdays (Mon-Fri)
  tasks.push(
    cron.schedule("0 */2 * * 1-5", async () => {
      await runIngestionSync("fred").catch(() => undefined);
    })
  );

  // CBOE volatility CSVs & valuation datasets daily after US close (22:15 UTC = ~17:15 EST)
  tasks.push(
    cron.schedule("15 22 * * 1-5", async () => {
      await runIngestionSync("cboe").catch(() => undefined);
      await runIngestionSync("valuation").catch(() => undefined);
    })
  );

  globalThis.__crccSchedulerTasks = tasks;

  // On fresh server start, if DB has no points yet, kick off one initial non-blocking sync!
  try {
    const sqlite = getSqlite();
    const row = sqlite.prepare("SELECT COUNT(*) AS cnt FROM series_points").get() as
      { cnt: number } | undefined;
    if ((row?.cnt ?? 0) === 0) {
      void runIngestionSync("all", { marketLookbackDays: 365 }).catch(() => undefined);
    }
  } catch {
    // Ignore DB probe error during early startup.
  }
}

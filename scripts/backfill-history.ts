import fs from "node:fs";
import path from "node:path";
import { getDb, getSqlite, closeDb } from "@/db";
import { seedSeriesCatalog, upsertSeriesPayload } from "@/lib/ingestion/store";
import { runIngestionSync } from "@/lib/ingestion/sync";
import { fetchCboeAll } from "@/lib/providers/cboe";
import { fetchShillerSeries } from "@/lib/providers/shiller";
import { YahooMarketProvider } from "@/lib/providers/yahoo";
import { refreshPhase3HistoryAndCalibration } from "@/lib/risk/history-cache";
import {
  backfillRiskSnapshotsFromHistory,
  computeAndSaveRiskSnapshot,
  getRiskDashboardPayload,
} from "@/lib/risk/snapshots";
import {
  backfillScenarioHistorySnapshots,
  refreshPhase4ScenariosSnapshot,
} from "@/lib/scenarios/snapshots";
import { generateAndSaveDailyBriefing, runNewsIngestionPipeline } from "@/lib/news/pipeline";

function loadEnvLocal(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

async function main(): Promise<void> {
  loadEnvLocal();
  console.log("Starting Phase 1 historical backfill...");

  const db = getDb();
  const sqlite = getSqlite();
  seedSeriesCatalog(db, sqlite);

  // 1. Long-history Shiller dataset back to 1871
  const shillerRes = await fetchShillerSeries(0);
  let shillerCount = 0;
  for (const payload of shillerRes.payloads) {
    shillerCount += upsertSeriesPayload(payload, sqlite);
  }
  console.log(`Shiller 1871+ backfill: ${shillerCount} points`);

  // 2. S&P 500 (^GSPC) back to 1950 (~77 years) & QQQ (4+ years for 3Y downside beta)
  const yahoo = new YahooMarketProvider();
  const daysSince1950 = Math.ceil((Date.now() - Date.parse("1950-01-01T00:00:00Z")) / 86_400_000);
  const spxBatch = await yahoo.fetchWithAudit(["^GSPC"], daysSince1950);
  let spxCount = 0;
  for (const payload of spxBatch.payloads) {
    spxCount += upsertSeriesPayload(payload, sqlite);
  }
  const qqqBatch = await yahoo.fetchWithAudit(["QQQ", "SPY"], 1500);
  for (const payload of qqqBatch.payloads) {
    spxCount += upsertSeriesPayload(payload, sqlite);
  }
  console.log(`S&P 500 (^GSPC) 1950+ & QQQ/SPY 4y backfill: ${spxCount} points`);

  // 2b. Full CBOE VIX history back to 1990
  const cboeFull = await fetchCboeAll(0);
  let cboeCount = 0;
  for (const payload of cboeFull.payloads) {
    cboeCount += upsertSeriesPayload(payload, sqlite);
  }
  console.log(`CBOE 1990+ backfill: ${cboeCount} points`);

  // 3. Full multi-decade sync across Yahoo (2y), CBOE, SSGA, and FRED (80y back to 1946+)
  const outcomes = await runIngestionSync("all", {
    forceBypassCircuit: true,
    marketLookbackDays: 730,
    fredLookbackYears: 80,
  });

  for (const out of outcomes) {
    console.log(
      `[${out.provider}] status=${out.status} series=${out.seriesUpdated} points=${out.pointsUpserted}${out.error ? ` note="${out.error}"` : ""}`
    );
  }

  const snapCount = backfillRiskSnapshotsFromHistory({ daysBack: 40, db, sqlite });
  console.log(`Risk snapshots backfilled: ${snapCount} trading days`);

  const p3 = refreshPhase3HistoryAndCalibration({ db, sqlite });
  console.log(
    `Phase 3 cached: ${p3.calibration.totalObservations} weekly Core evals, ROC/AUC=${p3.calibration.rocAuc15in6m}, ${p3.analogs.analogCount} top analogs`
  );

  const p4 = refreshPhase4ScenariosSnapshot({ db, sqlite, phase3Bundle: p3 });
  const histCount = backfillScenarioHistorySnapshots({
    pointsBack: 24,
    stepTradingDays: 5,
    db,
    sqlite,
    phase3Bundle: p3,
  });
  console.log(
    `Phase 4 cached: ${p4.asOfDate}, QQQ beta=${p4.fanAndMc.qqqDownsideBeta} (${p4.fanAndMc.mcPaths} MC paths), ${histCount} scenario history snapshots`
  );

  const newsRes = await runNewsIngestionPipeline({ db, sqlite });
  const riskAfterNews = computeAndSaveRiskSnapshot({ db, sqlite });
  const riskPayload = getRiskDashboardPayload({ db, sqlite });
  const p4News = refreshPhase4ScenariosSnapshot({
    db,
    sqlite,
    phase3Bundle: p3,
    newsOverlay: newsRes.payload.overlay.cappedOverlayPts,
    newsTiltLogit: Math.max(-0.35, Math.min(0.35, newsRes.payload.overlay.cappedOverlayPts * 0.45)),
  });
  await generateAndSaveDailyBriefing({
    risk: riskPayload,
    scenarios: p4News,
    news: newsRes.payload,
    kind: "morning",
    db,
  });
  console.log(
    `Phase 5 news cached: ${newsRes.dedupedCount} deduped stories, overlay=${newsRes.payload.overlay.cappedOverlayPts}, composite=${riskAfterNews.compositeScore}`
  );

  closeDb();
  console.log("Backfill complete.");
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  closeDb();
  process.exit(1);
});

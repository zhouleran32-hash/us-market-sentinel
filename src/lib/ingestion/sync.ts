import { FRED_SERIES_IDS, YAHOO_MARKET_SYMBOLS } from "@/config/series-catalog";
import { getDb, getSqlite } from "@/db";
import {
  getManualValuationInputs,
  isProviderCircuitOpen,
  loadAllSeriesPointsMap,
  recordRawResponse,
  seedSeriesCatalog,
  updateProviderHealth,
  upsertSeriesPayload,
} from "@/lib/ingestion/store";
import { fetchCboeAll } from "@/lib/providers/cboe";
import { computeAllDerivedPayloads } from "@/lib/providers/derived";
import { FinnhubFallbackProvider } from "@/lib/providers/finnhub";
import { FredMacroProvider } from "@/lib/providers/fred";
import { fetchShillerSeries } from "@/lib/providers/shiller";
import { fetchSsgaSpyConcentration } from "@/lib/providers/ssga";
import type { ProviderSyncOutcome } from "@/lib/providers/types";
import { YahooMarketProvider } from "@/lib/providers/yahoo";

export type SyncScope = "all" | "yahoo" | "fred" | "cboe" | "valuation";

let activeSyncPromise: Promise<ProviderSyncOutcome[]> | null = null;

export async function runIngestionSync(
  scope: SyncScope = "all",
  options: {
    forceBypassCircuit?: boolean;
    marketLookbackDays?: number;
    fredLookbackYears?: number;
  } = {}
): Promise<ProviderSyncOutcome[]> {
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  const exec = async (): Promise<ProviderSyncOutcome[]> => {
    const db = getDb();
    const sqlite = getSqlite();
    seedSeriesCatalog(db, sqlite);

    const outcomes: ProviderSyncOutcome[] = [];

    // 1. Yahoo Market Data (+ Finnhub fallback)
    if (scope === "all" || scope === "yahoo") {
      const start = Date.now();
      if (!options.forceBypassCircuit && isProviderCircuitOpen("yahoo", db)) {
        outcomes.push({
          provider: "yahoo",
          status: "open_circuit",
          seriesUpdated: 0,
          pointsUpserted: 0,
          latencyMs: 0,
          error: "Circuit breaker open after repeated failures.",
        });
      } else {
        const yahoo = new YahooMarketProvider();
        const lookbackDays = options.marketLookbackDays ?? 365;
        const batch = await yahoo.fetchWithAudit(YAHOO_MARKET_SYMBOLS, lookbackDays);
        let totalPoints = 0;

        for (const payload of batch.payloads) {
          totalPoints += upsertSeriesPayload(payload, sqlite);
        }
        const spyExtras = await yahoo.fetchSpyExtras();
        for (const payload of spyExtras.payloads) {
          totalPoints += upsertSeriesPayload(payload, sqlite);
        }
        for (const cap of batch.rawCaptures.slice(0, 10)) {
          recordRawResponse({ provider: "yahoo", ...cap }, db, sqlite);
        }

        // Fallback to Finnhub for any failed ETF/equity symbols if key exists
        if (batch.failedSymbols.length > 0) {
          const finnhub = new FinnhubFallbackProvider();
          if (finnhub.isConfigured()) {
            const fallbackPayloads = await finnhub.fetchMarketSeries(batch.failedSymbols);
            for (const fp of fallbackPayloads) {
              totalPoints += upsertSeriesPayload(fp, sqlite);
            }
            updateProviderHealth(
              {
                provider: "finnhub",
                ok: fallbackPayloads.length > 0,
                details: { recoveredSymbols: fallbackPayloads.map((p) => p.externalId) },
              },
              db
            );
          }
        }

        const ok = batch.payloads.length > 0;
        const status =
          batch.payloads.length === YAHOO_MARKET_SYMBOLS.length
            ? "healthy"
            : ok
              ? "degraded"
              : "degraded";
        updateProviderHealth(
          {
            provider: "yahoo",
            ok,
            latencyMs: Date.now() - start,
            error: batch.errors[0],
            details: {
              fetched: batch.payloads.length,
              total: YAHOO_MARKET_SYMBOLS.length,
              failedSymbols: batch.failedSymbols,
            },
          },
          db
        );

        outcomes.push({
          provider: "yahoo",
          status,
          seriesUpdated: batch.payloads.length,
          pointsUpserted: totalPoints,
          latencyMs: Date.now() - start,
          error: batch.errors[0],
        });
      }
    }

    // 2. CBOE Volatility History CSVs
    if (scope === "all" || scope === "cboe") {
      const start = Date.now();
      if (!options.forceBypassCircuit && isProviderCircuitOpen("cboe", db)) {
        outcomes.push({
          provider: "cboe",
          status: "open_circuit",
          seriesUpdated: 0,
          pointsUpserted: 0,
          latencyMs: 0,
          error: "Circuit breaker open.",
        });
      } else {
        const batch = await fetchCboeAll(730);
        let totalPoints = 0;
        for (const payload of batch.payloads) {
          totalPoints += upsertSeriesPayload(payload, sqlite);
        }
        for (const cap of batch.rawCaptures) {
          recordRawResponse({ provider: "cboe", ...cap }, db, sqlite);
        }

        const ok = batch.payloads.length > 0;
        updateProviderHealth(
          {
            provider: "cboe",
            ok,
            latencyMs: Date.now() - start,
            error: batch.errors[0] ?? "Put/Call CSV unavailable (404/HTML)",
            details: {
              fetched: batch.payloads.length,
              putCallStatus: "blocked_404_honest_na",
            },
          },
          db
        );
        outcomes.push({
          provider: "cboe",
          status: ok ? "healthy" : "degraded",
          seriesUpdated: batch.payloads.length,
          pointsUpserted: totalPoints,
          latencyMs: Date.now() - start,
          error: batch.errors[0],
        });
      }
    }

    // 3. FRED Macro, Credit, Rates & Liquidity (API key primary, official public CSV fallback)
    if (scope === "all" || scope === "fred") {
      const start = Date.now();
      const allowCsvFallback = process.env.FRED_ALLOW_PUBLIC_CSV_FALLBACK !== "false";
      const fred = new FredMacroProvider(process.env.FRED_API_KEY, allowCsvFallback);
      if (!fred.isConfigured() && !allowCsvFallback) {
        updateProviderHealth(
          {
            provider: "fred",
            ok: false,
            unconfigured: true,
            latencyMs: Date.now() - start,
            error: "FRED_API_KEY is not set in .env.local",
          },
          db
        );
        outcomes.push({
          provider: "fred",
          status: "unconfigured",
          seriesUpdated: 0,
          pointsUpserted: 0,
          latencyMs: Date.now() - start,
          error: "FRED_API_KEY is not set in .env.local",
        });
      } else if (!options.forceBypassCircuit && isProviderCircuitOpen("fred", db)) {
        outcomes.push({
          provider: "fred",
          status: "open_circuit",
          seriesUpdated: 0,
          pointsUpserted: 0,
          latencyMs: 0,
          error: "Circuit breaker open.",
        });
      } else {
        const batch = await fred.fetchWithAudit(FRED_SERIES_IDS, options.fredLookbackYears ?? 5);
        let totalPoints = 0;
        for (const payload of batch.payloads) {
          totalPoints += upsertSeriesPayload(payload, sqlite);
        }
        for (const cap of batch.rawCaptures.slice(0, 10)) {
          recordRawResponse({ provider: "fred", ...cap }, db, sqlite);
        }

        const ok = batch.payloads.length > 0;
        const status = ok ? (batch.errors.length === 0 ? "healthy" : "degraded") : "degraded";
        updateProviderHealth(
          {
            provider: "fred",
            ok,
            latencyMs: Date.now() - start,
            error: batch.errors[0],
            details: {
              fetched: batch.payloads.length,
              total: FRED_SERIES_IDS.length,
              sourceMode: batch.usedPublicCsvFallback ? "public_csv" : "api_key",
            },
          },
          db
        );
        outcomes.push({
          provider: "fred",
          status,
          seriesUpdated: batch.payloads.length,
          pointsUpserted: totalPoints,
          latencyMs: Date.now() - start,
          error: batch.errors[0],
        });
      }
    }

    // 4. Shiller Valuation & SSGA SPY Concentration
    if (scope === "all" || scope === "valuation") {
      const shillerStart = Date.now();
      const shillerRes = await fetchShillerSeries(360);
      let shillerPts = 0;
      for (const payload of shillerRes.payloads) {
        shillerPts += upsertSeriesPayload(payload, sqlite);
      }
      recordRawResponse(
        {
          provider: "shiller",
          endpoint: shillerRes.endpoint,
          statusCode: shillerRes.statusCode,
          payloadText: JSON.stringify({
            seriesCount: shillerRes.payloads.length,
            pointsUpserted: shillerPts,
          }),
          errorMessage: shillerRes.error,
        },
        db,
        sqlite
      );
      updateProviderHealth(
        {
          provider: "shiller",
          ok: shillerRes.payloads.length > 0,
          latencyMs: Date.now() - shillerStart,
          error: shillerRes.error,
        },
        db
      );
      outcomes.push({
        provider: "shiller",
        status: shillerRes.payloads.length > 0 ? "healthy" : "degraded",
        seriesUpdated: shillerRes.payloads.length,
        pointsUpserted: shillerPts,
        latencyMs: Date.now() - shillerStart,
        error: shillerRes.error,
      });

      const ssgaStart = Date.now();
      const ssgaRes = await fetchSsgaSpyConcentration();
      let ssgaPts = 0;
      for (const payload of ssgaRes.payloads) {
        ssgaPts += upsertSeriesPayload(payload, sqlite);
      }
      recordRawResponse(
        {
          provider: "ssga",
          endpoint: ssgaRes.endpoint,
          statusCode: ssgaRes.statusCode,
          payloadText: ssgaRes.summary ? JSON.stringify(ssgaRes.summary) : null,
          errorMessage: ssgaRes.error,
        },
        db,
        sqlite
      );
      updateProviderHealth(
        {
          provider: "ssga",
          ok: ssgaRes.payloads.length > 0,
          latencyMs: Date.now() - ssgaStart,
          error: ssgaRes.error,
        },
        db
      );
      outcomes.push({
        provider: "ssga",
        status: ssgaRes.payloads.length > 0 ? "healthy" : "degraded",
        seriesUpdated: ssgaRes.payloads.length,
        pointsUpserted: ssgaPts,
        latencyMs: Date.now() - ssgaStart,
        error: ssgaRes.error,
      });
    }

    // 5. Recompute all derived series & update today's Phase 2 Risk Engine snapshot + News overlay
    recomputeAndSaveDerivedSeries();
    if (scope === "all") {
      const { runNewsIngestionPipeline } = await import("@/lib/news/pipeline");
      await runNewsIngestionPipeline({ db, sqlite }).catch(() => undefined);
    }

    const { getActiveNewsOverlayForRisk } = await import("@/lib/news/pipeline");
    const overlayState = getActiveNewsOverlayForRisk({ db });
    const { computeAndSaveRiskSnapshot } = await import("@/lib/risk/snapshots");
    computeAndSaveRiskSnapshot({ db, sqlite });

    let phase3Bundle;
    if (scope === "all" || scope === "valuation") {
      const { refreshPhase3HistoryAndCalibration } = await import("@/lib/risk/history-cache");
      phase3Bundle = refreshPhase3HistoryAndCalibration({ db, sqlite });
    }

    const { refreshPhase4ScenariosSnapshot } = await import("@/lib/scenarios/snapshots");
    const tilt = Math.max(-0.35, Math.min(0.35, overlayState.cappedOverlayPts * 0.45));
    refreshPhase4ScenariosSnapshot({
      db,
      sqlite,
      phase3Bundle,
      newsOverlay: overlayState.cappedOverlayPts,
      newsTiltLogit: tilt,
    });

    return outcomes;
  };

  activeSyncPromise = exec().finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

export function recomputeAndSaveDerivedSeries(): number {
  const db = getDb();
  const sqlite = getSqlite();
  const storeMap = loadAllSeriesPointsMap(sqlite);
  const manual = getManualValuationInputs(db);
  const manualPeArg =
    manual.forwardPe && manual.forwardPeAsOf
      ? { value: manual.forwardPe, asOfDate: manual.forwardPeAsOf }
      : null;

  const derivedPayloads = computeAllDerivedPayloads(storeMap, manualPeArg);
  let total = 0;
  for (const payload of derivedPayloads) {
    total += upsertSeriesPayload(payload, sqlite);
  }
  return total;
}

import type { ProviderHealthRow } from "@/db/schema";

/**
 * Deterministic frozen sample points used ONLY when APP_MODE=demo
 * (e.g., E2E tests or offline demo without any live sync).
 */
export function buildDemoSeriesMap(): Map<string, Array<{ observedAt: string; value: number }>> {
  const map = new Map<string, Array<{ observedAt: string; value: number }>>();
  const baseDate = new Date("2026-11-25T00:00:00.000Z");

  const makeSeries = (id: string, latest: number, step: number, amplitude: number, days = 365) => {
    const pts: Array<{ observedAt: string; value: number }> = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const dt = new Date(baseDate.getTime() - i * 24 * 60 * 60 * 1000);
      const wave = Math.sin(i * 0.25) * amplitude;
      const val = Math.round((latest - i * step + wave) * 100) / 100;
      pts.push({
        observedAt: `${dt.toISOString().slice(0, 10)}T00:00:00.000Z`,
        value: Math.max(0.1, val),
      });
    }
    map.set(id, pts);
  };

  makeSeries("yahoo:^GSPC", 6042.15, 1.8, 32, 365);
  makeSeries("yahoo:QQQ", 514.8, 0.22, 4.1, 365);
  makeSeries("yahoo:SPY", 602.9, 0.18, 3.2, 365);
  makeSeries("yahoo:RSP", 184.2, 0.04, 1.4, 365);
  makeSeries("yahoo:IWM", 232.6, 0.05, 2.2, 365);
  makeSeries("yahoo:HYG", 79.4, 0.005, 0.3, 365);
  makeSeries("yahoo:LQD", 109.1, -0.004, 0.4, 365);
  makeSeries("yahoo:^TNX", 4.28, 0.001, 0.08, 365);
  makeSeries("yahoo:^MOVE", 96.4, -0.04, 5.2, 365);
  makeSeries("yahoo:DX-Y.NYB", 106.15, 0.015, 0.7, 365);
  makeSeries("yahoo:BZ=F", 73.85, -0.02, 1.9, 365);
  makeSeries("yahoo:CL=F", 70.12, -0.02, 1.8, 365);
  makeSeries("yahoo:GC=F", 2648.5, 1.2, 24, 365);
  makeSeries("yahoo:HG=F", 4.18, 0.001, 0.11, 365);
  makeSeries("cboe:VIX", 15.85, -0.01, 1.8, 365);
  makeSeries("cboe:VIX9D", 14.92, -0.01, 2.0, 365);
  makeSeries("cboe:VIX3M", 18.64, -0.005, 1.1, 365);
  makeSeries("cboe:VVIX", 93.4, -0.02, 4.5, 365);
  makeSeries("cboe:SKEW", 146.2, 0.03, 5.0, 365);
  makeSeries("fred:BAMLH0A0HYM2", 294, -0.2, 14, 365);
  makeSeries("fred:BAMLH0A3HYC", 765, -0.4, 28, 365);
  makeSeries("fred:BAMLC0A0CM", 86, -0.05, 5, 365);
  makeSeries("fred:BAA10Y", 164, -0.05, 8, 365);
  makeSeries("fred:DGS10", 4.28, 0.001, 0.08, 365);
  makeSeries("fred:DGS2", 4.19, 0.001, 0.09, 365);
  makeSeries("fred:T10Y2Y", 0.09, 0.001, 0.04, 365);
  makeSeries("fred:T10Y3M", -0.24, 0.001, 0.05, 365);
  makeSeries("fred:DFII10", 1.96, 0.001, 0.06, 365);
  makeSeries("fred:T10YIE", 2.32, 0.0005, 0.03, 365);
  makeSeries("fred:THREEFYTP10", 0.34, 0.0008, 0.04, 365);
  makeSeries("fred:UNRATE", 4.1, 0.001, 0.1, 365);
  makeSeries("fred:SAHMREALTIME", 0.27, 0.0004, 0.05, 365);
  makeSeries("fred:IC4WSA", 218_500, 30, 5_000, 365);
  makeSeries("fred:UMCSENT", 71.8, 0.02, 1.5, 365);
  makeSeries("fred:CFNAI", -0.08, 0.001, 0.12, 365);
  makeSeries("fred:STLFSI4", -0.42, -0.001, 0.15, 365);
  makeSeries("fred:NFCI", -0.51, -0.001, 0.08, 365);
  makeSeries("fred:DRTSCILM", 11.4, -0.05, 2.0, 365);
  makeSeries("fred:M2SL", 21_320, 4.5, 45, 365);
  makeSeries("derived:CAPE_NOWCAST", 37.8, 0.015, 0.6, 120);
  makeSeries("derived:EQUITY_RISK_PREMIUM", 0.48, -0.002, 0.08, 120);
  makeSeries("ssga:SPY_TOP10_WEIGHT", 35.4, 0.01, 0.3, 120);
  makeSeries("derived:VIX_TERM_RATIO", 0.85, -0.0005, 0.05, 250);
  makeSeries("derived:HYG_LQD_RATIO", 0.728, 0.0001, 0.008, 250);
  makeSeries("derived:HY_IG_GAP", 208, -0.1, 8, 250);
  makeSeries("derived:SPX_VS_200D", 8.4, 0.02, 1.4, 250);
  makeSeries("derived:QQQ_VS_200D", 10.6, 0.02, 1.8, 250);
  makeSeries("derived:RSP_SPY_RATIO", 0.305, -0.0001, 0.004, 250);
  makeSeries("derived:IWM_SPY_RATIO", 0.386, 0.0001, 0.005, 250);
  makeSeries("derived:SECTORS_ABOVE_200D", 9, 0, 1, 250);
  makeSeries("derived:NET_LIQUIDITY", 5840, -1.2, 65, 250);
  makeSeries("derived:CPI_YOY", 2.6, -0.002, 0.12, 250);
  makeSeries("derived:CORE_PCE_YOY", 2.8, -0.001, 0.1, 250);
  makeSeries("derived:COPPER_GOLD_RATIO", 1.58, -0.001, 0.04, 250);

  return map;
}

export function buildDemoHealthRows(): ProviderHealthRow[] {
  const now = "2026-11-25T12:00:00.000Z";
  return [
    {
      provider: "yahoo",
      status: "healthy",
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastLatencyMs: 320,
      lastVerifiedDate: "2026-11-25",
      detailsJson: JSON.stringify({ note: "DEMO bundled fixture" }),
    },
    {
      provider: "cboe",
      status: "healthy",
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastLatencyMs: 240,
      lastVerifiedDate: "2026-11-25",
      detailsJson: JSON.stringify({ note: "DEMO bundled fixture (Put/Call blocked)" }),
    },
    {
      provider: "fred",
      status: "healthy",
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastLatencyMs: 410,
      lastVerifiedDate: "2026-11-25",
      detailsJson: JSON.stringify({ note: "DEMO bundled fixture" }),
    },
    {
      provider: "shiller",
      status: "healthy",
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastLatencyMs: 510,
      lastVerifiedDate: "2026-11-25",
      detailsJson: JSON.stringify({ note: "DEMO bundled fixture" }),
    },
    {
      provider: "ssga",
      status: "healthy",
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastLatencyMs: 290,
      lastVerifiedDate: "2026-11-25",
      detailsJson: JSON.stringify({ note: "DEMO bundled fixture" }),
    },
  ];
}

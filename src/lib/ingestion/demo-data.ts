import type { ProviderHealthRow } from "@/db/schema";

/**
 * Deterministic frozen sample points used ONLY when APP_MODE=demo
 * (e.g., E2E tests or offline demo without any live sync).
 */
export function buildDemoSeriesMap(): Map<string, Array<{ observedAt: string; value: number }>> {
  const map = new Map<string, Array<{ observedAt: string; value: number }>>();
  const baseDate = new Date("2026-11-25T00:00:00.000Z");

  const makeSeries = (id: string, latest: number, step: number, amplitude: number, days = 420) => {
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

  makeSeries("yahoo:^GSPC", 6042.15, 1.8, 32, 420);
  makeSeries("yahoo:^NDX", 21040.5, 6.5, 145, 420);
  makeSeries("yahoo:QQQ", 514.8, 0.22, 4.1, 420);
  makeSeries("yahoo:SPY", 602.9, 0.18, 3.2, 420);
  makeSeries("yahoo:RSP", 184.2, 0.04, 1.4, 420);
  makeSeries("yahoo:IWM", 232.6, 0.05, 2.2, 420);
  makeSeries("yahoo:SPY_TRAILING_PE", 25.4, 0.01, 0.2, 420);
  for (const sym of [
    "XLK",
    "XLF",
    "XLE",
    "XLV",
    "XLY",
    "XLP",
    "XLI",
    "XLB",
    "XLU",
    "XLRE",
    "XLC",
  ]) {
    makeSeries(`yahoo:${sym}`, 120, 0.04, 1.2, 420);
  }
  makeSeries("yahoo:HYG", 79.4, 0.005, 0.3, 420);
  makeSeries("yahoo:LQD", 109.1, -0.004, 0.4, 420);
  makeSeries("yahoo:^TNX", 4.28, 0.001, 0.08, 420);
  makeSeries("yahoo:^MOVE", 96.4, -0.04, 5.2, 420);
  makeSeries("yahoo:DX-Y.NYB", 106.15, 0.015, 0.7, 420);
  makeSeries("yahoo:BZ=F", 73.85, -0.02, 1.9, 420);
  makeSeries("yahoo:CL=F", 70.12, -0.02, 1.8, 420);
  makeSeries("yahoo:GC=F", 2648.5, 1.2, 24, 420);
  makeSeries("yahoo:HG=F", 4.18, 0.001, 0.11, 420);
  makeSeries("cboe:VIX", 15.85, -0.01, 1.8, 420);
  makeSeries("cboe:VIX9D", 14.92, -0.01, 2.0, 420);
  makeSeries("cboe:VIX3M", 18.64, -0.005, 1.1, 420);
  makeSeries("cboe:VVIX", 93.4, -0.02, 4.5, 420);
  makeSeries("cboe:SKEW", 146.2, 0.03, 5.0, 420);
  makeSeries("cboe:PUT_CALL", 0.74, 0.0005, 0.06, 420);
  makeSeries("fred:BAMLH0A0HYM2", 294, -0.2, 14, 420);
  makeSeries("fred:BAMLH0A3HYC", 765, -0.4, 28, 420);
  makeSeries("fred:BAMLC0A0CM", 86, -0.05, 5, 420);
  makeSeries("fred:BAA10Y", 164, -0.05, 8, 420);
  makeSeries("fred:DGS10", 4.28, 0.001, 0.08, 420);
  makeSeries("fred:DGS2", 4.19, 0.001, 0.09, 420);
  makeSeries("fred:DGS3MO", 4.52, -0.001, 0.04, 420);
  makeSeries("fred:DFF", 4.58, -0.001, 0.02, 420);
  makeSeries("fred:T10Y2Y", 0.09, 0.001, 0.04, 420);
  makeSeries("fred:T10Y3M", -0.24, 0.001, 0.05, 420);
  makeSeries("fred:DFII10", 1.96, 0.001, 0.06, 420);
  makeSeries("fred:T10YIE", 2.32, 0.0005, 0.03, 420);
  makeSeries("fred:THREEFYTP10", 0.34, 0.0008, 0.04, 420);
  makeSeries("fred:UNRATE", 4.1, 0.001, 0.1, 420);
  makeSeries("fred:SAHMREALTIME", 0.27, 0.0004, 0.05, 420);
  makeSeries("fred:IC4WSA", 218_500, 30, 5_000, 420);
  makeSeries("fred:PAYEMS", 159_100, 12, 15, 420);
  makeSeries("fred:CPIAUCSL", 315.4, 0.02, 0.2, 420);
  makeSeries("fred:PCEPILFE", 123.6, 0.01, 0.08, 420);
  makeSeries("fred:UMCSENT", 71.8, 0.02, 1.5, 420);
  makeSeries("fred:CFNAI", -0.08, 0.001, 0.12, 420);
  makeSeries("fred:STLFSI4", -0.42, -0.001, 0.15, 420);
  makeSeries("fred:NFCI", -0.51, -0.001, 0.08, 420);
  makeSeries("fred:DRTSCILM", 11.4, -0.05, 2.0, 420);
  makeSeries("fred:WALCL", 6980, -2, 12, 420);
  makeSeries("fred:WTREGEN", 820, 0.5, 18, 420);
  makeSeries("fred:RRPONTSYD", 320, -1, 14, 420);
  makeSeries("fred:M2SL", 21_320, 4.5, 45, 420);
  makeSeries("fred:DTWEXBGS", 127.8, 0.02, 0.6, 420);
  makeSeries("fred:DCOILBRENTEU", 73.6, -0.02, 1.8, 420);
  makeSeries("fred:DCOILWTICO", 69.9, -0.02, 1.7, 420);
  makeSeries("derived:CAPE_NOWCAST", 37.8, 0.015, 0.6, 420);
  makeSeries("derived:EQUITY_RISK_PREMIUM", 0.48, -0.002, 0.08, 420);
  makeSeries("ssga:SPY_TOP10_WEIGHT", 35.4, 0.01, 0.3, 420);
  makeSeries("derived:VIX_TERM_RATIO", 0.85, -0.0005, 0.05, 420);
  makeSeries("derived:HYG_LQD_RATIO", 0.728, 0.0001, 0.008, 420);
  makeSeries("derived:HY_IG_GAP", 208, -0.1, 8, 420);
  makeSeries("derived:SPX_VS_200D", 8.4, 0.02, 1.4, 420);
  makeSeries("derived:QQQ_VS_200D", 10.6, 0.02, 1.8, 420);
  makeSeries("derived:RSP_SPY_RATIO", 0.305, -0.0001, 0.004, 420);
  makeSeries("derived:IWM_SPY_RATIO", 0.386, 0.0001, 0.005, 420);
  makeSeries("derived:SECTORS_ABOVE_200D", 9, 0, 1, 420);
  makeSeries("derived:NET_LIQUIDITY", 5840, -1.2, 65, 420);
  makeSeries("derived:CPI_YOY", 2.6, -0.002, 0.12, 420);
  makeSeries("derived:CORE_PCE_YOY", 2.8, -0.001, 0.1, 420);
  makeSeries("derived:COPPER_GOLD_RATIO", 1.58, -0.001, 0.04, 420);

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
      detailsJson: JSON.stringify({ note: "DEMO bundled fixture" }),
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

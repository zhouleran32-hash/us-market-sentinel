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
  makeSeries("fred:DGS30", 4.46, 0.001, 0.08, 420);
  makeSeries("fred:DGS20", 4.52, 0.001, 0.08, 420);
  makeSeries("fred:DGS10", 4.28, 0.001, 0.08, 420);
  makeSeries("fred:DGS7", 4.21, 0.001, 0.08, 420);
  makeSeries("fred:DGS5", 4.16, 0.001, 0.08, 420);
  makeSeries("fred:DGS3", 4.14, 0.001, 0.08, 420);
  makeSeries("fred:DGS2", 4.19, 0.001, 0.09, 420);
  makeSeries("fred:DGS1", 4.31, -0.0005, 0.07, 420);
  makeSeries("fred:DGS6MO", 4.42, -0.001, 0.05, 420);
  makeSeries("fred:DGS3MO", 4.52, -0.001, 0.04, 420);
  makeSeries("fred:DGS1MO", 4.59, -0.001, 0.04, 420);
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
    {
      provider: "news_official",
      status: "healthy",
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastLatencyMs: 210,
      lastVerifiedDate: "2026-11-25",
      detailsJson: JSON.stringify({ note: "DEMO Fed/BLS/BEA RSS fixture" }),
    },
    {
      provider: "news_sec",
      status: "healthy",
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastLatencyMs: 280,
      lastVerifiedDate: "2026-11-25",
      detailsJson: JSON.stringify({ note: "DEMO SEC 8-K fixture" }),
    },
    {
      provider: "news_rss",
      status: "healthy",
      lastAttemptAt: now,
      lastSuccessAt: now,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastLatencyMs: 340,
      lastVerifiedDate: "2026-11-25",
      detailsJson: JSON.stringify({ note: "DEMO Google/Yahoo News fixture" }),
    },
  ];
}

/**
 * Deterministic multi-decade DEMO fixture (1925–2026) used exclusively in APP_MODE=demo
 * so Phase 3 crash episode detection, Core 1990+ calibration, reliability curves, ROC/AUC,
 * and historical analog search run end-to-end with zero external keys.
 */
export function buildDemoHistorySeriesMap(): Map<
  string,
  Array<{ observedAt: string; value: number }>
> {
  const shortMap = buildDemoSeriesMap();
  const map = new Map<string, Array<{ observedAt: string; value: number }>>(shortMap);

  const crashRegimes = [
    { peakY: 1929.7, troughY: 1932.5, depth: 0.82 },
    { peakY: 1973.05, troughY: 1974.75, depth: 0.45 },
    { peakY: 1987.65, troughY: 1987.92, depth: 0.31 },
    { peakY: 2000.25, troughY: 2002.78, depth: 0.46 },
    { peakY: 2007.8, troughY: 2009.2, depth: 0.54 },
    { peakY: 2011.35, troughY: 2011.75, depth: 0.18 },
    { peakY: 2018.72, troughY: 2018.97, depth: 0.19 },
    { peakY: 2020.14, troughY: 2020.23, depth: 0.33 },
    { peakY: 2022.02, troughY: 2022.78, depth: 0.25 },
    { peakY: 2025.13, troughY: 2025.27, depth: 0.18 },
  ];

  const stressLevelAtFracYear = (yf: number): number => {
    let s = 0;
    for (const c of crashRegimes) {
      // Pre-crash tightening lead-up + active selloff window
      const leadStart = c.peakY - 0.45;
      if (yf >= leadStart && yf <= c.troughY + 0.15) {
        const center = c.peakY + (c.troughY - c.peakY) * 0.65;
        const peakDist = Math.abs(yf - center);
        const span = 0.14;
        const intensity = Math.min(1, Math.pow(c.depth / 0.54, 1.6));
        const w = intensity * Math.exp(-(peakDist * peakDist) / (2 * span * span));
        if (w > s) s = w;
      }
    }
    return s;
  };

  const drawdownMultAtFracYear = (yf: number): number => {
    let mult = 1;
    for (const c of crashRegimes) {
      const recEnd = c.troughY + (c.troughY - c.peakY) * 1.4;
      if (yf >= c.peakY && yf <= recEnd) {
        const downFrac =
          yf <= c.troughY
            ? (yf - c.peakY) / Math.max(0.05, c.troughY - c.peakY)
            : 1 - (yf - c.troughY) / Math.max(0.1, recEnd - c.troughY);
        const m = 1 - c.depth * Math.max(0, Math.min(1, downFrac));
        if (m < mult) mult = m;
      }
    }
    return mult;
  };

  // Shiller monthly 1925-01 to 2024-09
  const shillerPrices: Array<{ observedAt: string; value: number }> = [];
  const shillerCapes: Array<{ observedAt: string; value: number }> = [];
  const shillerCpi: Array<{ observedAt: string; value: number }> = [];
  const shillerRate: Array<{ observedAt: string; value: number }> = [];
  const shillerTrp: Array<{ observedAt: string; value: number }> = [];
  for (let y = 1925; y <= 2024; y += 1) {
    for (let m = 1; m <= 12; m += 1) {
      if (y === 2024 && m > 9) break;
      const yf = y + (m - 0.5) / 12;
      const iso = `${y}-${String(m).padStart(2, "0")}-01T00:00:00.000Z`;
      const trendPrice = 15 * Math.exp(0.061 * (yf - 1925));
      const mult = drawdownMultAtFracYear(yf);
      const stress = stressLevelAtFracYear(yf);
      const nominalPrice = Math.round(trendPrice * mult * 100) / 100;
      const cpiVal = Math.round(17 * Math.exp(0.03 * (yf - 1925)) * 100) / 100;
      shillerPrices.push({
        observedAt: iso,
        value: nominalPrice,
      });
      const capeBase = 16 + 14 * Math.max(0, Math.sin((yf - 1985) * 0.08)) + (yf > 1995 ? 8 : 0);
      shillerCapes.push({
        observedAt: iso,
        value: Math.round((capeBase * (0.7 + 0.3 * mult) + stress * 6) * 100) / 100,
      });
      shillerCpi.push({
        observedAt: iso,
        value: cpiVal,
      });
      // Cumulative ~3.4% annual real dividend yield reinvestment factor on top of real price
      const realTotalReturn = (nominalPrice / (cpiVal / 314.8)) * Math.exp(0.032 * (yf - 1925));
      shillerTrp.push({
        observedAt: iso,
        value: Math.round(realTotalReturn * 100) / 100,
      });
      shillerRate.push({
        observedAt: iso,
        value:
          Math.round((4.2 + 3.5 * Math.exp(-Math.pow((yf - 1982) / 15, 2)) + stress * 0.8) * 100) /
          100,
      });
    }
  }
  map.set("shiller:SP_PRICE", shillerPrices);
  map.set("shiller:CAPE", shillerCapes);
  map.set("shiller:CPI", shillerCpi);
  map.set("shiller:RATE", shillerRate);
  map.set("shiller:TRP", shillerTrp);

  // Build 1985-01-02 to 2026-11-25 trading-day grid (~2-day step -> ~5,300 bars, fast + realistic)
  const spxPts: Array<{ observedAt: string; value: number }> = [];
  const qqqPts: Array<{ observedAt: string; value: number }> = [];
  const vixPts: Array<{ observedAt: string; value: number }> = [];
  const baaPts: Array<{ observedAt: string; value: number }> = [];
  const curvePts: Array<{ observedAt: string; value: number }> = [];
  const dgs10Pts: Array<{ observedAt: string; value: number }> = [];
  const unratePts: Array<{ observedAt: string; value: number }> = [];
  const sahmPts: Array<{ observedAt: string; value: number }> = [];
  const cpiPts: Array<{ observedAt: string; value: number }> = [];

  const startMs = Date.parse("1985-01-02T00:00:00Z");
  const endMs = Date.parse("2026-11-25T00:00:00Z");
  let prevYm = "";

  for (let tMs = startMs; tMs <= endMs; tMs += 3 * 86_400_000) {
    const dt = new Date(tMs);
    const iso = `${dt.toISOString().slice(0, 10)}T00:00:00.000Z`;
    const yf = 1985 + (tMs - startMs) / (365.25 * 86_400_000);
    const stress = stressLevelAtFracYear(yf);
    const ddMult = drawdownMultAtFracYear(yf);
    const wave = 1 + 0.015 * Math.sin(yf * 11.3);

    const trendSpx = 180 * Math.exp(0.088 * (yf - 1985));
    const spxVal = Math.round(trendSpx * ddMult * wave * 100) / 100;
    spxPts.push({
      observedAt: iso,
      value: spxVal,
    });
    if (yf >= 1999.2) {
      // QQQ tracks SPX with ~1.3x downside amplification and higher secular beta in demo history
      const qqqDraw = 1 - Math.min(0.85, (1 - ddMult) * 1.32);
      const qqqVal = Math.round(22 * Math.exp(0.118 * (yf - 1999.2)) * qqqDraw * wave * 100) / 100;
      qqqPts.push({
        observedAt: iso,
        value: Math.max(5, qqqVal),
      });
    }
    vixPts.push({
      observedAt: iso,
      value: Math.round((15.5 + stress * 24 + 2.2 * Math.sin(yf * 7.1)) * 100) / 100,
    });
    baaPts.push({
      observedAt: iso,
      value: Math.round((165 + stress * 210 + 18 * Math.cos(yf * 5.2)) * 100) / 100,
    });
    // Include realistic 2022-2024 tightening cycle inversion so trailing-5Y DEMO surface spans both regimes
    const inv2023 = -1.55 * Math.exp(-Math.pow((yf - 2023.4) / 0.85, 2));
    curvePts.push({
      observedAt: iso,
      value: Math.round((0.85 - stress * 1.45 + 0.3 * Math.sin(yf * 1.9) + inv2023) * 100) / 100,
    });
    dgs10Pts.push({
      observedAt: iso,
      value: Math.round((3.8 + 2.5 * Math.exp(-(yf - 1985) / 16) + stress * 0.7) * 100) / 100,
    });

    const ym = iso.slice(0, 7);
    if (ym !== prevYm) {
      prevYm = ym;
      unratePts.push({
        observedAt: `${ym}-01T00:00:00.000Z`,
        value: Math.round((4.1 + stress * 2.4 + 0.4 * Math.sin(yf * 1.2)) * 10) / 10,
      });
      sahmPts.push({
        observedAt: `${ym}-01T00:00:00.000Z`,
        value: Math.round((0.08 + stress * 0.72) * 100) / 100,
      });
      cpiPts.push({
        observedAt: `${ym}-01T00:00:00.000Z`,
        value: Math.round(107 * Math.exp(0.027 * (yf - 1985) + stress * 0.025) * 100) / 100,
      });
    }
  }

  map.set("yahoo:^GSPC", spxPts);
  map.set("yahoo:QQQ", qqqPts);
  map.set("fred:VIXCLS", vixPts);
  map.set("fred:BAA10Y", baaPts);
  map.set("fred:T10Y2Y", curvePts);
  map.set("fred:DGS10", dgs10Pts);
  const tenorOffsets: Array<[string, number]> = [
    ["fred:DGS1MO", 1.38],
    ["fred:DGS3MO", 1.3],
    ["fred:DGS6MO", 1.22],
    ["fred:DGS1", 1.12],
    ["fred:DGS2", 1.0],
    ["fred:DGS3", 0.78],
    ["fred:DGS5", 0.45],
    ["fred:DGS7", 0.2],
    ["fred:DGS20", -0.24],
    ["fred:DGS30", -0.35],
  ];
  for (const [sid, slopeW] of tenorOffsets) {
    const pts = dgs10Pts.map((pt, idx) => {
      const slope = curvePts[idx]?.value ?? 0.5;
      const val = Math.max(0.05, Math.round((pt.value - slope * slopeW) * 100) / 100);
      return { observedAt: pt.observedAt, value: val };
    });
    map.set(sid, pts);
  }
  map.set("fred:UNRATE", unratePts);
  map.set("fred:SAHMREALTIME", sahmPts);
  map.set("fred:CPIAUCSL", cpiPts);

  return map;
}

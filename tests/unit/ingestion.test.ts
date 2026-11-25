import { describe, expect, it } from "vitest";
import { SERIES_MAP } from "@/config/series-catalog";
import { createDbConnection } from "@/db";
import { buildIndicatorTilesFromSeriesMap, upsertSeriesPayload } from "@/lib/ingestion/store";
import {
  computeAllDerivedPayloads,
  computeCapeNowcast,
  computeDistanceFromSma,
  computeMonthlyYoY,
} from "@/lib/providers/derived";
import { FredMacroProvider } from "@/lib/providers/fred";
import { sanitizeUrlSecrets } from "@/lib/providers/types";

describe("idempotent ingestion, missing-key degradation, and derived math", () => {
  it("runs ingestion twice with zero duplicate rows in series_points", () => {
    const { sqlite } = createDbConnection(":memory:");
    try {
      const meta = SERIES_MAP.get("cboe:VIX")!;
      const payload = {
        seriesId: meta.seriesId,
        provider: meta.provider,
        externalId: meta.externalId,
        name: meta.name,
        category: meta.category,
        unit: meta.unit,
        frequency: meta.frequency,
        sourceName: meta.sourceName,
        sourceUrl: meta.sourceUrl,
        isDelayed: false,
        lastVerifiedAt: meta.lastVerifiedAt,
        points: [
          { observedAt: "2026-11-24T00:00:00.000Z", value: 16.1, rawUnit: "pts" },
          { observedAt: "2026-11-25T00:00:00.000Z", value: 15.85, rawUnit: "pts" },
        ],
      };

      upsertSeriesPayload(payload, sqlite);
      // Second run with overlapping date and one updated value
      upsertSeriesPayload(
        {
          ...payload,
          points: [
            { observedAt: "2026-11-25T00:00:00.000Z", value: 15.9, rawUnit: "pts" },
            { observedAt: "2026-11-26T00:00:00.000Z", value: 16.4, rawUnit: "pts" },
          ],
        },
        sqlite
      );

      const countRow = sqlite
        .prepare("SELECT COUNT(*) AS cnt FROM series_points WHERE series_id = ?")
        .get("cboe:VIX") as { cnt: number };
      expect(countRow.cnt).toBe(3);

      const updatedRow = sqlite
        .prepare("SELECT value FROM series_points WHERE series_id = ? AND observed_at = ?")
        .get("cboe:VIX", "2026-11-25T00:00:00.000Z") as { value: number };
      expect(updatedRow.value).toBe(15.9);
    } finally {
      sqlite.close();
    }
  });

  it("degrades gracefully with N/A and key_missing when FRED_API_KEY and fallback are disabled", async () => {
    const fred = new FredMacroProvider("", false);
    const result = await fred.fetchWithAudit(["BAMLH0A0HYM2"]);
    expect(result.payloads).toEqual([]);
    expect(result.errors[0]).toContain("FRED_API_KEY");

    const map = new Map<string, Array<{ observedAt: string; value: number }>>();
    const now = Date.parse("2026-11-25T12:00:00.000Z");
    map.set("cboe:VIX", [
      { observedAt: "2026-11-24T00:00:00.000Z", value: 16.2 },
      { observedAt: "2026-11-25T00:00:00.000Z", value: 15.8 },
    ]);

    const tiles = buildIndicatorTilesFromSeriesMap(map, { hasFredKey: false, nowMs: now });
    const hyOas = tiles.find((t) => t.id === "hy_oas")!;
    const vix = tiles.find((t) => t.id === "vix_cboe")!;

    expect(hyOas.value).toBeNull();
    expect(hyOas.status).toBe("key_missing");
    expect(hyOas.isStale).toBe(true);

    expect(vix.value).toBe(15.8);
    expect(vix.change1d).toBe(-0.4);
    expect(vix.status).toBe("fresh");
  });

  it("computes CAPE nowcast, 200-DMA distance, CPI YoY, and Net Liquidity accurately", () => {
    const capeNow = computeCapeNowcast(
      [{ observedAt: "2026-10-01T00:00:00.000Z", value: 35 }],
      [{ observedAt: "2026-10-01T00:00:00.000Z", value: 5500 }],
      [{ observedAt: "2026-11-25T00:00:00.000Z", value: 6050 }]
    );
    expect(capeNow[0]?.value).toBe(38.5);

    const flat200 = Array.from({ length: 200 }, (_, i) => ({
      observedAt: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
      value: i === 199 ? 110 : 100,
    }));
    // Replace observedAt strictly ascending
    const asc200 = flat200.map((p, i) => ({
      observedAt: new Date(Date.UTC(2025, 0, 1 + i)).toISOString(),
      value: p.value,
    }));
    const dist = computeDistanceFromSma(asc200, 200);
    expect(dist[0]?.value).toBeGreaterThan(9.8);

    const cpiPoints = Array.from({ length: 13 }, (_, m) => ({
      observedAt: new Date(Date.UTC(2025, m, 1)).toISOString(),
      value: m === 12 ? 309 : 300,
    }));
    const yoy = computeMonthlyYoY(cpiPoints);
    expect(yoy[0]?.value).toBe(3);

    const store = new Map<string, Array<{ observedAt: string; value: number }>>([
      ["fred:WALCL", [{ observedAt: "2026-11-20T00:00:00.000Z", value: 7000 }]],
      ["fred:WTREGEN", [{ observedAt: "2026-11-20T00:00:00.000Z", value: 800 }]],
      ["fred:RRPONTSYD", [{ observedAt: "2026-11-20T00:00:00.000Z", value: 200 }]],
      ["fred:DGS10", [{ observedAt: "2026-11-20T00:00:00.000Z", value: 4.0 }]],
      ["yahoo:SPY_TRAILING_PE", [{ observedAt: "2026-11-25T00:00:00.000Z", value: 25 }]],
    ]);
    const derived = computeAllDerivedPayloads(store, { value: 20, asOfDate: "2026-11-25" });
    const netLiq = derived.find((d) => d.seriesId === "derived:NET_LIQUIDITY");
    const erp = derived.find((d) => d.seriesId === "derived:EQUITY_RISK_PREMIUM");

    expect(netLiq?.points.at(-1)?.value).toBe(6000);
    // 100/20 = 5.0% earnings yield minus 4.0% 10Y yield = 1.0%
    expect(erp?.points.at(-1)?.value).toBe(1);

    // Without manual Forward P/E, fallback to SPY Trailing P/E (100/25 - 4.0 = 0.0%)
    const fallbackDerived = computeAllDerivedPayloads(store, null);
    const fallbackErp = fallbackDerived.find((d) => d.seriesId === "derived:EQUITY_RISK_PREMIUM");
    expect(fallbackErp?.points.at(-1)?.value).toBe(0);
  });

  it("redacts API keys and tokens from audit URLs", () => {
    const clean = sanitizeUrlSecrets(
      "https://api.stlouisfed.org/fred/series/observations?series_id=DGS10&api_key=mysecret123&file_type=json"
    );
    expect(clean).not.toContain("mysecret123");
    expect(clean).toContain("api_key=REDACTED");
  });
});

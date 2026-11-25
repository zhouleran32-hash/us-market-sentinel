import YahooFinance from "yahoo-finance2";
import { z } from "zod";
import { SERIES_MAP, YAHOO_MARKET_SYMBOLS, type SeriesCatalogEntry } from "@/config/series-catalog";
import type {
  MarketDataProvider,
  NormalizedPoint,
  NormalizedSeriesPayload,
} from "@/lib/providers/types";

export const YahooChartQuoteRowSchema = z.object({
  date: z.union([z.date(), z.string(), z.number()]),
  close: z.number().nullable().optional(),
  adjclose: z.number().nullable().optional(),
});

export const YahooChartResultSchema = z.object({
  meta: z
    .object({
      symbol: z.string().optional(),
      regularMarketPrice: z.number().nullable().optional(),
      regularMarketTime: z.union([z.date(), z.number(), z.string()]).optional(),
    })
    .optional(),
  quotes: z.array(YahooChartQuoteRowSchema),
});

function toIsoDateKey(dateInput: Date | string | number): string | null {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return null;
  return `${dt.toISOString().slice(0, 10)}T00:00:00.000Z`;
}

export function parseYahooChartPayload(
  rawResult: unknown,
  meta: SeriesCatalogEntry
): NormalizedPoint[] {
  const parsed = YahooChartResultSchema.parse(rawResult);
  const byDay = new Map<string, number>();

  for (const row of parsed.quotes) {
    const val = row.close;
    if (typeof val !== "number" || !Number.isFinite(val)) continue;
    if (val < meta.sanityRange.min || val > meta.sanityRange.max) continue;

    const isoDay = toIsoDateKey(row.date);
    if (!isoDay) continue;
    byDay.set(isoDay, Math.round(val * 10_000) / 10_000);
  }

  // If regularMarketPrice is present and passes sanity checks, stamp today's live delayed bar.
  const latestPrice = parsed.meta?.regularMarketPrice;
  const latestTime = parsed.meta?.regularMarketTime;
  if (
    typeof latestPrice === "number" &&
    Number.isFinite(latestPrice) &&
    latestPrice >= meta.sanityRange.min &&
    latestPrice <= meta.sanityRange.max &&
    latestTime
  ) {
    const latestDay = toIsoDateKey(latestTime);
    if (latestDay) {
      byDay.set(latestDay, Math.round(latestPrice * 10_000) / 10_000);
    }
  }

  return Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([observedAt, value]) => ({
      observedAt,
      value,
      rawUnit: meta.rawUnit,
    }));
}

export interface YahooFetchBatchResult {
  payloads: NormalizedSeriesPayload[];
  rawCaptures: Array<{
    endpoint: string;
    seriesId: string;
    statusCode: number;
    payloadText: string;
    errorMessage?: string;
  }>;
  failedSymbols: string[];
  errors: string[];
}

export class YahooMarketProvider implements MarketDataProvider {
  readonly name = "yahoo" as const;

  private client = new YahooFinance({
    suppressNotices: ["yahooSurvey", "ripHistorical"],
  });

  async fetchMarketSeries(
    symbols: string[] = YAHOO_MARKET_SYMBOLS,
    rangeDays = 365
  ): Promise<NormalizedSeriesPayload[]> {
    const batch = await this.fetchWithAudit(symbols, rangeDays);
    return batch.payloads;
  }

  async fetchWithAudit(
    symbols: string[] = YAHOO_MARKET_SYMBOLS,
    rangeDays = 365
  ): Promise<YahooFetchBatchResult> {
    const period1 = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000);
    const payloads: NormalizedSeriesPayload[] = [];
    const rawCaptures: YahooFetchBatchResult["rawCaptures"] = [];
    const failedSymbols: string[] = [];
    const errors: string[] = [];

    // Respect Yahoo unofficial limits using concurrency of 2 and gentle spacing.
    const concurrency = 2;
    for (let i = 0; i < symbols.length; i += concurrency) {
      const slice = symbols.slice(i, i + concurrency);
      const results = await Promise.all(
        slice.map(async (symbol) => {
          const catalogId = `yahoo:${symbol}`;
          const meta = SERIES_MAP.get(catalogId);
          if (!meta) return null;

          const endpoint = `yahoo-finance2://chart/${encodeURIComponent(symbol)}?days=${rangeDays}`;
          try {
            const raw = await this.client.chart(
              symbol,
              { period1, interval: "1d" },
              { validateResult: false }
            );
            const points = parseYahooChartPayload(raw, meta);

            rawCaptures.push({
              endpoint,
              seriesId: catalogId,
              statusCode: 200,
              payloadText: JSON.stringify({
                symbol,
                count: points.length,
                latest: points.at(-1) ?? null,
              }),
            });

            return {
              seriesId: meta.seriesId,
              provider: meta.provider,
              externalId: meta.externalId,
              name: meta.name,
              category: meta.category,
              unit: meta.unit,
              frequency: meta.frequency,
              sourceName: meta.sourceName,
              sourceUrl: meta.sourceUrl,
              isDelayed: true,
              lastVerifiedAt: meta.lastVerifiedAt,
              points,
            } satisfies NormalizedSeriesPayload;
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Yahoo fetch failed";
            failedSymbols.push(symbol);
            errors.push(`${symbol}: ${msg}`);
            rawCaptures.push({
              endpoint,
              seriesId: catalogId,
              statusCode: 500,
              payloadText: "",
              errorMessage: msg,
            });
            return null;
          }
        })
      );

      for (const item of results) {
        if (item) payloads.push(item);
      }

      if (i + concurrency < symbols.length) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }

    return { payloads, rawCaptures, failedSymbols, errors };
  }

  /**
   * Fetch live SPY Trailing P/E (quote) and SPY Options Put/Call Volume Ratio (options)
   * so Valuation ERP proxy and Volatility Put/Call remain populated when CBOE CSV is blocked.
   */
  async fetchSpyExtras(): Promise<{
    payloads: NormalizedSeriesPayload[];
    errors: string[];
  }> {
    const payloads: NormalizedSeriesPayload[] = [];
    const errors: string[] = [];
    const todayIso = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;

    try {
      const q = await this.client.quote("SPY", {}, { validateResult: false });
      const pe =
        typeof q?.trailingPE === "number" && Number.isFinite(q.trailingPE) ? q.trailingPE : null;
      const peMeta = SERIES_MAP.get("yahoo:SPY_TRAILING_PE");
      if (pe !== null && peMeta && pe >= peMeta.sanityRange.min && pe <= peMeta.sanityRange.max) {
        payloads.push({
          seriesId: peMeta.seriesId,
          provider: peMeta.provider,
          externalId: peMeta.externalId,
          name: peMeta.name,
          category: peMeta.category,
          unit: peMeta.unit,
          frequency: peMeta.frequency,
          sourceName: peMeta.sourceName,
          sourceUrl: peMeta.sourceUrl,
          isDelayed: true,
          lastVerifiedAt: peMeta.lastVerifiedAt,
          points: [{ observedAt: todayIso, value: Math.round(pe * 100) / 100, rawUnit: "x" }],
        });
      }
    } catch (err) {
      errors.push(`SPY quote P/E: ${err instanceof Error ? err.message : "failed"}`);
    }

    try {
      const opt = (await this.client.options("SPY", {}, { validateResult: false })) as {
        options?: Array<{
          calls?: Array<{ volume?: number }>;
          puts?: Array<{ volume?: number }>;
        }>;
      };
      const chain = opt?.options?.[0];
      const callVol = (chain?.calls ?? []).reduce((s, c) => s + (c.volume ?? 0), 0);
      const putVol = (chain?.puts ?? []).reduce((s, p) => s + (p.volume ?? 0), 0);
      const pcMeta = SERIES_MAP.get("cboe:PUT_CALL");
      if (callVol > 0 && pcMeta) {
        const ratio = Math.round((putVol / callVol) * 1000) / 1000;
        if (ratio >= pcMeta.sanityRange.min && ratio <= pcMeta.sanityRange.max) {
          payloads.push({
            seriesId: pcMeta.seriesId,
            provider: pcMeta.provider,
            externalId: pcMeta.externalId,
            name: pcMeta.name,
            category: pcMeta.category,
            unit: pcMeta.unit,
            frequency: pcMeta.frequency,
            sourceName: pcMeta.sourceName,
            sourceUrl: pcMeta.sourceUrl,
            isDelayed: true,
            lastVerifiedAt: pcMeta.lastVerifiedAt,
            points: [{ observedAt: todayIso, value: ratio, rawUnit: "ratio" }],
          });
        }
      }
    } catch (err) {
      errors.push(`SPY options Put/Call: ${err instanceof Error ? err.message : "failed"}`);
    }

    return { payloads, errors };
  }
}

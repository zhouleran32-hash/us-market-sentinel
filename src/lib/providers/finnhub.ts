import { z } from "zod";
import { SERIES_MAP, type SeriesCatalogEntry } from "@/config/series-catalog";
import { fetchWithRetry } from "@/lib/providers/http";
import type {
  MarketDataProvider,
  NormalizedPoint,
  NormalizedSeriesPayload,
} from "@/lib/providers/types";

export const FinnhubQuoteSchema = z.object({
  c: z.number().finite(), // Current price
  t: z.number().int().positive(), // Unix timestamp in seconds
});

export function parseFinnhubQuotePayload(
  rawJson: unknown,
  meta: SeriesCatalogEntry
): NormalizedPoint[] {
  const parsed = FinnhubQuoteSchema.parse(rawJson);
  if (parsed.c <= 0) return [];
  if (parsed.c < meta.sanityRange.min || parsed.c > meta.sanityRange.max) {
    return [];
  }
  const isoDay = new Date(parsed.t * 1000).toISOString().slice(0, 10);
  return [
    {
      observedAt: `${isoDay}T00:00:00.000Z`,
      value: Math.round(parsed.c * 10_000) / 10_000,
      rawUnit: meta.rawUnit,
    },
  ];
}

/**
 * Keyed fallback for US ETF/stock quotes when Yahoo Finance fails or rate-limits.
 * Note: Finnhub free tier supports quote endpoints (not index symbols like ^GSPC).
 */
export class FinnhubFallbackProvider implements MarketDataProvider {
  readonly name = "finnhub" as const;

  constructor(private readonly apiKey: string | undefined = process.env.FINNHUB_API_KEY) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async fetchMarketSeries(symbols: string[]): Promise<NormalizedSeriesPayload[]> {
    if (!this.isConfigured()) return [];

    const payloads: NormalizedSeriesPayload[] = [];
    for (const symbol of symbols) {
      // Finnhub free /quote supports equity/ETF tickers, skip index caret/futures symbols.
      if (symbol.startsWith("^") || symbol.includes("=") || symbol.includes(".")) continue;
      const catalogId = `yahoo:${symbol}`;
      const meta = SERIES_MAP.get(catalogId);
      if (!meta) continue;

      const url = new URL("https://finnhub.io/api/v1/quote");
      url.searchParams.set("symbol", symbol);
      url.searchParams.set("token", this.apiKey!.trim());

      const res = await fetchWithRetry(url.toString(), { timeoutMs: 8_000, retries: 1 });
      if (!res.ok) continue;

      try {
        const json: unknown = JSON.parse(res.text);
        const points = parseFinnhubQuotePayload(json, meta);
        if (points.length === 0) continue;

        payloads.push({
          seriesId: meta.seriesId,
          provider: "yahoo",
          externalId: meta.externalId,
          name: meta.name,
          category: meta.category,
          unit: meta.unit,
          frequency: meta.frequency,
          sourceName: `Finnhub Fallback (${symbol})`,
          sourceUrl: `https://finnhub.io/`,
          isDelayed: true,
          lastVerifiedAt: meta.lastVerifiedAt,
          points,
        });
      } catch {
        continue;
      }
    }

    return payloads;
  }
}

import { z } from "zod";

export const ProviderNameSchema = z.enum([
  "fred",
  "yahoo",
  "cboe",
  "shiller",
  "ssga",
  "sec_edgar",
  "finnhub",
  "news_official",
  "news_sec",
  "news_rss",
  "derived",
  "manual",
]);

export type ProviderName = z.infer<typeof ProviderNameSchema>;

export const SeriesFrequencySchema = z.enum([
  "intraday",
  "daily",
  "weekly",
  "monthly",
  "quarterly",
]);

export type SeriesFrequency = z.infer<typeof SeriesFrequencySchema>;

export const NormalizedPointSchema = z.object({
  observedAt: z.string().min(8),
  value: z.number().finite(),
  rawUnit: z.string().min(1),
});

export type NormalizedPoint = z.infer<typeof NormalizedPointSchema>;

export const NormalizedSeriesPayloadSchema = z.object({
  seriesId: z.string().min(1),
  provider: ProviderNameSchema,
  externalId: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  unit: z.string().min(1),
  frequency: SeriesFrequencySchema,
  sourceName: z.string().min(1),
  sourceUrl: z.string().url(),
  isDelayed: z.boolean(),
  lastVerifiedAt: z.string().min(8),
  points: z.array(NormalizedPointSchema),
});

export type NormalizedSeriesPayload = z.infer<typeof NormalizedSeriesPayloadSchema>;

export interface ProviderSyncOutcome {
  provider: ProviderName;
  status: "healthy" | "degraded" | "unconfigured" | "open_circuit";
  seriesUpdated: number;
  pointsUpserted: number;
  latencyMs: number;
  error?: string;
}

/** Provider interface contract per SPEC.md section 2.2 */
export interface MarketDataProvider {
  readonly name: ProviderName;
  fetchMarketSeries(symbols: string[], rangeDays: number): Promise<NormalizedSeriesPayload[]>;
}

export interface MacroProvider {
  readonly name: ProviderName;
  fetchMacroSeries(seriesIds: string[], lookbackYears?: number): Promise<NormalizedSeriesPayload[]>;
}

export interface NewsArticleRaw {
  source: string;
  title: string;
  url: string;
  publishedAtUtc: string;
  snippet: string;
}

export interface NewsProvider {
  readonly name: string;
  fetchLatestStories(): Promise<NewsArticleRaw[]>;
}

export interface OptionContractQuote {
  contractSymbol: string;
  type: "call" | "put";
  strike: number;
  expiration: string;
  bid: number;
  ask: number;
  lastPrice: number;
  volume: number;
  openInterest: number;
  impliedVolatility: number;
}

export interface OptionsProvider {
  readonly name: string;
  fetchChain(symbol: string): Promise<OptionContractQuote[]>;
}

export interface LLMProvider {
  readonly name: "gemini" | "anthropic";
  completeJson<T>(systemPrompt: string, userPrompt: string, schema: z.ZodType<T>): Promise<T>;
}

/** Remove API keys/tokens from URLs before persisting raw audit logs or errors. */
export function sanitizeUrlSecrets(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of ["api_key", "apikey", "token", "key", "auth"]) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, "REDACTED");
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(/(api_key|apikey|token)=([^&\s]+)/gi, "$1=REDACTED");
  }
}

import { z } from "zod";
import {
  FRED_SERIES_IDS,
  SERIES_MAP,
  type SeriesCatalogEntry,
  type UnitTransform,
} from "@/config/series-catalog";
import { fetchWithRetry } from "@/lib/providers/http";
import type {
  MacroProvider,
  NormalizedPoint,
  NormalizedSeriesPayload,
} from "@/lib/providers/types";

export const FredObservationsResponseSchema = z.object({
  realtime_start: z.string().optional(),
  realtime_end: z.string().optional(),
  observation_start: z.string().optional(),
  observation_end: z.string().optional(),
  units: z.string().optional(),
  observations: z.array(
    z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      value: z.string(),
    })
  ),
});

export function convertFredValue(rawValue: number, transform: UnitTransform): number {
  switch (transform) {
    case "percent_to_bps":
      // FRED reports spreads in percent (e.g., 3.52 -> 352 basis points).
      return Math.round(rawValue * 100 * 100) / 100;
    case "millions_to_billions":
      // FRED liquidity series (WALCL, WTREGEN, RRPONTSYD) report in millions of USD.
      return Math.round((rawValue / 1000) * 1000) / 1000;
    case "none":
      return rawValue;
  }
}

export function parseFredObservationsPayload(
  rawJson: unknown,
  meta: SeriesCatalogEntry
): NormalizedPoint[] {
  const parsed = FredObservationsResponseSchema.parse(rawJson);
  const points: NormalizedPoint[] = [];

  for (const obs of parsed.observations) {
    const trimmed = obs.value.trim();
    if (trimmed === "." || trimmed === "") continue;
    const rawNum = Number(trimmed);
    if (!Number.isFinite(rawNum)) continue;

    const converted = convertFredValue(rawNum, meta.transform);
    if (converted < meta.sanityRange.min || converted > meta.sanityRange.max) {
      continue;
    }

    points.push({
      observedAt: `${obs.date}T00:00:00.000Z`,
      value: converted,
      rawUnit: meta.rawUnit,
    });
  }

  return points;
}

export interface FredFetchBatchResult {
  payloads: NormalizedSeriesPayload[];
  rawCaptures: Array<{
    endpoint: string;
    seriesId: string;
    statusCode: number;
    payloadText: string;
    errorMessage?: string;
  }>;
  errors: string[];
}

export class FredMacroProvider implements MacroProvider {
  readonly name = "fred" as const;

  constructor(private readonly apiKey: string | undefined = process.env.FRED_API_KEY) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async fetchMacroSeries(
    seriesIds: string[] = FRED_SERIES_IDS,
    lookbackYears = 5
  ): Promise<NormalizedSeriesPayload[]> {
    const batch = await this.fetchWithAudit(seriesIds, lookbackYears);
    return batch.payloads;
  }

  async fetchWithAudit(
    seriesIds: string[] = FRED_SERIES_IDS,
    lookbackYears = 5
  ): Promise<FredFetchBatchResult> {
    if (!this.isConfigured()) {
      return {
        payloads: [],
        rawCaptures: [],
        errors: ["FRED_API_KEY is not set in .env.local."],
      };
    }

    const startDate = new Date();
    startDate.setUTCFullYear(startDate.getUTCFullYear() - lookbackYears);
    const observationStart = startDate.toISOString().slice(0, 10);

    const payloads: NormalizedSeriesPayload[] = [];
    const rawCaptures: FredFetchBatchResult["rawCaptures"] = [];
    const errors: string[] = [];

    // Fetch modestly concurrently (3 at a time) to respect FRED's rate limit.
    const batchSize = 3;
    for (let i = 0; i < seriesIds.length; i += batchSize) {
      const slice = seriesIds.slice(i, i + batchSize);
      const results = await Promise.all(
        slice.map(async (externalId) => {
          const catalogId = `fred:${externalId}`;
          const meta = SERIES_MAP.get(catalogId);
          if (!meta) return null;

          const url = new URL("https://api.stlouisfed.org/fred/series/observations");
          url.searchParams.set("series_id", externalId);
          url.searchParams.set("api_key", this.apiKey!.trim());
          url.searchParams.set("file_type", "json");
          url.searchParams.set("observation_start", observationStart);
          url.searchParams.set("sort_order", "asc");

          const res = await fetchWithRetry(url.toString(), { timeoutMs: 12_000, retries: 2 });
          if (!res.ok) {
            rawCaptures.push({
              endpoint: res.sanitizedUrl,
              seriesId: catalogId,
              statusCode: res.status,
              payloadText: res.text.slice(0, 2000),
              errorMessage: res.error,
            });
            errors.push(`${externalId}: ${res.error ?? `HTTP ${res.status}`}`);
            return null;
          }

          try {
            const json: unknown = JSON.parse(res.text);
            const points = parseFredObservationsPayload(json, meta);
            rawCaptures.push({
              endpoint: res.sanitizedUrl,
              seriesId: catalogId,
              statusCode: res.status,
              payloadText: res.text.slice(0, 4000),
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
              isDelayed: meta.isDelayed,
              lastVerifiedAt: meta.lastVerifiedAt,
              points,
            } satisfies NormalizedSeriesPayload;
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Invalid FRED JSON";
            rawCaptures.push({
              endpoint: res.sanitizedUrl,
              seriesId: catalogId,
              statusCode: res.status,
              payloadText: res.text.slice(0, 2000),
              errorMessage: msg,
            });
            errors.push(`${externalId}: ${msg}`);
            return null;
          }
        })
      );

      for (const item of results) {
        if (item) payloads.push(item);
      }
    }

    return { payloads, rawCaptures, errors };
  }
}

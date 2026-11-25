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

export function parseFredPublicCsv(
  csvText: string,
  meta: SeriesCatalogEntry,
  observationStart?: string
): NormalizedPoint[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new Error(`FRED CSV for ${meta.externalId} contained no rows.`);
  }

  const header = lines[0]!.split(",").map((h) => h.trim().toLowerCase());
  if (!header[0]?.includes("date")) {
    throw new Error(`FRED CSV for ${meta.externalId} missing date header.`);
  }

  const points: NormalizedPoint[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i]!.split(",");
    const dateStr = cols[0]?.trim();
    const valStr = cols[1]?.trim();
    if (!dateStr || !valStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    if (observationStart && dateStr < observationStart) continue;
    if (valStr === ".") continue;

    const rawNum = Number(valStr);
    if (!Number.isFinite(rawNum)) continue;
    const converted = convertFredValue(rawNum, meta.transform);
    if (converted < meta.sanityRange.min || converted > meta.sanityRange.max) continue;

    points.push({
      observedAt: `${dateStr}T00:00:00.000Z`,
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
  usedPublicCsvFallback: boolean;
}

export class FredMacroProvider implements MacroProvider {
  readonly name = "fred" as const;

  constructor(
    private readonly apiKey: string | undefined = process.env.FRED_API_KEY,
    private readonly allowPublicCsvFallback: boolean = process.env
      .FRED_ALLOW_PUBLIC_CSV_FALLBACK !== "false"
  ) {}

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
    const hasKey = this.isConfigured();
    if (!hasKey && !this.allowPublicCsvFallback) {
      return {
        payloads: [],
        rawCaptures: [],
        errors: ["FRED_API_KEY is not set in .env.local."],
        usedPublicCsvFallback: false,
      };
    }

    const startDate = new Date();
    startDate.setUTCFullYear(startDate.getUTCFullYear() - lookbackYears);
    const observationStart = startDate.toISOString().slice(0, 10);

    const payloads: NormalizedSeriesPayload[] = [];
    const rawCaptures: FredFetchBatchResult["rawCaptures"] = [];
    const errors: string[] = [];
    let usedPublicCsvFallback = false;

    const batchSize = 3;
    for (let i = 0; i < seriesIds.length; i += batchSize) {
      const slice = seriesIds.slice(i, i + batchSize);
      const results = await Promise.all(
        slice.map(async (externalId) => {
          const catalogId = `fred:${externalId}`;
          const meta = SERIES_MAP.get(catalogId);
          if (!meta) return null;

          // Primary: Official FRED JSON API when FRED_API_KEY is present
          if (hasKey) {
            const url = new URL("https://api.stlouisfed.org/fred/series/observations");
            url.searchParams.set("series_id", externalId);
            url.searchParams.set("api_key", this.apiKey!.trim());
            url.searchParams.set("file_type", "json");
            url.searchParams.set("observation_start", observationStart);
            url.searchParams.set("sort_order", "asc");

            const res = await fetchWithRetry(url.toString(), { timeoutMs: 12_000, retries: 2 });
            if (res.ok) {
              try {
                const json: unknown = JSON.parse(res.text);
                const points = parseFredObservationsPayload(json, meta);
                rawCaptures.push({
                  endpoint: res.sanitizedUrl,
                  seriesId: catalogId,
                  statusCode: res.status,
                  payloadText: res.text.slice(0, 3000),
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
                errors.push(`${externalId}: ${msg}`);
              }
            }
          }

          // Fallback: Official FRED public fredgraph.csv endpoint (no key needed)
          if (this.allowPublicCsvFallback) {
            usedPublicCsvFallback = true;
            const csvUrl = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(externalId)}`;
            const csvRes = await fetchWithRetry(csvUrl, { timeoutMs: 12_000, retries: 1 });
            if (!csvRes.ok || csvRes.text.trim().startsWith("<")) {
              const msg = csvRes.error ?? `HTTP ${csvRes.status}`;
              rawCaptures.push({
                endpoint: csvRes.sanitizedUrl,
                seriesId: catalogId,
                statusCode: csvRes.status,
                payloadText: csvRes.text.slice(0, 1000),
                errorMessage: msg,
              });
              errors.push(`${externalId}: ${msg}`);
              return null;
            }

            try {
              const points = parseFredPublicCsv(csvRes.text, meta, observationStart);
              rawCaptures.push({
                endpoint: csvRes.sanitizedUrl,
                seriesId: catalogId,
                statusCode: csvRes.status,
                payloadText: csvRes.text.slice(0, 1500),
              });
              return {
                seriesId: meta.seriesId,
                provider: meta.provider,
                externalId: meta.externalId,
                name: meta.name,
                category: meta.category,
                unit: meta.unit,
                frequency: meta.frequency,
                sourceName: `${meta.sourceName} CSV`,
                sourceUrl: meta.sourceUrl,
                isDelayed: false,
                lastVerifiedAt: meta.lastVerifiedAt,
                points,
              } satisfies NormalizedSeriesPayload;
            } catch (err) {
              const msg = err instanceof Error ? err.message : "Invalid FRED CSV";
              errors.push(`${externalId}: ${msg}`);
              return null;
            }
          }

          return null;
        })
      );

      for (const item of results) {
        if (item) payloads.push(item);
      }
    }

    return { payloads, rawCaptures, errors, usedPublicCsvFallback };
  }
}

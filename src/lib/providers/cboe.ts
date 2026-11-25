import { z } from "zod";
import { SERIES_MAP, type SeriesCatalogEntry } from "@/config/series-catalog";
import { fetchWithRetry } from "@/lib/providers/http";
import type { NormalizedPoint, NormalizedSeriesPayload } from "@/lib/providers/types";

const CboeRowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  value: z.number().finite(),
});

function normalizeCboeDate(rawDate: string): string | null {
  const trimmed = rawDate.trim();
  // MM/DD/YYYY -> YYYY-MM-DD
  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slashMatch) {
    const [, mm, dd, yyyy] = slashMatch;
    if (mm && dd && yyyy) {
      return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
    }
  }
  // YYYY-MM-DD (used by GitHub datasets/finance-vix mirror)
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function parseCboeCsv(csvText: string, meta: SeriesCatalogEntry): NormalizedPoint[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error(`CBOE CSV for ${meta.externalId} contained no data rows.`);
  }

  const headerParts = lines[0]!.split(",").map((h) => h.trim().toUpperCase());
  const dateIdx = headerParts.indexOf("DATE");
  if (dateIdx < 0) {
    throw new Error(`CBOE CSV for ${meta.externalId} missing DATE column.`);
  }

  let valueIdx = headerParts.indexOf("CLOSE");
  if (valueIdx < 0) valueIdx = headerParts.indexOf(meta.externalId.toUpperCase());
  if (valueIdx < 0 && headerParts.length >= 2) valueIdx = headerParts.length - 1;
  if (valueIdx < 0) {
    throw new Error(`CBOE CSV for ${meta.externalId} missing value column.`);
  }

  const points: NormalizedPoint[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i]!.split(",");
    const rawDate = cols[dateIdx];
    const rawVal = cols[valueIdx];
    if (!rawDate || !rawVal) continue;

    const isoDate = normalizeCboeDate(rawDate);
    const num = Number(rawVal.trim());
    if (!isoDate || !Number.isFinite(num)) continue;
    if (num < meta.sanityRange.min || num > meta.sanityRange.max) continue;

    const validated = CboeRowSchema.parse({ date: isoDate, value: num });
    points.push({
      observedAt: `${validated.date}T00:00:00.000Z`,
      value: Math.round(validated.value * 10_000) / 10_000,
      rawUnit: meta.rawUnit,
    });
  }

  return points.sort((a, b) => a.observedAt.localeCompare(b.observedAt));
}

const CBOE_SOURCES: Array<{
  seriesId: string;
  primaryUrl: string;
  fallbackUrl?: string;
}> = [
  {
    seriesId: "cboe:VIX",
    primaryUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv",
    fallbackUrl: "https://raw.githubusercontent.com/datasets/finance-vix/main/data/vix-daily.csv",
  },
  {
    seriesId: "cboe:VIX9D",
    primaryUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX9D_History.csv",
  },
  {
    seriesId: "cboe:VIX3M",
    primaryUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX3M_History.csv",
  },
  {
    seriesId: "cboe:VVIX",
    primaryUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/VVIX_History.csv",
  },
  {
    seriesId: "cboe:SKEW",
    primaryUrl: "https://cdn.cboe.com/api/global/us_indices/daily_prices/SKEW_History.csv",
  },
];

export interface CboeFetchBatchResult {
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

export async function fetchCboeAll(lookbackDays = 730): Promise<CboeFetchBatchResult> {
  const cutoffIso = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000).toISOString();
  const payloads: NormalizedSeriesPayload[] = [];
  const rawCaptures: CboeFetchBatchResult["rawCaptures"] = [];
  const errors: string[] = [];

  for (const spec of CBOE_SOURCES) {
    const meta = SERIES_MAP.get(spec.seriesId);
    if (!meta) continue;

    let res = await fetchWithRetry(spec.primaryUrl, { timeoutMs: 10_000, retries: 1 });
    if ((!res.ok || res.text.trim().startsWith("<")) && spec.fallbackUrl) {
      res = await fetchWithRetry(spec.fallbackUrl, { timeoutMs: 10_000, retries: 1 });
    }

    if (!res.ok || res.text.trim().startsWith("<")) {
      const msg = res.error ?? "CBOE returned non-CSV response";
      errors.push(`${meta.externalId}: ${msg}`);
      rawCaptures.push({
        endpoint: res.sanitizedUrl,
        seriesId: meta.seriesId,
        statusCode: res.status,
        payloadText: res.text.slice(0, 1000),
        errorMessage: msg,
      });
      continue;
    }

    try {
      const allPoints = parseCboeCsv(res.text, meta);
      const filtered =
        lookbackDays > 0 ? allPoints.filter((pt) => pt.observedAt >= cutoffIso) : allPoints;

      rawCaptures.push({
        endpoint: res.sanitizedUrl,
        seriesId: meta.seriesId,
        statusCode: res.status,
        payloadText: res.text.slice(0, 1500),
      });

      payloads.push({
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
        points: filtered,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "CBOE CSV parse failure";
      errors.push(`${meta.externalId}: ${msg}`);
      rawCaptures.push({
        endpoint: res.sanitizedUrl,
        seriesId: meta.seriesId,
        statusCode: res.status,
        payloadText: res.text.slice(0, 1000),
        errorMessage: msg,
      });
    }
  }

  return { payloads, rawCaptures, errors };
}

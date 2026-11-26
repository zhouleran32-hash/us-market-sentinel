import * as XLSX from "xlsx";
import { z } from "zod";
import { SERIES_MAP } from "@/config/series-catalog";
import { fetchWithRetry } from "@/lib/providers/http";
import type { NormalizedPoint, NormalizedSeriesPayload } from "@/lib/providers/types";

const ShillerRowSchema = z.object({
  observedAt: z.string().regex(/^\d{4}-\d{2}-01T00:00:00\.000Z$/),
  spPrice: z.number().positive(),
  cape: z.number().positive().nullable(),
});

const SHILLER_LANDING_URL = "https://shillerdata.com/";
const SHILLER_FALLBACK_URLS = [
  "https://img1.wsimg.com/blobby/go/e5e77e0b-59d1-44d9-ab25-4763ac982e53/downloads/ie_data.xls",
  "http://www.econ.yale.edu/~shiller/data/ie_data.xls",
];

/**
 * Convert Shiller's YYYY.MM numeric date (e.g., 1871.1 -> Oct 1871, 2024.09 -> Sep 2024)
 * to a UTC ISO date string on the 1st of that month.
 */
export function parseShillerYearMonth(rawDate: unknown): string | null {
  if (typeof rawDate !== "number" || !Number.isFinite(rawDate)) return null;
  const year = Math.floor(rawDate);
  const month = Math.round((rawDate - year) * 100);
  if (year < 1871 || year > 2100 || month < 1 || month > 12) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-01T00:00:00.000Z`;
}

export interface ParsedShillerWorkbook {
  pricePoints: NormalizedPoint[];
  capePoints: NormalizedPoint[];
  cpiPoints: NormalizedPoint[];
  ratePoints: NormalizedPoint[];
  trpPoints: NormalizedPoint[];
}

export function parseShillerWorkbook(buffer: ArrayBuffer): ParsedShillerWorkbook {
  const wb = XLSX.read(buffer, { type: "array" });
  const sheet = wb.Sheets["Data"];
  if (!sheet) {
    throw new Error("Shiller workbook is missing the 'Data' sheet.");
  }

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true });
  const priceMeta = SERIES_MAP.get("shiller:SP_PRICE")!;
  const capeMeta = SERIES_MAP.get("shiller:CAPE")!;
  const cpiMeta = SERIES_MAP.get("shiller:CPI");
  const rateMeta = SERIES_MAP.get("shiller:RATE");
  const trpMeta = SERIES_MAP.get("shiller:TRP");

  let headerRowIdx = -1;
  let dateCol = 0;
  let priceCol = 1;
  let cpiCol = 4;
  let rateCol = 6;
  let trpCol = 9;
  let capeCol = 12;

  for (let i = 0; i < Math.min(20, rows.length); i += 1) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const normalized = row.map((cell) =>
      String(cell ?? "")
        .trim()
        .toUpperCase()
    );
    if (normalized.includes("DATE") && normalized.includes("P") && normalized.includes("CAPE")) {
      headerRowIdx = i;
      dateCol = normalized.indexOf("DATE");
      priceCol = normalized.indexOf("P");
      if (normalized.includes("CPI")) cpiCol = normalized.indexOf("CPI");
      const rateMatch = normalized.findIndex((c) => c === "RATE" || c.startsWith("RATE "));
      if (rateMatch >= 0) rateCol = rateMatch;
      const directTrp = normalized.findIndex(
        (c) => c === "TRP" || c === "TRPRICE" || c === "REAL TOTAL RETURN PRICE"
      );
      if (directTrp >= 0) {
        trpCol = directTrp;
      } else if (i >= 2) {
        const prev1 = Array.isArray(rows[i - 1]) ? rows[i - 1]! : [];
        const prev2 = Array.isArray(rows[i - 2]) ? rows[i - 2]! : [];
        const trPriceIdx = normalized.findIndex((c, idx) => {
          const above1 = String(prev1[idx] ?? "").toUpperCase();
          const above2 = String(prev2[idx] ?? "").toUpperCase();
          return c === "PRICE" && (above1.includes("RETURN") || above2.includes("TOTAL"));
        });
        if (trPriceIdx >= 0) trpCol = trPriceIdx;
      }
      capeCol = normalized.indexOf("CAPE");
      break;
    }
  }

  if (headerRowIdx < 0) {
    throw new Error("Could not locate header columns (Date, P, CAPE) in Shiller Data sheet.");
  }

  const pricePoints: NormalizedPoint[] = [];
  const capePoints: NormalizedPoint[] = [];
  const cpiPoints: NormalizedPoint[] = [];
  const ratePoints: NormalizedPoint[] = [];
  const trpPoints: NormalizedPoint[] = [];

  for (let i = headerRowIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const observedAt = parseShillerYearMonth(row[dateCol]);
    if (!observedAt) continue;

    const rawPrice = Number(row[priceCol]);
    if (!Number.isFinite(rawPrice)) continue;
    if (rawPrice < priceMeta.sanityRange.min || rawPrice > priceMeta.sanityRange.max) continue;

    const rawCapeCell = row[capeCol];
    const parsedCape =
      typeof rawCapeCell === "number" &&
      Number.isFinite(rawCapeCell) &&
      rawCapeCell >= capeMeta.sanityRange.min &&
      rawCapeCell <= capeMeta.sanityRange.max
        ? Math.round(rawCapeCell * 1000) / 1000
        : null;

    const validated = ShillerRowSchema.parse({
      observedAt,
      spPrice: Math.round(rawPrice * 10_000) / 10_000,
      cape: parsedCape,
    });

    pricePoints.push({
      observedAt: validated.observedAt,
      value: validated.spPrice,
      rawUnit: priceMeta.rawUnit,
    });

    if (validated.cape !== null) {
      capePoints.push({
        observedAt: validated.observedAt,
        value: validated.cape,
        rawUnit: capeMeta.rawUnit,
      });
    }

    const rawCpi = Number(row[cpiCol]);
    if (
      cpiMeta &&
      Number.isFinite(rawCpi) &&
      rawCpi >= cpiMeta.sanityRange.min &&
      rawCpi <= cpiMeta.sanityRange.max
    ) {
      cpiPoints.push({
        observedAt: validated.observedAt,
        value: Math.round(rawCpi * 1000) / 1000,
        rawUnit: cpiMeta.rawUnit,
      });
    }

    const rawRate = Number(row[rateCol]);
    if (
      rateMeta &&
      Number.isFinite(rawRate) &&
      rawRate >= rateMeta.sanityRange.min &&
      rawRate <= rateMeta.sanityRange.max
    ) {
      ratePoints.push({
        observedAt: validated.observedAt,
        value: Math.round(rawRate * 1000) / 1000,
        rawUnit: rateMeta.rawUnit,
      });
    }

    const rawTrp = Number(row[trpCol]);
    if (
      trpMeta &&
      Number.isFinite(rawTrp) &&
      rawTrp >= trpMeta.sanityRange.min &&
      rawTrp <= trpMeta.sanityRange.max
    ) {
      trpPoints.push({
        observedAt: validated.observedAt,
        value: Math.round(rawTrp * 10_000) / 10_000,
        rawUnit: trpMeta.rawUnit,
      });
    }
  }

  return {
    pricePoints: pricePoints.sort((a, b) => a.observedAt.localeCompare(b.observedAt)),
    capePoints: capePoints.sort((a, b) => a.observedAt.localeCompare(b.observedAt)),
    cpiPoints: cpiPoints.sort((a, b) => a.observedAt.localeCompare(b.observedAt)),
    ratePoints: ratePoints.sort((a, b) => a.observedAt.localeCompare(b.observedAt)),
    trpPoints: trpPoints.sort((a, b) => a.observedAt.localeCompare(b.observedAt)),
  };
}

export function extractShillerUrlsFromHtml(html: string): string[] {
  const candidates: string[] = [];
  const matches = html.match(/(?:https?:)?\/\/[^"'\s<>]+ie_data\.xls[^"'\s<>]*/gi);
  if (matches) {
    for (const m of matches) {
      const normalized = (m.startsWith("//") ? `https:${m}` : m).replace(/&amp;/g, "&");
      if (!candidates.includes(normalized)) candidates.push(normalized);
    }
  }
  return candidates;
}

async function resolveShillerXlsUrl(): Promise<string[]> {
  const candidates: string[] = [];
  try {
    const htmlRes = await fetchWithRetry(SHILLER_LANDING_URL, { timeoutMs: 8_000, retries: 0 });
    if (htmlRes.ok) {
      for (const url of extractShillerUrlsFromHtml(htmlRes.text)) {
        if (!candidates.includes(url)) candidates.push(url);
      }
    }
  } catch {
    // Fall back to known direct URLs cleanly.
  }

  for (const fallback of SHILLER_FALLBACK_URLS) {
    if (!candidates.includes(fallback)) candidates.push(fallback);
  }
  return candidates;
}

export async function fetchShillerSeries(lookbackMonths = 360): Promise<{
  payloads: NormalizedSeriesPayload[];
  endpoint: string;
  statusCode: number;
  error?: string;
}> {
  const urls = await resolveShillerXlsUrl();
  let lastStatus = 0;
  let lastError = "Failed to download Shiller dataset.";
  let usedUrl = urls[0] ?? SHILLER_FALLBACK_URLS[0]!;

  for (const url of urls) {
    const res = await fetchWithRetry(url, { timeoutMs: 20_000, retries: 1 });
    lastStatus = res.status;
    usedUrl = res.sanitizedUrl;

    if (!res.ok || res.buffer.byteLength < 10_000) {
      lastError = res.error ?? `HTTP ${res.status} (${res.buffer.byteLength} bytes)`;
      continue;
    }

    try {
      const parsed = parseShillerWorkbook(res.buffer);
      const priceSlice =
        lookbackMonths > 0 ? parsed.pricePoints.slice(-lookbackMonths) : parsed.pricePoints;
      const capeSlice =
        lookbackMonths > 0 ? parsed.capePoints.slice(-lookbackMonths) : parsed.capePoints;
      const cpiSlice =
        lookbackMonths > 0 ? parsed.cpiPoints.slice(-lookbackMonths) : parsed.cpiPoints;
      const rateSlice =
        lookbackMonths > 0 ? parsed.ratePoints.slice(-lookbackMonths) : parsed.ratePoints;
      const trpSlice =
        lookbackMonths > 0 ? parsed.trpPoints.slice(-lookbackMonths) : parsed.trpPoints;

      const spMeta = SERIES_MAP.get("shiller:SP_PRICE")!;
      const capeMeta = SERIES_MAP.get("shiller:CAPE")!;
      const cpiMeta = SERIES_MAP.get("shiller:CPI");
      const rateMeta = SERIES_MAP.get("shiller:RATE");
      const trpMeta = SERIES_MAP.get("shiller:TRP");

      const payloads: NormalizedSeriesPayload[] = [
        {
          seriesId: spMeta.seriesId,
          provider: spMeta.provider,
          externalId: spMeta.externalId,
          name: spMeta.name,
          category: spMeta.category,
          unit: spMeta.unit,
          frequency: spMeta.frequency,
          sourceName: spMeta.sourceName,
          sourceUrl: spMeta.sourceUrl,
          isDelayed: false,
          lastVerifiedAt: spMeta.lastVerifiedAt,
          points: priceSlice,
        },
        {
          seriesId: capeMeta.seriesId,
          provider: capeMeta.provider,
          externalId: capeMeta.externalId,
          name: capeMeta.name,
          category: capeMeta.category,
          unit: capeMeta.unit,
          frequency: capeMeta.frequency,
          sourceName: capeMeta.sourceName,
          sourceUrl: capeMeta.sourceUrl,
          isDelayed: false,
          lastVerifiedAt: capeMeta.lastVerifiedAt,
          points: capeSlice,
        },
      ];

      if (cpiMeta && cpiSlice.length > 0) {
        payloads.push({
          seriesId: cpiMeta.seriesId,
          provider: cpiMeta.provider,
          externalId: cpiMeta.externalId,
          name: cpiMeta.name,
          category: cpiMeta.category,
          unit: cpiMeta.unit,
          frequency: cpiMeta.frequency,
          sourceName: cpiMeta.sourceName,
          sourceUrl: cpiMeta.sourceUrl,
          isDelayed: false,
          lastVerifiedAt: cpiMeta.lastVerifiedAt,
          points: cpiSlice,
        });
      }

      if (rateMeta && rateSlice.length > 0) {
        payloads.push({
          seriesId: rateMeta.seriesId,
          provider: rateMeta.provider,
          externalId: rateMeta.externalId,
          name: rateMeta.name,
          category: rateMeta.category,
          unit: rateMeta.unit,
          frequency: rateMeta.frequency,
          sourceName: rateMeta.sourceName,
          sourceUrl: rateMeta.sourceUrl,
          isDelayed: false,
          lastVerifiedAt: rateMeta.lastVerifiedAt,
          points: rateSlice,
        });
      }

      if (trpMeta && trpSlice.length > 0) {
        payloads.push({
          seriesId: trpMeta.seriesId,
          provider: trpMeta.provider,
          externalId: trpMeta.externalId,
          name: trpMeta.name,
          category: trpMeta.category,
          unit: trpMeta.unit,
          frequency: trpMeta.frequency,
          sourceName: trpMeta.sourceName,
          sourceUrl: trpMeta.sourceUrl,
          isDelayed: false,
          lastVerifiedAt: trpMeta.lastVerifiedAt,
          points: trpSlice,
        });
      }

      return {
        endpoint: usedUrl,
        statusCode: res.status,
        payloads,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Failed to parse Shiller Excel workbook";
    }
  }

  return {
    payloads: [],
    endpoint: usedUrl,
    statusCode: lastStatus,
    error: lastError,
  };
}

import * as XLSX from "xlsx";
import { z } from "zod";
import { SERIES_MAP } from "@/config/series-catalog";
import { fetchWithRetry } from "@/lib/providers/http";
import type { NormalizedSeriesPayload } from "@/lib/providers/types";

const SSGA_SPY_HOLDINGS_URL =
  "https://www.ssga.com/us/en/intermediary/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx";

const SsgaTop10Schema = z.object({
  observedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/),
  top10WeightPct: z.number().min(5).max(85),
  topTickers: z.array(z.string()).length(10),
});

function parseAsOfDate(rows: unknown[][]): string {
  for (let i = 0; i < Math.min(8, rows.length); i += 1) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const joined = row.map((c) => String(c ?? "")).join(" ");
    const match = /As of\s+(\d{1,2}-[A-Za-z]{3}-\d{4})/i.exec(joined);
    if (match?.[1]) {
      const parsed = new Date(`${match[1]} UTC`);
      if (!Number.isNaN(parsed.getTime())) {
        return `${parsed.toISOString().slice(0, 10)}T00:00:00.000Z`;
      }
    }
  }
  return `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
}

export function parseSsgaHoldingsWorkbook(buffer: ArrayBuffer): z.infer<typeof SsgaTop10Schema> {
  const wb = XLSX.read(buffer, { type: "array" });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error("SSGA SPY workbook has no sheets.");
  }
  const sheet = wb.Sheets[firstSheetName]!;
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true });

  let headerIdx = -1;
  let tickerCol = -1;
  let nameCol = -1;
  let weightCol = -1;

  for (let i = 0; i < Math.min(15, rows.length); i += 1) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const cols = row.map((c) =>
      String(c ?? "")
        .trim()
        .toUpperCase()
    );
    if (cols.includes("WEIGHT") && cols.includes("TICKER")) {
      headerIdx = i;
      tickerCol = cols.indexOf("TICKER");
      nameCol = cols.indexOf("NAME");
      weightCol = cols.indexOf("WEIGHT");
      break;
    }
  }

  if (headerIdx < 0 || weightCol < 0 || tickerCol < 0) {
    throw new Error("Could not find Ticker/Weight header columns in SSGA SPY workbook.");
  }

  const holdings: Array<{ ticker: string; weight: number }> = [];
  for (let i = headerIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const ticker = String(row[tickerCol] ?? "").trim();
    const name =
      nameCol >= 0
        ? String(row[nameCol] ?? "")
            .trim()
            .toUpperCase()
        : "";
    const weight = Number(row[weightCol]);

    if (!ticker || ticker === "-" || name.includes("CASH")) continue;
    if (!Number.isFinite(weight) || weight <= 0 || weight > 30) continue;

    holdings.push({ ticker, weight });
  }

  holdings.sort((a, b) => b.weight - a.weight);
  const top10 = holdings.slice(0, 10);
  if (top10.length < 10) {
    throw new Error(`Expected at least 10 holdings in SSGA SPY workbook, found ${top10.length}.`);
  }

  const sum = top10.reduce((acc, item) => acc + item.weight, 0);
  const observedAt = parseAsOfDate(rows);

  return SsgaTop10Schema.parse({
    observedAt,
    top10WeightPct: Math.round(sum * 100) / 100,
    topTickers: top10.map((h) => h.ticker),
  });
}

export async function fetchSsgaSpyConcentration(): Promise<{
  payloads: NormalizedSeriesPayload[];
  endpoint: string;
  statusCode: number;
  summary?: { observedAt: string; top10WeightPct: number; topTickers: string[] };
  error?: string;
}> {
  const res = await fetchWithRetry(SSGA_SPY_HOLDINGS_URL, { timeoutMs: 12_000, retries: 1 });
  if (!res.ok) {
    return {
      payloads: [],
      endpoint: res.sanitizedUrl,
      statusCode: res.status,
      error: res.error,
    };
  }

  try {
    const parsed = parseSsgaHoldingsWorkbook(res.buffer);
    const meta = SERIES_MAP.get("ssga:SPY_TOP10_WEIGHT")!;
    return {
      endpoint: res.sanitizedUrl,
      statusCode: res.status,
      summary: parsed,
      payloads: [
        {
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
            {
              observedAt: parsed.observedAt,
              value: parsed.top10WeightPct,
              rawUnit: meta.rawUnit,
            },
          ],
        },
      ],
    };
  } catch (err) {
    return {
      payloads: [],
      endpoint: res.sanitizedUrl,
      statusCode: res.status,
      error: err instanceof Error ? err.message : "Failed to parse SSGA SPY workbook",
    };
  }
}

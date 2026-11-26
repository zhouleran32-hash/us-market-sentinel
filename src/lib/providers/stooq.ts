import { z } from "zod";
import { fetchWithRetry } from "@/lib/providers/http";

const StooqCsvRowSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  close: z.number().positive(),
});

export interface StooqPoint {
  date: string;
  close: number;
}

export function parseStooqDailyCsv(csvText: string): StooqPoint[] {
  const lines = csvText
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headerCols = lines[0]!.split(",").map((h) => h.trim().toLowerCase());
  const dateIdx = headerCols.indexOf("date");
  const closeIdx = headerCols.indexOf("close");
  if (dateIdx < 0 || closeIdx < 0) return [];

  const out: StooqPoint[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i]!.split(",");
    const dateRaw = cols[dateIdx]?.trim();
    const closeRaw = Number(cols[closeIdx]);
    if (!dateRaw || !Number.isFinite(closeRaw) || closeRaw <= 0) continue;
    const parsed = StooqCsvRowSchema.safeParse({ date: dateRaw, close: closeRaw });
    if (parsed.success) {
      out.push(parsed.data);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchStooqSpxRecent(limit = 30): Promise<{
  ok: boolean;
  points: StooqPoint[];
  endpoint: string;
  error?: string;
}> {
  const endpoint = "https://stooq.com/q/d/l/?s=%5Espx&i=d";
  const res = await fetchWithRetry(endpoint, { timeoutMs: 10_000, retries: 1 });
  if (!res.ok) {
    return { ok: false, points: [], endpoint, error: res.error ?? `HTTP ${res.status}` };
  }
  const parsed = parseStooqDailyCsv(res.text);
  if (parsed.length === 0) {
    return { ok: false, points: [], endpoint, error: "Stooq returned no valid ^spx rows." };
  }
  return {
    ok: true,
    points: parsed.slice(-limit),
    endpoint,
  };
}

import { z } from "zod";
import { fetchWithRetry } from "@/lib/providers/http";

export const SecFactPointSchema = z.object({
  end: z.string(),
  val: z.number().finite(),
  form: z.string().optional(),
  filed: z.string().optional(),
  fy: z.number().optional(),
  fp: z.string().optional(),
});

export const SecCompanyFactsSchema = z.object({
  cik: z.union([z.number(), z.string()]),
  entityName: z.string(),
  facts: z.object({
    "us-gaap": z
      .record(
        z.string(),
        z.object({
          label: z.string().optional(),
          units: z.record(z.string(), z.array(SecFactPointSchema)).optional(),
        })
      )
      .optional(),
  }),
});

export interface ParsedSecFundamentals {
  cik: string;
  entityName: string;
  latestRevenueUsd: number | null;
  latestNetIncomeUsd: number | null;
  latestOperatingCashFlowUsd: number | null;
  latestLongTermDebtUsd: number | null;
  asOfDate: string | null;
}

function pickLatestAnnualOrQuarterly(
  usGaap: NonNullable<z.infer<typeof SecCompanyFactsSchema>["facts"]["us-gaap"]>,
  tagNames: string[]
): { val: number; end: string } | null {
  for (const tag of tagNames) {
    const entry = usGaap[tag];
    const usdList = entry?.units?.USD;
    if (!usdList || usdList.length === 0) continue;
    const annual = usdList
      .filter((row) => row.form === "10-K" || row.form === "10-Q")
      .sort((a, b) => a.end.localeCompare(b.end));
    const latest = annual.at(-1) ?? usdList.at(-1);
    if (latest) return { val: latest.val, end: latest.end };
  }
  return null;
}

export function parseSecCompanyFacts(rawJson: unknown): ParsedSecFundamentals {
  const parsed = SecCompanyFactsSchema.parse(rawJson);
  const usGaap = parsed.facts["us-gaap"] ?? {};

  const rev = pickLatestAnnualOrQuarterly(usGaap, [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "Revenues",
    "SalesRevenueNet",
  ]);
  const netInc = pickLatestAnnualOrQuarterly(usGaap, ["NetIncomeLoss"]);
  const ocf = pickLatestAnnualOrQuarterly(usGaap, ["NetCashProvidedByUsedInOperatingActivities"]);
  const debt = pickLatestAnnualOrQuarterly(usGaap, ["LongTermDebtNoncurrent", "LongTermDebt"]);

  return {
    cik: String(parsed.cik).padStart(10, "0"),
    entityName: parsed.entityName,
    latestRevenueUsd: rev?.val ?? null,
    latestNetIncomeUsd: netInc?.val ?? null,
    latestOperatingCashFlowUsd: ocf?.val ?? null,
    latestLongTermDebtUsd: debt?.val ?? null,
    asOfDate: rev?.end ?? netInc?.end ?? null,
  };
}

let lastSecCallMs = 0;

/**
 * Fetch SEC EDGAR companyfacts respecting SEC fair-access rules:
 * custom User-Agent with contact email and max 10 requests/second.
 */
export async function fetchSecCompanyFacts(cikNumber: string): Promise<{
  ok: boolean;
  statusCode: number;
  endpoint: string;
  data?: ParsedSecFundamentals;
  error?: string;
}> {
  const userAgent =
    process.env.SEC_USER_AGENT?.trim() || "CrashRiskCommandCenter contact@example.com";
  const paddedCik = cikNumber.replace(/\D/g, "").padStart(10, "0");
  const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${paddedCik}.json`;

  const elapsed = Date.now() - lastSecCallMs;
  if (elapsed < 125) {
    await new Promise((resolve) => setTimeout(resolve, 125 - elapsed));
  }
  lastSecCallMs = Date.now();

  const res = await fetchWithRetry(url, {
    timeoutMs: 12_000,
    retries: 1,
    headers: { "User-Agent": userAgent },
  });

  if (!res.ok) {
    return { ok: false, statusCode: res.status, endpoint: res.sanitizedUrl, error: res.error };
  }

  try {
    const json: unknown = JSON.parse(res.text);
    const data = parseSecCompanyFacts(json);
    return { ok: true, statusCode: res.status, endpoint: res.sanitizedUrl, data };
  } catch (err) {
    return {
      ok: false,
      statusCode: res.status,
      endpoint: res.sanitizedUrl,
      error: err instanceof Error ? err.message : "Invalid SEC companyfacts JSON",
    };
  }
}

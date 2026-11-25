import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { SERIES_MAP } from "@/config/series-catalog";
import { parseCboeCsv } from "@/lib/providers/cboe";
import { parseFinnhubQuotePayload } from "@/lib/providers/finnhub";
import {
  convertFredValue,
  parseFredObservationsPayload,
  parseFredPublicCsv,
} from "@/lib/providers/fred";
import { parseSecCompanyFacts } from "@/lib/providers/sec-edgar";
import { parseShillerWorkbook, parseShillerYearMonth } from "@/lib/providers/shiller";
import { parseSsgaHoldingsWorkbook } from "@/lib/providers/ssga";
import { parseYahooChartPayload } from "@/lib/providers/yahoo";

function readFixture(name: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), "tests/fixtures", name), "utf8");
}

function toArrayBuffer(uint8: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(uint8.byteLength);
  copy.set(uint8);
  return copy.buffer;
}

describe("external data parsers, Zod validation, unit conversion, and sanity bounds", () => {
  it("parses FRED credit spreads, converts percent to basis points, skips '.' and out-of-range values", () => {
    const raw = JSON.parse(readFixture("fred-baml.json")) as unknown;
    const meta = SERIES_MAP.get("fred:BAMLH0A0HYM2")!;
    const pts = parseFredObservationsPayload(raw, meta);

    expect(pts).toEqual([
      { observedAt: "2026-11-20T00:00:00.000Z", value: 352, rawUnit: "%" },
      { observedAt: "2026-11-22T00:00:00.000Z", value: 358, rawUnit: "%" },
      { observedAt: "2026-11-24T00:00:00.000Z", value: 349, rawUnit: "%" },
    ]);

    // Millions -> Billions conversion check (WALCL, WTREGEN, RRPONTSYD)
    expect(convertFredValue(7_125_400, "millions_to_billions")).toBe(7125.4);
  });

  it("parses official FRED public fredgraph CSV fallback, skipping '.', old dates, and invalid values", () => {
    const csv = [
      "observation_date,BAMLH0A0HYM2",
      "2020-01-01,3.40",
      "2026-11-20,3.52",
      "2026-11-21,.",
      "2026-11-22,4.15",
      "2026-11-23,999.0",
    ].join("\n");
    const meta = SERIES_MAP.get("fred:BAMLH0A0HYM2")!;
    const pts = parseFredPublicCsv(csv, meta, "2026-11-01");
    expect(pts).toEqual([
      { observedAt: "2026-11-20T00:00:00.000Z", value: 352, rawUnit: "%" },
      { observedAt: "2026-11-22T00:00:00.000Z", value: 415, rawUnit: "%" },
    ]);
  });

  it("parses Yahoo Finance chart payload, ignores nulls/out-of-range values, and applies regularMarketPrice", () => {
    const raw = JSON.parse(readFixture("yahoo-chart.json")) as unknown;
    const meta = SERIES_MAP.get("yahoo:^GSPC")!;
    const pts = parseYahooChartPayload(raw, meta);

    expect(pts).toEqual([
      { observedAt: "2026-11-21T00:00:00.000Z", value: 5998.12, rawUnit: "pts" },
      { observedAt: "2026-11-24T00:00:00.000Z", value: 6021.35, rawUnit: "pts" },
      { observedAt: "2026-11-25T00:00:00.000Z", value: 6045.5, rawUnit: "pts" },
    ]);
  });

  it("parses Finnhub fallback quote and validates sanity range", () => {
    const raw = JSON.parse(readFixture("finnhub-quote.json")) as unknown;
    const meta = SERIES_MAP.get("yahoo:SPY")!;
    const pts = parseFinnhubQuotePayload(raw, meta);
    expect(pts.length).toBe(1);
    expect(pts[0]?.value).toBe(602.45);
  });

  it("parses CBOE CSV dates cleanly and rejects out-of-range volatility spikes", () => {
    const csv = readFixture("cboe-vix.csv");
    const meta = SERIES_MAP.get("cboe:VIX")!;
    const pts = parseCboeCsv(csv, meta);

    expect(pts).toEqual([
      { observedAt: "2026-11-20T00:00:00.000Z", value: 16.25, rawUnit: "pts" },
      { observedAt: "2026-11-21T00:00:00.000Z", value: 15.95, rawUnit: "pts" },
      { observedAt: "2026-11-24T00:00:00.000Z", value: 15.4, rawUnit: "pts" },
    ]);
  });

  it("parses Robert Shiller YYYY.MM dates (.01 vs .1) and Data sheet CAPE", () => {
    expect(parseShillerYearMonth(1871.01)).toBe("1871-01-01T00:00:00.000Z");
    expect(parseShillerYearMonth(1871.1)).toBe("1871-10-01T00:00:00.000Z");
    expect(parseShillerYearMonth(2024.09)).toBe("2024-09-01T00:00:00.000Z");

    const wb = XLSX.utils.book_new();
    const sheetData = [
      ["Shiller Online Data"],
      [],
      ["Date", "P", "D", "E", "CPI", "Fraction", "Rate", "RP", "RD", "TRP", "RE", "RSE", "CAPE"],
      [1871.01, 4.44, 0.26, 0.4, 12.46, 1871.04, 5.32, 112, 6, 112, 10, 10, "NA"],
      [2024.09, 5520.07, 73, 200, 314.8, 2024.71, 3.84, 5520, 73, 3673704.92, 200, 200, 35.23],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheetData), "Data");
    const rawBuf = XLSX.write(wb, { type: "buffer", bookType: "xls" }) as Uint8Array;

    const parsed = parseShillerWorkbook(toArrayBuffer(rawBuf));
    expect(parsed.pricePoints).toHaveLength(2);
    expect(parsed.capePoints).toEqual([
      { observedAt: "2024-09-01T00:00:00.000Z", value: 35.23, rawUnit: "x" },
    ]);
    expect(parsed.trpPoints).toEqual([
      { observedAt: "1871-01-01T00:00:00.000Z", value: 112, rawUnit: "index" },
      { observedAt: "2024-09-01T00:00:00.000Z", value: 3673704.92, rawUnit: "index" },
    ]);
  });

  it("parses SSGA SPY holdings workbook and computes top-10 weight excluding cash", () => {
    const wb = XLSX.utils.book_new();
    const rows: unknown[][] = [
      ["Fund Name:", "SPDR S&P 500 ETF Trust"],
      ["Holdings:", "As of 24-Nov-2026"],
      [],
      [
        "Name",
        "Ticker",
        "Identifier",
        "SEDOL",
        "Weight",
        "Sector",
        "Shares Held",
        "Local Currency",
      ],
      ["US DOLLAR", "-", "-", "-", 0.25, "-", 1000, "USD"],
      ["APPLE INC", "AAPL", "x", "x", 8.0, "-", 100, "USD"],
      ["NVIDIA CORP", "NVDA", "x", "x", 6.0, "-", 100, "USD"],
      ["MICROSOFT CORP", "MSFT", "x", "x", 5.5, "-", 100, "USD"],
      ["AMAZON", "AMZN", "x", "x", 4.0, "-", 100, "USD"],
      ["ALPHABET A", "GOOGL", "x", "x", 2.5, "-", 100, "USD"],
      ["META", "META", "x", "x", 2.4, "-", 100, "USD"],
      ["BROADCOM", "AVGO", "x", "x", 2.1, "-", 100, "USD"],
      ["ALPHABET C", "GOOG", "x", "x", 2.0, "-", 100, "USD"],
      ["TESLA", "TSLA", "x", "x", 1.8, "-", 100, "USD"],
      ["BERKSHIRE", "BRK.B", "x", "x", 1.7, "-", 100, "USD"],
      ["JPMORGAN", "JPM", "x", "x", 1.2, "-", 100, "USD"],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "holdings");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Uint8Array;

    const parsed = parseSsgaHoldingsWorkbook(toArrayBuffer(buf));
    expect(parsed.observedAt).toBe("2026-11-24T00:00:00.000Z");
    expect(parsed.top10WeightPct).toBe(36);
  });

  it("parses SEC EDGAR companyfacts JSON safely", () => {
    const raw = JSON.parse(readFixture("sec-companyfacts.json")) as unknown;
    const parsed = parseSecCompanyFacts(raw);
    expect(parsed.cik).toBe("0000320193");
    expect(parsed.entityName).toBe("Apple Inc.");
    expect(parsed.latestRevenueUsd).toBe(412_500_000_000);
    expect(parsed.latestNetIncomeUsd).toBe(104_200_000_000);
    expect(parsed.asOfDate).toBe("2026-09-26");
  });
});

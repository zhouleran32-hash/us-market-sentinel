import { NextResponse, type NextRequest } from "next/server";
import { SERIES_MAP } from "@/config/series-catalog";
import { buildDemoSeriesMap } from "@/lib/ingestion/demo-data";
import { loadSeriesRange } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";

const VALID_RANGES = new Set(["1M", "6M", "1Y", "5Y", "MAX"]);

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const decodedId = decodeURIComponent(id);
  const meta = SERIES_MAP.get(decodedId);
  if (!meta) {
    return NextResponse.json({ error: "Unknown series id." }, { status: 404 });
  }

  const rawRange = req.nextUrl.searchParams.get("range")?.toUpperCase() ?? "1Y";
  const range = (VALID_RANGES.has(rawRange) ? rawRange : "1Y") as "1M" | "6M" | "1Y" | "5Y" | "MAX";

  const appMode = getAppMode();
  let points: Array<{ time: string; value: number }>;

  if (appMode.mode === "DEMO") {
    const demoMap = buildDemoSeriesMap();
    const all = demoMap.get(decodedId) ?? [];
    const sliceLen = range === "1M" ? 30 : range === "6M" ? 180 : range === "1Y" ? 365 : all.length;
    points = all.slice(-sliceLen).map((p) => ({
      time: p.observedAt.slice(0, 10),
      value: p.value,
    }));
  } else {
    points = loadSeriesRange(decodedId, range);
  }

  return NextResponse.json({
    series: meta,
    range,
    points,
  });
}

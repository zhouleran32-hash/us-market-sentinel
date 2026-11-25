import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDb, getSqlite } from "@/db";
import * as schema from "@/db/schema";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import {
  loadPredictionDashboardPayload,
  recordDailyPredictionSnapshot,
  resolveDuePredictions,
} from "@/lib/predictions/engine";

export const dynamic = "force-dynamic";

const CreateUserPredictionSchema = z.object({
  horizonDays: z.number().int().min(7).max(730),
  callType: z.enum(["drawdown_10pct", "drawdown_20pct", "positive_return"]),
  predictedProbPct: z.number().min(1).max(99),
  thesisNote: z.string().trim().min(4).max(300),
});

export async function GET() {
  try {
    return NextResponse.json(loadPredictionDashboardPayload());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load prediction log" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    if (body.action === "resolve_now") {
      recordDailyPredictionSnapshot();
      const counts = resolveDuePredictions();
      return NextResponse.json({
        ...counts,
        ...loadPredictionDashboardPayload(),
      });
    }

    const parsed = CreateUserPredictionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid prediction entry", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const pointsMap =
      getAppMode().mode === "DEMO"
        ? buildDemoHistorySeriesMap()
        : loadAllSeriesPointsMap(getSqlite());
    const spxLatest = pointsMap.get("yahoo:^GSPC")?.at(-1);
    const asOfDate = spxLatest?.observedAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
    const spxAtEntry = spxLatest?.value ?? 5900;

    getDb()
      .insert(schema.userPredictions)
      .values({
        createdAtUtc: new Date().toISOString(),
        asOfDate,
        horizonDays: parsed.data.horizonDays,
        callType: parsed.data.callType,
        predictedProbPct: parsed.data.predictedProbPct,
        spxAtEntry: Number(spxAtEntry.toFixed(2)),
        thesisNote: parsed.data.thesisNote,
        status: "pending",
      })
      .run();

    return NextResponse.json(loadPredictionDashboardPayload());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save prediction" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Invalid prediction id" }, { status: 400 });
    }
    const db = getDb();
    db.delete(schema.userPredictions).where(eq(schema.userPredictions.id, id)).run();
    return NextResponse.json(loadPredictionDashboardPayload());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Delete failed" },
      { status: 500 }
    );
  }
}

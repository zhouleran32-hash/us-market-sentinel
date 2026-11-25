import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSqlite } from "@/db";
import { buildDemoHistorySeriesMap } from "@/lib/ingestion/demo-data";
import { loadAllSeriesPointsMap } from "@/lib/ingestion/store";
import { getAppMode } from "@/lib/mode";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";
import { computeCompositeRiskFromSeriesMap } from "@/lib/risk/scoring";
import { getScenarioCustomizationSettings } from "@/lib/scenarios/snapshots";
import {
  evaluateStressScenario,
  runReverseStressTest,
  StressShockInputSchema,
} from "@/lib/scenarios/stress-lab";

export const dynamic = "force-dynamic";

const StressRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("shocks"),
    shocks: StressShockInputSchema,
  }),
  z.object({
    mode: z.literal("reverse"),
    targetScore: z.number().min(6).max(9.8).optional().default(9.0),
  }),
]);

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = StressRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const isDemo = getAppMode().mode === "DEMO";
  const pointsMap = isDemo ? buildDemoHistorySeriesMap() : loadAllSeriesPointsMap(getSqlite());
  const phase3 = getPhase3CachedBundle();
  const evalDate = phase3.asOfDate;
  const baseRisk = computeCompositeRiskFromSeriesMap(pointsMap, { asOfDate: evalDate });
  const { mediumWeights } = getScenarioCustomizationSettings();

  if (parsed.data.mode === "reverse") {
    const result = runReverseStressTest({
      pointsMap,
      baseRisk,
      calibration: phase3.calibration,
      analogs: phase3.analogs,
      mediumWeights,
      targetScore: parsed.data.targetScore,
      asOfDate: evalDate,
    });
    return NextResponse.json(result);
  }

  const result = evaluateStressScenario({
    pointsMap,
    baseRisk,
    calibration: phase3.calibration,
    analogs: phase3.analogs,
    shocks: parsed.data.shocks,
    mediumWeights,
    asOfDate: evalDate,
  });

  return NextResponse.json(result);
}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAppMode } from "@/lib/mode";
import {
  getPhase4CachedBundle,
  getScenarioHistory,
  refreshPhase4ScenariosSnapshot,
  saveScenarioCustomizationSettings,
} from "@/lib/scenarios/snapshots";

export const dynamic = "force-dynamic";

const DriverWeightRecord = z.record(z.string(), z.number().min(0).max(3));

const UpdateSettingsSchema = z.object({
  mediumWeights: z
    .object({
      soft_landing: DriverWeightRecord.optional(),
      rate_shock: DriverWeightRecord.optional(),
      sector_credit_unwind: DriverWeightRecord.optional(),
      stagflation_grind: DriverWeightRecord.optional(),
      policy_pivot_rally: DriverWeightRecord.optional(),
    })
    .optional(),
  structuralNotes: z.record(z.string(), z.string().max(1200)).optional(),
});

export async function PATCH(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = UpdateSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const saved = saveScenarioCustomizationSettings({
    mediumWeights: parsed.data.mediumWeights as Parameters<
      typeof saveScenarioCustomizationSettings
    >[0]["mediumWeights"],
    structuralNotes: parsed.data.structuralNotes,
  });

  const bundle =
    getAppMode().mode === "DEMO" ? getPhase4CachedBundle() : refreshPhase4ScenariosSnapshot();
  const history = getScenarioHistory({ limit: 60 });

  return NextResponse.json({
    ok: true,
    settings: saved,
    bundle,
    history,
  });
}

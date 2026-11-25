import { NextResponse } from "next/server";
import {
  getPhase4CachedBundle,
  getScenarioCustomizationSettings,
  getScenarioHistory,
} from "@/lib/scenarios/snapshots";

export const dynamic = "force-dynamic";

export async function GET() {
  const bundle = getPhase4CachedBundle();
  const history = getScenarioHistory({ limit: 60 });
  const settings = getScenarioCustomizationSettings();

  return NextResponse.json({
    bundle,
    history,
    settings,
    generatedAtUtc: new Date().toISOString(),
  });
}

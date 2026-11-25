import { NextResponse } from "next/server";
import { getAppMode } from "@/lib/mode";
import { getPhase3CachedBundle } from "@/lib/risk/history-cache";

export const dynamic = "force-dynamic";

export async function GET() {
  const mode = getAppMode();
  const bundle = getPhase3CachedBundle();
  return NextResponse.json({
    mode: mode.mode,
    ...bundle,
  });
}

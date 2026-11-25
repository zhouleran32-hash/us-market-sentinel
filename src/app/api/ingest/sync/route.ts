import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { runIngestionSync, type SyncScope } from "@/lib/ingestion/sync";
import { getAppMode } from "@/lib/mode";

const SyncRequestSchema = z.object({
  scope: z.enum(["all", "yahoo", "fred", "cboe", "valuation"]).optional(),
});

export async function POST(req: NextRequest) {
  const appMode = getAppMode();
  if (appMode.mode === "DEMO") {
    return NextResponse.json(
      { error: "Cannot run live sync while APP_MODE=demo is forced." },
      { status: 400 }
    );
  }

  let scope: SyncScope = "all";
  try {
    const text = await req.text();
    if (text.trim()) {
      const parsed = SyncRequestSchema.safeParse(JSON.parse(text));
      if (parsed.success && parsed.data.scope) {
        scope = parsed.data.scope;
      }
    }
  } catch {
    return NextResponse.json({ error: "Invalid sync request payload." }, { status: 400 });
  }

  const outcomes = await runIngestionSync(scope, {
    forceBypassCircuit: true,
    marketLookbackDays: 365,
    fredLookbackYears: 5,
  });

  return NextResponse.json({
    ok: true,
    scope,
    outcomes,
    syncedAtUtc: new Date().toISOString(),
  });
}

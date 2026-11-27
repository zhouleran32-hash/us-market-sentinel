import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  evaluateQuantPromotion,
  getQuantPromotionSettings,
  loadLatestQuantRunsMap,
  loadQuantPromotionAuditLog,
  saveQuantPromotionDecision,
} from "@/lib/quant/promotion";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";

export const dynamic = "force-dynamic";

const QuantPromotionPatchSchema = z.object({
  allowValidatedQuantSignals: z.boolean(),
});

export async function GET() {
  const settings = getQuantPromotionSettings();
  const runsMap = loadLatestQuantRunsMap();
  const evaluation = evaluateQuantPromotion({
    runsMap,
    allowValidatedQuantSignals: settings.allowValidatedQuantSignals,
  });
  const auditLog = loadQuantPromotionAuditLog();

  return NextResponse.json({
    settings,
    evaluation,
    auditLog,
  });
}

export async function PATCH(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = QuantPromotionPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid promotion toggle payload." }, { status: 400 });
  }

  const saved = saveQuantPromotionDecision({
    allowValidatedQuantSignals: parsed.data.allowValidatedQuantSignals,
  });
  const risk = getRiskDashboardPayload();
  const auditLog = loadQuantPromotionAuditLog();

  return NextResponse.json({
    settings: saved.settings,
    evaluation: saved.evaluation,
    auditLog,
    risk,
  });
}

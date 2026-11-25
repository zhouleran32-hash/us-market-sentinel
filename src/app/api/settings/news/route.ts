import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAppMode } from "@/lib/mode";
import { getNewsSettings, loadNewsDashboardPayload, saveNewsSettings } from "@/lib/news/pipeline";
import { computeAndSaveRiskSnapshot, getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { refreshPhase4ScenariosSnapshot } from "@/lib/scenarios/snapshots";

export const dynamic = "force-dynamic";

const UpdateNewsSettingsSchema = z.object({
  overlayEnabled: z.boolean().optional(),
  llmProvider: z.enum(["gemini", "anthropic"]).optional(),
  dailyCallBudget: z.number().int().min(0).max(500).optional(),
  sourceToggles: z
    .object({
      fed_rss: z.boolean().optional(),
      bls_bea_rss: z.boolean().optional(),
      sec_edgar: z.boolean().optional(),
      google_news: z.boolean().optional(),
      yahoo_rss: z.boolean().optional(),
      gdelt: z.boolean().optional(),
      finnhub: z.boolean().optional(),
    })
    .optional(),
  sourceWeights: z.record(z.string(), z.number().min(0).max(3)).optional(),
});

export async function GET() {
  return NextResponse.json({ settings: getNewsSettings() });
}

export async function PATCH(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = UpdateNewsSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const saved = saveNewsSettings(parsed.data as Parameters<typeof saveNewsSettings>[0]);
  const payload = loadNewsDashboardPayload();

  if (getAppMode().mode === "LIVE") {
    computeAndSaveRiskSnapshot();
    const tilt = Math.max(-0.35, Math.min(0.35, payload.overlay.cappedOverlayPts * 0.45));
    refreshPhase4ScenariosSnapshot({
      newsOverlay: payload.overlay.cappedOverlayPts,
      newsTiltLogit: tilt,
    });
  }

  return NextResponse.json({
    ok: true,
    settings: saved,
    news: payload,
    risk: getRiskDashboardPayload(),
  });
}

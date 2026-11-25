import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { AlertChannelSettingsSchema } from "@/config/alerts";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import {
  evaluateAndDispatchAlerts,
  fireTestAlertEvent,
  loadAlertsDashboardPayload,
  saveAlertChannelSettings,
} from "@/lib/alerts/engine";
import { generateAndSaveDailyBriefing, loadNewsDashboardPayload } from "@/lib/news/pipeline";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getPhase4CachedBundle } from "@/lib/scenarios/snapshots";

export const dynamic = "force-dynamic";

const UpdateRuleSchema = z.object({
  ruleId: z.number().int().positive(),
  enabled: z.boolean().optional(),
  threshold: z.number().finite().optional(),
  cooldownMinutes: z.number().int().min(5).max(10_080).optional(),
});

export async function GET() {
  try {
    return NextResponse.json(loadAlertsDashboardPayload());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load alerts" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      eventId?: number;
      kind?: "morning" | "preopen" | "manual";
      summary?: string;
    };

    if (body.action === "test_alert") {
      await fireTestAlertEvent({ customSummary: body.summary });
      return NextResponse.json(loadAlertsDashboardPayload());
    }

    if (body.action === "evaluate") {
      await evaluateAndDispatchAlerts();
      return NextResponse.json(loadAlertsDashboardPayload());
    }

    if (body.action === "acknowledge" && typeof body.eventId === "number") {
      getDb()
        .update(schema.alertEvents)
        .set({ acknowledgedAtUtc: new Date().toISOString() })
        .where(eq(schema.alertEvents.id, body.eventId))
        .run();
      return NextResponse.json(loadAlertsDashboardPayload());
    }

    if (body.action === "generate_briefing") {
      const kind = body.kind === "preopen" ? "preopen" : "morning";
      await generateAndSaveDailyBriefing({
        risk: getRiskDashboardPayload(),
        scenarios: getPhase4CachedBundle(),
        news: loadNewsDashboardPayload(),
        kind,
      });
      return NextResponse.json(loadAlertsDashboardPayload());
    }

    return NextResponse.json({ error: "Unsupported alert action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Alert action failed" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    if ("settings" in body && body.settings) {
      const parsed = AlertChannelSettingsSchema.partial().safeParse(body.settings);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid alert settings" }, { status: 400 });
      }
      saveAlertChannelSettings(parsed.data);
      return NextResponse.json(loadAlertsDashboardPayload());
    }

    if ("rule" in body && body.rule) {
      const parsed = UpdateRuleSchema.safeParse(body.rule);
      if (!parsed.success) {
        return NextResponse.json({ error: "Invalid rule update" }, { status: 400 });
      }
      const patch: Partial<typeof schema.alertRules.$inferInsert> = {
        updatedAt: new Date().toISOString(),
      };
      if (parsed.data.enabled !== undefined) patch.enabled = parsed.data.enabled;
      if (parsed.data.threshold !== undefined) patch.threshold = parsed.data.threshold;
      if (parsed.data.cooldownMinutes !== undefined)
        patch.cooldownMinutes = parsed.data.cooldownMinutes;

      getDb()
        .update(schema.alertRules)
        .set(patch)
        .where(eq(schema.alertRules.id, parsed.data.ruleId))
        .run();

      return NextResponse.json(loadAlertsDashboardPayload());
    }

    return NextResponse.json({ error: "No update provided" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Update failed" },
      { status: 500 }
    );
  }
}

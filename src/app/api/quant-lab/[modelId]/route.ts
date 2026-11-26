import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { QUANT_MODEL_MAP } from "@/config/quant-models";
import { QuantServiceOfflineError } from "@/lib/quant/client";
import { loadQuantModelDetailPayload, runAndCacheQuantModel } from "@/lib/quant/store";

export const dynamic = "force-dynamic";

const RunSingleSchema = z.object({
  params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
  seed: z.number().int().min(0).max(999_999).optional(),
});

export async function GET(_req: NextRequest, context: { params: Promise<{ modelId: string }> }) {
  const { modelId } = await context.params;
  const payload = await loadQuantModelDetailPayload(modelId);
  if (!payload) {
    return NextResponse.json({ error: `Unknown Quant Lab model '${modelId}'` }, { status: 404 });
  }
  return NextResponse.json(payload);
}

export async function POST(req: NextRequest, context: { params: Promise<{ modelId: string }> }) {
  const { modelId } = await context.params;
  const def = QUANT_MODEL_MAP.get(modelId);
  if (!def) {
    return NextResponse.json({ error: `Unknown Quant Lab model '${modelId}'` }, { status: 404 });
  }

  try {
    const raw = (await req.json().catch(() => ({}))) as unknown;
    const parsed = RunSingleSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid model parameters", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Clamp numeric parameters strictly within documented control min/max bounds
    const safeParams: Record<string, number | string | boolean> = { ...def.defaultParams };
    if (parsed.data.params) {
      for (const ctrl of def.paramControls) {
        const candidate = parsed.data.params[ctrl.key];
        if (typeof candidate === "number" && Number.isFinite(candidate)) {
          safeParams[ctrl.key] = Math.min(ctrl.max, Math.max(ctrl.min, candidate));
        }
      }
    }

    const result = await runAndCacheQuantModel(modelId, safeParams, {
      seed: parsed.data.seed ?? 42,
    });
    const detail = await loadQuantModelDetailPayload(modelId);
    return NextResponse.json({ ok: true, result, detail });
  } catch (err) {
    if (err instanceof QuantServiceOfflineError) {
      return NextResponse.json({ offline: true, error: err.message }, { status: 503 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to run model" },
      { status: 500 }
    );
  }
}

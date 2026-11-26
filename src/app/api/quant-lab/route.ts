import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { QUANT_MODEL_DEFINITIONS } from "@/config/quant-models";
import { loadQuantOverviewPayload, refreshAllQuantModelsBatch } from "@/lib/quant/store";

export const dynamic = "force-dynamic";

const RunBatchBodySchema = z.object({
  modelIds: z.array(z.string()).optional(),
});

export async function GET() {
  try {
    const overview = await loadQuantOverviewPayload();
    return NextResponse.json(overview);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load Quant Lab overview" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const raw = (await req.json().catch(() => ({}))) as unknown;
    const parsed = RunBatchBodySchema.safeParse(raw);
    const modelIds =
      parsed.success && parsed.data.modelIds?.length
        ? parsed.data.modelIds
        : QUANT_MODEL_DEFINITIONS.map((m) => m.id);

    const batch = await refreshAllQuantModelsBatch({ modelIds });
    const overview = await loadQuantOverviewPayload();

    if (batch.offline) {
      return NextResponse.json(
        {
          offline: true,
          error: "Python quant service is offline.",
          batch,
          overview,
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      offline: false,
      batch,
      overview,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to run batch quant models" },
      { status: 500 }
    );
  }
}

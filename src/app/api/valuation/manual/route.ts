import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getManualValuationInputs, saveManualValuationInputs } from "@/lib/ingestion/store";
import { recomputeAndSaveDerivedSeries } from "@/lib/ingestion/sync";
import { computeAndSaveRiskSnapshot } from "@/lib/risk/snapshots";

const ManualValuationSchema = z.object({
  forwardPe: z.number().min(5).max(80).nullable(),
  forwardPeAsOf: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  nextFedMoveOddsNote: z.string().max(240).nullable().optional(),
});

export async function GET() {
  return NextResponse.json(getManualValuationInputs());
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = ManualValuationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid valuation values." },
      { status: 400 }
    );
  }

  const saved = saveManualValuationInputs({
    forwardPe: parsed.data.forwardPe,
    forwardPeAsOf: parsed.data.forwardPeAsOf,
    nextFedMoveOddsNote: parsed.data.nextFedMoveOddsNote ?? null,
  });
  recomputeAndSaveDerivedSeries();
  computeAndSaveRiskSnapshot();

  return NextResponse.json({ ok: true, inputs: saved });
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import {
  BALANCED_WEIGHTS,
  CategoryWeightsSchema,
  getCategoryWeights,
  saveCategoryWeights,
  WEIGHT_PRESETS,
  type WeightPresetId,
} from "@/lib/risk/weights";

const PutWeightsBodySchema = z.union([
  z.object({
    preset: z.enum(["balanced", "conservative", "aggressive"]),
  }),
  z.object({
    weights: CategoryWeightsSchema,
  }),
]);

export async function GET() {
  const weights = getCategoryWeights();
  return NextResponse.json({
    weights,
    defaults: BALANCED_WEIGHTS,
    presets: WEIGHT_PRESETS,
  });
}

export async function PUT(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = PutWeightsBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Category weights must total 100." },
      { status: 400 }
    );
  }

  const targetWeights =
    "preset" in parsed.data
      ? WEIGHT_PRESETS[parsed.data.preset as WeightPresetId].weights
      : parsed.data.weights;

  const savedWeights = saveCategoryWeights(targetWeights);
  const risk = getRiskDashboardPayload();

  return NextResponse.json({
    ok: true,
    weights: savedWeights,
    risk,
  });
}

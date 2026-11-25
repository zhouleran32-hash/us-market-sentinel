import { NextRequest, NextResponse } from "next/server";
import { analyzeOptionPayoff, PayoffLabInputSchema } from "@/lib/options/payoff";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = PayoffLabInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid Payoff Lab leg inputs",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }
    const result = analyzeOptionPayoff(parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to compute payoff" },
      { status: 500 }
    );
  }
}

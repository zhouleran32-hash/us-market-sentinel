import { NextResponse, type NextRequest } from "next/server";
import { runStrategyBacktest } from "@/lib/strategies/engine";
import { StrategyBacktestInputSchema } from "@/lib/strategies/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const parsed = StrategyBacktestInputSchema.safeParse({
    asset: sp.get("asset") ?? "SPY",
    ruleId: sp.get("ruleId") ?? "sma_200",
    txCostBps: sp.get("txCostBps") !== null ? Number(sp.get("txCostBps")) : 5,
    slippageBps: sp.get("slippageBps") !== null ? Number(sp.get("slippageBps")) : 0,
    param1: sp.get("param1") !== null ? Number(sp.get("param1")) : undefined,
    param2: sp.get("param2") !== null ? Number(sp.get("param2")) : undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid Strategy Lab parameters.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const result = runStrategyBacktest(parsed.data);
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = StrategyBacktestInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid Strategy Lab backtest request." }, { status: 400 });
  }

  const result = runStrategyBacktest(parsed.data);
  return NextResponse.json(result);
}

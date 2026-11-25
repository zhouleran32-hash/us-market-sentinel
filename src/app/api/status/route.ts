import { NextResponse } from "next/server";
import { getAppMode } from "@/lib/mode";
import { getUsMarketStatus } from "@/lib/time/market-hours";

export async function GET() {
  const now = new Date();
  return NextResponse.json({
    serverUtc: now.toISOString(),
    appMode: getAppMode(),
    marketStatus: getUsMarketStatus(now),
  });
}

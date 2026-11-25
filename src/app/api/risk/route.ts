import { NextResponse } from "next/server";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = getRiskDashboardPayload();
  return NextResponse.json({
    ...payload,
    generatedAtUtc: new Date().toISOString(),
  });
}

import { NextResponse } from "next/server";
import { getHistoryEpisodesPayload } from "@/lib/risk/history-cache";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = getHistoryEpisodesPayload();
  return NextResponse.json({
    ...payload,
    generatedAtUtc: new Date().toISOString(),
  });
}

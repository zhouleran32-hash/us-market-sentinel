import { NextRequest, NextResponse } from "next/server";
import { loadOpportunitiesDashboardPayload } from "@/lib/opportunities/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const rawOverride = req.nextUrl.searchParams.get("riskOverride");
    const riskOverride =
      rawOverride !== null && rawOverride !== "" && Number.isFinite(Number(rawOverride))
        ? Math.min(10, Math.max(0, Number(rawOverride)))
        : null;

    const payload = await loadOpportunitiesDashboardPayload({ riskOverride });
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to load opportunities",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      riskOverride?: number | null;
      allowLlmThesis?: boolean;
    };
    const riskOverride =
      typeof body.riskOverride === "number" && Number.isFinite(body.riskOverride)
        ? Math.min(10, Math.max(0, body.riskOverride))
        : null;

    const payload = await loadOpportunitiesDashboardPayload({
      riskOverride,
      refreshFundamentals: true,
      refreshOptions: true,
      allowLlmThesis: Boolean(body.allowLlmThesis),
    });
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to refresh screener",
      },
      { status: 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import {
  deleteLocalHolding,
  loadPortfolioDashboardPayload,
  upsertLocalHolding,
  UpsertHoldingSchema,
} from "@/lib/opportunities/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const payload = await loadPortfolioDashboardPayload();
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load portfolio" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    if (body.action === "refresh_quotes") {
      const payload = await loadPortfolioDashboardPayload({ refreshQuotes: true });
      return NextResponse.json(payload);
    }

    const parsed = UpsertHoldingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid holding payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const saved = upsertLocalHolding(parsed.data);
    const payload = await loadPortfolioDashboardPayload();
    return NextResponse.json({ saved, ...payload });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save holding" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const rawId = req.nextUrl.searchParams.get("id");
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Valid holding id is required" }, { status: 400 });
    }
    const deleted = deleteLocalHolding(id);
    if (!deleted) {
      return NextResponse.json({ error: "Holding not found" }, { status: 404 });
    }
    const payload = await loadPortfolioDashboardPayload();
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete holding" },
      { status: 500 }
    );
  }
}

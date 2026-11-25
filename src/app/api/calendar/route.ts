import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import {
  CreateCalendarEventSchema,
  deleteCustomCalendarEvent,
  loadCalendarDashboardPayload,
} from "@/lib/calendar/events";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(loadCalendarDashboardPayload());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load calendar" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = CreateCalendarEventSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid calendar event", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    getDb()
      .insert(schema.calendarEvents)
      .values({
        title: parsed.data.title,
        eventDate: parsed.data.eventDate,
        eventTimeHkt: parsed.data.eventTimeHkt,
        category: parsed.data.category,
        ticker: parsed.data.ticker ? parsed.data.ticker.toUpperCase() : null,
        impactLevel: parsed.data.impactLevel,
        note: parsed.data.note ?? null,
        createdAtUtc: new Date().toISOString(),
      })
      .run();

    return NextResponse.json(loadCalendarDashboardPayload());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add event" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = Number(req.nextUrl.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "Invalid event id" }, { status: 400 });
    }
    const ok = deleteCustomCalendarEvent(id);
    if (!ok) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }
    return NextResponse.json(loadCalendarDashboardPayload());
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Delete failed" },
      { status: 500 }
    );
  }
}

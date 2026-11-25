import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { updateCrashEpisodeNote } from "@/lib/risk/history-cache";

const UpdateNoteSchema = z.object({
  causeNote: z.string().trim().min(1, "Note cannot be empty.").max(1000, "Max 1000 characters."),
});

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!id || id.length > 64) {
    return NextResponse.json({ error: "Invalid episode id." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = UpdateNoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid episode note." },
      { status: 400 }
    );
  }

  const res = updateCrashEpisodeNote(id, parsed.data.causeNote);
  if (!res.ok) {
    return NextResponse.json({ error: "Crash episode not found." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, id, causeNote: res.causeNote });
}

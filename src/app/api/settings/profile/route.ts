import { NextRequest, NextResponse } from "next/server";
import { UserRiskProfileSchema } from "@/config/opportunities";
import {
  effectiveOptionsLevel,
  getUserRiskProfile,
  saveUserRiskProfile,
} from "@/lib/opportunities/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const profile = getUserRiskProfile();
  return NextResponse.json({
    profile,
    effectiveOptionsPermissionLevel: effectiveOptionsLevel(profile),
  });
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = UserRiskProfileSchema.partial().safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile parameters", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const profile = saveUserRiskProfile(parsed.data);
    return NextResponse.json({
      profile,
      effectiveOptionsPermissionLevel: effectiveOptionsLevel(profile),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save risk profile" },
      { status: 500 }
    );
  }
}

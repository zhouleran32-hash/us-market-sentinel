import { NextRequest, NextResponse } from "next/server";
import {
  exportHoldingsAndPredictionsCsv,
  exportPersonalDataBundle,
  importPersonalDataBundle,
  listRecentBackupFiles,
  runDatabaseBackupAndRetention,
  testServerCredential,
} from "@/lib/admin/backup";
import { getAlertChannelSettings } from "@/lib/alerts/engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const format = req.nextUrl.searchParams.get("export");
  if (format === "json") {
    const bundle = exportPersonalDataBundle();
    return new NextResponse(JSON.stringify(bundle, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": 'attachment; filename="crash-risk-export.json"',
      },
    });
  }
  if (format === "csv") {
    const csv = exportHoldingsAndPredictionsCsv();
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv",
        "Content-Disposition": 'attachment; filename="crash-risk-export.csv"',
      },
    });
  }

  return NextResponse.json({
    backups: listRecentBackupFiles(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: string;
      envVar?: string;
      data?: unknown;
    };

    if (body.action === "backup") {
      const settings = getAlertChannelSettings();
      const result = await runDatabaseBackupAndRetention({
        keepBackupsCount: settings.backupKeepCount,
        retentionDays: settings.retentionDays,
      });
      return NextResponse.json({
        result,
        backups: listRecentBackupFiles(),
      });
    }

    if (body.action === "import") {
      const imported = importPersonalDataBundle(body.data);
      return NextResponse.json({ imported });
    }

    if (body.action === "test_credential" && typeof body.envVar === "string") {
      const result = await testServerCredential(body.envVar);
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Admin action failed" },
      { status: 500 }
    );
  }
}

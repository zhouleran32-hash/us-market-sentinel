import fs from "node:fs";
import path from "node:path";
import { lt } from "drizzle-orm";
import { z } from "zod";
import { getDb, getDatabaseFilePath, getSqlite } from "@/db";
import * as schema from "@/db/schema";

export interface BackupRunResult {
  backupFile: string;
  sizeBytes: number;
  prunedOldBackups: number;
  prunedRawRows: number;
  createdAtUtc: string;
}

/**
 * Runs a hot online SQLite backup via better-sqlite3 `.backup()` and enforces
 * retention cleanup for old backup files and `raw_responses`.
 */
export async function runDatabaseBackupAndRetention(options?: {
  keepBackupsCount?: number;
  retentionDays?: number;
}): Promise<BackupRunResult> {
  const sqlite = getSqlite();
  const db = getDb();
  const dbPath = getDatabaseFilePath();
  const keepCount = options?.keepBackupsCount ?? 14;
  const retentionDays = options?.retentionDays ?? 180;

  let backupFile = "in-memory-skipped";
  let sizeBytes = 0;
  let prunedOldBackups = 0;

  if (dbPath !== ":memory:") {
    const backupsDir = path.join(path.dirname(dbPath), "backups");
    fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10);
    backupFile = path.join(backupsDir, `app-${stamp}.db`);
    await sqlite.backup(backupFile);
    sizeBytes = fs.statSync(backupFile).size;

    const allBackups = fs
      .readdirSync(backupsDir)
      .filter((f) => /^app-\d{4}-\d{2}-\d{2}\.db$/.test(f))
      .sort()
      .reverse();
    for (const stale of allBackups.slice(keepCount)) {
      fs.rmSync(path.join(backupsDir, stale), { force: true });
      prunedOldBackups += 1;
    }
  }

  // Prune old raw_responses older than retentionDays (never touches daily history series!)
  const cutoffIso = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
  const deleted = db
    .delete(schema.rawResponses)
    .where(lt(schema.rawResponses.fetchedAt, cutoffIso))
    .run();

  return {
    backupFile: path.basename(backupFile),
    sizeBytes,
    prunedOldBackups,
    prunedRawRows: deleted.changes,
    createdAtUtc: new Date().toISOString(),
  };
}

export function listRecentBackupFiles(): Array<{
  filename: string;
  sizeBytes: number;
  modifiedUtc: string;
}> {
  const dbPath = getDatabaseFilePath();
  if (dbPath === ":memory:") return [];
  const backupsDir = path.join(path.dirname(dbPath), "backups");
  if (!fs.existsSync(backupsDir)) return [];
  return fs
    .readdirSync(backupsDir)
    .filter((f) => /^app-.*\.db$/.test(f))
    .sort()
    .reverse()
    .map((filename) => {
      const st = fs.statSync(path.join(backupsDir, filename));
      return {
        filename,
        sizeBytes: st.size,
        modifiedUtc: st.mtime.toISOString(),
      };
    });
}

export const ExportedAppDataSchema = z.object({
  exportedAtUtc: z.string(),
  version: z.literal(1),
  settings: z.array(
    z.object({
      key: z.string(),
      valueJson: z.string(),
      updatedAt: z.string(),
    })
  ),
  holdings: z.array(
    z.object({
      ticker: z.string(),
      shares: z.number(),
      costBasis: z.number(),
      sector: z.string().nullable().optional(),
      note: z.string().nullable().optional(),
      updatedAt: z.string(),
    })
  ),
  userPredictions: z.array(
    z.object({
      createdAtUtc: z.string(),
      asOfDate: z.string(),
      horizonDays: z.number(),
      callType: z.string(),
      predictedProbPct: z.number(),
      spxAtEntry: z.number(),
      thesisNote: z.string(),
      status: z.string(),
    })
  ),
  calendarEvents: z.array(
    z.object({
      title: z.string(),
      eventDate: z.string(),
      eventTimeHkt: z.string(),
      category: z.string(),
      ticker: z.string().nullable().optional(),
      impactLevel: z.string(),
      note: z.string().nullable().optional(),
      createdAtUtc: z.string(),
    })
  ),
});

export function exportPersonalDataBundle(): z.infer<typeof ExportedAppDataSchema> {
  const db = getDb();
  return {
    exportedAtUtc: new Date().toISOString(),
    version: 1,
    settings: db.select().from(schema.settings).all(),
    holdings: db
      .select()
      .from(schema.holdings)
      .all()
      .map((h) => ({
        ticker: h.ticker,
        shares: h.shares,
        costBasis: h.costBasis,
        sector: h.sector,
        note: h.note,
        updatedAt: h.updatedAt,
      })),
    userPredictions: db
      .select()
      .from(schema.userPredictions)
      .all()
      .map((u) => ({
        createdAtUtc: u.createdAtUtc,
        asOfDate: u.asOfDate,
        horizonDays: u.horizonDays,
        callType: u.callType,
        predictedProbPct: u.predictedProbPct,
        spxAtEntry: u.spxAtEntry,
        thesisNote: u.thesisNote,
        status: u.status,
      })),
    calendarEvents: db
      .select()
      .from(schema.calendarEvents)
      .all()
      .map((c) => ({
        title: c.title,
        eventDate: c.eventDate,
        eventTimeHkt: c.eventTimeHkt,
        category: c.category,
        ticker: c.ticker,
        impactLevel: c.impactLevel,
        note: c.note,
        createdAtUtc: c.createdAtUtc,
      })),
  };
}

export function exportHoldingsAndPredictionsCsv(): string {
  const db = getDb();
  const lines = ["record_type,date_or_ticker,value_1,value_2,value_3,note"];
  for (const h of db.select().from(schema.holdings).all()) {
    lines.push(
      `holding,${h.ticker},${h.shares},${h.costBasis},${h.sector ?? ""},"${(h.note ?? "").replaceAll('"', '""')}"`
    );
  }
  for (const p of db.select().from(schema.predictionLog).all()) {
    lines.push(
      `model_prediction,${p.asOfDate},${p.compositeScore},${p.spxLevel},${p.p10_3m}%,"status=${p.status}"`
    );
  }
  for (const u of db.select().from(schema.userPredictions).all()) {
    lines.push(
      `user_prediction,${u.asOfDate},${u.callType},${u.predictedProbPct}%,${u.horizonDays}d,"${u.thesisNote.replaceAll('"', '""')}"`
    );
  }
  return lines.join("\n");
}

export function importPersonalDataBundle(rawJson: unknown): {
  settingsRestored: number;
  holdingsRestored: number;
  predictionsRestored: number;
  eventsRestored: number;
} {
  const parsed = ExportedAppDataSchema.parse(rawJson);
  const db = getDb();

  let settingsRestored = 0;
  for (const s of parsed.settings) {
    db.insert(schema.settings)
      .values(s)
      .onConflictDoUpdate({
        target: schema.settings.key,
        set: { valueJson: s.valueJson, updatedAt: s.updatedAt },
      })
      .run();
    settingsRestored += 1;
  }

  let holdingsRestored = 0;
  const existingTickers = new Set(
    db
      .select()
      .from(schema.holdings)
      .all()
      .map((h) => h.ticker.toUpperCase())
  );
  for (const h of parsed.holdings) {
    if (!existingTickers.has(h.ticker.toUpperCase())) {
      db.insert(schema.holdings)
        .values({
          ticker: h.ticker.toUpperCase(),
          shares: h.shares,
          costBasis: h.costBasis,
          sector: h.sector ?? null,
          note: h.note ?? null,
          updatedAt: h.updatedAt,
        })
        .run();
      holdingsRestored += 1;
    }
  }

  let predictionsRestored = 0;
  for (const u of parsed.userPredictions) {
    db.insert(schema.userPredictions)
      .values({
        createdAtUtc: u.createdAtUtc,
        asOfDate: u.asOfDate,
        horizonDays: u.horizonDays,
        callType: u.callType,
        predictedProbPct: u.predictedProbPct,
        spxAtEntry: u.spxAtEntry,
        thesisNote: u.thesisNote,
        status: u.status,
      })
      .run();
    predictionsRestored += 1;
  }

  let eventsRestored = 0;
  for (const c of parsed.calendarEvents) {
    db.insert(schema.calendarEvents)
      .values({
        title: c.title,
        eventDate: c.eventDate,
        eventTimeHkt: c.eventTimeHkt,
        category: c.category,
        ticker: c.ticker ?? null,
        impactLevel: c.impactLevel,
        note: c.note ?? null,
        createdAtUtc: c.createdAtUtc,
      })
      .run();
    eventsRestored += 1;
  }

  return {
    settingsRestored,
    holdingsRestored,
    predictionsRestored,
    eventsRestored,
  };
}

/**
 * Tests configured API keys & alert credentials strictly server-side cleanly without leaking keys.
 */
export async function testServerCredential(
  envVar: string
): Promise<{ ok: boolean; statusText: string }> {
  switch (envVar) {
    case "FRED_API_KEY": {
      const key = process.env.FRED_API_KEY?.trim();
      const url = key
        ? `https://api.stlouisfed.org/fred/series/observations?series_id=DGS10&api_key=${encodeURIComponent(key)}&file_type=json&limit=1`
        : "https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10";
      const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
      return {
        ok: res.ok,
        statusText: key ? `FRED API HTTP ${res.status}` : `Public fredgraph CSV HTTP ${res.status}`,
      };
    }
    case "FINNHUB_API_KEY": {
      const key = process.env.FINNHUB_API_KEY?.trim();
      if (!key) return { ok: false, statusText: "Not set in .env.local" };
      const res = await fetch(
        `https://finnhub.io/api/v1/quote?symbol=SPY&token=${encodeURIComponent(key)}`,
        { signal: AbortSignal.timeout(7000) }
      );
      return { ok: res.ok, statusText: `Finnhub HTTP ${res.status}` };
    }
    case "GEMINI_API_KEY": {
      const key = process.env.GEMINI_API_KEY?.trim();
      if (!key) return { ok: false, statusText: "Not set in .env.local" };
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models", {
        headers: { "x-goog-api-key": key },
        signal: AbortSignal.timeout(7000),
      });
      return { ok: res.ok, statusText: `Gemini HTTP ${res.status}` };
    }
    case "ANTHROPIC_API_KEY": {
      const key = process.env.ANTHROPIC_API_KEY?.trim();
      if (!key) return { ok: false, statusText: "Not set in .env.local" };
      const res = await fetch("https://api.anthropic.com/v1/models", {
        headers: {
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
        },
        signal: AbortSignal.timeout(7000),
      });
      return { ok: res.ok, statusText: `Anthropic HTTP ${res.status}` };
    }
    case "TELEGRAM_BOT_TOKEN": {
      const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
      if (!token) return { ok: false, statusText: "Not set in .env.local" };
      const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
        signal: AbortSignal.timeout(7000),
      });
      return { ok: res.ok, statusText: `Telegram Bot getMe HTTP ${res.status}` };
    }
    case "RESEND_API_KEY": {
      const key = process.env.RESEND_API_KEY?.trim();
      if (!key) return { ok: false, statusText: "Not set in .env.local" };
      const res = await fetch("https://api.resend.com/domains", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(7000),
      });
      return { ok: res.ok, statusText: `Resend HTTP ${res.status}` };
    }
    default:
      return { ok: false, statusText: "Unknown credential target" };
  }
}

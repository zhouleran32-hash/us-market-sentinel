import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export type AppOperatingMode = "DEMO" | "LIVE";

export const DemoSnapshotSchema = z.object({
  schemaVersion: z.literal(1),
  mode: z.literal("DEMO"),
  asOfUtc: z.string().datetime(),
  headline: z.object({
    compositeScore: z.number().min(0).max(10).nullable(),
    band: z.string(),
    note: z.string(),
  }),
  watchlistPreview: z.array(z.string()),
  phaseStatus: z.object({
    currentPhase: z.number().int().min(0).max(7),
    label: z.string(),
    description: z.string(),
  }),
  sampleTiles: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      value: z.string(),
      unit: z.string(),
      source: z.string(),
      sourceUrl: z.string().url(),
      asOfUtc: z.string().datetime(),
      isSample: z.literal(true),
    })
  ),
});

export type DemoSnapshot = z.infer<typeof DemoSnapshotSchema>;

export function getAppMode(env: Record<string, string | undefined> = process.env): {
  mode: AppOperatingMode;
  reason: string;
} {
  const configured = env.APP_MODE?.trim().toLowerCase();
  if (configured === "demo") {
    return {
      mode: "DEMO",
      reason: "Running in DEMO mode with frozen sample fixtures.",
    };
  }
  const hasFred = Boolean(env.FRED_API_KEY?.trim());
  if (!hasFred) {
    return {
      mode: "DEMO",
      reason: "No live FRED API key configured; using frozen DEMO sample data.",
    };
  }
  // Phase 0 ships the app shell before Phase 1 live ingestion adapters exist.
  return {
    mode: "DEMO",
    reason: "Phase 0 shell uses frozen DEMO fixtures until Phase 1 live data adapters are built.",
  };
}

export function loadDemoSnapshot(): DemoSnapshot {
  const filePath = path.resolve(process.cwd(), "data/demo/sample-snapshot.json");
  const raw = fs.readFileSync(filePath, "utf8");
  const parsedJson: unknown = JSON.parse(raw);
  return DemoSnapshotSchema.parse(parsedJson);
}

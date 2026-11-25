import { eq } from "drizzle-orm";
import { type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  AGGRESSIVE_WEIGHTS,
  BALANCED_WEIGHTS,
  CategoryWeightsSchema,
  CONSERVATIVE_WEIGHTS,
  WEIGHT_PRESETS,
  type CategoryWeights,
  type WeightPresetId,
} from "@/config/risk-weights";
import { getDb } from "@/db";
import * as schema from "@/db/schema";

export {
  AGGRESSIVE_WEIGHTS,
  BALANCED_WEIGHTS,
  CategoryWeightsSchema,
  CONSERVATIVE_WEIGHTS,
  WEIGHT_PRESETS,
  type CategoryWeights,
  type WeightPresetId,
};

const CATEGORY_WEIGHTS_KEY = "risk_category_weights";

export function getCategoryWeights(
  db: BetterSQLite3Database<typeof schema> = getDb()
): CategoryWeights {
  try {
    const row = db
      .select()
      .from(schema.settings)
      .where(eq(schema.settings.key, CATEGORY_WEIGHTS_KEY))
      .get();
    if (!row) return { ...BALANCED_WEIGHTS };
    const parsed = CategoryWeightsSchema.safeParse(JSON.parse(row.valueJson));
    return parsed.success ? parsed.data : { ...BALANCED_WEIGHTS };
  } catch {
    return { ...BALANCED_WEIGHTS };
  }
}

export function saveCategoryWeights(
  weights: CategoryWeights,
  db: BetterSQLite3Database<typeof schema> = getDb()
): CategoryWeights {
  const validated = CategoryWeightsSchema.parse(weights);
  const now = new Date().toISOString();
  db.insert(schema.settings)
    .values({
      key: CATEGORY_WEIGHTS_KEY,
      valueJson: JSON.stringify(validated),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: schema.settings.key,
      set: { valueJson: JSON.stringify(validated), updatedAt: now },
    })
    .run();
  return validated;
}

import { sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Key-value settings persisted locally in SQLite (weights, timezone, watchlist, etc.).
 * Expanded in Phases 1-7 with series, snapshots, news, alerts, holdings, and prediction logs.
 */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export type SettingRow = typeof settings.$inferSelect;

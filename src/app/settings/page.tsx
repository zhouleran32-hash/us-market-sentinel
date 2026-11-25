import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function SettingsPage() {
  return (
    <PhasePlaceholder
      title="Settings"
      description="Category weights, risk profile, API key status checks, watchlist, and JSON/CSV export."
      phase={2}
      specSection="2.12"
      plannedFeatures={[
        "Masked API key status indicators with server-side connection test buttons (keys never shown)",
        "Editable category weights (Conservative, Balanced, Aggressive presets + reset)",
        "Personal risk profile (risk capital vs reserved cash, max loss per trade, options Level 1/2)",
        "Watchlist & news source toggles, LLM daily call budget, and SQLite backup / JSON / CSV export",
      ]}
    />
  );
}

import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function NewsPage() {
  return (
    <PhasePlaceholder
      title="News Intelligence"
      description="Deduplicated official and financial news feeds, capped score impact, and rising narrative tracker."
      phase={5}
      specSection="2.8"
      plannedFeatures={[
        "Fed, Treasury, BLS, BEA, SEC EDGAR 8-K, Google News RSS, and GDELT ingestion every 10 minutes",
        "Deduplication with independent-source corroboration counts and editable source weights",
        "Schema-validated LLM classification with keyword-lexicon fallback and prompt-injection defense",
        "Bounded composite overlay (±0.75 cap total, ±0.25 per story) with instant on/off toggle",
        "7-day vs 30-day narrative z-score tracker (e.g., AI financing stress, private credit)",
      ]}
    />
  );
}

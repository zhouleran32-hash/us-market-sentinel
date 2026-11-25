import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { SettingsClient, type MaskedKeyStatusItem } from "@/components/settings/SettingsClient";
import { getManualValuationInputs } from "@/lib/ingestion/store";
import { loadDemoSnapshot } from "@/lib/mode";
import { getNewsSettings } from "@/lib/news/pipeline";
import { getUserRiskProfile } from "@/lib/opportunities/store";
import { getRiskDashboardPayload } from "@/lib/risk/snapshots";
import { getCategoryWeights } from "@/lib/risk/weights";

export const dynamic = "force-dynamic";

function isEnvConfigured(keyName: string): boolean {
  const val = process.env[keyName];
  return Boolean(val && val.trim().length > 0);
}

export default function SettingsPage() {
  const weights = getCategoryWeights();
  const risk = getRiskDashboardPayload();
  const manual = getManualValuationInputs();
  const demoSnapshot = loadDemoSnapshot();
  const newsSettings = getNewsSettings();
  const riskProfile = getUserRiskProfile();

  const maskedKeyStatus: MaskedKeyStatusItem[] = [
    {
      envVar: "FRED_API_KEY",
      label: "St. Louis Fed FRED API",
      configured: isEnvConfigured("FRED_API_KEY"),
      fallbackNote: "Public fredgraph.csv fallback active when omitted",
      requiredForCore: false,
      statusLabel: "Public CSV Active",
    },
    {
      envVar: "FINNHUB_API_KEY",
      label: "Finnhub Market & News Fallback",
      configured: isEnvConfigured("FINNHUB_API_KEY"),
      fallbackNote: "Yahoo Finance primary; Finnhub optional fallback",
      requiredForCore: false,
      statusLabel: "Optional",
    },
    {
      envVar: "GEMINI_API_KEY",
      label: "Google Gemini Classifier & Briefings",
      configured: isEnvConfigured("GEMINI_API_KEY"),
      fallbackNote: "Used starting Phase 5 News & Briefings (keyword fallback supported)",
      requiredForCore: false,
      statusLabel: "Optional (Phase 5)",
    },
    {
      envVar: "ANTHROPIC_API_KEY",
      label: "Anthropic Claude Optional LLM",
      configured: isEnvConfigured("ANTHROPIC_API_KEY"),
      fallbackNote: "Alternative to Gemini in Phase 5",
      requiredForCore: false,
      statusLabel: "Optional (Phase 5)",
    },
    {
      envVar: "TELEGRAM_BOT_TOKEN",
      label: "Telegram Alert Bot",
      configured: isEnvConfigured("TELEGRAM_BOT_TOKEN"),
      fallbackNote: "Used starting Phase 7 Alerts",
      requiredForCore: false,
      statusLabel: "Optional (Phase 7)",
    },
  ];

  return (
    <ShellPageWrapper>
      <SettingsClient
        initialWeights={weights}
        initialRisk={risk}
        initialManual={manual}
        initialNewsSettings={newsSettings}
        initialRiskProfile={riskProfile}
        maskedKeyStatus={maskedKeyStatus}
        watchlistPreview={demoSnapshot.watchlistPreview}
      />
    </ShellPageWrapper>
  );
}

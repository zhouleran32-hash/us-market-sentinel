import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { SettingsClient, type MaskedKeyStatusItem } from "@/components/settings/SettingsClient";
import { listRecentBackupFiles } from "@/lib/admin/backup";
import { getAlertChannelSettings } from "@/lib/alerts/engine";
import { getManualValuationInputs } from "@/lib/ingestion/store";
import { loadDemoSnapshot } from "@/lib/mode";
import { getNewsSettings } from "@/lib/news/pipeline";
import { getUserRiskProfile } from "@/lib/opportunities/store";
import {
  evaluateQuantPromotion,
  getQuantPromotionSettings,
  loadLatestQuantRunsMap,
} from "@/lib/quant/promotion";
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
  const alertSettings = getAlertChannelSettings();
  const backups = listRecentBackupFiles();
  const quantSettings = getQuantPromotionSettings();
  const quantPromotion = evaluateQuantPromotion({
    runsMap: loadLatestQuantRunsMap(),
    allowValidatedQuantSignals: quantSettings.allowValidatedQuantSignals,
  });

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
      fallbackNote: "Used for AI News & Briefings (keyword fallback active)",
      requiredForCore: false,
      statusLabel: "Optional",
    },
    {
      envVar: "ANTHROPIC_API_KEY",
      label: "Anthropic Claude Optional LLM",
      configured: isEnvConfigured("ANTHROPIC_API_KEY"),
      fallbackNote: "Alternative to Gemini for News & Briefings",
      requiredForCore: false,
      statusLabel: "Optional",
    },
    {
      envVar: "TELEGRAM_BOT_TOKEN",
      label: "Telegram Alert Bot",
      configured: isEnvConfigured("TELEGRAM_BOT_TOKEN") && isEnvConfigured("TELEGRAM_CHAT_ID"),
      fallbackNote: "Dispatches alerts when bot token & chat id are set",
      requiredForCore: false,
      statusLabel: "In-App Logged",
    },
    {
      envVar: "RESEND_API_KEY",
      label: "Resend Email Alerts",
      configured: isEnvConfigured("RESEND_API_KEY") && isEnvConfigured("ALERT_EMAIL_TO"),
      fallbackNote: "Emails fired alerts when Resend key & recipient are set",
      requiredForCore: false,
      statusLabel: "In-App Logged",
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
        initialAlertSettings={alertSettings}
        initialBackups={backups}
        initialQuantPromotion={quantPromotion}
        maskedKeyStatus={maskedKeyStatus}
        watchlistPreview={demoSnapshot.watchlistPreview}
      />
    </ShellPageWrapper>
  );
}

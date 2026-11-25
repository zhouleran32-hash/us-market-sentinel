import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function AlertsPage() {
  return (
    <PhasePlaceholder
      title="Alerts & Briefings"
      description="Automated risk threshold rules, Telegram/email delivery, quiet hours, and archived briefings."
      phase={7}
      specSection="2.11"
      plannedFeatures={[
        "Configurable threshold rules (HY OAS, VIX close, 10Y yield, curve inversion, 200-DMA break, Sahm rule)",
        "Cooldown windows, quiet hours, and Telegram / Email (Resend or SMTP) / In-App channels",
        "Morning Brief (07:30 HKT) and Pre-Open Note (21:00 HKT, synced to NYSE DST open)",
        "Full archive of fired alerts and generated daily briefings",
      ]}
    />
  );
}

import { PhasePlaceholder } from "@/components/layout/PhasePlaceholder";

export default function CalendarPage() {
  return (
    <PhasePlaceholder
      title="Macro & Earnings Calendar"
      description="Upcoming CPI, jobs, PCE, GDP, FOMC dates, tracked earnings, and custom events in HKT / ET."
      phase={7}
      specSection="2.3 & 2.10"
      plannedFeatures={[
        "FRED release schedule for CPI, nonfarm payrolls, core PCE, and GDP",
        "Federal Reserve FOMC meeting dates and rate decisions",
        "Earnings dates for watchlist and screened stocks",
        "Manual add/edit controls for custom macro or portfolio catalysts",
      ]}
    />
  );
}

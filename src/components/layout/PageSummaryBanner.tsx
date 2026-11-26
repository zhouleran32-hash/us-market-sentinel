import * as React from "react";
import { Sparkles } from "lucide-react";

export function PageSummaryBanner({ summary }: { summary: string }) {
  return (
    <div
      data-testid="page-summary-today"
      className="bg-muted/45 flex items-start gap-3 rounded-xl border px-5 py-3.5"
    >
      <Sparkles className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="text-foreground max-w-[70ch] text-[15px] leading-[1.5]">
        <span className="font-semibold">What this page says today:</span> {summary}
      </p>
    </div>
  );
}

/**
 * Shared Design System v2 page header enforcing:
 * - 28px balanced title, never sharing a line with badges
 * - Badges neatly placed underneath the title
 * - Clean action controls on the right
 * - Mandatory 1-sentence rule-based summary immediately below
 */
export function PageHeaderSummary({
  title,
  subtitle,
  badges,
  actions,
  todaySummary,
}: {
  title: string;
  subtitle?: string;
  badges?: React.ReactNode;
  actions?: React.ReactNode;
  todaySummary: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 space-y-2">
          <h1 className="text-[28px] leading-[1.25] font-semibold tracking-tight text-balance">
            {title}
          </h1>
          {badges ? <div className="flex flex-wrap items-center gap-2">{badges}</div> : null}
          {subtitle ? (
            <p className="text-muted-foreground max-w-[70ch] text-[15px] leading-[1.5] text-pretty">
              {subtitle}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>

      <PageSummaryBanner summary={todaySummary} />
    </div>
  );
}

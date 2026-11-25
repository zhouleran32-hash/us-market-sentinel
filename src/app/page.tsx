import Link from "next/link";
import {
  Activity,
  Calendar,
  ExternalLink,
  GitBranch,
  Newspaper,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { loadDemoSnapshot } from "@/lib/mode";
import { getUiPreferences } from "@/lib/preferences";
import { formatDisplayTime } from "@/lib/time/market-hours";

export default async function DashboardPage() {
  const [prefs, demo] = await Promise.all([
    getUiPreferences(),
    Promise.resolve(loadDemoSnapshot()),
  ]);
  const snapshotTime = formatDisplayTime(demo.asOfUtc, prefs.timezone, true);

  return (
    <ShellPageWrapper>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Market-Risk Command Center</h1>
            <p className="text-muted-foreground max-w-3xl text-sm">
              {demo.phaseStatus.description} Fixture timestamp:{" "}
              <span className="font-mono tabular-nums">{snapshotTime}</span>
            </p>
          </div>
          <Badge variant="warning" className="self-start">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{demo.phaseStatus.label}</span>
          </Badge>
        </div>

        {/* Hero Row: Composite Risk Gauge Shell + 3 Headline Probability Cards */}
        <section aria-label="Headline risk summary" className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle>Composite Crash-Risk Score</CardTitle>
                <Badge variant="outline">Phase 2</Badge>
              </div>
              <CardDescription>
                0 to 10 composite across 9 macro, credit, valuation, volatility, and trend pillars.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="bg-muted/50 flex items-baseline justify-between rounded-lg border p-4">
                <div>
                  <div className="font-mono text-3xl font-semibold tabular-nums">N/A</div>
                  <div className="text-muted-foreground mt-1 text-xs">
                    {demo.headline.band} • Quant-only / With-news toggle lands in Phase 2 &amp; 5
                  </div>
                </div>
                <Badge variant="warning">Awaiting Phase 1-2</Badge>
              </div>
              <p className="text-muted-foreground text-xs">{demo.headline.note}</p>
            </CardContent>
          </Card>

          <div className="grid gap-4 sm:grid-cols-3 lg:col-span-7">
            {[
              {
                title: "P(≥10% drop in 3m)",
                detail: "Calibrated Core model + confidence interval",
              },
              {
                title: "P(≥20% drop in 6m)",
                detail: "Independent episode count & low-sample badge",
              },
              {
                title: "P(≥30% drop in 12m)",
                detail: "Base vs news-tilted range",
              },
            ].map((card) => (
              <Card key={card.title}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-sm">{card.title}</CardTitle>
                    <Badge variant="outline">Phase 3</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="font-mono text-2xl font-semibold tabular-nums">N/A</div>
                  <p className="text-muted-foreground text-xs">{card.detail}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Key Indicator Placeholder Strip (Verified Unit/Source/Timestamp Pattern) */}
        <section aria-label="Sample data integrity tiles" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Activity className="h-4 w-4 text-sky-500" aria-hidden="true" />
              <span>Key Market &amp; Credit Tiles (Sample Format Preview)</span>
            </h2>
            <Link
              href="/indicators"
              className="text-muted-foreground hover:text-foreground text-xs underline underline-offset-4"
            >
              Open Indicators workspace
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {demo.sampleTiles.map((tile) => (
              <Card key={tile.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-sm">{tile.label}</CardTitle>
                    <Badge variant="warning">DEMO</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div className="text-sm font-medium">
                    {tile.value}{" "}
                    <span className="text-muted-foreground font-mono font-normal">
                      ({tile.unit})
                    </span>
                  </div>
                  <div className="text-muted-foreground space-y-1">
                    <div>
                      As of:{" "}
                      <span className="font-mono tabular-nums">
                        {formatDisplayTime(tile.asOfUtc, prefs.timezone, true)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span>Source:</span>
                      <a
                        href={tile.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 underline underline-offset-2 hover:opacity-80"
                      >
                        <span>{tile.source}</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/* Lower Shell Grid: Scenarios, News, Events, Watchlist */}
        <section aria-label="Upcoming dashboard modules" className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <GitBranch className="h-4 w-4 text-sky-500" aria-hidden="true" />
                  <span>Near-Term Scenario Strip</span>
                </CardTitle>
                <Badge variant="outline">Phase 4</Badge>
              </div>
              <CardDescription>
                Mutually exclusive 1–3 month regimes (Grind higher through Crash) summing to 100%.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-muted-foreground text-sm">
              Stacked probability bar, early-warning signal lights, and Stress Lab sliders activate
              in Phase 4.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <Newspaper className="h-4 w-4 text-sky-500" aria-hidden="true" />
                  <span>Top 5 Risk-Moving Stories &amp; Briefing</span>
                </CardTitle>
                <Badge variant="outline">Phase 5</Badge>
              </div>
              <CardDescription>
                Deduplicated official &amp; market news with bounded overlay (±0.75 cap).
              </CardDescription>
            </CardHeader>
            <CardContent className="text-muted-foreground text-sm">
              Automated 10-minute news pipeline and daily Morning / Pre-Open briefings activate in
              Phase 5.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-sky-500" aria-hidden="true" />
                  <span>Tracked Watchlist Preview</span>
                </CardTitle>
                <Badge variant="outline">Phase 1 &amp; 6</Badge>
              </div>
              <CardDescription>
                Default S&amp;P 100 + editable personal watchlist universe.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">
              {demo.watchlistPreview.map((symbol) => (
                <Badge key={symbol} variant="default" className="font-mono">
                  {symbol}
                </Badge>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-sky-500" aria-hidden="true" />
                  <span>Next 7 Days Macro &amp; FOMC Calendar</span>
                </CardTitle>
                <Badge variant="outline">Phase 7</Badge>
              </div>
              <CardDescription>
                CPI, payrolls, PCE, GDP releases, FOMC meetings, and tracked earnings dates.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-muted-foreground text-sm">
              FRED release dates, Fed FOMC schedule, and manual event controls activate in Phase 7.
            </CardContent>
          </Card>
        </section>
      </div>
    </ShellPageWrapper>
  );
}

import type { RiskDashboardPayload } from "@/lib/risk/snapshots";
import type { Phase4ScenariosBundle } from "@/lib/scenarios/types";
import type { BriefingFactsJson, DailyBriefingView, NewsDashboardPayload } from "@/lib/news/types";
import { invokeJsonLlmPrompt, type LlmCallAuditRecord } from "@/lib/news/classifier";
import { loadPromptTemplate } from "@/prompts";

export function buildBriefingFactsJson(params: {
  risk: RiskDashboardPayload;
  scenarios: Phase4ScenariosBundle;
  news: Pick<NewsDashboardPayload, "stories" | "narratives" | "overlay">;
}): BriefingFactsJson {
  const { risk, scenarios, news } = params;
  const calCards = scenarios.nearTerm.thresholds;

  const topMovers = [...risk.waterfall1d]
    .filter((w) => w.categoryId !== "adjustments")
    .sort((a, b) => Math.abs(b.deltaPts) - Math.abs(a.deltaPts))
    .slice(0, 3)
    .map((m) => ({
      category: m.label,
      score10: risk.current.categories.find((c) => c.id === m.categoryId)?.score10 ?? null,
      delta1d: m.deltaPts,
    }));

  const sortedNear = [...scenarios.nearTerm.scenarios].sort(
    (a, b) => b.probabilityPct - a.probabilityPct
  );
  const topScenario = sortedNear[0];

  const escalated = news.narratives
    .filter((n) => n.isEscalated3Days || n.isRising)
    .slice(0, 3)
    .map((n) => ({
      label: n.label,
      zScore: n.zScore,
      days: n.consecutiveElevatedDays,
    }));

  return {
    asOfDate: risk.current.asOfDate,
    generatedAtUtc: new Date().toISOString(),
    compositeScore: risk.current.compositeScore,
    quantScore: risk.current.quantScore,
    newsOverlayPts: news.overlay.cappedOverlayPts,
    bandName: risk.current.band.name,
    change1d: risk.deltas.change1d,
    change1w: risk.deltas.change1w,
    p10In3mPct: calCards.reconciledSumCDE,
    p20In6mPct:
      scenarios.fanAndMc.touchProbabilities.find((t) => t.horizonLabel === "6M")?.mcTouch20Pct ??
      null,
    p30In12mPct:
      scenarios.fanAndMc.touchProbabilities.find((t) => t.horizonLabel === "12M")?.mcTouch30Pct ??
      null,
    topNearTermScenario: topScenario?.name ?? "Balanced regime",
    topNearTermPct: topScenario?.probabilityPct ?? null,
    nearTermBreakdown: scenarios.nearTerm.scenarios.map((s) => ({
      name: `${s.code}. ${s.shortLabel}`,
      probabilityPct: s.probabilityPct,
    })),
    topCategoryMovers: topMovers,
    topNewsStories: news.stories.slice(0, 5).map((s) => ({
      headline: s.headline,
      source: s.sourceName,
      eventType: s.eventLabel,
      direction: s.directionForEquities,
      severity: s.severity,
      impactPts: s.compositeContributionPts,
    })),
    escalatedNarratives: escalated,
  };
}

export function renderDeterministicBriefingMarkdown(facts: BriefingFactsJson): {
  headline: string;
  markdownBody: string;
} {
  const overlaySign = facts.newsOverlayPts >= 0 ? "+" : "";
  const delta1dText =
    facts.change1d !== null
      ? `${facts.change1d >= 0 ? "+" : ""}${facts.change1d.toFixed(2)} pts vs yesterday`
      : "flat vs prior snapshot";
  const headline = `Composite Risk ${facts.compositeScore.toFixed(2)}/10 (${facts.bandName}) — Lead 1–3M path: ${facts.topNearTermScenario} (${facts.topNearTermPct?.toFixed(1) ?? "—"}%)`;

  const moverText =
    facts.topCategoryMovers.length > 0
      ? facts.topCategoryMovers
          .map(
            (m) =>
              `${m.category} (${m.score10?.toFixed(1) ?? "—"}/10, 1D ${m.delta1d >= 0 ? "+" : ""}${m.delta1d.toFixed(2)})`
          )
          .join("; ")
      : "No single category moved materially.";

  const storyText =
    facts.topNewsStories.length > 0
      ? facts.topNewsStories
          .slice(0, 3)
          .map(
            (s) =>
              `• ${s.headline} (${s.source}, ${s.impactPts >= 0 ? "+" : ""}${s.impactPts.toFixed(3)} pts)`
          )
          .join("\n")
      : "• No elevated risk news alerts active today.";

  const watchNarrative =
    facts.escalatedNarratives.length > 0
      ? facts.escalatedNarratives
          .map((n) => `${n.label} (z=${n.zScore.toFixed(1)}, ${n.days}d elevated)`)
          .join(", ")
      : "No news theme above 2.0 sigma for 3 consecutive days.";

  const nearLine = facts.nearTermBreakdown
    .map((n) => `${n.name}: ${n.probabilityPct.toFixed(1)}%`)
    .join(" | ");

  const markdownBody = [
    `## Headline`,
    headline,
    ``,
    `## What changed`,
    `Composite Risk stands at ${facts.compositeScore.toFixed(2)}/10 (Quant ${facts.quantScore.toFixed(2)} + News Overlay ${overlaySign}${facts.newsOverlayPts.toFixed(2)} pts), ${delta1dText}. Top pillar shifts: ${moverText}.`,
    ``,
    `## Why it matters`,
    storyText,
    ``,
    `## Scenarios`,
    `1–3M probabilities — ${nearLine}. Monte Carlo 6M P(>=20% drop): ${facts.p20In6mPct?.toFixed(1) ?? "—"}%, 12M P(>=30% crash): ${facts.p30In12mPct?.toFixed(1) ?? "—"}%.`,
    ``,
    `## What to watch`,
    `Narratives: ${watchNarrative}. Track HY OAS spreads, VIX term structure backwardation, and 50-DMA trend behavior.`,
    ``,
    `## What would change the picture`,
    `Sustained tightening of credit spreads with VIX calming below 18 would lower near-term correction odds; multi-day HY OAS widening above 425 bps alongside Sahm triggers would elevate bear and crash probabilities.`,
  ].join("\n");

  return { headline, markdownBody };
}

const REQUIRED_BRIEFING_SECTIONS = [
  "Headline",
  "What changed",
  "Why it matters",
  "Scenarios",
  "What to watch",
  "What would change the picture",
];

function validateLlmBriefingText(text: string): boolean {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 45 || words.length > 420) return false;
  return REQUIRED_BRIEFING_SECTIONS.every((sec) => new RegExp(`##\\s*${sec}`, "i").test(text));
}

export async function generateDailyBriefingFromFacts(params: {
  facts: BriefingFactsJson;
  preferredProvider: "gemini" | "anthropic";
  remainingDailyCalls: number;
  kind?: "morning" | "manual" | "preopen";
}): Promise<{
  briefing: DailyBriefingView;
  audit: LlmCallAuditRecord | null;
}> {
  const { facts, preferredProvider, remainingDailyCalls, kind = "manual" } = params;
  const fallback = renderDeterministicBriefingMarkdown(facts);

  const hasKey =
    preferredProvider === "gemini"
      ? Boolean(process.env.GEMINI_API_KEY?.trim())
      : Boolean(process.env.ANTHROPIC_API_KEY?.trim());

  if (!hasKey || remainingDailyCalls <= 0) {
    return {
      briefing: {
        briefingDate: facts.asOfDate,
        kind,
        headline: fallback.headline,
        markdownBody: fallback.markdownBody,
        generatorMode: "deterministic_json",
        facts,
        generatedAtUtc: facts.generatedAtUtc,
      },
      audit: null,
    };
  }

  const systemPrompt = loadPromptTemplate("daily-briefing");
  const userPrompt = `FACTS JSON (do not invent any numbers beyond this JSON):\n${JSON.stringify(facts, null, 2)}`;

  const res = await invokeJsonLlmPrompt({
    provider: preferredProvider,
    systemPrompt,
    userPrompt,
    purpose: "daily_briefing",
    expectJson: false,
  });

  if (res.ok && validateLlmBriefingText(res.text)) {
    const firstLineMatch = res.text.match(/##\s*Headline\s+([^\n]+)/i);
    return {
      briefing: {
        briefingDate: facts.asOfDate,
        kind,
        headline: firstLineMatch?.[1]?.trim() || fallback.headline,
        markdownBody: res.text.trim(),
        generatorMode: preferredProvider,
        facts,
        generatedAtUtc: new Date().toISOString(),
      },
      audit: {
        ...res.audit,
        validationStatus: "valid",
      },
    };
  }

  return {
    briefing: {
      briefingDate: facts.asOfDate,
      kind,
      headline: fallback.headline,
      markdownBody: fallback.markdownBody,
      generatorMode: "deterministic_json",
      facts,
      generatedAtUtc: facts.generatedAtUtc,
    },
    audit: {
      ...res.audit,
      validationStatus: "fallback_used",
      errorMessage:
        res.error ?? "Briefing failed section/word-count validation; used deterministic template.",
    },
  };
}

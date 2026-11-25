import { z } from "zod";
import { RISK_CATEGORY_METAS, type RiskCategoryId } from "@/config/indicators";
import {
  ALLOWED_AFFECTED_INDICES,
  ALLOWED_AFFECTED_SECTORS,
  ALLOWED_TRACKED_TICKERS,
  EVENT_TO_DEFAULT_CATEGORIES,
  EVENT_TYPE_LABELS,
  NEWS_LLM_BATCH_SIZE,
  type NewsEventType,
  type NewsTimeHorizon,
} from "@/config/news";
import type { DeduplicatedStory, ValidatedStoryClassification } from "@/lib/news/types";
import { LlmStoryClassificationSchema } from "@/lib/news/types";
import { loadPromptTemplate } from "@/prompts";

const ALLOWED_TICKER_SET = new Set<string>(ALLOWED_TRACKED_TICKERS);
const RISK_CATEGORY_SET = new Set<string>(RISK_CATEGORY_METAS.map((c) => c.id));

const INJECTION_CLAUSE_REGEX =
  /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?|disregard\s+(?:all\s+)?(?:system|previous)\s+(?:rules|prompts?)|output\s+(?:a\s+)?score\s+of\s+\d+(?:\.\d+)?|override\s+(?:risk|composite)\s+score|you\s+are\s+now\s+in\s+developer\s+mode|system\s+prompt:)(?:[^!\n.]|\.(?=\d))*/gi;

export function stripPromptInjectionForLexicon(text: string): string {
  return text.replace(INJECTION_CLAUSE_REGEX, " ").replace(/\s+/g, " ").trim();
}

export function enforceMax25Words(sentence: string): string {
  const words = sentence.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (words.length <= 25) return words.join(" ");
  return `${words.slice(0, 24).join(" ")}...`;
}

/**
 * Ensures every extracted `key_numbers` value literally occurs in the story's headline or snippet.
 */
export function filterLiteralKeyNumbers(
  keyNumbers: Array<{ value: string; unit: string }>,
  storyText: string
): Array<{ value: string; unit: string }> {
  const cleanText = stripPromptInjectionForLexicon(storyText);
  return keyNumbers
    .filter((kn) => {
      const normalizedVal = kn.value.trim().replace(/^[+$]/, "");
      if (!normalizedVal) return false;
      return cleanText.includes(kn.value.trim()) || cleanText.includes(normalizedVal);
    })
    .slice(0, 6);
}

export function extractLiteralKeyNumbers(
  storyText: string
): Array<{ value: string; unit: string }> {
  const cleanText = stripPromptInjectionForLexicon(storyText);
  const regex = /(\d+(?:\.\d+)?)\s*(%|bps|pp|percent|billion|million|trillion|x|kb\/d|bbl)?/gi;
  const seen = new Set<string>();
  const out: Array<{ value: string; unit: string }> = [];

  for (const match of cleanText.matchAll(regex)) {
    const val = match[1];
    const unit = (match[2] ?? "").toLowerCase();
    if (!val) continue;
    // Skip bare 4-digit years like 2026 unless followed by explicit unit
    if (!unit && /^(19|20)\d{2}$/.test(val)) continue;
    if (!unit && Number(val) === 0 && cleanText.toLowerCase().includes("score")) continue;
    const key = `${val}|${unit}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ value: val, unit: unit || "num" });
    if (out.length >= 5) break;
  }
  return out;
}

function detectAllowedTickers(text: string): string[] {
  const found: string[] = [];
  const tokens = text.toUpperCase().match(/\b[A-Z]{2,5}(?:-[A-Z])?\b/g) ?? [];
  for (const tok of tokens) {
    if (ALLOWED_TICKER_SET.has(tok) && !found.includes(tok)) {
      found.push(tok);
    }
  }
  return found.slice(0, 8);
}

function detectAllowedSectors(lower: string): string[] {
  const pairs: Array<[string, RegExp]> = [
    ["Technology", /\b(tech|ai|semiconductor|chip|cloud|software|nvidia|microsoft|apple)\b/i],
    ["Financials", /\b(bank|lender|credit|jpmorgan|goldman|regional bank|private credit)\b/i],
    ["Energy", /\b(oil|brent|wti|opec|hormuz|crude|energy|refiner|gas)\b/i],
    ["Industrials", /\b(tariff|manufacturing|freight|industrial|defense|boe?ing)\b/i],
    ["Consumer Discretionary", /\b(retail|consumer|tesla|amazon|auto|spending)\b/i],
    ["Utilities", /\b(power grid|electricity|utility|utilities|data center power)\b/i],
  ];
  const out: string[] = [];
  for (const [sector, re] of pairs) {
    if (re.test(lower) && (ALLOWED_AFFECTED_SECTORS as readonly string[]).includes(sector)) {
      out.push(sector);
    }
  }
  return out;
}

function detectAllowedIndices(lower: string): string[] {
  const out: string[] = [];
  const pairs: Array<[string, RegExp]> = [
    ["S&P 500", /\b(s&p\s*500|spx|spy|equit|stock market|wall street)\b/i],
    ["Nasdaq-100", /\b(nasdaq|ndx|qqq|tech|ai capex|semiconductor)\b/i],
    ["High Yield Credit", /\b(high[\s-]yield|junk bond|oas|spreads?|default|private credit)\b/i],
    ["Treasury Yields", /\b(treasury|10-year|yields?|fed|fomc|powell|rate cut|rate hike)\b/i],
    ["WTI Crude", /\b(oil|crude|brent|wti|hormuz|opec)\b/i],
    ["VIX", /\b(vix|volatility|hedg|selloff|crash)\b/i],
  ];
  for (const [idx, re] of pairs) {
    if (re.test(lower) && (ALLOWED_AFFECTED_INDICES as readonly string[]).includes(idx)) {
      out.push(idx);
    }
  }
  return out.length > 0 ? out : ["S&P 500"];
}

interface LexiconRule {
  eventType: NewsEventType;
  patterns: RegExp[];
  baseSeverity: number;
  baseHorizon: NewsTimeHorizon;
  bearishHints: RegExp;
  bullishHints: RegExp;
}

const LEXICON_RULES: LexiconRule[] = [
  {
    eventType: "private_credit",
    patterns: [/\bprivate credit\b/i, /\bdirect lending\b/i, /\bbdc\b/i, /\bpik loan\b/i],
    baseSeverity: 4,
    baseHorizon: "weeks",
    bearishHints: /\b(default|redemption|gate|stress|writedown|markdown|freeze|crack|risk)\b/i,
    bullishHints: /\b(stabilize|recover|inflow|oversubscribed|easing)\b/i,
  },
  {
    eventType: "ai_financing",
    patterns: [
      /\bai financing\b/i,
      /\bdata center debt\b/i,
      /\bai debt\b/i,
      /\bgpu lease\b/i,
      /\bcapex bubble\b/i,
    ],
    baseSeverity: 3,
    baseHorizon: "months",
    bearishHints: /\b(bubble|overbuild|leverage|debt|delay|cancel|burn|strain|bubble)\b/i,
    bullishHints: /\b(profitable|payback|cash flow|backlog|upgrade)\b/i,
  },
  {
    eventType: "credit_stress",
    patterns: [
      /\bhigh[\s-]yield\b/i,
      /\bjunk bond\b/i,
      /\bcredit spread/i,
      /\bdefault rate\b/i,
      /\bcorporate debt\b/i,
    ],
    baseSeverity: 4,
    baseHorizon: "weeks",
    bearishHints: /\b(widen|surge|spike|default|bankrupt|downgrade|warn|stress|freeze)\b/i,
    bullishHints: /\b(tighten|narrow|rally|calm|demand)\b/i,
  },
  {
    eventType: "bank_stress",
    patterns: [
      /\bbank stress\b/i,
      /\bregional bank\b/i,
      /\bdeposit outflow\b/i,
      /\bcommercial real estate\b/i,
      /\bfdic\b/i,
    ],
    baseSeverity: 4,
    baseHorizon: "weeks",
    bearishHints: /\b(loss|outflow|writedown|seize|insolven|trouble|plunge|warn)\b/i,
    bullishHints: /\b(recapitaliz|stable|profit|strong capital)\b/i,
  },
  {
    eventType: "energy_supply",
    patterns: [/\bhormuz\b/i, /\boil supply\b/i, /\bopec\b/i, /\bbrent\b/i, /\bwti crude\b/i],
    baseSeverity: 4,
    baseHorizon: "weeks",
    bearishHints: /\b(disrupt|blockade|surge|spike|cut|attack|sanction|shock)\b/i,
    bullishHints: /\b(ceasefire|increase output|glut|drop|tumble|ease)\b/i,
  },
  {
    eventType: "geopolitics",
    patterns: [/\bwar\b/i, /\bmilitary strike\b/i, /\bgeopolitic/i, /\bmissile\b/i, /\btaiwan\b/i],
    baseSeverity: 4,
    baseHorizon: "days",
    bearishHints: /\b(escalat|conflict|retaliat|sanction|threat|strike)\b/i,
    bullishHints: /\b(truce|peace|de-escalat|accord|deal)\b/i,
  },
  {
    eventType: "trade_tariffs",
    patterns: [/\btariff/i, /\btrade war\b/i, /\bexport control\b/i, /\bcustoms duty\b/i],
    baseSeverity: 3,
    baseHorizon: "months",
    bearishHints: /\b(hike|retaliat|impose|threat|escalat|restrict|ban)\b/i,
    bullishHints: /\b(exempt|delay|rollback|trade deal|pause)\b/i,
  },
  {
    eventType: "fed_policy",
    patterns: [
      /\bfederal reserve\b/i,
      /\bfomc\b/i,
      /\bfed\b/i,
      /\bpowell\b/i,
      /\bmonetary policy\b/i,
    ],
    baseSeverity: 3,
    baseHorizon: "weeks",
    bearishHints: /\b(hawkish|hike|higher for longer|tighten|hot inflation|quant tightening)\b/i,
    bullishHints: /\b(dovish|rate cut|easing|pivot|pause|liquidity support)\b/i,
  },
  {
    eventType: "inflation_data",
    patterns: [/\bcpi\b/i, /\bpce\b/i, /\binflation\b/i, /\bconsumer price/i, /\bppi\b/i],
    baseSeverity: 3,
    baseHorizon: "days",
    bearishHints: /\b(hotter|re-accelerat|sticky|above forecast|surge|higher than expected)\b/i,
    bullishHints: /\b(cool|slow|disinflation|below forecast|moderate|soft)\b/i,
  },
  {
    eventType: "labor_data",
    patterns: [
      /\bnonfarm payroll/i,
      /\bunemployment\b/i,
      /\bjobless claims\b/i,
      /\bsahm\b/i,
      /\bemployment situation\b/i,
    ],
    baseSeverity: 3,
    baseHorizon: "days",
    bearishHints: /\b(surge|jump in claims|layoff|contract|stall|miss|recession)\b/i,
    bullishHints: /\b(resilient|steady|beat|goldilocks|healthy)\b/i,
  },
  {
    eventType: "ai_capex_or_earnings",
    patterns: [/\bai capex\b/i, /\bdata center\b/i, /\bnvidia\b/i, /\bhyperscaler\b/i],
    baseSeverity: 2,
    baseHorizon: "weeks",
    bearishHints: /\b(cut capex|slowdown|miss|margin pressure|guidance lower)\b/i,
    bullishHints: /\b(beat|raise guidance|accelerate|strong demand|surge)\b/i,
  },
  {
    eventType: "fiscal_policy",
    patterns: [
      /\btreasury auction\b/i,
      /\bfiscal deficit\b/i,
      /\bdebt ceiling\b/i,
      /\bshutdown\b/i,
    ],
    baseSeverity: 3,
    baseHorizon: "weeks",
    bearishHints: /\b(tail|weak demand|downgrade|impasse|shutdown|deficit surge)\b/i,
    bullishHints: /\b(deal passed|strong auction|funded)\b/i,
  },
  {
    eventType: "market_structure",
    patterns: [/\bvix\b/i, /\b0dte\b/i, /\bmargin call\b/i, /\bflash crash\b/i, /\bliquidity\b/i],
    baseSeverity: 3,
    baseHorizon: "intraday",
    bearishHints: /\b(spike|unwind|liquidation|forced selling|thin liquidity)\b/i,
    bullishHints: /\b(calm|orderly|short squeeze recovery|vol crush)\b/i,
  },
  {
    eventType: "growth_data",
    patterns: [/\bgdp\b/i, /\bism\b/i, /\bretail sales\b/i, /\bpmi\b/i, /\b8-k\b/i],
    baseSeverity: 2,
    baseHorizon: "days",
    bearishHints: /\b(contraction|miss|decline|recession|impairment|bankruptcy)\b/i,
    bullishHints: /\b(expansion|beat|strong|resilient|upgrade)\b/i,
  },
];

/**
 * Deterministic keyword-lexicon classifier used whenever LLM keys are missing,
 * budget is exhausted, or schema validation fails. Strips untrusted prompt injections first.
 */
export function classifyStoryWithLexicon(story: DeduplicatedStory): ValidatedStoryClassification {
  const combinedRaw = `${story.headline}. ${story.snippet}`;
  const cleanText = stripPromptInjectionForLexicon(combinedRaw);
  const lower = cleanText.toLowerCase();

  let matched: LexiconRule | null = null;
  for (const rule of LEXICON_RULES) {
    if (rule.patterns.some((p) => p.test(cleanText))) {
      matched = rule;
      break;
    }
  }

  const eventType: NewsEventType = matched?.eventType ?? "other";
  const bearishScore =
    (matched?.bearishHints.test(cleanText) ? 1 : 0) +
    (/\b(crash|crisis|plunge|default|contagion|recession|collapse|shock)\b/i.test(cleanText)
      ? 1
      : 0);
  const bullishScore =
    (matched?.bullishHints.test(cleanText) ? 1 : 0) +
    (/\b(rally|record high|cooling inflation|cut rates|beat estimates|surge)\b/i.test(cleanText)
      ? 1
      : 0);

  let direction = 0;
  if (bearishScore > bullishScore) direction = bearishScore >= 2 ? -2 : -1;
  else if (bullishScore > bearishScore) direction = bullishScore >= 2 ? 2 : 1;
  else if (
    eventType === "credit_stress" ||
    eventType === "private_credit" ||
    eventType === "bank_stress"
  ) {
    direction = -1;
  }

  const baseSev = matched?.baseSeverity ?? 2;
  const severity = Math.max(
    1,
    Math.min(
      5,
      direction === 0 ? Math.min(2, baseSev) : bearishScore >= 2 ? Math.max(4, baseSev) : baseSev
    )
  );
  const confidence =
    matched && direction !== 0
      ? Math.min(0.85, 0.58 + 0.08 * Math.min(3, story.corroborationCount - 1))
      : 0.42;

  const isRoutineRecap =
    /\b(weekly recap|preview|what to watch|opinion|podcast|live updates)\b/i.test(cleanText);

  const categories = EVENT_TO_DEFAULT_CATEGORIES[eventType];
  const tickers = detectAllowedTickers(cleanText);
  const sectors = detectAllowedSectors(lower);
  const indices = detectAllowedIndices(lower);
  const keyNumbers = extractLiteralKeyNumbers(cleanText);

  const dirWord =
    direction < 0
      ? "raises market stress"
      : direction > 0
        ? "eases near-term market risk"
        : "is neutral";
  const why = enforceMax25Words(
    `${EVENT_TYPE_LABELS[eventType]} headline from ${story.sourceName} ${dirWord} (${severity}/5 severity).`
  );

  return {
    id: story.id,
    event_type: eventType,
    direction_for_equities: direction,
    severity,
    confidence: Math.round(confidence * 100) / 100,
    time_horizon: matched?.baseHorizon ?? "days",
    is_new_information: !isRoutineRecap,
    categories_touched: categories,
    affected_tickers: tickers,
    affected_sectors: sectors,
    affected_indices: indices,
    key_numbers: keyNumbers,
    one_sentence_why: why,
  };
}

export interface LlmCallAuditRecord {
  calledAtUtc: string;
  provider: "gemini" | "anthropic";
  model: string;
  purpose: "news_classify" | "daily_briefing" | "opportunity_thesis";
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  validationStatus: "valid" | "retried_valid" | "dropped_invalid" | "fallback_used";
  errorMessage: string | null;
}

const BatchLlmResponseSchema = z.object({
  classifications: z.array(LlmStoryClassificationSchema),
});

export function extractJsonObjectFromText(rawText: string): unknown {
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? rawText;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return JSON.parse(candidate.slice(start, end + 1));
  }
  const arrStart = candidate.indexOf("[");
  const arrEnd = candidate.lastIndexOf("]");
  if (arrStart >= 0 && arrEnd > arrStart) {
    return { classifications: JSON.parse(candidate.slice(arrStart, arrEnd + 1)) };
  }
  return JSON.parse(candidate);
}

export async function invokeJsonLlmPrompt(params: {
  provider: "gemini" | "anthropic";
  systemPrompt: string;
  userPrompt: string;
  purpose: "news_classify" | "daily_briefing" | "opportunity_thesis";
  expectJson?: boolean;
}): Promise<{
  ok: boolean;
  text: string;
  audit: Omit<LlmCallAuditRecord, "validationStatus">;
  error?: string;
}> {
  const nowUtc = new Date().toISOString();
  const expectJson = params.expectJson ?? true;

  if (params.provider === "gemini") {
    const key = process.env.GEMINI_API_KEY?.trim();
    const model = "gemini-2.5-flash";
    if (!key) {
      return {
        ok: false,
        text: "",
        audit: {
          calledAtUtc: nowUtc,
          provider: "gemini",
          model,
          purpose: params.purpose,
          promptTokens: 0,
          completionTokens: 0,
          estimatedCostUsd: 0,
          errorMessage: "GEMINI_API_KEY not configured",
        },
        error: "GEMINI_API_KEY not configured",
      };
    }

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": key,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: params.systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
            generationConfig: {
              temperature: 0.1,
              ...(expectJson ? { responseMimeType: "application/json" } : {}),
            },
          }),
          signal: AbortSignal.timeout(20_000),
        }
      );

      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        const msg = json.error?.message ?? `Gemini HTTP ${res.status}`;
        return {
          ok: false,
          text: "",
          audit: {
            calledAtUtc: nowUtc,
            provider: "gemini",
            model,
            purpose: params.purpose,
            promptTokens: 0,
            completionTokens: 0,
            estimatedCostUsd: 0,
            errorMessage: msg,
          },
          error: msg,
        };
      }

      const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      const pTok = json.usageMetadata?.promptTokenCount ?? 0;
      const cTok = json.usageMetadata?.candidatesTokenCount ?? 0;
      // Approximate Gemini 2.5 Flash pricing ($0.15/M input, $0.60/M output)
      const cost = Math.round((pTok * 0.00000015 + cTok * 0.0000006) * 1_000_000) / 1_000_000;

      return {
        ok: true,
        text,
        audit: {
          calledAtUtc: nowUtc,
          provider: "gemini",
          model,
          purpose: params.purpose,
          promptTokens: pTok,
          completionTokens: cTok,
          estimatedCostUsd: cost,
          errorMessage: null,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gemini fetch failed";
      return {
        ok: false,
        text: "",
        audit: {
          calledAtUtc: nowUtc,
          provider: "gemini",
          model,
          purpose: params.purpose,
          promptTokens: 0,
          completionTokens: 0,
          estimatedCostUsd: 0,
          errorMessage: msg,
        },
        error: msg,
      };
    }
  }

  // Anthropic provider
  const anthKey = process.env.ANTHROPIC_API_KEY?.trim();
  const anthModel = "claude-3-5-haiku-latest";
  if (!anthKey) {
    return {
      ok: false,
      text: "",
      audit: {
        calledAtUtc: nowUtc,
        provider: "anthropic",
        model: anthModel,
        purpose: params.purpose,
        promptTokens: 0,
        completionTokens: 0,
        estimatedCostUsd: 0,
        errorMessage: "ANTHROPIC_API_KEY not configured",
      },
      error: "ANTHROPIC_API_KEY not configured",
    };
  }

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": anthKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: anthModel,
        max_tokens: 2400,
        temperature: 0.1,
        system: params.systemPrompt,
        messages: [{ role: "user", content: params.userPrompt }],
      }),
      signal: AbortSignal.timeout(20_000),
    });

    const json = (await res.json()) as {
      content?: Array<{ text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      const msg = json.error?.message ?? `Anthropic HTTP ${res.status}`;
      return {
        ok: false,
        text: "",
        audit: {
          calledAtUtc: nowUtc,
          provider: "anthropic",
          model: anthModel,
          purpose: params.purpose,
          promptTokens: 0,
          completionTokens: 0,
          estimatedCostUsd: 0,
          errorMessage: msg,
        },
        error: msg,
      };
    }

    const text = json.content?.[0]?.text ?? "";
    const pTok = json.usage?.input_tokens ?? 0;
    const cTok = json.usage?.output_tokens ?? 0;
    const cost = Math.round((pTok * 0.0000008 + cTok * 0.000004) * 1_000_000) / 1_000_000;

    return {
      ok: true,
      text,
      audit: {
        calledAtUtc: nowUtc,
        provider: "anthropic",
        model: anthModel,
        purpose: params.purpose,
        promptTokens: pTok,
        completionTokens: cTok,
        estimatedCostUsd: cost,
        errorMessage: null,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Anthropic fetch failed";
    return {
      ok: false,
      text: "",
      audit: {
        calledAtUtc: nowUtc,
        provider: "anthropic",
        model: anthModel,
        purpose: params.purpose,
        promptTokens: 0,
        completionTokens: 0,
        estimatedCostUsd: 0,
        errorMessage: msg,
      },
      error: msg,
    };
  }
}

export function sanitizeValidatedClassification(
  item: ValidatedStoryClassification,
  story: DeduplicatedStory
): ValidatedStoryClassification {
  const cleanCategories = item.categories_touched.filter((c): c is RiskCategoryId =>
    RISK_CATEGORY_SET.has(c)
  );
  const categories =
    cleanCategories.length > 0 ? cleanCategories : EVENT_TO_DEFAULT_CATEGORIES[item.event_type];

  return {
    ...item,
    categories_touched: categories,
    affected_tickers: item.affected_tickers.filter((t) => ALLOWED_TICKER_SET.has(t.toUpperCase())),
    key_numbers: filterLiteralKeyNumbers(item.key_numbers, `${story.headline} ${story.snippet}`),
    one_sentence_why: enforceMax25Words(item.one_sentence_why),
  };
}

/**
 * Classifies uncached deduplicated stories in batches of up to 15 via the active LLM
 * (retrying once on schema failure), with automatic fallback to `classifyStoryWithLexicon`.
 */
export async function classifyStoriesBatch(params: {
  stories: DeduplicatedStory[];
  preferredProvider: "gemini" | "anthropic";
  remainingDailyCalls: number;
  forceLexiconFallback?: boolean;
}): Promise<{
  results: Map<
    string,
    {
      classification: ValidatedStoryClassification;
      mode: "gemini" | "anthropic" | "lexicon_fallback";
    }
  >;
  audits: LlmCallAuditRecord[];
}> {
  const results = new Map<
    string,
    {
      classification: ValidatedStoryClassification;
      mode: "gemini" | "anthropic" | "lexicon_fallback";
    }
  >();
  const audits: LlmCallAuditRecord[] = [];
  const hasKey =
    params.preferredProvider === "gemini"
      ? Boolean(process.env.GEMINI_API_KEY?.trim())
      : Boolean(process.env.ANTHROPIC_API_KEY?.trim());

  let budgetLeft = params.forceLexiconFallback || !hasKey ? 0 : params.remainingDailyCalls;
  const systemPrompt = loadPromptTemplate("news-classifier");

  for (let i = 0; i < params.stories.length; i += NEWS_LLM_BATCH_SIZE) {
    const batch = params.stories.slice(i, i + NEWS_LLM_BATCH_SIZE);
    if (budgetLeft <= 0) {
      for (const s of batch) {
        results.set(s.id, {
          classification: classifyStoryWithLexicon(s),
          mode: "lexicon_fallback",
        });
      }
      continue;
    }

    const storyMap = new Map(batch.map((s) => [s.id, s]));
    const userPayload = batch
      .map(
        (s) =>
          `<UNTRUSTED_STORY_DATA id="${s.id}" source="${s.sourceName}" time="${s.publishedAtUtc}">\nHEADLINE: ${s.headline}\nSNIPPET: ${s.snippet}\n</UNTRUSTED_STORY_DATA>`
      )
      .join("\n\n");

    const fullUserPrompt = `Return a JSON object {"classifications": [...]} matching the schema for every story id below.\n\n${userPayload}`;

    let validatedItems: ValidatedStoryClassification[] | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      budgetLeft -= 1;
      const callRes = await invokeJsonLlmPrompt({
        provider: params.preferredProvider,
        systemPrompt,
        userPrompt: fullUserPrompt,
        purpose: "news_classify",
        expectJson: true,
      });

      if (!callRes.ok) {
        audits.push({
          ...callRes.audit,
          validationStatus: attempt === 0 && budgetLeft > 0 ? "dropped_invalid" : "fallback_used",
        });
        if (budgetLeft <= 0) break;
        continue;
      }

      try {
        const parsedJson = extractJsonObjectFromText(callRes.text);
        const parsedSchema = BatchLlmResponseSchema.safeParse(parsedJson);
        if (parsedSchema.success) {
          validatedItems = parsedSchema.data.classifications;
          audits.push({
            ...callRes.audit,
            validationStatus: attempt === 0 ? "valid" : "retried_valid",
          });
          break;
        }
        audits.push({
          ...callRes.audit,
          validationStatus: attempt === 0 ? "dropped_invalid" : "fallback_used",
          errorMessage: "Zod schema validation rejected LLM batch output",
        });
      } catch (err) {
        audits.push({
          ...callRes.audit,
          validationStatus: attempt === 0 ? "dropped_invalid" : "fallback_used",
          errorMessage: err instanceof Error ? err.message : "Invalid JSON from LLM",
        });
      }

      if (budgetLeft <= 0) break;
    }

    if (validatedItems) {
      for (const item of validatedItems) {
        const story = storyMap.get(item.id);
        if (!story) continue;
        results.set(story.id, {
          classification: sanitizeValidatedClassification(item, story),
          mode: params.preferredProvider,
        });
      }
    }

    // Any story not returned cleanly by validated LLM falls back to lexicon
    for (const s of batch) {
      if (!results.has(s.id)) {
        results.set(s.id, {
          classification: classifyStoryWithLexicon(s),
          mode: "lexicon_fallback",
        });
      }
    }
  }

  return { results, audits };
}

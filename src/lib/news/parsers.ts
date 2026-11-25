import { z } from "zod";
import type { NewsSourceType, RawFetchedStory } from "@/lib/news/types";

const ENTITY_MAP: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&ndash;": "-",
  "&mdash;": "-",
  "&rsquo;": "'",
  "&lsquo;": "'",
  "&rdquo;": '"',
  "&ldquo;": '"',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp|ndash|mdash|rsquo|lsquo|rdquo|ldquo|#39|#x27);/gi,
      (m) => ENTITY_MAP[m.toLowerCase()] ?? m
    )
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code >= 32 && code < 65535 ? String.fromCharCode(code) : " ";
    });
}

export function cleanSnippet(raw: string, maxLen = 360): string {
  const withoutCdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // Unescape twice in case feeds double-encode HTML descriptions inside RSS XML
  const unescaped = decodeHtmlEntities(decodeHtmlEntities(withoutCdata));
  const stripped = unescaped
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (stripped.length <= maxLen) return stripped;
  return `${stripped.slice(0, maxLen - 3).trim()}...`;
}

function extractTagValue(block: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const m = block.match(regex);
  if (!m?.[1]) return "";
  return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

function extractAtomLink(block: string): string {
  const hrefMatch = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (hrefMatch?.[1]) return decodeHtmlEntities(hrefMatch[1].trim());
  return decodeHtmlEntities(extractTagValue(block, "link"));
}

function toValidHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizePublishedIso(rawDate: string): string {
  const cleaned = rawDate.trim();
  if (!cleaned) return new Date().toISOString();
  const ms = Date.parse(cleaned);
  if (!Number.isFinite(ms)) return new Date().toISOString();
  return new Date(ms).toISOString();
}

/**
 * Parses standard RSS 2.0 (<item>) and Atom (<entry>) XML feeds into bounded
 * headline + snippet metadata only (never downloading full article bodies).
 */
export function parseRssOrAtomFeed(
  xml: string,
  options: {
    defaultSourceName: string;
    sourceType: NewsSourceType;
    queryHint?: string;
    extractPublisherFromTitle?: boolean;
    limit?: number;
  }
): RawFetchedStory[] {
  const limit = options.limit ?? 25;
  const blocks = [
    ...(xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? []),
    ...(xml.match(/<entry\b[\s\S]*?<\/entry>/gi) ?? []),
  ];

  const stories: RawFetchedStory[] = [];
  for (const block of blocks) {
    if (stories.length >= limit) break;

    let headline = cleanSnippet(extractTagValue(block, "title"), 220);
    if (!headline) continue;

    const rawUrl = extractTagValue(block, "link") || extractAtomLink(block);
    const validUrl = toValidHttpUrl(rawUrl);
    if (!validUrl) continue;

    let sourceName =
      cleanSnippet(extractTagValue(block, "source"), 60) || options.defaultSourceName;
    if (options.extractPublisherFromTitle) {
      const lastDash = headline.lastIndexOf(" - ");
      if (lastDash > 16) {
        const trailingPublisher = headline.slice(lastDash + 3).trim();
        if (trailingPublisher.length >= 2 && trailingPublisher.length <= 50) {
          sourceName = sourceName === options.defaultSourceName ? trailingPublisher : sourceName;
          headline = headline.slice(0, lastDash).trim();
        }
      }
    }

    const rawDesc =
      extractTagValue(block, "description") ||
      extractTagValue(block, "summary") ||
      extractTagValue(block, "content");
    let snippet = cleanSnippet(rawDesc, 340);
    if (!snippet || snippet.toLowerCase() === headline.toLowerCase()) {
      snippet = `${headline} (Reported via ${sourceName})`;
    }

    const rawDate =
      extractTagValue(block, "pubDate") ||
      extractTagValue(block, "published") ||
      extractTagValue(block, "updated") ||
      extractTagValue(block, "dc:date");

    stories.push({
      headline,
      snippet,
      sourceName,
      sourceType: options.sourceType,
      url: validUrl,
      publishedAtUtc: normalizePublishedIso(rawDate),
      queryHint: options.queryHint,
    });
  }

  return stories;
}

const SecSubmissionsSchema = z.object({
  cik: z.union([z.string(), z.number()]),
  name: z.string().optional(),
  filings: z.object({
    recent: z.object({
      form: z.array(z.string()),
      filingDate: z.array(z.string()),
      accessionNumber: z.array(z.string()),
      primaryDocument: z.array(z.string()),
      primaryDocDescription: z.array(z.string()).optional(),
      items: z.array(z.string()).optional(),
    }),
  }),
});

const SEC_8K_ITEM_LABELS: Record<string, string> = {
  "1.01": "Entry into Material Agreement",
  "1.02": "Termination of Material Agreement",
  "1.03": "Bankruptcy or Receivership",
  "1.05": "Material Cybersecurity Incident",
  "2.01": "Acquisition or Disposition of Assets",
  "2.02": "Results of Operations & Financial Condition",
  "2.03": "Creation of Direct Financial Obligation",
  "2.04": "Triggering Events Accelerating Obligation",
  "2.05": "Costs Associated with Exit or Disposal",
  "2.06": "Material Impairments",
  "4.02": "Non-Reliance on Prior Financial Statements",
  "5.02": "Departure/Appointment of Officers or Directors",
  "7.01": "Regulation FD Disclosure",
  "8.01": "Other Material Events",
};

/**
 * Extracts recent SEC Form 8-K filings from `data.sec.gov/submissions/CIK*.json`.
 */
export function parseSecSubmissions8k(
  json: unknown,
  ticker: string,
  lookbackDays = 21,
  limit = 5
): RawFetchedStory[] {
  const parsed = SecSubmissionsSchema.safeParse(json);
  if (!parsed.success) return [];

  const cikNum = String(Number(parsed.data.cik));
  const company = parsed.data.name ?? ticker;
  const rec = parsed.data.filings.recent;
  const cutoffMs = Date.now() - lookbackDays * 86_400_000;
  const out: RawFetchedStory[] = [];

  for (let i = 0; i < rec.form.length && out.length < limit; i += 1) {
    if (rec.form[i] !== "8-K") continue;
    const fDate = rec.filingDate[i] ?? "";
    const fMs = Date.parse(`${fDate}T16:00:00.000Z`);
    if (!Number.isFinite(fMs) || fMs < cutoffMs) continue;

    const acc = (rec.accessionNumber[i] ?? "").replace(/-/g, "");
    const doc = rec.primaryDocument[i] ?? "";
    const itemsRaw = (rec.items?.[i] ?? "").trim();
    const itemDesc = itemsRaw
      .split(",")
      .map((code) => {
        const c = code.trim();
        return SEC_8K_ITEM_LABELS[c] ? `Item ${c}: ${SEC_8K_ITEM_LABELS[c]}` : c;
      })
      .filter(Boolean)
      .join("; ");

    const docUrl =
      acc && doc
        ? `https://www.sec.gov/Archives/edgar/data/${cikNum}/${acc}/${doc}`
        : `https://www.sec.gov/edgar/browse/?CIK=${String(parsed.data.cik).padStart(10, "0")}`;

    out.push({
      headline: `${ticker} (${company}) filed Form 8-K${itemDesc ? ` — ${itemDesc}` : ""}`,
      snippet: `Official SEC EDGAR 8-K filing on ${fDate} for ${ticker} (${company}). ${itemDesc || rec.primaryDocDescription?.[i] || "Material corporate event disclosure."}`,
      sourceName: "SEC EDGAR",
      sourceType: "sec",
      url: docUrl,
      publishedAtUtc: new Date(fMs).toISOString(),
      queryHint: ticker,
    });
  }

  return out;
}

const GdeltArticleSchema = z.object({
  articles: z
    .array(
      z.object({
        url: z.string().url(),
        title: z.string().min(4),
        seendate: z.string().optional(),
        domain: z.string().optional(),
      })
    )
    .default([]),
});

export function parseGdeltDocJson(json: unknown, limit = 15): RawFetchedStory[] {
  const parsed = GdeltArticleSchema.safeParse(json);
  if (!parsed.success) return [];

  return parsed.data.articles.slice(0, limit).map((a) => {
    let iso = new Date().toISOString();
    if (a.seendate && /^\d{8}T\d{6}Z$/.test(a.seendate)) {
      const s = a.seendate;
      iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}.000Z`;
    }
    const domain = a.domain ?? "GDELT Wire";
    return {
      headline: cleanSnippet(a.title, 220),
      snippet: `${cleanSnippet(a.title, 220)} (Indexed by GDELT from ${domain})`,
      sourceName: domain,
      sourceType: "search",
      url: a.url,
      publishedAtUtc: iso,
    };
  });
}

const FinnhubNewsItemSchema = z.object({
  headline: z.string().min(4),
  summary: z.string().optional().default(""),
  source: z.string().optional().default("Finnhub"),
  url: z.string().url(),
  datetime: z.number(),
  related: z.string().optional(),
});

export function parseFinnhubNewsJson(json: unknown, limit = 20): RawFetchedStory[] {
  const arr = z.array(FinnhubNewsItemSchema).safeParse(json);
  if (!arr.success) return [];

  return arr.data.slice(0, limit).map((item) => ({
    headline: cleanSnippet(item.headline, 220),
    snippet: cleanSnippet(item.summary || item.headline, 340),
    sourceName: item.source || "Finnhub",
    sourceType: "api",
    url: item.url,
    publishedAtUtc: new Date(item.datetime * 1000).toISOString(),
    queryHint: item.related,
  }));
}

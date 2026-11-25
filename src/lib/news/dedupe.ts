import crypto from "node:crypto";
import { DEFAULT_NEWS_SOURCE_WEIGHTS } from "@/config/news";
import type { CorroboratingSourceRef, DeduplicatedStory, RawFetchedStory } from "@/lib/news/types";

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "to",
  "of",
  "in",
  "for",
  "on",
  "with",
  "as",
  "by",
  "at",
  "from",
  "is",
  "are",
  "was",
  "were",
  "be",
  "that",
  "this",
  "after",
  "says",
  "say",
  "amid",
  "over",
]);

export function normalizeHeadlineTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9\s%.-]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function computeClusterHash(title: string): string {
  const tokens = Array.from(new Set(normalizeHeadlineTokens(title))).sort();
  const base = tokens.slice(0, 8).join("|") || title.toLowerCase().trim();
  return crypto.createHash("sha256").update(base).digest("hex").slice(0, 20);
}

export function computeContentHash(headline: string, snippet: string): string {
  return crypto
    .createHash("sha256")
    .update(`${headline.trim()}::${snippet.trim()}`)
    .digest("hex")
    .slice(0, 24);
}

export function tokenJaccardSimilarity(tokensA: string[], tokensB: string[]): number {
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  for (const t of setA) {
    if (setB.has(t)) overlap += 1;
  }
  const union = setA.size + setB.size - overlap;
  return union > 0 ? overlap / union : 0;
}

export function resolveSourceWeight(
  sourceName: string,
  weightTable: Record<string, number> = DEFAULT_NEWS_SOURCE_WEIGHTS
): number {
  const exact = weightTable[sourceName];
  if (typeof exact === "number" && Number.isFinite(exact)) return exact;

  const lower = sourceName.toLowerCase();
  for (const [key, val] of Object.entries(weightTable)) {
    if (key === "Default") continue;
    if (lower.includes(key.toLowerCase()) || key.toLowerCase().includes(lower)) {
      return val;
    }
  }
  return weightTable.Default ?? DEFAULT_NEWS_SOURCE_WEIGHTS.Default ?? 0.65;
}

/**
 * Deduplicates stories across sources using normalized-title hashing and token Jaccard
 * similarity (>= 0.50 within a 24-hour window), tracking independent corroborating sources
 * and choosing the highest-weight primary headline/URL.
 */
export function deduplicateStories(
  rawStories: RawFetchedStory[],
  weightTable: Record<string, number> = DEFAULT_NEWS_SOURCE_WEIGHTS
): DeduplicatedStory[] {
  const sorted = [...rawStories].sort(
    (a, b) =>
      resolveSourceWeight(b.sourceName, weightTable) -
        resolveSourceWeight(a.sourceName, weightTable) ||
      Date.parse(b.publishedAtUtc) - Date.parse(a.publishedAtUtc)
  );

  interface ClusterAccumulator {
    primary: RawFetchedStory;
    primaryWeight: number;
    clusterHash: string;
    tokens: string[];
    publishedMs: number;
    sources: Map<string, CorroboratingSourceRef>;
    bestPublishedUtc: string;
  }

  const clusters: ClusterAccumulator[] = [];
  const DAY_MS = 24 * 3_600_000;

  for (const story of sorted) {
    const tokens = normalizeHeadlineTokens(story.headline);
    const hash = computeClusterHash(story.headline);
    const pubMs = Date.parse(story.publishedAtUtc) || Date.now();
    const w = resolveSourceWeight(story.sourceName, weightTable);

    let matchedCluster: ClusterAccumulator | null = null;
    for (const c of clusters) {
      if (Math.abs(pubMs - c.publishedMs) > DAY_MS) continue;
      if (c.clusterHash === hash) {
        matchedCluster = c;
        break;
      }
      if (tokens.length >= 4 && c.tokens.length >= 4) {
        const sim = tokenJaccardSimilarity(tokens, c.tokens);
        if (sim >= 0.5) {
          matchedCluster = c;
          break;
        }
      }
    }

    const srcKey = story.sourceName.trim().toLowerCase();
    if (!matchedCluster) {
      const srcMap = new Map<string, CorroboratingSourceRef>();
      srcMap.set(srcKey, {
        sourceName: story.sourceName,
        url: story.url,
        publishedAtUtc: story.publishedAtUtc,
      });
      clusters.push({
        primary: story,
        primaryWeight: w,
        clusterHash: hash,
        tokens,
        publishedMs: pubMs,
        sources: srcMap,
        bestPublishedUtc: story.publishedAtUtc,
      });
    } else {
      if (!matchedCluster.sources.has(srcKey)) {
        matchedCluster.sources.set(srcKey, {
          sourceName: story.sourceName,
          url: story.url,
          publishedAtUtc: story.publishedAtUtc,
        });
      }
      if (w > matchedCluster.primaryWeight) {
        matchedCluster.primary = story;
        matchedCluster.primaryWeight = w;
      }
      if (story.publishedAtUtc > matchedCluster.bestPublishedUtc) {
        matchedCluster.bestPublishedUtc = story.publishedAtUtc;
      }
    }
  }

  const nowIso = new Date().toISOString();
  return clusters.map((c) => {
    const contentHash = computeContentHash(c.primary.headline, c.primary.snippet);
    const dayBucket = c.primary.publishedAtUtc.slice(0, 10);
    const id = `story_${crypto
      .createHash("sha256")
      .update(`${dayBucket}::${c.clusterHash}`)
      .digest("hex")
      .slice(0, 16)}`;

    return {
      id,
      clusterHash: c.clusterHash,
      contentHash,
      headline: c.primary.headline,
      snippet: c.primary.snippet,
      sourceName: c.primary.sourceName,
      sourceType: c.primary.sourceType,
      url: c.primary.url,
      publishedAtUtc: c.bestPublishedUtc,
      fetchedAtUtc: nowIso,
      corroborationCount: c.sources.size,
      corroboratingSources: Array.from(c.sources.values()),
      sourceWeight: c.primaryWeight,
    };
  });
}

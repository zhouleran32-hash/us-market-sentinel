import {
  DEFAULT_GOOGLE_NEWS_QUERIES,
  DEFAULT_WATCHLIST_TICKERS,
  TRACKED_SEC_CIKS,
  type NewsSourceToggles,
} from "@/config/news";
import {
  parseFinnhubNewsJson,
  parseGdeltDocJson,
  parseRssOrAtomFeed,
  parseSecSubmissions8k,
} from "@/lib/news/parsers";
import type { RawFetchedStory } from "@/lib/news/types";
import { fetchWithRetry } from "@/lib/providers/http";
import type { ProviderName } from "@/lib/providers/types";

export interface NewsProviderFetchOutcome {
  providerKey: ProviderName;
  ok: boolean;
  stories: RawFetchedStory[];
  endpoint: string;
  statusCode: number;
  latencyMs: number;
  error?: string;
}

const FED_FEEDS = [
  { name: "Federal Reserve", url: "https://www.federalreserve.gov/feeds/press_monetary.xml" },
  { name: "Federal Reserve", url: "https://www.federalreserve.gov/feeds/press_all.xml" },
  { name: "Federal Reserve", url: "https://www.federalreserve.gov/feeds/speeches.xml" },
];

const BLS_BEA_FEEDS = [
  { name: "BLS", url: "https://www.bls.gov/feed/bls_latest.rss" },
  { name: "BEA", url: "https://apps.bea.gov/rss/rss.xml" },
];

export async function fetchOfficialMacroNews(
  toggles: NewsSourceToggles
): Promise<NewsProviderFetchOutcome> {
  const start = Date.now();
  const feeds: Array<{ name: string; url: string }> = [];
  if (toggles.fed_rss) feeds.push(...FED_FEEDS);
  if (toggles.bls_bea_rss) feeds.push(...BLS_BEA_FEEDS);

  if (feeds.length === 0) {
    return {
      providerKey: "news_official",
      ok: true,
      stories: [],
      endpoint: "disabled",
      statusCode: 0,
      latencyMs: 0,
    };
  }

  const stories: RawFetchedStory[] = [];
  let lastStatus = 200;
  let lastError: string | undefined;

  for (const feed of feeds) {
    const res = await fetchWithRetry(feed.url, { timeoutMs: 9_000, retries: 1 });
    lastStatus = res.status;
    if (!res.ok || !res.text.includes("<")) {
      lastError = res.error ?? `HTTP ${res.status} on ${feed.name}`;
      continue;
    }
    const items = parseRssOrAtomFeed(res.text, {
      defaultSourceName: feed.name,
      sourceType: "official",
      limit: 12,
    });
    stories.push(...items);
  }

  return {
    providerKey: "news_official",
    ok: stories.length > 0,
    stories,
    endpoint: feeds[0]!.url,
    statusCode: lastStatus,
    latencyMs: Date.now() - start,
    error: stories.length > 0 ? undefined : (lastError ?? "No official RSS items returned"),
  };
}

export async function fetchSec8kNews(
  toggles: NewsSourceToggles
): Promise<NewsProviderFetchOutcome> {
  const start = Date.now();
  if (!toggles.sec_edgar) {
    return {
      providerKey: "news_sec",
      ok: true,
      stories: [],
      endpoint: "disabled",
      statusCode: 0,
      latencyMs: 0,
    };
  }

  const ua = process.env.SEC_USER_AGENT?.trim() || "CrashRiskCommandCenter contact@example.com";
  const stories: RawFetchedStory[] = [];
  let lastStatus = 0;
  let lastError: string | undefined;

  for (const item of TRACKED_SEC_CIKS.slice(0, 6)) {
    const url = `https://data.sec.gov/submissions/CIK${item.cik}.json`;
    const res = await fetchWithRetry(url, {
      timeoutMs: 8_000,
      retries: 0,
      headers: { "User-Agent": ua },
    });
    lastStatus = res.status;
    if (!res.ok) {
      lastError = res.error ?? `SEC HTTP ${res.status}`;
      continue;
    }
    try {
      const json = JSON.parse(res.text) as unknown;
      stories.push(...parseSecSubmissions8k(json, item.ticker, 25, 3));
    } catch {
      lastError = `Invalid JSON from SEC ${item.ticker}`;
    }
    // Fair access throttle <= 5 req/sec
    await new Promise((r) => setTimeout(r, 220));
  }

  return {
    providerKey: "news_sec",
    ok: lastStatus === 200 || stories.length > 0,
    stories,
    endpoint: "https://data.sec.gov/submissions/",
    statusCode: lastStatus,
    latencyMs: Date.now() - start,
    error: lastStatus === 200 || stories.length > 0 ? undefined : lastError,
  };
}

export async function fetchAggregatedRssNews(
  toggles: NewsSourceToggles
): Promise<NewsProviderFetchOutcome> {
  const start = Date.now();
  const stories: RawFetchedStory[] = [];
  let lastStatus = 200;
  let lastError: string | undefined;

  if (toggles.google_news) {
    for (const q of DEFAULT_GOOGLE_NEWS_QUERIES) {
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q.query)}&hl=en-US&gl=US&ceid=US:en`;
      const res = await fetchWithRetry(url, { timeoutMs: 9_000, retries: 1 });
      lastStatus = res.status;
      if (!res.ok) {
        lastError = res.error ?? `Google News HTTP ${res.status}`;
        continue;
      }
      stories.push(
        ...parseRssOrAtomFeed(res.text, {
          defaultSourceName: "Google News Wire",
          sourceType: "search",
          queryHint: q.tag,
          extractPublisherFromTitle: true,
          limit: 8,
        })
      );
    }
  }

  if (toggles.yahoo_rss) {
    const syms = DEFAULT_WATCHLIST_TICKERS.slice(0, 8).join(",");
    const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(syms)}&region=US&lang=en-US`;
    const res = await fetchWithRetry(url, { timeoutMs: 8_000, retries: 1 });
    lastStatus = res.status;
    if (res.ok) {
      stories.push(
        ...parseRssOrAtomFeed(res.text, {
          defaultSourceName: "Yahoo Finance",
          sourceType: "wire",
          limit: 15,
        })
      );
    } else if (!lastError) {
      lastError = res.error ?? `Yahoo RSS HTTP ${res.status}`;
    }
  }

  if (toggles.gdelt) {
    const gdeltUrl =
      "https://api.gdeltproject.org/api/v2/doc/doc?query=(%22Federal%20Reserve%22%20OR%20%22private%20credit%22%20OR%20%22high%20yield%22)%20sourcelang:eng&mode=ArtList&maxrecords=12&format=json";
    const res = await fetchWithRetry(gdeltUrl, { timeoutMs: 9_000, retries: 0 });
    if (res.ok) {
      try {
        stories.push(...parseGdeltDocJson(JSON.parse(res.text) as unknown, 12));
      } catch {
        // Ignore GDELT parse error cleanly
      }
    }
  }

  if (toggles.finnhub && process.env.FINNHUB_API_KEY?.trim()) {
    const finUrl = `https://finnhub.io/api/v1/news?category=general&token=${encodeURIComponent(
      process.env.FINNHUB_API_KEY.trim()
    )}`;
    const res = await fetchWithRetry(finUrl, { timeoutMs: 8_000, retries: 0 });
    if (res.ok) {
      try {
        stories.push(...parseFinnhubNewsJson(JSON.parse(res.text) as unknown, 15));
      } catch {
        // Ignore Finnhub parse error cleanly
      }
    }
  }

  return {
    providerKey: "news_rss",
    ok: stories.length > 0,
    stories,
    endpoint: "https://news.google.com/rss/search",
    statusCode: lastStatus,
    latencyMs: Date.now() - start,
    error: stories.length > 0 ? undefined : (lastError ?? "No RSS headlines fetched"),
  };
}

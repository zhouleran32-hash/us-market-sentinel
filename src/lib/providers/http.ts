import { sanitizeUrlSecrets } from "@/lib/providers/types";

export interface HttpFetchOptions {
  timeoutMs?: number;
  retries?: number;
  headers?: Record<string, string>;
}

export interface HttpFetchResult {
  ok: boolean;
  status: number;
  text: string;
  buffer: ArrayBuffer;
  latencyMs: number;
  sanitizedUrl: string;
  error?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch an external endpoint with timeout, exponential backoff retries,
 * and automatic secret scrubbing for audit logs.
 */
export async function fetchWithRetry(
  url: string,
  options: HttpFetchOptions = {}
): Promise<HttpFetchResult> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const maxRetries = options.retries ?? 2;
  const sanitizedUrl = sanitizeUrlSecrets(url);
  const start = Date.now();

  let lastStatus = 0;
  let lastError = "Request failed";

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": "CrashRiskCommandCenter/1.0 (+local-personal-research)",
          ...options.headers,
        },
        cache: "no-store",
      });
      clearTimeout(timer);
      lastStatus = res.status;

      const buffer = await res.arrayBuffer();
      const text = new TextDecoder("utf-8", { fatal: false }).decode(buffer);

      if (res.ok) {
        return {
          ok: true,
          status: res.status,
          text,
          buffer,
          latencyMs: Date.now() - start,
          sanitizedUrl,
        };
      }

      lastError = `HTTP ${res.status} from ${sanitizedUrl}`;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === maxRetries) {
        return {
          ok: false,
          status: res.status,
          text,
          buffer,
          latencyMs: Date.now() - start,
          sanitizedUrl,
          error: lastError,
        };
      }
    } catch (err) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err.message : "Network error";
      if (attempt === maxRetries) {
        return {
          ok: false,
          status: lastStatus,
          text: "",
          buffer: new ArrayBuffer(0),
          latencyMs: Date.now() - start,
          sanitizedUrl,
          error: lastError,
        };
      }
    }

    const backoffMs = 400 * Math.pow(2, attempt);
    await sleep(backoffMs);
  }

  return {
    ok: false,
    status: lastStatus,
    text: "",
    buffer: new ArrayBuffer(0),
    latencyMs: Date.now() - start,
    sanitizedUrl,
    error: lastError,
  };
}

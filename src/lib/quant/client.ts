import {
  BatchRunResponseSchema,
  HealthResponseSchema,
  ModelRunResponseSchema,
  type QuantBatchRunResult,
  type QuantModelRunResult,
  type QuantServiceHealth,
} from "@/lib/quant/types";

export class QuantServiceOfflineError extends Error {
  readonly code = "QUANT_SERVICE_OFFLINE";

  constructor(message: string) {
    super(message);
    this.name = "QuantServiceOfflineError";
  }
}

export function getQuantServiceUrl(): string {
  const raw = process.env.QUANT_SERVICE_URL?.trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, "");
  }
  return "http://127.0.0.1:8001";
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{ status: number; json: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { detail: text };
    }
    return { status: res.status, json };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network request failed";
    if (err instanceof Error && err.name === "AbortError") {
      throw new QuantServiceOfflineError(
        `Quant service timed out after ${Math.round(timeoutMs / 1000)} seconds.`
      );
    }
    throw new QuantServiceOfflineError(`Quant service unreachable (${msg}).`);
  } finally {
    clearTimeout(timer);
  }
}

export async function checkQuantServiceHealth(
  baseUrl: string = getQuantServiceUrl()
): Promise<{ online: boolean; health: QuantServiceHealth | null; error?: string }> {
  try {
    const { status, json } = await fetchJsonWithTimeout(
      `${baseUrl}/health`,
      { method: "GET" },
      1500
    );
    if (status !== 200) {
      return { online: false, health: null, error: `Health returned HTTP ${status}` };
    }
    const parsed = HealthResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { online: false, health: null, error: "Invalid /health payload from quant service" };
    }
    return { online: true, health: parsed.data };
  } catch (err) {
    return {
      online: false,
      health: null,
      error: err instanceof Error ? err.message : "Quant service offline",
    };
  }
}

export async function runQuantModelRemote(
  payload: {
    model_id: string;
    series: Record<string, Array<{ date: string; value: number }>>;
    core_history: Array<{ date: string; value: number }>;
    params: Record<string, number | string | boolean>;
    portfolio_holdings?: Array<{ ticker: string; market_value_usd: number; beta: number }>;
    seed?: number;
  },
  options?: { baseUrl?: string; timeoutMs?: number }
): Promise<QuantModelRunResult> {
  const baseUrl = options?.baseUrl ?? getQuantServiceUrl();
  const timeoutMs = options?.timeoutMs ?? 25_000;
  const { status, json } = await fetchJsonWithTimeout(
    `${baseUrl}/models/run`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    timeoutMs
  );

  if (status < 200 || status >= 300) {
    const detail =
      json && typeof json === "object" && "detail" in json
        ? String((json as { detail: unknown }).detail)
        : `HTTP ${status}`;
    throw new Error(`Quant model error (${status}): ${detail}`);
  }

  const parsed = ModelRunResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Zod validation failed for model '${payload.model_id}' response.`);
  }
  return parsed.data;
}

export async function runQuantBatchRemote(
  payload: {
    model_ids: string[];
    series: Record<string, Array<{ date: string; value: number }>>;
    core_history: Array<{ date: string; value: number }>;
    params_by_model?: Record<string, Record<string, number | string | boolean>>;
    portfolio_holdings?: Array<{ ticker: string; market_value_usd: number; beta: number }>;
    seed?: number;
  },
  options?: { baseUrl?: string; timeoutMs?: number }
): Promise<QuantBatchRunResult> {
  const baseUrl = options?.baseUrl ?? getQuantServiceUrl();
  const timeoutMs = options?.timeoutMs ?? 90_000;
  const { status, json } = await fetchJsonWithTimeout(
    `${baseUrl}/models/batch`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
    timeoutMs
  );

  if (status < 200 || status >= 300) {
    throw new Error(`Quant batch error (${status})`);
  }

  const parsed = BatchRunResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error("Zod validation failed for quant batch response.");
  }
  return parsed.data;
}

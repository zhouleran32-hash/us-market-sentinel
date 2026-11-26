"use client";

import { ArrowDown, ArrowUp, CheckCircle2, Copy, Info, Terminal, WifiOff } from "lucide-react";
import { useState } from "react";
import { QUANT_START_COMMAND } from "@/config/quant-models";
import type { QuantEvidenceLabel, QuantModelStatus } from "@/lib/quant/types";

export function QuantStatusBadge({ status }: { status: QuantModelStatus }) {
  if (status === "Stress") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[13px] font-medium text-red-700 dark:text-red-300">
        <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Stress · Higher risk
      </span>
    );
  }
  if (status === "Watch") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/45 bg-amber-500/15 px-2.5 py-0.5 text-[13px] font-medium text-amber-800 dark:text-amber-200">
        <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Watch · Elevated risk
      </span>
    );
  }
  if (status === "Normal") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[13px] font-medium text-emerald-800 dark:text-emerald-200">
        <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Normal · Lower risk
      </span>
    );
  }
  if (status === "Informational") {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[13px] font-medium text-sky-800 dark:text-sky-200">
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Informational lens
      </span>
    );
  }
  return (
    <span className="border-border bg-muted text-foreground inline-flex items-center rounded-md border px-2.5 py-0.5 text-[13px] font-medium">
      Insufficient data
    </span>
  );
}

export function EvidenceBadge({ label }: { label: QuantEvidenceLabel }) {
  const styles: Record<QuantEvidenceLabel, string> = {
    Strong: "border-emerald-500/45 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
    Moderate: "border-sky-500/45 bg-sky-500/15 text-sky-800 dark:text-sky-200",
    Weak: "border-amber-500/45 bg-amber-500/15 text-amber-800 dark:text-amber-200",
    "No evidence": "border-border bg-muted text-slate-700 dark:text-slate-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-[13px] font-medium ${styles[label]}`}
    >
      Evidence: {label}
    </span>
  );
}

export function QuantServiceOfflineBanner({ online, error }: { online: boolean; error?: string }) {
  const [copied, setCopied] = useState(false);

  if (online) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(QUANT_START_COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable inside restricted iframes
    }
  };

  return (
    <div
      role="status"
      data-testid="quant-service-offline-banner"
      className="text-foreground rounded-xl border border-amber-500/45 bg-amber-500/10 p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[70ch] min-w-0 space-y-1.5">
          <div className="flex items-center gap-2 text-[15px] font-semibold text-amber-900 dark:text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Quant service offline</span>
          </div>
          <p className="text-[14px] leading-relaxed text-pretty text-slate-800 dark:text-slate-200">
            The optional Python 3.12 analytics server is not running right now, so live
            recalculation is paused. Previously saved SQLite results remain visible below.
          </p>
          {error ? (
            <p className="text-[13px] text-slate-700 dark:text-slate-300">
              Connection check: {error}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="bg-background/80 text-foreground hover:bg-muted inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 px-3 py-1.5 text-[13px] font-medium transition"
        >
          {copied ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy start command
            </>
          )}
        </button>
      </div>
      <div className="border-border/80 bg-background/90 text-foreground mt-3 flex items-center gap-2 overflow-x-auto rounded-lg border px-3 py-2 font-mono text-[13px]">
        <Terminal
          className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300"
          aria-hidden="true"
        />
        <code className="whitespace-nowrap">{QUANT_START_COMMAND}</code>
      </div>
    </div>
  );
}

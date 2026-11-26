import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

export function RiskStatusPill({
  riskDelta,
  valueText,
  tone = "auto",
  showDirectionWords = true,
  className,
}: {
  riskDelta: number | null;
  valueText: string;
  tone?: "auto" | "amber" | "red" | "green" | "neutral";
  showDirectionWords?: boolean;
  className?: string;
}) {
  const isUp = riskDelta !== null && riskDelta > 0.0005;
  const isDown = riskDelta !== null && riskDelta < -0.0005;
  const resolvedTone =
    tone !== "auto" ? tone : isUp ? "red" : isDown ? "green" : ("neutral" as const);

  const colorClasses =
    resolvedTone === "red"
      ? "border-red-600/35 bg-red-500/12 text-red-700 dark:border-red-400/35 dark:text-red-300"
      : resolvedTone === "amber"
        ? "border-amber-600/35 bg-amber-500/12 text-amber-800 dark:border-amber-400/35 dark:text-amber-300"
        : resolvedTone === "green"
          ? "border-emerald-600/35 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/35 dark:text-emerald-300"
          : "border-border bg-muted/60 text-muted-foreground";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] leading-snug font-semibold tabular-nums",
        colorClasses,
        className
      )}
    >
      {isUp ? <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
      {isDown ? <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
      {!isUp && !isDown ? <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
      <span>{valueText}</span>
      {showDirectionWords && (isUp || isDown) ? (
        <span className="font-medium">· {isUp ? "higher risk" : "lower risk"}</span>
      ) : null}
    </span>
  );
}

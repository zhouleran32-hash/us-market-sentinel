"use client";

import * as React from "react";
import { AlertTriangle, Flame, Gauge, OctagonAlert, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { RiskBandName } from "@/lib/risk/scoring";

export function getBandVisual(band: RiskBandName | string) {
  switch (band) {
    case "Low":
      return {
        variant: "success" as const,
        Icon: ShieldCheck,
        stroke: "#10b981",
        barClass: "bg-emerald-500",
        textClass: "text-emerald-600 dark:text-emerald-400",
      };
    case "Moderate":
      return {
        variant: "info" as const,
        Icon: Gauge,
        stroke: "#0ea5e9",
        barClass: "bg-sky-500",
        textClass: "text-sky-600 dark:text-sky-400",
      };
    case "Elevated":
      return {
        variant: "warning" as const,
        Icon: AlertTriangle,
        stroke: "#f59e0b",
        barClass: "bg-amber-500",
        textClass: "text-amber-600 dark:text-amber-400",
      };
    case "High":
      return {
        variant: "danger" as const,
        Icon: Flame,
        stroke: "#f97316",
        barClass: "bg-orange-500",
        textClass: "text-orange-600 dark:text-orange-400",
      };
    default:
      return {
        variant: "danger" as const,
        Icon: OctagonAlert,
        stroke: "#ef4444",
        barClass: "bg-red-500",
        textClass: "text-red-600 dark:text-red-400",
      };
  }
}

export function RiskBandBadge({ band }: { band: RiskBandName | string }) {
  const { variant, Icon } = getBandVisual(band);
  return (
    <Badge variant={variant}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{band} Risk</span>
    </Badge>
  );
}

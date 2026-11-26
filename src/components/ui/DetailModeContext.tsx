"use client";

import * as React from "react";
import { ChevronDown, ChevronRight, HelpCircle } from "lucide-react";
import type { DetailMode } from "@/lib/preferences";

interface DetailModeContextValue {
  detailMode: DetailMode;
  isDetailed: boolean;
  setDetailMode: (next: DetailMode) => void;
}

const DetailModeContext = React.createContext<DetailModeContextValue>({
  detailMode: "simple",
  isDetailed: false,
  setDetailMode: () => {},
});

export function DetailModeProvider({
  detailMode,
  setDetailMode,
  children,
}: {
  detailMode: DetailMode;
  setDetailMode: (next: DetailMode) => void;
  children: React.ReactNode;
}) {
  const value = React.useMemo(
    () => ({
      detailMode,
      isDetailed: detailMode === "detailed",
      setDetailMode,
    }),
    [detailMode, setDetailMode]
  );

  return <DetailModeContext.Provider value={value}>{children}</DetailModeContext.Provider>;
}

export function useDetailMode() {
  return React.useContext(DetailModeContext);
}

/**
 * Progressive disclosure toggle for card-level methodology or secondary tables.
 * Opens automatically when Header switch is set to "Detailed", or per-card in "Simple".
 */
export function DetailsToggle({
  label = "Details",
  children,
  className = "",
}: {
  label?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { isDetailed } = useDetailMode();
  const [localOpen, setLocalOpen] = React.useState<boolean | null>(null);
  const open = localOpen !== null ? localOpen : isDetailed;

  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setLocalOpen(!open)}
        className="text-muted-foreground hover:text-foreground inline-flex cursor-pointer items-center gap-1.5 text-[14px] font-medium underline-offset-4 hover:underline"
      >
        {open ? (
          <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span>{open ? `Hide ${label.toLowerCase()}` : label}</span>
      </button>
      {open ? <div className="mt-3 space-y-2">{children}</div> : null}
    </div>
  );
}

/**
 * Accessible tooltip trigger showing full technical detail on hover, focus, or click.
 */
export function InfoTooltip({
  text,
  ariaLabel = "Show technical detail",
}: {
  text: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        title={text}
        onClick={() => setOpen((prev) => !prev)}
        onBlur={() => setOpen(false)}
        className="text-muted-foreground hover:text-foreground inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full transition-colors"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open ? (
        <span
          role="tooltip"
          className="bg-card text-foreground absolute bottom-full left-1/2 z-40 mb-2 w-64 -translate-x-1/2 rounded-lg border p-3 text-[13px] leading-[1.45] font-normal whitespace-normal shadow-lg"
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}

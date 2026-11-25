"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Clock,
  Database,
  Globe,
  LogOut,
  Menu,
  Moon,
  Radio,
  ShieldAlert,
  Sun,
  X,
} from "lucide-react";
import { NAV_GROUPS, NAV_ITEMS } from "@/config/navigation";
import { NavIcon } from "@/components/layout/NavIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AppOperatingMode } from "@/lib/mode";
import type { ThemeMode } from "@/lib/preferences";
import {
  formatDisplayTime,
  type DisplayTimezone,
  type MarketStatusInfo,
} from "@/lib/time/market-hours";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  initialTimezone: DisplayTimezone;
  initialTheme: ThemeMode;
  initialServerUtc: string;
  appMode: { mode: AppOperatingMode; hasFredKey: boolean; reason: string };
  marketStatus: MarketStatusInfo;
}

function getMarketBadgeVariant(state: MarketStatusInfo["state"]) {
  switch (state) {
    case "open":
      return "success" as const;
    case "pre-market":
    case "after-hours":
      return "info" as const;
    case "closed":
      return "outline" as const;
  }
}

export function AppShell({
  children,
  initialTimezone,
  initialTheme,
  initialServerUtc,
  appMode,
  marketStatus: initialMarketStatus,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [timezone, setTimezone] = React.useState<DisplayTimezone>(initialTimezone);
  const [theme, setTheme] = React.useState<ThemeMode>(initialTheme);
  const [clockUtc, setClockUtc] = React.useState<string>(initialServerUtc);
  const [marketStatus, setMarketStatus] = React.useState<MarketStatusInfo>(initialMarketStatus);
  const [openOnPath, setOpenOnPath] = React.useState<string | null>(null);
  const mobileOpen = openOnPath === pathname;
  const [savingPref, setSavingPref] = React.useState(false);

  React.useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [theme]);

  React.useEffect(() => {
    const timer = window.setInterval(async () => {
      setClockUtc(new Date().toISOString());
      try {
        const res = await fetch("/api/status", { cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as {
            serverUtc: string;
            marketStatus: MarketStatusInfo;
          };
          setClockUtc(data.serverUtc);
          setMarketStatus(data.marketStatus);
        }
      } catch {
        // Keep last known market status if offline.
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenOnPath(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  async function updatePreference(patch: { timezone?: DisplayTimezone; theme?: ThemeMode }) {
    setSavingPref(true);
    try {
      const res = await fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        if (patch.timezone) setTimezone(patch.timezone);
        if (patch.theme) setTheme(patch.theme);
        router.refresh();
      }
    } finally {
      setSavingPref(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const nextTz: DisplayTimezone =
    timezone === "Asia/Hong_Kong" ? "America/New_York" : "Asia/Hong_Kong";
  const nextTheme: ThemeMode = theme === "dark" ? "light" : "dark";
  const formattedClock = formatDisplayTime(clockUtc, timezone, true);

  const navContent = (
    <nav
      aria-label="Main navigation"
      className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4"
    >
      {NAV_GROUPS.map((group) => {
        const items = NAV_ITEMS.filter((item) => item.group === group);
        return (
          <div key={group} className="space-y-1">
            <div className="text-muted-foreground px-2.5 text-xs font-semibold tracking-wider uppercase">
              {group}
            </div>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const isActive =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpenOnPath(null)}
                      aria-current={isActive ? "page" : undefined}
                      className={cn(
                        "flex min-h-[40px] items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm transition-colors",
                        isActive
                          ? "bg-muted text-foreground font-semibold"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      )}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <NavIcon name={item.iconName} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {isActive ? (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500"
                          aria-hidden="true"
                        />
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="bg-background text-foreground flex min-h-dvh flex-col lg:flex-row">
      <a
        href="#main-content"
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="bg-card hidden w-64 shrink-0 border-r lg:flex lg:flex-col">
        <div className="flex h-16 items-center gap-2.5 border-b px-4">
          <ShieldAlert className="h-5 w-5 shrink-0 text-amber-500" aria-hidden="true" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">Crash-Risk Center</div>
            <div className="text-muted-foreground truncate text-xs">Personal Risk Monitor</div>
          </div>
        </div>
        {navContent}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 bg-black/60"
            onClick={() => setOpenOnPath(null)}
          />
          <aside className="bg-card relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r">
            <div className="flex h-16 items-center justify-between border-b px-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-amber-500" aria-hidden="true" />
                <span className="text-sm font-semibold">Crash-Risk Center</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close menu"
                onClick={() => setOpenOnPath(null)}
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
            {navContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Status Bar */}
        <header className="bg-card sticky top-0 z-30 border-b">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="lg:hidden"
                aria-label="Open navigation menu"
                onClick={() => setOpenOnPath(pathname)}
              >
                <Menu className="h-5 w-5" />
              </Button>

              <Badge variant={getMarketBadgeVariant(marketStatus.state)}>
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>US Market: {marketStatus.label}</span>
              </Badge>

              <Badge
                variant={appMode.mode === "DEMO" ? "warning" : "success"}
                title={appMode.reason}
              >
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{appMode.mode === "DEMO" ? "DEMO DATA" : "LIVE DATA"}</span>
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingPref}
                onClick={() => updatePreference({ timezone: nextTz })}
                aria-label={`Switch timezone to ${nextTz === "Asia/Hong_Kong" ? "Hong Kong Time" : "US Eastern Time"}`}
                title="Click to switch between Hong Kong Time (HKT) and US Eastern Time (ET)"
                className="min-h-[38px] font-mono tabular-nums"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{formattedClock}</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingPref}
                onClick={() => updatePreference({ theme: nextTheme })}
                aria-label={`Switch to ${nextTheme} theme`}
                className="min-h-[38px]"
              >
                {theme === "dark" ? (
                  <>
                    <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Dark</span>
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                className="min-h-[38px]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lock</span>
              </Button>
            </div>
          </div>

          {/* Persistent Educational Disclaimer & Mode Bar */}
          <div className="bg-muted/60 flex flex-wrap items-center justify-between gap-2 border-t px-4 py-1.5 text-xs sm:px-6">
            <p className="text-muted-foreground flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
              <span>
                Educational market-risk tool only — not financial advice. Options ideas are
                defined-risk only; probabilities are model estimates.
              </span>
            </p>
            {appMode.mode === "DEMO" ? (
              <span className="flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>DEMO mode active (no live keys needed)</span>
              </span>
            ) : !appMode.hasFredKey ? (
              <Link
                href="/health"
                className="flex items-center gap-1 font-medium text-amber-700 underline underline-offset-2 hover:opacity-80 dark:text-amber-300"
              >
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Yahoo/CBOE/Shiller live • Add FRED_API_KEY for Fed macro</span>
              </Link>
            ) : (
              <span className="text-muted-foreground flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Market quotes 15m delayed on free feeds</span>
              </span>
            )}
          </div>
        </header>

        <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}

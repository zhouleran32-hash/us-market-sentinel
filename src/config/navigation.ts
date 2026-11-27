export type NavGroup = "Command" | "Research" | "Action" | "System";

export interface NavItem {
  href: string;
  label: string;
  group: NavGroup;
  iconName:
    | "layout-dashboard"
    | "shield-alert"
    | "activity"
    | "git-branch"
    | "history"
    | "newspaper"
    | "compass"
    | "briefcase"
    | "calendar"
    | "bell"
    | "clipboard-list"
    | "book-open"
    | "flask-conical"
    | "box"
    | "trending-up"
    | "shield-check"
    | "settings"
    | "heart-pulse";
  phase: number;
  summary: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "Dashboard",
    group: "Command",
    iconName: "layout-dashboard",
    phase: 2,
    summary: "Daily command center with composite score, probabilities, scenarios, and news.",
  },
  {
    href: "/risk",
    label: "Risk Breakdown",
    group: "Command",
    iconName: "shield-alert",
    phase: 2,
    summary: "Nine risk category scores, confluence/relief adjustments, and hand-checkable math.",
  },
  {
    href: "/indicators",
    label: "Indicators",
    group: "Command",
    iconName: "activity",
    phase: 1,
    summary: "Every market, credit, valuation, macro, liquidity, and volatility tile with deltas.",
  },
  {
    href: "/scenarios",
    label: "Scenarios",
    group: "Command",
    iconName: "git-branch",
    phase: 4,
    summary: "Near, medium, and far scenarios, fan charts, Monte Carlo, and Stress Lab sliders.",
  },
  {
    href: "/history",
    label: "History & Analogs",
    group: "Research",
    iconName: "history",
    phase: 3,
    summary:
      "1871+ datasets, detected >=15% crash episodes, and 'Are conditions similar?' analogs.",
  },
  {
    href: "/news",
    label: "News",
    group: "Research",
    iconName: "newspaper",
    phase: 5,
    summary: "Deduplicated market intelligence, capped score impact, and rising narrative tracker.",
  },
  {
    href: "/methodology",
    label: "Methodology",
    group: "Research",
    iconName: "book-open",
    phase: 3,
    summary: "Calibration reliability curve, ROC/AUC, lead times, and sample-size caveats.",
  },
  {
    href: "/quant-lab",
    label: "Quant Lab",
    group: "Research",
    iconName: "flask-conical",
    phase: 10,
    summary:
      "Ten experimental econometric and physics-inspired crash models with walk-forward tests.",
  },
  {
    href: "/3d-lab",
    label: "3D Lab",
    group: "Research",
    iconName: "box",
    phase: 11,
    summary:
      "Interactive WebGL surfaces for crash odds, volatility skew, yield curves, and market phase space.",
  },
  {
    href: "/strategy-lab",
    label: "Strategy Lab",
    group: "Research",
    iconName: "trending-up",
    phase: 12,
    summary:
      "Honest historical strategy backtests against buy and hold with costs, out-of-sample walk-forward, and parameter heatmaps.",
  },
  {
    href: "/opportunities",
    label: "Opportunities",
    group: "Action",
    iconName: "compass",
    phase: 6,
    summary: "Regime-tilted stock screener, defined-risk options ideas, hedges, and Payoff Lab.",
  },
  {
    href: "/portfolio",
    label: "Portfolio",
    group: "Action",
    iconName: "briefcase",
    phase: 6,
    summary: "Local-only holdings, portfolio beta, and estimated P&L across crash scenarios.",
  },
  {
    href: "/calendar",
    label: "Calendar",
    group: "Action",
    iconName: "calendar",
    phase: 7,
    summary: "CPI, payrolls, PCE, GDP, FOMC meetings, earnings dates, and custom events.",
  },
  {
    href: "/alerts",
    label: "Alerts",
    group: "System",
    iconName: "bell",
    phase: 7,
    summary: "Threshold rules, quiet hours, Telegram/email triggers, and daily briefings.",
  },
  {
    href: "/prediction-log",
    label: "Prediction Log",
    group: "System",
    iconName: "clipboard-list",
    phase: 7,
    summary: "Daily recorded forecasts, Brier score tracking, and personal prediction journal.",
  },
  {
    href: "/audit",
    label: "Data Audit",
    group: "System",
    iconName: "shield-check",
    phase: 8,
    summary: "Independent cross-source checks, Shiller CAPE nowcast audit, and sanity rules.",
  },
  {
    href: "/settings",
    label: "Settings",
    group: "System",
    iconName: "settings",
    phase: 2,
    summary: "Category weights, risk profile, watchlist, API key status, and data export.",
  },
  {
    href: "/health",
    label: "Health",
    group: "System",
    iconName: "heart-pulse",
    phase: 1,
    summary: "Data provider success/failure logs, circuit breakers, sanity rules, and LLM budget.",
  },
];

export const NAV_GROUPS: NavGroup[] = ["Command", "Research", "Action", "System"];

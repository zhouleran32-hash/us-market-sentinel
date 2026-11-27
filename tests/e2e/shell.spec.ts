import { expect, test } from "@playwright/test";

const TEST_PASSWORD = "e2e-test-password-2026";

const ALL_ROUTES = [
  { href: "/", navLabel: "Dashboard", heading: "Market-Risk Command Center" },
  { href: "/risk", navLabel: "Risk Breakdown", heading: "Risk Breakdown" },
  { href: "/indicators", navLabel: "Indicators", heading: "Indicators" },
  { href: "/scenarios", navLabel: "Scenarios", heading: "Scenarios & Stress Lab" },
  {
    href: "/history",
    navLabel: "History & Analogs",
    heading: /History, Crash Episodes & Analogs/i,
  },
  { href: "/news", navLabel: "News", heading: "News Intelligence" },
  { href: "/methodology", navLabel: "Methodology", heading: "Methodology & Calibration" },
  { href: "/quant-lab", navLabel: "Quant Lab", heading: "Quant Lab" },
  { href: "/3d-lab", navLabel: "3D Lab", heading: "3D Lab" },
  { href: "/strategy-lab", navLabel: "Strategy Lab", heading: "Strategy Lab" },
  {
    href: "/opportunities",
    navLabel: "Opportunities",
    heading: /Opportunities & Defined-Risk Options/i,
  },
  { href: "/portfolio", navLabel: "Portfolio", heading: /Portfolio Stress Test/i },
  { href: "/calendar", navLabel: "Calendar", heading: "Macro & Earnings Calendar" },
  { href: "/alerts", navLabel: "Alerts", heading: "Alerts & Briefings" },
  { href: "/prediction-log", navLabel: "Prediction Log", heading: "Prediction Log & Journal" },
  { href: "/audit", navLabel: "Data Audit", heading: /Data Audit & Trust Checks/i },
  { href: "/settings", navLabel: "Settings", heading: "Settings" },
  { href: "/health", navLabel: "Health", heading: "System & Provider Health" },
];

test("enforces single-user password gate and rejects invalid credentials", async ({
  page,
  request,
}) => {
  const unauthApi = await request.get("/api/status");
  expect(unauthApi.status()).toBe(401);

  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.waitForLoadState("networkidle");

  await page.getByLabel("Dashboard Password").fill("wrong-password");
  await page.getByRole("button", { name: /Unlock Command Center/i }).click();
  await expect(page.locator("#login-error")).toContainText("Incorrect password");
});

test("loads all 14 DEMO routes with zero console errors and persists UI preferences", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(90_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Dashboard Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: /Unlock Command Center/i }).click();
  await expect(page).toHaveURL("/", { timeout: 20_000 });

  // Normalize preferences to HKT + Dark + Simple at start of E2E run
  await page.request.patch("/api/preferences", {
    data: { timezone: "Asia/Hong_Kong", theme: "dark", detailMode: "simple" },
  });
  await page.reload();

  await expect(page.getByText("DEMO DATA")).toBeVisible();
  await expect(page.getByText(/US Market:/)).toBeVisible();
  await expect(page.getByText(/Educational market-risk tool only/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /Switch timezone/i })).toContainText("HKT");

  // Toggle timezone (HKT -> ET) and theme (opposite & back) and confirm persistence on reload
  const tzResPromise = page.waitForResponse(
    (res) => res.url().includes("/api/preferences") && res.status() === 200
  );
  await page.getByRole("button", { name: /Switch timezone/i }).click();
  await tzResPromise;
  await expect(page.getByRole("button", { name: /Switch timezone/i })).toContainText("ET");

  const initiallyDark = await page.locator("html").evaluate((el) => el.classList.contains("dark"));
  const themeRes1 = page.waitForResponse(
    (res) => res.url().includes("/api/preferences") && res.status() === 200
  );
  await page
    .getByRole("button", {
      name: initiallyDark ? /Switch to light theme/i : /Switch to dark theme/i,
    })
    .click();
  await themeRes1;
  if (initiallyDark) {
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  } else {
    await expect(page.locator("html")).toHaveClass(/dark/);
  }

  await page.reload();
  await expect(page.getByRole("button", { name: /Switch timezone/i })).toContainText("ET");
  if (initiallyDark) {
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  } else {
    await expect(page.locator("html")).toHaveClass(/dark/);
  }

  // Restore HKT + Dark theme and wait for preference persistence before route hops
  const tzRestore = page.waitForResponse(
    (res) => res.url().includes("/api/preferences") && res.status() === 200
  );
  await page.getByRole("button", { name: /Switch timezone/i }).click();
  await tzRestore;
  await expect(page.getByRole("button", { name: /Switch timezone/i })).toContainText("HKT");

  const isCurrentlyDark = await page
    .locator("html")
    .evaluate((el) => el.classList.contains("dark"));
  if (!isCurrentlyDark) {
    const themeRestore = page.waitForResponse(
      (res) => res.url().includes("/api/preferences") && res.status() === 200
    );
    await page.getByRole("button", { name: /Switch to dark theme/i }).click();
    await themeRestore;
    await expect(page.locator("html")).toHaveClass(/dark/);
  }

  for (const route of ALL_ROUTES) {
    if (isMobile) {
      await page.getByRole("button", { name: "Open navigation menu" }).click();
      await page
        .getByRole("dialog", { name: "Navigation menu" })
        .getByRole("link", { name: new RegExp(`^${route.navLabel}`) })
        .click();
    } else {
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: new RegExp(`^${route.navLabel}`) })
        .click();
    }
    await expect(page).toHaveURL(route.href);
    await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();

    const hasOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 1;
    });
    expect(hasOverflow, `Horizontal overflow on ${route.href}`).toBe(false);
  }

  // Verify Phase 2, Phase 3 & Phase 4 Dashboard hero gauge, calibrated probabilities, Scenario Strip, waterfall, & analogs
  await page.goto("/");
  await expect(page.getByText("Composite Crash Risk", { exact: true })).toBeVisible();
  await expect(page.getByText("Calibrated Drawdown Probabilities")).toBeVisible();
  await expect(page.getByText("P(≥10% drop in 3 months)")).toBeVisible();
  await expect(page.getByText("P(≥20% drop in 6 months)")).toBeVisible();
  await expect(page.getByText("P(≥30% drop in 12 months)")).toBeVisible();
  await expect(page.getByTestId("near-term-scenario-strip")).toBeVisible();
  await expect(page.getByText("Near-Term Scenario Strip (Next 1–3 Months)")).toBeVisible();
  await expect(page.getByText("What Changed Waterfall")).toBeVisible();
  await expect(page.getByText("9 Risk Pillars (0 to 10)")).toBeVisible();
  await expect(page.getByText("Top 5 Risk Contributors")).toBeVisible();
  await page.getByRole("tab", { name: "Since Last Week" }).click();
  await page.getByRole("tab", { name: "Since Yesterday" }).click();

  // Verify Simple / Detailed global view mode switch
  await expect(page.getByTestId("detail-mode-switch")).toBeVisible();
  await page.getByTestId("detail-mode-switch").getByRole("button", { name: "Detailed" }).click();
  await expect(
    page.getByTestId("detail-mode-switch").getByRole("button", { name: "Detailed" })
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("detail-mode-switch").getByRole("button", { name: "Simple" }).click();
  await expect(
    page.getByTestId("detail-mode-switch").getByRole("button", { name: "Simple" })
  ).toHaveAttribute("aria-pressed", "true");

  // Verify Phase 5 Dashboard Quant-only vs With-news toggle, Top 5 News, and Daily Briefing Card
  await expect(page.getByTestId("top-news-card")).toBeVisible();
  await expect(page.getByTestId("daily-briefing-card")).toBeVisible();
  await expect(page.getByText("Rules-based score", { exact: true })).toBeVisible();
  await page.getByTestId("hero-news-toggle").click();
  await expect(page.getByTestId("hero-news-toggle")).toHaveAttribute("aria-checked", "false");
  await page.getByTestId("hero-news-toggle").click();
  await expect(page.getByTestId("hero-news-toggle")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("(limit ±0.75)")).toBeVisible();

  // Verify Phase 5 /news page: overlay card, narrative Z-scores, briefing button, filter, overlay toggle
  await page.goto("/news");
  await expect(page.getByRole("heading", { level: 1, name: "News Intelligence" })).toBeVisible();
  await expect(page.getByTestId("news-overlay-card")).toBeVisible();
  await expect(page.getByTestId("narrative-tracker-card")).toBeVisible();
  await expect(page.getByTestId("daily-briefing-card")).toBeVisible();
  await expect(page.getByText(/How this moved score:/i).first()).toBeVisible();
  await page.getByLabel("Search news headlines").fill("High yield");
  await expect(page.getByText(/High yield spreads/i).first()).toBeVisible();
  await page.getByLabel("Search news headlines").fill("");
  await page.getByTestId("news-overlay-toggle").click();
  await expect(page.getByTestId("news-overlay-pts")).toContainText("+0.00");
  await page.getByTestId("news-overlay-toggle").click();
  await page.getByTestId("generate-briefing-btn").click();
  await expect(page.getByTestId("daily-briefing-card")).toContainText(/What changed/i);

  // Verify Phase 4 /scenarios: Near/Med scenarios, interactive Stress Lab, Reverse Stress (>9.0), Fan Charts, Key Levels & Far Future
  await page.goto("/scenarios");
  await expect(
    page.getByRole("heading", { level: 1, name: "Scenarios & Stress Lab" })
  ).toBeVisible();
  await expect(page.getByTestId("near-card-A")).toBeVisible();
  await expect(page.getByTestId("near-card-E")).toBeVisible();
  await expect(page.getByTestId("analog-fan-chart")).toBeVisible();
  await expect(page.getByTestId("mc-fan-chart")).toBeVisible();
  await expect(page.getByTestId("key-levels-card")).toBeVisible();
  await expect(page.getByTestId("far-future-panel")).toBeVisible();

  await page.getByTestId("fan-asset-qqq").click();
  await page.getByTestId("reverse-stress-btn").click();
  await expect(page.getByTestId("reverse-stress-summary")).toBeVisible({ timeout: 15_000 });
  const stressedScoreText = await page.getByTestId("stress-stressed-score").textContent();
  expect(Number(stressedScoreText?.trim() ?? "0")).toBeGreaterThan(9.0);
  await page.getByTestId("stress-reset-btn").click();

  // Verify Phase 3 /history analogs, "Are Conditions Similar?" selector, crash library, and /methodology
  await page.goto("/history");
  await expect(
    page.getByRole("heading", { level: 1, name: /History, Crash Episodes & Analogs/i })
  ).toBeVisible();
  await expect(page.getByText(/Top 5 Historical Analogs/i)).toBeVisible();
  await expect(page.getByText(/Today vs Historical Peak/i)).toBeVisible();
  await expect(page.getByText("Detected ≥15% Crash Episode Library")).toBeVisible();

  await page.goto("/methodology");
  await expect(
    page.getByRole("heading", { level: 1, name: "Methodology & Calibration" })
  ).toBeVisible();
  await expect(page.getByText(/Reliability \(Calibration\) Curve/i)).toBeVisible();
  await expect(page.getByText(/ROC \/ AUC/i)).toBeVisible();
  await expect(page.getByText(/Empirical Drawdown Matrix/i)).toBeVisible();

  // Verify Phase 2 /risk and Show the Math reproducible table
  await page.goto("/risk");
  await expect(page.getByRole("heading", { level: 1, name: /Risk Breakdown/i })).toBeVisible();
  await expect(page.getByText("Show the Math (Reproducible Audit)")).toBeVisible();
  await expect(page.getByText(/Sum of All Indicator Contributions/i)).toBeVisible();

  // Verify Phase 1 /indicators interactive search and Explain popover in DEMO mode
  await page.goto("/indicators");
  await expect(page.getByRole("heading", { level: 1, name: "Indicators" })).toBeVisible();
  await page.getByLabel("Search indicators").fill("High-Yield Credit");
  await expect(page.getByText("High-Yield Credit Spread (OAS)")).toBeVisible();
  await page.getByRole("button", { name: "Explain High-Yield Credit Spread (OAS)" }).click();
  await expect(page.getByText(/What it is:/i)).toBeVisible();
  await page
    .getByRole("button", { name: "Close explanation for High-Yield Credit Spread (OAS)" })
    .click();

  // Verify Phase 8 /audit & /health sanity rules and providers cleanly
  await page.goto("/audit");
  await expect(
    page.getByRole("heading", { level: 1, name: /Data Audit & Trust Checks/i })
  ).toBeVisible();
  await expect(page.getByTestId("cross-checks-card")).toBeVisible();

  await page.goto("/health");
  await expect(
    page.getByRole("heading", { level: 1, name: "System & Provider Health" })
  ).toBeVisible();
  await expect(page.getByTestId("health-sanity-card")).toBeVisible();
  await expect(page.getByText("yahoo", { exact: false })).toBeVisible();

  await page.getByRole("button", { name: /Lock/i }).click();
  await expect(page).toHaveURL(/\/login/);

  expect(consoleErrors, "Unexpected browser console errors").toEqual([]);
  expect(pageErrors, "Unexpected uncaught page errors").toEqual([]);
});

test("verifies Phase 6 & 7 workflows: Opportunities, Portfolio, Alerts, Prediction Log, Calendar & Settings", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Dashboard Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: /Unlock Command Center/i }).click();
  await expect(page).toHaveURL("/");

  // Verify Phase 6 /opportunities (Screener, High-Risk Defensive toggle, Options & Offline Payoff Lab)
  await page.goto("/opportunities");
  await expect(
    page.getByRole("heading", { level: 1, name: /Opportunities & Defined-Risk Options/i })
  ).toBeVisible();
  await expect(page.getByText(/This could be wrong if/i).first()).toBeVisible();
  const oppScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const oppClientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect(oppScrollWidth).toBeLessThanOrEqual(oppClientWidth + 1);

  await page.getByTestId("simulate-high-risk-btn").click();
  await expect(page.getByTestId("defensive-regime-banner")).toBeVisible();
  await expect(page.getByTestId("no-good-opportunities-card")).toBeVisible();

  await page.getByTestId("tab-payoff-lab").click();
  await expect(page.getByTestId("payoff-max-loss")).toBeVisible();
  await expect(page.getByTestId("payoff-breakevens")).toBeVisible();
  await page.getByRole("button", { name: /Naked Short Call \(Blocked Guardrail Demo\)/i }).click();
  await expect(page.getByTestId("payoff-guardrail-banner")).toBeVisible();

  // Verify Phase 6 /portfolio (Add holding locally, Stress Test & Hedge Assistant)
  await page.goto("/portfolio");
  await expect(
    page.getByRole("heading", { level: 1, name: /Portfolio Stress Test & Hedge Assistant/i })
  ).toBeVisible();
  await expect(page.getByTestId("stress-shock-20")).toBeVisible();
  await page.getByLabel("Holding Ticker").fill("AAPL");
  await page.getByLabel("Holding Shares").fill("100");
  await page.getByLabel("Holding Cost Basis").fill("215");
  await page.getByRole("button", { name: "Save Holding" }).click();
  await expect(page.getByTestId("holding-row-AAPL")).toBeVisible();
  const portScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const portClientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect(portScrollWidth).toBeLessThanOrEqual(portClientWidth + 1);

  // Verify Phase 7 /alerts (fire test alert), /prediction-log (journal), and /calendar (custom event)
  await page.goto("/alerts");
  await expect(page.getByRole("heading", { level: 1, name: "Alerts & Briefings" })).toBeVisible();
  await page.getByTestId("send-test-alert-btn").click();
  await expect(page.getByTestId("alerts-status-banner")).toBeVisible();
  await expect(page.getByText(/Manual Channel Test Alert/i).first()).toBeVisible();

  await page.goto("/prediction-log");
  await expect(
    page.getByRole("heading", { level: 1, name: "Prediction Log & Journal" })
  ).toBeVisible();
  await page.getByLabel("Prediction Thesis Note").fill("E2E volatility dispersion watch");
  await page.getByRole("button", { name: "Log Personal Prediction" }).click();
  await expect(page.getByText("E2E volatility dispersion watch").first()).toBeVisible();

  await page.goto("/calendar");
  await expect(
    page.getByRole("heading", { level: 1, name: "Macro & Earnings Calendar" })
  ).toBeVisible();
  await page.getByLabel("Calendar Event Title").fill("E2E Quarterly Rebalance Catalyst");
  await page.getByRole("button", { name: "Add Event" }).click();
  await expect(page.getByText("E2E Quarterly Rebalance Catalyst").first()).toBeVisible();

  // Verify Phase 2 /settings weight editor & Phase 6 Risk Profile persist across reload
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: /Settings/i })).toBeVisible();
  await page.getByLabel("Market Risk Capital").fill("55000");
  await page.getByRole("button", { name: "Save Risk Profile & Watchlist" }).click();
  await expect(page.getByTestId("risk-profile-saved-msg")).toBeVisible();
  await page.getByRole("button", { name: "Aggressive / Tactical" }).click();
  await expect(page.getByText(/Aggressive \/ Tactical saved\./i)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Market Risk Capital")).toHaveValue("55000");
  await expect(page.getByLabel("Credit and Financing weight percentage")).toHaveValue("16");
  await expect(page.getByLabel("Trend and Momentum weight percentage")).toHaveValue("20");
  await page.getByRole("button", { name: "Reset Defaults" }).click();
  await expect(page.getByText(/Default weights reset saved\./i)).toBeVisible();

  expect(consoleErrors, "Unexpected browser console errors").toEqual([]);
  expect(pageErrors, "Unexpected uncaught page errors").toEqual([]);
});

test("verifies Phase 10 Quant Lab overview, all 10 models, KaTeX equations, and offline fallback", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Dashboard Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: /Unlock Command Center/i }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/quant-lab");
  await expect(page.getByRole("heading", { level: 1, name: "Quant Lab" })).toBeVisible();
  await expect(page.getByText(/Quant Consensus Summary/i)).toBeVisible();
  await expect(page.getByText(/Model 1 of 10/i)).toBeVisible();
  await expect(page.getByText(/Model 10 of 10/i)).toBeVisible();
  await expect(page.getByTestId("quant-service-offline-banner")).toBeVisible();

  await page.goto("/quant-lab/gjr-garch");
  await expect(
    page.getByRole("heading", { level: 1, name: /GJR-GARCH Volatility & Crash-Tail Risk/i })
  ).toBeVisible();
  await expect(page.locator(".katex").first()).toBeVisible();
  await expect(page.getByText(/Walk-Forward Evidence Against Core Baseline/i)).toBeVisible();
  await expect(page.getByText(/Model Assumptions/i)).toBeVisible();
  await expect(page.getByText(/Limits & Blind Spots/i)).toBeVisible();

  const quantScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  const quantClientWidth = await page.evaluate(() => document.documentElement.clientWidth);
  expect(quantScrollWidth).toBeLessThanOrEqual(quantClientWidth + 1);

  expect(consoleErrors, "Unexpected browser console errors").toEqual([]);
  expect(pageErrors, "Unexpected uncaught page errors").toEqual([]);
});

test("verifies Phase 11 3D Lab across all 7 scenes, MARKET/MODEL labels, and 2D fallback", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Dashboard Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: /Unlock Command Center/i }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/3d-lab");
  await expect(page.getByRole("heading", { level: 1, name: "3D Lab" })).toBeVisible();
  await expect(page.getByText(/MARKET \+ MODEL/i).first()).toBeVisible();

  const sceneIds = [
    "crash-landscape",
    "iv-surface",
    "yield-curve",
    "path-cloud",
    "market-coupling",
    "phase-space",
    "option-surface",
  ] as const;

  for (const sid of sceneIds) {
    await page.getByTestId(`scene-tab-${sid}`).click();
    await page.waitForTimeout(150);
  }

  // Toggle interactive 2D Heatmap Fallback cleanly (also verifies WebGL-free fallback path)
  const toggleBtn = page.getByTestId("toggle-2d-fallback-btn");
  if ((await toggleBtn.textContent())?.includes("2D Heatmap Fallback")) {
    await toggleBtn.click();
  }
  await expect(page.getByTestId("webgl-fallback-notice")).toBeVisible();

  const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientW = await page.evaluate(() => document.documentElement.clientWidth);
  expect(scrollW).toBeLessThanOrEqual(clientW + 1);

  expect(consoleErrors, "Unexpected browser console errors").toEqual([]);
  expect(pageErrors, "Unexpected uncaught page errors").toEqual([]);
});

test("verifies Phase 12 Strategy Lab, Dashboard consensus strip, Settings promotion toggle, and Methodology scorecard", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Dashboard Password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: /Unlock Command Center/i }).click();
  await expect(page).toHaveURL("/");

  // Dashboard displays experimental Quant Consensus strip outside hero gauge
  await expect(page.getByTestId("dashboard-quant-consensus-strip")).toBeVisible();
  await expect(page.getByTestId("dashboard-quant-consensus-strip")).toContainText("Experimental");
  await expect(page.getByTestId("dashboard-quant-consensus-strip")).toContainText(
    "of 10 models say Stress"
  );

  // Strategy Lab verification
  await page.goto("/strategy-lab");
  await expect(page.getByRole("heading", { level: 1, name: "Strategy Lab" })).toBeVisible();
  await expect(page.getByTestId("strategy-honesty-banner")).toContainText(
    "Most rules do not beat buy and hold after costs"
  );
  await expect(page.getByText(/Buy and Hold \(Out-of-Sample\)/i)).toBeVisible();

  await page.getByTestId("strategy-rule-core_risk_threshold").click();
  await expect(page.getByText(/App Core Risk Threshold Rule Beside Buy and Hold/i)).toBeVisible();
  await page.getByTestId("strategy-asset-QQQ").click();
  await expect(page.getByText(/Cumulative Growth of 100 \(QQQ\)/i)).toBeVisible();

  // Methodology promotion scorecard
  await page.goto("/methodology");
  await expect(page.getByTestId("methodology-quant-promotion-card")).toBeVisible();

  // Settings 'Allow validated quant signals' switch + Prediction Log decision audit
  await page.goto("/settings");
  await expect(page.getByTestId("quant-promotion-settings-card")).toBeVisible();
  await page.getByTestId("allow-quant-signals-toggle").click();
  await expect(page.getByTestId("allow-quant-signals-toggle")).toHaveAttribute(
    "aria-checked",
    "true"
  );
  await page.getByTestId("allow-quant-signals-toggle").click();
  await expect(page.getByTestId("allow-quant-signals-toggle")).toHaveAttribute(
    "aria-checked",
    "false"
  );

  await page.goto("/prediction-log");
  await expect(page.getByTestId("prediction-log-quant-promotion-card")).toBeVisible();

  const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
  const clientW = await page.evaluate(() => document.documentElement.clientWidth);
  expect(scrollW).toBeLessThanOrEqual(clientW + 1);

  expect(consoleErrors, "Unexpected browser console errors").toEqual([]);
  expect(pageErrors, "Unexpected uncaught page errors").toEqual([]);
});

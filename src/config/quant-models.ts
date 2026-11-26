export type QuantModelSlug =
  | "gjr-garch"
  | "markov-regime"
  | "lppls"
  | "critical-slowing"
  | "absorption-ratio"
  | "evt-pot"
  | "kalman-filter"
  | "ou-mean-reversion"
  | "hurst-dfa"
  | "hawkes";

export interface QuantSymbolMeaning {
  symbol: string;
  meaning: string;
}

export interface QuantParamControl {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  helpText: string;
}

export interface QuantModelDefinition {
  id: QuantModelSlug;
  order: number;
  name: string;
  shortTag: string;
  family:
    "Volatility & Tail" | "Regime & State Space" | "Econophysics & Complexity" | "Point Processes";
  plainSummary: string;
  whyCrashMatters: string;
  equationsLatex: string[];
  symbolLegend: QuantSymbolMeaning[];
  assumptions: string[];
  limits: string[];
  statusRuleText: string;
  citationTitle: string;
  citationAuthors: string;
  citationUrl: string;
  defaultParams: Record<string, number>;
  paramControls: QuantParamControl[];
  companionTitle: string;
  informationalOnly?: boolean;
}

export const QUANT_START_COMMAND =
  "cd quant-service && uv run uvicorn app.main:app --host 127.0.0.1 --port 8001";

export const QUANT_MODEL_DEFINITIONS: QuantModelDefinition[] = [
  {
    id: "gjr-garch",
    order: 1,
    name: "GJR-GARCH Volatility & Crash-Tail Risk",
    shortTag: "Asymmetric Volatility",
    family: "Volatility & Tail",
    plainSummary:
      "Forecasts how choppy the US stock market is likely to be tomorrow and over the next 1 to 60 trading days, accounting for the leverage effect where market drops trigger sharper volatility spikes than rallies of the same size.",
    whyCrashMatters:
      "Volatility clusters: quiet days follow quiet days, and panic days follow panic days. Comparing GJR-GARCH forecasts against the VIX reveals whether options markets are already pricing that risk in, while Student-t tail simulations estimate the odds of a sudden 3% single-day drop.",
    equationsLatex: [
      String.raw`\sigma_t^2 = \omega + \left(\alpha + \gamma \mathbf{1}_{\varepsilon_{t-1} < 0}\right)\varepsilon_{t-1}^2 + \beta \sigma_{t-1}^2`,
      String.raw`r_t = \mu + \sigma_t z_t, \qquad z_t \sim t_\nu(0, 1)`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`\sigma_t^2`,
        meaning: "Conditional daily variance forecast for trading day t",
      },
      {
        symbol: String.raw`\omega, \alpha, \beta`,
        meaning: "Baseline variance weight, shock reaction, and variance persistence",
      },
      {
        symbol: String.raw`\gamma`,
        meaning: "Leverage asymmetry adding extra variance after negative return days",
      },
      {
        symbol: String.raw`\nu`,
        meaning: "Student-t degrees of freedom governing fat tails (lower means fatter tails)",
      },
      {
        symbol: String.raw`\varepsilon_{t-1}`,
        meaning: "Yesterday's unexpected S&P 500 return shock",
      },
    ],
    assumptions: [
      "Daily log returns follow a stationary asymmetric conditional variance process.",
      "Standardized shocks come from a symmetric Student-t distribution with constant tail shape ν.",
    ],
    limits: [
      "Structural regime breaks and external policy interventions can exceed smooth variance decay.",
      "Single-equity earnings jumps or liquidity freezes are outside an index-level GARCH filter.",
    ],
    statusRuleText:
      "Watch above the 75th historical volatility percentile; Stress above the 90th historical percentile.",
    citationTitle:
      "On the Relation between the Expected Value and the Volatility of the Nominal Excess Return on Stocks",
    citationAuthors: "Glosten, Jagannathan & Runkle (1993), Journal of Finance",
    citationUrl: "https://onlinelibrary.wiley.com/doi/10.1111/j.1540-6261.1993.tb05128.x",
    defaultParams: {
      forecast_horizon_days: 21,
      shock_threshold_pct: -3,
    },
    paramControls: [
      {
        key: "forecast_horizon_days",
        label: "Simulation Horizon",
        unit: "trading days",
        min: 5,
        max: 60,
        step: 5,
        defaultValue: 21,
        helpText:
          "Number of forward trading days for multi-step volatility decay and -3% shock odds.",
      },
      {
        key: "shock_threshold_pct",
        label: "Single-Day Shock Cutoff",
        unit: "%",
        min: -6,
        max: -2,
        step: 0.5,
        defaultValue: -3,
        helpText: "Simulated daily drop threshold used to compute extreme-day probability.",
      },
    ],
    companionTitle: "Volatility Term Structure (1 to 60 Trading Days vs VIX)",
  },
  {
    id: "markov-regime",
    order: 2,
    name: "Markov Regime Switching",
    shortTag: "Hidden Regimes",
    family: "Regime & State Space",
    plainSummary:
      "Infers the probability that the stock market has quietly shifted into a hidden high-volatility bear regime rather than remaining in a normal calm expansion.",
    whyCrashMatters:
      "Markets spend long stretches in calm bull regimes before switching abruptly into stressed bear regimes where volatility doubles and correlations jump. Filtered regime probabilities turn up early without peeking into future returns.",
    equationsLatex: [
      String.raw`r_t \mid (S_t = k) \sim \mathcal{N}(\mu_k, \sigma_k^2), \qquad P_{ij} = \Pr(S_{t+1} = j \mid S_t = i)`,
      String.raw`\pi_{t+h} = \pi_t P^h, \qquad \mathbb{E}[\text{Duration}_k] = \frac{1}{1 - P_{kk}}`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`S_t`,
        meaning: "Unobserved latent market state on date t (Low Volatility vs High Volatility)",
      },
      {
        symbol: String.raw`\mu_k, \sigma_k^2`,
        meaning: "Mean return and variance inside hidden state k",
      },
      {
        symbol: String.raw`P_{ij}`,
        meaning: "Markov transition probability of moving from state i to state j",
      },
      {
        symbol: String.raw`\pi_{t+h}`,
        meaning: "Projected state probabilities h steps forward via matrix powers",
      },
    ],
    assumptions: [
      "Non-overlapping multi-day S&P 500 returns switch among a finite set of discrete Gaussian regimes.",
      "State transition probabilities stay constant across the estimation window.",
    ],
    limits: [
      "Uses only return levels and variance, ignoring macro credit spreads or valuations.",
      "2-state vs 3-state boundaries can shift slightly when re-estimated after major crises.",
    ],
    statusRuleText:
      "Watch when High-Volatility filtered probability exceeds 25%; Stress when it exceeds 50%.",
    citationTitle:
      "A New Approach to the Economic Analysis of Nonstationary Time Series and the Business Cycle",
    citationAuthors: "James D. Hamilton (1989), Econometrica",
    citationUrl: "https://www.jstor.org/stable/1912559",
    defaultParams: {
      return_block_days: 5,
    },
    paramControls: [
      {
        key: "return_block_days",
        label: "Return Aggregation Block",
        unit: "trading days",
        min: 3,
        max: 10,
        step: 1,
        defaultValue: 5,
        helpText:
          "Length of non-overlapping return blocks used to separate regime noise from drift.",
      },
    ],
    companionTitle: "2-State and 3-State Transition Probability Matrices",
  },
  {
    id: "lppls",
    order: 3,
    name: "LPPLS Bubble & Criticality Detector",
    shortTag: "Bubble Criticality",
    family: "Econophysics & Complexity",
    plainSummary:
      "Scans hundreds of rolling market windows to test whether prices are accelerating faster than exponential growth with tightening oscillations—a statistical signature of unsustainable crowd herding before a regime turn.",
    whyCrashMatters:
      "Developed in geophysics for material rupture and earthquakes, Log-Periodic Power Law Singularity (LPPLS) identifies finite-time turning windows where positive feedback pushes valuations faster than earnings growth can sustain.",
    equationsLatex: [
      String.raw`\ln p(t) = A + B(t_c - t)^m + C_1(t_c - t)^m \cos\!\bigl(\omega \ln(t_c - t)\bigr) + C_2(t_c - t)^m \sin\!\bigl(\omega \ln(t_c - t)\bigr)`,
      String.raw`D = \frac{m|B|}{\omega\sqrt{C_1^2 + C_2^2}} \ge 0.8, \qquad 0.1 \le m \le 0.9, \qquad 6 \le \omega \le 13`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`t_c`,
        meaning: "Estimated critical time where the super-exponential regime reaches instability",
      },
      {
        symbol: String.raw`m`,
        meaning: "Power-law exponent controlling super-exponential curvature before critical time",
      },
      {
        symbol: String.raw`\omega`,
        meaning: "Log-periodic angular frequency setting oscillation speedup near critical time",
      },
      {
        symbol: String.raw`D`,
        meaning: "Physical damping filter ensuring the trend accelerates faster than oscillations",
      },
    ],
    assumptions: [
      "Speculative bubbles show faster-than-exponential price acceleration punctuated by log-periodic pullbacks.",
      "Only fits satisfying strict damping and oscillation filters count toward Confidence.",
    ],
    limits: [
      "Critical time t_c marks when the regime becomes unstable, not an exact crash date.",
      "Slow, fundamentals-driven bear markets without prior euphoria rarely trigger LPPLS.",
    ],
    statusRuleText:
      "Watch when positive or negative LPPLS confidence exceeds 25%; Stress when it exceeds 50%.",
    citationTitle: "De-noising the LPPLS Bubble Model via Filimonov-Sornette Linear Reduction",
    citationAuthors: "Filimonov & Sornette (2012), Physica A",
    citationUrl: "https://arxiv.org/abs/1108.0099",
    defaultParams: {
      min_damping: 0.8,
      max_window_days: 750,
    },
    paramControls: [
      {
        key: "min_damping",
        label: "Minimum Sornette Damping",
        unit: "ratio",
        min: 0.4,
        max: 1.5,
        step: 0.1,
        defaultValue: 0.8,
        helpText: "Stricter damping rejects noisy sideways fluctuations from counting as bubbles.",
      },
      {
        key: "max_window_days",
        label: "Maximum Lookback Window",
        unit: "trading days",
        min: 240,
        max: 750,
        step: 60,
        defaultValue: 750,
        helpText: "Longest rolling bull-run window scanned for multi-year bubble structures.",
      },
    ],
    companionTitle: "Estimated Critical Horizon Distribution and Best-Fit Bubble Curve",
  },
  {
    id: "critical-slowing",
    order: 4,
    name: "Critical Slowing Down Early Warning",
    shortTag: "Tipping Point Physics",
    family: "Econophysics & Complexity",
    plainSummary:
      "Tracks whether market stress gauges take longer and longer to snap back after everyday shocks—a universal early-warning fingerprint observed before ecosystems, power grids, and financial markets cross a tipping point.",
    whyCrashMatters:
      "As a complex system loses resilience near a bifurcation, small disturbances linger instead of fading quickly. This pushes rolling variance and day-to-day autocorrelation up together across volatility and credit spreads.",
    equationsLatex: [
      String.raw`\varepsilon_t = X_t - \hat{X}_t^{\text{causal}}, \qquad \varepsilon_t = \rho_1 \varepsilon_{t-1} + \eta_t, \qquad \tau = -\frac{1}{\ln(\rho_1)}`,
      String.raw`\text{Trigger if } \tau_{\text{Kendall}}(\rho_1, t) > 0.40 \text{ with } p < 0.05 \text{ over 250 days}`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`\varepsilon_t`,
        meaning: "Causally detrended daily residual inside the trailing 120-day window",
      },
      {
        symbol: String.raw`\rho_1`,
        meaning: "Lag-1 autocorrelation measuring shock persistence from yesterday to today",
      },
      {
        symbol: String.raw`\tau`,
        meaning: "Implied relaxation time in trading days before perturbations decay",
      },
      {
        symbol: String.raw`\tau_{\mathrm{Kendall}}`,
        meaning: "Non-parametric rank trend of autocorrelation over the past 250 trading days",
      },
    ],
    assumptions: [
      "Markets behave like dissipative systems whose recovery rate slows down before bifurcations.",
      "Causal linear detrending isolates short-run shock memory from slow secular drift.",
    ],
    limits: [
      "Exogenous surprises (sudden geopolitical events or pandemics) hit faster than slowing-down trends appear.",
      "False alarms can appear when volatility normalizes from very depressed floors.",
    ],
    statusRuleText:
      "Watch if 2 of 3 stress series show rising autocorrelation trend; Stress if all 3 of 3 do.",
    citationTitle: "Early-Warning Signals for Critical Transitions",
    citationAuthors: "Marten Scheffer et al. (2009), Nature",
    citationUrl: "https://www.nature.com/articles/nature08227",
    defaultParams: {
      rolling_window_days: 120,
      kendall_tau_threshold: 0.4,
    },
    paramControls: [
      {
        key: "rolling_window_days",
        label: "AR(1) Estimation Window",
        unit: "trading days",
        min: 60,
        max: 200,
        step: 15,
        defaultValue: 120,
        helpText: "Window length used to measure causal shock persistence and variance.",
      },
      {
        key: "kendall_tau_threshold",
        label: "Trend Sensitivity Cutoff",
        unit: "tau",
        min: 0.25,
        max: 0.6,
        step: 0.05,
        defaultValue: 0.4,
        helpText: "Minimum 250-day Kendall correlation required to flag rising persistence.",
      },
    ],
    companionTitle: "Three-Series Resilience Breakdown (log VIX, Baa Spread, Realized Vol)",
  },
  {
    id: "absorption-ratio",
    order: 5,
    name: "Absorption Ratio & Marchenko-Pastur Modes",
    shortTag: "Systemic Coupling",
    family: "Econophysics & Complexity",
    plainSummary:
      "Measures how tightly the 11 major US stock market sectors move in lockstep. When nearly every sector starts dancing to one dominant risk factor, diversification silently disappears right before forced liquidations.",
    whyCrashMatters:
      "Comparing sector correlation eigenvalues against the theoretical Marchenko-Pastur random-matrix noise limit isolates genuine systemic coupling from ordinary statistical noise across 500-day rolling windows.",
    equationsLatex: [
      String.raw`\mathrm{AR} = \frac{\sum_{i=1}^{k} \lambda_i}{\sum_{j=1}^{N} \lambda_j}, \qquad \Delta \mathrm{AR} = \frac{\overline{\mathrm{AR}}_{15\text{d}} - \overline{\mathrm{AR}}_{1\text{y}}}{\sigma(\mathrm{AR}_{1\text{y}})}`,
      String.raw`\lambda_{\pm} = \left(1 \pm \sqrt{\frac{N}{T}}\right)^2`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`\lambda_i`,
        meaning: "Ordered eigenvalues of the correlation matrix across N SPDR sector ETFs",
      },
      {
        symbol: String.raw`k`,
        meaning: "Number of top eigenvectors summed into the Absorption Ratio (default 2)",
      },
      {
        symbol: String.raw`\Delta\mathrm{AR}`,
        meaning: "Standardized shift comparing 15-day average coupling to its 1-year mean",
      },
      {
        symbol: String.raw`\lambda_+, \lambda_-`,
        meaning: "Marchenko-Pastur random matrix theory upper and lower noise bounds",
      },
    ],
    assumptions: [
      "Daily log returns across US equity sectors reflect the breadth of independent risk drivers.",
      "High ΔAR signals structural fragility when crowded factor unwinds synchronize losses.",
    ],
    limits: [
      "Late-starting sector ETFs (Real Estate 2015, Communications 2018) adjust N dynamically earlier in history.",
      "Markets can stay tightly coupled during steady rallies before any selloff begins.",
    ],
    statusRuleText:
      "Watch when standardized shift ΔAR exceeds +0.5 standard deviations; Stress when above +1.0.",
    citationTitle: "Principal Components as a Measure of Systemic Risk",
    citationAuthors: "Kritzman, Li, Page & Rigobon (2011), Journal of Portfolio Management",
    citationUrl: "https://www.pm-research.com/content/iijpormgmt/37/4/112",
    defaultParams: {
      window_days: 500,
      top_eigenvectors: 2,
    },
    paramControls: [
      {
        key: "window_days",
        label: "Correlation Rolling Window",
        unit: "trading days",
        min: 180,
        max: 750,
        step: 50,
        defaultValue: 500,
        helpText: "Historical lookback used to estimate the cross-sector correlation matrix.",
      },
      {
        key: "top_eigenvectors",
        label: "Retained Top Eigenvectors",
        unit: "modes",
        min: 1,
        max: 4,
        step: 1,
        defaultValue: 2,
        helpText: "Number of dominant market factors summed into the Absorption Ratio.",
      },
    ],
    companionTitle: "Eigenvalue Spectrum vs Marchenko-Pastur Cutoff and Sector Loadings",
  },
  {
    id: "evt-pot",
    order: 6,
    name: "Extreme Value Theory (Peaks Over Threshold)",
    shortTag: "Tail Physics",
    family: "Volatility & Tail",
    plainSummary:
      "Models rare market crashes directly from the worst 5% of historical losses after declustering storm clusters, exposing how badly ordinary Gaussian bell-curve models underestimate extreme single-day drops.",
    whyCrashMatters:
      "Normal bell curves treat 5% crash days as near-zero probability anomalies, even though history repeatedly delivers them. Generalized Pareto tail fitting computes realistic 99% and 99.9% Expected Shortfall, return periods, and optional portfolio tail loss.",
    equationsLatex: [
      String.raw`G_{\xi, \beta}(y) = 1 - \left(1 + \frac{\xi y}{\beta}\right)^{-1/\xi}, \qquad y = L - u > 0`,
      String.raw`\mathrm{ES}_\alpha = \frac{\mathrm{VaR}_\alpha}{1 - \xi} + \frac{\beta - \xi u}{1 - \xi}`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`u`,
        meaning: "Loss threshold (default 95th percentile of negative S&P 500 returns)",
      },
      {
        symbol: String.raw`\xi`,
        meaning: "Tail shape parameter (> 0 indicates heavy power-law fat tails)",
      },
      {
        symbol: String.raw`\beta`,
        meaning: "Scale parameter governing average exceedance magnitude above threshold u",
      },
      {
        symbol: String.raw`\mathrm{VaR}_\alpha, \mathrm{ES}_\alpha`,
        meaning: "Value at Risk and Expected Shortfall beyond the quantile threshold",
      },
    ],
    assumptions: [
      "Declustered storm-peak daily losses above a high threshold converge to a Generalized Pareto tail.",
      "Expected Shortfall requires shape ξ < 1 so the tail mean remains finite.",
    ],
    limits: [
      "Static unconditional POT reflects full-history tail shape unless paired with conditional volatility scaling.",
      "Threshold choice trades bias against variance across extreme quantiles.",
    ],
    statusRuleText:
      "Stress when current 21-day -5% day probability exceeds twice its long-run average.",
    citationTitle:
      "Modelling Extremal Events for Insurance and Finance (POT / Pickands-Balkema-de Haan)",
    citationAuthors: "McNeil, Frey & Embrechts (2005)",
    citationUrl:
      "https://press.princeton.edu/books/hardcover/9780691166278/quantitative-risk-management",
    defaultParams: {
      threshold_quantile_pct: 95,
      decluster_gap_days: 3,
    },
    paramControls: [
      {
        key: "threshold_quantile_pct",
        label: "Loss Threshold Quantile",
        unit: "percentile",
        min: 90,
        max: 97,
        step: 1,
        defaultValue: 95,
        helpText:
          "Tail percentile above which declustered daily loss clusters enter the Pareto fit.",
      },
      {
        key: "decluster_gap_days",
        label: "Declustering Run Gap",
        unit: "trading days",
        min: 1,
        max: 7,
        step: 1,
        defaultValue: 3,
        helpText:
          "Calm days required between extreme drops so one crisis week counts as one peak cluster.",
      },
    ],
    companionTitle: "Pareto vs Gaussian Tail Risk Comparison and Threshold Stability",
  },
  {
    id: "kalman-filter",
    order: 7,
    name: "Kalman Filter Dynamic Beta & Trend",
    shortTag: "Adaptive Filtering",
    family: "Regime & State Space",
    plainSummary:
      "Uses an adaptive state-space filter to track two hidden market quantities day by day: how aggressively growth stocks (QQQ) amplify broad market swings, and whether S&P 500 trend velocity is rolling over.",
    whyCrashMatters:
      "Fixed 3-year rolling regressions react sluggishly to regime turns. A causal Kalman filter updates growth-beta and underlying trend slope cleanly using every incoming price without leaking tomorrow's data.",
    equationsLatex: [
      String.raw`r_t^{\text{QQQ}} = \alpha_t + \beta_t r_t^{\text{SPY}} + \varepsilon_t, \qquad \theta_t = \theta_{t-1} + \eta_t`,
      String.raw`y_t = \mu_t + \epsilon_t, \qquad \mu_t = \mu_{t-1} + \nu_{t-1} + \xi_t, \qquad \nu_t = \nu_{t-1} + \zeta_t`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`\alpha_t, \beta_t`,
        meaning: "Time-varying alpha and beta sensitivity of QQQ relative to SPY",
      },
      {
        symbol: String.raw`\mu_t, \nu_t`,
        meaning: "Filtered latent log-price level and instantaneous monthly drift slope",
      },
      {
        symbol: String.raw`q = \frac{\sigma_\zeta^2}{\sigma_\varepsilon^2}`,
        meaning: "Signal-to-noise ratio controlling how fast the trend slope adapts",
      },
    ],
    assumptions: [
      "Hidden beta and trend drift evolve gradually as Gaussian random walks.",
      "All historical estimates are strictly one-sided (filtered) with zero backward smoothing.",
    ],
    limits: [
      "QQQ data begins in 1999, limiting pre-1999 beta backtests unless restricted to trend state only.",
      "Abrupt single-day gaps lag for a few trading days while the covariance matrix adjusts.",
    ],
    statusRuleText:
      "Watch if QQQ beta > 80th 1-year percentile while trend slope falls; Stress if trend slope turns negative with rising beta.",
    citationTitle: "Time Series Analysis by State Space Methods",
    citationAuthors: "Durbin & Koopman (2012), Oxford University Press",
    citationUrl: "https://academic.oup.com/book/36718",
    defaultParams: {
      process_noise_scale: 1,
    },
    paramControls: [
      {
        key: "process_noise_scale",
        label: "State Adaptation Speed",
        unit: "multiplier",
        min: 0.5,
        max: 2.5,
        step: 0.25,
        defaultValue: 1,
        helpText:
          "Higher multiplier lets filtered QQQ beta adapt faster to sudden tech leadership shifts.",
      },
    ],
    companionTitle: "Dynamic QQQ Beta (±2σ Band) and Local Linear Trend Slope",
  },
  {
    id: "ou-mean-reversion",
    order: 8,
    name: "Ornstein-Uhlenbeck Mean Reversion",
    shortTag: "Equilibrium & Half-Life",
    family: "Regime & State Space",
    plainSummary:
      "Estimates the long-run anchor, pull-back speed, and half-life across key stress gauges (VIX, Baa credit spreads, equal-weight breadth, and the yield curve) side by side over 5-year and 20-year regimes.",
    whyCrashMatters:
      "When stress indicators sit far from equilibrium AND carry a slow half-life (months rather than days), elevated fragility tends to grind into deeper losses rather than snapping right back.",
    equationsLatex: [
      String.raw`dX_t = \theta(\mu - X_t)\,dt + \sigma\,dW_t`,
      String.raw`\theta = -\frac{\ln(1 + b)}{\Delta t}, \qquad t_{1/2} = \frac{\ln 2}{\theta}, \qquad z_t = \frac{X_t - \mu}{\sigma_{\text{eq}}}`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`\mu`,
        meaning: "Estimated long-run equilibrium mean to which series X pulls back",
      },
      {
        symbol: String.raw`\theta`,
        meaning: "Mean-reversion speed estimated from discrete AR(1) regression",
      },
      {
        symbol: String.raw`t_{1/2}`,
        meaning: "Half-life in trading days for half of a deviation to decay",
      },
      {
        symbol: String.raw`\sigma_{\mathrm{eq}}`,
        meaning: "Stationary standard deviation defining equilibrium distance z-scores",
      },
    ],
    assumptions: [
      "Selected stress ratios and yields fluctuate around a stationary regime mean.",
      "Linear AR(1) innovations remain approximately homoskedastic across the selected window.",
    ],
    limits: [
      "Structural shifts in interest rates or market structure can move μ slowly over decades.",
      "Near-unit-root series (weak b ≈ 0) produce very wide or unstable half-life estimates.",
    ],
    statusRuleText:
      "Watch when |z-score| > 1.5; Stress when a primary risk gauge exceeds +2.0σ with a half-life > 45 days.",
    citationTitle: "On the Theory of Brownian Motion (Ornstein-Uhlenbeck Process)",
    citationAuthors: "Uhlenbeck & Ornstein (1930), Physical Review",
    citationUrl: "https://journals.aps.org/pr/abstract/10.1103/PhysRev.36.823",
    defaultParams: {
      forecast_days: 60,
    },
    paramControls: [
      {
        key: "forecast_days",
        label: "Conditional Funnel Horizon",
        unit: "trading days",
        min: 20,
        max: 120,
        step: 20,
        defaultValue: 60,
        helpText: "Horizon for conditional Ornstein-Uhlenbeck expectation and ±1σ/±2σ fans.",
      },
    ],
    companionTitle: "5-Year vs 20-Year Equilibrium Comparison & Conditional Funnel",
  },
  {
    id: "hurst-dfa",
    order: 9,
    name: "Hurst Exponent & Detrended Fluctuation Analysis",
    shortTag: "Memory & Roughness",
    family: "Econophysics & Complexity",
    plainSummary:
      "Measures whether market returns and volatility swings behave like a pure random walk (α = 0.5), snap back aggressively (α < 0.5), or persist in self-reinforcing trends (α > 0.5) compared against shuffled random surrogates.",
    whyCrashMatters:
      "Marked as Informational rather than an alarm: it distinguishes noisy day-to-day churn from multi-scale volatility persistence and verifies every scaling estimate against 5th–95th percentile shuffled bands.",
    equationsLatex: [
      String.raw`F(n) = \sqrt{\frac{1}{N}\sum_{k=1}^{N}\bigl(Y_k - \tilde{Y}_{k,n}\bigr)^2} \propto n^{\alpha}`,
      String.raw`\alpha < 0.5\text{ mean-reverting}, \quad \alpha = 0.5\text{ random walk}, \quad \alpha > 0.5\text{ persistent}`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`F(n)`,
        meaning:
          "Root-mean-square fluctuation across cumulative deviations after linear detrending inside boxes of size n",
      },
      {
        symbol: String.raw`\alpha`,
        meaning: "DFA scaling exponent (Hurst-type self-similarity slope on log-log axes)",
      },
      {
        symbol: String.raw`[\alpha_{0.05}^*, \alpha_{0.95}^*]`,
        meaning: "5th to 95th percentile exponent interval from randomly shuffled return copies",
      },
    ],
    assumptions: [
      "Log-log fluctuation scaling across box sizes n = 8 to 125 captures multi-scale memory.",
      "First-order linear detrending removes local piecewise drift inside each block.",
    ],
    limits: [
      "Informational lens only: high volatility persistence occurs both during melt-ups and bear recoveries.",
      "500-day rolling windows smooth over abrupt turning points.",
    ],
    statusRuleText:
      "Informational only (never fires a Stress flag); compares against shuffled surrogate significance bands.",
    citationTitle: "Mosaic Organization of DNA Nucleotides (Detrended Fluctuation Analysis)",
    citationAuthors: "Peng et al. (1994), Physical Review E",
    citationUrl: "https://journals.aps.org/pre/abstract/10.1103/PhysRevE.49.1685",
    defaultParams: {
      window_days: 500,
      surrogates: 25,
    },
    paramControls: [
      {
        key: "window_days",
        label: "Rolling DFA Window",
        unit: "trading days",
        min: 250,
        max: 750,
        step: 50,
        defaultValue: 500,
        helpText: "Window size used for rolling multi-scale fluctuation analysis.",
      },
      {
        key: "surrogates",
        label: "Shuffled Null Surrogates",
        unit: "draws",
        min: 15,
        max: 50,
        step: 5,
        defaultValue: 25,
        helpText: "Randomly shuffled return draws setting the random-walk significance band.",
      },
    ],
    companionTitle: "Log-Log Fluctuation Scaling F(n) vs Surrogate Significance Band",
  },
  {
    id: "hawkes",
    order: 10,
    name: "Hawkes Self-Exciting Shock Cascade",
    shortTag: "Aftershock Contagion",
    family: "Point Processes",
    plainSummary:
      "Models big market drop days like earthquake aftershocks: when an initial shock hits, does fear fade cleanly or breed rapid repeat crash days before selling burns itself out?",
    whyCrashMatters:
      "Computes the branching ratio n = α/β—the average number of subsequent shock days sparked by each extreme drop. Approaching n = 1 signals critical self-sustaining panic contagion.",
    equationsLatex: [
      String.raw`\lambda(t) = \mu + \sum_{t_i < t} \alpha e^{-\beta (t - t_i)}, \qquad n = \frac{\alpha}{\beta} < 1`,
      String.raw`\mathcal{L}(\mu, \alpha, \beta) = \sum_{t_i} \ln \lambda(t_i) - \int_0^T \lambda(s)\,ds`,
    ],
    symbolLegend: [
      {
        symbol: String.raw`\lambda(t)`,
        meaning:
          "Conditional daily arrival intensity of extreme drop days (shock exceeding threshold multiple)",
      },
      {
        symbol: String.raw`\mu`,
        meaning: "Baseline background shock arrival rate during quiet regimes",
      },
      {
        symbol: String.raw`\alpha, \beta`,
        meaning: "Self-excitation jump size after each shock and exponential decay rate",
      },
      {
        symbol: String.raw`n = \frac{\alpha}{\beta}`,
        meaning: "Branching ratio: average number of aftershocks spawned by one crash day",
      },
    ],
    assumptions: [
      "Extreme down-days (standardized by causal GARCH volatility) arrive via a stationary exponential Hawkes process.",
      "Stationarity enforces branching ratio n = α/β < 1 so cascades remain bounded.",
    ],
    limits: [
      "Long calm bull runs contain few shocks, widening confidence intervals around β decay speed.",
      "Positive news shocks or weekend circuit breakers are not modeled asymmetrically.",
    ],
    statusRuleText:
      "Watch when current shock intensity λ(t) exceeds 2× baseline μ; Stress when it exceeds 4× μ.",
    citationTitle: "Spectra of Some Self-Exciting and Mutually Exciting Point Processes",
    citationAuthors: "Alan G. Hawkes (1971), Biometrika",
    citationUrl: "https://academic.oup.com/biomet/article-abstract/58/1/83/224505",
    defaultParams: {
      sigma_cutoff: 2,
      forecast_horizon_days: 10,
    },
    paramControls: [
      {
        key: "sigma_cutoff",
        label: "Shock Standard-Deviation Cutoff",
        unit: "sigma",
        min: 1.5,
        max: 3.0,
        step: 0.25,
        defaultValue: 2,
        helpText:
          "Negative return multiple vs conditional GARCH sigma classified as a shock event.",
      },
      {
        key: "forecast_horizon_days",
        label: "Aftershock Expectation Horizon",
        unit: "trading days",
        min: 5,
        max: 21,
        step: 1,
        defaultValue: 10,
        helpText: "Window ahead over which expected shock event arrivals are integrated.",
      },
    ],
    companionTitle: "Rolling 5-Year Branching Ratio n = α/β & Shock Intensity Spike Ratio",
  },
];

export const QUANT_MODEL_MAP = new Map<string, QuantModelDefinition>(
  QUANT_MODEL_DEFINITIONS.map((m) => [m.id, m])
);

export interface BlackScholesInputs {
  spot: number;
  strike: number;
  /** Time to expiration in years (e.g. DTE / 365). */
  timeYears: number;
  /** Annualized risk-free rate as decimal (e.g. 0.043 for 4.3%). */
  riskFreeRate: number;
  /** Annualized continuous dividend yield as decimal (e.g. 0.013 for 1.3%). */
  dividendYield?: number;
  /** Annualized implied volatility as decimal (e.g. 0.20 for 20%). */
  volatility: number;
}

export interface OptionGreeks {
  price: number;
  intrinsic: number;
  timeValue: number;
  delta: number;
  gamma: number;
  /** Dollars per share per calendar day (divides annualized theta by 365). */
  thetaPerDay: number;
  /** Dollars per share per 1 percentage point change in IV (+0.01 sigma). */
  vegaPer1Pct: number;
  d1: number;
  d2: number;
}

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);

/** Standard normal probability density function. */
export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) * INV_SQRT_2PI;
}

/**
 * Standard normal cumulative distribution function using the
 * Abramowitz & Stegun (26.2.17) 5-term rational approximation (|err| < 7.5e-8).
 */
export function normCdf(x: number): number {
  if (!Number.isFinite(x)) {
    return x > 0 ? 1 : 0;
  }
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x);
  const p = 0.2316419;
  const b1 = 0.31938153;
  const b2 = -0.356563782;
  const b3 = 1.781477937;
  const b4 = -1.821255978;
  const b5 = 1.330274429;
  const t = 1 / (1 + p * absX);
  const poly = t * (b1 + t * (b2 + t * (b3 + t * (b4 + t * b5))));
  const cnd = 1 - normPdf(absX) * poly;
  return sign === 1 ? cnd : 1 - cnd;
}

/**
 * Prices a European call or put via Black-Scholes-Merton with continuous dividend yield q,
 * returning price and analytical Greeks.
 */
export function computeBlackScholes(
  optionType: "call" | "put",
  input: BlackScholesInputs
): OptionGreeks {
  const S = Math.max(input.spot, 1e-6);
  const K = Math.max(input.strike, 1e-6);
  const T = Math.max(input.timeYears, 0);
  const r = input.riskFreeRate;
  const q = input.dividendYield ?? 0;
  const sigma = Math.max(input.volatility, 1e-6);

  const intrinsic = optionType === "call" ? Math.max(0, S - K) : Math.max(0, K - S);

  if (T <= 1e-6) {
    const itm = optionType === "call" ? S > K : K > S;
    return {
      price: intrinsic,
      intrinsic,
      timeValue: 0,
      delta: optionType === "call" ? (itm ? 1 : 0) : itm ? -1 : 0,
      gamma: 0,
      thetaPerDay: 0,
      vegaPer1Pct: 0,
      d1: 0,
      d2: 0,
    };
  }

  const sqrtT = Math.sqrt(T);
  const sigSqrtT = sigma * sqrtT;
  const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / sigSqrtT;
  const d2 = d1 - sigSqrtT;

  const discR = Math.exp(-r * T);
  const discQ = Math.exp(-q * T);
  const nd1 = normCdf(d1);
  const nd2 = normCdf(d2);
  const pdfD1 = normPdf(d1);

  const price =
    optionType === "call"
      ? S * discQ * nd1 - K * discR * nd2
      : K * discR * normCdf(-d2) - S * discQ * normCdf(-d1);

  const delta = optionType === "call" ? discQ * nd1 : discQ * (nd1 - 1);
  const gamma = (discQ * pdfD1) / (S * sigSqrtT);
  const vegaPer1Pct = (S * discQ * pdfD1 * sqrtT) / 100;

  const term1 = -(S * discQ * pdfD1 * sigma) / (2 * sqrtT);
  const annualTheta =
    optionType === "call"
      ? term1 - r * K * discR * nd2 + q * S * discQ * nd1
      : term1 + r * K * discR * normCdf(-d2) - q * S * discQ * normCdf(-d1);

  return {
    price: Math.max(0, price),
    intrinsic,
    timeValue: Math.max(0, price - intrinsic),
    delta,
    gamma,
    thetaPerDay: annualTheta / 365,
    vegaPer1Pct,
    d1,
    d2,
  };
}

/**
 * Risk-neutral lognormal probability that terminal price S_T finishes strictly above target X.
 */
export function probFinishAbove(
  targetPrice: number,
  input: Pick<
    BlackScholesInputs,
    "spot" | "timeYears" | "riskFreeRate" | "dividendYield" | "volatility"
  >
): number {
  if (targetPrice <= 0) return 1;
  const S = Math.max(input.spot, 1e-6);
  const T = Math.max(input.timeYears, 1 / 365);
  const sigma = Math.max(input.volatility, 1e-4);
  const q = input.dividendYield ?? 0;
  const d2 =
    (Math.log(S / targetPrice) + (input.riskFreeRate - q - 0.5 * sigma * sigma) * T) /
    (sigma * Math.sqrt(T));
  return normCdf(d2);
}

/**
 * Computes Black-Scholes Delta magnitude quickly for leg selection without redundant allocations.
 */
export function optionDelta(optionType: "call" | "put", input: BlackScholesInputs): number {
  return computeBlackScholes(optionType, input).delta;
}

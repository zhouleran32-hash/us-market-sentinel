import { z } from "zod";
import { RISK_CATEGORY_METAS, type RiskCategoryId } from "@/config/indicators";

export type CategoryWeights = Record<RiskCategoryId, number>;

export const BALANCED_WEIGHTS: CategoryWeights = {
  credit: 20,
  valuation: 15,
  rates: 15,
  volatility: 12,
  trend: 12,
  macro: 10,
  breadth: 8,
  liquidity: 4,
  energy: 4,
};

export const CONSERVATIVE_WEIGHTS: CategoryWeights = {
  credit: 24,
  valuation: 16,
  rates: 16,
  volatility: 14,
  trend: 8,
  macro: 12,
  breadth: 4,
  liquidity: 3,
  energy: 3,
};

export const AGGRESSIVE_WEIGHTS: CategoryWeights = {
  credit: 16,
  valuation: 10,
  rates: 12,
  volatility: 14,
  trend: 20,
  macro: 8,
  breadth: 12,
  liquidity: 4,
  energy: 4,
};

export type WeightPresetId = "balanced" | "conservative" | "aggressive";

export const WEIGHT_PRESETS: Record<
  WeightPresetId,
  { label: string; description: string; weights: CategoryWeights }
> = {
  balanced: {
    label: "Balanced (Default)",
    description:
      "SPEC.md default weighting across credit, valuation, rates, vol, trend, and macro.",
    weights: BALANCED_WEIGHTS,
  },
  conservative: {
    label: "Conservative",
    description:
      "Higher emphasis on credit spreads, recession/labor signals, and valuation safety.",
    weights: CONSERVATIVE_WEIGHTS,
  },
  aggressive: {
    label: "Aggressive / Tactical",
    description:
      "Higher weight on S&P/Nasdaq trend, market breadth, and short-term volatility shifts.",
    weights: AGGRESSIVE_WEIGHTS,
  },
};

export const CategoryWeightsSchema = z
  .object({
    credit: z.number().min(0).max(100),
    valuation: z.number().min(0).max(100),
    rates: z.number().min(0).max(100),
    volatility: z.number().min(0).max(100),
    trend: z.number().min(0).max(100),
    macro: z.number().min(0).max(100),
    breadth: z.number().min(0).max(100),
    liquidity: z.number().min(0).max(100),
    energy: z.number().min(0).max(100),
  })
  .refine(
    (obj) => {
      const sum = RISK_CATEGORY_METAS.reduce((acc, c) => acc + obj[c.id], 0);
      return Math.abs(sum - 100) < 0.01;
    },
    { message: "Category weights must total exactly 100." }
  );

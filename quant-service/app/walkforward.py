"""Shared causal expanding-window walk-forward evaluation harness (SPEC 2.19).

Design invariants:
1. Zero look-ahead: signal_fn(i) only sees price and auxiliary series up to index i (inclusive).
2. Refit cadence: configurable step (default every 21 trading days per SPEC 2.19).
3. Circular block bootstrap: 90% confidence intervals on out-of-sample ROC AUC using fixed seed.
4. Core baseline comparison: matches Core model scores backward by date (<= eval_date) on the
   exact same evaluation dates and computes paired delta AUC = Model AUC - Core AUC.
5. Independent episodes: clusters consecutive positive drawdown targets so multi-week stress
   runs do not inflate episode counts.
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np
import pandas as pd

from app.models.base import points_to_series, round_opt
from app.schemas import EvidenceLabel, EvidenceResult, SeriesPoint, WalkForwardMetric


def compute_roc_auc(y_true: np.ndarray, y_score: np.ndarray) -> float | None:
    """Compute ROC AUC via exact Mann-Whitney U rank formula without external dependencies."""
    mask = np.isfinite(y_true) & np.isfinite(y_score)
    y = y_true[mask]
    s = y_score[mask]
    pos = y == 1
    neg = y == 0
    n_pos = int(np.sum(pos))
    n_neg = int(np.sum(neg))
    if n_pos == 0 or n_neg == 0:
        return None
    order = np.argsort(s, kind="mergesort")
    sorted_s = s[order]
    ranks = np.empty_like(sorted_s, dtype="float64")
    n = len(sorted_s)
    i = 0
    while i < n:
        j = i + 1
        while j < n and sorted_s[j] == sorted_s[i]:
            j += 1
        avg_rank = 0.5 * (i + 1 + j)
        ranks[i:j] = avg_rank
        i = j
    orig_ranks = np.empty_like(ranks)
    orig_ranks[order] = ranks
    rank_sum_pos = float(np.sum(orig_ranks[pos]))
    auc = (rank_sum_pos - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg)
    return float(np.clip(auc, 0.0, 1.0))


def compute_brier_score(y_true: np.ndarray, y_score: np.ndarray) -> float | None:
    """Map raw risk signal via rank percentile into [0, 1] and score Brier error."""
    mask = np.isfinite(y_true) & np.isfinite(y_score)
    if np.sum(mask) < 10:
        return None
    y = y_true[mask].astype("float64")
    s = y_score[mask].astype("float64")
    probs = pd.Series(s).rank(pct=True).to_numpy()
    return float(np.mean((probs - y) ** 2))


def count_independent_episodes(y_true: np.ndarray, min_gap_steps: int = 3) -> int:
    """Count distinct drawdown episodes across step-sampled observations."""
    episodes = 0
    cooldown = 0
    for val in y_true:
        if cooldown > 0:
            cooldown -= 1
        if val == 1:
            if cooldown == 0:
                episodes += 1
            cooldown = min_gap_steps
    return episodes


def circular_block_bootstrap_auc_ci(
    y_true: np.ndarray,
    y_score: np.ndarray,
    seed: int = 42,
    n_boot: int = 250,
    block_len: int = 6,
) -> tuple[float | None, float | None]:
    """Compute 90% CI (5th and 95th percentiles) via circular block bootstrap on step series."""
    mask = np.isfinite(y_true) & np.isfinite(y_score)
    y = y_true[mask]
    s = y_score[mask]
    n = len(y)
    if n < 12 or np.sum(y == 1) < 2 or np.sum(y == 0) < 2:
        return (None, None)

    rng = np.random.default_rng(seed)
    blk = max(2, min(block_len, max(2, n // 4)))
    num_blocks = int(np.ceil(n / blk))
    aucs: list[float] = []

    for _ in range(n_boot):
        starts = rng.integers(0, n, size=num_blocks)
        idx_list = [np.arange(st, st + blk) % n for st in starts]
        idx = np.concatenate(idx_list)[:n]
        auc = compute_roc_auc(y[idx], s[idx])
        if auc is not None:
            aucs.append(auc)

    if len(aucs) < 20:
        return (None, None)
    low, high = np.percentile(aucs, [5.0, 95.0])
    return (float(low), float(high))


def compute_forward_drawdown_labels(
    prices: np.ndarray,
    horizon_days: int,
    drop_threshold_pct: float,
) -> np.ndarray:
    """For each day i, return 1.0 if max drawdown over (i+1 .. i+horizon_days) <= -threshold."""
    n = len(prices)
    labels = np.full(n, np.nan, dtype="float64")
    thresh = -abs(drop_threshold_pct) / 100.0
    for i in range(n - horizon_days):
        p0 = prices[i]
        if not np.isfinite(p0) or p0 <= 0:
            continue
        future_min = float(np.nanmin(prices[i + 1 : i + horizon_days + 1]))
        labels[i] = 1.0 if (future_min / p0 - 1.0) <= thresh else 0.0
    return labels


def align_core_scores_causal(dates: list[str], core_history: list[SeriesPoint]) -> np.ndarray:
    """Match Core score series backward (<= eval date) so Core baseline uses zero future data."""
    out = np.full(len(dates), np.nan, dtype="float64")
    core_s = points_to_series(core_history)
    if core_s.empty:
        return out
    core_dates = np.array(core_s.index.tolist(), dtype=object)
    core_vals = core_s.to_numpy(dtype="float64")
    for idx, dt in enumerate(dates):
        pos = int(np.searchsorted(core_dates, dt, side="right")) - 1
        if pos >= 0:
            out[idx] = core_vals[pos]
    return out


def _evaluate_horizon(
    target_key: str,
    horizon_display: str,
    dates: list[str],
    eval_indices: list[int],
    signals: list[float],
    prices: np.ndarray,
    core_scores: np.ndarray,
    horizon_days: int,
    drop_threshold_pct: float,
    seed: int,
) -> WalkForwardMetric:
    forward_y = compute_forward_drawdown_labels(prices, horizon_days, drop_threshold_pct)
    y_eval = np.array([forward_y[i] for i in eval_indices], dtype="float64")
    s_eval = np.array(signals, dtype="float64")
    c_eval = np.array([core_scores[i] for i in eval_indices], dtype="float64")
    d_eval = np.array([dates[i] for i in eval_indices], dtype=object)

    valid = np.isfinite(y_eval) & np.isfinite(s_eval)
    y_v = y_eval[valid]
    s_v = s_eval[valid]
    d_v = d_eval[valid]
    c_v = c_eval[valid]

    n_obs = int(len(y_v))
    min_gap = max(2, horizon_days // 21)
    episodes = count_independent_episodes(y_v, min_gap_steps=min_gap)

    if n_obs < 16 or episodes < 1 or np.sum(y_v == 0) < 4:
        return WalkForwardMetric(
            horizon_label=target_key,  # type: ignore[arg-type]
            horizon_display=horizon_display,
            era1_label="First half",
            era2_label="Second half",
            sample_obs=n_obs,
            episode_count=episodes,
            stability_passed=False,
            note=f"Only {episodes} independent episode(s) across {n_obs} out-of-sample steps; insufficient for statistical power.",
        )

    auc = compute_roc_auc(y_v, s_v)
    ci_low, ci_high = circular_block_bootstrap_auc_ci(y_v, s_v, seed=seed)
    brier = compute_brier_score(y_v, s_v)

    core_valid = np.isfinite(c_v)
    core_auc = (
        compute_roc_auc(y_v[core_valid], c_v[core_valid]) if int(np.sum(core_valid)) >= 16 else None
    )
    delta_core = (auc - core_auc) if (auc is not None and core_auc is not None) else None
    baseline_core_brier: float | None = None
    blend_brier: float | None = None
    if int(np.sum(core_valid)) >= 16:
        y_core = y_v[core_valid].astype("float64")
        p_core = pd.Series(c_v[core_valid].astype("float64")).rank(pct=True).to_numpy()
        p_mod = pd.Series(s_v[core_valid].astype("float64")).rank(pct=True).to_numpy()
        baseline_core_brier = float(np.mean((p_core - y_core) ** 2))
        blend_brier = float(np.mean((0.75 * p_core + 0.25 * p_mod - y_core) ** 2))

    # Split into two eras cleanly: pre-2010 vs 2010+ if both contain positives, else median split.
    pre_mask = d_v < "2010-01-01"
    post_mask = d_v >= "2010-01-01"
    if (
        int(np.sum(y_v[pre_mask] == 1)) >= 1
        and int(np.sum(y_v[post_mask] == 1)) >= 1
        and int(np.sum(pre_mask)) >= 8
        and int(np.sum(post_mask)) >= 8
    ):
        era1_label, era2_label = "Pre-2010", "2010+"
    else:
        mid = n_obs // 2
        pre_mask = np.zeros(n_obs, dtype=bool)
        pre_mask[:mid] = True
        post_mask = ~pre_mask
        split_yr = str(d_v[mid])[:4] if n_obs > 0 else "Mid"
        era1_label, era2_label = f"Before {split_yr}", f"{split_yr}+"

    era1_auc = compute_roc_auc(y_v[pre_mask], s_v[pre_mask])
    era2_auc = compute_roc_auc(y_v[post_mask], s_v[post_mask])
    stability_passed = bool(
        era1_auc is not None and era2_auc is not None and era1_auc > 0.52 and era2_auc > 0.52
    )

    note = (
        f"Evaluated on {n_obs} non-overlapping 21-day steps ({episodes} independent episodes)."
        if episodes >= 2
        else f"Only {episodes} independent episode observed; treat AUC with caution."
    )

    return WalkForwardMetric(
        horizon_label=target_key,  # type: ignore[arg-type]
        horizon_display=horizon_display,
        auc=round_opt(auc, 3),
        auc_ci_low=round_opt(ci_low, 3),
        auc_ci_high=round_opt(ci_high, 3),
        brier=round_opt(brier, 3),
        baseline_core_auc=round_opt(core_auc, 3),
        delta_auc_vs_core=round_opt(delta_core, 3),
        baseline_core_brier=round_opt(baseline_core_brier, 3),
        blend_brier=round_opt(blend_brier, 3),
        era1_label=era1_label,
        era1_auc=round_opt(era1_auc, 3),
        era2_label=era2_label,
        era2_auc=round_opt(era2_auc, 3),
        sample_obs=n_obs,
        episode_count=episodes,
        stability_passed=stability_passed,
        note=note,
    )


def classify_evidence(metrics: list[WalkForwardMetric]) -> tuple[EvidenceLabel, str]:
    """Classify Evidence strength strictly per SPEC 2.19 rules."""
    if not metrics:
        return (
            "No evidence",
            "Insufficient walk-forward samples to measure out-of-sample predictive power.",
        )

    if any(
        m.auc_ci_low is not None
        and m.auc_ci_low > 0.60
        and m.episode_count >= 3
        and m.stability_passed
        for m in metrics
    ):
        return (
            "Strong",
            "90% confidence lower bound of ROC AUC exceeds 0.60 with at least 3 independent crash episodes and positive performance in both historical eras.",
        )

    if any(
        m.auc_ci_low is not None
        and m.auc_ci_low > 0.55
        and m.episode_count >= 2
        and (m.stability_passed or m.auc is not None and m.auc > 0.60)
        for m in metrics
    ):
        return (
            "Moderate",
            "90% confidence lower bound of ROC AUC exceeds 0.55 across at least 2 independent crash episodes.",
        )

    if any(m.auc_ci_low is not None and m.auc_ci_low > 0.50 for m in metrics):
        return (
            "Weak",
            "90% confidence lower bound of ROC AUC exceeds 0.50, indicating slight but limited historical edge.",
        )

    return (
        "No evidence",
        "90% confidence lower bound of ROC AUC does not reliably beat 0.50 out of sample (or too few episodes).",
    )


def run_walkforward_evaluation(
    dates: list[str],
    spx_prices: np.ndarray,
    core_history: list[SeriesPoint],
    signal_fn: Callable[[int], float | None],
    min_train_obs: int = 252,
    step_days: int = 21,
    seed: int = 42,
) -> EvidenceResult:
    """Execute strict expanding-window walk-forward evaluation every 21 trading days."""
    n = len(dates)
    if n < min_train_obs + 70:
        return EvidenceResult(
            label="No evidence",
            rule_explanation="Need more than one year of aligned price history plus 3-month forward horizon to test out-of-sample.",
            metrics=[],
        )

    # Anchor evaluation start cleanly at >= 1990-01-02 when modern history exists (keeps 25k-row 1928 SPX runs fast & aligned to Core baseline)
    post_1990_idx = next((i for i, d in enumerate(dates) if d >= "1990-01-02"), 0)
    start_idx = (
        max(min_train_obs, post_1990_idx)
        if (n - max(min_train_obs, post_1990_idx)) >= 252
        else min_train_obs
    )
    eval_indices = list(range(start_idx, n - 63, step_days))
    signals: list[float] = []
    for idx in eval_indices:
        val = signal_fn(idx)
        signals.append(float(val) if val is not None and np.isfinite(val) else float("nan"))

    core_scores = align_core_scores_causal(dates, core_history)
    m_3m = _evaluate_horizon(
        "3m_10pct",
        "10%+ drop in 3 months",
        dates,
        eval_indices,
        signals,
        spx_prices,
        core_scores,
        horizon_days=63,
        drop_threshold_pct=10.0,
        seed=seed,
    )
    m_6m = _evaluate_horizon(
        "6m_15pct",
        "15%+ drop in 6 months",
        dates,
        eval_indices,
        signals,
        spx_prices,
        core_scores,
        horizon_days=126,
        drop_threshold_pct=15.0,
        seed=seed + 1,
    )
    metrics = [m_3m, m_6m]
    label, rule_explanation = classify_evidence(metrics)
    return EvidenceResult(label=label, rule_explanation=rule_explanation, metrics=metrics)

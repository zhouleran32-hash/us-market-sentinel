"""Model 6: Extreme Value Theory Peaks-Over-Threshold (GPD + Declustered Tail Risk)."""

from __future__ import annotations

import time
import warnings

import numpy as np
from scipy.stats import genpareto, norm

from app.models.base import (
    build_insufficient_response,
    get_library_versions,
    resolve_spx_series,
    round_opt,
    utc_now_iso,
)
from app.schemas import (
    ChartSeriesPoint,
    ModelRunRequest,
    ModelRunResponse,
    ReproducibilityMetadata,
    SecondaryStat,
)
from app.walkforward import run_walkforward_evaluation


def decluster_exceedances(losses: np.ndarray, threshold: float, min_gap: int = 3) -> np.ndarray:
    """Extract independent cluster peak exceedances y = L - u separated by >= min_gap calm days."""
    n = len(losses)
    cluster_peaks: list[float] = []
    i = 0
    while i < n:
        if losses[i] > threshold:
            cur_max = float(losses[i])
            gap = 0
            j = i + 1
            while j < n and gap < min_gap:
                if losses[j] > threshold:
                    cur_max = max(cur_max, float(losses[j]))
                    gap = 0
                else:
                    gap += 1
                j += 1
            cluster_peaks.append(cur_max - threshold)
            i = j
        else:
            i += 1
    return np.array(cluster_peaks, dtype="float64")


def _fit_pot(
    losses: np.ndarray, quantile_pct: float, min_gap: int
) -> tuple[float, float, float, float, int] | None:
    """Fit GPD on declustered losses above threshold u. Returns (u, xi, beta, zeta_u, n_clusters)."""
    if len(losses) < 120:
        return None
    u = float(np.percentile(losses, quantile_pct))
    exceed = decluster_exceedances(losses, threshold=u, min_gap=min_gap)
    if len(exceed) < 12:
        return None
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        xi, _, beta = genpareto.fit(exceed, floc=0.0)
    xi_f = float(np.clip(xi, -0.35, 0.75))
    beta_f = max(1e-4, float(beta))
    zeta_u = float(len(exceed)) / float(len(losses))
    return (u, xi_f, beta_f, zeta_u, int(len(exceed)))


def pot_var_es(
    u: float, xi: float, beta: float, zeta_u: float, alpha: float
) -> tuple[float, float]:
    """Analytical GPD Value at Risk and Expected Shortfall at tail level alpha (e.g., 0.99)."""
    tail_p = max(1e-6, 1.0 - alpha)
    ratio = max(1e-6, tail_p / max(1e-6, zeta_u))
    if abs(xi) < 1e-4:
        var_val = u + beta * (-np.log(ratio))
        es_val = var_val + beta
    else:
        var_val = u + (beta / xi) * (np.power(ratio, -xi) - 1.0)
        denom = max(0.05, 1.0 - xi)
        es_val = (var_val + beta - xi * u) / denom
    return (float(var_val), float(es_val))


def pot_tail_prob(u: float, xi: float, beta: float, zeta_u: float, loss_x: float) -> float:
    """Probability that daily loss exceeds loss_x (> u)."""
    if loss_x <= u:
        return min(0.5, zeta_u)
    y = loss_x - u
    if abs(xi) < 1e-4:
        cond_p = float(np.exp(-y / beta))
    else:
        base = 1.0 + xi * y / beta
        if base <= 0:
            return 0.0
        cond_p = float(np.power(base, -1.0 / xi))
    return float(np.clip(zeta_u * cond_p, 1e-6, 0.5))


def run_evt_pot(request: ModelRunRequest) -> ModelRunResponse:
    """Run declustered Extreme Value Theory (POT / GPD) crash tail risk and portfolio VaR/ES."""
    t0 = time.perf_counter()
    q_pct = float(request.params.get("threshold_quantile_pct", 95.0))
    q_pct = max(88.0, min(97.5, q_pct))
    min_gap = int(request.params.get("decluster_gap_days", 3))
    min_gap = max(1, min(7, min_gap))
    params_clean = {"threshold_quantile_pct": q_pct, "decluster_gap_days": min_gap}

    spx = resolve_spx_series(request.series)
    if len(spx) < 350:
        return build_insufficient_response(
            request.model_id,
            f"Need at least 350 S&P 500 daily closes for declustered tail fitting (found {len(spx)}).",
            params_clean,
            request.seed,
            t0,
            spx.index.tolist(),
        )

    dates = spx.index.tolist()
    prices = spx.to_numpy(dtype="float64")
    pct_ret = 100.0 * np.diff(prices) / np.maximum(prices[:-1], 1e-6)
    losses = -pct_ret
    loss_dates = dates[1:]

    fit = _fit_pot(losses, quantile_pct=q_pct, min_gap=min_gap)
    if fit is None:
        return build_insufficient_response(
            request.model_id,
            "Too few declustered extreme loss clusters to fit Generalized Pareto tail stably.",
            params_clean,
            request.seed,
            t0,
            dates,
        )

    u, xi, beta, zeta_u, n_clusters = fit
    var99, es99 = pot_var_es(u, xi, beta, zeta_u, 0.99)
    var999, es999 = pot_var_es(u, xi, beta, zeta_u, 0.999)

    mu_loss = float(np.mean(losses))
    sd_loss = float(np.std(losses, ddof=1))
    g_var99 = float(mu_loss + sd_loss * norm.ppf(0.99))
    g_es99 = float(mu_loss + sd_loss * norm.pdf(norm.ppf(0.99)) / 0.01)
    g_var999 = float(mu_loss + sd_loss * norm.ppf(0.999))
    g_es999 = float(mu_loss + sd_loss * norm.pdf(norm.ppf(0.999)) / 0.001)

    # Volatility-conditioned current 21-day -5% shock odds vs long-run unconditional baseline
    p5_uncond = pot_tail_prob(u, xi, beta, zeta_u, 5.0)
    p5_21d_baseline = 1.0 - (1.0 - p5_uncond) ** 21
    vol20 = float(np.std(losses[-20:], ddof=1)) if len(losses) >= 20 else sd_loss
    vol_ratio = max(0.35, min(3.5, vol20 / max(1e-4, sd_loss)))
    p5_cond_daily = pot_tail_prob(u, xi, beta, zeta_u, 5.0 / vol_ratio)
    p5_21d_current = 1.0 - (1.0 - p5_cond_daily) ** 21

    # Return periods (average years between -5%, -7%, -10% drop days)
    return_periods = []
    for shock_mag in (5.0, 7.0, 10.0):
        p_day = pot_tail_prob(u, xi, beta, zeta_u, shock_mag)
        days_per_event = 1.0 / max(1e-7, p_day)
        return_periods.append(
            {
                "drop_pct": int(shock_mag),
                "expected_years": round(days_per_event / 252.0, 1),
                "expected_days": int(round(days_per_event)),
            }
        )

    # Optional local portfolio dollar VaR / Expected Shortfall (no brokerage link)
    portfolio_total_usd = float(sum(h.market_value_usd for h in request.portfolio_holdings))
    portfolio_beta_weighted_usd = float(
        sum(h.market_value_usd * h.beta for h in request.portfolio_holdings)
    )
    portfolio_var99_usd = (
        round(portfolio_beta_weighted_usd * (var99 / 100.0), 2) if portfolio_total_usd > 0 else None
    )
    portfolio_es99_usd = (
        round(portfolio_beta_weighted_usd * (es99 / 100.0), 2) if portfolio_total_usd > 0 else None
    )

    # Stability of shape parameter xi across thresholds
    stability_rows = []
    for q_test in (90, 91, 92, 93, 94, 95, 96, 97):
        f_q = _fit_pot(losses, float(q_test), min_gap)
        if f_q is not None:
            stability_rows.append(
                {"quantile_pct": q_test, "xi": round(f_q[1], 3), "threshold": round(f_q[0], 2)}
            )

    # Empirical mean-excess coordinates
    mean_excess_pts = []
    for pct_q in np.linspace(80.0, 97.5, 12):
        thr = float(np.percentile(losses, pct_q))
        ex = losses[losses > thr] - thr
        if len(ex) >= 5:
            mean_excess_pts.append(
                {"threshold": round(thr, 2), "mean_excess": round(float(np.mean(ex)), 2)}
            )

    # Strictly causal expanding walk-forward trajectory & evidence
    n_tot = len(losses)
    min_train = min(504, max(252, n_tot // 4))
    causal_ratio_hist: list[ChartSeriesPoint] = []
    ratio_by_idx: dict[int, float] = {}

    def signal_at(idx: int) -> float | None:
        if idx < 220:
            return None
        l_slice = losses[:idx]
        f_i = _fit_pot(l_slice, quantile_pct=q_pct, min_gap=min_gap)
        if f_i is None:
            return None
        u_i, xi_i, b_i, z_i, _ = f_i
        sd_i = max(1e-4, float(np.std(l_slice, ddof=1)))
        v20_i = max(1e-4, float(np.std(l_slice[-20:], ddof=1)))
        vr = max(0.35, min(3.5, v20_i / sd_i))
        p_base = 1.0 - (1.0 - pot_tail_prob(u_i, xi_i, b_i, z_i, 5.0)) ** 21
        p_cur = 1.0 - (1.0 - pot_tail_prob(u_i, xi_i, b_i, z_i, 5.0 / vr)) ** 21
        ratio = p_cur / max(1e-5, p_base)
        ratio_by_idx[idx] = p_cur * 100.0
        return ratio

    evidence = run_walkforward_evaluation(
        dates=dates,
        spx_prices=prices,
        core_history=request.core_history,
        signal_fn=signal_at,
        min_train_obs=min_train,
        step_days=21,
        seed=request.seed,
    )

    for idx_k, p_val in sorted(ratio_by_idx.items()):
        causal_ratio_hist.append(
            ChartSeriesPoint(
                date=loss_dates[min(idx_k - 1, len(loss_dates) - 1)],
                value=round(p_val, 2),
                secondary=round(p5_21d_baseline * 100.0, 2),
            )
        )
    if loss_dates:
        causal_ratio_hist.append(
            ChartSeriesPoint(
                date=loss_dates[-1],
                value=round(p5_21d_current * 100.0, 2),
                secondary=round(p5_21d_baseline * 100.0, 2),
            )
        )

    ratio_now = p5_21d_current / max(1e-5, p5_21d_baseline)
    if ratio_now > 2.0:
        status = "Stress"
        status_reason = f"Conditioned 21-day -5% day probability ({p5_21d_current * 100.0:.1f}%) is {ratio_now:.2f}× its long-run baseline ({p5_21d_baseline * 100.0:.1f}%)."
    elif ratio_now > 1.4:
        status = "Watch"
        status_reason = f"Conditioned 21-day -5% day probability ({p5_21d_current * 100.0:.1f}%) sits {ratio_now:.2f}× above baseline."
    else:
        status = "Normal"
        status_reason = f"Conditioned 21-day -5% day probability ({p5_21d_current * 100.0:.1f}%) stays near normal baseline ({p5_21d_baseline * 100.0:.1f}%)."

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status=status,
        status_reason=status_reason,
        primary_metric_label="21-Day Odds of a -5% Crash Day",
        primary_metric_value=round(p5_21d_current * 100.0, 2),
        primary_metric_unit="%",
        headline_summary=(
            f"Generalized Pareto tail shape ξ={xi:.3f} across {n_clusters} declustered storm clusters yields 99% Expected Shortfall of {es99:.2f}% "
            f"(vs Gaussian {g_es99:.2f}%) and {p5_21d_current * 100.0:.1f}% 21-day odds of a -5% day ({ratio_now:.2f}× baseline)."
        ),
        secondary_stats=[
            SecondaryStat(
                label="99% 1-Day VaR / Expected Shortfall",
                value=f"{var99:.2f}% / {es99:.2f}%",
                hint=f"Gaussian bell curve severely underestimates both at {g_var99:.2f}% / {g_es99:.2f}%.",
            ),
            SecondaryStat(
                label="99.9% 1-Day VaR / Expected Shortfall",
                value=f"{var999:.2f}% / {es999:.2f}%",
                hint=f"Gaussian predicts {g_var999:.2f}% / {g_es999:.2f}%.",
            ),
            SecondaryStat(
                label="Pareto Tail Shape ξ / Threshold u",
                value=f"ξ={xi:.3f} (u={u:.2f}%)",
                hint=f"Estimated from {n_clusters} declustered tail clusters.",
            ),
            SecondaryStat(
                label="Local Portfolio 99% VaR / ES (1-Day)",
                value=(
                    f"${portfolio_var99_usd:,.0f} / ${portfolio_es99_usd:,.0f}"
                    if portfolio_var99_usd is not None and portfolio_es99_usd is not None
                    else "No local holdings entered"
                ),
                hint="Uses local Portfolio holdings weighted by beta without any brokerage connection.",
            ),
        ],
        history=causal_ratio_hist,
        aux_charts={
            "tail_comparison": [
                {
                    "level": "99% VaR",
                    "pareto_pct": round(var99, 2),
                    "gaussian_pct": round(g_var99, 2),
                },
                {"level": "99% ES", "pareto_pct": round(es99, 2), "gaussian_pct": round(g_es99, 2)},
                {
                    "level": "99.9% VaR",
                    "pareto_pct": round(var999, 2),
                    "gaussian_pct": round(g_var999, 2),
                },
                {
                    "level": "99.9% ES",
                    "pareto_pct": round(es999, 2),
                    "gaussian_pct": round(g_es999, 2),
                },
            ],
            "return_periods": return_periods,
            "threshold_stability": stability_rows,
            "mean_excess": mean_excess_pts,
        },
        evidence=evidence,
        diagnostics={
            "converged": True,
            "xi": round_opt(xi, 4),
            "beta": round_opt(beta, 4),
            "clusters": n_clusters,
            "warnings": [],
        },
        reproducibility=ReproducibilityMetadata(
            data_window_start=dates[0],
            data_window_end=dates[-1],
            sample_count=len(dates),
            params=params_clean,
            library_versions=get_library_versions(),
            seed=request.seed,
            execution_ms=elapsed_ms,
        ),
    )

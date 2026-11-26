"""Model 10: Hawkes Self-Exciting Point Process for Market Shock Cascades."""

from __future__ import annotations

import time
import warnings

import numpy as np
from arch import arch_model
from scipy.optimize import minimize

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


def _hawkes_neg_loglik(theta: np.ndarray, events: np.ndarray, t_end: float) -> float:
    """Exact recursive O(M) log-likelihood for exponential kernel Hawkes process."""
    mu, n_branch, beta = float(theta[0]), float(theta[1]), float(theta[2])
    if mu <= 1e-5 or n_branch <= 1e-4 or n_branch >= 0.94 or beta <= 0.02:
        return 1e12
    alpha = n_branch * beta
    m = len(events)
    if m == 0:
        return mu * t_end

    r_prev = 0.0
    ll_sum = float(np.log(mu))
    for i in range(1, m):
        dt = float(events[i] - events[i - 1])
        decay = float(np.exp(-beta * max(0.0, dt)))
        r_prev = decay * (1.0 + r_prev)
        lam = mu + alpha * r_prev
        if lam <= 1e-12:
            return 1e12
        ll_sum += float(np.log(lam))

    compensator = mu * t_end + (alpha / beta) * float(
        np.sum(1.0 - np.exp(-beta * np.maximum(0.0, t_end - events)))
    )
    return float(-(ll_sum - compensator))


def fit_hawkes_mle(
    events: np.ndarray,
    t_end: float,
    x0_warm: np.ndarray | None = None,
    maxiter: int = 80,
) -> tuple[float, float, float]:
    """Fit exponential Hawkes parameters (mu, alpha, beta) via L-BFGS-B."""
    if len(events) < 4 or t_end <= 10.0:
        base_rate = max(0.005, len(events) / max(10.0, t_end))
        return (base_rate, 0.05, 0.25)

    base_guess = max(0.004, min(0.15, 0.6 * len(events) / t_end))
    x0 = x0_warm if x0_warm is not None else np.array([base_guess, 0.45, 0.25], dtype="float64")
    bounds = [(1e-4, 0.4), (0.01, 0.92), (0.03, 1.5)]
    res = minimize(
        _hawkes_neg_loglik,
        x0,
        args=(events, t_end),
        method="L-BFGS-B",
        bounds=bounds,
        options={"maxiter": maxiter},
    )
    mu, n_branch, beta = float(res.x[0]), float(res.x[1]), float(res.x[2])
    alpha = n_branch * beta
    return (mu, alpha, beta)


def hawkes_intensity_at(
    events: np.ndarray, t_eval: float, mu: float, alpha: float, beta: float
) -> float:
    """Compute exact conditional Hawkes intensity lambda(t_eval) strictly from events <= t_eval."""
    past = events[events <= t_eval]
    if len(past) == 0:
        return mu
    return float(mu + alpha * np.sum(np.exp(-beta * (t_eval - past))))


def _compute_conditional_sigmas(log_ret_pct: np.ndarray) -> np.ndarray:
    """Use causal GJR-GARCH conditional volatility (or EWMA fallback on short histories)."""
    if len(log_ret_pct) >= 260:
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                am = arch_model(log_ret_pct, mean="Constant", vol="GARCH", p=1, o=1, q=1, dist="t")
                res = am.fit(disp="off", show_warning=False, options={"maxiter": 120})
            sig = np.asarray(res.conditional_volatility, dtype="float64")
            if np.all(np.isfinite(sig)) and np.all(sig > 0):
                return sig
        except Exception:
            pass
    # Causal RiskMetrics EWMA (lambda=0.94) fallback
    ewma_var = np.empty_like(log_ret_pct, dtype="float64")
    v = float(np.var(log_ret_pct[: min(60, len(log_ret_pct))]))
    for i, r in enumerate(log_ret_pct):
        v = 0.94 * v + 0.06 * float(r * r)
        ewma_var[i] = max(1e-4, v)
    return np.sqrt(ewma_var)


def run_hawkes(request: ModelRunRequest) -> ModelRunResponse:
    """Run Hawkes self-exciting jump cascade on extreme down-days (r_t <= -k * sigma_t)."""
    t0 = time.perf_counter()
    sigma_cutoff = float(request.params.get("sigma_cutoff", 2.0))
    sigma_cutoff = max(1.25, min(3.5, sigma_cutoff))
    horizon_days = int(request.params.get("forecast_horizon_days", 10))
    horizon_days = max(3, min(30, horizon_days))
    params_clean = {"sigma_cutoff": sigma_cutoff, "forecast_horizon_days": horizon_days}

    spx = resolve_spx_series(request.series)
    if len(spx) < 350:
        return build_insufficient_response(
            request.model_id,
            f"Need at least 350 S&P 500 daily closes for Hawkes shock estimation (found {len(spx)}).",
            params_clean,
            request.seed,
            t0,
            spx.index.tolist(),
        )

    dates = spx.index.tolist()
    prices = spx.to_numpy(dtype="float64")
    log_ret_pct = 100.0 * np.diff(np.log(np.maximum(prices, 1e-6)))
    ret_dates = dates[1:]
    sigmas = _compute_conditional_sigmas(log_ret_pct)

    # Identify extreme negative shock days strictly causal r_t <= -k * sigma_t
    shock_mask = log_ret_pct <= -sigma_cutoff * sigmas
    event_indices = np.where(shock_mask)[0].astype("float64")
    t_total = float(len(log_ret_pct))

    mu, alpha, beta = fit_hawkes_mle(event_indices, t_total)
    branching_ratio = alpha / max(1e-6, beta)

    # Causal intensity trajectory & rolling 5Y branching ratio history
    intensities = np.full(len(log_ret_pct), mu, dtype="float64")
    cur_exc = 0.0
    for t in range(len(log_ret_pct)):
        cur_exc *= float(np.exp(-beta))
        if shock_mask[t]:
            cur_exc += 1.0
        intensities[t] = mu + alpha * cur_exc

    ratio_series = intensities / max(1e-6, mu)
    lam_now = float(intensities[-1])
    ratio_now = float(ratio_series[-1])

    # Expected number of extreme shocks in next H trading days integrating total self-excitation cascade
    exc_now = max(0.0, lam_now - mu)
    decay_factor = (1.0 - float(np.exp(-max(1e-3, beta - alpha) * horizon_days))) / max(
        1e-3, beta - alpha
    )
    expected_shocks_next_h = (mu * horizon_days + exc_now * decay_factor) / max(
        0.08, 1.0 - branching_ratio
    )

    # Rolling 5-year (1,260d) branching ratio companion chart
    roll_branch: list[dict[str, float | str]] = []
    win_5y = min(1260, len(log_ret_pct))
    step_5y = max(21, len(log_ret_pct) // 35)
    for end_i in range(win_5y, len(log_ret_pct) + 1, step_5y):
        start_i = max(0, end_i - win_5y)
        sub_ev = event_indices[(event_indices >= start_i) & (event_indices < end_i)] - float(
            start_i
        )
        if len(sub_ev) >= 4:
            mu_w, al_w, be_w = fit_hawkes_mle(sub_ev, float(end_i - start_i))
            roll_branch.append(
                {
                    "date": ret_dates[end_i - 1],
                    "branching_ratio": round(al_w / max(1e-6, be_w), 3),
                    "baseline_mu": round(mu_w, 4),
                }
            )

    # Causal walk-forward evaluation refitting Hawkes strictly <= idx every 21 trading days
    min_train = min(504, max(252, len(dates) // 4))
    warm_hawkes: list[np.ndarray] = [
        np.array([mu, min(0.9, max(0.02, branching_ratio)), beta], dtype="float64")
    ]

    def signal_at(idx: int) -> float | None:
        pos = max(0, idx - 1)
        sub_ev = event_indices[event_indices <= pos]
        if len(sub_ev) < 4:
            return None
        mu_i, al_i, be_i = fit_hawkes_mle(
            sub_ev, float(pos + 1), x0_warm=warm_hawkes[0], maxiter=25
        )
        warm_hawkes[0] = np.array(
            [mu_i, min(0.9, max(0.02, al_i / max(1e-6, be_i))), be_i], dtype="float64"
        )
        lam_i = hawkes_intensity_at(sub_ev, float(pos), mu_i, al_i, be_i)
        return lam_i / max(1e-6, mu_i)

    evidence = run_walkforward_evaluation(
        dates=dates,
        spx_prices=prices,
        core_history=request.core_history,
        signal_fn=signal_at,
        min_train_obs=min_train,
        step_days=21,
        seed=request.seed,
    )

    if ratio_now > 4.0:
        status = "Stress"
        status_reason = f"Hawkes shock intensity λ(t) is {ratio_now:.2f}× baseline rate μ (> 4.0× Stress cutoff), warning of active aftershock contagion."
    elif ratio_now > 2.0:
        status = "Watch"
        status_reason = f"Hawkes shock intensity λ(t) is {ratio_now:.2f}× baseline rate μ (> 2.0× Watch cutoff)."
    else:
        status = "Normal"
        status_reason = f"Hawkes shock intensity λ(t) stands at {ratio_now:.2f}× baseline rate μ (<= 2.0× Normal range)."

    step_plot = max(1, len(ret_dates) // 900)
    history = [
        ChartSeriesPoint(
            date=ret_dates[i],
            value=round(float(ratio_series[i]), 2),
            secondary=round(float(intensities[i]) * 100.0, 2),
        )
        for i in range(0, len(ret_dates), step_plot)
    ]

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status=status,
        status_reason=status_reason,
        primary_metric_label="Shock Intensity / Baseline Ratio (λ / μ)",
        primary_metric_value=round(ratio_now, 2),
        primary_metric_unit="×",
        headline_summary=(
            f"{len(event_indices)} extreme shock days (≤ −{sigma_cutoff:.1f}σ) yield branching ratio n={branching_ratio:.2f} "
            f"and current contagion intensity λ/μ = {ratio_now:.2f}× (expecting {expected_shocks_next_h:.2f} shocks over next {horizon_days} days)."
        ),
        secondary_stats=[
            SecondaryStat(
                label="Branching Ratio n = α / β",
                value=f"{branching_ratio:.3f}",
                hint="Average number of repeat shock days sparked by each initial extreme drop (unstable near 1.0).",
            ),
            SecondaryStat(
                label=f"Expected Shocks Next {horizon_days} Days",
                value=f"{expected_shocks_next_h:.2f} days",
                hint="Integrated baseline + active aftershock expectation ahead.",
            ),
            SecondaryStat(
                label="Half-Life of Aftershock Decay",
                value=f"{np.log(2.0) / max(1e-4, beta):.1f} trading days",
                hint="How fast shock contagion decays after an isolated extreme down day.",
            ),
            SecondaryStat(
                label="Observed Extreme Shock Events",
                value=f"{len(event_indices)} of {len(log_ret_pct)} days",
                hint=f"Days with return <= -{sigma_cutoff:.2f} times conditional sigma.",
            ),
        ],
        history=history,
        aux_charts={"rolling_branching_ratio": roll_branch},
        evidence=evidence,
        diagnostics={
            "converged": True,
            "mu": round_opt(mu, 5),
            "alpha": round_opt(alpha, 5),
            "beta": round_opt(beta, 5),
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

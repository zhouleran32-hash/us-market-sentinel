"""Model 1: GJR-GARCH Volatility & Crash-Tail Risk (Glosten-Jagannathan-Runkle 1993)."""

from __future__ import annotations

import time
import warnings

import numpy as np
from arch import arch_model

from app.models.base import (
    align_series_frame,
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


def _fit_gjr_params(ret_pct: np.ndarray, starting_values: np.ndarray | None = None):
    """Fit GJR-GARCH(1,1) with Student-t errors and return (cond_vol_pct, params_dict, res)."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        am = arch_model(ret_pct, mean="Constant", vol="GARCH", p=1, o=1, q=1, dist="t")
        res = am.fit(
            disp="off",
            show_warning=False,
            starting_values=starting_values,
            options={"maxiter": 45 if starting_values is not None else 140},
        )
    return res


def run_gjr_garch(request: ModelRunRequest) -> ModelRunResponse:
    """Run GJR-GARCH(1,1) with Student-t innovations and causal walk-forward test."""
    t0 = time.perf_counter()
    horizon_days = int(request.params.get("forecast_horizon_days", 21))
    horizon_days = max(5, min(60, horizon_days))
    thresh_sigma_pct = float(request.params.get("shock_threshold_pct", -3.0))
    params_clean = {
        "forecast_horizon_days": horizon_days,
        "shock_threshold_pct": thresh_sigma_pct,
        "dist": "t",
    }

    spx = resolve_spx_series(request.series)
    if len(spx) < 320:
        return build_insufficient_response(
            request.model_id,
            f"Need at least 320 S&P 500 daily closes for GJR-GARCH (found {len(spx)}).",
            params_clean,
            request.seed,
            t0,
            spx.index.tolist(),
        )

    vix_aligned = align_series_frame(
        {
            "SPX": request.series.get("yahoo:^GSPC") or request.series.get("yahoo:SPY") or [],
            "VIX": request.series.get("fred:VIXCLS")
            or request.series.get("cboe:VIX")
            or request.series.get("yahoo:^VIX")
            or [],
        },
        ["SPX", "VIX"],
        ffill_keys={"VIX"},
    )
    prices = spx.to_numpy(dtype="float64")
    dates = spx.index.tolist()
    log_ret_pct = 100.0 * np.diff(np.log(np.maximum(prices, 1e-6)))
    ret_dates = dates[1:]

    res_full = _fit_gjr_params(log_ret_pct)
    p = res_full.params
    mu = float(p.get("mu", 0.03))
    omega = float(p.get("omega", 0.02))
    alpha = float(p.get("alpha[1]", 0.04))
    gamma = float(p.get("gamma[1]", 0.08))
    beta = float(p.get("beta[1]", 0.88))
    nu = float(p.get("nu", 6.5))

    cond_vol_daily = np.asarray(res_full.conditional_volatility, dtype="float64")
    cond_vol_ann = cond_vol_daily * np.sqrt(252.0)

    # Analytic multi-step GJR term structure (symmetric Student-t E[z^2 * 1_{z<0}] = 0.5)
    persistence = min(0.998, max(0.01, alpha + 0.5 * gamma + beta))
    var_prev = float(cond_vol_daily[-1] ** 2)
    h_vars: list[float] = []
    v_cur = var_prev
    for _ in range(60):
        v_cur = max(1e-6, omega + persistence * v_cur)
        h_vars.append(v_cur)

    curve_points = []
    vix_now = (
        float(vix_aligned["VIX"].iloc[-1])
        if not vix_aligned.empty and np.isfinite(vix_aligned["VIX"].iloc[-1])
        else None
    )
    for h in [1, 5, 10, 21, 42, 60]:
        ann_vol = float(np.sqrt(252.0 * np.mean(h_vars[:h])))
        curve_points.append(
            {
                "horizon_days": h,
                "model_vol_pct": round(ann_vol, 2),
                "implied_vix_pct": round(vix_now, 2) if vix_now is not None and h == 21 else None,
            }
        )

    model_vol_21d = float(np.sqrt(252.0 * np.mean(h_vars[:horizon_days])))
    vrp_vol_pts = (vix_now - model_vol_21d) if vix_now is not None else None
    vrp_var = (vix_now**2 - model_vol_21d**2) if vix_now is not None else None

    # Monte Carlo simulation for P(any day <= -3% over next H days) using fixed seed
    rng = np.random.default_rng(request.seed)
    n_sims = 2500
    t_scale = np.sqrt((nu - 2.0) / nu) if nu > 2.05 else 1.0
    z_draws = rng.standard_t(df=max(2.2, nu), size=(n_sims, horizon_days)) * t_scale
    sim_var = np.full(n_sims, var_prev, dtype="float64")
    hit_shock = np.zeros(n_sims, dtype=bool)
    last_eps = float(log_ret_pct[-1] - mu)
    sim_eps = np.full(n_sims, last_eps, dtype="float64")
    for step in range(horizon_days):
        if step > 0:
            neg = (sim_eps < 0.0).astype("float64")
            sim_var = np.maximum(
                1e-6, omega + (alpha + gamma * neg) * (sim_eps**2) + beta * sim_var
            )
        sim_sig = np.sqrt(sim_var)
        sim_eps = sim_sig * z_draws[:, step]
        sim_r = mu + sim_eps
        hit_shock |= sim_r <= thresh_sigma_pct
    prob_shock_pct = 100.0 * float(np.mean(hit_shock))

    # Strictly causal walk-forward: re-estimate GJR-GARCH every 21 trading days using <= t returns
    warm_params: list[np.ndarray | None] = [None]
    # Keep expanding walk-forward bounded for low latency (<2s) while still spanning all episodes
    total_pts = len(prices)
    min_train = max(252, min(504, total_pts // 4))
    causal_signal_cache: dict[int, float] = {}

    def signal_at(idx: int) -> float | None:
        if idx < 252:
            return None
        r_slice = log_ret_pct[:idx]
        if len(r_slice) < 200:
            return None
        try:
            res_i = _fit_gjr_params(r_slice, starting_values=warm_params[0])
            warm_params[0] = np.asarray(res_i.params, dtype="float64")
            c_vol = np.asarray(res_i.conditional_volatility, dtype="float64") * np.sqrt(252.0)
            cur_v = float(c_vol[-1])
            causal_signal_cache[idx] = cur_v
            # Expanding rank percentile up to idx (higher conditional vol = higher risk signal)
            return float(np.mean(c_vol <= cur_v))
        except Exception:
            return None

    evidence = run_walkforward_evaluation(
        dates=dates,
        spx_prices=prices,
        core_history=request.core_history,
        signal_fn=signal_at,
        min_train_obs=min_train,
        step_days=21,
        seed=request.seed,
    )

    # Current status determined causally against full causal series up to today
    pct_rank = float(np.mean(cond_vol_ann <= cond_vol_ann[-1])) * 100.0
    if pct_rank > 90.0:
        status = "Stress"
        status_reason = f"Annualized conditional volatility ({cond_vol_ann[-1]:.1f}%) is above the 90th historical percentile ({pct_rank:.1f}th)."
    elif pct_rank > 75.0:
        status = "Watch"
        status_reason = f"Annualized conditional volatility ({cond_vol_ann[-1]:.1f}%) sits in the Watch band ({pct_rank:.1f}th percentile, Watch > 75th)."
    else:
        status = "Normal"
        status_reason = f"Annualized conditional volatility ({cond_vol_ann[-1]:.1f}%) sits in the Normal band ({pct_rank:.1f}th percentile)."

    # Trim history chart cleanly to recent ~1200 trading days (5Y) + step downsample if needed
    step_plot = max(1, len(ret_dates) // 900)
    history: list[ChartSeriesPoint] = []
    for k in range(0, len(ret_dates), step_plot):
        d = ret_dates[k]
        v_vix = None
        if not vix_aligned.empty and d in vix_aligned.index:
            val = vix_aligned.loc[d, "VIX"]
            if np.isfinite(val):
                v_vix = round(float(val), 2)
        history.append(
            ChartSeriesPoint(
                date=d,
                value=round(float(cond_vol_ann[k]), 2),
                secondary=v_vix,
            )
        )
    if ret_dates and (len(ret_dates) - 1) % step_plot != 0:
        history.append(
            ChartSeriesPoint(
                date=ret_dates[-1],
                value=round(float(cond_vol_ann[-1]), 2),
                secondary=round(vix_now, 2) if vix_now is not None else None,
            )
        )

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status=status,
        status_reason=status_reason,
        primary_metric_label="Conditional Volatility (1-day annualized)",
        primary_metric_value=round(float(cond_vol_ann[-1]), 2),
        primary_metric_unit="%",
        headline_summary=(
            f"GJR-GARCH places annualized volatility at {cond_vol_ann[-1]:.1f}% ({pct_rank:.0f}th percentile) "
            f"with leverage asymmetry γ={gamma:.3f} and a {prob_shock_pct:.1f}% chance of a {thresh_sigma_pct:.0f}% day in the next {horizon_days} trading days."
        ),
        secondary_stats=[
            SecondaryStat(
                label=f"{horizon_days}-day Forecast Volatility",
                value=f"{model_vol_21d:.2f}%",
                hint="Cumulative annualized forecast from current variance along the GJR decay curve.",
            ),
            SecondaryStat(
                label="Historical Percentile",
                value=f"{pct_rank:.1f}th",
                hint="Watch above 75th percentile; Stress above 90th percentile.",
            ),
            SecondaryStat(
                label=f"Simulated {thresh_sigma_pct:.0f}% Day Odds ({horizon_days}d)",
                value=f"{prob_shock_pct:.1f}%",
                hint="Student-t Monte Carlo paths using fitted fat-tail degrees of freedom.",
            ),
            SecondaryStat(
                label="Variance Risk Premium (VIX − Forecast)",
                value=f"{vrp_vol_pts:+.2f} volatility points" if vrp_vol_pts is not None else "N/A",
                hint="Difference between 30-day VIX implied volatility and 21-day GJR-GARCH forecast.",
            ),
        ],
        history=history,
        aux_charts={
            "term_curve": curve_points,
            "parameters": {
                "omega": round(omega, 5),
                "alpha": round(alpha, 4),
                "gamma": round(gamma, 4),
                "beta": round(beta, 4),
                "nu_df": round(nu, 2),
                "persistence": round(persistence, 4),
                "vrp_variance_spread": round_opt(vrp_var, 2),
            },
        },
        evidence=evidence,
        diagnostics={
            "converged": bool(getattr(res_full, "convergence_flag", 0) == 0),
            "log_likelihood": round_opt(float(res_full.loglikelihood), 2),
            "aic": round_opt(float(res_full.aic), 2),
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

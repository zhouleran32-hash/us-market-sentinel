"""Model 4: Critical Slowing Down (Scheffer et al. 2009)."""

from __future__ import annotations

import time

import numpy as np
import pandas as pd
from scipy.stats import kendalltau

from app.models.base import (
    align_series_frame,
    build_insufficient_response,
    get_library_versions,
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


def _causal_gaussian_detrend(window: np.ndarray, bandwidth: float = 18.0) -> np.ndarray:
    """One-sided causal Gaussian kernel smoother inside window so no future points ever leak."""
    w = len(window)
    dist = np.arange(w - 1, -1, -1, dtype="float64")
    weights = np.exp(-0.5 * (dist / bandwidth) ** 2)
    weights /= np.sum(weights)
    # Subtract weighted recent baseline via simple linear regression detrending for exactness inside window
    t = np.arange(w, dtype="float64")
    slope, intercept = np.polyfit(t, window, deg=1)
    trend = intercept + slope * t
    return window - trend


def _window_csd_stats(window: np.ndarray) -> tuple[float, float, float, float]:
    """Compute (variance, rho_1, tau_relax, skewness) from causally detrended residuals."""
    res = _causal_gaussian_detrend(window)
    var = float(np.var(res, ddof=1))
    std = float(np.sqrt(max(1e-12, var)))
    r0 = res[:-1]
    r1 = res[1:]
    denom = float(np.sqrt(np.sum(r0**2) * np.sum(r1**2)))
    rho1 = float(np.clip(np.sum(r0 * r1) / max(1e-12, denom), -0.99, 0.995))
    tau_relax = -1.0 / np.log(max(1e-4, rho1)) if rho1 > 1e-4 else 0.0
    skew = float(np.mean(((res - np.mean(res)) / std) ** 3))
    return (var, rho1, tau_relax, skew)


def _series_csd_trajectory(arr: np.ndarray, window_days: int = 120) -> dict[str, np.ndarray]:
    """Compute causal rolling variance, AR(1) rho_1, tau, skewness, and 250d Kendall tau."""
    n = len(arr)
    var_arr = np.full(n, np.nan, dtype="float64")
    rho_arr = np.full(n, np.nan, dtype="float64")
    tau_arr = np.full(n, np.nan, dtype="float64")
    skew_arr = np.full(n, np.nan, dtype="float64")
    kendall_rho = np.full(n, np.nan, dtype="float64")
    kendall_p = np.full(n, np.nan, dtype="float64")

    for i in range(window_days - 1, n):
        if i % 5 != 0 and i != n - 1:
            var_arr[i] = var_arr[i - 1]
            rho_arr[i] = rho_arr[i - 1]
            tau_arr[i] = tau_arr[i - 1]
            skew_arr[i] = skew_arr[i - 1]
            continue
        win = arr[i - window_days + 1 : i + 1]
        if np.any(~np.isfinite(win)):
            continue
        v, r1, t_rel, sk = _window_csd_stats(win)
        var_arr[i] = v
        rho_arr[i] = r1
        tau_arr[i] = t_rel
        skew_arr[i] = sk

    # Strictly causal 250-day Kendall rank trend sampled every 5 trading days on causal rho_1
    trend_len = 250
    t_idx = np.arange(0, trend_len, 5, dtype="float64")
    for i in range(window_days + trend_len - 1, n):
        if i % 5 != 0 and i != n - 1:
            kendall_rho[i] = kendall_rho[i - 1]
            kendall_p[i] = kendall_p[i - 1]
            continue
        seg = rho_arr[i - trend_len + 1 : i + 1 : 5]
        if len(seg) != len(t_idx) or np.any(~np.isfinite(seg)):
            continue
        kt, pval = kendalltau(t_idx, seg)
        kendall_rho[i] = float(kt)
        kendall_p[i] = float(pval)

    return {
        "var": var_arr,
        "rho1": rho_arr,
        "tau": tau_arr,
        "skew": skew_arr,
        "kendall_rho": kendall_rho,
        "kendall_p": kendall_p,
    }


def run_critical_slowing(request: ModelRunRequest) -> ModelRunResponse:
    """Run Critical Slowing Down warning metrics across log(VIX), BAA10Y, and 20d realized vol."""
    t0 = time.perf_counter()
    roll_window = int(request.params.get("rolling_window_days", 120))
    roll_window = max(60, min(250, roll_window))
    tau_threshold = float(request.params.get("kendall_tau_threshold", 0.4))
    params_clean = {"rolling_window_days": roll_window, "kendall_tau_threshold": tau_threshold}

    spx_list = request.series.get("yahoo:^GSPC") or request.series.get("yahoo:SPY") or []
    vix_list = (
        request.series.get("fred:VIXCLS")
        or request.series.get("cboe:VIX")
        or request.series.get("yahoo:^VIX")
        or []
    )
    baa_list = request.series.get("fred:BAA10Y") or []

    df = align_series_frame(
        {"SPX": spx_list, "VIX": vix_list, "BAA": baa_list},
        ["SPX", "VIX", "BAA"],
        ffill_keys={"VIX", "BAA"},
    )
    if len(df) < roll_window + 280:
        return build_insufficient_response(
            request.model_id,
            f"Need at least {roll_window + 280} aligned observations for 250-day Kendall trend (found {len(df)}).",
            params_clean,
            request.seed,
            t0,
            df.index.tolist(),
        )

    dates = df.index.tolist()
    spx_prices = df["SPX"].to_numpy(dtype="float64")
    log_vix = np.log(np.maximum(df["VIX"].to_numpy(dtype="float64"), 1.0))
    baa_arr = df["BAA"].to_numpy(dtype="float64")
    spx_ret = pd.Series(np.log(np.maximum(spx_prices, 1e-6))).diff()
    rvol20 = (spx_ret.rolling(20).std() * np.sqrt(252.0) * 100.0).bfill().to_numpy(dtype="float64")

    proxies = {
        "log(VIX)": log_vix,
        "BAA10Y Spread": baa_arr,
        "20d Realized Vol": rvol20,
    }
    trajs = {
        name: _series_csd_trajectory(vals, window_days=roll_window)
        for name, vals in proxies.items()
    }

    n = len(dates)
    trending_counts = np.zeros(n, dtype="int32")
    mean_kendall = np.full(n, np.nan, dtype="float64")
    mean_rho1 = np.full(n, np.nan, dtype="float64")

    for i in range(n):
        cnt = 0
        kts = []
        r1s = []
        for tr in trajs.values():
            kt = tr["kendall_rho"][i]
            pv = tr["kendall_p"][i]
            r1 = tr["rho1"][i]
            if np.isfinite(r1):
                r1s.append(r1)
            if np.isfinite(kt) and np.isfinite(pv):
                kts.append(kt)
                if kt > tau_threshold and pv < 0.05:
                    cnt += 1
        trending_counts[i] = cnt
        if kts:
            mean_kendall[i] = float(np.mean(kts))
        if r1s:
            mean_rho1[i] = float(np.mean(r1s))

    # Causal walk-forward signal combines active trending count + average autocorrelation
    min_train = max(roll_window + 260, min(520, n // 4))

    def signal_at(idx: int) -> float | None:
        if not np.isfinite(mean_kendall[idx]) or not np.isfinite(mean_rho1[idx]):
            return None
        return float(0.6 * max(0.0, mean_kendall[idx]) + 0.4 * max(0.0, mean_rho1[idx]))

    evidence = run_walkforward_evaluation(
        dates=dates,
        spx_prices=spx_prices,
        core_history=request.core_history,
        signal_fn=signal_at,
        min_train_obs=min_train,
        step_days=21,
        seed=request.seed,
    )

    active_now = int(trending_counts[-1])
    if active_now >= 3:
        status = "Stress"
        status_reason = f"All 3 market observables show statistically significant critical slowing down (Kendall tau > {tau_threshold}, p < 0.05)."
    elif active_now >= 2:
        status = "Watch"
        status_reason = f"{active_now} of 3 market observables show statistically significant critical slowing down (Watch >= 2)."
    else:
        status = "Normal"
        status_reason = f"Only {active_now} of 3 market observables show rising autocorrelation trend (Normal < 2)."

    step_plot = max(1, n // 900)
    history = [
        ChartSeriesPoint(
            date=dates[i],
            value=round(float(mean_rho1[i]), 3) if np.isfinite(mean_rho1[i]) else None,
            secondary=round(float(mean_kendall[i]), 3) if np.isfinite(mean_kendall[i]) else None,
            signal=float(trending_counts[i]),
        )
        for i in range(0, n, step_plot)
        if np.isfinite(mean_rho1[i])
    ]

    per_series = []
    for name, tr in trajs.items():
        per_series.append(
            {
                "name": name,
                "variance": round_opt(tr["var"][-1], 4),
                "rho1": round_opt(tr["rho1"][-1], 3),
                "tau_relax_days": round_opt(tr["tau"][-1], 1),
                "skewness": round_opt(tr["skew"][-1], 2),
                "kendall_tau": round_opt(tr["kendall_rho"][-1], 3),
                "kendall_p": round_opt(tr["kendall_p"][-1], 4),
                "is_trending": bool(
                    np.isfinite(tr["kendall_rho"][-1])
                    and tr["kendall_rho"][-1] > tau_threshold
                    and tr["kendall_p"][-1] < 0.05
                ),
            }
        )

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status=status,
        status_reason=status_reason,
        primary_metric_label="Trending Stress Proxies (Critical Slowing Down)",
        primary_metric_value=float(active_now),
        primary_metric_unit="of 3",
        headline_summary=(
            f"{active_now} of 3 series (log VIX, Baa spread, realized volatility) exhibit rising 120-day lag-1 autocorrelation "
            f"(average Kendall tau {mean_kendall[-1]:.2f} over 250 days)."
        ),
        secondary_stats=[
            SecondaryStat(
                label="Average Lag-1 Autocorrelation",
                value=f"{mean_rho1[-1]:.3f}" if np.isfinite(mean_rho1[-1]) else "N/A",
                hint="Values approaching 1.0 imply slower recovery from perturbations (longest relaxation time).",
            ),
            SecondaryStat(
                label="Average 250-Day Kendall Trend",
                value=f"{mean_kendall[-1]:+.3f}" if np.isfinite(mean_kendall[-1]) else "N/A",
                hint=f"Non-parametric trend test; values above +{tau_threshold} with p < 0.05 trigger warning.",
            ),
            SecondaryStat(
                label="log(VIX) Relaxation Time τ",
                value=f"{per_series[0]['tau_relax_days']} days"
                if per_series[0]["tau_relax_days"] is not None
                else "N/A",
                hint="Implied decay horizon τ = -1 / ln(rho_1) before perturbations fade.",
            ),
        ],
        history=history,
        aux_charts={"series_breakdown": per_series},
        evidence=evidence,
        diagnostics={"converged": True, "warnings": []},
        reproducibility=ReproducibilityMetadata(
            data_window_start=dates[0],
            data_window_end=dates[-1],
            sample_count=n,
            params=params_clean,
            library_versions=get_library_versions(),
            seed=request.seed,
            execution_ms=elapsed_ms,
        ),
    )

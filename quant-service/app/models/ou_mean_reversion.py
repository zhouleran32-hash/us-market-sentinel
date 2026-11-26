"""Model 8: Ornstein-Uhlenbeck Mean Reversion Across 5-Year & 20-Year Regimes."""

from __future__ import annotations

import time
from typing import Any

import numpy as np

from app.models.base import (
    align_series_frame,
    build_insufficient_response,
    get_library_versions,
    points_to_series,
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


def fit_ou_discrete(arr: np.ndarray) -> dict[str, float | None]:
    """Fit discrete AR(1) representation of Ornstein-Uhlenbeck dX = theta(mu - X)dt + sigma dW."""
    x = arr[np.isfinite(arr)]
    if len(x) < 60:
        return {
            "mu": None,
            "theta": None,
            "half_life_days": None,
            "sigma_eq": None,
            "z_score": None,
            "stationary": False,
        }
    x0 = x[:-1]
    dx = np.diff(x)
    # dx = a + b * x0 + eps
    design = np.column_stack([np.ones_like(x0), x0])
    coef, _, _, _ = np.linalg.lstsq(design, dx, rcond=None)
    a, b = float(coef[0]), float(coef[1])
    resid = dx - (a + b * x0)
    var_eps = float(np.var(resid, ddof=2)) if len(resid) > 2 else float(np.var(resid))

    phi = 1.0 + b
    if b >= -1e-4 or phi <= 0.05 or phi >= 0.9995:
        mu_f = float(np.mean(x))
        sd_f = max(1e-6, float(np.std(x, ddof=1)))
        return {
            "mu": mu_f,
            "theta": 0.0,
            "half_life_days": 999.0,
            "sigma_eq": sd_f,
            "z_score": (float(x[-1]) - mu_f) / sd_f,
            "stationary": False,
        }

    theta = -float(np.log(phi))
    mu = -a / b
    half_life = float(np.log(2.0) / theta)
    sigma_eq = float(np.sqrt(max(1e-10, var_eps / max(1e-6, 1.0 - phi**2))))
    z_now = (float(x[-1]) - mu) / max(1e-6, sigma_eq)
    return {
        "mu": mu,
        "theta": theta,
        "half_life_days": half_life,
        "sigma_eq": sigma_eq,
        "z_score": z_now,
        "stationary": True,
    }


def _build_conditional_funnel(
    x_now: float, fit: dict[str, float | None], horizon_days: int = 60
) -> list[dict[str, float]]:
    mu = fit.get("mu")
    theta = fit.get("theta")
    sigma_eq = fit.get("sigma_eq")
    if mu is None or theta is None or sigma_eq is None or theta <= 1e-5:
        return []
    out = []
    for h in [0, 5, 10, 20, 30, 45, horizon_days]:
        decay = float(np.exp(-theta * h))
        mean_h = float(mu + (x_now - mu) * decay)
        std_h = float(sigma_eq * np.sqrt(max(0.0, 1.0 - np.exp(-2.0 * theta * h))))
        out.append(
            {
                "day": h,
                "mean": round(mean_h, 3),
                "upper_1s": round(mean_h + std_h, 3),
                "lower_1s": round(mean_h - std_h, 3),
                "upper_2s": round(mean_h + 2.0 * std_h, 3),
                "lower_2s": round(mean_h - 2.0 * std_h, 3),
            }
        )
    return out


def run_ou_mean_reversion(request: ModelRunRequest) -> ModelRunResponse:
    """Run OU AR(1) equilibrium comparisons across 5Y & 20Y windows for key risk gauges."""
    t0 = time.perf_counter()
    forecast_days = int(request.params.get("forecast_days", 60))
    forecast_days = max(20, min(120, forecast_days))
    params_clean = {"forecast_days": forecast_days}

    spx = resolve_spx_series(request.series)
    vix_list = (
        request.series.get("fred:VIXCLS")
        or request.series.get("cboe:VIX")
        or request.series.get("yahoo:^VIX")
        or []
    )
    baa_list = request.series.get("fred:BAA10Y") or []
    t10y2y_list = request.series.get("fred:T10Y2Y") or []
    rsp_s = points_to_series(request.series.get("yahoo:RSP"))
    spy_s = points_to_series(request.series.get("yahoo:SPY"))

    if len(spx) < 300:
        return build_insufficient_response(
            request.model_id,
            f"Need at least 300 observations for Ornstein-Uhlenbeck estimation (found {len(spx)}).",
            params_clean,
            request.seed,
            t0,
            spx.index.tolist(),
        )

    dates = spx.index.tolist()
    spx_prices = spx.to_numpy(dtype="float64")
    aligned = align_series_frame(
        {
            "SPX": request.series.get("yahoo:^GSPC") or request.series.get("yahoo:SPY") or [],
            "VIX": vix_list,
            "BAA": baa_list,
            "CURVE": t10y2y_list,
        },
        ["SPX", "VIX", "BAA", "CURVE"],
        ffill_keys={"VIX", "BAA", "CURVE"},
    )

    series_candidates: list[tuple[str, str, np.ndarray, bool]] = []
    if aligned["VIX"].notna().sum() >= 120:
        series_candidates.append(
            (
                "log_vix",
                "log(VIX)",
                np.log(np.maximum(aligned["VIX"].to_numpy(dtype="float64"), 1.0)),
                True,
            )
        )
    if aligned["BAA"].notna().sum() >= 120:
        series_candidates.append(
            ("baa10y", "BAA10Y Spread (bps)", aligned["BAA"].to_numpy(dtype="float64"), True)
        )
    if aligned["CURVE"].notna().sum() >= 120:
        series_candidates.append(
            ("curve_10y2y", "10Y − 2Y Curve (%)", aligned["CURVE"].to_numpy(dtype="float64"), False)
        )
    if not rsp_s.empty and not spy_s.empty:
        common = rsp_s.index.intersection(spy_s.index)
        if len(common) >= 120:
            ratio_arr = (rsp_s.reindex(common) / np.maximum(spy_s.reindex(common), 1e-6)).to_numpy(
                dtype="float64"
            )
            series_candidates.append(("rsp_spy", "Equal Weight RSP / SPY", ratio_arr, False))

    if not series_candidates:
        return build_insufficient_response(
            request.model_id,
            "No auxiliary VIX, BAA10Y, or yield curve series available for Ornstein-Uhlenbeck fit.",
            params_clean,
            request.seed,
            t0,
            dates,
        )

    w5 = 252 * 5
    w20 = 252 * 20
    comparison_rows: list[dict[str, Any]] = []
    stress_triggered = False
    watch_triggered = False
    max_abs_z = 0.0
    headline_target_label = series_candidates[0][1]
    headline_z = 0.0
    headline_hl = 0.0
    funnel_points: list[dict[str, float]] = []

    for idx_c, (slug, label, arr, is_stress_gauge) in enumerate(series_candidates):
        arr_clean = arr[np.isfinite(arr)]
        fit_5y = fit_ou_discrete(arr_clean[-min(w5, len(arr_clean)) :])
        fit_20y = fit_ou_discrete(arr_clean[-min(w20, len(arr_clean)) :])
        z5 = fit_5y["z_score"] or 0.0
        hl5 = fit_5y["half_life_days"] or 0.0
        z20 = fit_20y["z_score"] or 0.0
        hl20 = fit_20y["half_life_days"] or 0.0
        # Invert yield curve / breadth z-scores when negative deviation represents risk
        risk_z = z5 if is_stress_gauge else -z5
        max_abs_z = max(max_abs_z, abs(z5))
        if abs(z5) > 1.5:
            watch_triggered = True
        if is_stress_gauge and z5 > 2.0 and hl5 > 45.0:
            stress_triggered = True
        cand_funnel = _build_conditional_funnel(
            float(arr_clean[-1]), fit_5y, horizon_days=forecast_days
        )
        if risk_z > headline_z or idx_c == 0:
            headline_z = float(risk_z)
            headline_hl = float(hl5)
            headline_target_label = label
            if cand_funnel:
                funnel_points = cand_funnel
        elif not funnel_points and cand_funnel:
            funnel_points = cand_funnel

        comparison_rows.append(
            {
                "slug": slug,
                "label": label,
                "current": round(float(arr_clean[-1]), 3),
                "mu_5y": round_opt(fit_5y["mu"], 3),
                "half_life_5y_days": round_opt(hl5, 1),
                "z_5y": round_opt(z5, 2),
                "mu_20y": round_opt(fit_20y["mu"], 3),
                "half_life_20y_days": round_opt(hl20, 1),
                "z_20y": round_opt(z20, 2),
            }
        )

    # Causal rolling z-score trajectory for primary stress gauge (log VIX fallback or BAA10Y)
    prim_arr = series_candidates[0][2]
    is_prim_stress = series_candidates[0][3]
    roll_z = np.full(len(dates), np.nan, dtype="float64")
    if len(prim_arr) == len(dates):
        for i in range(252, len(dates)):
            sub = prim_arr[max(0, i - w5 + 1) : i + 1]
            sub = sub[np.isfinite(sub)]
            if len(sub) < 120:
                continue
            m = float(np.mean(sub))
            sd = max(1e-6, float(np.std(sub, ddof=1)))
            z_i = (float(sub[-1]) - m) / sd
            roll_z[i] = z_i if is_prim_stress else -z_i

    min_train = min(504, max(252, len(dates) // 4))

    def signal_at(idx: int) -> float | None:
        val = roll_z[idx]
        return float(val) if np.isfinite(val) else None

    evidence = run_walkforward_evaluation(
        dates=dates,
        spx_prices=spx_prices,
        core_history=request.core_history,
        signal_fn=signal_at,
        min_train_obs=min_train,
        step_days=21,
        seed=request.seed,
    )

    if stress_triggered:
        status = "Stress"
        status_reason = f"{headline_target_label} exceeds +2.0σ equilibrium distance with slow half-life (> 45 trading days)."
    elif watch_triggered or max_abs_z > 1.5:
        status = "Watch"
        status_reason = f"Maximum 5-year Ornstein-Uhlenbeck equilibrium deviation reached {max_abs_z:.2f}σ (> 1.5 Watch cutoff)."
    else:
        status = "Normal"
        status_reason = f"All tracked stress gauges sit within ±1.5σ of their 5-year equilibrium anchors (max |z| = {max_abs_z:.2f})."

    step_plot = max(1, len(dates) // 900)
    history = [
        ChartSeriesPoint(date=dates[i], value=round(float(roll_z[i]), 2))
        for i in range(0, len(dates), step_plot)
        if np.isfinite(roll_z[i])
    ]

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status=status,
        status_reason=status_reason,
        primary_metric_label=f"Peak OU Equilibrium Distance ({headline_target_label})",
        primary_metric_value=round(headline_z, 2),
        primary_metric_unit="σ",
        headline_summary=(
            f"Over trailing 5-year windows, {headline_target_label} stands at {headline_z:+.2f}σ from its Ornstein-Uhlenbeck equilibrium "
            f"with an implied half-life of {round(headline_hl)} trading days."
        ),
        secondary_stats=[
            SecondaryStat(
                label=f"{row['label']} (5Y vs 20Y z)",
                value=f"{row['z_5y']:+.2f}σ / {row['z_20y']:+.2f}σ",
                hint=f"5Y half-life {row['half_life_5y_days']}d vs 20Y half-life {row['half_life_20y_days']}d.",
            )
            for row in comparison_rows[:4]
        ],
        history=history,
        aux_charts={
            "window_comparison": comparison_rows,
            "conditional_funnel": funnel_points,
        },
        evidence=evidence,
        diagnostics={"converged": True, "warnings": []},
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

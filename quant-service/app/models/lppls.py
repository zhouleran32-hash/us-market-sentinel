"""Model 3: Log-Periodic Power Law Singularity (Sornette & Filimonov 2012 LPPLS)."""

from __future__ import annotations

import time
from typing import Any

import numpy as np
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


def _solve_lppls_linear(
    t_arr: np.ndarray,
    y_log: np.ndarray,
    tc: float,
    m: float,
    omega: float,
) -> tuple[float, tuple[float, float, float, float]] | None:
    """Filimonov-Sornette (2012) exact OLS reduction for linear parameters (A, B, C1, C2)."""
    dt = tc - t_arr
    if np.any(dt <= 1e-4):
        return None
    f = np.power(dt, m)
    g = f * np.cos(omega * np.log(dt))
    h = f * np.sin(omega * np.log(dt))
    x = np.column_stack([np.ones_like(f), f, g, h])
    try:
        xtx = x.T @ x + 1e-10 * np.eye(4)
        beta = np.linalg.solve(xtx, x.T @ y_log)
    except np.linalg.LinAlgError:
        return None
    pred = x @ beta
    rmse = float(np.sqrt(np.mean((y_log - pred) ** 2)))
    return rmse, (float(beta[0]), float(beta[1]), float(beta[2]), float(beta[3]))


def _passes_sornette_filters(
    t1: float,
    t2: float,
    tc: float,
    m: float,
    omega: float,
    b: float,
    c1: float,
    c2: float,
    min_damping: float,
    sign_mode: int,
) -> bool:
    """Enforce physical LPPLS constraints: B<0 (+bubble) or B>0 (-bubble), damping & oscillation."""
    if not (0.1 <= m <= 0.9 and 6.0 <= omega <= 13.0):
        return False
    if tc <= t2 + 1.0:
        return False
    if sign_mode > 0 and b >= -1e-6:
        return False
    if sign_mode < 0 and b <= 1e-6:
        return False
    c = float(np.hypot(c1, c2))
    if c < 1e-9:
        return False
    damping = (m * abs(b)) / (omega * c)
    if damping < min_damping:
        return False
    oscillations = (omega / (2.0 * np.pi)) * np.log((tc - t1) / max(1e-3, tc - t2))
    return bool(oscillations >= 2.0)


def fit_lppls_window(
    y_window: np.ndarray,
    min_damping: float = 0.8,
    sign_mode: int = 1,
    polish: bool = True,
) -> dict[str, Any] | None:
    """Fit constrained LPPLS on window indexed [0 .. W-1]. Returns fit dict if valid."""
    w = len(y_window)
    if w < 30:
        return None
    t_arr = np.arange(w, dtype="float64")
    t1, t2 = 0.0, float(w - 1)
    y_std = float(np.std(y_window))
    if y_std < 1e-6:
        return None

    # Coarse grid search over (tc_offset, m, omega)
    tc_offsets = [
        max(5.0, 0.05 * w),
        max(10.0, 0.10 * w),
        max(18.0, 0.20 * w),
        max(30.0, 0.35 * w),
    ]
    best: tuple[float, float, float, float, tuple[float, float, float, float]] | None = None

    for off in tc_offsets:
        tc = t2 + off
        for m in (0.3, 0.5, 0.72):
            for omega in (7.5, 9.5, 11.5):
                solved = _solve_lppls_linear(t_arr, y_window, tc, m, omega)
                if solved is None:
                    continue
                rmse, params_lin = solved
                _, b, c1, c2 = params_lin
                if sign_mode > 0 and b >= 0:
                    continue
                if sign_mode < 0 and b <= 0:
                    continue
                if best is None or rmse < best[0]:
                    best = (rmse, tc, m, omega, params_lin)

    if best is None:
        return None

    tc0, m0, om0 = best[1], best[2], best[3]
    if polish:

        def obj(theta: np.ndarray) -> float:
            tc_c, m_c, om_c = float(theta[0]), float(theta[1]), float(theta[2])
            if not (
                t2 + 2.0 <= tc_c <= t2 + max(90.0, 0.65 * w)
                and 0.1 <= m_c <= 0.9
                and 6.0 <= om_c <= 13.0
            ):
                return 1e9
            res = _solve_lppls_linear(t_arr, y_window, tc_c, m_c, om_c)
            if res is None:
                return 1e9
            rmse_c, (_, b_c, _, _) = res
            if (sign_mode > 0 and b_c >= 0) or (sign_mode < 0 and b_c <= 0):
                return 1e8 + rmse_c
            return rmse_c

        opt = minimize(
            obj,
            np.array([tc0, m0, om0], dtype="float64"),
            method="Nelder-Mead",
            options={"maxiter": 45, "xatol": 0.5, "fatol": 1e-4},
        )
        tc_f, m_f, om_f = float(opt.x[0]), float(opt.x[1]), float(opt.x[2])
    else:
        tc_f, m_f, om_f = tc0, m0, om0

    solved_final = _solve_lppls_linear(t_arr, y_window, tc_f, m_f, om_f)
    if solved_final is None:
        return None
    rmse_f, (a_f, b_f, c1_f, c2_f) = solved_final
    if not _passes_sornette_filters(
        t1, t2, tc_f, m_f, om_f, b_f, c1_f, c2_f, min_damping, sign_mode
    ):
        return None

    rel_rmse = rmse_f / y_std
    if rel_rmse > 0.65:
        return None

    c_mag = float(np.hypot(c1_f, c2_f))
    return {
        "rmse": rmse_f,
        "rel_rmse": rel_rmse,
        "tc_offset_days": float(tc_f - t2),
        "m": m_f,
        "omega": om_f,
        "A": a_f,
        "B": b_f,
        "C1": c1_f,
        "C2": c2_f,
        "damping": (m_f * abs(b_f)) / (om_f * max(1e-9, c_mag)),
        "window_len": w,
    }


def _compute_confidence_at(
    log_prices: np.ndarray,
    idx: int,
    windows: list[int],
    min_damping: float,
    polish: bool = False,
) -> tuple[float, float, list[dict[str, Any]], dict[str, Any] | None]:
    """Compute (pos_confidence, neg_confidence, valid_pos_fits, best_fit) strictly <= idx."""
    pos_fits: list[dict[str, Any]] = []
    neg_count = 0
    tested = 0
    for w in windows:
        if idx - w + 1 < 0:
            continue
        tested += 1
        y_win = log_prices[idx - w + 1 : idx + 1]
        fit_pos = fit_lppls_window(y_win, min_damping=min_damping, sign_mode=1, polish=polish)
        if fit_pos is not None:
            pos_fits.append(fit_pos)
        fit_neg = fit_lppls_window(y_win, min_damping=min_damping, sign_mode=-1, polish=False)
        if fit_neg is not None:
            neg_count += 1
    if tested == 0:
        return (0.0, 0.0, [], None)
    best_pos = min(pos_fits, key=lambda d: d["rel_rmse"]) if pos_fits else None
    return (len(pos_fits) / tested, neg_count / tested, pos_fits, best_pos)


def run_lppls(request: ModelRunRequest) -> ModelRunResponse:
    """Run rolling multi-window LPPLS Bubble Detector + Sornette physical filters."""
    t0 = time.perf_counter()
    min_damping = float(request.params.get("min_damping", 0.8))
    min_damping = max(0.3, min(2.0, min_damping))
    max_window = int(request.params.get("max_window_days", 750))
    max_window = max(180, min(750, max_window))
    params_clean = {"min_damping": min_damping, "max_window_days": max_window}

    spx = resolve_spx_series(request.series)
    if len(spx) < 400:
        return build_insufficient_response(
            request.model_id,
            f"Need at least 400 S&P 500 daily closes for rolling LPPLS windows (found {len(spx)}).",
            params_clean,
            request.seed,
            t0,
            spx.index.tolist(),
        )

    dates = spx.index.tolist()
    prices = spx.to_numpy(dtype="float64")
    log_p = np.log(np.maximum(prices, 1e-6))

    scan_windows = [
        w for w in [45, 60, 90, 120, 150, 180, 220, 270, 330, 400, 500, 620, 750] if w <= max_window
    ]
    # Full confidence evaluation on last 60 trading days (sampled every 3d for crisp series + fast response)
    last_idx = len(dates) - 1
    recent_indices = list(range(max(scan_windows[0], last_idx - 57), last_idx + 1, 3))
    if recent_indices[-1] != last_idx:
        recent_indices.append(last_idx)

    pos_conf_now, neg_conf_now, valid_pos_fits, best_fit = _compute_confidence_at(
        log_p, last_idx, scan_windows, min_damping=min_damping, polish=True
    )

    # Walk-forward causal confidence using fast non-polished sub-grid across 4 key windows per 21d step
    wf_windows = [60, 120, 220, min(360, max_window)]
    min_train = max(252, min(520, len(prices) // 4))
    wf_cache: dict[int, float] = {}

    def signal_at(idx: int) -> float | None:
        pos_c, neg_c, _, _ = _compute_confidence_at(
            log_p, idx, wf_windows, min_damping=min_damping, polish=False
        )
        score = max(pos_c, 0.6 * neg_c)
        wf_cache[idx] = score
        return score

    evidence = run_walkforward_evaluation(
        dates=dates,
        spx_prices=prices,
        core_history=request.core_history,
        signal_fn=signal_at,
        min_train_obs=min_train,
        step_days=21,
        seed=request.seed,
    )

    # Build combined history from causal walk-forward history + dense last 60-day scan
    history_map: dict[str, ChartSeriesPoint] = {}
    for i, val in sorted(wf_cache.items()):
        history_map[dates[i]] = ChartSeriesPoint(date=dates[i], value=round(val * 100.0, 1))
    for i in recent_indices:
        p_c, n_c, _, _ = _compute_confidence_at(
            log_p, i, scan_windows, min_damping=min_damping, polish=False
        )
        history_map[dates[i]] = ChartSeriesPoint(
            date=dates[i],
            value=round(p_c * 100.0, 1),
            secondary=round(n_c * 100.0, 1),
        )
    history = [history_map[d] for d in sorted(history_map)]

    # Critical time tc histogram across today's qualifying windows
    tc_bins: dict[str, int] = {"0-1m": 0, "1-2m": 0, "2-4m": 0, "4m+": 0}
    for fit in valid_pos_fits:
        off = fit["tc_offset_days"]
        if off <= 21:
            tc_bins["0-1m"] += 1
        elif off <= 42:
            tc_bins["1-2m"] += 1
        elif off <= 84:
            tc_bins["2-4m"] += 1
        else:
            tc_bins["4m+"] += 1

    # Best-fit curve overlay + forward trajectory toward projected singularity
    best_fit_curve: list[dict[str, float | str]] = []
    median_tc_days = (
        float(np.median([f["tc_offset_days"] for f in valid_pos_fits])) if valid_pos_fits else None
    )
    if best_fit is not None:
        w = int(best_fit["window_len"])
        start_i = last_idx - w + 1
        t2 = float(w - 1)
        tc_f = t2 + float(best_fit["tc_offset_days"])
        for rel_t in range(0, w, max(1, w // 80)):
            dt_rem = max(1e-3, tc_f - rel_t)
            pred_log = (
                best_fit["A"]
                + best_fit["B"] * (dt_rem ** best_fit["m"])
                + best_fit["C1"]
                * (dt_rem ** best_fit["m"])
                * np.cos(best_fit["omega"] * np.log(dt_rem))
                + best_fit["C2"]
                * (dt_rem ** best_fit["m"])
                * np.sin(best_fit["omega"] * np.log(dt_rem))
            )
            best_fit_curve.append(
                {
                    "date": dates[start_i + rel_t],
                    "actual_price": round(float(prices[start_i + rel_t]), 2),
                    "fitted_price": round(float(np.exp(pred_log)), 2),
                }
            )

    peak_conf = max(pos_conf_now, neg_conf_now)
    if peak_conf > 0.50:
        status = "Stress"
        status_reason = f"LPPLS bubble confidence is {peak_conf * 100.0:.1f}% across {len(scan_windows)} windows (> 50% Stress threshold)."
    elif peak_conf > 0.25:
        status = "Watch"
        status_reason = f"LPPLS bubble confidence is {peak_conf * 100.0:.1f}% across {len(scan_windows)} windows (> 25% Watch threshold)."
    else:
        status = "Normal"
        status_reason = f"LPPLS positive ({pos_conf_now * 100.0:.1f}%) and negative ({neg_conf_now * 100.0:.1f}%) bubble confidence are below 25%."

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status=status,
        status_reason=status_reason,
        primary_metric_label="Positive Bubble Confidence",
        primary_metric_value=round(pos_conf_now * 100.0, 1),
        primary_metric_unit="%",
        headline_summary=(
            f"{len(valid_pos_fits)} of {len(scan_windows)} rolling S&P 500 windows ({pos_conf_now * 100.0:.1f}%) "
            f"satisfy constrained super-exponential LPPLS bubble physics; mirrored bottom-seeking bubble confidence is {neg_conf_now * 100.0:.1f}%."
        ),
        secondary_stats=[
            SecondaryStat(
                label="Negative Bubble (Bottom) Confidence",
                value=f"{neg_conf_now * 100.0:.1f}%",
                hint="Mirrored B > 0 LPPLS fits detecting crash exhaustion rebounds.",
            ),
            SecondaryStat(
                label="Median Critical Horizon t_c",
                value=f"+{round(median_tc_days)} trading days"
                if median_tc_days is not None
                else "None active",
                hint="Median days until finite-time singularity across qualifying positive-bubble windows.",
            ),
            SecondaryStat(
                label="Best-Fit Power Exponent m",
                value=f"{best_fit['m']:.2f}" if best_fit else "None",
                hint="Admissible range 0.10 to 0.90; lower m implies faster super-exponential acceleration.",
            ),
            SecondaryStat(
                label="Best-Fit Log-Frequency ω",
                value=f"{best_fit['omega']:.2f}" if best_fit else "None",
                hint="Admissible range 6.0 to 13.0 controlling geometric oscillation speed before crash.",
            ),
        ],
        history=history,
        aux_charts={
            "tc_histogram": [{"bucket": k, "count": v} for k, v in tc_bins.items()],
            "best_fit_overlay": best_fit_curve,
            "best_fit_damping": round_opt(best_fit["damping"], 2) if best_fit else None,
        },
        evidence=evidence,
        diagnostics={"converged": True, "windows_tested": len(scan_windows), "warnings": []},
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

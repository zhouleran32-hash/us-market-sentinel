"""Model 9: Hurst Exponent via Detrended Fluctuation Analysis (DFA-1)."""

from __future__ import annotations

import time

import numpy as np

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

DFA_BOXES = [8, 12, 16, 24, 32, 48, 64, 96, 125]


def compute_dfa1(
    series: np.ndarray, boxes: list[int] | None = None
) -> tuple[float, list[int], list[float]]:
    """Compute DFA-1 exponent alpha and box fluctuation sizes F(n)."""
    used_boxes = boxes or [b for b in DFA_BOXES if b <= len(series) // 4]
    if len(used_boxes) < 4:
        return (0.5, [], [])
    profile = np.cumsum(series - np.mean(series))
    flucts: list[float] = []
    valid_boxes: list[int] = []
    for n in used_boxes:
        k = len(profile) // n
        if k < 2:
            continue
        trimmed = profile[: k * n].reshape(k, n)
        x = np.arange(n, dtype="float64")
        x_mean = 0.5 * (n - 1)
        x_centered = x - x_mean
        x_ss = float(np.sum(x_centered**2))
        y_mean = np.mean(trimmed, axis=1, keepdims=True)
        slopes = np.sum((trimmed - y_mean) * x_centered, axis=1, keepdims=True) / x_ss
        trends = y_mean + slopes * x_centered
        rms = np.sqrt(np.mean((trimmed - trends) ** 2, axis=1))
        f_n = float(np.sqrt(np.mean(rms**2)))
        if f_n > 1e-12:
            flucts.append(f_n)
            valid_boxes.append(n)
    if len(valid_boxes) < 4:
        return (0.5, [], [])
    log_n = np.log(np.array(valid_boxes, dtype="float64"))
    log_f = np.log(np.array(flucts, dtype="float64"))
    slope, _ = np.polyfit(log_n, log_f, deg=1)
    return (float(slope), valid_boxes, flucts)


def run_hurst_dfa(request: ModelRunRequest) -> ModelRunResponse:
    """Run rolling 500d DFA-1 Hurst exponent on SPX returns & |returns| with surrogate CI bands."""
    t0 = time.perf_counter()
    window_days = int(request.params.get("window_days", 500))
    window_days = max(220, min(750, window_days))
    n_surrogates = int(request.params.get("surrogates", 25))
    n_surrogates = max(10, min(60, n_surrogates))
    params_clean = {"window_days": window_days, "surrogates": n_surrogates}

    spx = resolve_spx_series(request.series)
    if len(spx) < window_days + 80:
        return build_insufficient_response(
            request.model_id,
            f"Need at least {window_days + 80} daily closes for DFA-1 scaling analysis (found {len(spx)}).",
            params_clean,
            request.seed,
            t0,
            spx.index.tolist(),
        )

    dates = spx.index.tolist()
    prices = spx.to_numpy(dtype="float64")
    log_ret = np.diff(np.log(np.maximum(prices, 1e-6)))
    abs_ret = np.abs(log_ret)
    ret_dates = dates[1:]
    n = len(log_ret)

    # Compute rolling causal DFA-1 sampled every 5 trading days for crisp historical speed
    alpha_ret = np.full(n, np.nan, dtype="float64")
    alpha_abs = np.full(n, np.nan, dtype="float64")
    for i in range(window_days - 1, n):
        if i % 5 != 0 and i != n - 1:
            alpha_ret[i] = alpha_ret[i - 1]
            alpha_abs[i] = alpha_abs[i - 1]
            continue
        w_r = log_ret[i - window_days + 1 : i + 1]
        w_a = abs_ret[i - window_days + 1 : i + 1]
        a_r, _, _ = compute_dfa1(w_r)
        a_a, _, _ = compute_dfa1(w_a)
        alpha_ret[i] = a_r
        alpha_abs[i] = a_a

    # Latest box scaling + shuffled surrogate null distribution (5th-95th pct bands)
    latest_w_r = log_ret[-window_days:]
    latest_w_a = abs_ret[-window_days:]
    alpha_ret_now, boxes_r, flucts_r = compute_dfa1(latest_w_r)
    alpha_abs_now, _, flucts_a = compute_dfa1(latest_w_a)

    rng = np.random.default_rng(request.seed)
    surr_ret_alphas: list[float] = []
    surr_abs_alphas: list[float] = []
    for _ in range(n_surrogates):
        shuf_r = rng.permutation(latest_w_r)
        shuf_a = rng.permutation(latest_w_a)
        sr, _, _ = compute_dfa1(shuf_r, boxes=boxes_r)
        sa, _, _ = compute_dfa1(shuf_a, boxes=boxes_r)
        surr_ret_alphas.append(sr)
        surr_abs_alphas.append(sa)

    ret_band_low, ret_band_high = np.percentile(surr_ret_alphas, [5.0, 95.0])
    abs_band_low, abs_band_high = np.percentile(surr_abs_alphas, [5.0, 95.0])

    # Run walk-forward evaluation cleanly using causal volatility persistence alpha_abs (SPEC 2.19)
    min_train = min(max(window_days + 20, 504), max(252, n // 4))

    def signal_at(idx: int) -> float | None:
        pos = max(0, idx - 1)
        val = alpha_abs[pos]
        return float(val) if np.isfinite(val) else None

    evidence = run_walkforward_evaluation(
        dates=dates,
        spx_prices=prices,
        core_history=request.core_history,
        signal_fn=signal_at,
        min_train_obs=min_train,
        step_days=21,
        seed=request.seed,
    )

    ret_outside_null = bool(alpha_ret_now < ret_band_low or alpha_ret_now > ret_band_high)
    abs_outside_null = bool(alpha_abs_now > abs_band_high)
    regime_desc = (
        "persistent volatility clustering above random-walk null"
        if abs_outside_null
        else "volatility clustering consistent with baseline noise"
    )

    scaling_curve = [
        {
            "box_days": int(boxes_r[k]),
            "fluct_returns": round(float(flucts_r[k]), 5),
            "fluct_abs_returns": round(float(flucts_a[k]), 5) if k < len(flucts_a) else None,
        }
        for k in range(len(boxes_r))
    ]

    step_plot = max(1, n // 900)
    history = [
        ChartSeriesPoint(
            date=ret_dates[i],
            value=round(float(alpha_ret[i]), 3),
            secondary=round(float(alpha_abs[i]), 3),
            lower=round(float(ret_band_low), 3),
            upper=round(float(ret_band_high), 3),
        )
        for i in range(0, n, step_plot)
        if np.isfinite(alpha_ret[i])
    ]

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status="Informational",
        status_reason="Hurst/DFA is always marked Informational (lens only, never fires a Stress alarm).",
        primary_metric_label="DFA Exponent (Returns α / |Returns| α)",
        primary_metric_value=round(alpha_ret_now, 3),
        primary_metric_unit="α",
        headline_summary=(
            f"Rolling {window_days}-day DFA exponent stands at α={alpha_ret_now:.3f} for returns (surrogate 90% null {ret_band_low:.3f}–{ret_band_high:.3f}) "
            f"and α={alpha_abs_now:.3f} for |returns|, showing {regime_desc}."
        ),
        secondary_stats=[
            SecondaryStat(
                label="Returns DFA Exponent α",
                value=f"{alpha_ret_now:.3f}",
                hint="Near 0.50 = random walk; above 0.55 = trend persistence; below 0.45 = mean reversion.",
            ),
            SecondaryStat(
                label="|Returns| Volatility Clustering α",
                value=f"{alpha_abs_now:.3f}",
                hint=f"Shuffled surrogate 5th–95th band: {abs_band_low:.3f} to {abs_band_high:.3f}.",
            ),
            SecondaryStat(
                label="Shuffled Null Band (Returns)",
                value=f"{ret_band_low:.3f} – {ret_band_high:.3f}",
                hint="Observed return exponent is outside shuffled noise band."
                if ret_outside_null
                else "Within random-walk noise band.",
            ),
        ],
        history=history,
        aux_charts={
            "scaling_curve": scaling_curve,
            "surrogate_bands": {
                "returns_5pct": round_opt(ret_band_low, 3),
                "returns_95pct": round_opt(ret_band_high, 3),
                "abs_5pct": round_opt(abs_band_low, 3),
                "abs_95pct": round_opt(abs_band_high, 3),
            },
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

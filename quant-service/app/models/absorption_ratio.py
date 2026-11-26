"""Model 5: Absorption Ratio & Marchenko-Pastur Eigenvalues (Kritzman et al. 2011)."""

from __future__ import annotations

import time

import numpy as np
import pandas as pd

from app.models.base import (
    build_insufficient_response,
    get_library_versions,
    points_to_series,
    resolve_spx_series,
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

SECTOR_TICKERS = [
    ("yahoo:XLK", "Technology"),
    ("yahoo:XLF", "Financials"),
    ("yahoo:XLE", "Energy"),
    ("yahoo:XLV", "Health Care"),
    ("yahoo:XLY", "Consumer Discretionary"),
    ("yahoo:XLP", "Consumer Staples"),
    ("yahoo:XLI", "Industrials"),
    ("yahoo:XLB", "Materials"),
    ("yahoo:XLU", "Utilities"),
    ("yahoo:XLRE", "Real Estate"),
    ("yahoo:XLC", "Communication Services"),
]


def run_absorption_ratio(request: ModelRunRequest) -> ModelRunResponse:
    """Compute rolling 500d sector ETF Absorption Ratio, standardized shift, and MP bounds."""
    t0 = time.perf_counter()
    window_days = int(request.params.get("window_days", 500))
    window_days = max(120, min(750, window_days))
    top_k = int(request.params.get("top_eigenvectors", 2))
    top_k = max(1, min(4, top_k))
    params_clean = {"window_days": window_days, "top_eigenvectors": top_k}

    spx = resolve_spx_series(request.series)
    if spx.empty:
        return build_insufficient_response(
            request.model_id,
            "S&P 500 series missing for date alignment.",
            params_clean,
            request.seed,
            t0,
        )

    sector_cols: dict[str, pd.Series] = {}
    for sid, _ in SECTOR_TICKERS:
        s = points_to_series(request.series.get(sid))
        if not s.empty:
            sector_cols[sid.replace("yahoo:", "")] = s

    if len(sector_cols) < 6:
        return build_insufficient_response(
            request.model_id,
            f"Need at least 6 SPDR sector ETFs populated to compute Absorption Ratio (found {len(sector_cols)}).",
            params_clean,
            request.seed,
            t0,
        )

    price_df = pd.DataFrame(sector_cols).sort_index()
    # Keep dates present in S&P 500 so walk-forward dates match cleanly
    ret_df = np.log(price_df / price_df.shift(1)).dropna(how="all")
    # Adapt effective window cleanly if live sector ETF history is slightly shorter than 500 days
    eff_window = (
        min(window_days, max(90, len(ret_df) - 65))
        if len(ret_df) < window_days + 70
        else window_days
    )
    if len(ret_df) < eff_window + 30:
        return build_insufficient_response(
            request.model_id,
            f"Need at least {eff_window + 30} daily return rows across sector ETFs (found {len(ret_df)}).",
            params_clean,
            request.seed,
            t0,
            ret_df.index.tolist(),
        )

    dates = ret_df.index.tolist()
    n = len(dates)
    ar_series = np.full(n, np.nan, dtype="float64")
    active_n_series = np.full(n, np.nan, dtype="float64")
    last_evals: np.ndarray | None = None
    last_top_vec: np.ndarray | None = None
    last_tickers: list[str] = []

    for i in range(eff_window - 1, n):
        sub = ret_df.iloc[i - eff_window + 1 : i + 1]
        # Require at least 85% non-NaN coverage in this rolling window (handles pre-2018 XLC/XLRE gracefully)
        valid_cols = [c for c in sub.columns if sub[c].notna().sum() >= int(0.85 * eff_window)]
        if len(valid_cols) < 6:
            continue
        mat = sub[valid_cols].dropna(how="any")
        if len(mat) < max(60, eff_window // 2):
            continue
        corr = mat.corr().to_numpy(dtype="float64")
        corr = np.nan_to_num(corr, nan=0.0)
        np.fill_diagonal(corr, 1.0)
        evals, evecs = np.linalg.eigh(corr)
        order = np.argsort(evals)[::-1]
        evals = evals[order]
        evecs = evecs[:, order]
        n_active = len(valid_cols)
        ar = float(np.sum(evals[: min(top_k, n_active)]) / max(1.0, float(np.sum(evals))))
        ar_series[i] = ar
        active_n_series[i] = float(n_active)
        if i == n - 1:
            last_evals = evals
            v1 = evecs[:, 0]
            if float(np.sum(v1)) < 0:
                v1 = -v1
            last_top_vec = v1
            last_tickers = valid_cols

    ar_pd = pd.Series(ar_series, index=dates)
    ar_15d = ar_pd.rolling(15, min_periods=5).mean()
    std_win = min(252, max(30, n - eff_window))
    ar_1y_mean = ar_pd.rolling(std_win, min_periods=20).mean()
    ar_1y_std = ar_pd.rolling(std_win, min_periods=20).std()
    delta_ar = ((ar_15d - ar_1y_mean) / ar_1y_std.replace(0.0, np.nan)).to_numpy(dtype="float64")

    if not np.isfinite(ar_series[-1]) or last_evals is None:
        return build_insufficient_response(
            request.model_id,
            "Unable to compute valid eigenvalue spectrum on latest sector window.",
            params_clean,
            request.seed,
            t0,
            dates,
        )

    # Align SPX strictly onto sector dates for causal walk-forward test
    spx_on_dates = spx.reindex(dates, method="ffill").to_numpy(dtype="float64")
    min_train = min(max(eff_window + 30, 252), max(100, n - 80))

    def signal_at(idx: int) -> float | None:
        val = delta_ar[idx]
        return float(val) if np.isfinite(val) else None

    evidence = run_walkforward_evaluation(
        dates=dates,
        spx_prices=spx_on_dates,
        core_history=request.core_history,
        signal_fn=signal_at,
        min_train_obs=min_train,
        step_days=21,
        seed=request.seed,
    )

    delta_now = float(delta_ar[-1]) if np.isfinite(delta_ar[-1]) else 0.0
    ar_now_pct = float(ar_series[-1]) * 100.0
    n_act = int(active_n_series[-1])
    q_ratio = n_act / float(eff_window)
    mp_min = float((1.0 - np.sqrt(q_ratio)) ** 2)
    mp_max = float((1.0 + np.sqrt(q_ratio)) ** 2)
    n_above_mp = int(np.sum(last_evals > mp_max))

    if delta_now > 1.0:
        status = "Stress"
        status_reason = f"Standardized Absorption Ratio shift ΔAR = {delta_now:+.2f}σ (> +1.0 Stress threshold), signaling tightly coupled fragility."
    elif delta_now > 0.5:
        status = "Watch"
        status_reason = (
            f"Standardized Absorption Ratio shift ΔAR = {delta_now:+.2f}σ (> +0.5 Watch threshold)."
        )
    else:
        status = "Normal"
        status_reason = f"Standardized Absorption Ratio shift ΔAR = {delta_now:+.2f}σ (within Normal diversification range)."

    label_map = {sid.replace("yahoo:", ""): name for sid, name in SECTOR_TICKERS}
    loadings_chart = []
    if last_top_vec is not None:
        for tick, w_val in zip(last_tickers, last_top_vec, strict=True):
            loadings_chart.append(
                {
                    "ticker": tick,
                    "name": label_map.get(tick, tick),
                    "loading": round(float(w_val), 3),
                }
            )
        loadings_chart.sort(key=lambda r: abs(float(r["loading"])), reverse=True)

    spectrum_chart = [
        {
            "rank": idx + 1,
            "eigenvalue": round(float(val), 3),
            "outside_mp_noise": bool(val > mp_max),
            "mp_upper": round(mp_max, 3),
            "mp_lower": round(mp_min, 3),
        }
        for idx, val in enumerate(last_evals)
    ]

    step_plot = max(1, n // 900)
    history = [
        ChartSeriesPoint(
            date=dates[i],
            value=round(float(delta_ar[i]), 2),
            secondary=round(float(ar_series[i]) * 100.0, 2),
        )
        for i in range(0, n, step_plot)
        if np.isfinite(delta_ar[i]) and np.isfinite(ar_series[i])
    ]

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status=status,
        status_reason=status_reason,
        primary_metric_label="Standardized Shift ΔAR",
        primary_metric_value=round(delta_now, 2),
        primary_metric_unit="σ",
        headline_summary=(
            f"The top {top_k} sector eigenvectors absorb {ar_now_pct:.1f}% of variance across {n_act} US sectors "
            f"(ΔAR = {delta_now:+.2f}σ vs 1-year mean; {n_above_mp} eigenvalues exceed the Marchenko-Pastur noise bound {mp_max:.2f})."
        ),
        secondary_stats=[
            SecondaryStat(
                label=f"Absorption Ratio (k={top_k})",
                value=f"{ar_now_pct:.1f}%",
                hint="Share of total cross-sector correlation variance explained by top eigenvectors.",
            ),
            SecondaryStat(
                label="Marchenko-Pastur Upper Bound λ+",
                value=f"{mp_max:.2f}",
                hint=f"Random-matrix noise cutoff (1 + √(N/T))² for N={n_act} sectors, T={eff_window} days.",
            ),
            SecondaryStat(
                label="True Signal Modes > λ+",
                value=f"{n_above_mp} of {n_act}",
                hint="Eigenvalues rising cleanly above random Wishart bulk.",
            ),
            SecondaryStat(
                label="Top Eigenvalue Variance Share",
                value=f"{float(last_evals[0] / np.sum(last_evals)) * 100.0:.1f}%",
                hint="Single dominant market-wide systemic factor share.",
            ),
        ],
        history=history,
        aux_charts={
            "eigenvalue_spectrum": spectrum_chart,
            "sector_loadings": loadings_chart,
            "mp_upper": round(mp_max, 3),
            "mp_lower": round(mp_min, 3),
            "effective_window_days": eff_window,
        },
        evidence=evidence,
        diagnostics={"converged": True, "active_sectors": n_act, "warnings": []},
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

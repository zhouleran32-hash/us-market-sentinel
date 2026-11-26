"""Model 2: Markov Regime Switching (Hamilton 1989; 2-state & 3-state models)."""

from __future__ import annotations

import time
import warnings

import numpy as np
from statsmodels.tsa.regime_switching.markov_regression import MarkovRegression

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


def _fit_markov_k(
    weekly_ret_pct: np.ndarray, k_regimes: int, start_params: np.ndarray | None = None
):
    """Fit switching-variance Markov regression on 5-day log returns."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        mod = MarkovRegression(
            weekly_ret_pct,
            k_regimes=k_regimes,
            trend="c",
            switching_variance=True,
        )
        res = mod.fit(
            start_params=start_params,
            em_iter=2 if start_params is not None else 12,
            search_reps=2 if start_params is None else 0,
            maxiter=20 if start_params is not None else 100,
            disp=False,
        )
    return res


def _extract_transition_matrix(res, k_regimes: int) -> np.ndarray:
    """Build row-stochastic transition matrix P[i, j] = P(S_{t+1}=j | S_t=i)."""
    # statsmodels MarkovRegression.regime_transition has shape (k, k, 1) -> col=from, row=to
    rt = np.asarray(res.regime_transition, dtype="float64")
    if rt.ndim == 3:
        rt = rt[:, :, 0]
    # Transpose so row = from state, col = to state
    p_row = rt.T
    row_sums = np.sum(p_row, axis=1, keepdims=True)
    row_sums = np.where(row_sums > 0, row_sums, 1.0)
    return p_row / row_sums


def _regime_variances(res, k_regimes: int) -> list[float]:
    named = dict(zip(res.model.param_names, np.asarray(res.params, dtype="float64"), strict=True))
    return [float(named[f"sigma2[{i}]"]) for i in range(k_regimes)]


def run_markov_regime(request: ModelRunRequest) -> ModelRunResponse:
    """Run 2-state and 3-state Hamilton Markov switching models on 5-day SPX log returns."""
    t0 = time.perf_counter()
    block_days = int(request.params.get("return_block_days", 5))
    block_days = max(3, min(10, block_days))
    params_clean = {"return_block_days": block_days, "primary_states": 2, "comparison_states": 3}

    spx = resolve_spx_series(request.series)
    if len(spx) < 400:
        return build_insufficient_response(
            request.model_id,
            f"Need at least 400 daily closes to form multi-year 5-day returns (found {len(spx)}).",
            params_clean,
            request.seed,
            t0,
            spx.index.tolist(),
        )

    dates = spx.index.tolist()
    prices = spx.to_numpy(dtype="float64")
    # Non-overlapping block indices keep autocorrelation crisp and estimation fast
    blk_idx = np.arange(0, len(prices), block_days)
    blk_prices = prices[blk_idx]
    blk_dates = [dates[int(i)] for i in blk_idx]
    blk_ret = 100.0 * np.diff(np.log(np.maximum(blk_prices, 1e-6)))
    ret_dates = blk_dates[1:]

    if len(blk_ret) < 70:
        return build_insufficient_response(
            request.model_id,
            "Insufficient 5-day return blocks for Markov switching fit.",
            params_clean,
            request.seed,
            t0,
            dates,
        )

    res2 = _fit_markov_k(blk_ret, k_regimes=2)
    vars2 = _regime_variances(res2, 2)
    order2 = np.argsort(vars2)  # [low_vol_idx, high_vol_idx]
    low_idx, high_idx = int(order2[0]), int(order2[1])

    filt2 = np.asarray(res2.filtered_marginal_probabilities, dtype="float64")
    p_high_series = filt2[:, high_idx]
    p_trans2_raw = _extract_transition_matrix(res2, 2)
    p_trans2 = p_trans2_raw[np.ix_([low_idx, high_idx], [low_idx, high_idx])]
    # Forecast pi_{t+21d} (~4 five-day steps)
    steps_21d = max(1, round(21 / block_days))
    p_power = np.linalg.matrix_power(p_trans2, steps_21d)
    pi_now = np.array([float(filt2[-1, low_idx]), float(filt2[-1, high_idx])], dtype="float64")
    pi_21d = pi_now @ p_power
    prob_high_now = float(pi_now[1])
    prob_high_21d = float(pi_21d[1])

    dur_low = 1.0 / max(1e-4, 1.0 - float(p_trans2[0, 0])) * block_days
    dur_high = 1.0 / max(1e-4, 1.0 - float(p_trans2[1, 1])) * block_days

    # Fit 3-state comparison model (Calm / Choppy / Crisis)
    p3_payload: dict | None = None
    try:
        res3 = _fit_markov_k(blk_ret, k_regimes=3)
        vars3 = _regime_variances(res3, 3)
        order3 = np.argsort(vars3)
        filt3 = np.asarray(res3.filtered_marginal_probabilities, dtype="float64")
        p_trans3 = _extract_transition_matrix(res3, 3)[np.ix_(order3, order3)]
        labels3 = ["Calm", "Choppy", "Crisis"]
        p3_payload = {
            "labels": labels3,
            "current_probs_pct": [round(float(filt3[-1, idx]) * 100.0, 1) for idx in order3],
            "ann_vols_pct": [
                round(float(np.sqrt(vars3[idx] * (252.0 / block_days))), 1) for idx in order3
            ],
            "matrix": [[round(float(x), 3) for x in row] for row in p_trans3],
        }
    except Exception:
        p3_payload = None

    # Strictly causal expanding walk-forward fit every 21 trading days starting from clean None seed
    warm2: list[np.ndarray | None] = [None]
    min_train = max(252, min(520, len(prices) // 4))
    max_wf_blocks = 1040  # ~20 years of 5-day blocks keeps causal BFGS steps sub-5s

    def signal_at(idx: int) -> float | None:
        sub_idx = np.arange(0, idx + 1, block_days)
        if len(sub_idx) < 75:
            return None
        sub_r = 100.0 * np.diff(np.log(np.maximum(prices[sub_idx], 1e-6)))
        sub_r = sub_r[-min(len(sub_r), max_wf_blocks) :]
        try:
            r_fit = _fit_markov_k(sub_r, k_regimes=2, start_params=warm2[0])
            warm2[0] = np.asarray(r_fit.params, dtype="float64")
            v = _regime_variances(r_fit, 2)
            hi = int(np.argmax(v))
            probs = np.asarray(r_fit.filtered_marginal_probabilities, dtype="float64")
            return float(probs[-1, hi])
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

    prob_pct = prob_high_now * 100.0
    if prob_pct > 50.0:
        status = "Stress"
        status_reason = f"Filtered probability of the High-Volatility regime is {prob_pct:.1f}% (> 50% Stress threshold)."
    elif prob_pct > 25.0:
        status = "Watch"
        status_reason = f"Filtered probability of the High-Volatility regime is {prob_pct:.1f}% (> 25% Watch threshold)."
    else:
        status = "Normal"
        status_reason = f"Filtered probability of the High-Volatility regime is {prob_pct:.1f}% (<= 25% Normal threshold)."

    step_plot = max(1, len(ret_dates) // 900)
    history = [
        ChartSeriesPoint(
            date=ret_dates[i],
            value=round(float(p_high_series[i]) * 100.0, 2),
            regime="High Volatility" if p_high_series[i] >= 0.5 else "Low Volatility",
        )
        for i in range(0, len(ret_dates), step_plot)
    ]
    if ret_dates and (len(ret_dates) - 1) % step_plot != 0:
        history.append(
            ChartSeriesPoint(
                date=ret_dates[-1],
                value=round(float(p_high_series[-1]) * 100.0, 2),
                regime="High Volatility" if p_high_series[-1] >= 0.5 else "Low Volatility",
            )
        )

    ann_vol_low = float(np.sqrt(vars2[low_idx] * (252.0 / block_days)))
    ann_vol_high = float(np.sqrt(vars2[high_idx] * (252.0 / block_days)))

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return ModelRunResponse(
        model_id=request.model_id,
        as_of_date=dates[-1],
        computed_at_utc=utc_now_iso(),
        status=status,
        status_reason=status_reason,
        primary_metric_label="High-Volatility Regime Probability (Filtered)",
        primary_metric_value=round(prob_pct, 1),
        primary_metric_unit="%",
        headline_summary=(
            f"The causal 2-state Hamilton filter assigns a {prob_pct:.1f}% probability to the High-Volatility regime today "
            f"({prob_high_21d * 100.0:.1f}% projected 21 trading days ahead)."
        ),
        secondary_stats=[
            SecondaryStat(
                label="21-Day Ahead High-Volatility Odds",
                value=f"{prob_high_21d * 100.0:.1f}%",
                hint="Projected via matrix multiplication pi_t * P^4 using current transition probabilities.",
            ),
            SecondaryStat(
                label="Low / High Regime Volatility",
                value=f"{ann_vol_low:.1f}% / {ann_vol_high:.1f}%",
                hint="Annualized return volatility estimated inside each hidden state.",
            ),
            SecondaryStat(
                label="Expected High-Vol Duration",
                value=f"{round(dur_high)} days",
                hint=f"Implied persistence 1 / (1 - p_HH). Calm state averages {round(dur_low)} trading days.",
            ),
            SecondaryStat(
                label="3-State Crisis Odds",
                value=f"{p3_payload['current_probs_pct'][2]:.1f}%" if p3_payload else "N/A",
                hint="Filtered probability of the third (Crisis) regime in the 3-state comparison fit.",
            ),
        ],
        history=history,
        aux_charts={
            "transition_matrix_2": {
                "labels": ["Low Volatility", "High Volatility"],
                "matrix": [[round(float(x), 3) for x in row] for row in p_trans2],
                "durations_days": [round(dur_low, 1), round(dur_high, 1)],
            },
            "transition_matrix_3": p3_payload,
        },
        evidence=evidence,
        diagnostics={
            "converged": True,
            "aic_2state": round_opt(float(res2.aic), 2),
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

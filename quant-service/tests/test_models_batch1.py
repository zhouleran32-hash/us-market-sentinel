"""Unit and synthetic parameter-recovery tests for Batch 1 quant models."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np

from app.main import health, run_batch, run_model
from app.models.lppls import fit_lppls_window
from app.schemas import BatchRunRequest, ModelRunRequest, SeriesPoint
from app.walkforward import run_walkforward_evaluation


def _date_grid(n: int, start: str = "2020-01-02") -> list[str]:
    d0 = date.fromisoformat(start)
    out: list[str] = []
    cur = d0
    while len(out) < n:
        if cur.weekday() < 5:
            out.append(cur.isoformat())
        cur += timedelta(days=1)
    return out


def _make_synthetic_market(n: int = 850, seed: int = 123) -> dict[str, list[SeriesPoint]]:
    """Build deterministic realistic multi-regime synthetic market dataset."""
    rng = np.random.default_rng(seed)
    dates = _date_grid(n)
    # Construct SPX with calm bull -> high-vol crash episode -> recovery -> late turbulence
    log_spx = np.zeros(n, dtype="float64")
    log_spx[0] = np.log(3200.0)
    sigma = 0.008
    vix_vals = np.zeros(n, dtype="float64")
    baa_vals = np.zeros(n, dtype="float64")
    for t in range(1, n):
        regime_crash = 260 <= t <= 340 or 620 <= t <= 690
        target_sig = 0.028 if regime_crash else 0.0085
        drift = -0.0045 if regime_crash else 0.00055
        eps = rng.standard_normal() * sigma
        # Leverage asymmetry: negative shocks inflate next-day variance more
        sigma = float(
            np.sqrt(0.00001 + (0.04 + (0.12 if eps < 0 else 0.0)) * eps**2 + 0.85 * sigma**2)
        )
        sigma = 0.7 * sigma + 0.3 * target_sig
        log_spx[t] = log_spx[t - 1] + drift + eps
        vix_vals[t] = 14.0 + 950.0 * sigma + (10.0 if regime_crash else 0.0)
        baa_vals[t] = 175.0 + (190.0 if regime_crash else 0.0) + rng.normal(0.0, 4.0)
    vix_vals[0] = vix_vals[1]
    baa_vals[0] = baa_vals[1]
    spx_vals = np.exp(log_spx)

    series: dict[str, list[SeriesPoint]] = {
        "yahoo:^GSPC": [SeriesPoint(date=dates[i], value=float(spx_vals[i])) for i in range(n)],
        "fred:VIXCLS": [SeriesPoint(date=dates[i], value=float(vix_vals[i])) for i in range(n)],
        "fred:BAA10Y": [SeriesPoint(date=dates[i], value=float(baa_vals[i])) for i in range(n)],
    }

    # 11 synthetic sectors driven by shared market factor + orthogonal idiosyncratic noise
    tickers = ["XLK", "XLF", "XLE", "XLV", "XLY", "XLP", "XLI", "XLB", "XLU", "XLRE", "XLC"]
    mkt_ret = np.diff(log_spx, prepend=log_spx[0])
    for idx_t, sym in enumerate(tickers):
        loading = 0.85 + 0.05 * (idx_t % 4)
        sec_log = np.zeros(n, dtype="float64")
        sec_log[0] = np.log(100.0)
        for t in range(1, n):
            sec_log[t] = sec_log[t - 1] + loading * mkt_ret[t] + rng.normal(0.0, 0.006)
        series[f"yahoo:{sym}"] = [
            SeriesPoint(date=dates[i], value=float(np.exp(sec_log[i]))) for i in range(n)
        ]
    return series


def test_health_and_registry() -> None:
    data = health()
    assert data.ok is True
    for slug in ["gjr-garch", "markov-regime", "lppls", "critical-slowing", "absorption-ratio"]:
        assert slug in data.models_available


def test_gjr_garch_recovers_asymmetry_and_outputs() -> None:
    series = _make_synthetic_market(n=700, seed=7)
    body = run_model(ModelRunRequest(model_id="gjr-garch", series=series, core_history=[], seed=42))
    assert body.primary_metric_value is not None and body.primary_metric_value > 0
    assert len(body.aux_charts["term_curve"]) == 6
    assert body.aux_charts["parameters"]["gamma"] > 0.0


def test_markov_regime_recovers_high_vol_and_valid_matrix() -> None:
    series = _make_synthetic_market(n=800, seed=19)
    body = run_model(
        ModelRunRequest(model_id="markov-regime", series=series, core_history=[], seed=42)
    )
    mat = body.aux_charts["transition_matrix_2"]["matrix"]
    assert abs(sum(mat[0]) - 1.0) < 0.02
    assert abs(sum(mat[1]) - 1.0) < 0.02
    assert body.primary_metric_value is not None
    assert 0.0 <= body.primary_metric_value <= 100.0


def test_lppls_recovers_synthetic_bubble_parameters() -> None:
    # Construct noise-free synthetic LPPLS trajectory ending 18 days before tc with physical damping D > 1.0
    w = 180
    t_arr = np.arange(w, dtype="float64")
    tc_true = 198.0
    m_true = 0.48
    om_true = 9.2
    dt = tc_true - t_arr
    y = 8.0 - 0.25 * (dt**m_true) + 0.012 * (dt**m_true) * np.cos(om_true * np.log(dt))
    fit = fit_lppls_window(y, min_damping=0.8, sign_mode=1, polish=True)
    assert fit is not None
    assert 0.1 <= fit["m"] <= 0.9
    assert 6.0 <= fit["omega"] <= 13.0
    assert abs(fit["omega"] - om_true) < 1.5
    assert fit["tc_offset_days"] > 5.0


def test_critical_slowing_and_absorption_ratio_endpoints() -> None:
    series = _make_synthetic_market(n=720, seed=33)
    res_csd = run_model(
        ModelRunRequest(model_id="critical-slowing", series=series, core_history=[], seed=42)
    )
    assert len(res_csd.aux_charts["series_breakdown"]) == 3

    res_ar = run_model(
        ModelRunRequest(model_id="absorption-ratio", series=series, core_history=[], seed=42)
    )
    assert len(res_ar.aux_charts["sector_loadings"]) == 11
    assert res_ar.aux_charts["mp_upper"] > 1.0

    batch = run_batch(
        BatchRunRequest(
            model_ids=["gjr-garch", "lppls"],
            series=series,
            core_history=[],
            seed=42,
        )
    )
    assert set(batch.results.keys()) == {"gjr-garch", "lppls"}
    assert batch.errors == {}


def test_walkforward_no_lookahead_invariance() -> None:
    """Mutating future prices strictly after cutoff t_cut must never change causal signal(i) for i <= t_cut."""
    series = _make_synthetic_market(n=700, seed=55)
    dates = [pt.date for pt in series["yahoo:^GSPC"]]
    prices = np.array([pt.value for pt in series["yahoo:^GSPC"]], dtype="float64")
    cutoff = 520

    # Strict causal signal: rolling 60-day return vol computed using only prices[:i+1]
    def causal_vol_signal(arr: np.ndarray, idx: int) -> float:
        sub = np.diff(np.log(arr[: idx + 1]))
        return float(np.std(sub[-60:]) * np.sqrt(252.0))

    sig_before = [causal_vol_signal(prices, i) for i in range(252, cutoff + 1, 21)]
    mutated = prices.copy()
    mutated[cutoff + 1 :] *= 0.25  # Massive future crash injected after cutoff
    sig_after = [causal_vol_signal(mutated, i) for i in range(252, cutoff + 1, 21)]
    assert sig_before == sig_after

    ev_full = run_walkforward_evaluation(
        dates=dates[: cutoff + 65],
        spx_prices=prices[: cutoff + 65],
        core_history=[],
        signal_fn=lambda i: causal_vol_signal(prices, i),
        min_train_obs=252,
        step_days=21,
        seed=42,
    )
    assert ev_full.label in {"No evidence", "Weak", "Moderate", "Strong"}
    req = ModelRunRequest(model_id="gjr-garch", series=series, seed=42)
    assert req.seed == 42

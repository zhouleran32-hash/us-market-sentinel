"""Synthetic parameter-recovery and endpoint tests for Batch 2 quant models (Models 6 to 10)."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np

from app.main import health, run_model
from app.models.evt_pot import decluster_exceedances
from app.models.hurst_dfa import compute_dfa1
from app.models.kalman_filter import run_causal_beta_kalman
from app.models.ou_mean_reversion import fit_ou_discrete
from app.schemas import ModelRunRequest, PortfolioHoldingInput, SeriesPoint


def _date_grid(n: int, start: str = "2020-01-02") -> list[str]:
    d0 = date.fromisoformat(start)
    out: list[str] = []
    cur = d0
    while len(out) < n:
        if cur.weekday() < 5:
            out.append(cur.isoformat())
        cur += timedelta(days=1)
    return out


def _make_batch2_synthetic_series(n: int = 850, seed: int = 99) -> dict[str, list[SeriesPoint]]:
    rng = np.random.default_rng(seed)
    dates = _date_grid(n)
    log_spx = np.zeros(n, dtype="float64")
    log_spy = np.zeros(n, dtype="float64")
    log_qqq = np.zeros(n, dtype="float64")
    vix = np.zeros(n, dtype="float64")
    baa = np.zeros(n, dtype="float64")
    curve = np.zeros(n, dtype="float64")

    log_spx[0] = np.log(3500.0)
    log_spy[0] = np.log(350.0)
    log_qqq[0] = np.log(250.0)
    vix[0] = 16.0
    baa[0] = 180.0
    curve[0] = 0.65

    for t in range(1, n):
        crash_cluster = 310 <= t <= 335 or 680 <= t <= 705
        r_m = (-0.008 if crash_cluster else 0.0005) + rng.normal(
            0.0, 0.026 if crash_cluster else 0.009
        )
        # Heavy negative tail shocks injected cleanly inside crisis windows
        if crash_cluster and t % 5 == 0:
            r_m -= 0.032
        beta_true = 1.45 if t > n // 2 else 1.1
        log_spx[t] = log_spx[t - 1] + r_m
        log_spy[t] = log_spy[t - 1] + r_m + rng.normal(0.0, 0.0005)
        log_qqq[t] = log_qqq[t - 1] + beta_true * r_m + rng.normal(0.0, 0.0025)
        vix[t] = max(
            10.0,
            0.92 * vix[t - 1] + 0.08 * (38.0 if crash_cluster else 16.0) + rng.normal(0.0, 0.9),
        )
        baa[t] = max(
            80.0,
            0.94 * baa[t - 1] + 0.06 * (320.0 if crash_cluster else 180.0) + rng.normal(0.0, 3.5),
        )
        curve[t] = (
            0.95 * curve[t - 1] + 0.05 * (-0.3 if crash_cluster else 0.6) + rng.normal(0.0, 0.03)
        )

    spx = np.exp(log_spx)
    spy = np.exp(log_spy)
    qqq = np.exp(log_qqq)
    rsp = spy * 0.31 * np.exp(np.linspace(0.0, -0.05, n))

    return {
        "yahoo:^GSPC": [SeriesPoint(date=dates[i], value=float(spx[i])) for i in range(n)],
        "yahoo:SPY": [SeriesPoint(date=dates[i], value=float(spy[i])) for i in range(n)],
        "yahoo:QQQ": [SeriesPoint(date=dates[i], value=float(qqq[i])) for i in range(n)],
        "yahoo:RSP": [SeriesPoint(date=dates[i], value=float(rsp[i])) for i in range(n)],
        "fred:VIXCLS": [SeriesPoint(date=dates[i], value=float(vix[i])) for i in range(n)],
        "fred:BAA10Y": [SeriesPoint(date=dates[i], value=float(baa[i])) for i in range(n)],
        "fred:T10Y2Y": [SeriesPoint(date=dates[i], value=float(curve[i])) for i in range(n)],
    }


def test_registry_has_all_10_models() -> None:
    data = health()
    assert len(data.models_available) == 10


def test_evt_pot_and_decluster_with_portfolio() -> None:
    series = _make_batch2_synthetic_series(n=850, seed=11)
    # Verify declustering collapses adjacent storm days cleanly
    losses = np.array([1.0, 4.0, 5.2, 3.8, 0.5, 0.6, 0.7, 0.8, 4.5, 0.2], dtype="float64")
    clusters = decluster_exceedances(losses, threshold=2.0, min_gap=3)
    assert len(clusters) == 2
    assert abs(clusters[0] - 3.2) < 1e-6

    res = run_model(
        ModelRunRequest(
            model_id="evt-pot",
            series=series,
            portfolio_holdings=[
                PortfolioHoldingInput(ticker="QQQ", market_value_usd=50000.0, beta=1.25)
            ],
            seed=42,
        )
    )
    assert res.primary_metric_value is not None and res.primary_metric_value > 0
    assert len(res.aux_charts["tail_comparison"]) == 4
    assert len(res.aux_charts["return_periods"]) == 3
    assert any("$" in s.value for s in res.secondary_stats)


def test_kalman_filter_tracks_rising_beta() -> None:
    rng = np.random.default_rng(14)
    r_spy = rng.normal(0.0, 1.0, size=500)
    beta_true = np.concatenate([np.full(250, 0.9), np.full(250, 1.6)])
    r_qqq = beta_true * r_spy + rng.normal(0.0, 0.2, size=500)
    _, beta_hat, beta_sd = run_causal_beta_kalman(r_qqq, r_spy, process_noise_scale=1.5)
    assert np.mean(beta_hat[180:240]) < 1.15
    assert np.mean(beta_hat[420:]) > 1.35
    assert np.all(beta_sd > 0)

    series = _make_batch2_synthetic_series(n=800, seed=21)
    res = run_model(ModelRunRequest(model_id="kalman-filter", series=series, seed=42))
    assert res.primary_metric_value is not None
    assert len(res.aux_charts["trend_slope_series"]) > 5


def test_ou_mean_reversion_recovers_half_life() -> None:
    rng = np.random.default_rng(77)
    # Exact OU discretization with theta = 0.04 => half_life ~ 17.3 days, mu = 2.8
    x = np.zeros(1200, dtype="float64")
    x[0] = 2.8
    phi = float(np.exp(-0.04))
    for t in range(1, len(x)):
        x[t] = 2.8 * (1.0 - phi) + phi * x[t - 1] + rng.normal(0.0, 0.1)
    fit = fit_ou_discrete(x)
    assert fit["stationary"] is True
    assert fit["mu"] is not None and abs(fit["mu"] - 2.8) < 0.25
    assert fit["half_life_days"] is not None and 10.0 < fit["half_life_days"] < 28.0

    series = _make_batch2_synthetic_series(n=800, seed=31)
    res = run_model(ModelRunRequest(model_id="ou-mean-reversion", series=series, seed=42))
    assert len(res.aux_charts["window_comparison"]) >= 3
    assert len(res.aux_charts["conditional_funnel"]) >= 4


def test_hurst_dfa_is_informational_and_distinguishes_persistence() -> None:
    rng = np.random.default_rng(88)
    white_noise = rng.normal(0.0, 1.0, size=600)
    a_wn, _, _ = compute_dfa1(white_noise)
    assert 0.35 < a_wn < 0.65

    series = _make_batch2_synthetic_series(n=820, seed=44)
    res = run_model(ModelRunRequest(model_id="hurst-dfa", series=series, seed=42))
    assert res.status == "Informational"
    assert len(res.aux_charts["scaling_curve"]) >= 4


def test_hawkes_aftershock_cascade() -> None:
    series = _make_batch2_synthetic_series(n=820, seed=55)
    res = run_model(ModelRunRequest(model_id="hawkes", series=series, seed=42))
    assert res.primary_metric_value is not None and res.primary_metric_value >= 1.0
    assert res.diagnostics["mu"] is not None
    assert res.diagnostics["alpha"] < res.diagnostics["beta"]

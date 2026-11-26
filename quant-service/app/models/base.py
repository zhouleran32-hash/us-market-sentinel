"""Shared time-series alignment, math, version, and response helpers."""

from __future__ import annotations

import platform
import time
from datetime import UTC, datetime

import arch
import fastapi
import numpy as np
import pandas as pd
import scipy
import statsmodels

from app.schemas import EvidenceResult, ModelRunResponse, ReproducibilityMetadata, SeriesPoint


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(UTC).isoformat().replace("+00:00", "Z")


def get_library_versions() -> dict[str, str]:
    """Collect pinned runtime library versions for reproducibility audits."""
    return {
        "python": platform.python_version(),
        "numpy": str(getattr(np, "__version__", "unknown")),
        "scipy": str(getattr(scipy, "__version__", "unknown")),
        "pandas": str(getattr(pd, "__version__", "unknown")),
        "statsmodels": str(getattr(statsmodels, "__version__", "unknown")),
        "arch": str(getattr(arch, "__version__", "unknown")),
        "fastapi": str(getattr(fastapi, "__version__", "unknown")),
    }


def points_to_series(points: list[SeriesPoint] | None) -> pd.Series:
    """Convert raw dated points into a sorted, deduplicated float64 Series."""
    if not points:
        return pd.Series(dtype="float64")
    dates = [pt.date[:10] for pt in points]
    vals = [float(pt.value) for pt in points]
    s = pd.Series(vals, index=pd.Index(dates, name="date"), dtype="float64")
    s = s[np.isfinite(s.to_numpy())]
    s = s[~s.index.duplicated(keep="last")].sort_index()
    return s


def align_series_frame(
    series_map: dict[str, list[SeriesPoint]],
    keys: list[str],
    ffill_keys: set[str] | None = None,
) -> pd.DataFrame:
    """Align requested series onto the common sorted date index of primary series[0]."""
    if not keys:
        return pd.DataFrame()
    base = points_to_series(series_map.get(keys[0]))
    if base.empty:
        return pd.DataFrame()

    df = pd.DataFrame({keys[0]: base})
    ffill_set = ffill_keys or set()
    for key in keys[1:]:
        s = points_to_series(series_map.get(key))
        if s.empty:
            df[key] = np.nan
            continue
        reindexed = s.reindex(df.index, method="ffill") if key in ffill_set else s.reindex(df.index)
        df[key] = reindexed
    return df


def resolve_spx_series(series_map: dict[str, list[SeriesPoint]]) -> pd.Series:
    """Return S&P 500 price series using yahoo:^GSPC with yahoo:SPY fallback."""
    spx = points_to_series(series_map.get("yahoo:^GSPC"))
    if len(spx) >= 120:
        return spx
    spy = points_to_series(series_map.get("yahoo:SPY"))
    return spx if len(spx) >= len(spy) else spy


def resolve_vix_series(series_map: dict[str, list[SeriesPoint]]) -> pd.Series:
    """Return longest VIX close series across fred:VIXCLS, cboe:VIX, yahoo:^VIX."""
    candidates = [
        points_to_series(series_map.get("fred:VIXCLS")),
        points_to_series(series_map.get("cboe:VIX")),
        points_to_series(series_map.get("yahoo:^VIX")),
    ]
    return max(candidates, key=len)


def round_opt(value: float | None, digits: int = 4) -> float | None:
    """Safely round finite floats; return None for NaN/Inf."""
    if value is None:
        return None
    f = float(value)
    if not np.isfinite(f):
        return None
    return round(f, digits)


def build_insufficient_response(
    model_id: str,
    reason: str,
    params: dict[str, float | int | str | bool],
    seed: int,
    start_time_perf: float,
    dates: list[str] | None = None,
) -> ModelRunResponse:
    """Construct an honest 'Insufficient data' response without fabricating values."""
    d_start = dates[0] if dates else "N/A"
    d_end = dates[-1] if dates else "N/A"
    elapsed = int((time.perf_counter() - start_time_perf) * 1000)
    return ModelRunResponse(
        model_id=model_id,
        as_of_date=d_end,
        computed_at_utc=utc_now_iso(),
        status="Insufficient data",
        status_reason=reason,
        primary_metric_label="Status",
        primary_metric_value=None,
        primary_metric_unit="",
        headline_summary=reason,
        secondary_stats=[],
        history=[],
        aux_charts={},
        evidence=EvidenceResult(
            label="No evidence",
            rule_explanation="Insufficient historical depth to run causal expanding walk-forward evaluation.",
            metrics=[],
        ),
        diagnostics={"warnings": [reason], "converged": False},
        reproducibility=ReproducibilityMetadata(
            data_window_start=d_start,
            data_window_end=d_end,
            sample_count=len(dates or []),
            params=params,
            library_versions=get_library_versions(),
            seed=seed,
            execution_ms=elapsed,
        ),
    )

"""FastAPI entry point for the Crash-Risk Command Center quant service."""

from __future__ import annotations

import platform
from collections.abc import Callable

from fastapi import FastAPI, HTTPException

from app.models.absorption_ratio import run_absorption_ratio
from app.models.base import get_library_versions, utc_now_iso
from app.models.critical_slowing import run_critical_slowing
from app.models.evt_pot import run_evt_pot
from app.models.gjr_garch import run_gjr_garch
from app.models.hawkes import run_hawkes
from app.models.hurst_dfa import run_hurst_dfa
from app.models.kalman_filter import run_kalman_filter
from app.models.lppls import run_lppls
from app.models.markov_regime import run_markov_regime
from app.models.ou_mean_reversion import run_ou_mean_reversion
from app.schemas import (
    BatchRunRequest,
    BatchRunResponse,
    HealthResponse,
    ModelRunRequest,
    ModelRunResponse,
)

ModelRunner = Callable[[ModelRunRequest], ModelRunResponse]

MODEL_REGISTRY: dict[str, ModelRunner] = {
    "gjr-garch": run_gjr_garch,
    "markov-regime": run_markov_regime,
    "lppls": run_lppls,
    "critical-slowing": run_critical_slowing,
    "absorption-ratio": run_absorption_ratio,
    "evt-pot": run_evt_pot,
    "kalman-filter": run_kalman_filter,
    "ou-mean-reversion": run_ou_mean_reversion,
    "hurst-dfa": run_hurst_dfa,
    "hawkes": run_hawkes,
}

app = FastAPI(
    title="Crash-Risk Quant Service",
    version="0.1.0",
    description="Experimental econometric and physics-inspired crash-risk models with strict causal walk-forward validation.",
)


@app.get("/health", response_model=HealthResponse)
def health() -> HealthResponse:
    """Return runtime status, pinned library versions, and registered model slugs."""
    return HealthResponse(
        ok=True,
        python_version=platform.python_version(),
        library_versions=get_library_versions(),
        models_available=sorted(MODEL_REGISTRY.keys()),
    )


@app.post("/models/run", response_model=ModelRunResponse)
def run_model(request: ModelRunRequest) -> ModelRunResponse:
    """Run one registered quant model on request time-series data."""
    runner = MODEL_REGISTRY.get(request.model_id)
    if runner is None:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown model_id '{request.model_id}'. Available: {sorted(MODEL_REGISTRY.keys())}",
        )
    return runner(request)


@app.post("/models/batch", response_model=BatchRunResponse)
def run_batch(request: BatchRunRequest) -> BatchRunResponse:
    """Run multiple registered quant models sequentially for background caching."""
    results: dict[str, ModelRunResponse] = {}
    errors: dict[str, str] = {}
    for model_id in request.model_ids:
        runner = MODEL_REGISTRY.get(model_id)
        if runner is None:
            errors[model_id] = f"Unknown model_id '{model_id}'."
            continue
        try:
            sub_req = ModelRunRequest(
                model_id=model_id,
                series=request.series,
                core_history=request.core_history,
                params=request.params_by_model.get(model_id, {}),
                portfolio_holdings=request.portfolio_holdings,
                seed=request.seed,
            )
            results[model_id] = runner(sub_req)
        except Exception as exc:
            errors[model_id] = str(exc)
    return BatchRunResponse(results=results, errors=errors, computed_at_utc=utc_now_iso())

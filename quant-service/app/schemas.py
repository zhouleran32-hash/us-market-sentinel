"""Pydantic v2 request and response schemas for the Python quant service."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

ModelStatus = Literal["Normal", "Watch", "Stress", "Informational", "Insufficient data"]
EvidenceLabel = Literal["No evidence", "Weak", "Moderate", "Strong"]


class SeriesPoint(BaseModel):
    """Single dated numeric observation supplied by Next.js."""

    date: str
    value: float


class PortfolioHoldingInput(BaseModel):
    """Optional local holding input used to price tail VaR/Expected Shortfall."""

    ticker: str
    market_value_usd: float = Field(ge=0)
    beta: float = Field(default=1.0, ge=-5.0, le=5.0)


class ModelRunRequest(BaseModel):
    """Payload sent from Next.js to evaluate a single quantitative model."""

    model_id: str
    series: dict[str, list[SeriesPoint]]
    core_history: list[SeriesPoint] = Field(default_factory=list)
    params: dict[str, float | int | str | bool] = Field(default_factory=dict)
    portfolio_holdings: list[PortfolioHoldingInput] = Field(default_factory=list)
    seed: int = Field(default=42, ge=0, le=999_999)


class BatchRunRequest(BaseModel):
    """Batch request to evaluate multiple quantitative models sequentially."""

    model_ids: list[str]
    series: dict[str, list[SeriesPoint]]
    core_history: list[SeriesPoint] = Field(default_factory=list)
    params_by_model: dict[str, dict[str, float | int | str | bool]] = Field(default_factory=dict)
    portfolio_holdings: list[PortfolioHoldingInput] = Field(default_factory=list)
    seed: int = Field(default=42, ge=0, le=999_999)


class WalkForwardMetric(BaseModel):
    """Out-of-sample expanding-window performance for one drawdown horizon."""

    horizon_label: Literal["3m_10pct", "6m_15pct"]
    horizon_display: str
    auc: float | None = None
    auc_ci_low: float | None = None
    auc_ci_high: float | None = None
    brier: float | None = None
    baseline_core_auc: float | None = None
    delta_auc_vs_core: float | None = None
    baseline_core_brier: float | None = None
    blend_brier: float | None = None
    era1_label: str
    era1_auc: float | None = None
    era2_label: str
    era2_auc: float | None = None
    sample_obs: int = 0
    episode_count: int = 0
    stability_passed: bool = False
    note: str = ""


class EvidenceResult(BaseModel):
    """Aggregated Evidence label (SPEC 2.19) across walk-forward drawdown targets."""

    label: EvidenceLabel
    rule_explanation: str
    metrics: list[WalkForwardMetric]


class ChartSeriesPoint(BaseModel):
    """Primary time-series point emitted by a quant model for visualization."""

    date: str
    value: float | None = None
    secondary: float | None = None
    lower: float | None = None
    upper: float | None = None
    regime: str | None = None
    signal: float | None = None


class SecondaryStat(BaseModel):
    """Single key-value readout displayed in the current output card."""

    label: str
    value: str
    hint: str | None = None


class ReproducibilityMetadata(BaseModel):
    """Reproducibility bundle persisted in SQLite for every fit (AGENTS.md)."""

    data_window_start: str
    data_window_end: str
    sample_count: int
    params: dict[str, float | int | str | bool]
    library_versions: dict[str, str]
    seed: int
    execution_ms: int


class ModelRunResponse(BaseModel):
    """Full response validated by Next.js via Zod before caching in SQLite."""

    model_id: str
    as_of_date: str
    computed_at_utc: str
    status: ModelStatus
    status_reason: str
    primary_metric_label: str
    primary_metric_value: float | None = None
    primary_metric_unit: str
    headline_summary: str
    secondary_stats: list[SecondaryStat] = Field(default_factory=list)
    history: list[ChartSeriesPoint] = Field(default_factory=list)
    aux_charts: dict[str, Any] = Field(default_factory=dict)
    evidence: EvidenceResult
    diagnostics: dict[str, Any] = Field(default_factory=dict)
    reproducibility: ReproducibilityMetadata


class BatchRunResponse(BaseModel):
    """Batch response mapping model_id to either ModelRunResponse or error text."""

    results: dict[str, ModelRunResponse]
    errors: dict[str, str] = Field(default_factory=dict)
    computed_at_utc: str


class HealthResponse(BaseModel):
    """Health check payload for Next.js service availability banner."""

    ok: bool = True
    service: str = "crash-risk-quant-service"
    python_version: str
    library_versions: dict[str, str]
    models_available: list[str]

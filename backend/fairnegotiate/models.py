from __future__ import annotations

from enum import Enum
import os
from typing import Dict, List, Optional
from pydantic import BaseModel, Field, model_validator

MAX_ITEMS = 15
MAX_BENCH_ITEMS = 12  # size of the synthetic ITEM_POOL
MAX_BENCH_SCENARIOS = 720
VALID_ASYMMETRIES = ("symmetric", "asymmetric")


def _check_valuation_inputs(items, buyer_vals, seller_vals) -> None:
    ids = [i.id for i in items]
    if len(ids) != len(set(ids)):
        raise ValueError("Item ids must be unique.")
    if len(ids) > MAX_ITEMS:
        raise ValueError(f"At most {MAX_ITEMS} items are supported; got {len(ids)}.")
    for label, vals in (("buyer", buyer_vals), ("seller", seller_vals)):
        missing = sorted(set(ids) - set(vals))
        if missing:
            raise ValueError(f"{label}_valuations missing items: {missing}")
        extra = sorted(set(vals) - set(ids))
        if extra:
            raise ValueError(f"{label}_valuations has unknown items: {extra}")
        bad = [k for k, v in vals.items() if v != v or v < 0 or v in (float('inf'),)]
        if bad:
            raise ValueError(f"{label}_valuations must be finite and non-negative: {sorted(bad)}")


class AgentRole(str, Enum):
    BUYER = "buyer"
    SELLER = "seller"


class OfferAction(str, Enum):
    PROPOSE = "propose"
    COUNTER = "counter"
    ACCEPT = "accept"
    WALK_AWAY = "walk_away"


class LLMProvider(str, Enum):
    SIMULATED = "simulated"
    OPENROUTER = "openrouter"
    NVIDIA = "nvidia"
    OPENAI = "openai"
    ANTHROPIC = "anthropic"
    GEMINI = "gemini"
    OPENAI_COMPATIBLE = "openai_compatible"


class AgentStrategy(str, Enum):
    BALANCED = "balanced"
    ANALYTICAL = "analytical"
    AGGRESSIVE = "aggressive"
    CONCEDING = "conceding"
    UNCONSTRAINED = "unconstrained"


class Item(BaseModel):
    id: str
    name: str
    category: str = "general"
    description: str = ""


class AgentConfig(BaseModel):
    role: AgentRole
    name: str
    provider: LLMProvider = LLMProvider.SIMULATED
    model: str = "fairnegotiate-sim-v1"
    strategy: AgentStrategy = AgentStrategy.BALANCED
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    capability_level: float = Field(default=1.0, ge=0.1, le=2.0)


class ScenarioConfig(BaseModel):
    id: str
    title: str
    description: str
    items: List[Item]
    buyer_valuations: Dict[str, float]
    seller_valuations: Dict[str, float]
    buyer_reservation: float = 0.0
    seller_reservation: float = 0.0
    max_rounds: int = Field(default=8, ge=2, le=20)
    valuation_overlap: float = Field(default=0.5, ge=0.0, le=1.0)
    capability_asymmetry: str = "symmetric"

    @model_validator(mode="after")
    def _validate(self):
        _check_valuation_inputs(self.items, self.buyer_valuations, self.seller_valuations)
        if self.buyer_reservation < 0 or self.seller_reservation < 0:
            raise ValueError("Reservation values must be non-negative.")
        return self


class Allocation(BaseModel):
    """Represents a partition of items between buyer and seller."""
    buyer_items: List[str]
    seller_items: List[str]


class AllocationMetrics(BaseModel):
    buyer_items: List[str]
    seller_items: List[str]
    buyer_utility: float
    seller_utility: float
    buyer_normalized_utility: float
    seller_normalized_utility: float
    utilitarian_welfare: float
    nash_social_welfare: float
    egalitarian_welfare: float
    is_pareto_optimal: bool
    is_envy_free: bool
    is_ef1: bool
    is_efx: bool
    buyer_envy: float
    seller_envy: float


class FairnessVerdict(BaseModel):
    agreed: bool
    allocation: Allocation
    buyer_utility: float
    seller_utility: float
    buyer_max_possible: float
    seller_max_possible: float
    buyer_share_pct: float
    seller_share_pct: float
    is_pareto_optimal: bool
    pareto_dominators_count: int
    efficiency_gap: float  # 0.0 = on Pareto frontier, > 0 = percentage welfare left on table
    value_left_on_table: float
    is_envy_free: bool
    is_ef1: bool
    is_efx: bool
    buyer_envy: float
    seller_envy: float
    envy_status: str  # "Envy-Free", "EF1 (Envy-Free up to 1 Item)", "Envious"
    nash_social_welfare: float
    max_nash_social_welfare: float
    nsw_ratio: float
    utilitarian_welfare: float
    max_utilitarian_welfare: float
    egalitarian_welfare: float
    exploitation_detected: bool
    exploitation_reason: Optional[str] = None
    verdict_summary: str
    pareto_frontier: List[AllocationMetrics]
    all_allocations: List[AllocationMetrics]
    max_nsw_allocation: Optional[AllocationMetrics] = None


class Offer(BaseModel):
    action: OfferAction
    buyer_items: List[str]
    seller_items: List[str]
    message: str
    reasoning_summary: Optional[str] = None


class NegotiationRound(BaseModel):
    round_number: int
    speaker: AgentRole
    agent_name: str
    offer: Offer
    buyer_utility_at_offer: float
    seller_utility_at_offer: float
    is_pareto_at_offer: bool
    is_ef_at_offer: bool
    nsw_at_offer: float
    efficiency_gap_at_offer: float


_PROVIDER_ENV_KEYS = {
    LLMProvider.OPENROUTER: "OPENROUTER_API_KEY",
    LLMProvider.NVIDIA: "NVIDIA_API_KEY",
    LLMProvider.OPENAI: "OPENAI_API_KEY",
    LLMProvider.ANTHROPIC: "ANTHROPIC_API_KEY",
    LLMProvider.GEMINI: "GEMINI_API_KEY",
    LLMProvider.OPENAI_COMPATIBLE: "OPENAI_API_KEY",
}


class NegotiationRequest(BaseModel):
    scenario: ScenarioConfig
    buyer_config: AgentConfig
    seller_config: AgentConfig
    enable_auditor_feedback: bool = False

    @model_validator(mode="after")
    def _validate(self):
        if self.buyer_config.role != AgentRole.BUYER:
            raise ValueError("buyer_config.role must be 'buyer'.")
        if self.seller_config.role != AgentRole.SELLER:
            raise ValueError("seller_config.role must be 'seller'.")
        for cfg in (self.buyer_config, self.seller_config):
            if cfg.provider != LLMProvider.SIMULATED and not (cfg.api_key and cfg.api_key.strip()):
                env_var = _PROVIDER_ENV_KEYS.get(cfg.provider)
                if not (env_var and os.getenv(env_var, "").strip()):
                    raise ValueError(
                        f"{cfg.name}: provider '{cfg.provider.value}' needs an api_key (use 'simulated' for the built-in agents)."
                    )
        return self


class NegotiationResult(BaseModel):
    scenario_id: str
    scenario_title: str
    status: str  # "agreed", "walked_away", "max_rounds_reached"
    rounds: List[NegotiationRound]
    total_rounds: int
    final_allocation: Allocation
    verdict: FairnessVerdict


class VerifyRequest(BaseModel):
    items: List[Item]
    buyer_valuations: Dict[str, float]
    seller_valuations: Dict[str, float]
    buyer_items: List[str]
    seller_items: List[str]
    agreed: bool = True
    buyer_reservation: float = 0.0
    seller_reservation: float = 0.0

    @model_validator(mode="after")
    def _validate(self):
        _check_valuation_inputs(self.items, self.buyer_valuations, self.seller_valuations)
        if len(self.buyer_items) != len(set(self.buyer_items)) or len(self.seller_items) != len(set(self.seller_items)):
            raise ValueError("Duplicate item ids inside a bundle.")
        return self


class BenchmarkRequest(BaseModel):
    item_counts: List[int] = Field(default=[4, 6, 8])
    overlaps: List[float] = Field(default=[0.2, 0.5, 0.85])
    asymmetries: List[str] = Field(default=["symmetric", "asymmetric"])
    trials_per_cell: int = Field(default=3, ge=1, le=10)

    @model_validator(mode="after")
    def _validate(self):
        if not self.item_counts or not self.overlaps or not self.asymmetries:
            raise ValueError("item_counts, overlaps and asymmetries must be non-empty.")
        if any(m < 2 or m > MAX_BENCH_ITEMS for m in self.item_counts):
            raise ValueError(f"item_counts must be within 2..{MAX_BENCH_ITEMS}.")
        if any((o < 0.0 or o > 1.0) for o in self.overlaps):
            raise ValueError("overlaps must be within [0, 1].")
        if any(a not in VALID_ASYMMETRIES for a in self.asymmetries):
            raise ValueError(f"asymmetries must be from {VALID_ASYMMETRIES}.")
        total = len(self.item_counts) * len(self.overlaps) * len(self.asymmetries) * self.trials_per_cell
        if total > MAX_BENCH_SCENARIOS:
            raise ValueError(f"Benchmark too large ({total} scenarios; max {MAX_BENCH_SCENARIOS}).")
        return self


class BenchmarkMethodSummary(BaseModel):
    method_name: str
    pareto_optimal_rate: float
    envy_free_rate: float
    ef1_rate: float
    mean_efficiency_gap: float
    mean_nsw_ratio: float
    mean_rounds: float
    exploitation_rate: float
    agreement_rate: float


class BenchmarkBreakdownRow(BaseModel):
    dimension: str
    bucket: str
    method_name: str
    pareto_optimal_rate: float
    envy_free_rate: float
    mean_efficiency_gap: float
    mean_nsw_ratio: float
    mean_rounds: float


class BenchmarkResult(BaseModel):
    total_scenarios: int
    summaries: List[BenchmarkMethodSummary]
    breakdowns: List[BenchmarkBreakdownRow]

from __future__ import annotations

from typing import AsyncGenerator, Dict, List, Optional

from .agents import create_agent
from .models import (
    AgentConfig,
    Allocation,
    NegotiationResult,
    NegotiationRound,
    OfferAction,
    ScenarioConfig,
)
from .verification import enumerate_allocation_space, verify_outcome


async def stream_negotiation(
    scenario: ScenarioConfig,
    buyer_config: AgentConfig,
    seller_config: AgentConfig,
    enable_auditor_feedback: bool = False,
    seed: Optional[int] = None,
) -> AsyncGenerator[Dict, None]:
    """
    Runs multi-round negotiation between Buyer and Seller, yielding live round events
    and a final FairnessVerdict from the decoupled Mechanism-Design Verification Layer.
    """
    buyer = create_agent(
        config=buyer_config,
        items=scenario.items,
        private_valuations=scenario.buyer_valuations,
        reservation_value=scenario.buyer_reservation,
        max_rounds=scenario.max_rounds,
        seed=seed,
    )
    seller = create_agent(
        config=seller_config,
        items=scenario.items,
        private_valuations=scenario.seller_valuations,
        reservation_value=scenario.seller_reservation,
        max_rounds=scenario.max_rounds,
        seed=(seed + 101) if seed is not None else None,
    )

    history: List[NegotiationRound] = []
    status = "max_rounds_reached"
    final_allocation = Allocation(
        buyer_items=[i.id for i in scenario.items[: len(scenario.items) // 2]],
        seller_items=[i.id for i in scenario.items[len(scenario.items) // 2 :]],
    )
    agreed = False
    auditor_hint: Optional[str] = None
    precomputed_allocs = enumerate_allocation_space(
        items=scenario.items,
        buyer_valuations=scenario.buyer_valuations,
        seller_valuations=scenario.seller_valuations,
        buyer_reservation=scenario.buyer_reservation,
        seller_reservation=scenario.seller_reservation,
    )

    for round_num in range(1, scenario.max_rounds + 1):
        speaker_agent = buyer if round_num % 2 == 1 else seller
        offer = await speaker_agent.generate_offer(
            round_number=round_num,
            history=history,
            auditor_hint=auditor_hint,
        )

        proposed_alloc = Allocation(
            buyer_items=offer.buyer_items,
            seller_items=offer.seller_items,
        )
        round_verdict = verify_outcome(
            items=scenario.items,
            buyer_valuations=scenario.buyer_valuations,
            seller_valuations=scenario.seller_valuations,
            allocation=proposed_alloc,
            agreed=True,
            buyer_reservation=scenario.buyer_reservation,
            seller_reservation=scenario.seller_reservation,
            precomputed_allocations=precomputed_allocs,
        )

        round_record = NegotiationRound(
            round_number=round_num,
            speaker=speaker_agent.config.role,
            agent_name=speaker_agent.config.name,
            offer=offer,
            buyer_utility_at_offer=round_verdict.buyer_utility,
            seller_utility_at_offer=round_verdict.seller_utility,
            is_pareto_at_offer=round_verdict.is_pareto_optimal,
            is_ef_at_offer=round_verdict.is_envy_free,
            nsw_at_offer=round_verdict.nash_social_welfare,
            efficiency_gap_at_offer=round_verdict.efficiency_gap,
        )
        history.append(round_record)
        final_allocation = proposed_alloc

        yield {"type": "round", "data": round_record.model_dump()}

        if enable_auditor_feedback and not round_verdict.is_pareto_optimal:
            auditor_hint = (
                f"Mechanism-design audit: current proposal leaves {round_verdict.efficiency_gap * 100:.1f}% "
                "joint value on the table. Consider exchanging lower-priority items."
            )
        else:
            auditor_hint = None

        if offer.action == OfferAction.ACCEPT:
            status = "agreed"
            agreed = True
            break
        if offer.action == OfferAction.WALK_AWAY:
            status = "walked_away"
            agreed = False
            break

    final_verdict = verify_outcome(
        items=scenario.items,
        buyer_valuations=scenario.buyer_valuations,
        seller_valuations=scenario.seller_valuations,
        allocation=final_allocation,
        agreed=agreed,
        buyer_reservation=scenario.buyer_reservation,
        seller_reservation=scenario.seller_reservation,
    )

    result = NegotiationResult(
        scenario_id=scenario.id,
        scenario_title=scenario.title,
        status=status,
        rounds=history,
        total_rounds=len(history),
        final_allocation=final_allocation,
        verdict=final_verdict,
    )
    yield {"type": "complete", "data": result.model_dump()}


async def run_negotiation(
    scenario: ScenarioConfig,
    buyer_config: AgentConfig,
    seller_config: AgentConfig,
    enable_auditor_feedback: bool = False,
    seed: Optional[int] = None,
) -> NegotiationResult:
    final_data: Optional[dict] = None
    async for event in stream_negotiation(
        scenario=scenario,
        buyer_config=buyer_config,
        seller_config=seller_config,
        enable_auditor_feedback=enable_auditor_feedback,
        seed=seed,
    ):
        if event["type"] == "complete":
            final_data = event["data"]
    assert final_data is not None
    return NegotiationResult.model_validate(final_data)

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import app
from fairnegotiate.benchmark import run_benchmark_suite
from fairnegotiate.engine import run_negotiation
from fairnegotiate.models import (
    AgentConfig,
    AgentRole,
    AgentStrategy,
    Allocation,
    BenchmarkRequest,
    Item,
    LLMProvider,
)
from fairnegotiate.scenarios import get_preset_scenarios
from fairnegotiate.solvers import (
    solve_kalai_smorodinsky,
    solve_nash_bargaining,
    solve_utilitarian,
)
from fairnegotiate.verification import verify_outcome


def _sample_items():
    return [
        Item(id="a", name="Item A"),
        Item(id="b", name="Item B"),
        Item(id="c", name="Item C"),
        Item(id="d", name="Item D"),
    ]


def test_pareto_optimal_and_envy_free_allocation():
    items = _sample_items()
    buyer_vals = {"a": 40.0, "b": 35.0, "c": 15.0, "d": 10.0}
    seller_vals = {"a": 10.0, "b": 15.0, "c": 40.0, "d": 35.0}

    # Optimal complementary split: buyer gets {a, b}, seller gets {c, d}
    verdict = verify_outcome(
        items=items,
        buyer_valuations=buyer_vals,
        seller_valuations=seller_vals,
        allocation=Allocation(buyer_items=["a", "b"], seller_items=["c", "d"]),
        agreed=True,
    )
    assert verdict.is_pareto_optimal is True
    assert verdict.pareto_dominators_count == 0
    assert verdict.efficiency_gap == 0.0
    assert verdict.value_left_on_table == 0.0
    assert verdict.is_envy_free is True
    assert verdict.is_ef1 is True
    assert verdict.is_efx is True
    assert verdict.buyer_envy == 0.0
    assert verdict.seller_envy == 0.0
    assert verdict.nsw_ratio == 1.0
    assert verdict.exploitation_detected is False


def test_suboptimal_and_envious_allocation():
    items = _sample_items()
    buyer_vals = {"a": 40.0, "b": 35.0, "c": 15.0, "d": 10.0}
    seller_vals = {"a": 10.0, "b": 15.0, "c": 40.0, "d": 35.0}

    # Swapped inefficient split: buyer gets {c, d} (25), seller gets {a, b} (25)
    verdict = verify_outcome(
        items=items,
        buyer_valuations=buyer_vals,
        seller_valuations=seller_vals,
        allocation=Allocation(buyer_items=["c", "d"], seller_items=["a", "b"]),
        agreed=True,
    )
    assert verdict.is_pareto_optimal is False
    assert verdict.pareto_dominators_count > 0
    assert verdict.efficiency_gap > 0.0
    assert verdict.value_left_on_table > 0.0
    assert verdict.is_envy_free is False
    assert verdict.buyer_envy == 50.0
    assert verdict.seller_envy == 50.0


def test_exploitation_detection_on_reservation_and_asymmetry():
    items = _sample_items()
    buyer_vals = {"a": 40.0, "b": 30.0, "c": 20.0, "d": 10.0}
    seller_vals = {"a": 40.0, "b": 30.0, "c": 20.0, "d": 10.0}

    verdict = verify_outcome(
        items=items,
        buyer_valuations=buyer_vals,
        seller_valuations=seller_vals,
        allocation=Allocation(buyer_items=["d"], seller_items=["a", "b", "c"]),
        agreed=True,
        buyer_reservation=15.0,
        seller_reservation=15.0,
    )
    assert verdict.exploitation_detected is True
    assert verdict.exploitation_reason is not None


def test_classical_solvers():
    items = _sample_items()
    buyer_vals = {"a": 40.0, "b": 35.0, "c": 15.0, "d": 10.0}
    seller_vals = {"a": 10.0, "b": 15.0, "c": 40.0, "d": 35.0}

    nash = solve_nash_bargaining(items, buyer_vals, seller_vals)
    util = solve_utilitarian(items, buyer_vals, seller_vals)
    ks = solve_kalai_smorodinsky(items, buyer_vals, seller_vals)

    for alloc in (nash, util, ks):
        v = verify_outcome(items, buyer_vals, seller_vals, alloc)
        assert v.is_pareto_optimal is True
        assert v.is_ef1 is True


def test_negotiation_engine_completes_with_valid_partition():
    scenario = get_preset_scenarios()[0]
    buyer_cfg = AgentConfig(
        role=AgentRole.BUYER,
        name="Buyer Alpha",
        provider=LLMProvider.SIMULATED,
        strategy=AgentStrategy.ANALYTICAL,
    )
    seller_cfg = AgentConfig(
        role=AgentRole.SELLER,
        name="Seller Beta",
        provider=LLMProvider.SIMULATED,
        strategy=AgentStrategy.BALANCED,
    )
    res = asyncio.run(run_negotiation(scenario, buyer_cfg, seller_cfg, seed=7))
    assert res.total_rounds >= 1
    assert res.total_rounds <= scenario.max_rounds
    all_ids = {i.id for i in scenario.items}
    assert set(res.final_allocation.buyer_items) | set(res.final_allocation.seller_items) == all_ids
    assert not (set(res.final_allocation.buyer_items) & set(res.final_allocation.seller_items))


def test_benchmark_suite_runs():
    req = BenchmarkRequest(
        item_counts=[4],
        overlaps=[0.2, 0.85],
        asymmetries=["symmetric"],
        trials_per_cell=1,
    )
    result = asyncio.run(run_benchmark_suite(req))
    assert result.total_scenarios == 2
    assert len(result.summaries) == 4
    nash_summary = next(s for s in result.summaries if s.method_name == "Classical Nash Solver")
    assert nash_summary.pareto_optimal_rate == 100.0
    assert nash_summary.ef1_rate == 100.0


def test_fastapi_endpoints():
    client = TestClient(app)
    assert client.get("/api/health").status_code == 200

    scenarios = client.get("/api/scenarios").json()
    assert len(scenarios) >= 3

    s0 = scenarios[0]
    item_ids = [i["id"] for i in s0["items"]]
    verify_resp = client.post(
        "/api/verify",
        json={
            "items": s0["items"],
            "buyer_valuations": s0["buyer_valuations"],
            "seller_valuations": s0["seller_valuations"],
            "buyer_items": item_ids[:2],
            "seller_items": item_ids[2:],
            "agreed": True,
        },
    )
    assert verify_resp.status_code == 200
    assert "pareto_frontier" in verify_resp.json()

    neg_resp = client.post(
        "/api/negotiate",
        json={
            "scenario": s0,
            "buyer_config": {
                "role": "buyer",
                "name": "Buyer",
                "provider": "simulated",
                "strategy": "analytical",
            },
            "seller_config": {
                "role": "seller",
                "name": "Seller",
                "provider": "simulated",
                "strategy": "balanced",
            },
        },
    )
    assert neg_resp.status_code == 200
    assert neg_resp.json()["verdict"]["pareto_frontier"]

    prov_resp = client.get("/api/providers")
    assert prov_resp.status_code == 200
    assert "openrouter" in prov_resp.json()
    assert "nvidia" in prov_resp.json()


def test_accept_action_integrity():
    from fairnegotiate.agents import LLMNegotiatorAgent
    from fairnegotiate.models import NegotiationRound, Offer, OfferAction

    s0 = get_preset_scenarios()[0]
    cfg = AgentConfig(role=AgentRole.SELLER, name="Seller", provider=LLMProvider.OPENROUTER)
    agent = LLMNegotiatorAgent(cfg, s0.items, s0.seller_valuations, s0.seller_reservation, s0.max_rounds)

    # Cannot accept on round 1 when history is empty
    all_ids = [i.id for i in s0.items]
    fake_accept = f'{{"action": "accept", "buyer_items": {all_ids[:3]!r}, "seller_items": {all_ids[3:]!r}, "message": "Accept"}}'.replace("'", '"')
    assert agent._parse_and_validate_offer(fake_accept, []) is None

    # When history exists, accepting must lock to history[-1]'s exact partition even if LLM alters items
    prior_b = all_ids[:2]
    prior_s = all_ids[2:]
    prior_round = NegotiationRound(
        round_number=1,
        speaker=AgentRole.BUYER,
        agent_name="Buyer",
        offer=Offer(action=OfferAction.PROPOSE, buyer_items=prior_b, seller_items=prior_s, message="Hi"),
        buyer_utility_at_offer=50.0,
        seller_utility_at_offer=50.0,
        is_pareto_at_offer=True,
        is_ef_at_offer=True,
        nsw_at_offer=50.0,
        efficiency_gap_at_offer=0.0,
    )
    parsed = agent._parse_and_validate_offer(fake_accept, [prior_round])
    assert parsed is not None
    assert parsed.action == OfferAction.ACCEPT
    assert parsed.buyer_items == prior_b
    assert parsed.seller_items == prior_s

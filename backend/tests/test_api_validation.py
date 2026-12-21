"""Regression tests for API input validation and LLM fallback tagging."""
import asyncio

import pytest
from fastapi.testclient import TestClient

from app import app
from fairnegotiate.models import AgentConfig, AgentRole, LLMProvider
from fairnegotiate.agents import LLMNegotiatorAgent
from fairnegotiate.scenarios import get_preset_scenarios

client = TestClient(app)
SC = get_preset_scenarios()[0].model_dump()
IDS = [i["id"] for i in SC["items"]]


def _verify_body(**over):
    body = {
        "items": SC["items"],
        "buyer_valuations": SC["buyer_valuations"],
        "seller_valuations": SC["seller_valuations"],
        "buyer_items": IDS[:2],
        "seller_items": IDS[2:],
    }
    body.update(over)
    return body


def test_verify_ok():
    assert client.post("/api/verify", json=_verify_body()).status_code == 200


@pytest.mark.parametrize(
    "over",
    [
        {"buyer_items": [IDS[0], IDS[0], IDS[1]]},                  # duplicate id in a bundle
        {"buyer_valuations": {k: v for k, v in list(SC["buyer_valuations"].items())[1:]}},  # missing valuation
        {"buyer_valuations": {k: -1 for k in SC["buyer_valuations"]}},  # negative valuation
        {"seller_items": IDS[1:]},                                  # item in both bundles
    ],
)
def test_verify_rejects_bad_input(over):
    assert client.post("/api/verify", json=_verify_body(**over)).status_code in (400, 422)


def test_negotiate_rejects_wrong_roles_and_missing_key():
    base = {"scenario": SC, "buyer_config": {"role": "buyer", "name": "B"}, "seller_config": {"role": "seller", "name": "S"}}
    assert client.post("/api/negotiate", json=base).status_code == 200
    bad = dict(base, buyer_config={"role": "seller", "name": "B"})
    assert client.post("/api/negotiate", json=bad).status_code == 422
    nokey = dict(base, buyer_config={"role": "buyer", "name": "B", "provider": "openai"})
    assert client.post("/api/negotiate", json=nokey).status_code == 422


@pytest.mark.parametrize(
    "payload",
    [{"item_counts": [20]}, {"overlaps": [5]}, {"item_counts": []}, {"asymmetries": ["foo"]}, {"item_counts": [12] * 130}],
)
def test_benchmark_rejects_bad_requests(payload):
    assert client.post("/api/benchmark/run", json=dict(payload, trials_per_cell=1)).status_code == 422


def test_llm_fallback_is_tagged():
    cfg = AgentConfig(role=AgentRole.BUYER, name="B", provider=LLMProvider.OPENAI, api_key=None)
    sc = get_preset_scenarios()[0]
    agent = LLMNegotiatorAgent(config=cfg, items=sc.items, private_valuations=sc.buyer_valuations,
                               reservation_value=sc.buyer_reservation, max_rounds=sc.max_rounds)
    offer = asyncio.run(agent.generate_offer(1, []))
    assert "simulator fallback" in (offer.reasoning_summary or "")

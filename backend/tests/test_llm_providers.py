"""Each real LLM provider: correct request shape, parsed offer, and fallback tagging on failure.

HTTP is mocked, so these run without API keys.
"""
import asyncio
import json

import httpx
import pytest

from fairnegotiate.agents import DEFAULT_MODELS, LLMNegotiatorAgent
from fairnegotiate.models import AgentConfig, AgentRole, LLMProvider
from fairnegotiate.scenarios import get_preset_scenarios

SC = get_preset_scenarios()[0]
IDS = [i.id for i in SC.items]
GOOD_JSON = {
    "action": "propose",
    "buyer_items": IDS[:3],
    "seller_items": IDS[3:],
    "message": "Let us split it this way.",
    "reasoning_summary": "Balanced split.",
}


def _agent(provider, model="", api_key="k"):
    cfg = AgentConfig(role=AgentRole.BUYER, name="B", provider=provider, model=model, api_key=api_key)
    return LLMNegotiatorAgent(config=cfg, items=SC.items, private_valuations=SC.buyer_valuations,
                              reservation_value=SC.buyer_reservation, max_rounds=SC.max_rounds)


def _reply_for(provider, text):
    if provider in (LLMProvider.OPENAI, LLMProvider.OPENAI_COMPATIBLE):
        return {"choices": [{"message": {"content": text}}]}
    if provider == LLMProvider.ANTHROPIC:
        return {"content": [{"type": "text", "text": text}]}
    return {"candidates": [{"content": {"parts": [{"text": text}]}}]}


def _patch(monkeypatch, provider, text, status=200, seen=None):
    async def fake_post(self, url, **kw):
        if seen is not None:
            seen.append((url, kw))
        return httpx.Response(status, json=_reply_for(provider, text), request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)


@pytest.mark.parametrize("provider", [LLMProvider.OPENAI, LLMProvider.ANTHROPIC, LLMProvider.GEMINI])
def test_valid_reply_is_used_and_not_tagged(monkeypatch, provider):
    seen = []
    _patch(monkeypatch, provider, "Here you go: " + json.dumps(GOOD_JSON), seen=seen)
    offer = asyncio.run(_agent(provider).generate_offer(1, []))
    assert offer.message == "Let us split it this way."
    assert "simulator fallback" not in (offer.reasoning_summary or "")
    assert seen, "provider endpoint was never called"


@pytest.mark.parametrize("provider", list(DEFAULT_MODELS))
def test_empty_model_uses_provider_default(monkeypatch, provider):
    seen = []
    _patch(monkeypatch, provider, json.dumps(GOOD_JSON), seen=seen)
    asyncio.run(_agent(provider, model="").generate_offer(1, []))
    url, kw = seen[0]
    if provider == LLMProvider.GEMINI:  # Gemini puts the model in the URL, not the body
        assert f"/models/{DEFAULT_MODELS[provider]}:" in url
    else:
        assert kw["json"]["model"] == DEFAULT_MODELS[provider]


@pytest.mark.parametrize("provider", [LLMProvider.OPENAI, LLMProvider.ANTHROPIC, LLMProvider.GEMINI])
def test_http_error_falls_back_and_is_tagged(monkeypatch, provider):
    _patch(monkeypatch, provider, "server error", status=500)
    offer = asyncio.run(_agent(provider).generate_offer(1, []))
    assert "simulator fallback" in (offer.reasoning_summary or "")


@pytest.mark.parametrize("provider", [LLMProvider.OPENAI, LLMProvider.ANTHROPIC, LLMProvider.GEMINI])
def test_unparseable_reply_falls_back(monkeypatch, provider):
    _patch(monkeypatch, provider, "I cannot decide.")
    offer = asyncio.run(_agent(provider).generate_offer(1, []))
    assert "unparseable model reply" in (offer.reasoning_summary or "")


def test_offer_missing_items_is_rejected(monkeypatch):
    bad = dict(GOOD_JSON, buyer_items=IDS[:1], seller_items=IDS[3:])  # item left out of both bundles
    _patch(monkeypatch, LLMProvider.OPENAI, json.dumps(bad))
    offer = asyncio.run(_agent(LLMProvider.OPENAI).generate_offer(1, []))
    assert "unparseable model reply" in (offer.reasoning_summary or "")


@pytest.mark.parametrize(
    "url",
    ["http://169.254.169.254/latest", "https://169.254.169.254/x", "https://10.0.0.5/v1", "https://127.0.0.1/v1", "http://10.0.0.5:8000/v1", "file:///etc/passwd", "http://example.com/v1", "ftp://x"],
)
def test_unsafe_base_url_is_rejected(url):
    from fairnegotiate.agents import validate_base_url

    with pytest.raises(ValueError):
        validate_base_url(url)


@pytest.mark.parametrize("url", ["http://localhost:11434/v1", "https://api.openai.com/v1", "https://openrouter.ai/api/v1"])
def test_safe_base_url_is_accepted(url):
    from fairnegotiate.agents import validate_base_url

    assert validate_base_url(url).startswith(("http://localhost", "https://"))


@pytest.mark.parametrize(
    "base",
    ["https://openrouter.ai/api/v1", "https://integrate.api.nvidia.com/v1", "http://localhost:11434/v1"],
)
def test_openai_compatible_calls_the_chosen_endpoint(monkeypatch, base):
    seen = []
    _patch(monkeypatch, LLMProvider.OPENAI_COMPATIBLE, json.dumps(GOOD_JSON), seen=seen)
    cfg = AgentConfig(role=AgentRole.BUYER, name="B", provider=LLMProvider.OPENAI_COMPATIBLE,
                      model="some/model", api_key="k", base_url=base)
    agent = LLMNegotiatorAgent(config=cfg, items=SC.items, private_valuations=SC.buyer_valuations,
                               reservation_value=SC.buyer_reservation, max_rounds=SC.max_rounds)
    offer = asyncio.run(agent.generate_offer(1, []))
    url, kw = seen[0]
    assert url == f"{base}/chat/completions"
    assert kw["json"]["model"] == "some/model"
    assert "simulator fallback" not in (offer.reasoning_summary or "")

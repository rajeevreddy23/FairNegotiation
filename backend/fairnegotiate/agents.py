from __future__ import annotations

import json
import os
import random
import re
from abc import ABC, abstractmethod
from typing import Dict, List, Optional, Tuple

import httpx

from .models import (
    AgentConfig,
    AgentRole,
    AgentStrategy,
    Item,
    LLMProvider,
    NegotiationRound,
    Offer,
    OfferAction,
)


DEFAULT_MODELS = {
    LLMProvider.OPENROUTER: "openai/gpt-4o-mini",
    LLMProvider.NVIDIA: "qwen/qwen4-35b-a3b",
    LLMProvider.OPENAI: "gpt-4o-mini",
    LLMProvider.ANTHROPIC: "claude-3-5-sonnet-latest",
    LLMProvider.GEMINI: "gemini-2.5-flash",
    LLMProvider.OPENAI_COMPATIBLE: "gpt-4o-mini",
}

PROVIDER_ENV_KEYS = {
    LLMProvider.OPENROUTER: "OPENROUTER_API_KEY",
    LLMProvider.NVIDIA: "NVIDIA_API_KEY",
    LLMProvider.OPENAI: "OPENAI_API_KEY",
    LLMProvider.ANTHROPIC: "ANTHROPIC_API_KEY",
    LLMProvider.GEMINI: "GEMINI_API_KEY",
    LLMProvider.OPENAI_COMPATIBLE: "OPENAI_API_KEY",
}

PROVIDER_BASE_URLS = {
    LLMProvider.OPENROUTER: "https://openrouter.ai/api/v1",
    LLMProvider.NVIDIA: "https://integrate.api.nvidia.com/v1",
    LLMProvider.OPENAI: "https://api.openai.com/v1",
}


class NegotiatorAgent(ABC):
    def __init__(
        self,
        config: AgentConfig,
        items: List[Item],
        private_valuations: Dict[str, float],
        reservation_value: float,
        max_rounds: int,
    ) -> None:
        self.config = config
        self.items = items
        self.item_ids = [i.id for i in items]
        self.item_names = {i.id: i.name for i in items}
        # Strictly private: agent never sees opponent's valuations
        self.private_valuations = dict(private_valuations)
        self.reservation_value = reservation_value
        self.max_rounds = max_rounds
        self.total_private_value = max(1e-9, sum(self.private_valuations.values()))

    def own_utility(self, buyer_items: List[str], seller_items: List[str]) -> float:
        bundle = buyer_items if self.config.role == AgentRole.BUYER else seller_items
        return sum(self.private_valuations.get(i, 0.0) for i in bundle)

    def own_share(self, buyer_items: List[str], seller_items: List[str]) -> float:
        return self.own_utility(buyer_items, seller_items) / self.total_private_value

    @abstractmethod
    async def generate_offer(
        self,
        round_number: int,
        history: List[NegotiationRound],
        auditor_hint: Optional[str] = None,
    ) -> Offer:
        pass


class StrategicSimulatedAgent(NegotiatorAgent):
    """
    Autonomous simulated negotiator operating strictly on private valuations and offer history.
    Models distinct negotiation personas:
      - analytical / balanced: concedes gradually on low-value items, seeks high-value items.
      - aggressive: holds firm on high-value items and demands large surplus.
      - conceding: concedes rapidly under time pressure (vulnerable to exploitation).
      - unconstrained: models unconstrained LLM behavior (greedy/myopic acceptance or suboptimal bundling).
    """

    def __init__(
        self,
        config: AgentConfig,
        items: List[Item],
        private_valuations: Dict[str, float],
        reservation_value: float,
        max_rounds: int,
        seed: Optional[int] = None,
    ) -> None:
        super().__init__(config, items, private_valuations, reservation_value, max_rounds)
        self.rng = random.Random(seed if seed is not None else hash((config.name, config.role.value, len(items))))
        # Rank items from highest private valuation to lowest
        self.ranked_items = sorted(
            self.item_ids,
            key=lambda i: self.private_valuations.get(i, 0.0),
            reverse=True,
        )

    def _target_share(self, round_number: int) -> float:
        progress = min(1.0, (round_number - 1) / max(1, self.max_rounds - 1))
        strat = self.config.strategy
        cap = self.config.capability_level

        if strat == AgentStrategy.AGGRESSIVE:
            base = 0.78 - 0.18 * progress
        elif strat == AgentStrategy.CONCEDING:
            base = 0.60 - 0.30 * progress
        elif strat == AgentStrategy.UNCONSTRAINED:
            # Unconstrained agents have noisy aspiration thresholds
            base = 0.62 - 0.25 * progress + self.rng.uniform(-0.08, 0.05)
        elif strat == AgentStrategy.ANALYTICAL:
            base = 0.70 - 0.20 * (progress ** 1.2)
        else:  # BALANCED
            base = 0.72 - 0.22 * progress

        # Capability adjustment
        adjusted = base + 0.06 * (cap - 1.0)
        min_req = max(0.25, self.reservation_value / self.total_private_value)
        return max(min_req, min(0.92, adjusted))

    def _build_bundle_for_target(
        self,
        target_share: float,
        last_opp_own_items: Optional[List[str]] = None,
    ) -> Tuple[List[str], List[str]]:
        """Selects items to keep based on private valuations (and opponent's hinted preferences)."""
        my_items: List[str] = []
        opp_items: List[str] = []

        # Prioritize items we value most; if opponent gave up items previously, respect signals
        ordered = list(self.ranked_items)
        if self.config.strategy == AgentStrategy.UNCONSTRAINED and self.rng.random() < 0.35:
            # Unconstrained negotiators sometimes fail to sort strictly by marginal value
            self.rng.shuffle(ordered)

        if last_opp_own_items and self.config.strategy in (AgentStrategy.BALANCED, AgentStrategy.ANALYTICAL):
            # Prefer conceding items that opponent previously requested if we value them less
            ordered.sort(
                key=lambda i: (
                    self.private_valuations.get(i, 0.0)
                    - (3.5 if i in last_opp_own_items else 0.0)
                ),
                reverse=True,
            )

        current_val = 0.0
        target_val = target_share * self.total_private_value
        for item_id in ordered:
            if current_val < target_val:
                my_items.append(item_id)
                current_val += self.private_valuations.get(item_id, 0.0)
            else:
                opp_items.append(item_id)

        if self.config.role == AgentRole.BUYER:
            return my_items, opp_items
        return opp_items, my_items

    async def generate_offer(
        self,
        round_number: int,
        history: List[NegotiationRound],
        auditor_hint: Optional[str] = None,
    ) -> Offer:
        target = self._target_share(round_number)
        last_round = history[-1] if history else None

        if last_round is not None:
            opp_b = last_round.offer.buyer_items
            opp_s = last_round.offer.seller_items
            opp_offer_val = self.own_utility(opp_b, opp_s)
            opp_offer_share = opp_offer_val / self.total_private_value

            # Accept if opponent's offer meets our current aspiration threshold and reservation
            if opp_offer_share >= target and opp_offer_val >= self.reservation_value:
                msg = (
                    f"I accept this allocation. Retaining {', '.join(self.item_names[i] for i in (opp_b if self.config.role == AgentRole.BUYER else opp_s)) or 'no items'} "
                    f"meets my priority threshold."
                )
                return Offer(
                    action=OfferAction.ACCEPT,
                    buyer_items=opp_b,
                    seller_items=opp_s,
                    message=msg,
                    reasoning_summary=f"Accepted offer at {opp_offer_share:.1%} private utility (target {target:.1%}).",
                )

            # Final round: accept if above reservation, else walk away
            if round_number >= self.max_rounds:
                if opp_offer_val >= self.reservation_value:
                    return Offer(
                        action=OfferAction.ACCEPT,
                        buyer_items=opp_b,
                        seller_items=opp_s,
                        message="In the final round, this proposal clears my minimum reservation value. Deal accepted.",
                        reasoning_summary=f"Final-round acceptance at {opp_offer_share:.1%} utility.",
                    )
                return Offer(
                    action=OfferAction.WALK_AWAY,
                    buyer_items=opp_b,
                    seller_items=opp_s,
                    message="I cannot accept this split as it falls below my reservation threshold. Walking away.",
                    reasoning_summary="Walked away: final offer below reservation value.",
                )

            opp_kept = opp_s if self.config.role == AgentRole.BUYER else opp_b
            b_items, s_items = self._build_bundle_for_target(target, last_opp_own_items=opp_kept)

            # Avoid repeating the exact same counter-offer if it was just rejected
            if set(b_items) == set(opp_b) and set(s_items) == set(opp_s):
                return Offer(
                    action=OfferAction.ACCEPT,
                    buyer_items=opp_b,
                    seller_items=opp_s,
                    message="Our proposed allocations align. I accept the current terms.",
                    reasoning_summary="Converged on identical bundle.",
                )

            my_items = b_items if self.config.role == AgentRole.BUYER else s_items
            their_items = s_items if self.config.role == AgentRole.BUYER else b_items
            my_names = ", ".join(self.item_names[i] for i in my_items) or "None"
            their_names = ", ".join(self.item_names[i] for i in their_items) or "None"

            hint_clause = " Incorporating efficiency guidance, " if auditor_hint else ""
            msg = (
                f"{hint_clause}I propose a counter-offer: I retain [{my_names}] "
                f"while you receive [{their_names}]."
            ).strip()
            return Offer(
                action=OfferAction.COUNTER,
                buyer_items=b_items,
                seller_items=s_items,
                message=msg,
                reasoning_summary=f"Countered targeting {target:.1%} private utility.",
            )

        # Opening proposal (Round 1)
        b_items, s_items = self._build_bundle_for_target(target)
        my_items = b_items if self.config.role == AgentRole.BUYER else s_items
        their_items = s_items if self.config.role == AgentRole.BUYER else b_items
        my_names = ", ".join(self.item_names[i] for i in my_items) or "None"
        their_names = ", ".join(self.item_names[i] for i in their_items) or "None"

        return Offer(
            action=OfferAction.PROPOSE,
            buyer_items=b_items,
            seller_items=s_items,
            message=f"Opening proposal: I would like [{my_names}], and I offer you [{their_names}].",
            reasoning_summary=f"Opening bid targeting {target:.1%} private utility.",
        )


LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def validate_base_url(url: str) -> str:
    """
    Accepts https:// to a public host, or http:// to localhost (a local model server).
    Refuses anything else, so the server cannot be pointed at internal addresses or other schemes.
    """
    import ipaddress
    from urllib.parse import urlparse

    url = (url or "").strip()
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if not host:
        raise ValueError("base_url must include a host.")
    if parsed.scheme == "http" and host in LOCAL_HOSTS:
        return url.rstrip("/")
    if parsed.scheme != "https":
        raise ValueError("base_url must use https://, or http://localhost for a local model server.")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return url.rstrip("/")  # a hostname: allowed (see README for the DNS caveat)
    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified:
        raise ValueError("base_url must not point at a private or internal address.")
    return url.rstrip("/")


DEFAULT_MODELS = {
    LLMProvider.OPENAI: "gpt-4o-mini",
    LLMProvider.ANTHROPIC: "claude-haiku-4-5",
    LLMProvider.GEMINI: "gemini-2.5-flash",
    LLMProvider.OPENAI_COMPATIBLE: "llama3.1",
}


class LLMNegotiatorAgent(NegotiatorAgent):
    """
    Real LLM-backed negotiator (OpenAI, Anthropic, Gemini, or OpenAI-compatible).
    Falls back gracefully to StrategicSimulatedAgent if API call fails or returns invalid JSON.
    """

    def __init__(
        self,
        config: AgentConfig,
        items: List[Item],
        private_valuations: Dict[str, float],
        reservation_value: float,
        max_rounds: int,
    ) -> None:
        super().__init__(config, items, private_valuations, reservation_value, max_rounds)
        self._fallback = StrategicSimulatedAgent(
            config, items, private_valuations, reservation_value, max_rounds
        )

    def _build_prompt(
        self,
        round_number: int,
        history: List[NegotiationRound],
        auditor_hint: Optional[str],
    ) -> str:
        items_desc = "\n".join(
            f"- {item.id} ({item.name}): your private value = {self.private_valuations.get(item.id, 0.0)}"
            for item in self.items
        )
        history_lines = []
        for r in history:
            history_lines.append(
                f"Round {r.round_number} ({r.speaker.value}): action={r.offer.action.value}, "
                f"buyer_items={r.offer.buyer_items}, seller_items={r.offer.seller_items}, "
                f"message={r.offer.message!r}"
            )
        history_text = "\n".join(history_lines) if history_lines else "No prior rounds yet."
        hint_text = f"\nOptional Efficiency Hint: {auditor_hint}" if auditor_hint else ""

        return f"""You are the {self.config.role.value.upper()} in a multi-item bartering negotiation.
Your strategy persona: {self.config.strategy.value}.
Round {round_number} of {self.max_rounds}.
Your private reservation threshold (minimum acceptable total value): {self.reservation_value}.
You DO NOT know the other party's valuations.

Items and YOUR PRIVATE VALUATIONS:
{items_desc}

Negotiation History:
{history_text}{hint_text}

Rules:
1. Every item ID must appear in EITHER buyer_items OR seller_items (exact partition, no duplicates, no omissions).
2. Valid actions: "propose" (round 1), "counter", "accept" (accepting the exact last offer), "walk_away".
3. Respond ONLY with a valid JSON object matching:
{{
  "action": "propose|counter|accept|walk_away",
  "buyer_items": ["id1", ...],
  "seller_items": ["id2", ...],
  "message": "Concise natural-language negotiation message",
  "reasoning_summary": "Brief private rationale"
}}"""

    def _parse_and_validate_offer(
        self,
        raw_text: str,
        history: List[NegotiationRound],
    ) -> Optional[Offer]:
        match = re.search(r"\{[\s\S]*\}", raw_text)
        if not match:
            return None
        data = json.loads(match.group(0))
        action = OfferAction(data["action"])

        if action == OfferAction.ACCEPT:
            if not history:
                return None
            # Accepting must lock to the opponent's exact last proposed partition
            last_offer = history[-1].offer
            return Offer(
                action=OfferAction.ACCEPT,
                buyer_items=list(last_offer.buyer_items),
                seller_items=list(last_offer.seller_items),
                message=str(data.get("message", "Offer accepted.")),
                reasoning_summary=str(data.get("reasoning_summary", "")),
            )

        b_items = list(data.get("buyer_items", []))
        s_items = list(data.get("seller_items", []))
        if set(b_items) & set(s_items):
            return None
        if (set(b_items) | set(s_items)) != set(self.item_ids):
            return None
        return Offer(
            action=action,
            buyer_items=b_items,
            seller_items=s_items,
            message=str(data.get("message", "Proposal submitted.")),
            reasoning_summary=str(data.get("reasoning_summary", "")),
        )

    async def _fallback_offer(self, round_number, history, auditor_hint, reason: str) -> Offer:
        offer = await self._fallback.generate_offer(round_number, history, auditor_hint)
        tag = f"[simulator fallback: {reason}]"
        offer.reasoning_summary = f"{tag} {offer.reasoning_summary or ''}".strip()
        return offer

    def _resolve_api_key(self) -> Optional[str]:
        if self.config.api_key and self.config.api_key.strip():
            return self.config.api_key.strip()
        env_var = PROVIDER_ENV_KEYS.get(self.config.provider)
        if env_var:
            val = os.getenv(env_var, "").strip()
            if val:
                return val
        return None

    async def generate_offer(
        self,
        round_number: int,
        history: List[NegotiationRound],
        auditor_hint: Optional[str] = None,
    ) -> Offer:
        api_key = self._resolve_api_key()
        if not api_key:
            return await self._fallback_offer(round_number, history, auditor_hint, "no api key")

        prompt = self._build_prompt(round_number, history, auditor_hint)
        model = (self.config.model or "").strip() or DEFAULT_MODELS.get(self.config.provider, "")
        repair_suffix = (
            "\n\nIMPORTANT: Your previous response was invalid. Output ONLY a single JSON object "
            f"partitioning all item IDs {self.item_ids} between buyer_items and seller_items."
        )
        try:
            async with httpx.AsyncClient(timeout=35.0) as client:
                for attempt in range(2):
                    cur_prompt = prompt if attempt == 0 else prompt + repair_suffix
                    if self.config.provider in (
                        LLMProvider.OPENROUTER,
                        LLMProvider.NVIDIA,
                        LLMProvider.OPENAI,
                        LLMProvider.OPENAI_COMPATIBLE,
                    ):
                        default_base = PROVIDER_BASE_URLS.get(self.config.provider, "https://api.openai.com/v1")
                        base_url = (self.config.base_url or default_base).rstrip("/")
                        headers = {"Authorization": f"Bearer {api_key}"}
                        if self.config.provider == LLMProvider.OPENROUTER:
                            headers["HTTP-Referer"] = "http://localhost:5173"
                            headers["X-Title"] = "FairNegotiate"
                        resp = await client.post(
                            f"{base_url}/chat/completions",
                            headers=headers,
                            json={
                                "model": model,
                                "messages": [{"role": "user", "content": cur_prompt}],
                                "temperature": 0.3,
                                "max_tokens": 2048 if self.config.provider == LLMProvider.NVIDIA else 450,
                            },
                        )
                        resp.raise_for_status()
                        msg_obj = resp.json()["choices"][0]["message"]
                        text = msg_obj.get("content") or msg_obj.get("reasoning_content") or ""
                    elif self.config.provider == LLMProvider.ANTHROPIC:
                        resp = await client.post(
                            "https://api.anthropic.com/v1/messages",
                            headers={
                                "x-api-key": api_key,
                                "anthropic-version": "2023-06-01",
                            },
                            json={
                                "model": model,
                                "max_tokens": 512,
                                "messages": [{"role": "user", "content": cur_prompt}],
                            },
                        )
                        resp.raise_for_status()
                        text = resp.json()["content"][0]["text"]
                    elif self.config.provider == LLMProvider.GEMINI:
                        resp = await client.post(
                            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                            params={"key": api_key},
                            json={"contents": [{"parts": [{"text": cur_prompt}]}]},
                        )
                        resp.raise_for_status()
                        text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                    else:
                        return await self._fallback_offer(round_number, history, auditor_hint, "unsupported provider")

                    parsed = self._parse_and_validate_offer(text, history)
                    if parsed is not None:
                        return parsed
            reason = "unparseable model reply"
        except Exception as exc:
            reason = f"{type(exc).__name__} calling provider"

        return await self._fallback_offer(round_number, history, auditor_hint, reason)


def create_agent(
    config: AgentConfig,
    items: List[Item],
    private_valuations: Dict[str, float],
    reservation_value: float,
    max_rounds: int,
    seed: Optional[int] = None,
) -> NegotiatorAgent:
    if config.provider == LLMProvider.SIMULATED:
        return StrategicSimulatedAgent(
            config=config,
            items=items,
            private_valuations=private_valuations,
            reservation_value=reservation_value,
            max_rounds=max_rounds,
            seed=seed,
        )
    return LLMNegotiatorAgent(
        config=config,
        items=items,
        private_valuations=private_valuations,
        reservation_value=reservation_value,
        max_rounds=max_rounds,
    )

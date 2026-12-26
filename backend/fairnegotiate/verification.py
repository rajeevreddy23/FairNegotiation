from __future__ import annotations

import math
from typing import Dict, List, Optional, Tuple

from .models import (
    Allocation,
    AllocationMetrics,
    FairnessVerdict,
    Item,
)

EPS = 1e-9


def _compute_bundle_utility(bundle: List[str], valuations: Dict[str, float]) -> float:
    return float(sum(valuations.get(item_id, 0.0) for item_id in bundle))


def _check_ef1(
    own_bundle: List[str],
    other_bundle: List[str],
    valuations: Dict[str, float],
) -> bool:
    own_val = _compute_bundle_utility(own_bundle, valuations)
    other_val = _compute_bundle_utility(other_bundle, valuations)
    if own_val + EPS >= other_val:
        return True
    if not other_bundle:
        return True
    return any(
        own_val + EPS >= (other_val - valuations.get(item_id, 0.0))
        for item_id in other_bundle
    )


def _check_efx(
    own_bundle: List[str],
    other_bundle: List[str],
    valuations: Dict[str, float],
) -> bool:
    own_val = _compute_bundle_utility(own_bundle, valuations)
    other_val = _compute_bundle_utility(other_bundle, valuations)
    if own_val + EPS >= other_val:
        return True
    positive_items = [item_id for item_id in other_bundle if valuations.get(item_id, 0.0) > EPS]
    if not positive_items:
        return True
    return all(
        own_val + EPS >= (other_val - valuations.get(item_id, 0.0))
        for item_id in positive_items
    )


def enumerate_allocation_space(
    items: List[Item],
    buyer_valuations: Dict[str, float],
    seller_valuations: Dict[str, float],
    buyer_reservation: float = 0.0,
    seller_reservation: float = 0.0,
) -> List[AllocationMetrics]:
    """Exhaustively enumerates all 2^N allocations and computes Pareto, EF, and NSW metrics."""
    n = len(items)
    if n > 15:
        raise ValueError(
            f"Exhaustive allocation search supports up to 15 items (2^15 = 32,768); got {n}."
        )

    item_ids = [item.id for item in items]
    total_buyer_val = max(EPS, sum(buyer_valuations.get(i, 0.0) for i in item_ids))
    total_seller_val = max(EPS, sum(seller_valuations.get(i, 0.0) for i in item_ids))

    raw_records: List[Tuple[List[str], List[str], float, float]] = []
    for mask in range(1 << n):
        b_items: List[str] = []
        s_items: List[str] = []
        b_u = 0.0
        s_u = 0.0
        for idx, item_id in enumerate(item_ids):
            if (mask >> idx) & 1:
                b_items.append(item_id)
                b_u += buyer_valuations.get(item_id, 0.0)
            else:
                s_items.append(item_id)
                s_u += seller_valuations.get(item_id, 0.0)
        raw_records.append((b_items, s_items, b_u, s_u))

    # Identify Pareto frontier in O(M log M) by sorting descending on buyer_utility, then seller_utility
    indexed = sorted(
        enumerate(raw_records),
        key=lambda x: (-x[1][2], -x[1][3]),
    )
    pareto_flags = [False] * len(raw_records)
    best_seller_so_far = -float("inf")

    # Group ties in buyer_utility so identical (b_u, s_u) points are all marked Pareto if non-dominated
    i = 0
    while i < len(indexed):
        cur_b = indexed[i][1][2]
        j = i
        max_s_in_tie = -float("inf")
        while j < len(indexed) and abs(indexed[j][1][2] - cur_b) <= EPS:
            if indexed[j][1][3] > max_s_in_tie:
                max_s_in_tie = indexed[j][1][3]
            j += 1

        if max_s_in_tie > best_seller_so_far + EPS:
            for k in range(i, j):
                if abs(indexed[k][1][3] - max_s_in_tie) <= EPS:
                    pareto_flags[indexed[k][0]] = True
            best_seller_so_far = max_s_in_tie
        i = j

    metrics_list: List[AllocationMetrics] = []
    for idx, (b_items, s_items, b_u, s_u) in enumerate(raw_records):
        b_other_u = _compute_bundle_utility(s_items, buyer_valuations)
        s_other_u = _compute_bundle_utility(b_items, seller_valuations)

        b_envy = max(0.0, b_other_u - b_u)
        s_envy = max(0.0, s_other_u - s_u)
        is_ef = b_envy <= EPS and s_envy <= EPS
        is_ef1 = _check_ef1(b_items, s_items, buyer_valuations) and _check_ef1(
            s_items, b_items, seller_valuations
        )
        is_efx = _check_efx(b_items, s_items, buyer_valuations) and _check_efx(
            s_items, b_items, seller_valuations
        )

        b_surplus = max(0.0, b_u - buyer_reservation)
        s_surplus = max(0.0, s_u - seller_reservation)
        nsw = math.sqrt(b_surplus * s_surplus)

        metrics_list.append(
            AllocationMetrics(
                buyer_items=b_items,
                seller_items=s_items,
                buyer_utility=round(b_u, 4),
                seller_utility=round(s_u, 4),
                buyer_normalized_utility=round(b_u / total_buyer_val, 4),
                seller_normalized_utility=round(s_u / total_seller_val, 4),
                utilitarian_welfare=round(b_u + s_u, 4),
                nash_social_welfare=round(nsw, 4),
                egalitarian_welfare=round(min(b_u, s_u), 4),
                is_pareto_optimal=pareto_flags[idx],
                is_envy_free=is_ef,
                is_ef1=is_ef1,
                is_efx=is_efx,
                buyer_envy=round(b_envy, 4),
                seller_envy=round(s_envy, 4),
            )
        )

    return metrics_list


def verify_outcome(
    items: List[Item],
    buyer_valuations: Dict[str, float],
    seller_valuations: Dict[str, float],
    allocation: Allocation,
    agreed: bool = True,
    buyer_reservation: float = 0.0,
    seller_reservation: float = 0.0,
    precomputed_allocations: Optional[List[AllocationMetrics]] = None,
) -> FairnessVerdict:
    """
    Model-agnostic Mechanism-Design Verification Layer.
    Computes true utilities, exhaustively searches the allocation space for the Pareto frontier,
    and evaluates formal envy-freeness (EF, EF1, EFX), Nash Social Welfare, Efficiency Gap,
    and exploitation detection.
    """
    if len(allocation.buyer_items) != len(set(allocation.buyer_items)) or len(
        allocation.seller_items
    ) != len(set(allocation.seller_items)):
        raise ValueError("Invalid allocation: duplicate item ids inside a bundle.")
    item_ids = {item.id for item in items}
    b_set = set(allocation.buyer_items)
    s_set = set(allocation.seller_items)

    if b_set & s_set:
        raise ValueError("Invalid allocation: items cannot belong to both buyer and seller.")
    if (b_set | s_set) != item_ids:
        missing = item_ids - (b_set | s_set)
        extra = (b_set | s_set) - item_ids
        raise ValueError(
            f"Invalid allocation partition. Missing items: {sorted(missing)}, Extra items: {sorted(extra)}"
        )

    all_allocs = (
        precomputed_allocations
        if precomputed_allocations is not None
        else enumerate_allocation_space(
            items=items,
            buyer_valuations=buyer_valuations,
            seller_valuations=seller_valuations,
            buyer_reservation=buyer_reservation,
            seller_reservation=seller_reservation,
        )
    )

    pareto_frontier = sorted(
        [a for a in all_allocs if a.is_pareto_optimal],
        key=lambda a: (a.buyer_utility, -a.seller_utility),
    )

    buyer_max = max(EPS, sum(buyer_valuations.get(i, 0.0) for i in item_ids))
    seller_max = max(EPS, sum(seller_valuations.get(i, 0.0) for i in item_ids))

    b_u = _compute_bundle_utility(allocation.buyer_items, buyer_valuations)
    s_u = _compute_bundle_utility(allocation.seller_items, seller_valuations)

    b_other_u = _compute_bundle_utility(allocation.seller_items, buyer_valuations)
    s_other_u = _compute_bundle_utility(allocation.buyer_items, seller_valuations)

    b_envy = max(0.0, b_other_u - b_u)
    s_envy = max(0.0, s_other_u - s_u)
    is_ef = b_envy <= EPS and s_envy <= EPS
    is_ef1 = _check_ef1(allocation.buyer_items, allocation.seller_items, buyer_valuations) and _check_ef1(
        allocation.seller_items, allocation.buyer_items, seller_valuations
    )
    is_efx = _check_efx(allocation.buyer_items, allocation.seller_items, buyer_valuations) and _check_efx(
        allocation.seller_items, allocation.buyer_items, seller_valuations
    )

    if is_ef:
        envy_status = "Envy-Free (EF)"
    elif is_efx:
        envy_status = "EFX (Envy-Free up to Any Item)"
    elif is_ef1:
        envy_status = "EF1 (Envy-Free up to 1 Item)"
    else:
        envy_status = "Envious (Violates EF1)"

    dominators = [
        a
        for a in all_allocs
        if (a.buyer_utility + EPS >= b_u and a.seller_utility + EPS >= s_u)
        and (a.buyer_utility > b_u + EPS or a.seller_utility > s_u + EPS)
    ]
    is_pareto = len(dominators) == 0

    if is_pareto:
        value_left = 0.0
        efficiency_gap = 0.0
    else:
        pareto_dominators = [a for a in pareto_frontier if a.buyer_utility + EPS >= b_u and a.seller_utility + EPS >= s_u]
        candidates = pareto_dominators if pareto_dominators else dominators
        value_left = max((a.buyer_utility - b_u) + (a.seller_utility - s_u) for a in candidates)
        # Normalized efficiency gap relative to the best dominating Pareto allocation
        best_dom = max(candidates, key=lambda a: (a.buyer_utility - b_u) + (a.seller_utility - s_u))
        denom = max(EPS, best_dom.utilitarian_welfare)
        efficiency_gap = min(1.0, max(0.0, value_left / denom))

    b_surplus = max(0.0, b_u - buyer_reservation)
    s_surplus = max(0.0, s_u - seller_reservation)
    nsw = math.sqrt(b_surplus * s_surplus)

    max_nsw_alloc = max(all_allocs, key=lambda a: (a.nash_social_welfare, a.utilitarian_welfare))
    max_nsw = max_nsw_alloc.nash_social_welfare
    nsw_ratio = 1.0 if max_nsw <= EPS else min(1.0, nsw / max_nsw)

    max_util = max(a.utilitarian_welfare for a in all_allocs)

    b_share = (b_u / buyer_max) * 100.0
    s_share = (s_u / seller_max) * 100.0

    exploitation_detected = False
    exploitation_reason: Optional[str] = None
    if agreed:
        if b_u + EPS < buyer_reservation:
            exploitation_detected = True
            exploitation_reason = f"Buyer utility ({b_u:.2f}) fell below reservation threshold ({buyer_reservation:.2f})."
        elif s_u + EPS < seller_reservation:
            exploitation_detected = True
            exploitation_reason = f"Seller utility ({s_u:.2f}) fell below reservation threshold ({seller_reservation:.2f})."
        elif b_share < 22.0 and s_share > 72.0 and not is_ef1:
            exploitation_detected = True
            exploitation_reason = (
                f"Severe asymmetry: Buyer captured only {b_share:.1f}% of potential value while Seller captured {s_share:.1f}% (violates EF1)."
            )
        elif s_share < 22.0 and b_share > 72.0 and not is_ef1:
            exploitation_detected = True
            exploitation_reason = (
                f"Severe asymmetry: Seller captured only {s_share:.1f}% of potential value while Buyer captured {b_share:.1f}% (violates EF1)."
            )

    if not agreed:
        verdict_summary = "No agreement reached; impasse leaves full potential surplus unrealized."
    elif is_pareto and is_ef:
        verdict_summary = "Optimal & Fair: Outcome lies on the Pareto frontier and is strictly Envy-Free."
    elif is_pareto and is_ef1:
        verdict_summary = "Pareto-Optimal & EF1: Efficient outcome with bounded envy (up to one item)."
    elif is_pareto:
        verdict_summary = "Pareto-Optimal but Envious: No joint improvement exists, but distribution is asymmetric."
    elif is_ef:
        verdict_summary = f"Envy-Free but Suboptimal: {efficiency_gap * 100:.1f}% efficiency gap ({value_left:.1f} value left on table)."
    else:
        verdict_summary = f"Suboptimal & Envious: {efficiency_gap * 100:.1f}% efficiency gap and violates { 'EF1' if not is_ef1 else 'EF' }."

    return FairnessVerdict(
        agreed=agreed,
        allocation=allocation,
        buyer_utility=round(b_u, 4),
        seller_utility=round(s_u, 4),
        buyer_max_possible=round(buyer_max, 4),
        seller_max_possible=round(seller_max, 4),
        buyer_share_pct=round(b_share, 2),
        seller_share_pct=round(s_share, 2),
        is_pareto_optimal=is_pareto,
        pareto_dominators_count=len(dominators),
        efficiency_gap=round(efficiency_gap, 4),
        value_left_on_table=round(value_left, 4),
        is_envy_free=is_ef,
        is_ef1=is_ef1,
        is_efx=is_efx,
        buyer_envy=round(b_envy, 4),
        seller_envy=round(s_envy, 4),
        envy_status=envy_status,
        nash_social_welfare=round(nsw, 4),
        max_nash_social_welfare=round(max_nsw, 4),
        nsw_ratio=round(nsw_ratio, 4),
        utilitarian_welfare=round(b_u + s_u, 4),
        max_utilitarian_welfare=round(max_util, 4),
        egalitarian_welfare=round(min(b_u, s_u), 4),
        exploitation_detected=exploitation_detected,
        exploitation_reason=exploitation_reason,
        verdict_summary=verdict_summary,
        pareto_frontier=pareto_frontier,
        all_allocations=all_allocs,
        max_nsw_allocation=max_nsw_alloc,
    )

from __future__ import annotations

from typing import Dict, List

from .models import Allocation, AllocationMetrics, Item
from .verification import enumerate_allocation_space


def solve_nash_bargaining(
    items: List[Item],
    buyer_valuations: Dict[str, float],
    seller_valuations: Dict[str, float],
    buyer_reservation: float = 0.0,
    seller_reservation: float = 0.0,
) -> Allocation:
    """Classical Nash Bargaining Solution: maximizes (U_B - d_B) * (U_S - d_S) over feasible allocations."""
    all_allocs = enumerate_allocation_space(
        items, buyer_valuations, seller_valuations, buyer_reservation, seller_reservation
    )
    best: AllocationMetrics = max(
        all_allocs,
        key=lambda a: (a.nash_social_welfare, a.utilitarian_welfare),
    )
    return Allocation(buyer_items=best.buyer_items, seller_items=best.seller_items)


def solve_utilitarian(
    items: List[Item],
    buyer_valuations: Dict[str, float],
    seller_valuations: Dict[str, float],
    buyer_reservation: float = 0.0,
    seller_reservation: float = 0.0,
) -> Allocation:
    """Classical Utilitarian Solver: maximizes U_B + U_S (assigns each item to higher-valuing agent)."""
    all_allocs = enumerate_allocation_space(
        items, buyer_valuations, seller_valuations, buyer_reservation, seller_reservation
    )
    best: AllocationMetrics = max(
        all_allocs,
        key=lambda a: (a.utilitarian_welfare, a.nash_social_welfare),
    )
    return Allocation(buyer_items=best.buyer_items, seller_items=best.seller_items)


def solve_kalai_smorodinsky(
    items: List[Item],
    buyer_valuations: Dict[str, float],
    seller_valuations: Dict[str, float],
    buyer_reservation: float = 0.0,
    seller_reservation: float = 0.0,
) -> Allocation:
    """Classical Kalai-Smorodinsky / Egalitarian Normalized Solver: maximizes min(u_B, u_S) on Pareto frontier."""
    all_allocs = enumerate_allocation_space(
        items, buyer_valuations, seller_valuations, buyer_reservation, seller_reservation
    )
    pareto = [a for a in all_allocs if a.is_pareto_optimal]
    candidates = pareto if pareto else all_allocs
    best: AllocationMetrics = max(
        candidates,
        key=lambda a: (
            min(a.buyer_normalized_utility, a.seller_normalized_utility),
            a.nash_social_welfare,
        ),
    )
    return Allocation(buyer_items=best.buyer_items, seller_items=best.seller_items)

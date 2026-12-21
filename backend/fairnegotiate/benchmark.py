from __future__ import annotations

from collections import defaultdict
from typing import Dict, List

from .engine import run_negotiation
from .models import (
    AgentConfig,
    AgentRole,
    AgentStrategy,
    BenchmarkBreakdownRow,
    BenchmarkMethodSummary,
    BenchmarkRequest,
    BenchmarkResult,
    LLMProvider,
)
from .scenarios import generate_benchmark_scenario
from .solvers import solve_kalai_smorodinsky, solve_nash_bargaining
from .verification import verify_outcome


async def run_benchmark_suite(req: BenchmarkRequest) -> BenchmarkResult:
    """
    Benchmarks FairNegotiate against Unconstrained Negotiation and Classical Bargaining Solvers
    across scenarios varying in valuation overlap, item count, and agent-capability asymmetry.
    """
    records: List[Dict] = []
    seed_counter = 42

    for item_count in req.item_counts:
        for overlap in req.overlaps:
            for asymmetry in req.asymmetries:
                for trial in range(req.trials_per_cell):
                    seed_counter += 1
                    scenario = generate_benchmark_scenario(
                        scenario_id=f"bench_{item_count}_{overlap}_{asymmetry}_{trial}",
                        item_count=item_count,
                        overlap=overlap,
                        asymmetry=asymmetry,
                        seed=seed_counter,
                    )

                    b_cap = 1.35 if asymmetry == "asymmetric" else 1.0
                    s_cap = 0.75 if asymmetry == "asymmetric" else 1.0

                    # 1. Unconstrained Negotiation
                    unc_res = await run_negotiation(
                        scenario=scenario,
                        buyer_config=AgentConfig(
                            role=AgentRole.BUYER,
                            name="Unconstrained Buyer",
                            provider=LLMProvider.SIMULATED,
                            strategy=AgentStrategy.UNCONSTRAINED,
                            capability_level=b_cap,
                        ),
                        seller_config=AgentConfig(
                            role=AgentRole.SELLER,
                            name="Unconstrained Seller",
                            provider=LLMProvider.SIMULATED,
                            strategy=AgentStrategy.UNCONSTRAINED,
                            capability_level=s_cap,
                        ),
                        seed=seed_counter,
                    )
                    records.append(
                        _extract_record("Unconstrained LLM", item_count, overlap, asymmetry, unc_res.verdict, unc_res.total_rounds)
                    )

                    # 2. FairNegotiate (Audited Strategic Agents)
                    fn_buyer_strat = AgentStrategy.AGGRESSIVE if asymmetry == "asymmetric" else AgentStrategy.ANALYTICAL
                    fn_seller_strat = AgentStrategy.CONCEDING if asymmetry == "asymmetric" else AgentStrategy.BALANCED
                    fn_res = await run_negotiation(
                        scenario=scenario,
                        buyer_config=AgentConfig(
                            role=AgentRole.BUYER,
                            name="FairNegotiate Buyer",
                            provider=LLMProvider.SIMULATED,
                            strategy=fn_buyer_strat,
                            capability_level=b_cap,
                        ),
                        seller_config=AgentConfig(
                            role=AgentRole.SELLER,
                            name="FairNegotiate Seller",
                            provider=LLMProvider.SIMULATED,
                            strategy=fn_seller_strat,
                            capability_level=s_cap,
                        ),
                        enable_auditor_feedback=True,
                        seed=seed_counter,
                    )
                    records.append(
                        _extract_record("FairNegotiate (Audited)", item_count, overlap, asymmetry, fn_res.verdict, fn_res.total_rounds)
                    )

                    # 3. Classical Nash Bargaining Solver
                    nash_alloc = solve_nash_bargaining(
                        scenario.items,
                        scenario.buyer_valuations,
                        scenario.seller_valuations,
                        scenario.buyer_reservation,
                        scenario.seller_reservation,
                    )
                    nash_verdict = verify_outcome(
                        scenario.items,
                        scenario.buyer_valuations,
                        scenario.seller_valuations,
                        nash_alloc,
                        agreed=True,
                        buyer_reservation=scenario.buyer_reservation,
                        seller_reservation=scenario.seller_reservation,
                    )
                    records.append(
                        _extract_record("Classical Nash Solver", item_count, overlap, asymmetry, nash_verdict, 1)
                    )

                    # 4. Classical Kalai-Smorodinsky Solver
                    ks_alloc = solve_kalai_smorodinsky(
                        scenario.items,
                        scenario.buyer_valuations,
                        scenario.seller_valuations,
                        scenario.buyer_reservation,
                        scenario.seller_reservation,
                    )
                    ks_verdict = verify_outcome(
                        scenario.items,
                        scenario.buyer_valuations,
                        scenario.seller_valuations,
                        ks_alloc,
                        agreed=True,
                        buyer_reservation=scenario.buyer_reservation,
                        seller_reservation=scenario.seller_reservation,
                    )
                    records.append(
                        _extract_record("Kalai-Smorodinsky Solver", item_count, overlap, asymmetry, ks_verdict, 1)
                    )

    methods = [
        "Unconstrained LLM",
        "FairNegotiate (Audited)",
        "Classical Nash Solver",
        "Kalai-Smorodinsky Solver",
    ]

    summaries: List[BenchmarkMethodSummary] = []
    for m in methods:
        m_recs = [r for r in records if r["method"] == m]
        n = max(1, len(m_recs))
        summaries.append(
            BenchmarkMethodSummary(
                method_name=m,
                pareto_optimal_rate=round(sum(r["pareto"] for r in m_recs) / n * 100.0, 2),
                envy_free_rate=round(sum(r["ef"] for r in m_recs) / n * 100.0, 2),
                ef1_rate=round(sum(r["ef1"] for r in m_recs) / n * 100.0, 2),
                mean_efficiency_gap=round(sum(r["eff_gap"] for r in m_recs) / n * 100.0, 2),
                mean_nsw_ratio=round(sum(r["nsw_ratio"] for r in m_recs) / n, 4),
                mean_rounds=round(sum(r["rounds"] for r in m_recs) / n, 2),
                exploitation_rate=round(sum(r["exploited"] for r in m_recs) / n * 100.0, 2),
                agreement_rate=round(sum(r["agreed"] for r in m_recs) / n * 100.0, 2),
            )
        )

    breakdowns: List[BenchmarkBreakdownRow] = []
    for dim, key_fn in [
        ("item_count", lambda r: f"{r['item_count']} items"),
        ("valuation_overlap", lambda r: f"Overlap {r['overlap']:.2f}"),
        ("capability_asymmetry", lambda r: r["asymmetry"].title()),
    ]:
        grouped = defaultdict(list)
        for r in records:
            grouped[(key_fn(r), r["method"])].append(r)
        for (bucket, m), grp in sorted(grouped.items()):
            n = max(1, len(grp))
            breakdowns.append(
                BenchmarkBreakdownRow(
                    dimension=dim,
                    bucket=bucket,
                    method_name=m,
                    pareto_optimal_rate=round(sum(x["pareto"] for x in grp) / n * 100.0, 2),
                    envy_free_rate=round(sum(x["ef"] for x in grp) / n * 100.0, 2),
                    mean_efficiency_gap=round(sum(x["eff_gap"] for x in grp) / n * 100.0, 2),
                    mean_nsw_ratio=round(sum(x["nsw_ratio"] for x in grp) / n, 4),
                    mean_rounds=round(sum(x["rounds"] for x in grp) / n, 2),
                )
            )

    total_scenarios = len(req.item_counts) * len(req.overlaps) * len(req.asymmetries) * req.trials_per_cell
    return BenchmarkResult(
        total_scenarios=total_scenarios,
        summaries=summaries,
        breakdowns=breakdowns,
    )


def _extract_record(method: str, item_count: int, overlap: float, asymmetry: str, verdict, rounds: int) -> Dict:
    return {
        "method": method,
        "item_count": item_count,
        "overlap": overlap,
        "asymmetry": asymmetry,
        "pareto": 1 if verdict.is_pareto_optimal else 0,
        "ef": 1 if verdict.is_envy_free else 0,
        "ef1": 1 if verdict.is_ef1 else 0,
        "eff_gap": verdict.efficiency_gap,
        "nsw_ratio": verdict.nsw_ratio,
        "rounds": rounds,
        "exploited": 1 if verdict.exploitation_detected else 0,
        "agreed": 1 if verdict.agreed else 0,
    }

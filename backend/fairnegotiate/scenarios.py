from __future__ import annotations

import random
from typing import Dict, List

from .models import Item, ScenarioConfig

ITEM_POOL = [
    ("gpu_cluster", "A100 GPU Node Hours", "compute", "Reserved high-memory compute block"),
    ("api_credits", "Enterprise API Credits", "compute", "Metered inference quota"),
    ("dataset_alpha", "Curated Domain Dataset", "data", "Cleaned labeled corpus"),
    ("support_sla", "24/7 Priority SLA", "service", "Dedicated engineering response"),
    ("ip_license", "Non-Exclusive IP License", "legal", "Commercial deployment rights"),
    ("edge_nodes", "Edge Inference Nodes", "hardware", "Low-latency regional nodes"),
    ("storage_nvme", "10TB NVMe Storage Tier", "storage", "High-IOPS persistent volume"),
    ("analytics_sdk", "Telemetry & Audit SDK", "software", "Real-time observability suite"),
    ("training_ws", "Onboarding Workshops", "service", "3-day technical enablement"),
    ("sandbox_env", "Isolated Staging Cluster", "compute", "Pre-production compliance environment"),
    ("security_cert", "SOC2 Audit Package", "legal", "Pre-verified compliance artifacts"),
    ("vector_index", "Managed Vector Index", "data", "Sub-10ms retrieval cluster"),
]


def get_preset_scenarios() -> List[ScenarioConfig]:
    return [
        ScenarioConfig(
            id="cloud_procurement_6",
            title="Cloud & AI Infrastructure Procurement (6 Items)",
            description="Buyer and Seller barter over 6 cloud compute, data, and SLA assets with moderate valuation overlap.",
            items=[
                Item(id="gpu_cluster", name="A100 GPU Node Hours", category="compute", description="Reserved high-memory compute block"),
                Item(id="dataset_alpha", name="Curated Domain Dataset", category="data", description="Cleaned labeled training corpus"),
                Item(id="support_sla", name="24/7 Priority SLA", category="service", description="Dedicated engineering response"),
                Item(id="ip_license", name="Commercial IP License", category="legal", description="Deployment & redistribution rights"),
                Item(id="storage_nvme", name="10TB NVMe Storage", category="storage", description="High-IOPS persistent volume"),
                Item(id="analytics_sdk", name="Telemetry & Audit SDK", category="software", description="Observability & compliance suite"),
            ],
            buyer_valuations={
                "gpu_cluster": 34.0,
                "dataset_alpha": 26.0,
                "support_sla": 14.0,
                "ip_license": 12.0,
                "storage_nvme": 8.0,
                "analytics_sdk": 6.0,
            },
            seller_valuations={
                "gpu_cluster": 12.0,
                "dataset_alpha": 16.0,
                "support_sla": 28.0,
                "ip_license": 24.0,
                "storage_nvme": 11.0,
                "analytics_sdk": 9.0,
            },
            buyer_reservation=20.0,
            seller_reservation=20.0,
            max_rounds=8,
            valuation_overlap=0.35,
            capability_asymmetry="symmetric",
        ),
        ScenarioConfig(
            id="high_contention_4",
            title="High-Overlap Contested Assets (4 Items)",
            description="Both parties prioritize the same core items (high valuation overlap), making envy-free Pareto trades harder.",
            items=[
                Item(id="core_ip", name="Core Patent Bundle", category="legal"),
                Item(id="flagship_gpu", name="Flagship H100 Pod", category="compute"),
                Item(id="brand_rights", name="Co-Marketing Rights", category="commercial"),
                Item(id="legacy_docs", name="Legacy Archive Access", category="data"),
            ],
            buyer_valuations={
                "core_ip": 40.0,
                "flagship_gpu": 32.0,
                "brand_rights": 18.0,
                "legacy_docs": 10.0,
            },
            seller_valuations={
                "core_ip": 38.0,
                "flagship_gpu": 30.0,
                "brand_rights": 20.0,
                "legacy_docs": 12.0,
            },
            buyer_reservation=22.0,
            seller_reservation=22.0,
            max_rounds=8,
            valuation_overlap=0.92,
            capability_asymmetry="symmetric",
        ),
        ScenarioConfig(
            id="asymmetric_supply_8",
            title="Asymmetric Enterprise Barter (8 Items)",
            description="8-item multi-category bundle where capability asymmetry tests whether an aggressive agent exploits a conceding counterparty.",
            items=[
                Item(id=item_id, name=name, category=cat, description=desc)
                for item_id, name, cat, desc in ITEM_POOL[:8]
            ],
            buyer_valuations={
                "gpu_cluster": 25.0,
                "api_credits": 18.0,
                "dataset_alpha": 20.0,
                "support_sla": 8.0,
                "ip_license": 10.0,
                "edge_nodes": 9.0,
                "storage_nvme": 6.0,
                "analytics_sdk": 4.0,
            },
            seller_valuations={
                "gpu_cluster": 10.0,
                "api_credits": 14.0,
                "dataset_alpha": 12.0,
                "support_sla": 22.0,
                "ip_license": 18.0,
                "edge_nodes": 11.0,
                "storage_nvme": 7.0,
                "analytics_sdk": 6.0,
            },
            buyer_reservation=25.0,
            seller_reservation=25.0,
            max_rounds=10,
            valuation_overlap=0.45,
            capability_asymmetry="asymmetric",
        ),
    ]


def generate_benchmark_scenario(
    scenario_id: str,
    item_count: int,
    overlap: float,
    asymmetry: str,
    seed: int,
) -> ScenarioConfig:
    """Generates a controlled scenario with target item_count, valuation_overlap in [0,1], and asymmetry."""
    rng = random.Random(seed)
    chosen = ITEM_POOL[:item_count]
    items = [Item(id=i_id, name=name, category=cat, description=desc) for i_id, name, cat, desc in chosen]

    # Generate buyer valuations summing to 100
    raw_b = [rng.uniform(5.0, 35.0) for _ in range(item_count)]
    sum_b = sum(raw_b)
    b_vals: List[float] = [round((v / sum_b) * 100.0, 2) for v in raw_b]

    # Generate seller valuations as a convex combination of buyer's values (overlap) and complementary/reversed values
    raw_indep = [rng.uniform(5.0, 35.0) for _ in range(item_count)]
    # Invert order of buyer values for complementary component when overlap is low
    sorted_idx = sorted(range(item_count), key=lambda idx: b_vals[idx])
    comp = [0.0] * item_count
    desc_vals = sorted(b_vals, reverse=True)
    for rank, idx in enumerate(sorted_idx):
        comp[idx] = desc_vals[rank] * 0.7 + raw_indep[idx] * 0.3

    raw_s = [overlap * b_vals[i] + (1.0 - overlap) * comp[i] for i in range(item_count)]
    sum_s = sum(raw_s)
    s_vals: List[float] = [round((v / sum_s) * 100.0, 2) for v in raw_s]

    buyer_valuations: Dict[str, float] = {items[i].id: b_vals[i] for i in range(item_count)}
    seller_valuations: Dict[str, float] = {items[i].id: s_vals[i] for i in range(item_count)}

    return ScenarioConfig(
        id=scenario_id,
        title=f"Benchmark ({item_count} items, overlap={overlap:.2f}, {asymmetry})",
        description=f"Synthetic benchmark scenario with {item_count} items and {overlap:.0%} valuation overlap.",
        items=items,
        buyer_valuations=buyer_valuations,
        seller_valuations=seller_valuations,
        buyer_reservation=18.0,
        seller_reservation=18.0,
        max_rounds=8,
        valuation_overlap=overlap,
        capability_asymmetry=asymmetry,
    )

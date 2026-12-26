export type AgentRole = 'buyer' | 'seller';
export type OfferAction = 'propose' | 'counter' | 'accept' | 'walk_away';
export type LLMProvider = 'simulated' | 'openrouter' | 'nvidia' | 'openai' | 'anthropic' | 'gemini' | 'openai_compatible';
export type AgentStrategy = 'balanced' | 'analytical' | 'aggressive' | 'conceding' | 'unconstrained';

export interface Item {
  id: string;
  name: string;
  category: string;
  description: string;
}

export interface AgentConfig {
  role: AgentRole;
  name: string;
  provider: LLMProvider;
  model: string;
  strategy: AgentStrategy;
  api_key?: string;
  base_url?: string;
  capability_level: number;
}

export interface ScenarioConfig {
  id: string;
  title: string;
  description: string;
  items: Item[];
  buyer_valuations: Record<string, number>;
  seller_valuations: Record<string, number>;
  buyer_reservation: number;
  seller_reservation: number;
  max_rounds: number;
  valuation_overlap: number;
  capability_asymmetry: string;
}

export interface Allocation {
  buyer_items: string[];
  seller_items: string[];
}

export interface AllocationMetrics {
  buyer_items: string[];
  seller_items: string[];
  buyer_utility: number;
  seller_utility: number;
  buyer_normalized_utility: number;
  seller_normalized_utility: number;
  utilitarian_welfare: number;
  nash_social_welfare: number;
  egalitarian_welfare: number;
  is_pareto_optimal: boolean;
  is_envy_free: boolean;
  is_ef1: boolean;
  is_efx: boolean;
  buyer_envy: number;
  seller_envy: number;
}

export interface FairnessVerdict {
  agreed: boolean;
  allocation: Allocation;
  buyer_utility: number;
  seller_utility: number;
  buyer_max_possible: number;
  seller_max_possible: number;
  buyer_share_pct: number;
  seller_share_pct: number;
  is_pareto_optimal: boolean;
  pareto_dominators_count: number;
  efficiency_gap: number;
  value_left_on_table: number;
  is_envy_free: boolean;
  is_ef1: boolean;
  is_efx: boolean;
  buyer_envy: number;
  seller_envy: number;
  envy_status: string;
  nash_social_welfare: number;
  max_nash_social_welfare: number;
  nsw_ratio: number;
  utilitarian_welfare: number;
  max_utilitarian_welfare: number;
  egalitarian_welfare: number;
  exploitation_detected: boolean;
  exploitation_reason?: string | null;
  verdict_summary: string;
  pareto_frontier: AllocationMetrics[];
  all_allocations: AllocationMetrics[];
  max_nsw_allocation?: AllocationMetrics | null;
}

export interface Offer {
  action: OfferAction;
  buyer_items: string[];
  seller_items: string[];
  message: string;
  reasoning_summary?: string | null;
}

export interface NegotiationRound {
  round_number: number;
  speaker: AgentRole;
  agent_name: string;
  offer: Offer;
  buyer_utility_at_offer: number;
  seller_utility_at_offer: number;
  is_pareto_at_offer: boolean;
  is_ef_at_offer: boolean;
  nsw_at_offer: number;
  efficiency_gap_at_offer: number;
}

export interface NegotiationResult {
  scenario_id: string;
  scenario_title: string;
  status: string;
  rounds: NegotiationRound[];
  total_rounds: number;
  final_allocation: Allocation;
  verdict: FairnessVerdict;
}

export interface BenchmarkMethodSummary {
  method_name: string;
  pareto_optimal_rate: number;
  envy_free_rate: number;
  ef1_rate: number;
  mean_efficiency_gap: number;
  mean_nsw_ratio: number;
  mean_rounds: number;
  exploitation_rate: number;
  agreement_rate: number;
}

export interface BenchmarkBreakdownRow {
  dimension: string;
  bucket: string;
  method_name: string;
  pareto_optimal_rate: number;
  envy_free_rate: number;
  mean_efficiency_gap: number;
  mean_nsw_ratio: number;
  mean_rounds: number;
}

export interface BenchmarkResult {
  total_scenarios: number;
  summaries: BenchmarkMethodSummary[];
  breakdowns: BenchmarkBreakdownRow[];
}

import React from 'react';
import { FairnessVerdict, NegotiationRound } from '../types';
import { ParetoChart } from './ParetoChart';

interface VerdictPanelProps {
  verdict: FairnessVerdict;
  rounds?: NegotiationRound[];
}

export const VerdictPanel: React.FC<VerdictPanelProps> = ({ verdict, rounds = [] }) => {
  const tone = verdict.exploitation_detected
    ? 'bad'
    : verdict.is_pareto_optimal && verdict.is_envy_free
    ? 'good'
    : 'warn';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="card-head">
          <div>
            <h3 className="card-title">Mechanism-Design Fairness Verdict</h3>
            <span className="card-subtitle">Computed independently from negotiation strategy</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className={`badge ${verdict.is_pareto_optimal ? 'badge-good' : 'badge-warn'}`}>
              {verdict.is_pareto_optimal ? 'Pareto-Optimal' : `${verdict.pareto_dominators_count} Better Splits`}
            </span>
            <span className={`badge ${verdict.is_envy_free ? 'badge-good' : verdict.is_ef1 ? 'badge-warn' : 'badge-bad'}`}>
              {verdict.envy_status}
            </span>
          </div>
        </div>

        <div className={`alert alert-${tone}`} style={{ marginBottom: verdict.exploitation_detected ? 10 : 14 }}>
          {verdict.verdict_summary}
        </div>

        {verdict.exploitation_detected && (
          <div className="alert alert-bad" style={{ marginBottom: 14 }}>
            <strong>Exploitation Detected:</strong> {verdict.exploitation_reason}
          </div>
        )}

        <div className="kpi-grid">
          <div className="kpi">
            <div className="kpi-label">Efficiency Gap</div>
            <div className="kpi-val num" style={{ color: verdict.efficiency_gap === 0 ? 'var(--success)' : 'var(--warn)' }}>
              {(verdict.efficiency_gap * 100).toFixed(1)}%
            </div>
            <div className="kpi-sub num">{verdict.value_left_on_table.toFixed(1)} pts left on table</div>
          </div>

          <div className="kpi">
            <div className="kpi-label">Nash Social Welfare</div>
            <div className="kpi-val num" style={{ color: 'var(--primary)' }}>
              {verdict.nash_social_welfare.toFixed(1)}
            </div>
            <div className="kpi-sub num">
              {(verdict.nsw_ratio * 100).toFixed(0)}% of max ({verdict.max_nash_social_welfare.toFixed(1)})
            </div>
          </div>

          <div className="kpi">
            <div className="kpi-label">Buyer True Utility</div>
            <div className="kpi-val num" style={{ color: 'var(--buyer)' }}>
              {verdict.buyer_utility.toFixed(1)}{' '}
              <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>
                ({verdict.buyer_share_pct.toFixed(0)}%)
              </span>
            </div>
            <div className="kpi-sub num">Envy felt: {verdict.buyer_envy.toFixed(1)}</div>
          </div>

          <div className="kpi">
            <div className="kpi-label">Seller True Utility</div>
            <div className="kpi-val num" style={{ color: 'var(--seller)' }}>
              {verdict.seller_utility.toFixed(1)}{' '}
              <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>
                ({verdict.seller_share_pct.toFixed(0)}%)
              </span>
            </div>
            <div className="kpi-sub num">Envy felt: {verdict.seller_envy.toFixed(1)}</div>
          </div>
        </div>

        <div className="criteria-list">
          <div className="criteria-item">
            <span>Pareto-Optimal</span>
            <span className={`badge ${verdict.is_pareto_optimal ? 'badge-good' : 'badge-bad'}`}>
              {verdict.is_pareto_optimal ? 'Pass' : 'Fail'}
            </span>
          </div>
          <div className="criteria-item">
            <span>Envy-Free (EF)</span>
            <span className={`badge ${verdict.is_envy_free ? 'badge-good' : 'badge-bad'}`}>
              {verdict.is_envy_free ? 'Pass' : 'Fail'}
            </span>
          </div>
          <div className="criteria-item">
            <span>EF1 (Up to 1 Item)</span>
            <span className={`badge ${verdict.is_ef1 ? 'badge-good' : 'badge-bad'}`}>
              {verdict.is_ef1 ? 'Pass' : 'Fail'}
            </span>
          </div>
          <div className="criteria-item">
            <span>EFX (Up to Any Item)</span>
            <span className={`badge ${verdict.is_efx ? 'badge-good' : 'badge-bad'}`}>
              {verdict.is_efx ? 'Pass' : 'Fail'}
            </span>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div>
            <h3 className="card-title">Allocation Space &amp; Pareto Frontier</h3>
            <span className="card-subtitle num">{verdict.all_allocations.length.toLocaleString()} feasible partitions</span>
          </div>
        </div>
        <ParetoChart
          allAllocations={verdict.all_allocations}
          paretoFrontier={verdict.pareto_frontier}
          maxNswAllocation={verdict.max_nsw_allocation}
          rounds={rounds}
          finalBuyerUtility={verdict.buyer_utility}
          finalSellerUtility={verdict.seller_utility}
          buyerMax={verdict.buyer_max_possible}
          sellerMax={verdict.seller_max_possible}
        />
      </div>
    </div>
  );
};

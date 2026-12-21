import React from 'react';
import { FairnessVerdict, NegotiationRound } from '../types';
import { ParetoChart } from './ParetoChart';

interface VerdictPanelProps {
  verdict: FairnessVerdict;
  rounds?: NegotiationRound[];
}

const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;

export const VerdictPanel: React.FC<VerdictPanelProps> = ({ verdict, rounds = [] }) => {
  const tone = verdict.exploitation_detected
    ? 'bad'
    : verdict.is_pareto_optimal && verdict.is_envy_free
    ? 'good'
    : 'warn';

  const envyAnswer = verdict.is_envy_free
    ? { text: 'Yes', cls: 'yes' }
    : verdict.is_ef1
    ? { text: 'Not quite', cls: 'mid' }
    : { text: 'No', cls: 'no' };

  const ruling = (() => {
    if (verdict.exploitation_detected) return 'One side ended up with far too little, or below its walk-away value.';
    const eff = verdict.is_pareto_optimal;
    if (eff && verdict.is_envy_free) return 'A good split: no value is wasted and neither side wants the other\u2019s bundle.';
    if (eff && verdict.is_ef1) return 'No value is wasted. One side envies the other, but only by a single item.';
    if (eff) return 'No value is wasted, but one side would clearly rather have the other\u2019s bundle.';
    if (verdict.is_envy_free) return 'Neither side envies the other, but a better split exists for both.';
    if (verdict.is_ef1) return 'A better split exists, and one side envies the other by about a single item.';
    return 'A better split exists, and one side would clearly rather have the other\u2019s bundle.';
  })();

  const yn = (v: boolean) => (v ? { text: 'Yes', cls: 'yes' } : { text: 'No', cls: 'no' });

  return (
    <div>
      <p className={`ruling ${tone}`}>{ruling}</p>

      {verdict.exploitation_detected && (
        <p className="alert">
          <b>One side took too much.</b> {verdict.exploitation_reason}
        </p>
      )}

      <div className="share">
        <div className="share-row" aria-hidden="true">
          <div className="l" style={{ width: `${Math.min(100, verdict.buyer_share_pct)}%` }} />
          <div className="r" style={{ width: `${Math.min(100, verdict.seller_share_pct)}%` }} />
        </div>
        <div className="share-labels">
          <div>
            Buyer
            <strong className="num">{verdict.buyer_share_pct.toFixed(0)}%</strong>
            {verdict.buyer_utility.toFixed(1)} points
          </div>
          <div>
            Seller
            <strong className="num">{verdict.seller_share_pct.toFixed(0)}%</strong>
            {verdict.seller_utility.toFixed(1)} points
          </div>
        </div>
        <p className="share-cap">
          Each bar shows how much of its own total valuation that side ends up with. Equal bars are not required for a
          fair split, but a large gap is worth a look.
        </p>
      </div>

      <dl className="facts num">
        <dt>
          Efficient
          <small>No other split makes one side better off without hurting the other</small>
        </dt>
        <dd className={verdict.is_pareto_optimal ? 'yes' : 'no'}>
          {verdict.is_pareto_optimal
            ? 'Yes'
            : `No, ${verdict.pareto_dominators_count} better ${verdict.pareto_dominators_count === 1 ? 'split exists' : 'splits exist'}`}
        </dd>

        <dt>
          Value left unused
          <small>Share of the best achievable joint value that this split misses</small>
        </dt>
        <dd>
          {pct(verdict.efficiency_gap)} ({verdict.value_left_on_table.toFixed(1)} points)
        </dd>

        <dt>
          Envy-free
          <small>Each side prefers its own bundle to the other&apos;s</small>
        </dt>
        <dd className={envyAnswer.cls}>{envyAnswer.text}</dd>

        <dt>
          Envy-free up to one item
          <small>Envy disappears if one item is removed from the other bundle</small>
        </dt>
        <dd className={yn(verdict.is_ef1).cls}>{yn(verdict.is_ef1).text}</dd>

        <dt>
          Envy-free up to any item
          <small>The same, whichever item is removed</small>
        </dt>
        <dd className={yn(verdict.is_efx).cls}>{yn(verdict.is_efx).text}</dd>

        <dt>Envy felt</dt>
        <dd>
          Buyer {verdict.buyer_envy.toFixed(1)}, seller {verdict.seller_envy.toFixed(1)}
        </dd>

        <dt>
          Nash welfare
          <small>Geometric mean of both gains over their walk-away values</small>
        </dt>
        <dd>
          {verdict.nash_social_welfare.toFixed(1)} of {verdict.max_nash_social_welfare.toFixed(1)} possible (
          {pct(verdict.nsw_ratio, 0)})
        </dd>
      </dl>

      <div className="chart-wrap">
        <h3 className="block-title">Every possible split</h3>
        <p className="block-note">
          {verdict.all_allocations.length.toLocaleString()} ways to divide the items. The outcome you are auditing is
          marked in red.
        </p>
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

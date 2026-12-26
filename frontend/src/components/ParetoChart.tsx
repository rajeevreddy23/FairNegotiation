import React, { useState } from 'react';
import { AllocationMetrics, NegotiationRound } from '../types';

interface ParetoChartProps {
  allAllocations: AllocationMetrics[];
  paretoFrontier: AllocationMetrics[];
  maxNswAllocation?: AllocationMetrics | null;
  rounds?: NegotiationRound[];
  finalBuyerUtility?: number;
  finalSellerUtility?: number;
  buyerMax: number;
  sellerMax: number;
}

export const ParetoChart: React.FC<ParetoChartProps> = ({
  allAllocations,
  paretoFrontier,
  maxNswAllocation,
  rounds = [],
  finalBuyerUtility,
  finalSellerUtility,
  buyerMax,
  sellerMax,
}) => {
  const [hovered, setHovered] = useState<AllocationMetrics | null>(null);

  const width = 520;
  const height = 340;
  const pad = { top: 18, right: 20, bottom: 44, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxX = Math.max(10, buyerMax);
  const maxY = Math.max(10, sellerMax);
  const toX = (u: number) => pad.left + (u / maxX) * plotW;
  const toY = (u: number) => pad.top + plotH - (u / maxY) * plotH;

  const step = allAllocations.length > 600 ? Math.ceil(allAllocations.length / 600) : 1;
  const visible = allAllocations.filter((a, idx) => idx % step === 0 || a.is_pareto_optimal);

  const line = (pts: { x: number; y: number }[]) =>
    pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  const frontierPath = line(paretoFrontier.map((p) => ({ x: toX(p.buyer_utility), y: toY(p.seller_utility) })));
  const trajectoryPath = line(rounds.map((r) => ({ x: toX(r.buyer_utility_at_offer), y: toY(r.seller_utility_at_offer) })));
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0' }}
        role="img"
        aria-label="Pareto frontier and feasible allocation space"
      >
        {ticks.map((t) => {
          const x = pad.left + t * plotW;
          const y = pad.top + plotH - t * plotH;
          return (
            <g key={t}>
              <line x1={x} y1={pad.top} x2={x} y2={pad.top + plotH} stroke="#e2e8f0" strokeWidth={1} />
              <line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y} stroke="#e2e8f0" strokeWidth={1} />
              <text x={x} y={pad.top + plotH + 16} fill="#64748b" fontSize={10.5} textAnchor="middle">
                {Math.round(t * maxX)}
              </text>
              <text x={pad.left - 8} y={y + 3.5} fill="#64748b" fontSize={10.5} textAnchor="end">
                {Math.round(t * maxY)}
              </text>
            </g>
          );
        })}

        <text x={pad.left + plotW / 2} y={height - 8} fill="#475569" fontSize={11.5} fontWeight={600} textAnchor="middle">
          Buyer True Utility
        </text>
        <text
          x={14}
          y={pad.top + plotH / 2}
          fill="#475569"
          fontSize={11.5}
          fontWeight={600}
          textAnchor="middle"
          transform={`rotate(-90 14 ${pad.top + plotH / 2})`}
        >
          Seller True Utility
        </text>

        {visible.map((a, idx) => (
          <circle
            key={idx}
            cx={toX(a.buyer_utility)}
            cy={toY(a.seller_utility)}
            r={a.is_pareto_optimal ? 4.2 : 2.6}
            fill={a.is_envy_free ? '#15803d' : a.is_pareto_optimal ? '#2563eb' : '#94a3b8'}
            fillOpacity={a.is_pareto_optimal || a.is_envy_free ? 0.9 : 0.45}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHovered(a)}
            onMouseLeave={() => setHovered(null)}
          />
        ))}

        {paretoFrontier.length > 1 && (
          <path d={frontierPath} fill="none" stroke="#2563eb" strokeWidth={1.8} />
        )}

        {rounds.length > 1 && (
          <path d={trajectoryPath} fill="none" stroke="#0284c7" strokeWidth={1.6} strokeDasharray="4 3" />
        )}

        {maxNswAllocation && (
          <g
            transform={`translate(${toX(maxNswAllocation.buyer_utility)}, ${toY(maxNswAllocation.seller_utility)})`}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHovered(maxNswAllocation)}
            onMouseLeave={() => setHovered(null)}
          >
            <polygon points="0,-7 7,0 0,7 -7,0" fill="#d97706" stroke="#ffffff" strokeWidth={1.5} />
          </g>
        )}

        {finalBuyerUtility !== undefined && finalSellerUtility !== undefined && (
          <g transform={`translate(${toX(finalBuyerUtility)}, ${toY(finalSellerUtility)})`}>
            <circle r={9} fill="rgba(185, 28, 28, 0.16)" />
            <circle r={5.5} fill="#b91c1c" stroke="#ffffff" strokeWidth={1.8} />
          </g>
        )}
      </svg>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 10, fontSize: 12, color: '#475569' }}>
        <span><span style={{ color: '#2563eb' }}>●</span> Pareto Frontier</span>
        <span><span style={{ color: '#15803d' }}>●</span> Envy-Free</span>
        <span><span style={{ color: '#d97706' }}>◆</span> Max Nash Welfare</span>
        <span><span style={{ color: '#b91c1c' }}>●</span> Audited Outcome</span>
        <span><span style={{ color: '#0284c7' }}>---</span> Offer Trajectory</span>
      </div>

      {hovered && (
        <div
          style={{
            marginTop: 8,
            padding: '7px 10px',
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderRadius: 6,
            fontSize: 12,
          }}
          className="num"
        >
          Buyer {hovered.buyer_utility.toFixed(1)} · Seller {hovered.seller_utility.toFixed(1)} · NSW{' '}
          {hovered.nash_social_welfare.toFixed(1)} ·{' '}
          {hovered.is_pareto_optimal ? 'Pareto-Optimal' : 'Dominated'} ·{' '}
          {hovered.is_envy_free ? 'Envy-Free' : hovered.is_ef1 ? 'EF1' : 'Envious'}
        </div>
      )}
    </div>
  );
};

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

const C = {
  dominated: '#aab5c0',
  frontier: '#1b2430',
  envyFree: '#2e7a4b',
  nash: '#a86b12',
  outcome: '#a83232',
  path: '#0e6670',
  axis: '#7b8795',
  grid: '#dde3e9',
};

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
  const height = 360;
  const pad = { top: 16, right: 18, bottom: 46, left: 50 };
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
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Buyer and seller utility for every possible split">
        {ticks.map((t) => {
          const x = pad.left + t * plotW;
          const y = pad.top + plotH - t * plotH;
          return (
            <g key={t}>
              <line x1={x} y1={pad.top} x2={x} y2={pad.top + plotH} stroke={C.grid} />
              <line x1={pad.left} y1={y} x2={pad.left + plotW} y2={y} stroke={C.grid} />
              <text x={x} y={pad.top + plotH + 16} fill={C.axis} fontSize={11} textAnchor="middle">
                {Math.round(t * maxX)}
              </text>
              <text x={pad.left - 8} y={y + 4} fill={C.axis} fontSize={11} textAnchor="end">
                {Math.round(t * maxY)}
              </text>
            </g>
          );
        })}
        <text x={pad.left + plotW / 2} y={height - 8} fill={C.axis} fontSize={12} textAnchor="middle">
          What the buyer gets
        </text>
        <text
          x={13}
          y={pad.top + plotH / 2}
          fill={C.axis}
          fontSize={12}
          textAnchor="middle"
          transform={`rotate(-90 13 ${pad.top + plotH / 2})`}
        >
          What the seller gets
        </text>

        {visible.map((a, idx) => (
          <circle
            key={idx}
            cx={toX(a.buyer_utility)}
            cy={toY(a.seller_utility)}
            r={a.is_pareto_optimal ? 4 : 2.6}
            fill={a.is_envy_free ? C.envyFree : a.is_pareto_optimal ? C.frontier : C.dominated}
            fillOpacity={a.is_pareto_optimal || a.is_envy_free ? 0.95 : 0.7}
            onMouseEnter={() => setHovered(a)}
            onMouseLeave={() => setHovered(null)}
          />
        ))}

        {paretoFrontier.length > 1 && <path d={frontierPath} fill="none" stroke={C.frontier} strokeWidth={1.4} />}

        {rounds.length > 1 && (
          <path d={trajectoryPath} fill="none" stroke={C.path} strokeWidth={1.6} strokeDasharray="2 4" strokeLinecap="round" />
        )}

        {maxNswAllocation && (
          <g
            transform={`translate(${toX(maxNswAllocation.buyer_utility)}, ${toY(maxNswAllocation.seller_utility)})`}
            onMouseEnter={() => setHovered(maxNswAllocation)}
            onMouseLeave={() => setHovered(null)}
          >
            <rect x={-6} y={-6} width={12} height={12} transform="rotate(45)" fill={C.nash} stroke="#f6f8fa" strokeWidth={1.5} />
          </g>
        )}

        {finalBuyerUtility !== undefined && finalSellerUtility !== undefined && (
          <g transform={`translate(${toX(finalBuyerUtility)}, ${toY(finalSellerUtility)})`}>
            <circle r={9} fill="none" stroke={C.outcome} strokeWidth={2} />
            <circle r={3.5} fill={C.outcome} />
          </g>
        )}
      </svg>

      <div className="legend">
        <span><i style={{ background: C.frontier }} />Efficient splits (the frontier)</span>
        <span><i style={{ background: C.envyFree }} />Envy-free splits</span>
        <span><i style={{ background: C.dominated }} />Other splits</span>
        <span><i style={{ background: C.nash, borderRadius: 1, transform: 'rotate(45deg)' }} />Best Nash welfare</span>
        {rounds.length > 1 && <span><i style={{ background: C.path }} />Offers made, in order</span>}
      </div>

      <p className="hover-read num">
        {hovered
          ? `Buyer ${hovered.buyer_utility.toFixed(1)}, seller ${hovered.seller_utility.toFixed(1)}. ${
              hovered.is_pareto_optimal ? 'Efficient' : 'Another split beats it'
            }; ${hovered.is_envy_free ? 'envy-free' : hovered.is_ef1 ? 'envy-free up to one item' : 'one side envious'}.`
          : 'Point at a dot to read that split.'}
      </p>
    </div>
  );
};

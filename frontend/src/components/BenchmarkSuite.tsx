import React, { useState } from 'react';
import { runBenchmark } from '../api';
import { BenchmarkResult } from '../types';

type Dimension = 'valuation_overlap' | 'item_count' | 'capability_asymmetry';

const DIMENSIONS: { id: Dimension; label: string }[] = [
  { id: 'valuation_overlap', label: 'Valuation Overlap' },
  { id: 'item_count', label: 'Item Count' },
  { id: 'capability_asymmetry', label: 'Capability Asymmetry' },
];

export const BenchmarkSuite: React.FC = () => {
  const [trials, setTrials] = useState<number>(2);
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<BenchmarkResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dimension, setDimension] = useState<Dimension>('valuation_overlap');

  const handleRun = async () => {
    setLoading(true);
    setError(null);
    try {
      setResult(
        await runBenchmark({
          item_counts: [4, 6, 8],
          overlaps: [0.2, 0.5, 0.85],
          asymmetries: ['symmetric', 'asymmetric'],
          trials_per_cell: trials,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setLoading(false);
    }
  };

  const rows = (result?.breakdowns || []).filter((b) => b.dimension === dimension);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <h2>Comparative Benchmark Suite</h2>
          <p>
            Evaluates Unconstrained LLM vs. FairNegotiate (Audited) vs. Classical Solvers across item counts (4, 6, 8), overlaps (20%, 50%, 85%), and asymmetry.
          </p>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <label className="field-label" htmlFor="trials-input">Trials per cell:</label>
            <input
              id="trials-input"
              type="number"
              min={1}
              max={5}
              value={trials}
              disabled={loading}
              onChange={(e) => setTrials(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
              style={{ width: 72 }}
            />
            <span className="card-subtitle num">{18 * trials} total scenarios</span>
          </div>

          <button type="button" className="btn btn-primary" onClick={handleRun} disabled={loading}>
            {loading ? 'Running Benchmark…' : 'Run Benchmark Suite'}
          </button>
        </div>
        {error && <div className="alert alert-bad" style={{ marginTop: 12, marginBottom: 0 }}>{error}</div>}
      </div>

      {!result && !loading && (
        <div className="card">
          <div className="empty-state">
            Click <strong>Run Benchmark Suite</strong> to compare Pareto-optimality, Envy-Freeness, Efficiency Gap, and Nash Welfare across all four methods.
          </div>
        </div>
      )}

      {result && (
        <>
          <div className="card">
            <div className="card-head">
              <div>
                <h3 className="card-title">Aggregate Summary ({result.total_scenarios} Scenarios)</h3>
                <span className="card-subtitle">Higher Pareto/EF/NSW is better; lower Efficiency Gap &amp; Exploitation is better</span>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Method</th>
                    <th>Pareto-Optimal %</th>
                    <th>Envy-Free %</th>
                    <th>EF1 %</th>
                    <th>Mean Efficiency Gap</th>
                    <th>Mean NSW Ratio</th>
                    <th>Mean Rounds</th>
                    <th>Exploitation %</th>
                  </tr>
                </thead>
                <tbody>
                  {result.summaries.map((s) => (
                    <tr key={s.method_name}>
                      <td><strong>{s.method_name}</strong></td>
                      <td className="num">
                        <span className={`badge ${s.pareto_optimal_rate >= 85 ? 'badge-good' : 'badge-warn'}`}>
                          {s.pareto_optimal_rate.toFixed(1)}%
                        </span>
                      </td>
                      <td className="num">{s.envy_free_rate.toFixed(1)}%</td>
                      <td className="num">{s.ef1_rate.toFixed(1)}%</td>
                      <td className="num">{s.mean_efficiency_gap.toFixed(2)}%</td>
                      <td className="num">{(s.mean_nsw_ratio * 100).toFixed(1)}%</td>
                      <td className="num">{s.mean_rounds.toFixed(2)}</td>
                      <td className="num">
                        <span className={`badge ${s.exploitation_rate === 0 ? 'badge-good' : 'badge-bad'}`}>
                          {s.exploitation_rate.toFixed(1)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h3 className="card-title">Breakdown by Scenario Dimension</h3>
              <select
                value={dimension}
                onChange={(e) => setDimension(e.target.value as Dimension)}
                style={{ width: 210 }}
              >
                {DIMENSIONS.map((d) => (
                  <option key={d.id} value={d.id}>{d.label}</option>
                ))}
              </select>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Bucket</th>
                    <th>Method</th>
                    <th>Pareto %</th>
                    <th>Envy-Free %</th>
                    <th>Efficiency Gap</th>
                    <th>NSW Ratio</th>
                    <th>Rounds</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, idx) => (
                    <tr key={idx}>
                      <td><strong>{r.bucket}</strong></td>
                      <td>{r.method_name}</td>
                      <td className="num">{r.pareto_optimal_rate.toFixed(1)}%</td>
                      <td className="num">{r.envy_free_rate.toFixed(1)}%</td>
                      <td className="num">{r.mean_efficiency_gap.toFixed(2)}%</td>
                      <td className="num">{(r.mean_nsw_ratio * 100).toFixed(1)}%</td>
                      <td className="num">{r.mean_rounds.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

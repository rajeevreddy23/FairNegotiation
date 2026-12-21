import React, { useState } from 'react';
import { runBenchmark } from '../api';
import { BenchmarkResult } from '../types';

type Dimension = 'valuation_overlap' | 'item_count' | 'capability_asymmetry';

const DIMENSIONS: { id: Dimension; label: string }[] = [
  { id: 'valuation_overlap', label: 'By overlap' },
  { id: 'item_count', label: 'By number of items' },
  { id: 'capability_asymmetry', label: 'By agent strength' },
];

const f1 = (v: number) => v.toFixed(1);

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
      setError(err instanceof Error ? err.message : 'The benchmark failed.');
    } finally {
      setLoading(false);
    }
  };

  const rows = (result?.breakdowns || []).filter((b) => b.dimension === dimension);
  const buckets = Array.from(new Set(rows.map((r) => r.bucket)));

  return (
    <section className="section">
      <h2>Benchmark</h2>
      <p className="lede">
        Runs the same bargaining problems under four methods: free-form negotiation, negotiation checked by the
        auditor, and two textbook solutions (Nash and Kalai-Smorodinsky). Problems vary in how many items there are
        (4, 6, 8), how much the two sides want the same things (20%, 50%, 85%), and whether the agents are equally
        strong.
      </p>

      <div className="actions">
        <label>
          Problems per setting{' '}
          <input
            type="number"
            min={1}
            max={5}
            value={trials}
            disabled={loading}
            onChange={(e) => setTrials(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
            style={{ width: 64 }}
          />
        </label>
        <button className="btn" onClick={handleRun} disabled={loading}>
          {loading ? 'Running…' : 'Run benchmark'}
        </button>
        <span className="scenario-note num" style={{ margin: 0 }}>
          {18 * trials} problems in total.
        </span>
      </div>
      {error && <p className="problem" role="alert">{error}</p>}

      {!result && !loading && (
        <p className="empty">Results will appear here. A run of two problems per setting takes a few seconds.</p>
      )}

      {result && (
        <>
          <h3 className="block-title" style={{ marginTop: 34 }}>
            Overall results across {result.total_scenarios} problems
          </h3>
          <div className="scroll-x">
            <table className="data num">
              <thead>
                <tr>
                  <th scope="col">Method</th>
                  <th scope="col">Efficient</th>
                  <th scope="col">Envy-free</th>
                  <th scope="col">Envy-free up to one item</th>
                  <th scope="col">Value left unused</th>
                  <th scope="col">Nash welfare vs best</th>
                  <th scope="col">Rounds</th>
                  <th scope="col">Took too much</th>
                </tr>
              </thead>
              <tbody>
                {result.summaries.map((s) => (
                  <tr key={s.method_name} className={s.method_name.includes('FairNegotiate') ? 'ours' : undefined}>
                    <td>{s.method_name}</td>
                    <td>
                      <div className="bar-cell">
                        <span>{f1(s.pareto_optimal_rate)}%</span>
                        <span className="track"><span className="fill" style={{ display: 'block', width: `${s.pareto_optimal_rate}%` }} /></span>
                      </div>
                    </td>
                    <td>{f1(s.envy_free_rate)}%</td>
                    <td>{f1(s.ef1_rate)}%</td>
                    <td>{s.mean_efficiency_gap.toFixed(2)}%</td>
                    <td>{f1(s.mean_nsw_ratio * 100)}%</td>
                    <td>{s.mean_rounds.toFixed(1)}</td>
                    <td className={s.exploitation_rate > 0 ? 'bad-text' : undefined}>{f1(s.exploitation_rate)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="block-note" style={{ marginTop: 10 }}>
            Efficient means no other split would make one side better off without hurting the other. The textbook
            solutions compute the answer directly from both sides&apos; numbers, so they set the ceiling that negotiation
            is measured against.
          </p>

          <h3 className="block-title" style={{ marginTop: 40 }}>Where the methods differ</h3>
          <div className="pick" role="group" aria-label="Break results down">
            {DIMENSIONS.map((d) => (
              <button key={d.id} aria-pressed={dimension === d.id} onClick={() => setDimension(d.id)}>
                {d.label}
              </button>
            ))}
          </div>
          <div className="scroll-x">
            <table className="data num">
              <thead>
                <tr>
                  <th scope="col">Method</th>
                  <th scope="col">Efficient</th>
                  <th scope="col">Envy-free</th>
                  <th scope="col">Value left unused</th>
                  <th scope="col">Nash welfare vs best</th>
                  <th scope="col">Rounds</th>
                </tr>
              </thead>
              <tbody>
                {buckets.map((bucket) => (
                  <React.Fragment key={bucket}>
                    <tr className="group-row"><td colSpan={6}>{bucket}</td></tr>
                    {rows.filter((r) => r.bucket === bucket).map((row) => (
                      <tr key={bucket + row.method_name} className={row.method_name.includes('FairNegotiate') ? 'ours' : undefined}>
                        <td>{row.method_name}</td>
                        <td>{f1(row.pareto_optimal_rate)}%</td>
                        <td>{f1(row.envy_free_rate)}%</td>
                        <td>{row.mean_efficiency_gap.toFixed(2)}%</td>
                        <td>{f1(row.mean_nsw_ratio * 100)}%</td>
                        <td>{row.mean_rounds.toFixed(1)}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};

import React, { useState } from 'react';
import { verifyAllocation } from '../api';
import { FairnessVerdict, Item } from '../types';
import { VerdictPanel } from './VerdictPanel';

interface RowItem {
  id: string;
  name: string;
  buyerVal: number;
  sellerVal: number;
  assignedTo: 'buyer' | 'seller';
}

const INITIAL_ROWS: RowItem[] = [
  { id: 'item_1', name: 'GPU Compute Block', buyerVal: 40, sellerVal: 15, assignedTo: 'buyer' },
  { id: 'item_2', name: 'Labeled Dataset', buyerVal: 30, sellerVal: 20, assignedTo: 'buyer' },
  { id: 'item_3', name: '24/7 Support SLA', buyerVal: 15, sellerVal: 35, assignedTo: 'seller' },
  { id: 'item_4', name: 'IP License Rights', buyerVal: 15, sellerVal: 30, assignedTo: 'seller' },
];

const MAX_ITEMS = 15;

export const FairnessAuditor: React.FC = () => {
  const [rows, setRows] = useState<RowItem[]>(INITIAL_ROWS);
  const [verdict, setVerdict] = useState<FairnessVerdict | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addItem = () => {
    if (rows.length >= MAX_ITEMS) return;
    const idx = rows.length + 1;
    setRows([
      ...rows,
      { id: `item_${Date.now()}_${idx}`, name: `Asset ${idx}`, buyerVal: 10, sellerVal: 10, assignedTo: idx % 2 === 0 ? 'seller' : 'buyer' },
    ]);
  };

  const removeItem = (id: string) => {
    if (rows.length <= 2) return;
    setRows(rows.filter((r) => r.id !== id));
  };

  const updateRow = (id: string, patch: Partial<RowItem>) => {
    setRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const items: Item[] = rows.map((r) => ({ id: r.id, name: r.name || r.id, category: 'custom', description: '' }));
      const nonNeg = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
      const buyer_valuations = Object.fromEntries(rows.map((r) => [r.id, nonNeg(Number(r.buyerVal))]));
      const seller_valuations = Object.fromEntries(rows.map((r) => [r.id, nonNeg(Number(r.sellerVal))]));
      const buyer_items = rows.filter((r) => r.assignedTo === 'buyer').map((r) => r.id);
      const seller_items = rows.filter((r) => r.assignedTo === 'seller').map((r) => r.id);

      setVerdict(await verifyAllocation({ items, buyer_valuations, seller_valuations, buyer_items, seller_items, agreed: true }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audit failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Standalone Fairness Auditor</h2>
          <p>Model-agnostic mechanism-design verification for any custom valuation matrix and bundle split.</p>
        </div>
      </div>

      <div className="workspace-grid">
        <div className="card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Allocation &amp; Valuation Matrix</h3>
              <span className="card-subtitle">Up to {MAX_ITEMS} items ({Math.pow(2, rows.length).toLocaleString()} partitions)</span>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={addItem} disabled={rows.length >= MAX_ITEMS}>
              + Add Item
            </button>
          </div>

          <div className="table-wrap" style={{ marginBottom: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th style={{ width: 100 }}>Buyer Val</th>
                  <th style={{ width: 100 }}>Seller Val</th>
                  <th style={{ width: 115 }}>Assigned To</th>
                  <th style={{ width: 70 }}></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input type="text" value={r.name} onChange={(e) => updateRow(r.id, { name: e.target.value })} />
                    </td>
                    <td>
                      <input type="number" min={0} value={r.buyerVal} onChange={(e) => updateRow(r.id, { buyerVal: Number(e.target.value) })} />
                    </td>
                    <td>
                      <input type="number" min={0} value={r.sellerVal} onChange={(e) => updateRow(r.id, { sellerVal: Number(e.target.value) })} />
                    </td>
                    <td>
                      <select value={r.assignedTo} onChange={(e) => updateRow(r.id, { assignedTo: e.target.value as 'buyer' | 'seller' })}>
                        <option value="buyer">Buyer</option>
                        <option value="seller">Seller</option>
                      </select>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={rows.length <= 2}
                        onClick={() => removeItem(r.id)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {error && <div className="alert alert-bad">{error}</div>}

          <button type="button" className="btn btn-primary" onClick={handleAudit} disabled={loading} style={{ width: '100%' }}>
            {loading ? 'Computing Exact Pareto Frontier…' : 'Run Mechanism-Design Audit'}
          </button>
        </div>

        <div className="sticky-col">
          {verdict ? (
            <VerdictPanel verdict={verdict} />
          ) : (
            <div className="card">
              <div className="empty-state">
                Click <strong>Run Mechanism-Design Audit</strong> to compute Pareto-optimality, EF/EF1/EFX, Nash Social Welfare, and the Efficiency Gap.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

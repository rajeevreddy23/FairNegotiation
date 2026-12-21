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
  { id: 'item_1', name: 'GPU compute block', buyerVal: 40, sellerVal: 15, assignedTo: 'buyer' },
  { id: 'item_2', name: 'Labeled dataset', buyerVal: 30, sellerVal: 20, assignedTo: 'buyer' },
  { id: 'item_3', name: '24/7 support agreement', buyerVal: 15, sellerVal: 35, assignedTo: 'seller' },
  { id: 'item_4', name: 'IP license rights', buyerVal: 15, sellerVal: 30, assignedTo: 'seller' },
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
      { id: `item_${Date.now()}_${idx}`, name: `Item ${idx}`, buyerVal: 10, sellerVal: 10, assignedTo: idx % 2 === 0 ? 'seller' : 'buyer' },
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
      setError(err instanceof Error ? err.message : 'The audit failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="section">
      <h2>Audit a split</h2>
      <p className="lede">
        Already have a deal, from any negotiator or from a person? Enter what each side values and who ends up with
        each item. The audit compares it with every other way of dividing the same items.
      </p>

      <div className="split">
        <div>
          <table className="edit-table num">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Worth to buyer</th>
                <th scope="col">Worth to seller</th>
                <th scope="col">Goes to</th>
                <th scope="col"><span style={{ position: 'absolute', left: -9999 }}>Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <input type="text" aria-label="Item name" value={r.name} onChange={(e) => updateRow(r.id, { name: e.target.value })} />
                  </td>
                  <td>
                    <input type="number" min={0} aria-label={`Buyer value of ${r.name}`} value={r.buyerVal} onChange={(e) => updateRow(r.id, { buyerVal: Number(e.target.value) })} />
                  </td>
                  <td>
                    <input type="number" min={0} aria-label={`Seller value of ${r.name}`} value={r.sellerVal} onChange={(e) => updateRow(r.id, { sellerVal: Number(e.target.value) })} />
                  </td>
                  <td>
                    <select aria-label={`Owner of ${r.name}`} value={r.assignedTo} onChange={(e) => updateRow(r.id, { assignedTo: e.target.value as 'buyer' | 'seller' })}>
                      <option value="buyer">Buyer</option>
                      <option value="seller">Seller</option>
                    </select>
                  </td>
                  <td>
                    <button className="link" onClick={() => removeItem(r.id)} disabled={rows.length <= 2} aria-label={`Remove ${r.name}`}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="actions">
            <button className="btn" onClick={handleAudit} disabled={loading}>
              {loading ? 'Checking every split…' : 'Audit this split'}
            </button>
            <button className="btn quiet" onClick={addItem} disabled={rows.length >= MAX_ITEMS}>
              Add item
            </button>
          </div>
          <p className="scenario-note">
            Up to {MAX_ITEMS} items, because the audit tries all {(2 ** MAX_ITEMS).toLocaleString()} splits at that size.
          </p>
          {error && <p className="problem" role="alert">{error}</p>}
        </div>

        <div className="sticky">
          <h3 className="block-title">Result</h3>
          {verdict ? (
            <VerdictPanel verdict={verdict} />
          ) : (
            <p className="empty">Run the audit to see whether the split is efficient, who would envy whom, and where it falls among all possible splits.</p>
          )}
        </div>
      </div>
    </section>
  );
};

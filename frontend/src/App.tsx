import React, { useState } from 'react';
import { BenchmarkSuite } from './components/BenchmarkSuite';
import { FairnessAuditor } from './components/FairnessAuditor';
import { LiveMarketplace } from './components/LiveMarketplace';

type Tab = 'negotiate' | 'audit' | 'benchmark';

const TABS: { id: Tab; label: string }[] = [
  { id: 'negotiate', label: 'Negotiate' },
  { id: 'audit', label: 'Audit a split' },
  { id: 'benchmark', label: 'Benchmark' },
];

export const App: React.FC = () => {
  const [tab, setTab] = useState<Tab>('negotiate');

  return (
    <div className="page">
      <header className="masthead">
        <h1 className="wordmark">FairNegotiate</h1>
        <p className="tagline">
          Two agents bargain over a set of items. An independent auditor then checks every possible split to say whether
          the result wastes value or leaves one side envious.
        </p>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className="tab"
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <main>
        {tab === 'negotiate' && <LiveMarketplace />}
        {tab === 'audit' && <FairnessAuditor />}
        {tab === 'benchmark' && <BenchmarkSuite />}
      </main>
    </div>
  );
};

export default App;

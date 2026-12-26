import React, { useState } from 'react';
import { BenchmarkSuite } from './components/BenchmarkSuite';
import { FairnessAuditor } from './components/FairnessAuditor';
import { LiveMarketplace } from './components/LiveMarketplace';

type Tab = 'negotiate' | 'audit' | 'benchmark';

const TABS: { id: Tab; label: string }[] = [
  { id: 'negotiate', label: 'Live Marketplace' },
  { id: 'audit', label: 'Fairness Auditor' },
  { id: 'benchmark', label: 'Benchmark Suite' },
];

export const App: React.FC = () => {
  const [tab, setTab] = useState<Tab>('negotiate');

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">FN</div>
            <span className="brand-title">FairNegotiate</span>
            <span className="brand-sub">Multi-Agent Negotiation &amp; Mechanism-Design Auditor</span>
          </div>

          <nav className="nav-pills" role="tablist" aria-label="Primary sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className="nav-pill"
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="container">
        {tab === 'negotiate' && <LiveMarketplace />}
        {tab === 'audit' && <FairnessAuditor />}
        {tab === 'benchmark' && <BenchmarkSuite />}
      </main>
    </div>
  );
};

export default App;

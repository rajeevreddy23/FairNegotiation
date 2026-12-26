import React, { useEffect, useRef, useState } from 'react';
import { fetchProviders, fetchScenarios, streamNegotiation, verifyAllocation } from '../api';
import {
  AgentConfig,
  AgentStrategy,
  FairnessVerdict,
  LLMProvider,
  NegotiationResult,
  NegotiationRound,
  OfferAction,
  ScenarioConfig,
} from '../types';
import { VerdictPanel } from './VerdictPanel';

const STRATEGIES: { value: AgentStrategy; label: string }[] = [
  { value: 'analytical', label: 'Analytical (Pareto-Seeking)' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'aggressive', label: 'Aggressive' },
  { value: 'conceding', label: 'Conceding' },
  { value: 'unconstrained', label: 'Unconstrained (Baseline)' },
];

const PROVIDERS: { value: LLMProvider; label: string }[] = [
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'nvidia', label: 'NVIDIA NIM' },
  { value: 'simulated', label: 'Built-in Strategic Simulator' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openai_compatible', label: 'OpenAI-Compatible (Local)' },
];

const DEFAULT_MODEL: Record<LLMProvider, string> = {
  simulated: 'fairnegotiate-sim-v1',
  openrouter: 'openai/gpt-4o-mini',
  nvidia: 'qwen/qwen4-35b-a3b',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-4-5',
  gemini: 'gemini-2.5-flash',
  openai_compatible: 'llama3.1',
};

const ACTION_LABEL: Record<OfferAction, string> = {
  propose: 'PROPOSE',
  counter: 'COUNTER',
  accept: 'ACCEPT',
  walk_away: 'WALK AWAY',
};

export const LiveMarketplace: React.FC = () => {
  const [scenarios, setScenarios] = useState<ScenarioConfig[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [buyerStrategy, setBuyerStrategy] = useState<AgentStrategy>('analytical');
  const [sellerStrategy, setSellerStrategy] = useState<AgentStrategy>('balanced');
  const [provider, setProvider] = useState<LLMProvider>('simulated');
  const [serverProviders, setServerProviders] = useState<Record<string, { configured: boolean; default_model: string }>>({});
  const [modelName, setModelName] = useState<string>(DEFAULT_MODEL.simulated);
  const [apiKey, setApiKey] = useState<string>('');
  const [baseUrl, setBaseUrl] = useState<string>('http://localhost:11434/v1');
  const [auditorFeedback, setAuditorFeedback] = useState<boolean>(false);
  const [showValues, setShowValues] = useState<boolean>(true);

  const [rounds, setRounds] = useState<NegotiationRound[]>([]);
  const [finalResult, setFinalResult] = useState<NegotiationResult | null>(null);
  const [liveVerdict, setLiveVerdict] = useState<FairnessVerdict | null>(null);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runIdRef = useRef(0);
  const finalDoneRef = useRef(false);

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    fetchScenarios()
      .then((list) => {
        setScenarios(list);
        if (list.length > 0) setSelectedId(list[0].id);
      })
      .catch((err) => setError(`Backend unreachable: ${err.message}`));

    fetchProviders().then((p) => {
      setServerProviders(p);
      if (p.nvidia?.configured) {
        setProvider('nvidia');
        setModelName(p.nvidia.default_model || DEFAULT_MODEL.nvidia);
      } else if (p.openrouter?.configured) {
        setProvider('openrouter');
        setModelName(p.openrouter.default_model || DEFAULT_MODEL.openrouter);
      }
    });
  }, []);

  const scenario = scenarios.find((s) => s.id === selectedId) || null;
  const itemNames = Object.fromEntries((scenario?.items || []).map((i) => [i.id, i.name]));

  const handleReset = () => {
    setRounds([]);
    setFinalResult(null);
    setLiveVerdict(null);
    setError(null);
  };

  const serverHasKey = Boolean(serverProviders[provider]?.configured);
  const needsKey = provider !== 'simulated' && !apiKey.trim() && !serverHasKey;

  const handleStart = async () => {
    if (!scenario) return;
    handleReset();
    if (needsKey) {
      setError('Enter an API key for this provider or switch to the Built-in Strategic Simulator.');
      return;
    }
    finalDoneRef.current = false;
    setRunning(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = ++runIdRef.current;
    const isCurrent = () => runIdRef.current === runId && !controller.signal.aborted;

    const model = provider === 'simulated' ? DEFAULT_MODEL.simulated : modelName.trim() || DEFAULT_MODEL[provider];
    const buyerConfig: AgentConfig = {
      role: 'buyer',
      name: 'Buyer',
      provider,
      model,
      strategy: buyerStrategy,
      api_key: apiKey.trim() || undefined,
      base_url: provider === 'openai_compatible' ? baseUrl.trim() || undefined : undefined,
      capability_level: 1.0,
    };
    const sellerConfig: AgentConfig = {
      role: 'seller',
      name: 'Seller',
      provider,
      model,
      strategy: sellerStrategy,
      api_key: apiKey.trim() || undefined,
      base_url: provider === 'openai_compatible' ? baseUrl.trim() || undefined : undefined,
      capability_level: 1.0,
    };

    try {
      await streamNegotiation(
        { scenario, buyer_config: buyerConfig, seller_config: sellerConfig, enable_auditor_feedback: auditorFeedback },
        {
          onRound: (r) => {
            if (!isCurrent()) return;
            setRounds((prev) => [...prev, r]);
            verifyAllocation({
              items: scenario.items,
              buyer_valuations: scenario.buyer_valuations,
              seller_valuations: scenario.seller_valuations,
              buyer_items: r.offer.buyer_items,
              seller_items: r.offer.seller_items,
              agreed: true,
              buyer_reservation: scenario.buyer_reservation,
              seller_reservation: scenario.seller_reservation,
            })
              .then((v) => {
                if (isCurrent() && !finalDoneRef.current) setLiveVerdict(v);
              })
              .catch(() => {});
          },
          onComplete: (res) => {
            if (!isCurrent()) return;
            finalDoneRef.current = true;
            setFinalResult(res);
            setLiveVerdict(res.verdict);
            setRunning(false);
          },
          onError: (msg) => {
            if (!isCurrent()) return;
            setError(msg);
            setRunning(false);
          },
        },
        controller.signal,
      );
    } catch (err) {
      if (!isCurrent()) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Negotiation failed.');
      setRunning(false);
    }
  };

  const maxVal = scenario
    ? Math.max(1, ...Object.values(scenario.buyer_valuations), ...Object.values(scenario.seller_valuations))
    : 1;

  return (
    <div>
      <div className="page-header">
        <div>
          <h2>Live Bartering Marketplace</h2>
          <p>Agents bargain under hidden private valuations while the mechanism-design auditor verifies every round.</p>
        </div>
        {finalResult && (
          <span className={`badge ${finalResult.status === 'agreed' ? 'badge-good' : 'badge-bad'}`}>
            {finalResult.status === 'agreed'
              ? `Deal Agreed · ${finalResult.total_rounds} Rounds`
              : `${finalResult.status.replace('_', ' ')} · ${finalResult.total_rounds} Rounds`}
          </span>
        )}
      </div>

      {/* Control Toolbar Card */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="form-grid">
          <div className="field">
            <label className="field-label">Scenario</label>
            <select
              value={selectedId}
              disabled={running}
              onChange={(e) => {
                setSelectedId(e.target.value);
                handleReset();
              }}
            >
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>{s.title}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label">Buyer Strategy</label>
            <select value={buyerStrategy} disabled={running} onChange={(e) => setBuyerStrategy(e.target.value as AgentStrategy)}>
              {STRATEGIES.map((st) => (
                <option key={st.value} value={st.value}>{st.label}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label">Seller Strategy</label>
            <select value={sellerStrategy} disabled={running} onChange={(e) => setSellerStrategy(e.target.value as AgentStrategy)}>
              {STRATEGIES.map((st) => (
                <option key={st.value} value={st.value}>{st.label}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label">LLM Provider</label>
            <select
              value={provider}
              disabled={running}
              onChange={(e) => {
                const p = e.target.value as LLMProvider;
                setProvider(p);
                setModelName(serverProviders[p]?.default_model || DEFAULT_MODEL[p]);
              }}
            >
              {PROVIDERS.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
          </div>
        </div>

        {provider !== 'simulated' && (
          <div className="form-grid" style={{ marginTop: 12 }}>
            <div className="field">
              <label className="field-label">Model ID</label>
              <input
                type="text"
                value={modelName}
                disabled={running}
                onChange={(e) => setModelName(e.target.value)}
                placeholder={DEFAULT_MODEL[provider]}
              />
            </div>
            <div className="field">
              <label className="field-label">
                API Key{' '}
                {serverHasKey && <span className="badge badge-good" style={{ marginLeft: 6 }}>Configured in .env</span>}
              </label>
              <input
                type="password"
                value={apiKey}
                disabled={running}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={serverHasKey ? 'Using server .env key (optional override)' : 'Enter API key'}
                autoComplete="off"
              />
            </div>
            {provider === 'openai_compatible' && (
              <div className="field">
                <label className="field-label">Base URL</label>
                <input
                  type="text"
                  value={baseUrl}
                  disabled={running}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="http://localhost:11434/v1"
                />
              </div>
            )}
          </div>
        )}

        <div className="toolbar-footer">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={auditorFeedback}
                disabled={running}
                onChange={(e) => setAuditorFeedback(e.target.checked)}
              />
              Enable non-leaking efficiency hints
            </label>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowValues(!showValues)}>
              {showValues ? 'Hide Private Valuations' : 'Show Private Valuations'}
            </button>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleReset}
              disabled={running || (rounds.length === 0 && !error)}
            >
              Reset
            </button>
            <button type="button" className="btn btn-primary" onClick={handleStart} disabled={running || !scenario || needsKey}>
              {running ? 'Negotiating…' : 'Start Negotiation'}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="alert alert-bad" role="alert">
          {error}
        </div>
      )}

      {/* Private Valuation Matrix */}
      {showValues && scenario && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div className="card-head">
            <div>
              <h3 className="card-title">Private Valuation Matrix (Auditor X-Ray)</h3>
              <span className="card-subtitle">
                {scenario.description} · Overlap {(scenario.valuation_overlap * 100).toFixed(0)}% · Max {scenario.max_rounds} rounds
              </span>
            </div>
            <span className="badge badge-neutral num">
              Walk-away: Buyer {scenario.buyer_reservation} · Seller {scenario.seller_reservation}
            </span>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Category</th>
                  <th>Buyer Private Value</th>
                  <th>Seller Private Value</th>
                  <th>Higher Valuer</th>
                </tr>
              </thead>
              <tbody>
                {scenario.items.map((item) => {
                  const bv = scenario.buyer_valuations[item.id] ?? 0;
                  const sv = scenario.seller_valuations[item.id] ?? 0;
                  return (
                    <tr key={item.id}>
                      <td><strong>{item.name}</strong></td>
                      <td><span className="badge badge-neutral">{item.category}</span></td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span className="num" style={{ width: 34, color: 'var(--buyer)', fontWeight: 600 }}>{bv.toFixed(0)}</span>
                          <div className="val-bar-track">
                            <div className="val-bar-fill-buyer" style={{ width: `${(bv / maxVal) * 100}%` }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <span className="num" style={{ width: 34, color: 'var(--seller)', fontWeight: 600 }}>{sv.toFixed(0)}</span>
                          <div className="val-bar-track">
                            <div className="val-bar-fill-seller" style={{ width: `${(sv / maxVal) * 100}%` }} />
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${bv >= sv ? 'badge-buyer' : 'badge-seller'}`}>
                          {bv > sv ? 'Buyer' : sv > bv ? 'Seller' : 'Tie'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main Workspace: Transcript + Verdict */}
      <div className="workspace-grid">
        <div className="card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Negotiation Transcript</h3>
              <span className="card-subtitle">Live structured offers and round-by-round fairness audit</span>
            </div>
            <span className="badge badge-neutral num">{rounds.length} rounds</span>
          </div>

          {rounds.length === 0 ? (
            <div className="empty-state">
              Click <strong>Start Negotiation</strong> above to run a live multi-agent negotiation and inspect each offer.
            </div>
          ) : (
            <div className="feed">
              {rounds.map((r) => (
                <div key={r.round_number} className={`msg-card ${r.speaker}`}>
                  <div className="msg-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className={`badge ${r.speaker === 'buyer' ? 'badge-buyer' : 'badge-seller'}`}>
                        Round {r.round_number} · {r.agent_name}
                      </span>
                      <span className="badge badge-neutral num">{ACTION_LABEL[r.offer.action]}</span>
                    </div>

                    <div style={{ display: 'flex', gap: 6 }}>
                      <span className={`badge ${r.is_pareto_at_offer ? 'badge-good' : 'badge-warn'}`}>
                        {r.is_pareto_at_offer ? 'Pareto-Optimal' : `Gap ${(r.efficiency_gap_at_offer * 100).toFixed(0)}%`}
                      </span>
                      <span className={`badge ${r.is_ef_at_offer ? 'badge-good' : 'badge-bad'}`}>
                        {r.is_ef_at_offer ? 'Envy-Free' : 'Envious'}
                      </span>
                    </div>
                  </div>

                  <p className="msg-body">{r.offer.message}</p>

                  {r.offer.reasoning_summary?.startsWith('[simulator fallback:') && (
                    <p style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 8 }}>
                      Fallback: model response timed out or failed validation; simulator supplied this move.
                    </p>
                  )}

                  <div className="bundle-grid">
                    <div className="bundle-line">
                      <strong style={{ color: 'var(--buyer)', minWidth: 48 }}>Buyer:</strong>
                      {r.offer.buyer_items.length === 0 ? (
                        <span style={{ color: 'var(--text-muted)' }}>None</span>
                      ) : (
                        r.offer.buyer_items.map((id) => (
                          <span key={id} className="chip">{itemNames[id] || id}</span>
                        ))
                      )}
                    </div>
                    <div className="bundle-line">
                      <strong style={{ color: 'var(--seller)', minWidth: 48 }}>Seller:</strong>
                      {r.offer.seller_items.length === 0 ? (
                        <span style={{ color: 'var(--text-muted)' }}>None</span>
                      ) : (
                        r.offer.seller_items.map((id) => (
                          <span key={id} className="chip">{itemNames[id] || id}</span>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="sticky-col">
          {liveVerdict ? (
            <VerdictPanel verdict={liveVerdict} rounds={rounds} />
          ) : (
            <div className="card">
              <div className="empty-state">
                The mechanism-design fairness verdict and Pareto frontier chart will appear here as soon as the first offer arrives.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

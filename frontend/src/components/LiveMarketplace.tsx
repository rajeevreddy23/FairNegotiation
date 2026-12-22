import React, { useEffect, useRef, useState } from 'react';
import { fetchScenarios, streamNegotiation, verifyAllocation } from '../api';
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
  { value: 'analytical', label: 'analytically' },
  { value: 'balanced', label: 'evenly' },
  { value: 'aggressive', label: 'aggressively' },
  { value: 'conceding', label: 'by conceding' },
  { value: 'unconstrained', label: 'without constraints' },
];

const PROVIDERS: { value: LLMProvider; label: string }[] = [
  { value: 'simulated', label: 'the built-in simulator' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'openai_compatible', label: 'an OpenAI-compatible service' },
];

const ENDPOINTS: { id: string; label: string; url: string; model: string }[] = [
  { id: 'openrouter', label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.1-8b-instruct:free' },
  { id: 'nvidia', label: 'NVIDIA NIM', url: 'https://integrate.api.nvidia.com/v1', model: 'nvidia/nemotron-3.5-bolt-e4b' },
  { id: 'ollama', label: 'Local Ollama', url: 'http://localhost:11434/v1', model: 'llama3.1' },
];

const DEFAULT_MODEL: Record<LLMProvider, string> = {
  simulated: 'fairnegotiate-sim-v1',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-4-5',
  gemini: 'gemini-2.5-flash',
  openai_compatible: 'llama3.1',
};

const ACTION_VERB: Record<OfferAction, string> = {
  propose: 'opens with',
  counter: 'counters with',
  accept: 'accepts',
  walk_away: 'walks away',
};

export const LiveMarketplace: React.FC = () => {
  const [scenarios, setScenarios] = useState<ScenarioConfig[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [buyerStrategy, setBuyerStrategy] = useState<AgentStrategy>('analytical');
  const [sellerStrategy, setSellerStrategy] = useState<AgentStrategy>('balanced');
  const [provider, setProvider] = useState<LLMProvider>('simulated');
  const [modelName, setModelName] = useState<string>(DEFAULT_MODEL.simulated);
  const [apiKey, setApiKey] = useState<string>('');
  const [endpointId, setEndpointId] = useState<string>('openrouter');
  const [baseUrl, setBaseUrl] = useState<string>(ENDPOINTS[0].url);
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

  // Cancel any in-flight negotiation when this tab is closed.
  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    fetchScenarios()
      .then((list) => {
        setScenarios(list);
        if (list.length > 0) setSelectedId(list[0].id);
      })
      .catch((err) => setError(`Could not reach the backend. Start it with "uvicorn app:app --port 8000". (${err.message})`));
  }, []);

  const scenario = scenarios.find((s) => s.id === selectedId) || null;
  const itemNames = Object.fromEntries((scenario?.items || []).map((i) => [i.id, i.name]));
  const names = (ids: string[]) => (ids.length ? ids.map((id) => itemNames[id] || id).join(', ') : 'nothing');

  const handleReset = () => {
    setRounds([]);
    setFinalResult(null);
    setLiveVerdict(null);
    setError(null);
  };

  const needsKey = provider !== 'simulated' && !apiKey.trim();

  const handleStart = async () => {
    if (!scenario) return;
    handleReset();
    if (needsKey) {
      setError('Enter an API key for this provider, or switch to the built-in simulator.');
      return;
    }
    finalDoneRef.current = false;
    setRunning(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const runId = ++runIdRef.current;
    const isCurrent = () => runIdRef.current === runId && !controller.signal.aborted;

    const common = {
      provider,
      model: provider === 'simulated' ? DEFAULT_MODEL.simulated : modelName.trim() || DEFAULT_MODEL[provider],
      api_key: apiKey.trim() || undefined,
      capability_level: 1.0,
    };
    const compat = provider === 'openai_compatible' ? { base_url: baseUrl.trim() } : {};
    const buyerConfig: AgentConfig = { role: 'buyer', name: 'Buyer', strategy: buyerStrategy, ...common, ...compat };
    const sellerConfig: AgentConfig = { role: 'seller', name: 'Seller', strategy: sellerStrategy, ...common, ...compat };

    try {
      await streamNegotiation(
        { scenario, buyer_config: buyerConfig, seller_config: sellerConfig, enable_auditor_feedback: auditorFeedback },
        {
          onRound: async (r) => {
            if (!isCurrent()) return;
            setRounds((prev) => [...prev, r]);
            try {
              const v = await verifyAllocation({
                items: scenario.items,
                buyer_valuations: scenario.buyer_valuations,
                seller_valuations: scenario.seller_valuations,
                buyer_items: r.offer.buyer_items,
                seller_items: r.offer.seller_items,
                agreed: true,
                buyer_reservation: scenario.buyer_reservation,
                seller_reservation: scenario.seller_reservation,
              });
              // Ignore late previews once the run has finished or been replaced.
              if (isCurrent() && !finalDoneRef.current) setLiveVerdict(v);
            } catch {
              // A missed preview only means the side panel lags one round.
            }
          },
          onComplete: (res) => {
            if (!isCurrent()) return;
            finalDoneRef.current = true;
            setFinalResult(res);
            setLiveVerdict(res.verdict);
          },
          onError: (msg) => {
            if (isCurrent()) setError(msg);
          },
        },
        controller.signal,
      );
    } catch (err) {
      if (isCurrent()) setError(err instanceof Error ? err.message : 'The negotiation failed.');
    } finally {
      if (runIdRef.current === runId) setRunning(false);
    }
  };

  const maxVal = scenario
    ? Math.max(1, ...scenario.items.map((i) => Math.max(scenario.buyer_valuations[i.id] ?? 0, scenario.seller_valuations[i.id] ?? 0)))
    : 1;

  const outcomeText = finalResult
    ? finalResult.status === 'agreed'
      ? `Agreed after ${finalResult.total_rounds} rounds.`
      : finalResult.status === 'walked_away'
      ? `No deal. A side walked away in round ${finalResult.total_rounds}.`
      : `No agreement within ${finalResult.total_rounds} rounds. The audit below covers the last offer on the table.`
    : null;

  return (
    <section className="section">
      <h2>Run a negotiation</h2>
      <p className="lede">
        Pick who plays how, then watch the offers arrive. The audit updates after every offer.
      </p>

      <p className="setup">
        The buyer negotiates{' '}
        <select aria-label="Buyer style" value={buyerStrategy} disabled={running} onChange={(e) => setBuyerStrategy(e.target.value as AgentStrategy)}>
          {STRATEGIES.map((st) => (
            <option key={st.value} value={st.value}>{st.label}</option>
          ))}
        </select>{' '}
        and the seller negotiates{' '}
        <select aria-label="Seller style" value={sellerStrategy} disabled={running} onChange={(e) => setSellerStrategy(e.target.value as AgentStrategy)}>
          {STRATEGIES.map((st) => (
            <option key={st.value} value={st.value}>{st.label}</option>
          ))}
        </select>
        . The deal is{' '}
        <select aria-label="Scenario" value={selectedId} disabled={running} onChange={(e) => { setSelectedId(e.target.value); handleReset(); }}>
          {scenarios.map((s) => (
            <option key={s.id} value={s.id}>{s.title}</option>
          ))}
        </select>
        , played by{' '}
        <select aria-label="Agent backend" value={provider} disabled={running} onChange={(e) => { const p = e.target.value as LLMProvider; setProvider(p); setModelName(p === 'openai_compatible' ? ENDPOINTS[0].model : DEFAULT_MODEL[p]); if (p === 'openai_compatible') setBaseUrl(ENDPOINTS[0].url); }}>
          {PROVIDERS.map((p) => (
            <option key={p.value} value={p.value}>{p.label}</option>
          ))}
        </select>
        .
      </p>

      {provider === 'openai_compatible' && (
        <div className="setup-extra">
          <label className="field">
            Service
            <select
              value={endpointId}
              disabled={running}
              onChange={(e) => {
                const ep = ENDPOINTS.find((x) => x.id === e.target.value) || ENDPOINTS[0];
                setEndpointId(ep.id);
                setBaseUrl(ep.url);
                setModelName(ep.model);
              }}
            >
              {ENDPOINTS.map((ep) => (
                <option key={ep.id} value={ep.id}>{ep.label}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Endpoint address
            <input type="text" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          </label>
        </div>
      )}

      {provider !== 'simulated' && (
        <div className="setup-extra">
          <label className="field">
            Model
            <input type="text" value={modelName} onChange={(e) => setModelName(e.target.value)} placeholder={DEFAULT_MODEL[provider]} />
          </label>
          <label className="field">
            API key (sent only to your own backend)
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" />
          </label>
        </div>
      )}

      <label className="check">
        <input type="checkbox" checked={auditorFeedback} disabled={running} onChange={(e) => setAuditorFeedback(e.target.checked)} />
        Let the auditor tell agents when an offer wastes value (it never reveals the other side&apos;s numbers)
      </label>

      <div className="actions">
        <button className="btn" onClick={handleStart} disabled={running || !scenario || needsKey}>
          {running ? 'Negotiating…' : 'Start negotiation'}
        </button>
        <button className="btn quiet" onClick={handleReset} disabled={running || (rounds.length === 0 && !error)}>
          Clear
        </button>
      </div>

      {scenario && (
        <p className="scenario-note num">
          {scenario.description} Overlap in what the two sides want: {(scenario.valuation_overlap * 100).toFixed(0)}%.
          Up to {scenario.max_rounds} rounds.
        </p>
      )}

      {error && <p className="problem" role="alert">{error}</p>}

      {scenario && (
        <div className="values">
          <div className="values-head">
            <div>
              <h3 className="block-title">What each side really values</h3>
              <p className="block-note">
                Each agent sees only its own numbers. The auditor sees both, and uses them to judge the result.
                Walk-away value: buyer {scenario.buyer_reservation}, seller {scenario.seller_reservation}.
              </p>
            </div>
            <button className="link" onClick={() => setShowValues(!showValues)}>
              {showValues ? 'Hide' : 'Show'}
            </button>
          </div>

          {showValues && (
            <div className="values-grid num">
              <div className="vrow head">
                <div>Item</div>
                <div className="mid"><span>Buyer</span><span>Seller</span></div>
                <div>Wants it more</div>
              </div>
              {scenario.items.map((item) => {
                const bv = scenario.buyer_valuations[item.id] ?? 0;
                const sv = scenario.seller_valuations[item.id] ?? 0;
                return (
                  <div className="vrow" key={item.id}>
                    <div className="name">
                      {item.name}
                      <small>{item.category}</small>
                    </div>
                    <div>
                      <div className="back2back">
                        <div className="l" style={{ width: `${(bv / maxVal) * 100}%` }} />
                        <div className="r" style={{ width: `${(sv / maxVal) * 100}%` }} />
                      </div>
                      <div className="vals-num"><span>{bv.toFixed(1)}</span><span>{sv.toFixed(1)}</span></div>
                    </div>
                    <div className="wins">{bv > sv ? 'Buyer' : sv > bv ? 'Seller' : 'Neither, equal'}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="split">
        <div>
          <h3 className="block-title">Offers so far</h3>

          {rounds.length === 0 ? (
            <p className="empty">
              Nothing yet. Start a negotiation and each offer will appear here with a plain check of whether it wastes
              value or leaves someone envious.
            </p>
          ) : (
            <div className="transcript">
              {rounds.map((r) => {
                const fallback = r.offer.reasoning_summary?.startsWith('[simulator fallback');
                return (
                  <article key={r.round_number} className={`turn ${r.speaker}`}>
                    <div className="turn-head">
                      Round {r.round_number}: <b>{r.agent_name}</b> {ACTION_VERB[r.offer.action]}
                    </div>
                    <p className="turn-msg">{r.offer.message}</p>
                    <p className="turn-take">
                      <b className="b">Buyer takes</b> {names(r.offer.buyer_items)}.<br />
                      <b className="s">Seller takes</b> {names(r.offer.seller_items)}.
                    </p>
                    <p className="turn-check num">
                      {r.is_pareto_at_offer ? (
                        <span className="ok">Efficient</span>
                      ) : (
                        <span className="no">Leaves {(r.efficiency_gap_at_offer * 100).toFixed(0)}% of the value unused</span>
                      )}
                      {'; '}
                      {r.is_ef_at_offer ? <span className="ok">envy-free</span> : <span className="no">someone would envy the other bundle</span>}
                      .
                    </p>
                    {fallback && (
                      <p className="turn-note">The model call failed, so the simulator made this move instead.</p>
                    )}
                  </article>
                );
              })}
              {outcomeText && <p className="outcome-line">{outcomeText}</p>}
            </div>
          )}
        </div>

        <div className="sticky">
          <h3 className="block-title">Audit</h3>
          {liveVerdict ? (
            <VerdictPanel verdict={liveVerdict} rounds={rounds} />
          ) : (
            <p className="empty">
              The audit appears once the first offer is made: whether it is efficient, who would envy whom, and where it
              sits among every possible split.
            </p>
          )}
        </div>
      </div>
    </section>
  );
};

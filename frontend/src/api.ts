import {
  AgentConfig,
  BenchmarkResult,
  FairnessVerdict,
  Item,
  NegotiationResult,
  NegotiationRound,
  ScenarioConfig,
} from './types';

/** Turns a FastAPI error body (string detail or list of validation errors) into readable text. */
async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    const d = body?.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d)) {
      return d
        .map((e: { msg?: string }) => (e?.msg || '').replace(/^Value error,\s*/, ''))
        .filter(Boolean)
        .join('; ') || fallback;
    }
  } catch {
    /* body was not JSON */
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function fetchScenarios(): Promise<ScenarioConfig[]> {
  const res = await fetch('/api/scenarios');
  if (!res.ok) throw new Error(await readError(res, 'Failed to load scenarios'));
  return res.json();
}

export async function fetchProviders(): Promise<Record<string, { configured: boolean; default_model: string }>> {
  const res = await fetch('/api/providers');
  if (!res.ok) return {};
  return res.json();
}

export async function verifyAllocation(payload: {
  items: Item[];
  buyer_valuations: Record<string, number>;
  seller_valuations: Record<string, number>;
  buyer_items: string[];
  seller_items: string[];
  agreed?: boolean;
  buyer_reservation?: number;
  seller_reservation?: number;
}): Promise<FairnessVerdict> {
  const res = await fetch('/api/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Verification failed'));
  return res.json();
}

export async function streamNegotiation(
  payload: {
    scenario: ScenarioConfig;
    buyer_config: AgentConfig;
    seller_config: AgentConfig;
    enable_auditor_feedback: boolean;
  },
  callbacks: {
    onRound: (round: NegotiationRound) => void;
    onComplete: (result: NegotiationResult) => void;
    onError: (msg: string) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch('/api/negotiate/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok || !res.body) {
    callbacks.onError(res.ok ? 'Negotiation stream returned no data' : await readError(res, 'Failed to start negotiation'));
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const part of parts) {
      const line = part.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;
      try {
        const evt = JSON.parse(jsonStr);
        if (evt.type === 'round') {
          callbacks.onRound(evt.data as NegotiationRound);
        } else if (evt.type === 'complete') {
          finished = true;
          callbacks.onComplete(evt.data as NegotiationResult);
        } else if (evt.type === 'error') {
          finished = true;
          callbacks.onError(evt.message || 'Unknown stream error');
        }
      } catch {
        // ignore partial chunk
      }
    }
  }
  if (!finished && !signal?.aborted) {
    callbacks.onError('The negotiation stream ended before a final verdict was received.');
  }
}

export async function runBenchmark(payload: {
  item_counts: number[];
  overlaps: number[];
  asymmetries: string[];
  trials_per_cell: number;
}): Promise<BenchmarkResult> {
  const res = await fetch('/api/benchmark/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await readError(res, 'Benchmark execution failed'));
  return res.json();
}

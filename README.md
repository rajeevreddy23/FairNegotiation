# FairNegotiate

**A Multi-Agent LLM Negotiation Framework with a Computed Pareto-Efficiency and Envy-Freeness Layer**

> Capstone Project — Department of Computer Science and Engineering, Mohan Babu University, Tirupati (2026–2027)  
> Batch No: A1-17 (`23102A040034`, `23102A040032`, `23102A040033`, `23102A040062`)  
> Guided by: Mr. G. Bala Gangadhar, M.Tech., (Ph.D.), Assistant Professor

---

## Architecture Overview

FairNegotiate decouples **fairness verification** from **negotiation strategy**, producing a model-agnostic fairness auditor across three layers:

1. **Negotiation Layer (`backend/fairnegotiate/agents.py`, `engine.py`)**  
   Buyer and Seller agents exchange structured natural-language offers (`propose`, `counter`, `accept`, `walk_away`) under **strictly private, hidden valuations**. Supports real LLM backends (OpenAI, Anthropic, Gemini, OpenAI-compatible) as well as a built-in multi-strategy simulator (`analytical`, `balanced`, `aggressive`, `conceding`, `unconstrained`).
2. **Mechanism-Design Verification Layer (`backend/fairnegotiate/verification.py`)**  
   Model-agnostic auditor that computes each party's true utility, exhaustively searches the $2^N$ allocation space to construct the **Pareto frontier**, and evaluates:
   - **Pareto Optimality** & **Efficiency Gap** (welfare left on the table relative to dominating Pareto allocations)
   - **Formal Envy-Freeness**: Strict Envy-Freeness (**EF**), Envy-Free up to One Item (**EF1**), and Envy-Free up to Any Item (**EFX**)
   - **Nash Social Welfare (NSW)**: $\sqrt{(U_B - d_B)(U_S - d_S)}$ and ratio to maximum feasible NSW
   - **Exploitation Detection**: Reservation threshold violations and severe asymmetric surplus capture
3. **Live Marketplace & Benchmarking Interface (`frontend/`)**  
   - **Live Marketplace**: Real-time SSE-streamed negotiation transcript, Auditor X-Ray private valuation matrix, and interactive Pareto frontier scatter plot with offer trajectory.
   - **Fairness Auditor**: Standalone model-agnostic auditor for evaluating any custom item valuation matrix and bundle split.
   - **Benchmark Suite (`backend/fairnegotiate/benchmark.py`, `solvers.py`)**: Benchmarks FairNegotiate against Unconstrained LLM negotiation and Classical Bargaining Solvers (Nash Bargaining, Kalai-Smorodinsky) across varying item counts, valuation overlaps, and capability asymmetries.

---

## Project Structure

```text
FairNegotiate/
├── backend/
│   ├── app.py                        # FastAPI server (REST + SSE streaming)
│   ├── requirements.txt              # Python dependencies
│   ├── fairnegotiate/
│   │   ├── models.py                 # Pydantic schemas
│   │   ├── verification.py           # Exact Pareto, EF/EF1/EFX, NSW, Efficiency Gap auditor
│   │   ├── solvers.py                # Classical Nash, Utilitarian, Kalai-Smorodinsky solvers
│   │   ├── agents.py                 # LLM & Strategic Simulated negotiators
│   │   ├── engine.py                 # Multi-round negotiation orchestrator
│   │   ├── scenarios.py              # Preset & synthetic benchmark scenarios
│   │   └── benchmark.py              # Automated benchmark runner
│   └── tests/
│       └── test_fairnegotiate.py     # Pytest suite
└── frontend/
    ├── package.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx
        ├── api.ts
        ├── types.ts
        └── components/
            ├── LiveMarketplace.tsx
            ├── FairnessAuditor.tsx
            ├── BenchmarkSuite.tsx
            ├── VerdictPanel.tsx
            └── ParetoChart.tsx
```

---

## Running Locally

### 1. Backend (FastAPI)

```bash
cd backend
pip install -r requirements.txt
uvicorn app:app --reload --port 8000
```

Run tests:

```bash
python -m pytest backend/tests -v
```

### 2. Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. The dev server proxies `/api` to the backend on port 8000, so start the backend first.

### Notes

- Requests are validated: item ids must be unique, every item needs a non-negative valuation for both parties, the benchmark accepts 2–12 items, overlaps in [0, 1] and `symmetric`/`asymmetric` only.
- Real LLM backends (OpenAI, Anthropic, Gemini, OpenAI-compatible) require an API key. If a provider call fails mid-run, the move is replayed by the simulator and tagged `[simulator fallback: …]` in the transcript.
- `base_url` (OpenAI-compatible agents) must be `https://` to a public host, or `http://localhost` for a local model server. Private and link-local IP addresses are refused. Hostnames are not resolved before the request, so a hostname that points at a private address is not caught; keep the backend off untrusted networks.
- Default models: OpenAI `gpt-4o-mini`, Anthropic `claude-haiku-4-5`, Gemini `gemini-2.5-flash`, local `llama3.1`.
- Tests: `python -m pytest backend/tests -v` (44 tests; HTTP for LLM providers is mocked, so no API keys are needed).

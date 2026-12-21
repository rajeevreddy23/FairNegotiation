# Audit fixes (backend)

- models.py: validation for scenarios, verify and negotiate requests (unique item ids, complete non-negative valuations, correct agent roles, API key required for non-simulated providers) and for benchmark requests (item_counts 2..12, overlaps 0..1, known asymmetries, size cap).
- verification.py: duplicate item ids inside a bundle are rejected (they were silently double-counted).
- agents.py: when an LLM call fails or has no key, the simulator fallback is now tagged in reasoning_summary.
- app.py: benchmark ValueError returns 400.
- engine.py: removed unused import.
- tests/test_api_validation.py added (19 tests pass in total).
- tests/conftest.py added so pytest works from the repo root and from backend/.

# Frontend
- api.ts: readable error messages for validation errors, stream abort support, error if the stream ends without a verdict.
- LiveMarketplace.tsx: run can no longer get stuck on "Negotiating...", late verify calls cannot overwrite the final verdict, scenario locked while running, API key required for real LLM backends.
- FairnessAuditor.tsx: 15-item cap (exact search limit) and negative values clamped to 0.

# Latest pass
- Provider default models fixed: the UI sent one model name for every provider, so Anthropic and Gemini always fell back to the simulator.
- base_url is validated (https to public hosts, or http://localhost only; private IPs refused) to stop the server being used to reach internal services.
- tests/test_llm_providers.py added: OpenAI, Anthropic and Gemini request shape, parsing, error fallback and URL validation (44 tests total).

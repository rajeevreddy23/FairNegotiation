from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
from typing import AsyncGenerator, Dict, List

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles

load_dotenv(Path(__file__).resolve().parent / ".env")

from fairnegotiate.benchmark import run_benchmark_suite
from fairnegotiate.engine import run_negotiation, stream_negotiation
from fairnegotiate.models import (
    Allocation,
    BenchmarkRequest,
    BenchmarkResult,
    FairnessVerdict,
    NegotiationRequest,
    NegotiationResult,
    ScenarioConfig,
    VerifyRequest,
)
from fairnegotiate.scenarios import get_preset_scenarios
from fairnegotiate.verification import verify_outcome

app = FastAPI(
    title="FairNegotiate API",
    description="Multi-Agent LLM Negotiation Framework with Computed Pareto-Efficiency and Envy-Freeness Layer",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict:
    return {"status": "ok", "service": "fairnegotiate-backend"}


@app.get("/api/providers")
async def list_providers() -> Dict[str, dict]:
    return {
        "simulated": {"configured": True, "default_model": "fairnegotiate-sim-v1"},
        "openrouter": {
            "configured": bool(os.getenv("OPENROUTER_API_KEY", "").strip()),
            "default_model": os.getenv("OPENROUTER_MODEL", "openai/gpt-4o-mini"),
        },
        "nvidia": {
            "configured": bool(os.getenv("NVIDIA_API_KEY", "").strip()),
            "default_model": os.getenv("NVIDIA_MODEL", "qwen/qwen4-35b-a3b"),
        },
        "openai": {
            "configured": bool(os.getenv("OPENAI_API_KEY", "").strip()),
            "default_model": "gpt-4o-mini",
        },
        "anthropic": {
            "configured": bool(os.getenv("ANTHROPIC_API_KEY", "").strip()),
            "default_model": "claude-3-5-sonnet-latest",
        },
        "gemini": {
            "configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
            "default_model": "gemini-2.5-flash",
        },
        "openai_compatible": {
            "configured": bool(os.getenv("OPENAI_API_KEY", "").strip()),
            "default_model": "gpt-4o-mini",
        },
    }


@app.get("/api/scenarios", response_model=List[ScenarioConfig])
async def list_scenarios() -> List[ScenarioConfig]:
    return get_preset_scenarios()


@app.post("/api/verify", response_model=FairnessVerdict)
async def verify_allocation(req: VerifyRequest) -> FairnessVerdict:
    try:
        return verify_outcome(
            items=req.items,
            buyer_valuations=req.buyer_valuations,
            seller_valuations=req.seller_valuations,
            allocation=Allocation(buyer_items=req.buyer_items, seller_items=req.seller_items),
            agreed=req.agreed,
            buyer_reservation=req.buyer_reservation,
            seller_reservation=req.seller_reservation,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/negotiate", response_model=NegotiationResult)
async def negotiate_sync(req: NegotiationRequest) -> NegotiationResult:
    try:
        return await run_negotiation(
            scenario=req.scenario,
            buyer_config=req.buyer_config,
            seller_config=req.seller_config,
            enable_auditor_feedback=req.enable_auditor_feedback,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/negotiate/stream")
async def negotiate_stream(req: NegotiationRequest) -> StreamingResponse:
    async def event_generator() -> AsyncGenerator[str, None]:
        try:
            async for event in stream_negotiation(
                scenario=req.scenario,
                buyer_config=req.buyer_config,
                seller_config=req.seller_config,
                enable_auditor_feedback=req.enable_auditor_feedback,
            ):
                yield f"data: {json.dumps(event)}\n\n"
                await asyncio.sleep(0.18)
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.post("/api/benchmark/run", response_model=BenchmarkResult)
async def benchmark_run(req: BenchmarkRequest) -> BenchmarkResult:
    try:
        return await run_benchmark_suite(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


_FRONTEND_DIST = Path(__file__).resolve().parents[1] / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=str(_FRONTEND_DIST), html=True), name="frontend")

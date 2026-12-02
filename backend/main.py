from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Any, Dict, List
import numpy as np
from engine import run_extrapolation, calibrate_mode2_physics
import os
from fastapi.staticfiles import StaticFiles
import math

app = FastAPI(title="Speed-Power Draft Extrapolator API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CalculationRequest(BaseModel):
    payload: Dict[str, Any]


class CalibrationRequest(BaseModel):
    payload: Dict[str, Any]
    benchmarks: List[Dict[str, Any]]


def clean_numpy(obj):
    if isinstance(obj, np.ndarray):
        return [clean_numpy(i) for i in obj.tolist()]
    if isinstance(obj, (bool, np.bool_)):
        return bool(obj)
    if isinstance(obj, (float, np.floating)):
        val = float(obj)
        return None if (math.isnan(val) or math.isinf(val)) else val
    if isinstance(obj, (int, np.integer)):
        return int(obj)
    if isinstance(obj, dict):
        return {k: clean_numpy(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean_numpy(i) for i in obj]
    return obj

@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/api/calculate")
def calculate(req: CalculationRequest):
    try:
        return clean_numpy(run_extrapolation(req.payload))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/calibrate")
def calibrate(req: CalibrationRequest):
    try:
        return clean_numpy(calibrate_mode2_physics(req.payload, req.benchmarks))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


if os.path.isdir("static"):
    app.mount("/", StaticFiles(directory="static", html=True), name="static")
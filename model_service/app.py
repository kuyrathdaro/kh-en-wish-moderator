"""Internal model service: text in, score out. Only the API should call it."""

import os
from contextlib import asynccontextmanager
from typing import Annotated

import joblib
from fastapi import FastAPI, Request
from pydantic import BaseModel, StringConstraints


class BaselineModel:
    def __init__(self, path: str):
        # joblib files can run code when loaded: only load models you trained.
        saved = joblib.load(path)
        self.pipeline = saved["pipeline"]
        self.version = saved["version"]
        self.metrics = None

    def score(self, text: str) -> float:
        return float(self.pipeline.predict_proba([text])[0, 1])


def load_model():
    """MODEL is a .joblib file, local folder, or Hugging Face / ModelScope / Kaggle model ID."""
    source = os.getenv("MODEL", "")
    if source.endswith(".joblib"):
        return BaselineModel(source)
    from model_service.xlmr import BASE_MODEL, XlmrModel  # slow import, baseline skips it

    return XlmrModel(
        source or BASE_MODEL,
        os.getenv("MODEL_REVISION") or None,
        hub=os.getenv("MODEL_HUB") or None,
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.model = load_model()
    yield


app = FastAPI(
    title="Model service",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


class PredictRequest(BaseModel):
    text: Annotated[str, StringConstraints(max_length=2000)]


class PredictResponse(BaseModel):
    score: float
    model_version: str


@app.get("/health")
def health(request: Request) -> dict:
    model = getattr(request.app.state, "model", None)
    return {"status": "ok", "model_version": getattr(model, "version", None)}


@app.get("/metrics")
def metrics(request: Request) -> dict:
    model = getattr(request.app.state, "model", None)
    return {
        "model_version": getattr(model, "version", None),
        "metrics": getattr(model, "metrics", None),
    }


@app.post("/predict")
def predict(body: PredictRequest, request: Request) -> PredictResponse:
    model = request.app.state.model
    return PredictResponse(score=model.score(body.text), model_version=model.version)

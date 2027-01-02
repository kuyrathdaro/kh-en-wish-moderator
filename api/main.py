"""Public API: checks the key and input, asks the model service, applies the threshold."""

import json
import logging
import math
import os
import secrets
import time
from collections import deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints

from api import admin
from api.store import HubFiles, LocalFiles, Store

MODEL_URL = os.getenv("MODEL_URL", "http://localhost:8001")
API_KEY = os.getenv("API_KEY", "")
THRESHOLD = float(os.getenv("THRESHOLD", "0.5"))
PAGE_CHECKS_PER_MINUTE = int(os.getenv("PAGE_CHECKS_PER_MINUTE", "60"))
PAGE_CHECKS_PER_IP_PER_MINUTE = int(os.getenv("PAGE_CHECKS_PER_IP_PER_MINUTE", "20"))
TRUST_PROXY_HOPS = int(os.getenv("TRUST_PROXY_HOPS", "1"))
ADMIN_MAX_FAILURES_PER_IP = int(os.getenv("ADMIN_MAX_FAILURES_PER_IP", "5"))
ADMIN_LOCKOUT_SECONDS = int(os.getenv("ADMIN_LOCKOUT_SECONDS", "300"))
API_KEY_MAX_FAILURES_PER_IP = int(os.getenv("API_KEY_MAX_FAILURES_PER_IP", "20"))
API_KEY_LOCKOUT_SECONDS = int(os.getenv("API_KEY_LOCKOUT_SECONDS", "300"))
ENABLE_DOCS = os.getenv("ENABLE_DOCS", "").strip().lower() in ("1", "true", "yes")
MAX_TRACKED_IPS = 2000
MAX_BODY_BYTES = 512 * 1024
MAX_IMPORT_BODY_BYTES = 6 * 1024 * 1024
# Where the pages are hosted, if not here: "https://my-site.netlify.app", comma-separated.
WEB_ORIGINS = [o.strip().rstrip("/") for o in os.getenv("WEB_ORIGINS", "").split(",") if o.strip()]
WEB_DIR = Path(__file__).parent.parent / "web" / "dist"

# app.py sets this to run the model in the same process instead of at MODEL_URL.
model_transport: httpx.AsyncBaseTransport | None = None

log = logging.getLogger("uvicorn.error")


def open_store() -> Store:
    repo = os.getenv("DATA_REPO")
    if repo:
        allow_public = os.getenv("ALLOW_PUBLIC_DATA_REPO", "").strip().lower() in ("1", "true", "yes")
        if allow_public:
            log.warning(
                "ALLOW_PUBLIC_DATA_REPO is enabled: do not save real private messages in %s", repo
            )
        return Store(HubFiles(repo, os.environ["HF_TOKEN"], allow_public=allow_public))
    log.warning("DATA_REPO is not set: admin changes stay on this machine's disk only")
    return Store(LocalFiles(Path(os.getenv("DATA_DIR", "data/private/admin"))))


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.store = open_store()
    if not API_KEY and not app.state.store.has_api_keys():
        log.warning("API_KEY is not set: /v1/check is off, only the web page works")
    app.state.page_checks = deque()
    app.state.page_checks_by_ip = {}
    app.state.admin_auth_failures = {}
    app.state.api_auth_failures = {}
    async with httpx.AsyncClient(
        base_url=MODEL_URL, timeout=10, transport=model_transport
    ) as client:
        app.state.model_client = client
        yield


def _security_headers(path: str) -> list[tuple[bytes, bytes]]:
    headers = [
        (b"x-content-type-options", b"nosniff"),
        (b"referrer-policy", b"no-referrer"),
        (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
    ]
    if path.startswith(("/admin/api", "/v1/", "/web/check")) or path in ("/admin", "/admin/"):
        headers.append((b"cache-control", b"no-store"))
    return headers


class SecurityAndSizeMiddleware:
    """Adds baseline security headers and caps incoming request body sizes."""

    def __init__(self, app):
        self.app = app

    async def _send_413(self, send, path: str) -> None:
        body = json.dumps({"detail": "Request body too large"}).encode("utf-8")
        headers = [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode("ascii")),
            *_security_headers(path),
        ]
        await send({"type": "http.response.start", "status": 413, "headers": headers})
        await send({"type": "http.response.body", "body": body})

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "")
        method = scope.get("method", "").upper()
        limit = MAX_IMPORT_BODY_BYTES if path.startswith("/admin/api/examples/import") else MAX_BODY_BYTES
        sec_headers = _security_headers(path)

        if method in ("POST", "PUT", "PATCH"):
            for name, value in scope.get("headers", []):
                if name.lower() == b"content-length":
                    try:
                        if int(value) > limit:
                            await self._send_413(send, path)
                            return
                    except ValueError:
                        pass

            chunks: list[dict] = []
            received = 0
            while True:
                message = await receive()
                if message["type"] != "http.request":
                    chunks.append(message)
                    break
                received += len(message.get("body", b""))
                if received > limit:
                    await self._send_413(send, path)
                    return
                chunks.append(message)
                if not message.get("more_body", False):
                    break

            pending = deque(chunks)

            async def replay_receive():
                if pending:
                    return pending.popleft()
                return await receive()

            app_receive = replay_receive
        else:
            app_receive = receive

        no_store = any(k == b"cache-control" for k, _ in sec_headers)

        async def send_with_headers(message) -> None:
            if message["type"] == "http.response.start":
                existing = list(message.get("headers", []))
                if no_store:
                    existing = [(k, v) for k, v in existing if k.lower() != b"cache-control"]
                present = {k.lower() for k, _ in existing}
                for key, val in sec_headers:
                    if key not in present:
                        existing.append((key, val))
                message = {**message, "headers": existing}
            await send(message)

        await self.app(scope, app_receive, send_with_headers)


app = FastAPI(
    title="Khmer/English Wish Moderator",
    lifespan=lifespan,
    docs_url="/docs" if ENABLE_DOCS else None,
    redoc_url="/redoc" if ENABLE_DOCS else None,
    openapi_url="/openapi.json" if ENABLE_DOCS else None,
)
# Inner first, CORSMiddleware outermost so CORS headers apply even on 413/preflight responses.
app.add_middleware(SecurityAndSizeMiddleware)
# Only the pages' own address may call this from a browser. Servers are not affected.
app.add_middleware(
    CORSMiddleware,
    allow_origins=WEB_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-Admin-Password", "X-API-Key"],
    expose_headers=["Retry-After", "X-RateLimit-Limit", "X-RateLimit-Remaining"],
)


def _origin_of(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}".lower() if parts.scheme and parts.netloc else ""


def _client_ip(request: Request) -> str:
    if TRUST_PROXY_HOPS > 0:
        forwarded = request.headers.get("x-forwarded-for", "")
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        if parts:
            return parts[-TRUST_PROXY_HOPS] if len(parts) >= TRUST_PROXY_HOPS else parts[0]
    return request.client.host if request.client else "unknown"


def _prune_ip_map(mapping: dict[str, deque], now: float, window: int, current_ip: str) -> None:
    if len(mapping) < MAX_TRACKED_IPS:
        return
    stale = [k for k, q in mapping.items() if k != current_ip and (not q or now - q[-1] > window)]
    for k in stale:
        del mapping[k]
    if len(mapping) >= MAX_TRACKED_IPS and current_ip not in mapping:
        oldest = sorted(
            ((q[-1] if q else 0.0, k) for k, q in mapping.items() if k != current_ip)
        )
        for _, k in oldest[: len(mapping) - MAX_TRACKED_IPS + 1]:
            del mapping[k]


def _get_failure_map(app_state, attr: str) -> dict[str, deque]:
    mapping = getattr(app_state, attr, None)
    if mapping is None:
        mapping = {}
        setattr(app_state, attr, mapping)
    return mapping


def check_auth_lockout(
    failures_map: dict[str, deque], ip: str, max_failures: int, window: int
) -> None:
    now = time.monotonic()
    recent = failures_map.get(ip)
    if not recent:
        return
    while recent and now - recent[0] > window:
        recent.popleft()
    if not recent:
        failures_map.pop(ip, None)
        return
    if len(recent) >= max_failures:
        retry_after = max(1, math.ceil(window - (now - recent[0])))
        raise HTTPException(
            429,
            f"Too many failed attempts, try again in {retry_after} seconds",
            headers={"Retry-After": str(retry_after)},
        )


def record_auth_failure(failures_map: dict[str, deque], ip: str, window: int) -> None:
    now = time.monotonic()
    _prune_ip_map(failures_map, now, window, ip)
    recent = failures_map.setdefault(ip, deque())
    while recent and now - recent[0] > window:
        recent.popleft()
    recent.append(now)


def clear_auth_failures(failures_map: dict[str, deque], ip: str) -> None:
    failures_map.pop(ip, None)


def require_key(request: Request, x_api_key: Annotated[str, Header()] = "") -> None:
    store: Store = request.app.state.store
    has_env_key = bool(API_KEY)
    has_stored_keys = store.has_api_keys()
    if not has_env_key and not has_stored_keys:
        raise HTTPException(503, "API_KEY is not set on the server")
    failures = _get_failure_map(request.app.state, "api_auth_failures")
    ip = _client_ip(request)
    check_auth_lockout(failures, ip, API_KEY_MAX_FAILURES_PER_IP, API_KEY_LOCKOUT_SECONDS)
    env_ok = has_env_key and secrets.compare_digest(x_api_key.encode(), API_KEY.encode())
    if not env_ok and not store.verify_api_key(x_api_key):
        record_auth_failure(failures, ip, API_KEY_LOCKOUT_SECONDS)
        raise HTTPException(401, "Missing or wrong X-API-Key")
    clear_auth_failures(failures, ip)


def limit_page(request: Request, response: Response) -> None:
    """Protect /web/check: enforce allowed web origin plus per-IP and global caps."""
    if WEB_ORIGINS:
        caller = _origin_of(request.headers.get("origin", "")) or _origin_of(
            request.headers.get("referer", "")
        )
        same_origin = f"{request.url.scheme}://{request.url.netloc}".lower()
        allowed = {origin.lower() for origin in WEB_ORIGINS} | {same_origin}
        if caller not in allowed:
            raise HTTPException(403, "Use /v1/check with X-API-Key for direct API calls")

    now = time.monotonic()
    recent = request.app.state.page_checks
    while recent and now - recent[0] > 60:
        recent.popleft()

    by_ip: dict[str, deque] = request.app.state.page_checks_by_ip
    ip = _client_ip(request)
    _prune_ip_map(by_ip, now, 60, ip)
    ip_recent = by_ip.setdefault(ip, deque())
    while ip_recent and now - ip_recent[0] > 60:
        ip_recent.popleft()

    if len(ip_recent) >= PAGE_CHECKS_PER_IP_PER_MINUTE:
        retry_after = max(1, math.ceil(60 - (now - ip_recent[0])))
        raise HTTPException(
            429,
            f"Too many checks, try again in {retry_after} seconds",
            headers={"Retry-After": str(retry_after)},
        )
    if len(recent) >= PAGE_CHECKS_PER_MINUTE:
        retry_after = max(1, math.ceil(60 - (now - recent[0])))
        raise HTTPException(
            429,
            f"Too many checks, try again in {retry_after} seconds",
            headers={"Retry-After": str(retry_after)},
        )

    recent.append(now)
    ip_recent.append(now)
    remaining = max(
        0,
        min(
            PAGE_CHECKS_PER_IP_PER_MINUTE - len(ip_recent),
            PAGE_CHECKS_PER_MINUTE - len(recent),
        ),
    )
    effective_limit = min(PAGE_CHECKS_PER_IP_PER_MINUTE, PAGE_CHECKS_PER_MINUTE)
    response.headers["X-RateLimit-Limit"] = str(effective_limit)
    response.headers["X-RateLimit-Remaining"] = str(remaining)


CheckedText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class CheckRequest(BaseModel):
    text: CheckedText


class CheckResponse(BaseModel):
    score: float
    flagged: bool
    reason: Literal["word_list", "model"]
    model_version: str | None


class BatchCheckRequest(BaseModel):
    texts: Annotated[list[CheckedText], Field(min_length=1, max_length=50)]


class BatchCheckResponse(BaseModel):
    results: list[CheckResponse]


@app.get("/health")
async def health(request: Request) -> dict:
    model_version = None
    try:
        reply = await request.app.state.model_client.get("/health", timeout=2)
        if reply.is_success:
            model_version = reply.json().get("model_version")
    except httpx.HTTPError:
        pass
    return {"status": "ok", "model_version": model_version}


async def score_text(text: str, request: Request) -> CheckResponse:
    state = request.app.state
    try:
        reply = await state.model_client.post("/predict", json={"text": text})
        reply.raise_for_status()
    except httpx.HTTPError as error:
        # Log the kind of failure only, never the message being checked.
        log.error("model service failed: %s", type(error).__name__)
        raise HTTPException(503, "Model unavailable, it may still be starting") from None
    result = reply.json()
    return CheckResponse(
        score=round(result["score"], 4),
        flagged=result["score"] >= THRESHOLD,
        reason="model",
        model_version=result["model_version"],
    )


@app.post("/web/check", dependencies=[Depends(limit_page)], include_in_schema=False)
@app.post("/v1/check", dependencies=[Depends(require_key)])
async def check(body: CheckRequest, request: Request) -> CheckResponse:
    return await score_text(body.text, request)


@app.post("/v1/check/batch", dependencies=[Depends(require_key)])
async def check_batch(body: BatchCheckRequest, request: Request) -> BatchCheckResponse:
    return BatchCheckResponse(results=[await score_text(text, request) for text in body.texts])


app.include_router(admin.router)

# Last, so the routes above win over files. Missing until the page is built.
if WEB_DIR.is_dir():

    @app.get("/admin", include_in_schema=False)
    @app.get("/admin/", include_in_schema=False)
    def admin_page() -> FileResponse:
        return FileResponse(WEB_DIR / "index.html")

    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")

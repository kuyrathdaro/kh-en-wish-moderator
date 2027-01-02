import os
import subprocess
import sys

import httpx
import pytest
from fastapi.testclient import TestClient

from api import main

KEY = "test-key"


@pytest.fixture
def make_client(monkeypatch, tmp_path):
    """A client whose model service is replaced by the given handler."""
    clients = []
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.delenv("DATA_REPO", raising=False)

    def make(handler, api_key=KEY):
        monkeypatch.setattr(main, "API_KEY", api_key)
        client = TestClient(main.app, headers={"X-API-Key": KEY})
        client.__enter__()
        clients.append(client)
        main.app.state.model_client = httpx.AsyncClient(
            base_url="http://model", transport=httpx.MockTransport(handler)
        )
        return client

    yield make
    for client in clients:
        client.__exit__(None, None, None)


def scores(value):
    return lambda request: httpx.Response(200, json={"score": value, "model_version": "test"})


@pytest.mark.parametrize(("value", "flagged"), [(0.9, True), (0.5, True), (0.1, False)])
def test_flags_at_or_above_threshold(make_client, value, flagged):
    reply = make_client(scores(value)).post("/v1/check", json={"text": "hi"})
    assert reply.status_code == 200
    assert reply.json() == {"score": value, "flagged": flagged, "reason": "model", "model_version": "test"}


@pytest.mark.parametrize("text", ["", "   ", "a" * 2001])
def test_rejects_empty_or_too_long_text(make_client, text):
    assert make_client(scores(0.1)).post("/v1/check", json={"text": text}).status_code == 422


@pytest.mark.parametrize("key", ["", "wrong", "\u00e9"])
def test_refuses_a_missing_or_wrong_key(make_client, key):
    headers = {"X-API-Key": key.encode()}
    reply = make_client(scores(0.1)).post("/v1/check", json={"text": "hi"}, headers=headers)
    assert reply.status_code == 401


def test_v1_is_off_when_the_server_has_no_key(make_client):
    client = make_client(scores(0.1), api_key="")
    assert client.post("/v1/check", json={"text": "hi"}).status_code == 503


def test_page_needs_no_key_but_is_limited(make_client, monkeypatch):
    monkeypatch.setattr(main, "PAGE_CHECKS_PER_MINUTE", 2)
    client = make_client(scores(0.1), api_key="")
    codes = [client.post("/web/check", json={"text": "hi"}).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_model_failure_becomes_503(make_client):
    client = make_client(lambda request: httpx.Response(500))
    assert client.post("/v1/check", json={"text": "hi"}).status_code == 503


@pytest.mark.skipif(not main.WEB_DIR.is_dir(), reason="page not built: npm run build in web/")
def test_serves_the_web_page(make_client):
    client = make_client(scores(0.1))
    for path in ("/", "/admin"):
        reply = client.get(path)
        assert reply.status_code == 200
        assert "wish moderator" in reply.text.lower()


def test_only_the_pages_address_may_call_from_a_browser():
    # Settings are read at import, so check them in a fresh process.
    code = """
from fastapi.testclient import TestClient
from api.main import app
client = TestClient(app)
def allowed(origin):
    ask = {"Origin": origin, "Access-Control-Request-Method": "POST",
           "Access-Control-Request-Headers": "content-type,x-admin-password"}
    return client.options("/admin/api/examples", headers=ask).headers.get("access-control-allow-origin")
assert allowed("https://me.netlify.app") == "https://me.netlify.app"
assert allowed("https://evil.example") is None
"""
    env = {**os.environ, "WEB_ORIGINS": "https://me.netlify.app/, https://other.example"}
    subprocess.run([sys.executable, "-c", code], env=env, cwd=main.WEB_DIR.parent.parent, check=True)


def test_health_reports_model_version(make_client):
    reply = make_client(
        lambda request: httpx.Response(200, json={"status": "ok", "model_version": "xlmr-test@main"})
    ).get("/health")
    assert reply.status_code == 200
    assert reply.json() == {"status": "ok", "model_version": "xlmr-test@main"}

    def down(request):
        raise httpx.ConnectError("down")

    reply = make_client(down).get("/health")
    assert reply.status_code == 200
    assert reply.json() == {"status": "ok", "model_version": None}


def test_per_ip_rate_limit_and_retry_after_header(make_client, monkeypatch):
    monkeypatch.setattr(main, "PAGE_CHECKS_PER_IP_PER_MINUTE", 2)
    monkeypatch.setattr(main, "PAGE_CHECKS_PER_MINUTE", 10)
    client = make_client(scores(0.1), api_key="")

    r1 = client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "1.2.3.4"})
    r2 = client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "1.2.3.4"})
    r3 = client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "1.2.3.4"})
    assert (r1.status_code, r2.status_code, r3.status_code) == (200, 200, 429)
    assert r1.headers["X-RateLimit-Limit"] == "2"
    assert r1.headers["X-RateLimit-Remaining"] == "1"
    assert r2.headers["X-RateLimit-Remaining"] == "0"
    assert int(r3.headers["Retry-After"]) >= 1

    # Different visitor IP is not blocked by the first IP.
    other = client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "5.6.7.8"})
    assert other.status_code == 200


def test_web_check_enforces_web_origins_when_configured(make_client, monkeypatch):
    monkeypatch.setattr(main, "WEB_ORIGINS", ["https://my-site.netlify.app"])
    client = make_client(scores(0.1), api_key="")

    assert client.post("/web/check", json={"text": "hi"}).status_code == 403
    assert (
        client.post(
            "/web/check",
            json={"text": "hi"},
            headers={"Origin": "https://evil.example"},
        ).status_code
        == 403
    )
    ok = client.post(
        "/web/check",
        json={"text": "hi"},
        headers={"Origin": "https://my-site.netlify.app"},
    )
    assert ok.status_code == 200


def test_v1_batch_check_scores_all_and_validates_size(make_client):
    client = make_client(scores(0.2))
    assert client.post("/v1/check/batch", json={"texts": ["hi"]}, headers={"X-API-Key": ""}).status_code == 401
    assert client.post("/v1/check/batch", json={"texts": []}).status_code == 422
    assert client.post("/v1/check/batch", json={"texts": ["hi"] * 51}).status_code == 422

    reply = client.post(
        "/v1/check/batch",
        json={"texts": ["សូមជូនពរ", "អាឆ្កែ"]},
    )
    assert reply.status_code == 200
    assert reply.json() == {
        "results": [
            {"score": 0.2, "flagged": False, "reason": "model", "model_version": "test"},
            {"score": 0.2, "flagged": False, "reason": "model", "model_version": "test"},
        ]
    }



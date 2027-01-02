import json
import os
import subprocess
import sys
from collections import deque
from urllib.parse import quote

import httpx
import pytest
import torch
from fastapi.testclient import TestClient

from api import admin, main
from model_service import app as model_app
from model_service import xlmr

ADMIN_PW = "super-secret-password-123"
API_KEY = "test-api-key"


@pytest.fixture
def client(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "API_KEY", API_KEY)
    monkeypatch.setattr(admin, "ADMIN_PASSWORD", ADMIN_PW)
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.delenv("DATA_REPO", raising=False)
    with TestClient(main.app) as test_client:
        main.app.state.model_client = httpx.AsyncClient(
            base_url="http://model",
            transport=httpx.MockTransport(
                lambda request: httpx.Response(200, json={"score": 0.1, "model_version": "test"})
            ),
        )
        yield test_client


def _admin_headers(password=ADMIN_PW, xff=None):
    headers = {"X-Admin-Password": quote(password)}
    if xff:
        headers["X-Forwarded-For"] = xff
    return headers


def test_admin_login_brute_force_lockout_and_reset(client, monkeypatch):
    monkeypatch.setattr(main, "ADMIN_MAX_FAILURES_PER_IP", 3)
    monkeypatch.setattr(main, "ADMIN_LOCKOUT_SECONDS", 60)

    # First 2 wrong attempts count toward lockout, then a valid login clears the counter.
    for _ in range(2):
        assert client.get("/admin/api/data", headers=_admin_headers("wrong", "1.1.1.1")).status_code == 401
    assert client.get("/admin/api/data", headers=_admin_headers(ADMIN_PW, "1.1.1.1")).status_code == 200

    # 3 consecutive wrong attempts lock out 1.1.1.1 with 429 + Retry-After.
    for _ in range(3):
        assert client.get("/admin/api/data", headers=_admin_headers("wrong", "1.1.1.1")).status_code == 401
    locked = client.get("/admin/api/data", headers=_admin_headers(ADMIN_PW, "1.1.1.1"))
    assert locked.status_code == 429
    assert int(locked.headers["Retry-After"]) >= 1

    # A different IP is unaffected.
    assert client.get("/admin/api/data", headers=_admin_headers(ADMIN_PW, "2.2.2.2")).status_code == 200


def test_api_key_brute_force_lockout_and_reset(client, monkeypatch):
    monkeypatch.setattr(main, "API_KEY_MAX_FAILURES_PER_IP", 3)
    monkeypatch.setattr(main, "API_KEY_LOCKOUT_SECONDS", 60)

    for _ in range(2):
        r = client.post("/v1/check", json={"text": "hi"}, headers={"X-API-Key": "bad", "X-Forwarded-For": "3.3.3.3"})
        assert r.status_code == 401
    ok = client.post("/v1/check", json={"text": "hi"}, headers={"X-API-Key": API_KEY, "X-Forwarded-For": "3.3.3.3"})
    assert ok.status_code == 200

    for _ in range(3):
        r = client.post("/v1/check", json={"text": "hi"}, headers={"X-API-Key": "bad", "X-Forwarded-For": "3.3.3.3"})
        assert r.status_code == 401
    locked = client.post("/v1/check", json={"text": "hi"}, headers={"X-API-Key": API_KEY, "X-Forwarded-For": "3.3.3.3"})
    assert locked.status_code == 429
    assert int(locked.headers["Retry-After"]) >= 1


def test_xff_spoofing_resistance_and_ip_map_cap(client, monkeypatch):
    monkeypatch.setattr(main, "TRUST_PROXY_HOPS", 1)
    monkeypatch.setattr(main, "PAGE_CHECKS_PER_IP_PER_MINUTE", 2)
    monkeypatch.setattr(main, "PAGE_CHECKS_PER_MINUTE", 20)

    r1 = client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "spoof-1, 9.9.9.9"})
    r2 = client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "spoof-2, 9.9.9.9"})
    r3 = client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "spoof-3, 9.9.9.9"})
    assert (r1.status_code, r2.status_code, r3.status_code) == (200, 200, 429)

    monkeypatch.setattr(main, "TRUST_PROXY_HOPS", 0)
    monkeypatch.setattr(main, "PAGE_CHECKS_PER_IP_PER_MINUTE", 1)
    # With TRUST_PROXY_HOPS=0, X-Forwarded-For is ignored so both share testclient's direct IP.
    assert client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "8.8.8.8"}).status_code == 200
    assert client.post("/web/check", json={"text": "hi"}, headers={"X-Forwarded-For": "7.7.7.7"}).status_code == 429

    # MAX_TRACKED_IPS bounds in-memory map size even under fresh IPs.
    monkeypatch.setattr(main, "MAX_TRACKED_IPS", 3)
    mapping = {"a": deque([1.0]), "b": deque([2.0]), "c": deque([3.0])}
    main._prune_ip_map(mapping, now=4.0, window=60, current_ip="d")
    assert len(mapping) < 3
    assert "a" not in mapping


def test_request_body_size_limits(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_BODY_BYTES", 128)
    monkeypatch.setattr(main, "MAX_IMPORT_BODY_BYTES", 1024)

    big_payload = json.dumps({"text": "a" * 200}).encode("utf-8")
    r_cl = client.post("/v1/check", content=big_payload, headers={"X-API-Key": API_KEY, "Content-Type": "application/json"})
    assert r_cl.status_code == 413
    assert r_cl.headers["x-content-type-options"] == "nosniff"
    assert r_cl.headers["cache-control"] == "no-store"

    # Streamed body with no Content-Length header still gets rejected at 413.
    def chunks():
        yield b'{"text":"'
        yield b"a" * 200
        yield b'"}'

    r_chunked = client.post(
        "/v1/check",
        content=chunks(),
        headers={"X-API-Key": API_KEY, "Content-Type": "application/json"},
    )
    assert r_chunked.status_code == 413

    # /admin/api/examples/import-csv allows the larger import body limit.
    csv_body = {"csv": "text,lang,label\n" + "hello,en,0\n" * 20}
    raw_csv_body = json.dumps(csv_body).encode("utf-8")
    assert len(raw_csv_body) > 128
    assert len(raw_csv_body) < 1024
    r_csv = client.post(
        "/admin/api/examples/import-csv",
        content=raw_csv_body,
        headers={**_admin_headers(), "Content-Type": "application/json"},
    )
    assert r_csv.status_code == 200

    # Exceeding MAX_IMPORT_BODY_BYTES returns 413.
    too_big_csv = json.dumps({"csv": "text,lang,label\n" + "a" * 1200 + ",en,0"}).encode("utf-8")
    r_csv_big = client.post(
        "/admin/api/examples/import-csv",
        content=too_big_csv,
        headers={**_admin_headers(), "Content-Type": "application/json"},
    )
    assert r_csv_big.status_code == 413


def test_security_headers_and_csv_attachment(client):
    health = client.get("/health")
    assert health.headers["x-content-type-options"] == "nosniff"
    assert health.headers["referrer-policy"] == "no-referrer"
    assert "camera=()" in health.headers["permissions-policy"]
    assert "x-frame-options" not in health.headers

    checked = client.post("/v1/check", json={"text": "hi"}, headers={"X-API-Key": API_KEY})
    assert checked.headers["cache-control"] == "no-store"

    page_checked = client.post("/web/check", json={"text": "hi"})
    assert page_checked.headers["cache-control"] == "no-store"

    admin_data = client.get("/admin/api/data", headers=_admin_headers())
    assert admin_data.headers["cache-control"] == "no-store"

    exported = client.get("/admin/api/examples.csv", headers=_admin_headers())
    assert exported.status_code == 200
    assert exported.headers["cache-control"] == "no-store"
    assert exported.headers["content-disposition"] == 'attachment; filename="examples.csv"'


def test_docs_disabled_by_default_and_admin_hidden_when_enabled(client):
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404

    code = """
from fastapi.testclient import TestClient
from api.main import app
c = TestClient(app)
assert c.get("/docs").status_code == 200
schema = c.get("/openapi.json").json()
assert "/v1/check" in schema["paths"]
assert not any(p.startswith("/admin/api") for p in schema["paths"])
"""
    env = {**os.environ, "ENABLE_DOCS": "true"}
    subprocess.run([sys.executable, "-c", code], env=env, cwd=main.WEB_DIR.parent.parent, check=True)


def test_legacy_word_admin_routes_removed(client):
    assert client.post("/admin/api/words", json={"word": "x"}, headers=_admin_headers()).status_code in (404, 405)
    assert (
        client.post("/admin/api/words/import", json={"lines": "x"}, headers=_admin_headers()).status_code
        in (404, 405)
    )
    assert (
        client.post("/admin/api/words/remove", json={"value": "x"}, headers=_admin_headers()).status_code
        in (404, 405)
    )


def test_model_service_rejects_oversized_text_and_disables_docs():
    class DummyModel:
        version = "dummy"
        metrics = None

        def score(self, text: str) -> float:
            return 0.1

    model_app.app.state.model = DummyModel()
    c = TestClient(model_app.app)
    assert c.post("/predict", json={"text": "a" * 2001}).status_code == 422
    assert c.post("/predict", json={"text": "a" * 2000}).status_code == 200
    assert c.get("/docs").status_code == 404
    assert c.get("/openapi.json").status_code == 404


def test_xlmr_score_caps_chunks_at_max_chunks():
    seen_shapes = []

    class FakeModel:
        device = torch.device("cpu")
        config = type("Cfg", (), {"num_labels": 1})()

        def __call__(self, input_ids, attention_mask):
            seen_shapes.append((tuple(input_ids.shape), tuple(attention_mask.shape)))
            return type("Out", (), {"logits": torch.zeros((input_ids.shape[0], 1))})()

    class FakeTokenizer:
        def __call__(self, *args, **kwargs):
            return {
                "input_ids": torch.ones((xlmr.MAX_CHUNKS + 10, 8), dtype=torch.long),
                "attention_mask": torch.ones((xlmr.MAX_CHUNKS + 10, 8), dtype=torch.long),
            }

    wrapper = object.__new__(xlmr.XlmrModel)
    wrapper.tokenizer = FakeTokenizer()
    wrapper.model = FakeModel()
    score = wrapper.score("very long text")
    assert score == pytest.approx(0.5)
    assert seen_shapes == [((xlmr.MAX_CHUNKS, 8), (xlmr.MAX_CHUNKS, 8))]


def test_xlmr_score_bounds_many_sentences_to_max_chunks():
    seen_texts = []
    seen_shapes = []

    class FakeTokenizer:
        def __call__(self, texts, *args, **kwargs):
            seen_texts.append(list(texts))
            n = len(texts)
            return {
                "input_ids": torch.ones((n, 8), dtype=torch.long),
                "attention_mask": torch.ones((n, 8), dtype=torch.long),
            }

    class FakeModel:
        device = torch.device("cpu")
        config = type("Cfg", (), {"num_labels": 1})()

        def __call__(self, input_ids, attention_mask):
            seen_shapes.append((tuple(input_ids.shape), tuple(attention_mask.shape)))
            return type("Out", (), {"logits": torch.zeros((input_ids.shape[0], 1))})()

    wrapper = object.__new__(xlmr.XlmrModel)
    wrapper.tokenizer = FakeTokenizer()
    wrapper.model = FakeModel()

    many = "\n".join(f"Sentence number {i}" for i in range(100))
    variants = xlmr._score_variants(many)
    assert "Sentence number 0" in variants
    assert "Sentence number 99" in variants
    assert len(variants) <= 2 + 2 * xlmr.MAX_SENTENCES

    wrapper.score(many)
    assert seen_shapes == [((xlmr.MAX_CHUNKS, 8), (xlmr.MAX_CHUNKS, 8))]


# Security and Hardening Guide

Follow these rules whenever adding or changing routes, authentication, inputs, exports,
headers, model loading, or dependencies.

## 1. Authentication and brute-force protection

- **Constant-time comparisons.** Compare passwords, API keys, and hashes with
  `secrets.compare_digest()` only (never `==`).
- **Hash stored secrets.** Generate API keys with `secrets.token_urlsafe(32)` and store only
  their `SHA-256` hashes in `api_keys.csv`. Never persist plaintext keys to disk, `DATA_REPO`,
  or logs.
- **Admin password handling.** Keep the admin password in React memory only (never
  `localStorage` or `sessionStorage`), enforce the minimum length (`>= 12`), and never reuse
  the `Authorization` header on Hugging Face Spaces (HF intercepts it as an HF token).
- **Lockout on repeated failures.** Route every admin endpoint through `admin.router`
  (`require_admin`, `include_in_schema=False`) and every server-to-server endpoint through
  `require_key`. Keep per-IP failure throttling (`check_auth_lockout`, `record_auth_failure`,
  `clear_auth_failures`) active on both.

## 2. Rate limiting, client IP, and DoS bounds

- **Spoof-resistant client IP.** Never read the leftmost `X-Forwarded-For` address directly.
  Always call `_client_ip()` in `api/main.py`, which picks the rightmost untrusted hop using
  `TRUST_PROXY_HOPS` (`1` on Hugging Face Spaces, `0` when directly exposed).
- **Bounded memory.** Guard every in-memory per-IP map with `_prune_ip_map()` and
  `MAX_TRACKED_IPS` so spoofed IPs cannot exhaust memory.
- **Bound every input:**
  - HTTP request body size via `SecurityAndSizeMiddleware` (`512 KB` default; larger limits
    only on explicit import paths).
  - String lengths via Pydantic `StringConstraints(max_length=...)` (including `model_service`
    `/predict`).
  - Batch item counts (`/v1/check/batch`), XLM-R token chunks (`MAX_CHUNKS`), and Gradio
    line count + `concurrency_limit=1` on ZeroGPU.
- **Origin enforcement on public browser routes.** Protect unauthenticated browser endpoints
  with rate limits and explicit `WEB_ORIGINS` allow-lists. Never use wildcard `*` CORS with
  sensitive headers.

## 3. Security headers, CSP, and safe frontend rendering

- **Strict CSP (`script-src 'self'`).** Do not add inline `<script>` blocks, `eval()`,
  `Function()`, `dangerouslySetInnerHTML`, or `innerHTML` in `web/`. Place any bootstrap
  script in a static file such as `web/public/init.js` so `netlify.toml`'s CSP stays strict.
- **External links.** Add `rel="noopener noreferrer"` to every `target="_blank"` link.
- **Dynamic URL validation.** Before rendering links built from API/config values, validate
  every path segment against a strict character allow-list and reject `.` and `..` traversal
  segments (see `parseModelLink()` in `web/src/i18n.js`).
- **Response headers:**
  - Keep `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and
    `Permissions-Policy` on all responses.
  - Keep `Cache-Control: no-store` on `/admin/api/*`, `/v1/*`, `/web/check`, and `/admin`.
  - Do **not** set `X-Frame-Options: DENY` on FastAPI `/` — it breaks Hugging Face Space
    framing (keep `X-Frame-Options = "DENY"` in `netlify.toml` for the standalone web app).

## 4. Exports, privacy, and data storage

- **CSV formula injection.** Pass exported spreadsheet cells through `csvCell()` (prefixes
  `=`, `+`, `-`, `@`, `\t`, `\r`, or whitespace followed by `=`, `+`, `-`, `@` with `'`)
  before RFC-4180 quoting.
- **Download headers.** Return `Content-Disposition: attachment; filename="..."` and
  `Cache-Control: no-store` on downloadable API endpoints such as `/admin/api/examples.csv`.
- **Zero message or secret logging.** Keep `access_log=False` / `--no-access-log`, Gradio
  `flagging_mode="never"` and `run_history=False`, and log exception type names only — never
  wish text, passwords, API keys, or tokens.
- **Private storage.** Keep `DATA_REPO` private (`ALLOW_PUBLIC_DATA_REPO=false`) and scope
  `HF_TOKEN` only to the data repo. Never commit real messages or secrets to git or notebooks.

## 5. API surface, model trust, and dependencies

- **Minimal surface.** Keep `/docs`, `/redoc`, and `/openapi.json` disabled by default
  (`ENABLE_DOCS=false`), keep `model_service` bound to `127.0.0.1`, and remove unused/legacy
  write endpoints instead of leaving dead routes mounted (without deleting stored data files).
- **Model loading.** Never pass `trust_remote_code=True`. Treat `.joblib` (pickle) files as
  executable code and load only baseline models you trained yourself.
- **Pinned dependencies.** Pin exact versions in `requirements.txt`, `api/requirements.txt`,
  `model_service/requirements.txt`, and `.github/workflows/deploy-space.yml` (especially steps
  that run with write tokens). Run `cd web && npm audit --omit=dev` when updating front-end
  packages.

## 6. Pre-PR security checklist

- [ ] New admin routes use `admin.router`; new app routes use `require_key` or rate limit + `WEB_ORIGINS`.
- [ ] Secret checks use `secrets.compare_digest()`; auth failures use per-IP lockout helpers and `_client_ip()`.
- [ ] Request sizes, string lengths, batch/line counts, token chunks, and IP maps are bounded.
- [ ] No inline `<script>`, `dangerouslySetInnerHTML`, unvalidated dynamic URLs, or missing `rel="noopener noreferrer"`.
- [ ] CSV exports neutralize formula prefixes and API downloads send `Content-Disposition: attachment` + `Cache-Control: no-store`.
- [ ] No messages, passwords, keys, or tokens are logged, stored in browser storage, or committed.
- [ ] New Python/CI dependencies are pinned to exact versions; `trust_remote_code=True` is not used.
- [ ] Security-relevant changes include regression tests in `tests/test_security.py`.

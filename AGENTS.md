# Instructions for coding agents

This is the one place for agent instructions. `CLAUDE.md` and `GEMINI.md` only point here.

## What this repo is

A Khmer/English wish moderator: other apps send a message over HTTP and get a score from
0 to 1 and whether it is rude. It has a public check page and an admin page.

| Path | What it is |
|---|---|
| `api/` | FastAPI back end: public API, admin routes, API keys, storage |
| `model_service/` | Text clean-up, training, and the internal scoring service (XLM-R, or a small baseline) |
| `web/` | React + Vite front end |
| `notebooks/finetune_xlmr.ipynb` | Fine-tunes XLM-R on a Colab or Kaggle GPU |
| `data/seed.csv` | Example sentences: `text`, `lang` (`en`, `km`, `km-latn`), `label` (1 = rude) |
| `tests/` | Python tests |
| `app.py` | The same API as a Hugging Face Space |

`README.md` lists every setting, `docs/architecture.md` explains the design,
`docs/hosting.md` covers hosting, and `docs/security.md` covers security and hardening.
Read the matching one before changing that area (always read `docs/security.md` before
adding or changing endpoints, auth, inputs, exports, headers, or dependencies).

## Set up

Python 3.13 and Node 22, from the repo root:

```sh
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
(cd web && npm ci && npm run build)
```

`requirements-dev.txt` is for local work. The root `requirements.txt` is only for the
Hugging Face Space, which needs a different torch version.

## Run

```sh
uvicorn model_service.app:app --port 8001 &
ADMIN_PASSWORD=at-least-12-characters API_KEY=pick-a-key uvicorn api.main:app --port 8000
```

Open <http://localhost:8000>, or <http://localhost:8000/admin> (`#admin` also works) for the
admin page. The first start downloads XLM-R (about 1 GB). To avoid that, train the small
baseline and start the model service with it instead:

```sh
python -m model_service.train
MODEL=artifacts/model.joblib uvicorn model_service.app:app --port 8001 &
```

For front-end work, also run `npm run dev` in `web/`.

## Test

```sh
python -m pytest                 # quick, no download
python -m pytest -m real_model   # downloads the real XLM-R
(cd web && npm run build)        # the front end has no tests, so check that it builds
```

Pull requests also run the real model, the Docker container and the Space in CI
(`.github/workflows/ci.yml`).

## Working rules

- **Pull requests only.** Changes reach `main` only through a pull request. Merge one only
  when Rathdaro has typed that it should be merged.
- **No tokens or secrets** in the repo or in notebooks.
- **Khmer stays in Khmer script, never Thai.** Khmer typed in Latin letters is the separate
  `km-latn` language in the data; leave it as it is.
- **Nothing is deleted automatically.**
- **Train XLM-R on Kaggle or Colab**, with the notebook, not on Rathdaro's PC (GTX 1050).
- **This repo is public.** Keep real messages in `data/private/`, which git ignores, or in
  the private dataset, never in a commit. Do not log messages.

## Security and hardening rules

- Read [`docs/security.md`](docs/security.md) before adding or changing routes, auth, inputs,
  exports, headers, model loading, or dependencies.
- Protect every new route with `admin.router` (`require_admin`), `require_key`, or rate
  limiting plus `WEB_ORIGINS`; never bypass `_client_ip()` (`TRUST_PROXY_HOPS`) or per-IP
  auth lockout helpers.
- Bound every input: request body size, Pydantic string `max_length`, batch/line counts,
  token chunks (`MAX_CHUNKS`), and in-memory IP maps (`_prune_ip_map`).
- Preserve strict frontend CSP (`script-src 'self'`, no inline `<script>`, no
  `dangerouslySetInnerHTML`), validate dynamic external URLs against traversal/injection, and
  neutralize CSV formula prefixes on spreadsheet exports.
- Keep `/docs` and `/openapi.json` disabled by default (`ENABLE_DOCS=false`), keep
  `Cache-Control: no-store` on sensitive responses, and never add `X-Frame-Options: DENY` on
  FastAPI `/` (breaks Hugging Face Space framing).
- Pin exact versions for new Python/CI dependencies, never enable `trust_remote_code=True`,
  and add regression tests in `tests/test_security.py` for new security-relevant behavior.

---
title: Khmer/English Wish Moderator
emoji: 💬
colorFrom: blue
colorTo: red
sdk: gradio
sdk_version: 6.34.0
python_version: 3.12.12
app_file: app.py
suggested_hardware: zero-a10g
preload_from_hub:
  - unitary/multilingual-toxic-xlm-roberta
---

# Khmer/English Wish Moderator

Scores a wedding wish or message in **Khmer (`km`)**, **Romanized Khmer (`km-latn`)**, or
**English (`en`)** from `0` to `1` and flags rude ones using a fine-tuned XLM-RoBERTa model.
Served over HTTP with a rate-limited public checker (single & batch), unlimited API-key
endpoints (`/v1/check`, `/v1/check/batch`), and an admin workspace (`/admin`) for training
data, live testing, API keys, and model metrics.

**[Live Web App](https://kh-en-wish-moderator.netlify.app)** ·
**[Fine-tuned Model](https://huggingface.co/kuyrathdaro/xlmr-kh-en-wish-moderator)** ·
**[Hugging Face Space](https://huggingface.co/spaces/kuyrathdaro/kh-en-wish-moderator)** ·
**[Retrain in Colab](https://colab.research.google.com/github/kuyrathdaro/kh-en-wish-moderator/blob/main/notebooks/finetune_xlmr.ipynb)**

![Khmer/English Wish Moderator demo](https://raw.githubusercontent.com/kuyrathdaro/kh-en-wish-moderator/main/docs/demo.gif)

(The block at the top of this file is settings for Hugging Face Spaces.)

## Structure

```
web/             front end (React): check page and admin page
api/             back end: public API, admin routes, API keys, storage
model_service/   AI: text clean-up, training, and the internal scoring service
notebooks/       fine-tune XLM-R on a free Colab or Kaggle GPU
data/seed.csv    example sentences: text, lang (en, km, km-latn), label (1 = rude)
tests/           tests for the API, the admin routes and the model
docs/            architecture, hosting, security guide, and demo GIF
app.py           the API as a free Hugging Face Space
netlify.toml     the pages as a free Netlify site
Dockerfile       everything in one container, for local use or another host
```

See [docs/architecture.md](docs/architecture.md) for how they fit together,
[docs/hosting.md](docs/hosting.md) to put it online for free, and
[docs/security.md](docs/security.md) for security and hardening rules.

## Run it

With Docker:

```sh
ADMIN_PASSWORD=at-least-12-characters API_KEY=pick-a-key docker compose up --build
```

The first build downloads XLM-R (about 1 GB).

Without Docker (Python 3.13, Node 22):

```sh
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
(cd web && npm ci && npm run build)
uvicorn model_service.app:app --port 8001 &
ADMIN_PASSWORD=at-least-12-characters API_KEY=pick-a-key uvicorn api.main:app --port 8000
```

Then open <http://localhost:8000>, or <http://localhost:8000/admin> (`#admin` also works)
for the admin page. To work on the front end, also run `npm run dev` in `web/`.

## Call it

Single wish (unlimited with an `API_KEY` or an admin-created key from `/admin`):

```sh
curl http://localhost:8000/v1/check \
  -H "Content-Type: application/json" -H "X-API-Key: $API_KEY" \
  -d '{"text": "you are an idiot"}'
```

Batch (up to 50 wishes in one request):

```sh
curl http://localhost:8000/v1/check/batch \
  -H "Content-Type: application/json" -H "X-API-Key: $API_KEY" \
  -d '{"texts": ["សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល", "you are an idiot"]}'
```

The reply looks like this (made-up score):

```json
{"score": 0.98, "flagged": true, "reason": "model", "model_version": "..."}
```

Scoring uses the fine-tuned AI model (`"reason": "model"`). Call `/v1/check` and
`/v1/check/batch` from your app's server, not from browser code, so the key stays secret.
Keys created in `/admin` → **API keys** work alongside `API_KEY` with no rate limit.

| Setting | Default | Meaning |
|---|---|---|
| `API_KEY` | empty | Env API key callers may send (in addition to keys created in `/admin`). While no key exists, `/v1/check` is off |
| `ADMIN_PASSWORD` | empty | At least 12 characters. While shorter, the admin page is off |
| `WEB_ORIGINS` | empty | Address of the pages when hosted elsewhere, e.g. `https://my-site.netlify.app`. Also blocks direct non-browser calls to `/web/check` |
| `DATA_REPO` | empty | Private Hugging Face dataset that keeps admin changes, e.g. `me/detector-data` |
| `ALLOW_PUBLIC_DATA_REPO` | `false` | Set to `true` to allow a public `DATA_REPO` (only when it holds synthetic/public data, never real private messages) |
| `HF_TOKEN` | empty | Hugging Face token that can write to `DATA_REPO` |
| `DATA_DIR` | `data/private/admin` | Folder for admin changes when `DATA_REPO` is empty |
| `THRESHOLD` | `0.5` | Score at which a message is flagged |
| `PAGE_CHECKS_PER_MINUTE` | `60` | Global limit for the public check page, all visitors together |
| `PAGE_CHECKS_PER_IP_PER_MINUTE` | `20` | Per-IP limit for the public check page |
| `TRUST_PROXY_HOPS` | `1` | Number of trusted proxy hops for reading `X-Forwarded-For` (`0` when directly exposed) |
| `ADMIN_MAX_FAILURES_PER_IP` | `5` | Wrong admin passwords allowed per IP before temporary lockout (`429`) |
| `ADMIN_LOCKOUT_SECONDS` | `300` | Lockout duration (seconds) after too many wrong admin passwords |
| `API_KEY_MAX_FAILURES_PER_IP` | `20` | Wrong API keys allowed per IP before temporary lockout (`429`) |
| `API_KEY_LOCKOUT_SECONDS` | `300` | Lockout duration (seconds) after too many wrong API keys |
| `ENABLE_DOCS` | `false` | Set to `true` to expose `/docs`, `/redoc`, and `/openapi.json` (off by default in production) |
| `MODEL` | `unitary/multilingual-toxic-xlm-roberta` | A Hugging Face, ModelScope (`modelscope:owner/repo`), or Kaggle (`kaggle:owner/model/framework/variation`) model ID, local folder, or `.joblib` file |
| `MODEL_HUB` | `huggingface` | Where `MODEL` is downloaded from: `huggingface`, `modelscope` (`pip install modelscope-hub`), or `kaggle` (`pip install kagglehub`) |
| `MODEL_REVISION` | `main` (`master` on ModelScope, latest on Kaggle) | Branch, tag, commit, or Kaggle version number to load |
| `MODELSCOPE_ENDPOINT` | `https://www.modelscope.ai` | ModelScope Hub endpoint when `MODEL_HUB=modelscope` (use `https://www.modelscope.cn` for mainland China) |
| `MODELSCOPE_API_TOKEN` | empty | Optional ModelScope access token, only needed for private ModelScope model repos |
| `KAGGLE_API_TOKEN` | empty | Optional Kaggle API token, only needed for private Kaggle models (or `KAGGLE_USERNAME` + `KAGGLE_KEY`) |
| `MODEL_URL` | `http://localhost:8001` | Where the API finds the model service |
| `VITE_API_URL` | empty | For building the pages: address of the API when hosted elsewhere |

## Teach it Khmer

Scoring uses the fine-tuned AI model only. To improve it, add labeled **Fine (`0`)** and
**Rude (`1`)** examples in `/admin` → **Training data** (one at a time, paste a list, or
upload a CSV of examples):

```csv
text,lang,label
អរគុណច្រើន,km,0
you are an idiot,en,1
```

`lang` is `en`, `km` (Khmer script) or `km-latn` (Romanized Khmer — Khmer typed in Latin
letters). `label` is `1` for rude, `0` for fine. In Excel, save as "CSV UTF-8", or the Khmer
text is lost.

To teach the model itself, open [`notebooks/finetune_xlmr.ipynb`](notebooks/finetune_xlmr.ipynb)
in Colab ([Open in Colab](https://colab.research.google.com/github/kuyrathdaro/kh-en-wish-moderator/blob/main/notebooks/finetune_xlmr.ipynb))
or Kaggle with a GPU. It can pull `examples.csv` (and an optional fixed `test.csv`) directly
from your private `DATA_REPO` using a `HF_TOKEN` secret, or use a file you download from
the admin page. Include rude and fine messages in every language (including contrast pairs,
such as polite openers with rude endings so the model reads the full sentence), or the model
can forget its English or rely on shortcuts. The notebook compares the small baseline, XLM-R
before and XLM-R after on messages none of them trained on, plus scores across candidate
thresholds (`0.3`–`0.7`). Uploading the result to Hugging Face Hub, ModelScope, or Kaggle
Models is optional and off by default. After publishing a new model, restart the Hugging Face
Space to load it; if you point the Space at a private model, give the Space's `HF_TOKEN` read
access to that model repository too.

To run the small baseline instead of XLM-R:

```sh
python -m model_service.train
MODEL=artifacts/model.joblib uvicorn model_service.app:app --port 8001
```

## Test

```sh
python -m pytest                 # quick, no download
python -m pytest -m real_model   # downloads the real XLM-R
```

## Data

This repository is public. Keep real messages in `data/private/`, which git ignores, or in
the private dataset, never in a commit.

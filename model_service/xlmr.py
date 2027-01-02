"""XLM-R toxicity models: loading and scoring, shared by serving and fine-tuning."""

import json
import os
import re
from pathlib import Path

import torch
import transformers.utils.import_utils as transformers_import_utils
from huggingface_hub import hf_hub_download

from model_service.normalize import clean


def guard_cuda_stream_probe() -> None:
    """Avoid probing CUDA during CPU inference on Transformers v5+.

    On Hugging Face ZeroGPU, API routes score on the CPU in the main process
    before ZeroGPU forks a GPU worker for `@spaces.GPU`. Transformers v5's
    `is_cuda_stream_capturing()` calls `torch.cuda.is_current_stream_capturing()`
    even for CPU tensors, which poisons CUDA in the GPU-less parent so later
    forked workers fail with `RuntimeError: No CUDA GPUs are available`.
    """
    original = getattr(transformers_import_utils, "is_cuda_stream_capturing", None)
    if original is None or getattr(original, "_zerogpu_safe", False):
        return

    def _safe_is_cuda_stream_capturing(*args, **kwargs) -> bool:
        if os.getenv("SPACES_ZERO_GPU") == "1" and not os.getenv("CUDA_VISIBLE_DEVICES"):
            return False
        if not torch.cuda.is_initialized():
            return False
        return original(*args, **kwargs)

    _safe_is_cuda_stream_capturing._zerogpu_safe = True
    transformers_import_utils.is_cuda_stream_capturing = _safe_is_cuda_stream_capturing


guard_cuda_stream_probe()

from transformers import AutoModelForSequenceClassification, AutoTokenizer  # noqa: E402

BASE_MODEL = "unitary/multilingual-toxic-xlm-roberta"
DEFAULT_MODELSCOPE_ENDPOINT = "https://www.modelscope.ai"
MAX_TOKENS = 256
OVERLAP = 32
MAX_CHUNKS = 16
MAX_SENTENCES = 12
MIN_SENTENCE_CHARS = 3
_SENTENCE_SPLIT = re.compile(r"(?:\r?\n|[!?។៕;]+|(?<!\d)\.(?=\s|$))+")


def split_sentences(text: str) -> list[str]:
    """Split a message on newlines and sentence punctuation without breaking decimals."""
    seen: set[str] = set()
    sentences: list[str] = []
    for part in _SENTENCE_SPLIT.split(text):
        cleaned = clean(part)
        if len(cleaned) >= MIN_SENTENCE_CHARS and cleaned not in seen:
            seen.add(cleaned)
            sentences.append(cleaned)
    return sentences


def _score_variants(text: str) -> list[str]:
    """Build full text, lowercase fallback, and per-sentence variants (when multi-sentence)."""
    cleaned = clean(text)
    variants: list[str] = []
    seen: set[str] = set()

    def add(item: str) -> None:
        if item and item not in seen:
            seen.add(item)
            variants.append(item)

    add(cleaned)
    lowered = cleaned.lower()
    if lowered != cleaned:
        add(lowered)

    sentences = split_sentences(text)
    if len(sentences) >= 2:
        if len(sentences) > MAX_SENTENCES:
            head = MAX_SENTENCES // 2
            tail = MAX_SENTENCES - head
            sentences = sentences[:head] + sentences[-tail:]
        for sentence in sentences:
            add(sentence)
        for sentence in sentences:
            s_low = sentence.lower()
            if s_low != sentence:
                add(s_low)
    return variants


def parse_model_source(
    source: str,
    hub: str | None = None,
    revision: str | None = None,
) -> tuple[str, str, str]:
    """Resolve (hub, repo_id, revision) from MODEL, optional prefix, and MODEL_HUB."""
    text = source.strip()
    inferred_hub = None
    for prefix, target_hub in (
        ("modelscope:", "modelscope"),
        ("ms:", "modelscope"),
        ("kaggle:", "kaggle"),
        ("huggingface:", "huggingface"),
        ("hf:", "huggingface"),
    ):
        if text.lower().startswith(prefix):
            inferred_hub = target_hub
            text = text[len(prefix) :].strip()
            break

    raw_hub = (inferred_hub or hub or os.getenv("MODEL_HUB") or "huggingface").strip().lower()
    aliases = {"hf": "huggingface", "ms": "modelscope"}
    resolved_hub = aliases.get(raw_hub, raw_hub)
    if resolved_hub not in ("huggingface", "modelscope", "kaggle"):
        raise ValueError(
            f"Unsupported MODEL_HUB={resolved_hub!r}; expected 'huggingface', 'modelscope', or 'kaggle'"
        )

    if resolved_hub == "kaggle":
        default_rev = ""
    elif resolved_hub == "modelscope":
        default_rev = "master"
    else:
        default_rev = "main"
    resolved_rev = (revision or "").strip() or default_rev
    return resolved_hub, text, resolved_rev


def download_modelscope_snapshot(
    repo_id: str,
    revision: str = "master",
    *,
    endpoint: str | None = None,
    token: str | None = None,
) -> Path:
    """Download a model repository snapshot from ModelScope Hub (international .ai by default)."""
    resolved_endpoint = (
        endpoint or os.getenv("MODELSCOPE_ENDPOINT") or DEFAULT_MODELSCOPE_ENDPOINT
    ).rstrip("/")
    resolved_token = token or os.getenv("MODELSCOPE_API_TOKEN") or None

    try:
        from modelscope_hub import HubApi
    except ImportError:
        HubApi = None

    if HubApi is not None:
        kwargs = {"endpoint": resolved_endpoint}
        if resolved_token:
            kwargs["token"] = resolved_token
        api = HubApi(**kwargs)
        return Path(api.download_repo(repo_id, "model", revision=revision))

    try:
        from modelscope.hub.snapshot_download import snapshot_download
    except ImportError:
        raise RuntimeError(
            "To load models from ModelScope, install modelscope-hub: pip install modelscope-hub"
        ) from None

    os.environ.setdefault("MODELSCOPE_ENDPOINT", resolved_endpoint)
    return Path(snapshot_download(repo_id, revision=revision))


def download_kaggle_snapshot(handle: str, revision: str = "") -> Path:
    """Download a model variation from Kaggle Models via kagglehub.

    `handle` uses Kaggle's `<owner>/<model>/<framework>/<variation>` format
    (for example `kuyrathdaro/xlmr-kh-en-wish-moderator/transformers/default`).
    """
    try:
        import kagglehub
    except ImportError:
        raise RuntimeError(
            "To load models from Kaggle Models, install kagglehub: pip install kagglehub"
        ) from None

    clean_handle = handle.strip().strip("/")
    parts = clean_handle.split("/")
    if revision and len(parts) == 4:
        clean_handle = f"{clean_handle}/{revision}"
    return Path(kagglehub.model_download(clean_handle))


def load_model_metrics(source: str, revision: str = "main") -> dict | None:
    """Read optional metrics.json saved next to a fine-tuned model (local or Hub)."""
    path = Path(source)
    try:
        if path.is_dir():
            metrics_file = path / "metrics.json"
            if not metrics_file.is_file():
                return None
            return json.loads(metrics_file.read_text(encoding="utf-8"))
        downloaded = hf_hub_download(source, "metrics.json", revision=revision)
        return json.loads(Path(downloaded).read_text(encoding="utf-8"))
    except Exception:
        return None


def toxic_logit(logits: torch.Tensor, config) -> torch.Tensor:
    """One number per text; its sigmoid is the toxicity score.

    Keeping the model's own output layer, rather than starting a new one, is
    what lets fine-tuning build on the English it already knows.
    """
    if config.num_labels == 1:
        return logits[:, 0]
    if config.num_labels == 2:  # neutral, toxic: same as softmax
        return logits[:, 1] - logits[:, 0]
    for index, name in config.id2label.items():
        if name.lower() in ("toxic", "toxicity"):
            return logits[:, int(index)]
    raise ValueError(f"no toxic label among {list(config.id2label.values())}")


class XlmrModel:
    def __init__(self, source: str, revision: str | None = None, *, hub: str | None = None):
        path = Path(source)
        if path.is_dir():
            self.tokenizer = AutoTokenizer.from_pretrained(source)
            self.model = AutoModelForSequenceClassification.from_pretrained(source)
            self.model.eval()
            self.version = path.name
            self.metrics = load_model_metrics(source)
            return

        resolved_hub, repo_id, resolved_rev = parse_model_source(
            source, hub=hub, revision=revision
        )
        if resolved_hub == "modelscope":
            local_dir = download_modelscope_snapshot(repo_id, resolved_rev)
            self.tokenizer = AutoTokenizer.from_pretrained(str(local_dir))
            self.model = AutoModelForSequenceClassification.from_pretrained(str(local_dir))
            self.model.eval()
            self.version = f"modelscope:{repo_id}@{resolved_rev}"
            self.metrics = load_model_metrics(str(local_dir))
            return

        if resolved_hub == "kaggle":
            local_dir = download_kaggle_snapshot(repo_id, resolved_rev)
            self.tokenizer = AutoTokenizer.from_pretrained(str(local_dir))
            self.model = AutoModelForSequenceClassification.from_pretrained(str(local_dir))
            self.model.eval()
            self.version = (
                f"kaggle:{repo_id}@{resolved_rev}" if resolved_rev else f"kaggle:{repo_id}"
            )
            self.metrics = load_model_metrics(str(local_dir))
            return

        self.tokenizer = AutoTokenizer.from_pretrained(repo_id, revision=resolved_rev)
        self.model = AutoModelForSequenceClassification.from_pretrained(
            repo_id, revision=resolved_rev
        )
        self.model.eval()
        self.version = f"{repo_id}@{resolved_rev}"
        self.metrics = load_model_metrics(repo_id, resolved_rev)

    def score(self, text: str) -> float:
        # Long and multi-sentence messages are scored in parts (overlapping chunks
        # plus individual sentences when multiple are present) and the rudest part
        # counts, so an insult after polite text is not diluted or cut off.
        # Capitalized Latin inputs are also checked in lowercase.
        variants = _score_variants(text)
        parts = self.tokenizer(
            variants,
            truncation=True,
            max_length=MAX_TOKENS,
            stride=OVERLAP,
            return_overflowing_tokens=True,
            padding=True,
            return_tensors="pt",
        )
        input_ids = parts["input_ids"][:MAX_CHUNKS].to(self.model.device)
        attention_mask = parts["attention_mask"][:MAX_CHUNKS].to(self.model.device)
        with torch.inference_mode():
            logits = self.model(input_ids=input_ids, attention_mask=attention_mask).logits
        return torch.sigmoid(toxic_logit(logits, self.model.config)).max().item()

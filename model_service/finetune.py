"""Fine-tune XLM-R on labelled messages. Needs a GPU for real data:
use notebooks/finetune_xlmr.ipynb on Colab or Kaggle.

python -m model_service.finetune --data data/private/messages.csv
"""

import argparse
import json
import math
import random
from collections import Counter
from pathlib import Path

import torch
from huggingface_hub import hf_hub_download
from safetensors import safe_open
from sklearn.metrics import precision_recall_fscore_support
from sklearn.model_selection import train_test_split

from model_service.normalize import clean, normalize
from model_service.train import build_pipeline, load_rows
from model_service.xlmr import BASE_MODEL, MAX_TOKENS, XlmrModel, toxic_logit


THRESHOLDS = (0.3, 0.4, 0.5, 0.6, 0.7)
EMBEDDING_DONOR = "FacebookAI/xlm-roberta-base"


def augment_case(text: str, rng: random.Random | None = None) -> str:
    """Vary casing for Latin text (original / lowercase / sentence-case); leave Khmer unchanged."""
    cleaned = clean(text)
    lowered = cleaned.lower()
    if not cleaned or (lowered == cleaned and cleaned.upper() == cleaned):
        return cleaned
    draw = (rng or random).random()
    if draw < 0.50:
        return cleaned
    if draw < 0.75:
        return lowered
    return cleaned[0].upper() + lowered[1:]


def measure(rows: list[dict], scores: list[float], threshold: float = 0.5) -> dict:
    """Accuracy, precision, recall and F1 at the given threshold, for each language."""
    result = {}
    for lang in sorted({r["lang"] for r in rows}):
        pairs = [
            (int(r["label"]), int(s >= threshold)) for r, s in zip(rows, scores) if r["lang"] == lang
        ]
        p, r, f1, _ = precision_recall_fscore_support(
            *zip(*pairs), average="binary", zero_division=0
        )
        accuracy = sum(y == pred for y, pred in pairs) / len(pairs)
        result[lang] = {
            "n": len(pairs),
            "accuracy": round(float(accuracy), 3),
            "precision": round(float(p), 3),
            "recall": round(float(r), 3),
            "f1": round(float(f1), 3),
        }
    return result


def measure_thresholds(
    rows: list[dict], scores: list[float], thresholds: tuple[float, ...] = THRESHOLDS
) -> dict:
    """Precision, recall and F1 per language across candidate thresholds."""
    return {f"{t:.1f}": measure(rows, scores, threshold=t) for t in thresholds}


def dedupe(rows: list[dict]) -> list[dict]:
    """Keep the first row per unique normalized text so duplicates cannot leak across splits."""
    seen: set[str] = set()
    unique = []
    for row in rows:
        key = normalize(row["text"])
        if key and key not in seen:
            seen.add(key)
            unique.append(row)
    return unique


def split_rows(rows: list[dict]) -> tuple[list[dict], list[dict]]:
    """Split rows into train and test, keeping singletons in train and falling back safely on small data."""
    groups = Counter(f"{r['lang']}:{r['label']}" for r in rows)
    single = [r for r in rows if groups[f"{r['lang']}:{r['label']}"] == 1]
    rest = [r for r in rows if groups[f"{r['lang']}:{r['label']}"] > 1]
    strata = [f"{r['lang']}:{r['label']}" for r in rest]
    n_strata = len(set(strata))
    n_test = max(n_strata, round(len(rest) * 0.2))
    label_counts = Counter(r["label"] for r in rest)
    if len(rest) >= 2 * n_strata:
        train_rows, test_rows = train_test_split(
            rest, test_size=n_test, random_state=0, stratify=strata
        )
    elif len(rest) >= 4 and len(label_counts) == 2 and all(c >= 2 for c in label_counts.values()):
        train_rows, test_rows = train_test_split(
            rest,
            test_size=max(2, round(len(rest) * 0.2)),
            random_state=0,
            stratify=[r["label"] for r in rest],
        )
    else:
        train_rows, test_rows = train_test_split(
            rest, test_size=max(1, round(len(rest) * 0.2)), random_state=0
        )
    train_rows += single
    return train_rows, test_rows


def restore_decayed_embeddings(
    model, donor: str = EMBEDDING_DONOR, donor_file: str = "model.safetensors"
) -> int:
    donor_path = Path(donor) / donor_file if Path(donor).is_dir() else Path(hf_hub_download(donor, donor_file))
    with safe_open(str(donor_path), framework="pt", device="cpu") as f:
        keys = list(f.keys())
        if "roberta.embeddings.word_embeddings.weight" in keys:
            key = "roberta.embeddings.word_embeddings.weight"
        else:
            matches = [
                k for k in keys if k == "word_embeddings.weight" or k.endswith(".word_embeddings.weight")
            ]
            if not matches:
                raise KeyError(f"no word_embeddings.weight tensor found in {donor_path}")
            key = matches[0]
        donor_emb = f.get_tensor(key)

    cur_emb = model.get_input_embeddings().weight
    if donor_emb.shape != cur_emb.shape:
        raise ValueError(
            f"embedding shape mismatch: model {tuple(cur_emb.shape)} vs donor {tuple(donor_emb.shape)}"
        )

    cur_norms = cur_emb.detach().float().cpu().norm(dim=1)
    donor_norms = donor_emb.float().norm(dim=1)
    min_donor_norm = 0.25 * float(donor_norms.median().item())
    decayed = (donor_norms > min_donor_norm) & (cur_norms < 0.5 * donor_norms)
    pad_id = getattr(model.config, "pad_token_id", None)
    if pad_id is not None and 0 <= pad_id < len(decayed):
        decayed[pad_id] = False

    restored = int(decayed.sum().item())
    if restored:
        with torch.no_grad():
            cur_emb[decayed.to(cur_emb.device)] = donor_emb[decayed].to(
                device=cur_emb.device, dtype=cur_emb.dtype
            )
    return restored


def _use_bf16(device: torch.device) -> bool:
    if device.type != "cuda":
        return False
    try:
        return bool(torch.cuda.is_bf16_supported(including_emulation=False))
    except TypeError:
        return torch.cuda.get_device_capability(device)[0] >= 8


def _compute_pos_weight(rows: list[dict], device: torch.device) -> torch.Tensor | None:
    positives = sum(int(r["label"]) for r in rows)
    negatives = len(rows) - positives
    if not positives or not negatives:
        return None
    ratio = negatives / positives
    if 0.5 <= ratio <= 2.0:
        return None
    return torch.tensor([min(max(ratio, 0.1), 10.0)], device=device)


def _eval_metrics(rows: list[dict], scores: list[float]) -> tuple[float, float, dict]:
    per_lang = measure(rows, scores, threshold=0.5)
    macro_f1 = sum(m["f1"] for m in per_lang.values()) / max(1, len(per_lang))
    total_bce = 0.0
    for row, score in zip(rows, scores):
        y = float(row["label"])
        p = min(max(score, 1e-6), 1.0 - 1e-6)
        total_bce += -(y * math.log(p) + (1.0 - y) * math.log(1.0 - p))
    bce = total_bce / max(1, len(rows))
    return macro_f1, -bce, per_lang


def fit(
    xlmr: XlmrModel,
    rows: list[dict],
    epochs: int,
    batch_size: int,
    lr: float,
    eval_rows: list[dict] | None = None,
) -> int | None:
    model, device = xlmr.model, xlmr.model.device
    steps = epochs * -(-len(rows) // batch_size)
    warmup = max(1, steps // 10)
    no_decay = ("bias", "LayerNorm", "layer_norm", "word_embeddings")
    decay_params = []
    no_decay_params = []
    for name, param in model.named_parameters():
        if not param.requires_grad:
            continue
        if param.ndim < 2 or any(part in name for part in no_decay):
            no_decay_params.append(param)
        else:
            decay_params.append(param)
    optimizer = torch.optim.AdamW(
        [
            {"params": decay_params, "weight_decay": 0.01},
            {"params": no_decay_params, "weight_decay": 0.0},
        ],
        lr=lr,
    )
    schedule = torch.optim.lr_scheduler.LambdaLR(
        optimizer,
        lambda s: max(0.0, min((s + 1) / warmup, (steps - s) / max(1, steps - warmup))),
    )
    use_bf16 = _use_bf16(device)
    pos_weight = _compute_pos_weight(rows, device)
    best_key: tuple[float, float] | None = None
    best_epoch: int | None = None
    best_state: dict[str, torch.Tensor] | None = None
    model.train()
    optimizer.zero_grad(set_to_none=True)
    for epoch in range(epochs):
        order = random.sample(rows, len(rows))
        total = 0.0
        for start in range(0, len(order), batch_size):
            batch = order[start : start + batch_size]
            inputs = xlmr.tokenizer(
                [augment_case(r["text"]) for r in batch],
                truncation=True,
                max_length=MAX_TOKENS,
                padding=True,
                return_tensors="pt",
            ).to(device)
            labels = torch.tensor([float(r["label"]) for r in batch], device=device)
            with torch.autocast("cuda", dtype=torch.bfloat16, enabled=use_bf16):
                logits = model(
                    input_ids=inputs["input_ids"], attention_mask=inputs["attention_mask"]
                ).logits
            loss = torch.nn.functional.binary_cross_entropy_with_logits(
                toxic_logit(logits, model.config).float(), labels, pos_weight=pos_weight
            )
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            schedule.step()
            optimizer.zero_grad(set_to_none=True)
            total += loss.item() * len(batch)
        if eval_rows:
            model.eval()
            eval_scores = [xlmr.score(r["text"]) for r in eval_rows]
            macro_f1, neg_bce, per_lang = _eval_metrics(eval_rows, eval_scores)
            key = (round(macro_f1, 6), neg_bce)
            is_best = best_key is None or key > best_key
            if is_best:
                best_key = key
                best_epoch = epoch + 1
                best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            lang_summary = ", ".join(f"{lang} f1={m['f1']:.3f}" for lang, m in per_lang.items())
            marker = " *best*" if is_best else ""
            print(f"epoch {epoch + 1}/{epochs}: loss {total / len(rows):.4f} | {lang_summary}{marker}")
            model.train()
        else:
            print(f"epoch {epoch + 1}/{epochs}: loss {total / len(rows):.4f}")
    if best_state is not None:
        model.load_state_dict(best_state)
    model.eval()
    return best_epoch


def finetune(
    data: Path,
    out: Path,
    test: Path | None = None,
    base: str = BASE_MODEL,
    revision: str = "main",
    epochs: int = 10,
    batch_size: int = 8,
    lr: float = 2e-5,
    embedding_donor: str | None = None,
) -> dict:
    random.seed(0)
    torch.manual_seed(0)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(0)
    rows = dedupe(load_rows(data))
    if test:
        train_rows, test_rows = rows, dedupe(load_rows(test))
        seen = {normalize(r["text"]) for r in train_rows}
        if any(normalize(r["text"]) in seen for r in test_rows):
            raise ValueError("some test messages are also in the training data")
    else:
        train_rows, test_rows = split_rows(rows)

    baseline = build_pipeline().fit(
        [r["text"] for r in train_rows], [int(r["label"]) for r in train_rows]
    )
    xlmr = XlmrModel(base, revision)
    xlmr.model.to("cuda" if torch.cuda.is_available() else "cpu")

    texts = [r["text"] for r in test_rows]
    metrics = {
        "baseline": measure(test_rows, list(baseline.predict_proba(texts)[:, 1])),
        "xlmr_before": measure(test_rows, [xlmr.score(t) for t in texts]),
    }
    donor = (
        EMBEDDING_DONOR
        if (embedding_donor is None and base == BASE_MODEL)
        else (embedding_donor or None)
    )
    if donor:
        restored_embeddings = restore_decayed_embeddings(xlmr.model, donor)
        print(f"restored {restored_embeddings} decayed word embeddings from {donor}")
    else:
        restored_embeddings = 0
    best_epoch = fit(xlmr, train_rows, epochs, batch_size, lr, eval_rows=test_rows)
    train_scores = [xlmr.score(r["text"]) for r in train_rows]
    after_scores = [xlmr.score(t) for t in texts]
    metrics["xlmr_train"] = measure(train_rows, train_scores)
    metrics["xlmr_after"] = measure(test_rows, after_scores)
    metrics["thresholds"] = measure_thresholds(test_rows, after_scores)

    out.mkdir(parents=True, exist_ok=True)
    xlmr.model.save_pretrained(out)
    xlmr.tokenizer.save_pretrained(out)
    summary = {
        "base": base,
        "revision": revision,
        "trained_on": len(train_rows),
        "epochs": epochs,
        "best_epoch": best_epoch,
        "restored_embeddings": restored_embeddings,
        **metrics,
    }
    (out / "metrics.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary, indent=2))
    print(f"saved {out}")
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, default=Path("data/seed.csv"))
    parser.add_argument("--test", type=Path, help="fixed test CSV; default: hold out 20%% of --data")
    parser.add_argument("--out", type=Path, default=Path("artifacts/xlmr-kh-en"))
    parser.add_argument("--base", default=BASE_MODEL)
    parser.add_argument("--revision", default="main")
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--lr", type=float, default=2e-5)
    parser.add_argument("--embedding-donor", default=None)
    finetune(**vars(parser.parse_args()))

"""Uses a tiny random XLM-R, so no download. test_real_model.py covers the real one."""

import json
from pathlib import Path

import pytest
import sentencepiece
import torch
from fastapi.testclient import TestClient
from tokenizers import Tokenizer, models, pre_tokenizers, processors
from transformers import (
    AutoTokenizer,
    PreTrainedTokenizerFast,
    XLMRobertaConfig,
    XLMRobertaForSequenceClassification,
)

from model_service.app import app
from model_service.finetune import (
    _compute_pos_weight,
    _use_bf16,
    finetune,
    fit,
    restore_decayed_embeddings,
)
from model_service.train import load_rows
from model_service.xlmr import XlmrModel, toxic_logit

SEED_PATH = Path(__file__).parent.parent / "data" / "seed.csv"


def make_tiny(folder, num_labels):
    torch.manual_seed(0)
    chars = sorted({c for r in load_rows(SEED_PATH) for c in r["text"]})
    vocab = {t: i for i, t in enumerate(["<s>", "<pad>", "</s>", "<unk>", *chars])}
    tokenizer = Tokenizer(models.WordLevel(vocab, unk_token="<unk>"))
    tokenizer.pre_tokenizer = pre_tokenizers.Split("", "isolated")
    tokenizer.post_processor = processors.TemplateProcessing(
        single="<s> $A </s>", special_tokens=[("<s>", 0), ("</s>", 2)]
    )
    PreTrainedTokenizerFast(
        tokenizer_object=tokenizer,
        bos_token="<s>",
        eos_token="</s>",
        pad_token="<pad>",
        unk_token="<unk>",
    ).save_pretrained(folder)
    config = XLMRobertaConfig(
        vocab_size=len(vocab),
        hidden_size=32,
        num_hidden_layers=1,
        num_attention_heads=2,
        intermediate_size=64,
        max_position_embeddings=300,
        num_labels=num_labels,
    )
    XLMRobertaForSequenceClassification(config).save_pretrained(folder)
    return str(folder)


def test_toxic_logit_for_each_kind_of_model():
    logits = torch.tensor([[1.0, 3.0, 5.0]])
    one = XLMRobertaConfig(num_labels=1)
    two = XLMRobertaConfig(num_labels=2)
    many = XLMRobertaConfig(id2label={0: "insult", 1: "toxicity", 2: "threat"})
    unknown = XLMRobertaConfig(id2label={0: "a", 1: "b", 2: "c"})
    assert toxic_logit(logits[:, :1], one).item() == 1
    pair = logits[:, :2]
    softmax = torch.softmax(pair, dim=1)[0, 1].item()
    assert torch.sigmoid(toxic_logit(pair, two)).item() == pytest.approx(softmax)
    assert toxic_logit(logits, many).item() == 3
    with pytest.raises(ValueError):
        toxic_logit(logits, unknown)


def test_long_text_is_scored_to_the_end(tmp_path):
    model = XlmrModel(make_tiny(tmp_path / "tiny", 1))
    seen = []
    model.model.register_forward_pre_hook(
        lambda module, args, kwargs: seen.append(kwargs["input_ids"]), with_kwargs=True
    )
    model.score("a" * 600 + "z")
    z = model.tokenizer.convert_tokens_to_ids("z")
    assert seen[0].shape[0] > 1
    assert (seen[0] == z).any()


@pytest.mark.parametrize("num_labels", [1, 2])
def test_finetune_learns_saves_and_serves(tmp_path, monkeypatch, num_labels):
    tiny = make_tiny(tmp_path / "tiny", num_labels)
    out = tmp_path / "tuned"
    summary = finetune(SEED_PATH, out, base=tiny, epochs=40, lr=5e-3)
    assert set(summary["xlmr_after"]) == {"en", "km"}
    assert json.loads((out / "metrics.json").read_text()) == summary

    monkeypatch.setenv("MODEL", str(out))
    with TestClient(app) as client:
        rude = client.post("/predict", json={"text": "you are an idiot"}).json()
        polite = client.post("/predict", json={"text": "thank you for inviting us"}).json()
    assert rude["model_version"] == "tuned"
    assert rude["score"] > polite["score"]


def test_finetune_refuses_test_messages_seen_in_training(tmp_path):
    with pytest.raises(ValueError, match="also in the training data"):
        finetune(SEED_PATH, tmp_path / "out", test=SEED_PATH)


def test_sentencepiece_tokenizer_loads(tmp_path):
    """The real XLM-R ships only this file format, which needs extra packages to read."""
    sentencepiece.SentencePieceTrainer.train(
        sentence_iterator=iter([r["text"] for r in load_rows(SEED_PATH)] * 5),
        model_prefix=str(tmp_path / "sentencepiece.bpe"),
        vocab_size=150,
        hard_vocab_limit=False,
        minloglevel=2,
    )
    XLMRobertaConfig().save_pretrained(tmp_path)
    tokens = AutoTokenizer.from_pretrained(tmp_path)("អាល្ងង់").input_ids
    assert len(tokens) > 2


def test_finetune_accepts_a_language_with_a_single_message(tmp_path):
    data = tmp_path / "data.csv"
    data.write_text(SEED_PATH.read_text(encoding="utf-8") + "ah chkuot,km-latn,1\n", "utf-8")
    base = make_tiny(tmp_path / "tiny", 1)
    summary = finetune(data, tmp_path / "out", base=base, epochs=1)
    assert summary["trained_on"] == 33


def test_finetune_handles_small_multilang_and_imbalanced_data(tmp_path):
    rows = [
        ("en rude one", "en", "1"),
        ("en rude two", "en", "1"),
        ("en fine one", "en", "0"),
        ("en fine two", "en", "0"),
        ("en fine three", "en", "0"),
        ("en fine four", "en", "0"),
        ("en fine five", "en", "0"),
        ("អាឆ្កែ", "km", "1"),
        ("អាល្ងង់", "km", "1"),
        ("សូមអបអរសាទរ", "km", "0"),
        ("អរគុណច្រើន", "km", "0"),
        ("ជួបគ្នាថ្ងៃស្អែក", "km", "0"),
        ("ម្ហូបឆ្ងាញ់ណាស់", "km", "0"),
        ("អ្នកស្អាតណាស់", "km", "0"),
        ("ah chkae one", "km-latn", "1"),
        ("ah chkae two", "km-latn", "1"),
        ("orkun one", "km-latn", "0"),
        ("orkun two", "km-latn", "0"),
        ("en rude one", "en", "1"),  # duplicate should be dropped before splitting
    ]
    data = tmp_path / "imbalanced.csv"
    lines = ["text,lang,label", *(f"{t},{lang},{label}" for t, lang, label in rows)]
    data.write_text("\n".join(lines) + "\n", encoding="utf-8")
    base = make_tiny(tmp_path / "tiny", 1)
    out = tmp_path / "out"
    summary = finetune(data, out, base=base, epochs=1)
    assert set(summary["thresholds"]) == {"0.3", "0.4", "0.5", "0.6", "0.7"}
    assert json.loads((out / "metrics.json").read_text()) == summary
    assert summary["trained_on"] == 12


def test_notebook_is_valid_json_and_pins_sklearn():
    import re

    nb_path = Path(__file__).parent.parent / "notebooks" / "finetune_xlmr.ipynb"
    raw = nb_path.read_text(encoding="utf-8")
    nb = json.loads(raw)
    sources = "\n".join("".join(cell["source"]) for cell in nb["cells"])
    for pin in (
        "transformers==5.27.1",
        "scikit-learn==1.10.0",
        "sentencepiece==0.2.3",
        "protobuf==7.37.1",
    ):
        assert pin in sources
    assert re.search(r"[\u0e00-\u0e7f]", raw) is None
    assert re.search(r"\bhf_[A-Za-z0-9]{10,}\b", raw) is None
    for cell in nb["cells"]:
        if cell["cell_type"] == "code":
            py_lines = [
                line for line in cell["source"] if not line.lstrip().startswith(("!", "%"))
            ]
            compile("".join(py_lines), cell.get("id", "cell"), "exec")


def test_cpu_scoring_does_not_probe_cuda_stream(tmp_path, monkeypatch):
    import transformers.utils.import_utils as transformers_import_utils
    from model_service.xlmr import guard_cuda_stream_probe

    # Guard must already be installed and idempotent.
    wrapped = transformers_import_utils.is_cuda_stream_capturing
    guard_cuda_stream_probe()
    assert transformers_import_utils.is_cuda_stream_capturing is wrapped

    model = XlmrModel(make_tiny(tmp_path / "tiny", 1))

    probed = []
    monkeypatch.setattr(
        torch.cuda, "is_current_stream_capturing", lambda: probed.append(True) or True
    )

    # Normal CPU process (CUDA uninitialized): must never probe CUDA.
    monkeypatch.delenv("SPACES_ZERO_GPU", raising=False)
    monkeypatch.delenv("CUDA_VISIBLE_DEVICES", raising=False)
    score = model.score("thank you for inviting us")
    assert 0.0 <= score <= 1.0
    assert probed == []

    # GPU-less ZeroGPU parent process: must not probe even if is_initialized() is spoofed.
    monkeypatch.setenv("SPACES_ZERO_GPU", "1")
    monkeypatch.setenv("CUDA_VISIBLE_DEVICES", "")
    monkeypatch.setattr(torch.cuda, "is_initialized", lambda: True)
    score = model.score("thank you for inviting us")
    assert 0.0 <= score <= 1.0
    assert probed == []

    # Forked ZeroGPU worker with an attached GPU and initialized CUDA: delegates normally.
    monkeypatch.setenv("CUDA_VISIBLE_DEVICES", "GPU-test-uuid")
    assert transformers_import_utils.is_cuda_stream_capturing() is True
    assert probed == [True]


def test_compute_pos_weight_only_reweights_strong_imbalance():
    cpu = torch.device("cpu")
    assert _compute_pos_weight([{"label": 0}, {"label": 1}], cpu) is None
    assert _compute_pos_weight([{"label": 0}] * 295 + [{"label": 1}] * 225, cpu) is None
    assert _compute_pos_weight([{"label": 0}] * 2 + [{"label": 1}], cpu) is None
    assert _compute_pos_weight([{"label": 0}] + [{"label": 1}] * 2, cpu) is None
    assert _compute_pos_weight([{"label": 1}] * 3, cpu) is None

    w5 = _compute_pos_weight([{"label": 0}] * 5 + [{"label": 1}], cpu)
    assert w5 is not None and w5.item() == pytest.approx(5.0)
    w_high = _compute_pos_weight([{"label": 0}] * 50 + [{"label": 1}], cpu)
    assert w_high is not None and w_high.item() == pytest.approx(10.0)
    w_low = _compute_pos_weight([{"label": 0}] + [{"label": 1}] * 20, cpu)
    assert w_low is not None and w_low.item() == pytest.approx(0.1)


def test_use_bf16_avoids_emulation(monkeypatch):
    assert _use_bf16(torch.device("cpu")) is False

    seen = []

    def fake_supported(including_emulation=True):
        seen.append(including_emulation)
        return True

    monkeypatch.setattr(torch.cuda, "is_bf16_supported", fake_supported)
    assert _use_bf16(torch.device("cuda")) is True
    assert seen == [False]

    seen.clear()
    monkeypatch.setattr(
        torch.cuda,
        "is_bf16_supported",
        lambda including_emulation=True: (seen.append(including_emulation), False)[1],
    )
    assert _use_bf16(torch.device("cuda")) is False
    assert seen == [False]


def test_finetune_records_best_epoch_and_restores_best_weights(tmp_path, monkeypatch):
    import model_service.finetune as ft

    tiny = make_tiny(tmp_path / "tiny", 1)
    out = tmp_path / "out"
    summary = finetune(SEED_PATH, out, base=tiny, epochs=3)
    assert summary["epochs"] == 3
    assert 1 <= summary["best_epoch"] <= 3
    assert json.loads((out / "metrics.json").read_text()) == summary

    # Verify fit() actually restores the earlier best epoch when later epochs score worse.
    model = XlmrModel(tiny)
    rows = load_rows(SEED_PATH)[:8]
    snapshots = []
    call_count = {"n": 0}
    real_eval = ft._eval_metrics

    def fake_eval(eval_rows, eval_scores):
        call_count["n"] += 1
        snapshots.append(
            {k: v.detach().cpu().clone() for k, v in model.model.state_dict().items()}
        )
        _, _, per_lang = real_eval(eval_rows, eval_scores)
        score = 0.9 if call_count["n"] == 1 else 0.2
        return score, -0.5, per_lang

    monkeypatch.setattr(ft, "_eval_metrics", fake_eval)
    best_epoch = fit(model, rows, epochs=2, batch_size=4, lr=1e-3, eval_rows=rows[:2])
    assert best_epoch == 1
    for name, param in model.model.state_dict().items():
        assert torch.equal(param.cpu(), snapshots[0][name])
    assert any(not torch.equal(snapshots[0][k], snapshots[1][k]) for k in snapshots[0])


def test_restore_decayed_embeddings_replaces_only_decayed_rows(tmp_path):
    donor_dir = make_tiny(tmp_path / "donor", 1)
    donor_xlmr = XlmrModel(donor_dir)
    donor_emb = donor_xlmr.model.get_input_embeddings().weight.detach().clone()

    target = XlmrModel(donor_dir)
    emb = target.model.get_input_embeddings().weight
    pad_id = target.model.config.pad_token_id
    with torch.no_grad():
        emb[pad_id].zero_()
        emb[4].mul_(1e-4)
        emb[5].mul_(1e-4)
        emb[6].mul_(0.95)
        emb[7].mul_(0.95)

    restored = restore_decayed_embeddings(target.model, donor=donor_dir)
    assert restored == 2
    after = target.model.get_input_embeddings().weight.detach()
    assert torch.allclose(after[4], donor_emb[4])
    assert torch.allclose(after[5], donor_emb[5])
    assert torch.allclose(after[6], donor_emb[6] * 0.95)
    assert torch.allclose(after[7], donor_emb[7] * 0.95)
    assert torch.count_nonzero(after[pad_id]).item() == 0


def test_finetune_restores_embeddings_and_skips_embedding_weight_decay(tmp_path):
    donor_dir = make_tiny(tmp_path / "donor", 1)
    base_dir = tmp_path / "base"
    base_xlmr = XlmrModel(donor_dir)
    with torch.no_grad():
        emb = base_xlmr.model.get_input_embeddings().weight
        emb[4:9].mul_(1e-4)
    base_xlmr.model.save_pretrained(base_dir)
    base_xlmr.tokenizer.save_pretrained(base_dir)

    summary = finetune(
        SEED_PATH, tmp_path / "out", base=str(base_dir), embedding_donor=donor_dir, epochs=1
    )
    assert summary["restored_embeddings"] == 5

    # Unseen token embedding must stay bit-for-bit identical (no weight decay).
    model = XlmrModel(donor_dir)
    rows = load_rows(SEED_PATH)[:4]
    used_ids = {
        tid for r in rows for tid in model.tokenizer(r["text"])["input_ids"]
    }
    unused_id = next(
        i for i in range(4, model.model.config.vocab_size) if i not in used_ids
    )
    before = model.model.get_input_embeddings().weight[unused_id].detach().clone()
    fit(model, rows, epochs=2, batch_size=2, lr=1e-2)
    after = model.model.get_input_embeddings().weight[unused_id].detach()
    assert torch.equal(after, before)


def test_finetune_records_accuracy_and_serves_metrics(tmp_path, monkeypatch):
    tiny = make_tiny(tmp_path / "tiny", 1)
    assert XlmrModel(tiny).metrics is None

    out = tmp_path / "tuned"
    summary = finetune(SEED_PATH, out, base=tiny, epochs=2, lr=1e-3)
    assert set(summary["xlmr_train"]) == {"en", "km"}
    for split in ("xlmr_train", "xlmr_after"):
        for lang_metrics in summary[split].values():
            assert 0.0 <= lang_metrics["accuracy"] <= 1.0

    loaded = XlmrModel(str(out))
    assert loaded.metrics == summary

    monkeypatch.setenv("MODEL", str(out))
    with TestClient(app) as client:
        reply = client.get("/metrics")
    assert reply.status_code == 200
    assert reply.json() == {"model_version": "tuned", "metrics": summary}


def test_parse_model_source_handles_huggingface_and_modelscope(monkeypatch):
    from model_service.xlmr import parse_model_source

    monkeypatch.delenv("MODEL_HUB", raising=False)
    assert parse_model_source("me/repo") == ("huggingface", "me/repo", "main")
    assert parse_model_source("modelscope:me/repo") == ("modelscope", "me/repo", "master")
    assert parse_model_source("ms:me/repo", revision="v1") == ("modelscope", "me/repo", "v1")

    monkeypatch.setenv("MODEL_HUB", "modelscope")
    assert parse_model_source("me/repo") == ("modelscope", "me/repo", "master")
    assert parse_model_source("hf:me/repo") == ("huggingface", "me/repo", "main")
    assert parse_model_source("kaggle:me/model/transformers/default") == (
        "kaggle",
        "me/model/transformers/default",
        "",
    )
    assert parse_model_source("kaggle:me/model/transformers/default", revision="2") == (
        "kaggle",
        "me/model/transformers/default",
        "2",
    )

    monkeypatch.setenv("MODEL_HUB", "kaggle")
    assert parse_model_source("me/model/transformers/default") == (
        "kaggle",
        "me/model/transformers/default",
        "",
    )

    with pytest.raises(ValueError, match="Unsupported MODEL_HUB"):
        parse_model_source("me/repo", hub="unknown")


def test_xlmr_loads_from_modelscope_snapshot_and_metrics(tmp_path, monkeypatch):
    import builtins
    import model_service.xlmr as xlmr_mod

    tiny = Path(make_tiny(tmp_path / "ms_local", 1))
    sample_metrics = {"trained_on": 10, "xlmr_after": {"km": {"n": 2, "accuracy": 1.0, "f1": 1.0}}}
    (tiny / "metrics.json").write_text(json.dumps(sample_metrics), encoding="utf-8")

    seen = []

    def fake_download(repo_id, revision="master", **kwargs):
        seen.append((repo_id, revision))
        return tiny

    monkeypatch.setattr(xlmr_mod, "download_modelscope_snapshot", fake_download)
    monkeypatch.setenv("MODEL_HUB", "modelscope")
    monkeypatch.setenv("MODEL", "kuyrathdaro/xlmr-kh-en-wish-moderator")
    monkeypatch.delenv("MODEL_REVISION", raising=False)

    with TestClient(app) as client:
        health = client.get("/health").json()
        metrics = client.get("/metrics").json()
        pred = client.post("/predict", json={"text": "hello"}).json()

    assert seen == [("kuyrathdaro/xlmr-kh-en-wish-moderator", "master")]
    assert health == {
        "status": "ok",
        "model_version": "modelscope:kuyrathdaro/xlmr-kh-en-wish-moderator@master",
    }
    assert metrics["metrics"] == sample_metrics
    assert 0.0 <= pred["score"] <= 1.0

    # Helpful error if modelscope-hub is not installed.
    real_import = builtins.__import__

    def block_ms(name, *args, **kwargs):
        if name.startswith("modelscope"):
            raise ImportError(name)
        return real_import(name, *args, **kwargs)

    monkeypatch.undo()
    monkeypatch.setattr(builtins, "__import__", block_ms)
    with pytest.raises(RuntimeError, match="pip install modelscope-hub"):
        xlmr_mod.download_modelscope_snapshot("kuyrathdaro/xlmr-kh-en-wish-moderator")


def test_xlmr_loads_from_kaggle_snapshot_and_metrics(tmp_path, monkeypatch):
    import builtins
    import model_service.xlmr as xlmr_mod

    tiny = Path(make_tiny(tmp_path / "kaggle_local", 1))
    sample_metrics = {"trained_on": 12, "xlmr_after": {"km": {"n": 3, "accuracy": 1.0, "f1": 1.0}}}
    (tiny / "metrics.json").write_text(json.dumps(sample_metrics), encoding="utf-8")

    seen = []

    def fake_download(handle, revision=""):
        seen.append((handle, revision))
        return tiny

    monkeypatch.setattr(xlmr_mod, "download_kaggle_snapshot", fake_download)
    monkeypatch.setenv("MODEL_HUB", "kaggle")
    monkeypatch.setenv("MODEL", "kuyrathdaro/xlmr-kh-en-wish-moderator/transformers/default")
    monkeypatch.setenv("MODEL_REVISION", "2")

    with TestClient(app) as client:
        health = client.get("/health").json()
        metrics = client.get("/metrics").json()
        pred = client.post("/predict", json={"text": "hello"}).json()

    assert seen == [("kuyrathdaro/xlmr-kh-en-wish-moderator/transformers/default", "2")]
    assert health == {
        "status": "ok",
        "model_version": "kaggle:kuyrathdaro/xlmr-kh-en-wish-moderator/transformers/default@2",
    }
    assert metrics["metrics"] == sample_metrics
    assert 0.0 <= pred["score"] <= 1.0

    # Helpful error if kagglehub is not installed.
    real_import = builtins.__import__

    def block_kaggle(name, *args, **kwargs):
        if name == "kagglehub":
            raise ImportError(name)
        return real_import(name, *args, **kwargs)

    monkeypatch.undo()
    monkeypatch.setattr(builtins, "__import__", block_kaggle)
    with pytest.raises(RuntimeError, match="pip install kagglehub"):
        xlmr_mod.download_kaggle_snapshot("kuyrathdaro/xlmr-kh-en-wish-moderator/transformers/default")


def test_score_checks_lowercase_variant_for_capitalized_latin_and_skips_for_khmer():
    seen_batches = []

    class FakeBatch(dict):
        def to(self, device):
            return self

    class FakeTokenizer:
        def __call__(self, texts, *args, **kwargs):
            seen_batches.append(list(texts))
            ids = torch.tensor([[1 if t == t.lower() else 0] for t in texts], dtype=torch.long)
            return FakeBatch({"input_ids": ids, "attention_mask": torch.ones_like(ids)})

    class FakeModel:
        device = torch.device("cpu")
        config = XLMRobertaConfig(num_labels=1)

        def __call__(self, input_ids, attention_mask):
            # Lowercase token (1) gets logit +2.0 (~0.88), capitalized (0) gets -4.0 (~0.018).
            logits = torch.where(input_ids == 1, 2.0, -4.0).float()
            return type("Out", (), {"logits": logits})()

    wrapper = object.__new__(XlmrModel)
    wrapper.tokenizer = FakeTokenizer()
    wrapper.model = FakeModel()

    score_cap = wrapper.score("Kab jarn lov")
    assert seen_batches[-1] == ["Kab jarn lov", "kab jarn lov"]
    assert score_cap == pytest.approx(torch.sigmoid(torch.tensor(2.0)).item())

    wrapper.score("kab jarn lov")
    assert seen_batches[-1] == ["kab jarn lov"]

    khmer = "សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល"
    wrapper.score(khmer)
    assert seen_batches[-1] == [khmer]


def test_augment_case_varies_latin_and_preserves_khmer():
    import random

    from model_service.finetune import augment_case

    khmer = "សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល"
    rng = random.Random(0)
    assert {augment_case(khmer, rng) for _ in range(30)} == {khmer}

    rng = random.Random(0)
    lower_variants = {augment_case("kab jarn lov", rng) for _ in range(50)}
    assert lower_variants == {"kab jarn lov", "Kab jarn lov"}

    rng = random.Random(1)
    mixed_variants = {augment_case("Kab Jarn Lov", rng) for _ in range(50)}
    assert mixed_variants == {"Kab Jarn Lov", "kab jarn lov", "Kab jarn lov"}


def test_dedupe_is_case_insensitive():
    from model_service.finetune import dedupe

    rows = [
        {"text": "kab jarn lov", "lang": "km-latn", "label": "1"},
        {"text": "Kab jarn lov", "lang": "km-latn", "label": "1"},
        {"text": "KAB\u200b JARN LOV", "lang": "km-latn", "label": "1"},
        {"text": "choun por", "lang": "km-latn", "label": "0"},
    ]
    assert dedupe(rows) == [rows[0], rows[3]]


def test_split_sentences_handles_punctuation_newlines_khmer_and_decimals():
    from model_service.xlmr import _score_variants, split_sentences

    mixed = "Congrats! Wishing you 2.5x happiness។\nHope you divorce soon៕\nHi; see you? Dr."
    assert split_sentences(mixed) == [
        "Congrats",
        "Wishing you 2.5x happiness",
        "Hope you divorce soon",
        "see you",
    ]
    assert split_sentences("សូមជូនពរមានសុភមង្គល។") == ["សូមជូនពរមានសុភមង្គល"]
    assert _score_variants("សូមជូនពរមានសុភមង្គល។") == ["សូមជូនពរមានសុភមង្គល។"]


def test_score_catches_rude_sentence_inside_polite_wish():
    seen_batches = []

    class FakeTokenizer:
        def __call__(self, texts, *args, **kwargs):
            seen_batches.append(list(texts))
            ids = torch.tensor([[i] for i in range(len(texts))], dtype=torch.long)
            return {"input_ids": ids, "attention_mask": torch.ones_like(ids)}

    class FakeModel:
        device = torch.device("cpu")
        config = XLMRobertaConfig(num_labels=1)

        def __call__(self, input_ids, attention_mask):
            batch = seen_batches[-1]
            # Only the standalone lowercase second sentence ("kab jarn lov") scores rude (+3.0).
            vals = [[3.0 if batch[int(row[0].item())] == "kab jarn lov" else -4.0] for row in input_ids]
            return type("Out", (), {"logits": torch.tensor(vals, dtype=torch.float)})()

    wrapper = object.__new__(XlmrModel)
    wrapper.tokenizer = FakeTokenizer()
    wrapper.model = FakeModel()

    score = wrapper.score("Congratulations on your wedding!\nKab jarn lov")
    assert seen_batches[-1] == [
        "Congratulations on your wedding! Kab jarn lov",
        "congratulations on your wedding! kab jarn lov",
        "Congratulations on your wedding",
        "Kab jarn lov",
        "congratulations on your wedding",
        "kab jarn lov",
    ]
    assert score == pytest.approx(torch.sigmoid(torch.tensor(3.0)).item())


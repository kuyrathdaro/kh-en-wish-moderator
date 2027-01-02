import pytest

from api import bulk, main
from api.words import compile_words, contains_word
from test_admin import auth, check, client  # noqa: F401  (client is a fixture)


def post(client, path, **body):
    return client.post(f"/admin/api/{path}", json=body, headers=auth())


def test_pasted_examples_dedupe_report_counts_and_use_model(client):
    lines = "ល្ងង់\n\n  Chkuot \nCHKUOT\n\u200b\n" + "x" * 2001
    data = post(client, "examples/import", lines=lines, lang="km-latn", label=1).json()
    assert [e["text"] for e in data["examples"]] == ["ល្ងង់", "Chkuot"]
    assert data["result"] == {"added": 2, "duplicates": 1, "blank": 2, "invalid": [6]}
    assert check(client, "ah CHKUOT ey")["reason"] == "model"
    again = post(client, "examples/import", lines=lines, lang="km-latn", label=1).json()["result"]
    assert (again["added"], again["duplicates"]) == (0, 3)


def test_latin_khmer_words_match_whole_words_only():
    pattern = compile_words(["ah chkae"])
    assert contains_word(pattern, "ngey Ah  Chkae!")
    assert not contains_word(pattern, "ah chkaew")


def test_pasted_examples_share_language_and_label(client):
    data = post(client, "examples/import", lines="ot te\r\nbat", lang="km-latn", label=0).json()
    assert data["examples"] == [
        {"text": "ot te", "lang": "km-latn", "label": 0},
        {"text": "bat", "lang": "km-latn", "label": 0},
    ]


def test_csv_upload_skips_what_it_cannot_use(client):
    csv = (
        "\ufeffLabel,Text,Lang\r\n"
        '1,"you, idiot",EN\r\n'
        "0,អរគុណ,km\r\n"
        ",,\r\n"
        "2,bad label,en\r\n"
        "0,bad language,fr\r\n"
        "0,unquoted, comma,en\r\n"
        "0,អរ\u200bគុណ,km\r\n"
        '1,"two\r\nlines",km-latn\r\n'
    )
    data = post(client, "examples/import-csv", csv=csv).json()
    assert data["result"] == {"added": 3, "duplicates": 1, "blank": 1, "invalid": [5, 6, 7]}
    assert [e["text"] for e in data["examples"]] == ["you, idiot", "អរគុណ", "two lines"]


@pytest.mark.parametrize(
    ("csv", "message"),
    [("", "first row"), ("a,b\n1,2", "first row"), ("text,lang,label\n\ufffd,km,1", "UTF-8")],
)
def test_unusable_csv_explains_why(client, csv, message):
    reply = post(client, "examples/import-csv", csv=csv)
    assert reply.status_code == 400
    assert message in reply.json()["detail"]


def test_download_can_be_uploaded_again(client):
    post(client, "examples/import", lines='say "hi", ok\nអរគុណ', lang="en", label=0)
    downloaded = client.get("/admin/api/examples.csv", headers=auth()).text
    result = post(client, "examples/import-csv", csv=downloaded).json()["result"]
    assert result == {"added": 0, "duplicates": 2, "blank": 0, "invalid": []}


def test_rows_over_the_limit_are_reported(monkeypatch):
    monkeypatch.setattr(bulk, "MAX_ROWS", 2)
    assert bulk.parse_words("a\nb\nc\nd").invalid == [3, 4]


@pytest.mark.parametrize("path", ["examples/import", "examples/import-csv"])
def test_import_needs_the_password(client, path):
    assert client.post(f"/admin/api/{path}", json={}).status_code == 401


def test_import_is_saved_in_one_write(client, monkeypatch):
    writes = []
    monkeypatch.setattr(main.app.state.store.files, "write", lambda *args: writes.append(args))
    post(client, "examples/import", lines="a1\nb1\nc1", lang="en", label=0)
    assert len(writes) == 1

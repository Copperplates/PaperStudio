from __future__ import annotations

import sys
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[1]
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from backend.config import ANTIGRAVITY_INBOX_FILE  # noqa: E402
from backend.main import app  # noqa: E402
from backend.services.pdf_service import extract_arxiv_id  # noqa: E402

client = TestClient(app)


def test_health_and_settings() -> None:
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["ok"] is True

    s = client.get("/api/settings")
    assert s.status_code == 200
    data = s.json()
    assert data["llm_model"] == "deepseekv4.1flash"
    assert "literature_vault" in data["vault_dir"]


def test_vault_papers_loaded() -> None:
    r = client.get("/api/vault/papers")
    assert r.status_code == 200
    data = r.json()
    assert data["count"] >= 30
    first = data["papers"][0]
    assert first["id"].startswith("vault::")
    assert first["title"]

    # Read note without mutating
    nr = client.get("/api/notes", params={"paper_id": first["id"]})
    assert nr.status_code == 200
    note = nr.json()
    assert note["is_vault"] is True
    assert "精读笔记" in note["content"] or len(note["content"]) > 20


def test_zotero_snapshot_read() -> None:
    r = client.get("/api/zotero/library")
    assert r.status_code == 200
    data = r.json()
    assert data["available"] is True
    assert isinstance(data["collections"], list)
    assert isinstance(data["items"], list)


def test_arxiv_id_parser() -> None:
    assert extract_arxiv_id("https://arxiv.org/abs/2503.18666") == "2503.18666"
    assert extract_arxiv_id("https://arxiv.org/pdf/2401.12345v2.pdf") == "2401.12345v2"
    assert extract_arxiv_id("2503.18666") == "2503.18666"
    assert extract_arxiv_id("https://example.com/no-arxiv") is None


def test_antigravity_bridge() -> None:
    r = client.post(
        "/api/ai/antigravity-bridge",
        json={
            "paper_id": "vault::test",
            "paper_title": "Sample Paper",
            "paper_venue": "Journal 2026",
            "page_num": 3,
            "selected_text": "First observation.",
            "question": "请解释这段话。",
        },
    )
    assert r.status_code == 200
    res = r.json()
    assert res["ok"] is True
    assert ANTIGRAVITY_INBOX_FILE.exists()
    text = ANTIGRAVITY_INBOX_FILE.read_text(encoding="utf-8")
    assert "Sample Paper" in text
    assert "First observation" in text


def test_knowledge_graph_and_matrix() -> None:
    gr = client.get("/api/graph")
    assert gr.status_code == 200
    g = gr.json()
    assert g["stats"]["total_papers"] >= 30
    assert len(g["topics"]) >= 3
    assert len(g["edges"]) >= 30

    mr = client.get("/api/matrix")
    assert mr.status_code == 200
    m = mr.json()
    assert len(m["columns"]) >= 3

    exp_md = client.post("/api/matrix/export", json={"paper_ids": [], "format": "markdown"})
    assert exp_md.status_code == 200
    assert "| 论文 |" in exp_md.json()["text"]

    exp_tex = client.post("/api/matrix/export", json={"paper_ids": [], "format": "latex"})
    assert exp_tex.status_code == 200
    assert "\\begin{table*}" in exp_tex.json()["text"]


def test_highlights_and_library_search() -> None:
    pid = "vault::test_hl_paper"
    add_r = client.post(
        "/api/highlights",
        json={
            "paper_id": pid,
            "lang": "en",
            "page": 2,
            "color": "yellow",
            "text": "Sample highlighted claim",
            "rects": [{"x": 10.0, "y": 20.0, "w": 100.0, "h": 14.0}],
        },
    )
    assert add_r.status_code == 200
    hl_id = add_r.json()["item"]["id"]

    list_r = client.get("/api/highlights", params={"paper_id": pid})
    assert list_r.status_code == 200
    assert any(x["id"] == hl_id for x in list_r.json()["items"])

    del_r = client.delete(f"/api/highlights/{hl_id}", params={"paper_id": pid})
    assert del_r.status_code == 200
    assert not any(x["id"] == hl_id for x in del_r.json()["items"])

    sr = client.get("/api/library/search", params={"q": "observations"})
    assert sr.status_code == 200
    assert len(sr.json()["hits"]) >= 1


def test_note_conflict_and_backup():
    from backend.config import DATA_DIR
    paper = "vault::Article2"
    initial = client.get("/api/notes",params={"paper_id":paper}).json()
    payload = {"paper_id":paper,"revision":initial["revision"],"content":"Draft A"}
    saved = client.post("/api/notes", json=payload)
    assert saved.status_code == 200 and saved.json()["content"] == "Draft A"
    assert client.post("/api/notes", json=payload).status_code == 409
    assert list((DATA_DIR/"history").rglob("*.md"))


def test_credentials_and_origins():
    from backend.config import SETTINGS_FILE, load_settings
    if sys.platform == "win32":
        result = client.post("/api/settings",json={"llm_api_key":"fake-private-value"})
        assert result.json()["has_key"]
        assert "fake-private-value" not in SETTINGS_FILE.read_text(encoding="utf-8") + result.text
        assert load_settings()["llm_api_key"] == "fake-private-value"
        client.post("/api/settings",json={"llm_api_key":""})
    assert client.get("/api/settings",headers={"Origin":"https://example.com"}).status_code == 403


def test_sources_and_full_pages(tmp_path):
    import fitz
    with fitz.open() as document:
        for number in range(14):
            page = document.new_page()
            if number == 13:
                page.insert_text((50,80),"veryraretext")
        document.save(tmp_path/"same.pdf")
    nested=tmp_path/"nested"
    nested.mkdir()
    (nested/"same.pdf").write_bytes((tmp_path/"same.pdf").read_bytes())
    payload={"folder_path":str(tmp_path)}
    first=client.post("/api/pdf/import-folder",json=payload).json()
    second=client.post("/api/pdf/import-folder",json=payload).json()
    assert first["items"]==second["items"] and len(set(item["id"] for item in first["items"]))==2
    assert first["duplicates"]==0 and second["duplicates"]==2
    hits=client.get("/api/library/search",params={"q":"veryraretext"}).json()["hits"]
    assert len(hits)==2 and all(hit["page"]==14 for hit in hits)
    graph=client.get("/api/graph").json()
    assert any(edge["kind"]=="tag" for edge in graph["edges"])
    assert any(node["id"]=="zotero::sample" for node in graph["nodes"])


def test_citation_styles():
    paper={"id":"local::sample","title":"Observations","date":"2019","kind":"journalArticle","authors":"Ann Jones; Brian Smith","venue":"Journal"}
    for style in ("ieee","apa","gbt7714","bibtex"):
        result=client.post("/api/citation",json={"paper":paper,"style":style}).json()["text"]
        assert "2019" in result and "JONES" in result.upper() and "SMITH" in result.upper(), result
    paper.pop("date")
    assert "year =" not in client.post("/api/citation",json={"paper":paper,"style":"bibtex"}).json()["text"]


def test_translation_failure_protects_source(tmp_path,monkeypatch):
    import fitz
    import pytest
    from backend.services import pdf_service
    source=tmp_path/"original.pdf"
    with fitz.open() as document:
        page=document.new_page()
        page.insert_text((60,100),"An observation about the effects of temperature on the results.")
        page.insert_text((60,200),"E = mc2")
        document.save(source)
    initial=source.read_bytes()
    monkeypatch.setattr(pdf_service,"load_settings",lambda:{"llm_api_key":"sample"})
    monkeypatch.setattr(pdf_service,"_translate_blocks_with_llm",lambda *args:{})
    with pytest.raises(ValueError):
        pdf_service._run_pymupdf_llm_translation("local::demo",str(source))
    assert source.read_bytes()==initial
    monkeypatch.setattr(pdf_service,"_translate_blocks_with_llm",lambda *args:{"0":"研究结果。"})
    output=pdf_service._run_pymupdf_llm_translation("local::demo",str(source))
    with fitz.open(output) as document:
        assert "E = mc2" in document[0].get_text()
        assert "研究" in document[0].get_text()
    assert source.read_bytes()==initial


def test_p2_extensions(tmp_path):
    # P2-02 Bookmarks CRUD
    pid = "vault::p2_demo"
    add = client.post("/api/bookmarks", json={"paper_id": pid, "page": 4, "lang": "en", "note": "关键公式"}).json()
    assert add["ok"] is True
    bid = add["item"]["id"]
    listed = client.get("/api/bookmarks", params={"paper_id": pid}).json()["items"]
    assert any(b["id"] == bid and b["page"] == 4 for b in listed)
    upd = client.patch(f"/api/bookmarks/{bid}", json={"paper_id": pid, "note": "已更新说明"}).json()["items"]
    assert any(b["note"] == "已更新说明" for b in upd)
    rem = client.delete(f"/api/bookmarks/{bid}", params={"paper_id": pid}).json()["items"]
    assert not any(b["id"] == bid for b in rem)

    # P2-03 Reading progress (furthest page tracked without auto-marking done)
    p1 = client.post("/api/progress", json={"paper_id": pid, "page": 5, "total_pages": 10}).json()["progress"]
    assert p1["furthest_page"] == 5
    p2 = client.post("/api/progress", json={"paper_id": pid, "page": 2, "total_pages": 10}).json()["progress"]
    assert p2["furthest_page"] == 5 and p2["last_page"] == 2

    # P2-05 Safe note template (unknown placeholders preserved verbatim)
    tpl = client.post(
        "/api/notes/template-preview",
        json={"template": "# {title}\n日期:{date}\n保留:{unknown_var}", "title": "测试论文", "source": "本地"},
    ).json()["preview"]
    assert "测试论文" in tpl and "{unknown_var}" in tpl

    # P2-09 Glossary batch preview & conflict detection
    client.post("/api/settings", json={"glossary_enabled": True, "glossary_terms": [{"source": "VLM", "target": "视觉语言模型"}]})
    prev = client.post("/api/glossary/preview", json={"raw_text": "VLM=多模态大模型\nSAR=合成孔径雷达"}).json()
    assert len(prev["items"]) == 2 and len(prev["conflicts"]) == 1

    # P2-10 Scanned PDF page detection & cache clear
    import fitz
    blank_pdf = tmp_path / "scanned.pdf"
    with fitz.open() as doc:
        doc.new_page()
        doc.save(blank_pdf)
    chk = client.get("/api/ocr/check", params={"path": str(blank_pdf), "page": 1}).json()
    assert chk["has_text"] is False
    clr = client.post("/api/ocr/clear-cache").json()
    assert clr["ok"] is True

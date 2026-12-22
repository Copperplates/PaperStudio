from __future__ import annotations

from ..config import DATA_DIR, serialized, atomic
from fastapi import HTTPException
import time
import hashlib
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import yaml

from ..config import PDF_CACHE_DIR, load_settings, update_paper_binding

FRONTMATTER_RE = re.compile(r"^---\s*\r?\n(.*?)\r?\n---\s*\r?\n?", re.DOTALL)


def _safe_id(raw: str) -> str:
    h = hashlib.md5(raw.encode("utf-8")).hexdigest()[:10]
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", raw)[:40].strip("_")
    return f"{slug}_{h}" if slug else h


def _parse_markdown(text: str) -> Tuple[Dict[str, Any], str]:
    m = FRONTMATTER_RE.match(text)
    if not m:
        return {}, text
    try:
        meta = yaml.safe_load(m.group(1)) or {}
        if not isinstance(meta, dict):
            meta = {}
    except Exception as error:
        raise ValueError("笔记属性格式有误，已停止写入") from error
    body = text[m.end() :]
    return meta, body


def _dump_markdown(meta: Dict[str, Any], body: str) -> str:
    if not meta:
        return body
    fm = yaml.safe_dump(meta, allow_unicode=True, sort_keys=False).strip()
    return f"---\n{fm}\n---\n\n{body.lstrip()}"


def resolve_pdf_paths(paper_id: str) -> Dict[str, Optional[str]]:
    settings = load_settings()
    binding = settings.get("paper_bindings", {}).get(paper_id, {})
    en_pdf = binding.get("en_pdf")
    zh_pdf = binding.get("zh_pdf")

    if en_pdf and not Path(en_pdf).exists():
        en_pdf = None
    if zh_pdf and not Path(zh_pdf).exists():
        zh_pdf = None

    cache_dir = PDF_CACHE_DIR / _safe_id(paper_id)
    if not en_pdf and (cache_dir / "en.pdf").exists():
        en_pdf = str(cache_dir / "en.pdf")
    if not zh_pdf and (cache_dir / "zh.pdf").exists():
        zh_pdf = str(cache_dir / "zh.pdf")

    return {"en_pdf": en_pdf, "zh_pdf": zh_pdf}


def list_vault_papers() -> List[Dict[str, Any]]:
    settings = load_settings()
    vault_dir = Path(settings["vault_dir"])
    if not vault_dir.exists():
        return []

    papers: List[Dict[str, Any]] = []
    for md_path in sorted(vault_dir.rglob("*.md")):
        rel = md_path.relative_to(vault_dir).as_posix()
        paper_id = f"vault::{rel[:-3]}"
        try:
            text = md_path.read_text(encoding="utf-8")
        except Exception:
            continue
        try:
            meta, body = _parse_markdown(text)
        except ValueError:
            meta = {}
        pdfs = resolve_pdf_paths(paper_id)
        folder = md_path.parent.name if md_path.parent != vault_dir else "根目录"
        papers.append(
            {
                "id": paper_id,
                "source_type": "vault",
                "rel_path": rel,
                "abs_path": str(md_path),
                "folder": folder,
                **{key: str(meta.get(key) or "") for key in ("authors","date","doi","volume","issue","pages","kind")},
                "title": str(meta.get("title") or md_path.stem),
                "priority": str(meta.get("priority") or ""),
                "topic": str(meta.get("topic") or ""),
                "venue": str(meta.get("venue") or ""),
                "status": str(meta.get("status") or "unread"),
                "url": str(meta.get("url") or ""),
                "tags": meta.get("tags") if isinstance(meta.get("tags"), list) else [],
                "has_en_pdf": bool(pdfs["en_pdf"]),
                "has_zh_pdf": bool(pdfs["zh_pdf"]),
                "en_pdf": pdfs["en_pdf"],
                "zh_pdf": pdfs["zh_pdf"],
            }
        )

    # Sort by priority P0 -> P1 -> P2 -> others, then title
    def sort_key(p: Dict[str, Any]) -> Tuple[int, str]:
        pr = p["priority"]
        rank = 0 if "P0" in pr else (1 if "P1" in pr else (2 if "P2" in pr else 3))
        return (rank, p["title"].lower())

    papers.sort(key=sort_key)
    return papers


def _find_vault_md_path(paper_id: str) -> Optional[Path]:
    if not paper_id.startswith("vault::"):
        return None
    rel = paper_id[len("vault::") :] + ".md"
    vault_dir = Path(load_settings()["vault_dir"])
    candidate = (vault_dir / rel).resolve()
    try:
        candidate.relative_to(vault_dir.resolve())
    except ValueError:
        return None
    return candidate if candidate.exists() else None


def get_paper_note(paper_id: str):
    note = read_note(paper_id)
    note["revision"] = hashlib.sha256(note.pop("_raw").encode()).hexdigest()
    return note


def read_note(paper_id: str) -> Dict[str, Any]:
    text = ""
    md_path = _find_vault_md_path(paper_id)
    if paper_id.startswith("vault::") and not md_path:
        raise HTTPException(404,"笔记文件已移动，请先重新连接笔记库")
    if md_path:
        text = md_path.read_text(encoding="utf-8")
        meta, body = _parse_markdown(text)
        return {
            "paper_id": paper_id,
            "_raw": text, "is_vault": True,
            "path": str(md_path),
            "meta": meta,
            "status": str(meta.get("status") or "unread"),
            "content": body,
        }

    # For non-vault papers (e.g. Zotero or local upload), store sidecar markdown in .paper_studio/notes
    notes_dir = PDF_CACHE_DIR.parent / "notes"
    notes_dir.mkdir(parents=True, exist_ok=True)
    sidecar = notes_dir / f"{_safe_id(paper_id)}.md"
    if sidecar.exists():
        text = sidecar.read_text(encoding="utf-8")
        meta, body = _parse_markdown(text)
    else:
        from .p2_service import render_note_template

        settings = load_settings()
        meta = {"status": "reading"}
        src_label = "Zotero" if paper_id.startswith("zotero::") else "本地 PDF"
        title_hint = paper_id.split("::", 1)[-1]
        body = render_note_template(settings.get("note_template"), title=title_hint, source=src_label)
    return {
        "paper_id": paper_id,
        "_raw": text, "is_vault": False,
        "path": str(sidecar),
        "meta": meta,
        "status": str(meta.get("status") or "reading"),
        "content": body,
    }


def write_note(note, meta, body):
    path = Path(note["path"])
    previous = path.read_bytes() if path.exists() else b""
    revision = hashlib.sha256(previous.decode().replace("\r\n","\n").encode()).hexdigest()
    if revision != note["revision"]:
        raise HTTPException(409, "笔记已在其他地方修改")
    if previous:
        folder = DATA_DIR / "history" / _safe_id(note["paper_id"])
        atomic(folder / f"{time.time_ns()}.md", previous)
    atomic(path, _dump_markdown(meta, body))


@serialized
def save_paper_note(
    paper_id: str,
    content: Optional[str] = None,
    status: Optional[str] = None,
    append_snippet: Optional[str] = None,
    revision: Optional[str] = None,
) -> Dict[str, Any]:
    note = get_paper_note(paper_id)
    path = Path(note["path"])
    meta = dict(note["meta"])
    if revision is not None and revision != note["revision"]:
        raise HTTPException(409, "笔记已在其他地方修改")
    body = note["content"] if content is None else content

    if status is not None:
        meta["status"] = status
    if append_snippet:
        sep = "\n\n" if body and not body.endswith("\n\n") else ""
        body = f"{body}{sep}{append_snippet.strip()}\n"

    path.parent.mkdir(parents=True, exist_ok=True)
    write_note(note, meta, body)
    return get_paper_note(paper_id)


@serialized
def update_paper_metadata(paper_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
    note = get_paper_note(paper_id)
    path = Path(note["path"])
    meta = dict(note["meta"])
    allowed = ("title", "venue", "topic", "priority", "url", "status", "tags", "authors", "date", "doi", "volume", "issue", "pages", "kind")
    for k in allowed:
        if k in updates and updates[k] is not None:
            meta[k] = updates[k]
    path.parent.mkdir(parents=True, exist_ok=True)
    write_note(note, meta, note["content"])
    return get_paper_note(paper_id)


def get_pdf_cache_dir(paper_id: str) -> Path:
    d = PDF_CACHE_DIR / _safe_id(paper_id)
    d.mkdir(parents=True, exist_ok=True)
    return d


def bind_pdf_path(paper_id: str, lang: str, file_path: str) -> Dict[str, Any]:
    field = "en_pdf" if lang == "en" else "zh_pdf"
    if lang == "en":
        previous=load_settings()["paper_bindings"].get(paper_id,{})
        if previous.get(field) != file_path:
            update_paper_binding(paper_id,translated_source=None,page_states=None)
    return update_paper_binding(paper_id, **{field: file_path})

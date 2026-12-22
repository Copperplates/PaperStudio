from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import fitz

from ..config import DATA_DIR, atomic, ensure_dirs, load_settings, save_settings

BOOKMARKS_DIR = DATA_DIR / "bookmarks"
OCR_CACHE_DIR = DATA_DIR / "ocr_cache"

DEFAULT_NOTE_TEMPLATE = """## 精读笔记

- **标题**：{title}
- **日期**：{date}
- **来源**：{source}

### 核心问题与方法
- 

### 关键实验与结论
- 

### 启发与关联
- 
"""


def _paper_hash(paper_id: str) -> str:
    return hashlib.md5(paper_id.encode("utf-8")).hexdigest()[:16]


# ---------- P2-02: Page Bookmarks ----------


def _bookmark_file(paper_id: str) -> Path:
    ensure_dirs()
    BOOKMARKS_DIR.mkdir(parents=True, exist_ok=True)
    return BOOKMARKS_DIR / f"{_paper_hash(paper_id)}.json"


def list_bookmarks(paper_id: str) -> List[Dict[str, Any]]:
    p = _bookmark_file(paper_id)
    if not p.exists():
        return []
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def add_bookmark(
    paper_id: str, page: int, lang: str = "en", note: str = ""
) -> Dict[str, Any]:
    items = list_bookmarks(paper_id)
    entry = {
        "id": uuid.uuid4().hex[:12],
        "paper_id": paper_id,
        "page": int(page),
        "lang": lang if lang in ("en", "zh") else "en",
        "note": note.strip(),
        "created_at": datetime.now().isoformat(timespec="seconds"),
    }
    items.append(entry)
    items.sort(key=lambda x: (x.get("page", 1), x.get("created_at", "")))
    atomic(_bookmark_file(paper_id), json.dumps(items, ensure_ascii=False, indent=2))
    return entry


def update_bookmark(paper_id: str, bookmark_id: str, note: str) -> List[Dict[str, Any]]:
    items = list_bookmarks(paper_id)
    for item in items:
        if item.get("id") == bookmark_id:
            item["note"] = note.strip()
    atomic(_bookmark_file(paper_id), json.dumps(items, ensure_ascii=False, indent=2))
    return items


def delete_bookmark(paper_id: str, bookmark_id: str) -> List[Dict[str, Any]]:
    items = [x for x in list_bookmarks(paper_id) if x.get("id") != bookmark_id]
    atomic(_bookmark_file(paper_id), json.dumps(items, ensure_ascii=False, indent=2))
    return items


# ---------- P2-03: Reading Progress (never auto-marks done) ----------


def update_reading_progress(
    paper_id: str, page: int, total_pages: int = 0
) -> Dict[str, Any]:
    settings = load_settings()
    prog = dict(settings.get("reading_progress") or {})
    cur = dict(prog.get(paper_id) or {})
    prev_furthest = int(cur.get("furthest_page", 0) or 0)
    cur_page = max(1, int(page))
    tot = max(int(total_pages or 0), int(cur.get("total_pages", 0) or 0), cur_page)
    cur.update(
        {
            "last_page": cur_page,
            "furthest_page": max(prev_furthest, cur_page),
            "total_pages": tot,
            "last_read_at": datetime.now().isoformat(timespec="seconds"),
        }
    )
    prog[paper_id] = cur
    save_settings({"reading_progress": prog})
    return cur


# ---------- P2-05: Safe Note Template Rendering ----------


def render_note_template(
    template: Optional[str], title: str = "", source: str = ""
) -> str:
    tpl = (template or "").strip() or DEFAULT_NOTE_TEMPLATE
    known = {
        "title": title or "未命名文献",
        "date": datetime.now().strftime("%Y-%m-%d"),
        "source": source or "本地文献库",
    }

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        return known[key] if key in known else match.group(0)

    return re.sub(r"\{([a-zA-Z0-9_]+)\}", _replace, tpl)


# ---------- P2-09: Bilingual Glossary ----------


def match_glossary_terms(text: str) -> List[Dict[str, str]]:
    settings = load_settings()
    if not settings.get("glossary_enabled"):
        return []
    terms = settings.get("glossary_terms") or []
    if not terms or not text:
        return []
    low = text.lower()
    matched: List[Dict[str, str]] = []
    # Higher priority first
    ordered = sorted(terms, key=lambda t: -int(t.get("priority", 0) or 0))
    for t in ordered:
        src = str(t.get("source") or "").strip()
        tgt = str(t.get("target") or "").strip()
        if not src or not tgt:
            continue
        aliases = [a.strip() for a in str(t.get("aliases") or "").split(",") if a.strip()]
        candidates = [src] + aliases
        if any(c.lower() in low for c in candidates):
            matched.append({"source": src, "target": tgt})
    return matched[:40]


def preview_glossary_import(raw_text: str) -> Dict[str, Any]:
    settings = load_settings()
    existing = {
        str(t.get("source") or "").strip().lower(): t
        for t in (settings.get("glossary_terms") or [])
    }
    parsed: List[Dict[str, Any]] = []
    conflicts: List[Dict[str, Any]] = []
    for line in (raw_text or "").splitlines():
        clean = line.strip()
        if not clean or clean.startswith("#"):
            continue
        sep = "\t" if "\t" in clean else ("=" if "=" in clean else ("," if "," in clean else None))
        if not sep:
            continue
        parts = [p.strip() for p in clean.split(sep)]
        if len(parts) < 2 or not parts[0] or not parts[1]:
            continue
        entry = {
            "source": parts[0],
            "target": parts[1],
            "aliases": parts[2] if len(parts) > 2 else "",
            "priority": int(parts[3]) if len(parts) > 3 and parts[3].isdigit() else 1,
        }
        if parts[0].lower() in existing:
            conflicts.append({"incoming": entry, "existing": existing[parts[0].lower()]})
        parsed.append(entry)
    return {"items": parsed, "conflicts": conflicts}


# ---------- P2-10: Offline OCR Detection & Cache ----------


def _ocr_cache_file(pdf_path: str, page_num: int) -> Path:
    ensure_dirs()
    OCR_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    key = hashlib.md5(f"{pdf_path}::p{page_num}".encode("utf-8")).hexdigest()[:16]
    return OCR_CACHE_DIR / f"{key}.json"


def check_page_text_layer(pdf_path: str, page_num: int) -> Dict[str, Any]:
    p = Path(pdf_path)
    if not p.exists():
        return {"has_text": True, "ocr_available": False, "cached": None}
    doc = fitz.open(str(p))
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        text = doc[idx].get_text("text").strip()
    finally:
        doc.close()

    cache_file = _ocr_cache_file(pdf_path, page_num)
    cached = None
    if cache_file.exists():
        try:
            cached = json.loads(cache_file.read_text(encoding="utf-8"))
        except Exception:
            cached = None

    tesseract_bin = shutil.which("tesseract")
    return {
        "has_text": len(text) >= 20,
        "char_count": len(text),
        "ocr_available": bool(tesseract_bin),
        "cached": cached,
    }


def run_offline_ocr_page(pdf_path: str, page_num: int, lang: str = "eng+chi_sim") -> Dict[str, Any]:
    cache_file = _ocr_cache_file(pdf_path, page_num)
    if cache_file.exists():
        try:
            return json.loads(cache_file.read_text(encoding="utf-8"))
        except Exception:
            pass

    tesseract_bin = shutil.which("tesseract")
    if not tesseract_bin:
        return {
            "ok": False,
            "available": False,
            "text": "",
            "confidence": 0.0,
            "weak": True,
            "message": "本机未安装离线 OCR 引擎（Tesseract）。你仍可使用「框选范围」配合看图模型阅读，或安装 Tesseract 离线语言包后重试。",
        }

    doc = fitz.open(pdf_path)
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        pix = doc[idx].get_pixmap(dpi=220)
        img_bytes = pix.tobytes("png")
    finally:
        doc.close()

    tmp_img = OCR_CACHE_DIR / f"tmp_{uuid.uuid4().hex[:8]}.png"
    ensure_dirs()
    OCR_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    tmp_img.write_bytes(img_bytes)
    try:
        proc = subprocess.run(
            [tesseract_bin, str(tmp_img), "stdout", "-l", lang],
            capture_output=True,
            text=True,
            timeout=45,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if proc.returncode != 0:
            # Retry with English-only language pack if chi_sim not installed
            proc = subprocess.run(
                [tesseract_bin, str(tmp_img), "stdout", "-l", "eng"],
                capture_output=True,
                text=True,
                timeout=45,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        text = (proc.stdout or "").strip()
        weak = len(text) < 30
        result = {
            "ok": proc.returncode == 0,
            "available": True,
            "page": page_num,
            "text": text,
            "confidence": 0.55 if weak else 0.85,
            "weak": weak,
            "message": "识别文字较少，建议核对原图或使用框选" if weak else "离线 OCR 识别完成（已缓存）",
        }
        atomic(cache_file, json.dumps(result, ensure_ascii=False, indent=2))
        return result
    finally:
        tmp_img.unlink(missing_ok=True)


def clear_ocr_cache() -> Dict[str, Any]:
    if OCR_CACHE_DIR.exists():
        shutil.rmtree(OCR_CACHE_DIR, ignore_errors=True)
    OCR_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    return {"ok": True, "message": "已清理全部离线 OCR 缓存"}

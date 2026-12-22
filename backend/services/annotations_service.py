from __future__ import annotations

from ..config import serialized, atomic
import hashlib
import json
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

from ..config import DATA_DIR, ensure_dirs

ANNOTATIONS_DIR = DATA_DIR / "annotations"


def _file_for(paper_id: str) -> Path:
    ensure_dirs()
    ANNOTATIONS_DIR.mkdir(parents=True, exist_ok=True)
    h = hashlib.md5(paper_id.encode("utf-8")).hexdigest()[:16]
    return ANNOTATIONS_DIR / f"{h}.json"


def list_highlights(paper_id: str) -> List[Dict[str, Any]]:
    p = _file_for(paper_id)
    if not p.exists():
        return []
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception as error:
        raise ValueError("批注文件损坏，已停止覆盖") from error


@serialized
def add_highlight(
    paper_id: str,
    lang: str,
    page: int,
    color: str,
    text: str,
    rects: List[Dict[str, float]],
    note: str = "",
) -> Dict[str, Any]:
    items = list_highlights(paper_id)
    entry = {
        "id": uuid.uuid4().hex[:12],
        "paper_id": paper_id,
        "lang": lang,
        "page": int(page),
        "color": color,
        "text": text,
        "rects": rects,  # normalized coordinates at scale=1.0: [{x, y, w, h}]
        "note": note,
        "created_at": datetime.now().isoformat(timespec="seconds"),
    }
    items.append(entry)
    atomic(_file_for(paper_id), json.dumps(items, ensure_ascii=False, indent=2))
    return entry


@serialized
def update_highlight_note(paper_id: str, highlight_id: str, note: str) -> List[Dict[str, Any]]:
    items = list_highlights(paper_id)
    for item in items:
        if item.get("id") == highlight_id:
            item["note"] = note
    atomic(_file_for(paper_id), json.dumps(items, ensure_ascii=False, indent=2))
    return items


@serialized
def delete_highlight(paper_id: str, highlight_id: str) -> List[Dict[str, Any]]:
    items = [x for x in list_highlights(paper_id) if x.get("id") != highlight_id]
    atomic(_file_for(paper_id), json.dumps(items, ensure_ascii=False, indent=2))
    return items

from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any, Dict

import os
import sys
import tempfile
import base64
from functools import wraps

APP_DIR = Path(__file__).resolve().parents[1]
WORKSPACE_ROOT = APP_DIR
FROZEN = getattr(sys, "frozen", False)
DATA_DIR = Path(os.environ.get("PAPERSTUDIO_DATA", Path(os.getenv("LOCALAPPDATA", Path.home())) / "PaperStudio" if FROZEN else APP_DIR / ".paper_studio"))
PDF_CACHE_DIR = DATA_DIR / "pdfs"
SETTINGS_FILE = DATA_DIR / "settings.json"
ANTIGRAVITY_INBOX_FILE = DATA_DIR / "antigravity_inbox.md"

_lock = threading.RLock()


def serialized(handler):
    @wraps(handler)
    def locked(*args, **kwargs):
        with _lock:
            return handler(*args, **kwargs)
    return locked


def atomic(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        temporary = Path(out.name)
        out.write(content.encode('utf-8') if isinstance(content, str) else content)
        out.flush()
        os.fsync(out.fileno())
    try:
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def protect(value):
    if not value:
        return ""
    if sys.platform != 'win32':
        raise ValueError("请使用 Windows 凭据保护或配置本地模型")
    import win32crypt
    return base64.b64encode(win32crypt.CryptProtectData(value.encode(), "PaperStudio", None, None, None, 1)).decode()


def reveal(value):
    if not value:
        return ""
    import win32crypt
    return win32crypt.CryptUnprotectData(base64.b64decode(value), None, None, None, 1)[1].decode()



def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    PDF_CACHE_DIR.mkdir(parents=True, exist_ok=True)


def default_settings() -> Dict[str, Any]:
    return {
        "vault_dir": str(DATA_DIR / "Library"),
        "zotero_dir": str(Path.home() / "Zotero"),
        "llm_base_url": "https://api.deepseek.com/v1",
        "llm_api_key": "",
        "llm_model": "deepseekv4.1flash",
        "llm_vision_enabled": False,
        "translation_engine": "auto",  # auto | pymupdf_llm | pdf2zh
        "translation_provider": "ai",  # ai | bing | google
        "pdf2zh_path": "",
        "research_profile_text": "",
        "thesis_context_file": "",
        "matrix_columns": [
            "核心问题",
            "核心方法与创新",
            "研究材料与主要结果",
            "主要局限性",
            "与我研究的关联与差异",
        ],
        "reader_canvas": "default",  # default | warm | low_contrast
        "ui_font_scale": 1.0,
        "note_template": "",
        "glossary_enabled": False,
        "glossary_terms": [],
        "reading_progress": {},
        "paper_bindings": {},
    }


@serialized
def load_settings() -> Dict[str, Any]:
    ensure_dirs()
    settings = default_settings()
    if SETTINGS_FILE.exists():
        settings.update(json.loads(SETTINGS_FILE.read_text(encoding="utf-8-sig")))
    if not isinstance(settings.get("paper_bindings"), dict):
        settings["paper_bindings"] = {}
    if settings.get("protected_key"):
        settings["llm_api_key"] = reveal(settings["protected_key"])
    elif settings.get("llm_api_key") and sys.platform == "win32":
        persist(settings)
    return settings


def persist(settings):
    stored = dict(settings)
    stored["protected_key"] = protect(stored.pop("llm_api_key", ""))
    atomic(SETTINGS_FILE, json.dumps(stored, ensure_ascii=False, indent=2))


@serialized
def save_settings(updates: Dict[str, Any]) -> Dict[str, Any]:
    current = load_settings()
    if updates.get("llm_base_url", current["llm_base_url"]) != current["llm_base_url"]:
        current["llm_api_key"] = ""
    current.update({key: val for key, val in updates.items() if val is not None})
    persist(current)
    return current


@serialized
def update_paper_binding(paper_id: str, **fields: Any) -> Dict[str, Any]:
    settings = load_settings()
    bindings = settings.get("paper_bindings", {})
    entry = dict(bindings.get(paper_id, {}))
    for k, v in fields.items():
        if v is None:
            entry.pop(k, None)
        else:
            entry[k] = v
    bindings[paper_id] = entry
    save_settings({"paper_bindings": bindings})
    return entry

@serialized
def merge_bindings(entries):
    current = load_settings()
    for identifier, binding in entries.items():
        current["paper_bindings"].setdefault(identifier,binding)
    persist(current)

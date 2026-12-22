from pathlib import Path
from contextlib import closing
import hashlib
import sqlite3
import threading
import fitz
from ..config import DATA_DIR, load_settings, update_paper_binding
from .vault_service import list_vault_papers, get_paper_note, resolve_pdf_paths
from .zotero_service import get_zotero_library
from .annotations_service import list_highlights

index_lock = threading.Lock()


def local_id(path):
    normalized = str(path.resolve()).casefold()
    return "local::" + hashlib.sha256(normalized.encode()).hexdigest()[:32]


def enrich(paper):
    if paper["source_type"] != "vault":
        meta = get_paper_note(paper["id"])["meta"]
        for field in ("title","authors","date","doi","volume","issue","pages","kind","venue","url","status","topic","tags","priority"):
            if meta.get(field):
                paper[field] = meta[field] if field == "tags" else str(meta[field])
    return paper


def local_papers():
    result = []
    for key, entry in load_settings()["paper_bindings"].items():
        if not key.startswith("local::"):
            continue
        paths = resolve_pdf_paths(key)
        title = Path(entry.get("en_pdf") or key[7:]).stem
        result.append(enrich(dict(id=key, source_type="local", title=entry.get("title") or title,
            url=entry.get("url",""), kind=entry.get("kind",""), **paths,
            has_en_pdf=bool(paths["en_pdf"]), has_zh_pdf=bool(paths["zh_pdf"]))))
    return result


def library():
    return list_vault_papers() + local_papers() + [enrich(item) for item in get_zotero_library()["items"]]


def indexed_pages(path):
    if not path or not Path(path).is_file():
        return []
    stat = Path(path).stat()
    version = f"{stat.st_mtime_ns}-{stat.st_size}"
    with index_lock, closing(sqlite3.connect(DATA_DIR / "pages.db")) as db, db:
        db.execute("create table if not exists pages (file text, version text, page integer, body text, primary key(file,page))")
        rows = db.execute("select page,body from pages where file=? and version=? order by page",(path,version)).fetchall()
        if not rows:
            try:
                with fitz.open(path) as document:
                    rows = [(number + 1, page.get_text()) for number,page in enumerate(document)]
            except Exception:
                return []
            db.execute("delete from pages where file=?", (path,))
            db.executemany("insert into pages values (?,?,?,?)", [(path,version,number,body) for number,body in rows])
        return rows


def passages(paper):
    yield "title", 0, " ".join(str(paper.get(key) or "") for key in ("title","authors","topic","venue","tags"))
    try:
        yield "note", 0, get_paper_note(paper["id"])["content"]
    except (ValueError, OSError):
        pass
    for mark in list_highlights(paper["id"]):
        yield "mark-" + mark["lang"], mark["page"], mark["text"] + " " + mark.get("note","")
    for lang in ("en","zh"):
        for number,body in indexed_pages(paper.get(lang+"_pdf")):
            yield lang, number, body

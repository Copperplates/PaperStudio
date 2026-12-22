from __future__ import annotations

import difflib
import re
import shutil
import sqlite3
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..config import load_settings
from .vault_service import bind_pdf_path, list_vault_papers, resolve_pdf_paths


def _copy_zotero_db(zotero_dir: Path) -> Optional[Path]:
    src = zotero_dir / "zotero.sqlite"
    if not src.exists():
        return None
    tmp_dir = Path(tempfile.mkdtemp(prefix="paper_studio_zotero_"))
    dst = tmp_dir / "zotero.sqlite"
    shutil.copy2(src, dst)
    for suffix in ("-wal", "-shm"):
        extra = zotero_dir / f"zotero.sqlite{suffix}"
        if extra.exists():
            try:
                shutil.copy2(extra, tmp_dir / f"zotero.sqlite{suffix}")
            except Exception:
                pass
    return dst


def _resolve_attachment_path(
    zotero_dir: Path, attachment_key: str, raw_path: Optional[str]
) -> Optional[str]:
    if not raw_path:
        return None
    if raw_path.startswith("storage:"):
        filename = raw_path[len("storage:") :]
        folder = zotero_dir / "storage" / attachment_key
        exact = folder / filename
        if exact.exists():
            return str(exact)
        if folder.exists():
            pdfs = sorted(folder.glob("*.pdf"))
            if pdfs:
                return str(pdfs[0])
        return None
    p = Path(raw_path)
    if p.exists():
        return str(p)
    return None


def get_zotero_library() -> Dict[str, Any]:
    settings = load_settings()
    zotero_dir = Path(settings["zotero_dir"])
    db_copy = _copy_zotero_db(zotero_dir)
    if db_copy is None:
        return {
            "available": False,
            "zotero_dir": str(zotero_dir),
            "error": f"未在 {zotero_dir} 找到 zotero.sqlite，请在设置中指定正确的 Zotero 数据目录。",
            "collections": [],
            "items": [],
        }

    tmp_dir = db_copy.parent
    try:
        conn = sqlite3.connect(f"file:{db_copy.as_posix()}?mode=ro", uri=True)
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()

        # 1. Collections
        collections = [
            {
                "id": row["collectionID"],
                "name": row["collectionName"],
                "parent_id": row["parentCollectionID"],
            }
            for row in cur.execute(
                "SELECT collectionID, collectionName, parentCollectionID FROM collections ORDER BY collectionName"
            ).fetchall()
        ]

        # 2. Collection memberships
        item_cols: Dict[int, List[int]] = {}
        for row in cur.execute("SELECT collectionID, itemID FROM collectionItems").fetchall():
            item_cols.setdefault(row["itemID"], []).append(row["collectionID"])

        # 3. Item metadata (title, date, url, DOI)
        meta_map: Dict[int, Dict[str, str]] = {}
        meta_rows = cur.execute(
            """
            SELECT id.itemID, f.fieldName, v.value
            FROM itemData id
            JOIN fields f ON id.fieldID = f.fieldID
            JOIN itemDataValues v ON id.valueID = v.valueID
            WHERE f.fieldName IN ('title', 'date', 'url', 'DOI', 'publicationTitle', 'proceedingsTitle', 'volume', 'issue', 'pages')
            """
        ).fetchall()
        for row in meta_rows:
            meta_map.setdefault(row["itemID"], {})[row["fieldName"]] = row["value"]

        # 4. Creators
        creators_map: Dict[int, List[str]] = {}
        creator_rows = cur.execute(
            """
            SELECT ic.itemID, c.firstName, c.lastName
            FROM itemCreators ic
            JOIN creators c ON ic.creatorID = c.creatorID
            ORDER BY ic.itemID, ic.orderIndex
            """
        ).fetchall()
        for row in creator_rows:
            name = " ".join(x for x in [row["firstName"], row["lastName"]] if x).strip()
            if name:
                creators_map.setdefault(row["itemID"], []).append(name)

        # 5. PDF Attachments
        attachments_by_parent: Dict[int, List[Dict[str, Any]]] = {}
        standalone_pdfs: List[Dict[str, Any]] = []
        att_rows = cur.execute(
            """
            SELECT ia.itemID, ia.parentItemID, ia.path, ia.contentType, i.key
            FROM itemAttachments ia
            JOIN items i ON ia.itemID = i.itemID
            LEFT JOIN deletedItems di ON ia.itemID = di.itemID
            WHERE di.itemID IS NULL
              AND (ia.contentType = 'application/pdf' OR LOWER(COALESCE(ia.path, '')) LIKE '%.pdf')
            """
        ).fetchall()
        for row in att_rows:
            resolved = _resolve_attachment_path(zotero_dir, row["key"], row["path"])
            if not resolved:
                continue
            att_info = {
                "attachment_key": row["key"],
                "filename": Path(resolved).name,
                "path": resolved,
            }
            if row["parentItemID"]:
                attachments_by_parent.setdefault(row["parentItemID"], []).append(att_info)
            else:
                standalone_pdfs.append(
                    {
                        "item_id": row["itemID"],
                        "key": row["key"],
                        "att": att_info,
                    }
                )

        # 6. Regular items (exclude attachments/notes/annotations)
        excluded_types = ("attachment", "note", "annotation")
        item_rows = cur.execute(
            """
            SELECT i.itemID, i.key, it.typeName, i.dateModified
            FROM items i
            JOIN itemTypes it ON i.itemTypeID = it.itemTypeID
            LEFT JOIN deletedItems di ON i.itemID = di.itemID
            WHERE di.itemID IS NULL
              AND it.typeName NOT IN ('attachment', 'note', 'annotation')
            ORDER BY i.dateModified DESC
            """
        ).fetchall()

        items: List[Dict[str, Any]] = []
        for row in item_rows:
            iid = row["itemID"]
            key = row["key"]
            m = meta_map.get(iid, {})
            title = m.get("title")
            if not title:
                continue
            atts = attachments_by_parent.get(iid, [])
            paper_id = f"zotero::{key}"
            bound = resolve_pdf_paths(paper_id)

            # Auto-detect default en/zh PDF from Zotero attachments if not explicitly bound
            default_en = bound["en_pdf"]
            default_zh = bound["zh_pdf"]
            if atts:
                translated = [attachment["path"] for attachment in atts if is_translation(attachment["filename"])]
                originals = [attachment["path"] for attachment in atts if attachment["path"] not in translated]
                default_en = default_en or next(iter(originals), None)
                default_zh = default_zh or next(iter(translated), None)

            creators = creators_map.get(iid, [])
            author_str = "; ".join(creators)
            venue = m.get("publicationTitle") or m.get("proceedingsTitle") or ""
            date_str = m.get("date") or ""

            items.append(
                {
                    "id": paper_id,
                    "source_type": "zotero",
                    "zotero_key": key,
                    "title": title,
                    "authors": author_str, "doi": m.get("DOI",""), "kind": row["typeName"],
                **{key: m.get(key,"") for key in ("volume","issue","pages")},
                    "venue": venue,
                    "date": date_str[:10],
                    "url": m.get("url") or (f"https://doi.org/{m['DOI']}" if m.get("DOI") else ""),
                    "collection_ids": item_cols.get(iid, []),
                    "attachments": atts,
                    "has_en_pdf": bool(default_en),
                    "has_zh_pdf": bool(default_zh),
                    "en_pdf": default_en,
                    "zh_pdf": default_zh,
                }
            )

        # Include standalone PDFs that have no parent bibliographic item
        for sp in standalone_pdfs:
            paper_id = f"zotero::{sp['key']}"
            bound = resolve_pdf_paths(paper_id)
            att = sp["att"]
            items.append(
                {
                    "id": paper_id,
                    "source_type": "zotero",
                    "zotero_key": sp["key"],
                    "title": Path(att["filename"]).stem,
                    "authors": "",
                    "venue": "Zotero PDF",
                    "date": "",
                    "url": "",
                    "collection_ids": item_cols.get(sp["item_id"], []),
                    "attachments": [att],
                    "has_en_pdf": True,
                    "has_zh_pdf": bool(bound["zh_pdf"]),
                    "en_pdf": bound["en_pdf"] or att["path"],
                    "zh_pdf": bound["zh_pdf"],
                }
            )

        conn.close()
        return {
            "available": True,
            "zotero_dir": str(zotero_dir),
            "collections": collections,
            "items": items,
        }
    except Exception as exc:
        return {
            "available": False,
            "zotero_dir": str(zotero_dir),
            "error": f"读取 Zotero 数据库失败: {exc}",
            "collections": [],
            "items": [],
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _norm_title(t: str) -> str:
    t = re.sub(r"^\s*\[[^\]]+\]\s*", "", t or "")
    t = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", " ", t.lower())
    return " ".join(t.split())


def is_translation(filename):
    return bool(re.search(r"翻译|中文|译文|(?:^|[ ._-])(?:zh|cn|chinese|dual|mono)(?:[ ._-]|$)",filename,re.I))


def identifiers(item):
    raw = " ".join(str(item.get(field) or "") for field in ("doi","url"))
    doi = re.search(r"10\.\d{4,9}/[^\s?#]+", raw, re.I)
    arxiv = re.search(r"(?:arxiv\.org/(?:abs|pdf)/|arxiv:|^|\s)(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?(?:$|[?#\s])",raw,re.I)
    return (doi.group().casefold() if doi else "", arxiv.group(1) if arxiv else "")


def auto_match_zotero_to_vault() -> Dict[str, Any]:
    library = get_zotero_library()
    if not library["available"]:
        return {"ok":False,"matched":0,"message":library["error"],"review":[]}
    matched, skipped, review = 0, 0, []
    candidates = [(item, identifiers(item), _norm_title(item["title"])) for item in library["items"]
                  if item.get("en_pdf") or item.get("zh_pdf")]
    for paper in list_vault_papers():
        missing = [lang for lang in ("en","zh") if not paper.get(lang+"_pdf")]
        if not missing:
            continue
        title = _norm_title(paper["title"])
        ids = identifiers(paper)
        choices = []
        for item, other, name in candidates:
            comparisons = [left == right for left,right in zip(ids,other) if left and right]
            if False in comparisons:
                continue
            score = 2 if comparisons else difflib.SequenceMatcher(None,title,name).ratio()
            if score < .72:
                continue
            files = {entry["path"] for entry in item.get("attachments",[])}
            files.update(item.get(lang+"_pdf") for lang in missing)
            for path in sorted(filter(None,files)):
                lang = "zh" if path==item.get("zh_pdf") or is_translation(Path(path).name) else "en"
                if lang in missing:
                    choices.append(dict(path=path,lang=lang,title=item["title"],score=score))
        bound = False
        for lang in missing:
            options = sorted([entry for entry in choices if entry["lang"]==lang],key=lambda entry:-entry["score"])
            if not options:
                continue
            best = options[0]
            certain = best["score"]==2 or (best["score"]==1 and len(title)>=8)
            if certain and (len(options)==1 or best["score"]>options[1]["score"]):
                bind_pdf_path(paper["id"],lang,best["path"])
                bound=True
            else:
                review.append(dict(paper_id=paper["id"],title=paper["title"],lang=lang,choices=options))
        if bound:
            matched+=1
        elif not choices:
            skipped+=1
    return dict(ok=True,matched=matched,review=review,
                message=f"已匹配 {matched} 篇，{len(review)} 项待确认，{skipped} 篇未找到附件")

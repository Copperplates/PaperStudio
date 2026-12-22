from __future__ import annotations

import json
import mimetypes
from pathlib import Path
from typing import Any, Dict, List, Optional

# Ensure Windows serves ES module workers (.mjs) with valid JavaScript MIME type
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .config import APP_DIR, load_settings, save_settings
from .services.ai_service import (
    PRESET_PROMPTS,
    stream_ai_chat,
    test_llm_connection,
    write_antigravity_bridge,
)
from .services.annotations_service import (
    add_highlight,
    delete_highlight,
    list_highlights,
    update_highlight_note,
)
from .services.graph_service import build_knowledge_graph
from .services.matrix_service import (
    export_matrix_text,
    extract_matrix_for_papers,
    load_matrix_store,
    save_matrix_store,
)
from .services.pdf_service import (
    check_translation_readiness,
    download_arxiv_pdf,
    extract_page_text,
    get_pdf_info,
    get_translation_status,
    save_uploaded_pdf,
    search_in_pdf,
    start_translation_job,
)
from .services.rag_service import search_library, stream_library_qa
from .services.vault_service import (
    bind_pdf_path,
    get_paper_note,
    list_vault_papers,
    resolve_pdf_paths,
    save_paper_note,
    update_paper_metadata,
)
from .services.zotero_service import auto_match_zotero_to_vault, get_zotero_library

app = FastAPI(title="PaperStudio API", version="1.0.0")

from .services.catalog import enrich, local_papers, local_id
from .config import update_paper_binding
from .services.ai_service import load_research_context
from fastapi.responses import JSONResponse
from fastapi import Request
from starlette.middleware.trustedhost import TrustedHostMiddleware

app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1","localhost","testserver"])


@app.middleware("http")
async def same_origin(request: Request, call_next):
    origin = request.headers.get("origin")
    if (origin and origin not in {str(request.base_url).rstrip("/"),"http://localhost:5173","http://127.0.0.1:5173"}) or request.headers.get("sec-fetch-site") == "cross-site":
        return JSONResponse({"detail":"仅限本机应用访问"}, status_code=403)
    return await call_next(request)


@app.exception_handler(ValueError)
async def read_error(request, exc):
    return JSONResponse({"detail":"数据格式不正确，请检查文件或设置后重试"},status_code=400)


# ---------- Pydantic Models ----------


class SettingsUpdate(BaseModel):
    vault_dir: Optional[str] = None
    zotero_dir: Optional[str] = None
    llm_base_url: Optional[str] = None
    llm_api_key: Optional[str] = None
    llm_model: Optional[str] = None
    llm_vision_enabled: Optional[bool] = None
    translation_engine: Optional[str] = None
    translation_provider: Optional[str] = None
    pdf2zh_path: Optional[str] = None
    research_profile_text: Optional[str] = None
    thesis_context_file: Optional[str] = None
    matrix_columns: Optional[List[str]] = None
    reader_canvas: Optional[str] = None
    ui_font_scale: Optional[float] = None
    note_template: Optional[str] = None
    glossary_enabled: Optional[bool] = None
    glossary_terms: Optional[List[Dict[str, Any]]] = None


class NoteUpdate(BaseModel):
    revision: Optional[str] = None
    paper_id: str
    content: Optional[str] = None
    status: Optional[str] = None
    append_snippet: Optional[str] = None


class ArxivDownloadReq(BaseModel):
    paper_id: str
    url: str = ""
    title: str = ""


class ImportFolderReq(BaseModel):
    folder_path: str


class BindPdfReq(BaseModel):
    paper_id: str
    lang: str
    file_path: str


class TranslateReq(BaseModel):
    paper_id: str
    en_pdf_path: Optional[str] = None
    start_page: Optional[int] = None
    end_page: Optional[int] = None


class HighlightCreateReq(BaseModel):
    paper_id: str
    lang: str = "en"
    page: int
    color: str = "yellow"
    text: str
    rects: List[Dict[str, float]]
    note: str = ""


class HighlightNoteUpdateReq(BaseModel):
    paper_id: str
    note: str


class MetadataUpdateReq(BaseModel):
    kind: Optional[str] = None
    doi: Optional[str] = None
    volume: Optional[str] = None
    issue: Optional[str] = None
    pages: Optional[str] = None
    paper_id: str
    title: Optional[str] = None
    venue: Optional[str] = None
    topic: Optional[str] = None
    priority: Optional[str] = None
    url: Optional[str] = None
    status: Optional[str] = None
    tags: Optional[List[str]] = None
    authors: Optional[str] = None
    date: Optional[str] = None


class AiChatReq(BaseModel):
    include_profile: bool = True
    include_page: bool = True
    paper_id: str
    paper_title: str
    paper_venue: str = ""
    page_num: int = 1
    en_pdf_path: Optional[str] = None
    selected_text: str = ""
    messages: List[Dict[str, str]] = []
    preset: Optional[str] = None
    image_base64: Optional[str] = None


class MatrixExtractReq(BaseModel):
    paper_ids: List[str]
    columns: List[str]


class MatrixSaveReq(BaseModel):
    columns: List[str]
    rows: Dict[str, Dict[str, str]]


class MatrixExportReq(BaseModel):
    paper_ids: List[str] = []
    format: str = "markdown"


class AntigravityBridgeReq(BaseModel):
    paper_id: str
    paper_title: str
    paper_venue: str = ""
    page_num: int = 1
    en_pdf_path: Optional[str] = None
    selected_text: str = ""
    question: str = ""
    image_base64: Optional[str] = None


class TestLlmReq(BaseModel):
    vision: bool = False
    base_url: str
    api_key: str
    model: str


# ---------- Health & Settings ----------


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {"ok": True, "service": "PaperStudio"}


@app.get("/api/settings")
def api_get_settings() -> Dict[str, Any]:
    s = load_settings()
    return {
        "vault_dir": s["vault_dir"],
        "zotero_dir": s["zotero_dir"],
        "llm_base_url": s["llm_base_url"],
        "llm_api_key": "", "has_key": bool(s["llm_api_key"]), "has_profile": bool(load_research_context()),
        "llm_model": s["llm_model"],
        "llm_vision_enabled": bool(s.get("llm_vision_enabled", False)),
        "translation_engine": s["translation_engine"],
        "translation_provider": s.get("translation_provider", "ai"),
        "pdf2zh_path": s.get("pdf2zh_path", ""),
        "research_profile_text": s.get("research_profile_text", ""),
        "thesis_context_file": s.get("thesis_context_file", ""),
        "matrix_columns": s.get("matrix_columns", []),
        "reader_canvas": s.get("reader_canvas", "default"),
        "ui_font_scale": float(s.get("ui_font_scale", 1.0) or 1.0),
        "note_template": s.get("note_template", ""),
        "glossary_enabled": bool(s.get("glossary_enabled", False)),
        "glossary_terms": s.get("glossary_terms", []),
        "reading_progress": s.get("reading_progress", {}),
    }


@app.post("/api/settings")
def api_save_settings(req: SettingsUpdate) -> Dict[str, Any]:
    save_settings(req.model_dump(exclude_none=True))
    return api_get_settings()


@app.post("/api/settings/test-llm")
async def api_test_llm(req: TestLlmReq) -> Dict[str, Any]:
    settings = load_settings()
    key = req.api_key or (settings["llm_api_key"] if settings["llm_base_url"] == req.base_url else "")
    return await test_llm_connection(req.base_url, key, req.model, req.vision)


# ---------- Library (Vault + Zotero) ----------


@app.get("/api/vault/papers")
def api_vault_papers() -> Dict[str, Any]:
    papers = list_vault_papers() + local_papers()
    return {"papers": papers, "count": len(papers)}


@app.get("/api/zotero/library")
def api_zotero_library() -> Dict[str, Any]:
    result = get_zotero_library()
    result["items"] = [enrich(item) for item in result["items"]]
    return result


@app.post("/api/zotero/auto-match-vault")
def api_zotero_auto_match() -> Dict[str, Any]:
    return auto_match_zotero_to_vault()


@app.post("/api/pdf/import-folder")
def api_import_folder(req: ImportFolderReq) -> Dict[str, Any]:
    folder = Path(req.folder_path)
    if not folder.exists() or not folder.is_dir():
        raise HTTPException(status_code=404, detail=f"文件夹不存在: {req.folder_path}")
    pdfs = sorted(folder.rglob("*.pdf"))
    failed=[]
    items = []
    bindings=load_settings()["paper_bindings"]
    duplicates = 0
    for p in pdfs:
        try:
            get_pdf_info(str(p))
        except Exception:
            failed.append(p.name)
            continue
        pid = local_id(p)
        if pid in bindings:
            duplicates += 1
        else:
            bindings[pid]={"en_pdf":str(p)}
        items.append(
            {
                "id": pid,
                "source_type": "local",
                "title": p.stem,
                "has_en_pdf": True,
                "has_zh_pdf": False,
                "en_pdf": str(p),
                "zh_pdf": None,
            }
        )
    from .config import merge_bindings
    merge_bindings(bindings)
    return {"ok": True, "count": len(items), "failed":failed,"duplicates":duplicates, "items": items}


# ---------- Notes ----------


@app.get("/api/notes")
def api_get_note(paper_id: str = Query(...)) -> Dict[str, Any]:
    return get_paper_note(paper_id)


@app.post("/api/notes")
def api_save_note(req: NoteUpdate) -> Dict[str, Any]:
    return save_paper_note(
        paper_id=req.paper_id,
        content=req.content,
        status=req.status,
        append_snippet=req.append_snippet, revision=req.revision,
    )


# ---------- PDF Serving, Upload, arXiv & Translation ----------


@app.get("/api/pdf/file")
def api_serve_pdf(path: str = Query(...)) -> FileResponse:
    p = Path(path)
    if not p.exists() or not p.is_file() or p.suffix.lower() != ".pdf":
        raise HTTPException(status_code=404, detail=f"PDF 文件不存在: {path}")
    return FileResponse(str(p), media_type="application/pdf", filename=p.name)


@app.get("/api/pdf/resolve")
def api_resolve_pdfs(paper_id: str = Query(...)) -> Dict[str, Any]:
    return resolve_pdf_paths(paper_id)


@app.post("/api/pdf/bind")
def api_bind_pdf(req: BindPdfReq) -> Dict[str, Any]:
    if not Path(req.file_path).exists():
        raise HTTPException(status_code=404, detail="指定的 PDF 路径不存在")
    path = Path(req.file_path)
    if path.suffix.lower() != ".pdf" or not path.is_file():
        raise HTTPException(400, "请选择 PDF")
    try:
        get_pdf_info(str(path))
    except Exception as error:
        raise HTTPException(400,"无法打开文件，请换用有效的 PDF") from error
    pid = local_id(path) if req.paper_id == "new" else req.paper_id
    bind_pdf_path(pid, req.lang, str(path))
    return {"id":pid, **resolve_pdf_paths(pid)}


@app.post("/api/pdf/upload")
async def api_upload_pdf(
    paper_id: str = Form(...),
    lang: str = Form(...),
    file: UploadFile = File(...),
) -> Dict[str, Any]:
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="上传文件为空")
    if paper_id == "new":
        import hashlib
        paper_id = "local::" + hashlib.sha256(data).hexdigest()
        update_paper_binding(paper_id,title=Path(file.filename or "PDF").stem)
    saved = save_uploaded_pdf(paper_id, lang, data)
    info = get_pdf_info(saved)
    return {"id":paper_id, "ok": True, "path": saved, "page_count": info["page_count"], **resolve_pdf_paths(paper_id)}


@app.get("/api/arxiv/search")
def search_arxiv(q: str = Query(min_length=1, max_length=250)):
    import httpx
    import xml.etree.ElementTree as xml
    try:
        response = httpx.get("https://export.arxiv.org/api/query",
            params={"search_query":"all:"+q.strip(),"max_results":10}, timeout=18, follow_redirects=True)
        response.raise_for_status()
        root = xml.fromstring(response.content)
    except (httpx.HTTPError, xml.ParseError) as error:
        raise HTTPException(503,"暂时无法连接 arXiv，请检查网络后重试") from error
    return [dict(title=" ".join(entry.findtext("{*}title","").split()),
                 url=entry.findtext("{*}id",""),date=entry.findtext("{*}published","")[:4],
                 authors="; ".join(author.text or "" for author in entry.findall("{*}author/{*}name")))
            for entry in root.findall("{*}entry") if "/abs/" in entry.findtext("{*}id","")]


@app.post("/api/pdf/download-arxiv")
def api_download_arxiv(req: ArxivDownloadReq) -> Dict[str, Any]:
    try:
        if req.paper_id == "new":
            from .services.pdf_service import extract_arxiv_id
            number = extract_arxiv_id(req.url)
            if not number:
                raise ValueError("请填写有效的 arXiv 编号或链接")
            req.paper_id = "local::arxiv_" + number
        saved = download_arxiv_pdf(req.paper_id, req.url, req.title)
        info = get_pdf_info(saved)
        if req.paper_id.startswith("local::arxiv_"):
            update_paper_binding(req.paper_id,title="arXiv "+req.paper_id.split("_")[-1],url=req.url,kind="preprint")
        return {"id":req.paper_id,"ok": True, "path": saved, "page_count": info["page_count"], **resolve_pdf_paths(req.paper_id)}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/pdf/translate")
def api_start_translate(req: TranslateReq) -> Dict[str, Any]:
    en_path = req.en_pdf_path or resolve_pdf_paths(req.paper_id).get("en_pdf")
    if not en_path or not Path(en_path).exists():
        raise HTTPException(status_code=400, detail="请先加载或下载英文原版 PDF，再启动自动翻译。")
    return start_translation_job(req.paper_id, en_path, req.start_page, req.end_page)


@app.get("/api/pdf/search")
def api_pdf_search(path: str = Query(...), q: str = Query(...)) -> Dict[str, Any]:
    return {"matches": search_in_pdf(path, q)}


# ---------- Persistent PDF Highlights ----------


@app.get("/api/highlights")
def api_list_highlights(paper_id: str = Query(...)) -> Dict[str, Any]:
    return {"items": list_highlights(paper_id)}


@app.post("/api/highlights")
def api_add_highlight(req: HighlightCreateReq) -> Dict[str, Any]:
    item = add_highlight(
        paper_id=req.paper_id,
        lang=req.lang,
        page=req.page,
        color=req.color,
        text=req.text,
        rects=req.rects,
        note=req.note,
    )
    return {"ok": True, "item": item}


class LibraryQaReq(BaseModel):
    query: str


@app.post("/api/vault/metadata")
def api_update_metadata(req: MetadataUpdateReq) -> Dict[str, Any]:
    return update_paper_metadata(req.paper_id, req.model_dump(exclude={"paper_id"}, exclude_none=True))


@app.patch("/api/highlights/{highlight_id}")
def api_update_highlight_note(highlight_id: str, req: HighlightNoteUpdateReq) -> Dict[str, Any]:
    items = update_highlight_note(req.paper_id, highlight_id, req.note)
    return {"ok": True, "items": items}


@app.delete("/api/highlights/{highlight_id}")
def api_delete_highlight(highlight_id: str, paper_id: str = Query(...)) -> Dict[str, Any]:
    items = delete_highlight(paper_id, highlight_id)
    return {"ok": True, "items": items}


# ---------- Library-Wide Search & AI Q&A ----------


@app.get("/api/library/search")
def api_library_search(q: str = Query(...)) -> Dict[str, Any]:
    return {"hits": search_library(q)}


@app.post("/api/library/qa")
async def api_library_qa(req: LibraryQaReq) -> StreamingResponse:
    async def event_stream():
        from starlette.concurrency import run_in_threadpool
        hits = await run_in_threadpool(search_library, req.query, 8)
        yield f"data: {json.dumps({'hits': hits}, ensure_ascii=False)}\n\n"
        async for token in stream_library_qa(req.query, hits):
            yield f"data: {json.dumps({'token': token}, ensure_ascii=False)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.get("/api/pdf/context")
def context_available(path: str, page: int):
    return {"available": bool(extract_page_text(path, page))}


@app.get("/api/pdf/translate-status")
def api_translate_status(paper_id: str = Query(...)) -> Dict[str, Any]:
    status = get_translation_status(paper_id)
    entry = load_settings()["paper_bindings"].get(paper_id,{})
    status.setdefault("page_states",entry.get("page_states",{}))
    if status["status"]=="done" and status.get("output_path")!=entry.get("zh_pdf"):
        status["status"]="idle"
    status["original_translation"] = entry.get("original_translation")
    return status


@app.get("/api/pdf/translate-check")
def api_translate_check(
    pdf2zh_path: Optional[str] = Query(None),
    engine: Optional[str] = Query(None),
    provider: Optional[str] = Query(None),
) -> Dict[str, Any]:
    return check_translation_readiness(pdf2zh_path, engine, provider)


@app.get("/api/pdf/toc")
def api_pdf_toc(path: str = Query(...)) -> Dict[str, Any]:
    p = Path(path)
    if not p.exists():
        return {"items": []}
    import fitz

    doc = fitz.open(str(p))
    try:
        raw_toc = doc.get_toc()  # [[level, title, page], ...]
        items = [
            {"level": int(lv), "title": str(t).strip(), "page": int(pg)}
            for lv, t, pg in raw_toc
            if t and pg >= 1
        ]
        return {"items": items}
    finally:
        doc.close()


# ---------- Knowledge Graph & Comparison Matrix ----------


@app.post("/api/citation")
def citation(data: dict):
    from .services.citation import format_citation
    return {"text":format_citation(data["paper"],data["style"])}


@app.get("/api/graph")
def api_knowledge_graph() -> Dict[str, Any]:
    return build_knowledge_graph()


@app.get("/api/matrix")
def api_get_matrix() -> Dict[str, Any]:
    return load_matrix_store()


@app.post("/api/matrix/save")
def api_save_matrix(req: MatrixSaveReq) -> Dict[str, Any]:
    return save_matrix_store({"columns": req.columns, "rows": req.rows})


@app.post("/api/matrix/extract")
def api_extract_matrix(req: MatrixExtractReq) -> Dict[str, Any]:
    try:
        return extract_matrix_for_papers(req.paper_ids, req.columns)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/matrix/export")
def api_export_matrix(req: MatrixExportReq) -> Dict[str, Any]:
    return {"text": export_matrix_text(req.paper_ids, req.format)}


# ---------- AI Companion & Antigravity Bridge ----------


@app.get("/api/ai/presets")
def api_ai_presets() -> Dict[str, str]:
    return PRESET_PROMPTS


@app.post("/api/ai/chat")
async def api_ai_chat(req: AiChatReq) -> StreamingResponse:
    en_path = req.en_pdf_path if req.include_page else None
    page_text = ""
    if en_path and Path(en_path).exists():
        try:
            page_text = extract_page_text(en_path, req.page_num)
        except Exception:
            page_text = ""

    async def event_stream():
        async for token in stream_ai_chat(
            paper_title=req.paper_title,
            paper_venue=req.paper_venue,
            page_num=req.page_num,
            page_text=page_text,
            selected_text=req.selected_text,
            messages=req.messages,
            preset=req.preset, include_profile=req.include_profile,
            image_base64=req.image_base64,
        ):
            yield f"data: {json.dumps({'token': token}, ensure_ascii=False)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/ai/antigravity-bridge")
def api_antigravity_bridge(req: AntigravityBridgeReq) -> Dict[str, Any]:
    en_path = req.en_pdf_path or resolve_pdf_paths(req.paper_id).get("en_pdf")
    page_text = ""
    if en_path and Path(en_path).exists():
        try:
            page_text = extract_page_text(en_path, req.page_num)
        except Exception:
            page_text = ""
    return write_antigravity_bridge(
        paper_id=req.paper_id,
        paper_title=req.paper_title,
        paper_venue=req.paper_venue,
        page_num=req.page_num,
        selected_text=req.selected_text,
        page_text=page_text,
        question=req.question,
        image_base64=req.image_base64,
    )


# ---------- P2 Extensions: Bookmarks, Progress, Glossary, Offline OCR ----------

from .services.p2_service import (  # noqa: E402
    add_bookmark,
    check_page_text_layer,
    clear_ocr_cache,
    delete_bookmark,
    list_bookmarks,
    preview_glossary_import,
    render_note_template,
    run_offline_ocr_page,
    update_bookmark,
    update_reading_progress,
)


class BookmarkCreateReq(BaseModel):
    paper_id: str
    page: int
    lang: str = "en"
    note: str = ""


class BookmarkUpdateReq(BaseModel):
    paper_id: str
    note: str


class ProgressReq(BaseModel):
    paper_id: str
    page: int
    total_pages: int = 0


class GlossaryPreviewReq(BaseModel):
    raw_text: str


class TemplatePreviewReq(BaseModel):
    template: str
    title: str = "示例论文标题"
    source: str = "本地文献库"


class OcrPageReq(BaseModel):
    path: str
    page: int = 1
    lang: str = "eng+chi_sim"


@app.get("/api/bookmarks")
def api_list_bookmarks(paper_id: str = Query(...)) -> Dict[str, Any]:
    return {"items": list_bookmarks(paper_id)}


@app.post("/api/bookmarks")
def api_add_bookmark(req: BookmarkCreateReq) -> Dict[str, Any]:
    return {"ok": True, "item": add_bookmark(req.paper_id, req.page, req.lang, req.note)}


@app.patch("/api/bookmarks/{bookmark_id}")
def api_update_bookmark(bookmark_id: str, req: BookmarkUpdateReq) -> Dict[str, Any]:
    return {"ok": True, "items": update_bookmark(req.paper_id, bookmark_id, req.note)}


@app.delete("/api/bookmarks/{bookmark_id}")
def api_delete_bookmark(bookmark_id: str, paper_id: str = Query(...)) -> Dict[str, Any]:
    return {"ok": True, "items": delete_bookmark(paper_id, bookmark_id)}


@app.post("/api/progress")
def api_update_progress(req: ProgressReq) -> Dict[str, Any]:
    return {"ok": True, "progress": update_reading_progress(req.paper_id, req.page, req.total_pages)}


@app.post("/api/glossary/preview")
def api_glossary_preview(req: GlossaryPreviewReq) -> Dict[str, Any]:
    return preview_glossary_import(req.raw_text)


@app.post("/api/notes/template-preview")
def api_template_preview(req: TemplatePreviewReq) -> Dict[str, Any]:
    return {"preview": render_note_template(req.template, req.title, req.source)}


@app.get("/api/ocr/check")
def api_ocr_check(path: str = Query(...), page: int = Query(1)) -> Dict[str, Any]:
    return check_page_text_layer(path, page)


@app.post("/api/ocr/run")
def api_ocr_run(req: OcrPageReq) -> Dict[str, Any]:
    return run_offline_ocr_page(req.path, req.page, req.lang)


@app.post("/api/ocr/clear-cache")
def api_ocr_clear_cache() -> Dict[str, Any]:
    return clear_ocr_cache()


# ---------- Serve Built Frontend (Production / PyWebView) ----------

FRONTEND_DIST = APP_DIR / "frontend" / "dist"
if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")

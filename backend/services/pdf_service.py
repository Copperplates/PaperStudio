from __future__ import annotations

import difflib
import json
import os
import re
from ..config import atomic, update_paper_binding, serialized
import tempfile
import shutil
import subprocess
import threading
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote

import fitz  # PyMuPDF
import httpx
from openai import OpenAI

from ..config import load_settings
from .vault_service import bind_pdf_path, get_pdf_cache_dir

ARXIV_ID_RE = re.compile(
    r"(?:arxiv\.org/(?:abs|pdf|html)/|arXiv:)?(\d{4}\.\d{4,5}(?:v\d+)?)",
    re.IGNORECASE,
)

# Translation job registry keyed by paper_id
_start_lock = threading.Lock()
_jobs_lock = threading.Lock()
_translation_jobs: Dict[str, Dict[str, Any]] = {}


def extract_arxiv_id(url_or_id: str) -> Optional[str]:
    if not url_or_id:
        return None
    m = ARXIV_ID_RE.search(url_or_id.strip())
    return m.group(1) if m else None


def _clean_title_for_search(title: str) -> str:
    cleaned = re.sub(r"^\s*\[[^\]]+\]\s*", "", title or "")
    cleaned = re.sub(r"[^a-zA-Z0-9\s:-]+", " ", cleaned)
    return " ".join(cleaned.split()).strip()


def search_arxiv_id_by_title(title: str) -> Optional[str]:
    cleaned = _clean_title_for_search(title)
    if len(cleaned) < 6:
        return None
    query = quote(f'ti:"{cleaned}"')
    api_url = f"https://export.arxiv.org/api/query?search_query={query}&start=0&max_results=5"
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) PaperStudio/1.0"}
    try:
        r = httpx.get(api_url, headers=headers, follow_redirects=True, timeout=20.0)
        if r.status_code != 200:
            return None
        root = ET.fromstring(r.text)
        ns = {"atom": "http://www.w3.org/2005/Atom"}
        target_norm = cleaned.lower()
        best_id: Optional[str] = None
        best_ratio = 0.0
        for entry in root.findall("atom:entry", ns):
            entry_title = " ".join((entry.findtext("atom:title", default="", namespaces=ns) or "").split()).lower()
            entry_id = entry.findtext("atom:id", default="", namespaces=ns) or ""
            aid = extract_arxiv_id(entry_id)
            if not aid:
                continue
            ratio = difflib.SequenceMatcher(None, target_norm, entry_title).ratio()
            if ratio > best_ratio:
                best_ratio = ratio
                best_id = aid
        if best_id and best_ratio >= 0.62:
            return best_id
    except Exception:
        return None
    return None


def _fetch_arxiv_pdf_bytes(arxiv_id: str, dest: Path) -> None:
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
    last_err: Optional[Exception] = None
    for pdf_url in (
        f"https://arxiv.org/pdf/{arxiv_id}.pdf",
        f"https://export.arxiv.org/pdf/{arxiv_id}.pdf",
    ):
        try:
            with httpx.stream("GET", pdf_url, headers=headers, follow_redirects=True, timeout=60.0) as resp:
                resp.raise_for_status()
                content_type = resp.headers.get("content-type", "").lower()
                if "html" in content_type and "pdf" not in content_type:
                    raise ValueError(f"arXiv 返回了网页而非 PDF: {pdf_url}")
                with open(dest, "wb") as f:
                    for chunk in resp.iter_bytes(chunk_size=65536):
                        f.write(chunk)
            if dest.stat().st_size < 1024:
                raise ValueError("下载的 PDF 文件过小，可能下载失败。")
            return
        except Exception as exc:
            last_err = exc
    raise ValueError(f"下载 arXiv ({arxiv_id}) 失败：{last_err}")


def download_arxiv_pdf(paper_id: str, url_or_id: str, title: str = "") -> str:
    arxiv_id = extract_arxiv_id(url_or_id)
    cache_dir = get_pdf_cache_dir(paper_id)
    dest = cache_dir / "incoming.pdf"

    if arxiv_id:
        try:
            _fetch_arxiv_pdf_bytes(arxiv_id, dest)
            get_pdf_info(str(dest))
            dest = dest.replace(cache_dir / "en.pdf")
            bind_pdf_path(paper_id, "en", str(dest))
            return str(dest)
        except Exception as first_err:
            # Fallback: search by title if the recorded arxiv_id is invalid/404
            if title:
                alt_id = search_arxiv_id_by_title(title)
                if alt_id and alt_id != arxiv_id:
                    _fetch_arxiv_pdf_bytes(alt_id, dest)
                    get_pdf_info(str(dest))
                    dest = dest.replace(cache_dir / "en.pdf")
                    bind_pdf_path(paper_id, "en", str(dest))
                    return str(dest)
            raise ValueError(
                f"无法从 arXiv 下载 ({arxiv_id})，可能是该编号尚未公开或网络受限。详情：{first_err}"
            )

    # No direct arXiv ID in URL (e.g. papernotes.org / CVPR page) -> search arXiv by title!
    if title:
        found_id = search_arxiv_id_by_title(title)
        if found_id:
            _fetch_arxiv_pdf_bytes(found_id, dest)
            get_pdf_info(str(dest))
            dest = dest.replace(cache_dir / "en.pdf")
            bind_pdf_path(paper_id, "en", str(dest))
            return str(dest)

    raise ValueError(
        "未在 arXiv 找到该论文的公开 PDF（该链接非 arXiv 链接且按标题未检索到）。请点击「导入本地英文 PDF」或使用「一键从 Zotero 匹配 PDF」。"
    )


def save_uploaded_pdf(paper_id: str, lang: str, data: bytes) -> str:
    if lang not in ("en", "zh"):
        raise ValueError("lang must be 'en' or 'zh'")
    cache_dir = get_pdf_cache_dir(paper_id)
    dest = cache_dir / ("imported-zh.pdf" if lang == "zh" else "en.pdf")
    with fitz.open(stream=data, filetype="pdf") as uploaded:
        if not len(uploaded) or uploaded.needs_pass:
            raise ValueError("请提供可打开的 PDF")
    atomic(dest, data)
    bind_pdf_path(paper_id, lang, str(dest))
    return str(dest)


def get_pdf_info(pdf_path: str) -> Dict[str, Any]:
    doc = fitz.open(pdf_path)
    try:
        return {"page_count": len(doc), "path": pdf_path}
    finally:
        doc.close()


def extract_page_text(pdf_path: str, page_num: int) -> str:
    """1-based page_num."""
    doc = fitz.open(pdf_path)
    try:
        idx = max(0, min(page_num - 1, len(doc) - 1))
        return doc[idx].get_text("text").strip()
    finally:
        doc.close()


def search_in_pdf(pdf_path: str, query: str, limit: int = 40) -> List[Dict[str, Any]]:
    q = (query or "").strip()
    if not q or not Path(pdf_path).exists():
        return []
    q_low = q.lower()
    doc = fitz.open(pdf_path)
    matches: List[Dict[str, Any]] = []
    try:
        for idx, page in enumerate(doc):
            txt = " ".join(page.get_text("text").split())
            low = txt.lower()
            pos = low.find(q_low)
            if pos != -1:
                start = max(0, pos - 45)
                end = min(len(txt), pos + len(q) + 95)
                snippet = ("…" if start > 0 else "") + txt[start:end] + ("…" if end < len(txt) else "")
                matches.append(
                    {
                        "page": idx + 1,
                        "count": low.count(q_low),
                        "snippet": snippet,
                    }
                )
                if len(matches) >= limit:
                    break
    finally:
        doc.close()
    return matches


def state_file(paper_id):
    return get_pdf_cache_dir(paper_id) / "translation.json"


def get_translation_status(paper_id: str) -> Dict[str, Any]:
    if paper_id not in _translation_jobs and state_file(paper_id).exists():
        saved = json.loads(state_file(paper_id).read_text(encoding="utf-8"))
        if saved.get("status") == "running":
            saved.update(status="error",message="翻译曾中断，请在更多菜单重试")
            saved["page_states"] = {page:"error" if status=="running" else status for page,status in saved.get("page_states",{}).items()}
        return saved
    with _jobs_lock:
        return dict(
            _translation_jobs.get(
                paper_id,
                {
                    "status": "idle",
                    "current_page": 0,
                    "total_pages": 0,
                    "message": "",
                    "engine": "",
                    "output_path": None,
                },
            )
        )


def _set_job(paper_id: str, **kwargs: Any) -> None:
    with _jobs_lock:
        cur = _translation_jobs.get(paper_id, {})
        cur.update(kwargs)
        _translation_jobs[paper_id] = cur
        atomic(state_file(paper_id),json.dumps(cur,ensure_ascii=False))


MATH_FONT_RE = re.compile(
    r"(cmmi|cmsy|cmex|cmr|msam|msbm|eufm|eusm|stix|cambria\s*math|symbol|math|mtmi|mtsy|txsy|pxsy|lasy)",
    re.IGNORECASE,
)


def _is_math_block(lines: List[Dict[str, Any]]) -> bool:
    """pdf2zh-inspired TeX/LaTeX math font detection."""
    total_chars = 0
    math_chars = 0
    for ln in lines:
        for sp in ln.get("spans", []):
            txt = sp.get("text", "").strip()
            if not txt:
                continue
            n = len(txt)
            total_chars += n
            font = sp.get("font", "") or ""
            if MATH_FONT_RE.search(font) and not font.lower().startswith("cmr"):
                math_chars += n
    return total_chars > 0 and (math_chars / total_chars) > 0.35


def _is_translatable_block(text: str, bbox: Tuple[float, float, float, float], page_rect: fitz.Rect) -> bool:
    clean = " ".join(text.split())
    if re.search(r"[=∑∫∂√≤≥≠≈∈∀∃α-ω]|^(figure|table|fig\.)\s*\d",clean,re.I):
        return False
    if len(clean) < 12:
        return False
    # Skip mostly numbers/symbols (tables, equations, axis ticks)
    alpha_count = sum(1 for ch in clean if ch.isalpha())
    if alpha_count / max(len(clean), 1) < 0.48:
        return False
    # Skip equation-heavy lines with many math operators
    math_chars = sum(1 for ch in clean if ch in "=+×÷∑∫∂√≤≥≠≈∈∀∃λθσμΩαβγδ^{}[]|\\")
    if math_chars >= 6 and (math_chars / max(len(clean), 1)) > 0.08:
        return False
    # Skip very narrow vertical slivers (rotated figure y-axis labels)
    w = bbox[2] - bbox[0]
    h = bbox[3] - bbox[1]
    if w < 55 and h > w * 1.5:
        return False
    # Skip running headers/footers near extreme top/bottom if very short
    if (bbox[1] < page_rect.height * 0.05 or bbox[3] > page_rect.height * 0.95) and len(clean) < 60:
        return False
    return True


def _pick_cjk_font_path() -> Optional[str]:
    candidates = [
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simsun.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\Deng.ttf",
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return None


def _translate_blocks_with_llm(
    client: OpenAI, model: str, blocks: List[Dict[str, Any]]
) -> Dict[str, str]:
    if not blocks:
        return {}
    from .p2_service import match_glossary_terms

    payload = {str(b["idx"]): b["text"] for b in blocks}
    hits = match_glossary_terms(" ".join(payload.values()))
    glossary_note = (
        " 请优先采用以下用户术语表译法：" + "；".join(f"{h['source']}→{h['target']}" for h in hits) + "。"
        if hits
        else ""
    )
    system_prompt = (
        "你是一位根据文章所属学科选择术语的学术翻译专家。"
        f"{glossary_note}"
        "请将输入的 JSON 字典中每个英文段落翻译为流畅、精准、符合中文学术表达习惯的简体中文。"
        "严格保留专有名词、模型名、数据集名、数学符号、公式变量和引用编号（如 [1], Eq. (2)）。"
        "只返回合法的 JSON 对象，键名与输入完全一致，不要输出任何额外说明或代码块标记。"
    )
    resp = client.chat.completions.create(
        model=model,
        temperature=0.1,
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
        ],
    )
    raw = (resp.choices[0].message.content or "").strip()
    # Strip optional markdown fences
    if raw.startswith("```"):
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            return {str(k): str(v) for k, v in parsed.items()}
    except Exception:
        pass
    # Fallback: try extracting first JSON object
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    if m:
        try:
            parsed = json.loads(m.group(0))
            if isinstance(parsed, dict):
                return {str(k): str(v) for k, v in parsed.items()}
        except Exception:
            pass
    return {}


def _run_pymupdf_llm_translation(
    paper_id: str,
    en_pdf_path: str,
    start_page: Optional[int] = None,
    end_page: Optional[int] = None,
) -> str:
    settings = load_settings()
    api_key = settings.get("llm_api_key", "").strip()
    base_url = settings.get("llm_base_url", "").strip()
    model = settings.get("llm_model", "deepseekv4.1flash").strip()
    if not api_key:
        raise ValueError("尚未配置大模型 API Key，请先在右上角「设置」中填入 API Key 后再启动自动翻译。")

    client = OpenAI(api_key=api_key, base_url=base_url or None, timeout=90.0)
    out_path = get_pdf_cache_dir(paper_id) / "zh.pdf"

    original = fitz.open(en_pdf_path)
    total_pages = len(original)
    signature = [str(en_pdf_path), Path(en_pdf_path).stat().st_mtime_ns, Path(en_pdf_path).stat().st_size]
    binding = settings.get("paper_bindings",{}).get(paper_id,{})
    previous = binding.get("zh_pdf")
    if previous and previous != str(out_path):
        update_paper_binding(paper_id, original_translation=previous)
    reuse = binding.get("translated_source") == signature and out_path.exists()
    src_doc = fitz.open(out_path if reuse else en_pdf_path)
    page_states = dict(binding.get("page_states",{})) if reuse else {}
    failed = []
    successes = 0
    last_api_error = ""
    p_start = max(1, start_page or 1)
    p_end = min(total_pages, end_page or total_pages)
    target_indices = list(range(p_start - 1, p_end))

    _set_job(
        paper_id,
        status="running",
        engine="pymupdf_llm",
        current_page=0,
        total_pages=len(target_indices),
        message=f"正在使用 {model} 翻译第 {p_start}–{p_end} 页（共 {len(target_indices)} 页）...",
    )

    cjk_font_path = _pick_cjk_font_path()
    font_css = ""
    if cjk_font_path:
        font_uri = Path(cjk_font_path).as_uri()
        font_css = f"@font-face {{ font-family: 'PaperCJK'; src: url('{font_uri}'); }}"

    try:
        for step_i, page_idx in enumerate(target_indices):
            page_states[str(page_idx+1)] = "running"
            _set_job(paper_id, page_states=dict(page_states))
            work = fitz.open()
            work.insert_pdf(original,from_page=page_idx,to_page=page_idx)
            page = work[0]
            avoid = [fitz.Rect(item["bbox"]) for item in page.get_image_info()]
            if hasattr(page,"find_tables"):
                avoid += [fitz.Rect(table.bbox) for table in page.find_tables().tables]
            page_dict = page.get_text("dict")
            raw_blocks = page_dict.get("blocks", [])
            translatable: List[Dict[str, Any]] = []

            for b_idx, block in enumerate(raw_blocks):
                if block.get("type") != 0:
                    continue
                bbox = block["bbox"]
                lines = block.get("lines", [])
                spans_text = []
                font_sizes = []
                for ln in lines:
                    line_str = "".join(sp.get("text", "") for sp in ln.get("spans", []))
                    spans_text.append(line_str)
                    for sp in ln.get("spans", []):
                        if sp.get("size"):
                            font_sizes.append(float(sp["size"]))
                full_text = " ".join(spans_text).strip()
                if _is_math_block(lines) or any(fitz.Rect(bbox).intersects(area) for area in avoid) or not _is_translatable_block(full_text, bbox, page.rect):
                    continue
                avg_size = sum(font_sizes) / len(font_sizes) if font_sizes else 9.5
                translatable.append(
                    {
                        "idx": b_idx,
                        "bbox": bbox,
                        "text": full_text,
                        "font_size": max(7.0, min(avg_size * 0.92, 16.0)),
                    }
                )

            ready_blocks: List[Dict[str, Any]] = []
            translated_map: Dict[str, str] = {}
            if translatable:
                try:
                    translated_map = _translate_blocks_with_llm(client, model, translatable)
                except Exception as exc:
                    last_api_error = str(exc)
                    translated_map = {}
                ready_blocks = [
                    tb
                    for tb in translatable
                    if re.search(r"[\u3400-\u9fff]", translated_map.get(str(tb["idx"]), ""))
                ]
            valid = bool(ready_blocks)
            if valid:
                # Redact only blocks that actually received Chinese translations
                for tb in ready_blocks:
                    rect = fitz.Rect(tb["bbox"])
                    pad_rect = fitz.Rect(
                        max(0, rect.x0 - 1),
                        max(0, rect.y0 - 0.5),
                        min(page.rect.width, rect.x1 + 1),
                        min(page.rect.height, rect.y1 + 1),
                    )
                    page.add_redact_annot(pad_rect, fill=(1, 1, 1))
                page.apply_redactions(images=0, graphics=0)

                # Insert Chinese text back into exact original bounding boxes with auto-fit scaling
                for tb in ready_blocks:
                    zh_text = translated_map.get(str(tb["idx"]), "").strip()
                    rect = fitz.Rect(tb["bbox"])
                    box = fitz.Rect(
                        rect.x0,
                        rect.y0,
                        min(page.rect.width - 4, rect.x1 + 2),
                        min(page.rect.height - 4, rect.y1 + 4),
                    )
                    escaped = (
                        zh_text.replace("&", "&amp;")
                        .replace("<", "&lt;")
                        .replace(">", "&gt;")
                    )
                    fs = round(tb["font_size"], 1)
                    html = (
                        f"<div style=\"font-family: 'PaperCJK', sans-serif; "
                        f"font-size: {fs}pt; line-height: 1.25; color: #1a1d24; "
                        f"text-align: justify;\">{escaped}</div>"
                    )
                    try:
                        spare, _ = page.insert_htmlbox(box, html, css=font_css, scale_low=0)
                        if spare < 0:
                            page.insert_textbox(
                                box,
                                zh_text,
                                fontsize=max(6.0, fs * 0.72),
                                fontname="china-s",
                                color=(0.1, 0.12, 0.16),
                            )
                    except Exception:
                        page.insert_textbox(
                            box,
                            zh_text,
                            fontsize=max(6.0, fs * 0.72),
                            fontname="china-s",
                            color=(0.1, 0.12, 0.16),
                        )
            if valid:
                src_doc.delete_page(page_idx)
                src_doc.insert_pdf(work, start_at=page_idx)
                successes += 1
            else:
                failed.append(page_idx + 1)
            work.close()
            page_states[str(page_idx+1)] = "done" if valid else "error"
            _set_job(paper_id, page_states=dict(page_states), failed=failed.copy())
            _set_job(
                paper_id,
                current_page=step_i + 1,
                message=f"已完成第 {page_idx + 1} 页 ({step_i + 1}/{len(target_indices)})...",
            )

        if not successes:
            if last_api_error:
                raise ValueError(f"模型接口调用失败：{last_api_error}")
            raise ValueError("未生成可用译文，请检查文本层、模型名称或密钥，原文仍保留")
        tmp_out = get_pdf_cache_dir(paper_id) / "zh_tmp.pdf"
        src_doc.set_toc(original.get_toc())
        src_doc.save(str(tmp_out), garbage=3, deflate=True)
        src_doc.close()
        if [str(en_pdf_path), Path(en_pdf_path).stat().st_mtime_ns, Path(en_pdf_path).stat().st_size] != signature:
            raise ValueError("原文已更新，请重新开始翻译")
        tmp_out.replace(out_path)
        update_paper_binding(paper_id, translated_source=signature, page_states=page_states)
        bind_pdf_path(paper_id, "zh", str(out_path))
        _set_job(
            paper_id,
            status="done",
            current_page=len(target_indices),
            total_pages=len(target_indices),
            message=f"成功翻译 {successes} 页，失败 {len(failed)} 页，可重试",
            output_path=str(out_path),
        )
        return str(out_path)
    finally:
        original.close()
        if not src_doc.is_closed:
            src_doc.close()


def _find_pdf2zh_executable(custom_path: str = "") -> Tuple[Optional[str], str]:
    """Locate pdf2zh / pdf2zh_next / babeldoc across custom path, PATH, uv tools, and conda envs."""
    if custom_path and Path(custom_path).exists():
        name = Path(custom_path).stem.lower()
        kind = "babeldoc" if ("babeldoc" in name or "next" in name) else "pdf2zh"
        return str(custom_path), kind

    for cmd, kind in (("pdf2zh_next", "babeldoc"), ("babeldoc", "babeldoc"), ("pdf2zh", "pdf2zh")):
        found = shutil.which(cmd)
        if found:
            return found, kind

    # Check common Windows tool directories (uv tools, user Scripts, conda envs)
    home = Path.home()
    candidates: List[Tuple[Path, str]] = [
        (home / ".local" / "bin" / "pdf2zh_next.exe", "babeldoc"),
        (home / ".local" / "bin" / "babeldoc.exe", "babeldoc"),
        (home / ".local" / "bin" / "pdf2zh.exe", "pdf2zh"),
    ]
    for c_path, kind in candidates:
        if c_path.exists():
            return str(c_path), kind
    return None, ""


def check_translation_readiness(custom_path: Optional[str] = None, engine: Optional[str] = None, provider: Optional[str] = None) -> Dict[str, Any]:
    settings = load_settings()
    cli, kind = _find_pdf2zh_executable(custom_path if custom_path is not None else settings.get("pdf2zh_path", ""))
    eng = engine or settings.get("translation_engine", "auto")
    prov = provider or settings.get("translation_provider", "ai")
    has_key = bool((settings.get("llm_api_key") or "").strip())
    model = (settings.get("llm_model") or "").strip() or "未填写模型"

    if prov in ("bing", "google"):
        if cli:
            prov_label = "Bing 免费翻译（免密钥）" if prov == "bing" else "Google 免费翻译（免密钥）"
            return {
                "ready": True,
                "pdf2zh_found": True,
                "pdf2zh_path": cli,
                "pdf2zh_kind": kind,
                "has_api_key": has_key,
                "summary": f"已就绪：使用 {kind} + {prov_label}",
            }
        return {
            "ready": False,
            "pdf2zh_found": False,
            "pdf2zh_path": "",
            "pdf2zh_kind": "",
            "has_api_key": has_key,
            "summary": "免密钥翻译需要本机 pdf2zh.exe，请点击下方「浏览选择」或切换为「跟随 AI 模型」",
        }

    # prov == "ai"
    if eng == "pdf2zh":
        if cli and has_key:
            return {"ready": True, "pdf2zh_found": True, "pdf2zh_path": cli, "pdf2zh_kind": kind, "has_api_key": True, "summary": f"已就绪：使用 {kind} + AI 模型 ({model})"}
        if not cli:
            return {"ready": False, "pdf2zh_found": False, "pdf2zh_path": "", "pdf2zh_kind": "", "has_api_key": has_key, "summary": "未找到 pdf2zh.exe，请浏览选择或切换到「自动」"}
        return {"ready": False, "pdf2zh_found": True, "pdf2zh_path": cli, "pdf2zh_kind": kind, "has_api_key": False, "summary": "已找到 pdf2zh，但未填 AI 密钥；可去「AI 伴读」填密钥，或改选「免费免密钥 (Bing)」"}

    if cli and has_key:
        return {"ready": True, "pdf2zh_found": True, "pdf2zh_path": cli, "pdf2zh_kind": kind, "has_api_key": True, "summary": f"已就绪：优先 {kind} + AI 模型 ({model})"}
    if cli and not has_key:
        return {"ready": True, "pdf2zh_found": True, "pdf2zh_path": cli, "pdf2zh_kind": kind, "has_api_key": False, "summary": f"已就绪：未填 AI 密钥，将自动用 {kind} + Bing 免费翻译"}
    if has_key:
        return {"ready": True, "pdf2zh_found": False, "pdf2zh_path": "", "pdf2zh_kind": "", "has_api_key": True, "summary": f"已就绪：使用内置保版引擎 + AI 模型 ({model})"}
    return {"ready": False, "pdf2zh_found": False, "pdf2zh_path": "", "pdf2zh_kind": "", "has_api_key": False, "summary": "尚未就绪：请在「AI 伴读」填入 API 密钥，或浏览选择本地 pdf2zh.exe"}


def _try_pdf2zh_cli(
    paper_id: str,
    en_pdf_path: str,
    start_page: Optional[int] = None,
    end_page: Optional[int] = None,
) -> Optional[str]:
    settings = load_settings()
    cli, kind = _find_pdf2zh_executable(settings.get("pdf2zh_path", ""))
    if not cli:
        return None
    cache_dir = get_pdf_cache_dir(paper_id)
    api_key = settings.get("llm_api_key", "").strip()
    base_url = settings.get("llm_base_url", "").strip()
    model = settings.get("llm_model", "").strip()

    _set_job(
        paper_id,
        status="running",
        engine=kind,
        current_page=0,
        total_pages=0,
        message=f"检测到 {kind} 引擎，正在调用学术版式保留翻译...",
    )

    env = os.environ.copy()
    provider = settings.get("translation_provider", "ai")
    if kind == "babeldoc":
        cmd = [cli, "--files", en_pdf_path, "--output", str(cache_dir), "--lang-in", "en", "--lang-out", "zh"]
        if start_page and end_page:
            cmd.extend(["--pages", f"{start_page}-{end_page}"])
        if provider == "bing" or (provider == "ai" and not api_key):
            cmd.append("--bing")
        elif provider == "google":
            cmd.append("--google")
        elif api_key:
            cmd.extend(["--openai", "--openai-api-key", api_key])
            if model:
                cmd.extend(["--openai-model", model])
            if base_url:
                cmd.extend(["--openai-base-url", base_url])
    else:
        cmd = [cli, en_pdf_path, "-o", str(cache_dir), "-li", "en", "-lo", "zh"]
        if start_page and end_page:
            cmd.extend(["-p", f"{start_page}-{end_page}"])
        if provider == "bing" or (provider == "ai" and not api_key):
            cmd.extend(["-s", "bing"])
        elif provider == "google":
            cmd.extend(["-s", "google"])
        elif api_key:
            if base_url:
                cmd.extend(["-s", "openailiked"])
                env["OPENAILIKED_BASE_URL"] = base_url
                env["OPENAILIKED_API_KEY"] = api_key
                env["OPENAILIKED_MODEL"] = model or "deepseek-chat"
            else:
                cmd.extend(["-s", "openai"])
                env["OPENAI_API_KEY"] = api_key
                if model:
                    env["OPENAI_MODEL"] = model

    started = time.time()
    proc = subprocess.Popen(
        cmd,
        cwd=str(Path(cli).parent),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    tail_lines: List[str] = []
    pct_re = re.compile(r"(\d{1,3})%")
    frac_re = re.compile(r"\b(\d+)\s*/\s*(\d+)\b")
    buf = b""
    assert proc.stdout is not None
    while True:
        chunk = proc.stdout.read(256)
        if not chunk:
            break
        buf += chunk
        while b"\r" in buf or b"\n" in buf:
            idx_r = buf.find(b"\r")
            idx_n = buf.find(b"\n")
            cut = min(x for x in (idx_r, idx_n) if x != -1)
            raw_line = buf[:cut].decode("utf-8", errors="ignore").strip()
            buf = buf[cut + 1 :]
            if not raw_line:
                continue
            tail_lines.append(raw_line)
            if len(tail_lines) > 30:
                tail_lines.pop(0)
            m_pct = pct_re.search(raw_line)
            m_frac = frac_re.search(raw_line)
            if m_frac and int(m_frac.group(2)) > 0:
                cur_n = int(m_frac.group(1))
                tot_n = int(m_frac.group(2))
                pct_str = f" ({m_pct.group(1)}%)" if m_pct else ""
                _set_job(
                    paper_id,
                    current_page=min(cur_n, tot_n),
                    total_pages=tot_n,
                    message=f"{kind} 正在翻译{pct_str}：{cur_n} / {tot_n}...",
                )
            elif m_pct:
                p_val = min(100, int(m_pct.group(1)))
                _set_job(
                    paper_id,
                    current_page=p_val,
                    total_pages=100,
                    message=f"{kind} 正在处理：{p_val}%...",
                )
            elif "offline_assets" in raw_line or "onnx" in raw_line.lower():
                _set_job(paper_id, message=f"{kind} 正在加载离线版面分析模型...")

    ret = proc.wait(timeout=600)
    if ret != 0:
        err_tail = " | ".join(tail_lines[-5:])[-300:]
        if settings.get("translation_engine") == "pdf2zh":
            raise ValueError(f"{kind} 翻译失败：{err_tail or '退出码 ' + str(ret)}")
        return None
    stem = Path(en_pdf_path).stem
    candidates = [
        cache_dir / f"{stem}-mono.pdf",
        cache_dir / f"{stem}.zh.mono.pdf",
        cache_dir / f"{stem}-dual.pdf",
        cache_dir / f"{stem}.zh.dual.pdf",
    ]
    for candidate in candidates:
        if candidate.exists() and candidate.stat().st_mtime >= started - 2:
            out_path = cache_dir / "zh.pdf"
            previous = settings.get("paper_bindings", {}).get(paper_id, {}).get("zh_pdf")
            if previous and previous != str(out_path):
                update_paper_binding(paper_id, original_translation=previous)
            with fitz.open(candidate) as document:
                if not any(re.search(r"[\u3400-\u9fff]", page.get_text()) for page in document):
                    continue
            atomic(out_path, candidate.read_bytes())
            bind_pdf_path(paper_id, "zh", str(out_path))
            _set_job(
                paper_id,
                status="done",
                message=f"{kind} 版式保留翻译完成！",
                output_path=str(out_path),
            )
            return str(out_path)
    return None


def start_translation_job(
    paper_id: str,
    en_pdf_path: str,
    start_page: Optional[int] = None,
    end_page: Optional[int] = None,
) -> Dict[str, Any]:
    with _start_lock:
        cur = get_translation_status(paper_id)
        if cur.get("status") == "running":
            return cur
        _set_job(paper_id,status="running",page_states={},output_path=None)

    _set_job(
        paper_id,
        status="running",
        current_page=0,
        total_pages=0,
        message="正在初始化翻译任务...",
        engine="",
        output_path=None, failed=[], page_states={},
    )

    def _worker() -> None:
        try:
            settings = load_settings()
            engine_pref = settings.get("translation_engine", "auto")
            if engine_pref in ("auto", "pdf2zh"):
                res = _try_pdf2zh_cli(paper_id, en_pdf_path, start_page, end_page)
                if res:
                    return
                if engine_pref == "pdf2zh":
                    raise ValueError("未检测到 pdf2zh / babeldoc，请在设置中填写可执行文件路径，或运行 `uv tool install pdf2zh` 后重试。")
            _run_pymupdf_llm_translation(paper_id, en_pdf_path, start_page, end_page)
        except Exception as exc:
            _set_job(
                paper_id,
                status="error",
                message=str(exc) if isinstance(exc,ValueError) else "翻译失败，请检查模型、网络和文件权限后重试",
            )

    t = threading.Thread(target=_worker, daemon=True)
    t.start()
    return get_translation_status(paper_id)

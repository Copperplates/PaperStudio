from __future__ import annotations

from .catalog import library, passages
from .rag_service import _tokenize, _make_snippet
from ..config import atomic
import json
import re
from pathlib import Path
from typing import Any, Dict, List

import fitz
from openai import OpenAI

from ..config import DATA_DIR, ensure_dirs, load_settings
from .ai_service import load_research_context
from .vault_service import get_paper_note, list_vault_papers, resolve_pdf_paths

MATRIX_FILE = DATA_DIR / "comparison_matrix.json"


def load_matrix_store() -> Dict[str, Any]:
    ensure_dirs()
    settings = load_settings()
    default_cols = settings.get(
        "matrix_columns",
        ["核心问题", "核心方法与创新", "数据集与关键指标", "主要局限性", "与我研究的关联与差异"],
    )
    if not MATRIX_FILE.exists():
        return {"columns": default_cols, "rows": {}}
    try:
        data = json.loads(MATRIX_FILE.read_text(encoding="utf-8"))
        if not isinstance(data.get("columns"), list) or not data["columns"]:
            data["columns"] = default_cols
        if not isinstance(data.get("rows"), dict):
            data["rows"] = {}
        return data
    except Exception:
        return {"columns": default_cols, "rows": {}}


def save_matrix_store(data: Dict[str, Any]) -> Dict[str, Any]:
    ensure_dirs()
    atomic(MATRIX_FILE,json.dumps(data, ensure_ascii=False, indent=2))
    return data


def _gather_paper_text(paper, columns):
    material = list(passages(paper))
    pieces = {}
    for column in columns:
        terms = _tokenize(column) + ["results", "method", "limitation", "conclusion"]
        ranked = sorted(material, key=lambda row: sum(row[2].lower().count(term) for term in terms), reverse=True)
        for source, page, body in ranked[:3] + material[:3] + material[-2:]:
            if body.strip():
                pieces[(source,page)] = f"[{source} {page or '-'}] " + _make_snippet(body,terms,900)
    return "\n".join(pieces.values())[:14000]


def extract_matrix_for_papers(
    paper_ids: List[str], columns: List[str]
) -> Dict[str, Any]:
    settings = load_settings()
    api_key = settings.get("llm_api_key", "").strip()
    base_url = settings.get("llm_base_url", "").strip()
    model = settings.get("llm_model", "deepseekv4.1flash").strip()
    if not api_key:
        raise ValueError("尚未配置大模型 API Key，请先在右上角「设置」中填入后再使用 AI 自动抽取。")

    client = OpenAI(api_key=api_key, base_url=base_url or None, timeout=90.0)
    research_ctx = load_research_context()
    vault_map = {p["id"]: p for p in library()}
    store = load_matrix_store()
    store["columns"] = columns

    for pid in paper_ids:
        pinfo = vault_map.get(pid, {"title": pid, "venue": ""})
        title = pinfo.get("title") or pid
        if "id" not in pinfo:
            continue
        source_text = _gather_paper_text(pinfo, columns)

        sys_prompt = (
            "你是一位严谨的学术文献综述专家。请根据提供的论文笔记和原文节选，"
            "为每个指定的对比维度提炼极度精炼、信息密度高的中文总结（每个维度 1–2 句话，尽量保留具体方法名、数据集名和关键数字）。"
            "注明支持内容的来源与页码，无依据写原文未明确说明。只返回一个合法的 JSON 对象，键名必须与要求的维度列表完全一致，不要输出任何额外文字或代码块。"
        )
        if research_ctx:
            sys_prompt += f"\n\n【用户当前的研究背景（仅在维度涉及对比关联时参考）】\n{research_ctx[:1800]}"

        user_prompt = (
            f"请按以下维度抽取信息：{json.dumps(columns, ensure_ascii=False)}\n\n"
            f"【论文材料】\n{source_text}"
        )

        resp = client.chat.completions.create(
            model=model,
            temperature=0.15,
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
        )
        raw = (resp.choices[0].message.content or "").strip()
        if raw.startswith("```"):
            raw = re.sub(r"^```(?:json)?\s*", "", raw)
            raw = re.sub(r"\s*```$", "", raw)
        parsed: Dict[str, str] = {}
        try:
            obj = json.loads(raw)
            if isinstance(obj, dict):
                parsed = {str(k): str(v) for k, v in obj.items()}
        except Exception:
            m = re.search(r"\{.*\}", raw, re.DOTALL)
            if m:
                try:
                    obj = json.loads(m.group(0))
                    if isinstance(obj, dict):
                        parsed = {str(k): str(v) for k, v in obj.items()}
                except Exception:
                    pass

        row_cells = dict(store["rows"].get(pid, {}))
        for col in columns:
            if row_cells.get(col, "").strip():
                continue
            if col in parsed and parsed[col].strip():
                row_cells[col] = parsed[col].strip()
            else:
                row_cells.setdefault(col, "")
        store["rows"][pid] = row_cells

    return save_matrix_store(store)


def export_matrix_text(paper_ids: List[str], fmt: str = "markdown") -> str:
    store = load_matrix_store()
    columns: List[str] = store["columns"]
    rows: Dict[str, Dict[str, str]] = store["rows"]
    vault_map = {p["id"]: p for p in library()}

    selected_ids = paper_ids or list(rows.keys())

    if fmt == "latex":
        col_spec = "l" + "p{3.2cm}" * len(columns)
        header = " & ".join(["\\textbf{Paper}"] + [f"\\textbf{{{c}}}" for c in columns]) + " \\\\"
        lines = [
            "\\begin{table*}[t]",
            "\\centering",
            "\\caption{Comparison of Related Works}",
            f"\\begin{{tabular}}{{{col_spec}}}",
            "\\toprule",
            header,
            "\\midrule",
        ]
        for pid in selected_ids:
            p = vault_map.get(pid, {"title": pid, "venue": ""})
            label = p.get("title", pid)
            if p.get("venue"):
                label += f" ({p['venue']})"
            cells = rows.get(pid, {})
            vals = [label] + [cells.get(c, "-") for c in columns]
            escaped = [v.replace("&", "\\&").replace("%", "\\%").replace("_", "\\_").replace("\n", " ") for v in vals]
            lines.append(" & ".join(escaped) + " \\\\")
        lines.extend(["\\bottomrule", "\\end{tabular}", "\\end{table*}"])
        return "\n".join(lines)

    # Default: Markdown table
    header = "| 论文 | " + " | ".join(columns) + " |"
    sep = "| :--- | " + " | ".join([":---"] * len(columns)) + " |"
    lines = [header, sep]
    for pid in selected_ids:
        p = vault_map.get(pid, {"title": pid, "venue": ""})
        label = p.get("title", pid)
        if p.get("venue"):
            label += f" ({p['venue']})"
        cells = rows.get(pid, {})
        vals = [label] + [cells.get(c, "-") for c in columns]
        cleaned = [v.replace("|", "\\|").replace("\n", " ") for v in vals]
        lines.append("| " + " | ".join(cleaned) + " |")
    return "\n".join(lines)

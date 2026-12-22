from __future__ import annotations

import re
from pathlib import Path
from typing import Any, AsyncGenerator, Dict, List

import fitz
from openai import AsyncOpenAI

from ..config import load_settings
from .ai_service import load_research_context
from .vault_service import get_paper_note, list_vault_papers, resolve_pdf_paths


def _tokenize(text: str) -> List[str]:
    # Split into English words/numbers and CJK bigrams/chars for general bilingual search
    tokens = re.findall(r"[a-z0-9]{2,}|[\u4e00-\u9fff]{1,2}", (text or "").lower())
    return tokens


def _make_snippet(text: str, terms: List[str], max_len: int = 240) -> str:
    clean = " ".join((text or "").split())
    if not clean:
        return ""
    lower = clean.lower()
    pos = -1
    for t in terms:
        idx = lower.find(t)
        if idx != -1:
            pos = idx
            break
    if pos == -1:
        return clean[:max_len] + ("…" if len(clean) > max_len else "")
    start = max(0, pos - 60)
    end = min(len(clean), start + max_len)
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(clean) else ""
    return f"{prefix}{clean[start:end]}{suffix}"


def search_library(query: str, limit: int | None = None) -> List[Dict[str, Any]]:
    q = (query or "").strip()
    if not q:
        return []
    terms = _tokenize(q)
    if not terms:
        terms = [q.lower()]

    from .catalog import library, passages
    hits = []
    for paper in library():
        matches = []
        for source, page, body in passages(paper):
            lower = body.lower()
            score = sum(min(4, lower.count(term)) for term in terms)
            if score:
                matches.append(dict(source=source, page=page, score=score + 8 * (q.lower() in lower),
                                    snippet=_make_snippet(body, [q.lower(), *terms])))
        if matches:
            best = max(matches, key=lambda hit: (hit["score"], hit["page"] > 0))
            hits.append(dict(paper=paper, paper_id=paper["id"], title=paper["title"],
                             venue=paper.get("venue",""), topic=paper.get("topic",""), **best))
    hits.sort(key=lambda hit: -hit["score"])
    return hits[:limit]


async def stream_library_qa(query: str, hits=None) -> AsyncGenerator[str, None]:
    settings = load_settings()
    api_key = settings.get("llm_api_key", "").strip()
    base_url = settings.get("llm_base_url", "").strip()
    model = settings.get("llm_model", "deepseekv4.1flash").strip()

    if not api_key:
        yield "⚠️ **尚未配置大模型 API Key**，请先点击右上角「设置」填入 API Key 后再使用全库 AI 综合问答。"
        return

    hits = search_library(query, limit=8) if hits is None else hits[:8]
    if not hits:
        yield "在当前文献库笔记与已下载 PDF 中未检索到与该问题直接相关的片段，请尝试换用中英文关键词或先导入更多 PDF。"
        return

    context_blocks = []
    for idx, h in enumerate(hits, 1):
        context_blocks.append(
            f"[{idx}] 《{h['title']}》({h['venue'] or h['topic']}, 来源 {h['source']}，页码 {h['page'] or '无'})\n摘录：{h['snippet']}"
        )

    research_ctx = load_research_context()
    sys_prompt = (
        "你是用户的跨论文科研文献综述助手。请严格基于下面从用户文献库检索到的多篇论文片段，"
        "综合、结构化地回答用户的问题，并在关键论点后用 `[1]`、`[2]` 标注来源论文编号。"
        "如果检索到的片段信息不足，请诚实说明不要编造。"
    )
    if research_ctx:
        sys_prompt += f"\n\n【用户研究背景】\n{research_ctx[:1500]}"

    user_prompt = f"问题：{query}\n\n【文献库检索到的相关片段】\n" + "\n\n".join(context_blocks)

    client = AsyncOpenAI(api_key=api_key, base_url=base_url or None, timeout=90.0)
    try:
        stream = await client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
            ],
            stream=True,
            temperature=0.25,
        )
        async for chunk in stream:
            if chunk.choices and chunk.choices[0].delta and chunk.choices[0].delta.content:
                yield chunk.choices[0].delta.content
    except Exception as exc:
        yield f"\n\n❌ **全库 AI 问答出错**：`请检查服务地址或密钥`"

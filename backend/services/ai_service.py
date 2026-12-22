from __future__ import annotations

import base64
from datetime import datetime
from pathlib import Path
from typing import Any, AsyncGenerator, Dict, List, Optional

from openai import AsyncOpenAI

from ..config import ANTIGRAVITY_INBOX_FILE, DATA_DIR, ensure_dirs, load_settings

def load_research_context() -> str:
    settings = load_settings()
    parts = [settings.get("research_profile_text","")[:2500]]
    path = Path(settings.get("thesis_context_file") or "")
    if path.is_file() and path.suffix.lower() in (".md", ".txt"):
        try:
            parts.append(path.read_text(encoding="utf-8")[:3000])
        except (OSError, UnicodeError):
            pass
    return "\n".join(parts).strip()


PRESET_PROMPTS: Dict[str, str] = {
    "explain": "请用通俗易懂的语言，结合直觉和具体例子，帮我彻底讲明白上面选中的内容、公式或框选图表。先给一句话核心直觉，再分步拆解。",
    "compare_thesis": "请结合我配置的研究背景（如未配置则从一般研究者视角出发），对比这篇论文的核心异同：1）它解决了什么、没解决什么；2）哪些设计可以借鉴；3）在论文 Related Work 或答辩中如何清晰阐述差异？",
    "translate": "请将上面选中的英文学术内容精准翻译为流畅的中文，并额外列出其中关键专业术语的中英对照与简要解释。",
    "key_points": "请基于当前论文内容，用结构化要点提炼：1）核心研究问题；2）关键方法与技术亮点；3）实验数据集与主要结论；4）明显局限性。",
    "defense_qa": "假设你是审稿人或答辩评委，看到我引用了这篇论文，请模拟 2 个最尖锐的追问，并帮我写出结构清晰、有理有据的回应话术。",
}


def _build_system_prompt(
    paper_title: str,
    paper_venue: str,
    page_num: int,
    page_text: str,
    selected_text: str,
    include_profile=True,
) -> str:
    research_ctx = load_research_context() if include_profile else ""
    parts = [
        "你是用户的专属学术论文伴读助手（PaperStudio AI Tutor），擅长用清晰、直击本质的方式帮助研究者精读英文学术论文、拆解公式与架构图。",
        "回答要求：使用中文，数学公式用标准的 LaTeX（行内 `$...$`，独立公式 `$$...$$`），排版紧凑清晰，避免空泛套话。",
    ]
    if research_ctx:
        parts.append(f"【用户当前的研究背景】\n{research_ctx}")
    parts.append(
        f"【当前正在精读的论文】\n- 标题：{paper_title}\n- 出处：{paper_venue or '未知'}\n- 当前页码：第 {page_num} 页"
    )
    if selected_text.strip():
        parts.append(f"【用户划选的重点原文】\n{selected_text.strip()[:2500]}")
    if page_text.strip():
        parts.append(f"【当前页原文参考（节选）】\n{page_text.strip()[:3500]}")
    return "\n\n".join(parts)


async def stream_ai_chat(
    paper_title: str,
    paper_venue: str,
    page_num: int,
    page_text: str,
    selected_text: str,
    messages: List[Dict[str, str]],
    preset: Optional[str] = None,
    image_base64: Optional[str] = None,
    include_profile: bool = True,
) -> AsyncGenerator[str, None]:
    settings = load_settings()
    api_key = settings.get("llm_api_key", "").strip()
    base_url = settings.get("llm_base_url", "").strip()
    model = settings.get("llm_model", "deepseekv4.1flash").strip()
    vision_enabled = bool(settings.get("llm_vision_enabled", False))

    if not api_key:
        yield "⚠️ **尚未配置大模型 API Key**。请点击右上角「设置」，填入你的 API Base URL、API Key 与模型名（默认 `deepseekv4.1flash`）；或者直接点击上方「发给 Antigravity」按钮！"
        return

    system_prompt = _build_system_prompt(
        paper_title=paper_title,
        paper_venue=paper_venue,
        page_num=page_num,
        page_text=page_text,
        selected_text=selected_text, include_profile=include_profile,
    )

    chat_messages: List[Dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for m in messages[-12:]:
        role = m.get("role", "user")
        content = m.get("content", "")
        if role in ("user", "assistant") and content:
            chat_messages.append({"role": role, "content": content})

    if preset and preset in PRESET_PROMPTS:
        if chat_messages[-1]["role"] == "user":
            chat_messages[-1]["content"] = PRESET_PROMPTS[preset]
        else:
            chat_messages.append({"role": "user", "content": PRESET_PROMPTS[preset]})

    # If user snipped an image AND vision is enabled in settings, attach multimodal image_url to the last user message
    if image_base64 and not vision_enabled:
        yield "⚠️ 当前未开启图片理解，图片没有发送。"
        return
    if image_base64 and vision_enabled and chat_messages and chat_messages[-1]["role"] == "user":
        last_text = str(chat_messages[-1]["content"])
        chat_messages[-1] = {
            "role": "user",
            "content": [
                {"type": "text", "text": last_text},
                {"type": "image_url", "image_url": {"url": image_base64}},
            ],
        }

    client = AsyncOpenAI(api_key=api_key, base_url=base_url or None, timeout=90.0)
    try:
        stream = await client.chat.completions.create(
            model=model,
            messages=chat_messages,
            stream=True,
            temperature=0.3,
        )
        async for chunk in stream:
            if not chunk.choices:
                continue
            delta = chunk.choices[0].delta
            if delta and delta.content:
                yield delta.content
    except Exception as exc:
        yield f"\n\n❌ **API 调用出错**：`请检查模型、服务地址或密钥`\n请检查右上角「设置」中的 Base URL、API Key 和模型名（当前：`{model}`）。如果当前模型不支持看图，请在设置中关闭「多模态看图」。"


async def test_llm_connection(base_url: str, api_key: str, model: str, vision=False) -> Dict[str, Any]:
    if not api_key.strip():
        return {"ok": False, "message": "请先填写 API Key"}
    client = AsyncOpenAI(api_key=api_key.strip(), base_url=base_url.strip() or None, timeout=20.0)
    try:
        resp = await client.chat.completions.create(
            model=model.strip(),
            messages=[{"role":"user","content": [{"type":"text","text":"Reply OK"},{"type":"image_url","image_url":{"url":"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII="}}] if vision else "Reply OK"}],
            max_tokens=10,
        )
        reply = (resp.choices[0].message.content or "").strip()
        return {"ok": True, "message": f"连接成功！模型 {model} 返回：{reply}"}
    except Exception as exc:
        return {"ok": False, "message": f"连接失败：请检查模型、服务地址或密钥"}


def write_antigravity_bridge(
    paper_id: str,
    paper_title: str,
    paper_venue: str,
    page_num: int,
    selected_text: str,
    page_text: str,
    question: str,
    image_base64: Optional[str] = None,
) -> Dict[str, Any]:
    ensure_dirs()
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    img_section = ""
    if image_base64 and "," in image_base64:
        try:
            raw_b64 = image_base64.split(",", 1)[1]
            snip_path = DATA_DIR / "snip_latest.png"
            snip_path.write_bytes(base64.b64decode(raw_b64))
            img_section = f"\n## 框选区域高清截图\n- 文件路径：`{snip_path}`（请用 `read_file` 查看此图中的公式或架构图）\n"
        except Exception:
            pass

    content = f"""# PaperStudio → Antigravity 伴读提问上下文

- **时间**：{now}
- **论文 ID**：`{paper_id}`
- **论文标题**：{paper_title}
- **出处**：{paper_venue or '未知'}
- **当前页码**：第 {page_num} 页

## 我的问题
{question.strip() or '请结合我提供的研究背景，帮我详细解释下面选中/框选的段落、公式或图表，并说明它对我的研究的启发与差异。'}
{img_section}
## 划选/框选的英文原文
> {selected_text.strip() or '（未单独划选文字，请参考上方框选截图或下方当前页原文）'}

## 当前页原文上下文（第 {page_num} 页）
```text
{page_text.strip()[:4500]}
```
"""
    ANTIGRAVITY_INBOX_FILE.write_text(content, encoding="utf-8")
    short_prompt = (
        f"请读取 `{ANTIGRAVITY_INBOX_FILE}`"
        f"{' 并查看 `{snip_path}` 中的框选截图' if img_section else ''}"
        f"，结合我提供的研究背景回答我关于《{paper_title}》（第 {page_num} 页）的问题。"
    )
    return {
        "ok": True, "has_image": bool(img_section),
        "inbox_path": str(ANTIGRAVITY_INBOX_FILE),
        "clipboard_prompt": short_prompt,
    }

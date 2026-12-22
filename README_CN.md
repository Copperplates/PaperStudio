<div align="center">

<img src="assets/PaperStudio.png" width="88" height="88" alt="PaperStudio" />

# PaperStudio

**本地优先的双语科研文献精读与知识串联桌面工作台**

将双栏英中对照阅读、版式保留翻译、结构化 Markdown 笔记、上下文感知 AI 伴读与跨论文知识整理融于一个原生桌面窗口。

<p>
  <a href="README.md">English</a> ·
  <a href="README_CN.md"><strong>简体中文</strong></a>
</p>

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-4F46E5?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-1E293B?style=flat-square" alt="Windows" />
  <img src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20PyMuPDF-0F766E?style=flat-square" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Frontend-React%2018%20%2B%20PDF.js-0284C7?style=flat-square" alt="React + PDF.js" />
</p>

<br />

<img src="docs/screenshots/dual_reader.jpg" alt="PaperStudio — 双栏同步英中精读与上下文可控 AI 伴读工作台" width="100%" />

</div>

---

## 为什么做 PaperStudio

深度阅读英文学术文献时，真正拖慢效率的往往不是缺少工具，而是**认知与上下文的频繁割裂**。

在常见的科研工作流中，精读一篇论文需要同时在四个彼此隔离的窗口之间切换：在 PDF 阅读器里看英文原文、在翻译软件里核对中文、截图或复制公式到网页大模型里追问（且每次都要重新交代背景）、再切回笔记软件整理要点。读完几十篇之后，留下的往往是零散的摘录，难以形成对领域脉络的整体把握。

**PaperStudio** 将完整的文献精读闭环——**阅读（Read）→ 标注（Annotate）→ 追问（Question）→ 串联（Synthesize）**——整合进同一个本地优先的原生桌面工作台中，让注意力始终停留在论文本身。

```mermaid
flowchart LR
    A["多源文献接入<br/>本地 PDF · Zotero（只读）<br/>Markdown 笔记库 · arXiv"] --> B["双栏同步阅读器<br/>英文 ⇄ 中文按页同步<br/>高亮 · 框选 · 目录 · 查找"]
    B --> C["深度理解与沉淀<br/>上下文可控 AI 伴读<br/>双向 Markdown · CSL 引用"]
    C --> D["跨论文知识串联<br/>知识图谱（SVG/PNG）<br/>文献对比矩阵（LaTeX/MD）<br/>全库检索与综合问答"]
```

---

<!--
## 更多界面预览

<p align="center">
  <img src="docs/screenshots/knowledge_graph.png" alt="跨论文知识图谱" width="49%" />
  <img src="docs/screenshots/comparison_matrix.png" alt="多论文横向对比矩阵" width="49%" />
</p>

---
-->

## 核心能力

### 双栏同步精读与版式保留翻译
- **按页锚定的英中同步**：基于实际页码与页内相对位置同步滚动与缩放，支持解除同步独立翻页，并在原文与译文页数存在差异时设置页码偏移。
- **双引擎学术保版翻译**：原生对接本地 `pdf2zh` / `babeldoc`（实时流式展示翻译进度，支持透传自定义大模型接口或免密钥 Bing/Google 翻译）；同时内置基于 PyMuPDF 的保版翻译引擎，具备 TeX/LaTeX 数学字体保护与自定义双语术语表支持。
- **高自由度阅读布局**：默认自适应栏宽不截断，支持三处分栏自由拖拽（文献库、英中分隔线、右侧工作区），提供专注阅读（`F`）、原生全屏（`F11`）及不改变原图色彩的护眼画布底色。

### 深度批注、多标签与规范引用
- **多标签并行阅读**：同时打开多篇论文，独立记忆每篇的阅读位置、缩放、对话与笔记草稿；支持 `Ctrl+Tab`、`Ctrl+W` 与 `Ctrl+Shift+T` 恢复关闭标签。
- **统一左侧导航抽屉**：将章节目录（TOC）、4 色持久化高亮（支持颜色筛选、批注备注、删除撤销与按筛选导出笔记）、页面书签及页内全文查找（`Ctrl+F`）整合在单一可切换面板中。
- **严谨的 CSL 引用生成**：基于 `citeproc-py` 生成 **GB/T 7714**、**IEEE**、**APA** 与 **BibTeX** 引用，提供预览与缺失字段提醒，绝不自动编造作者、年份或出处。

### 上下文可控的 AI 科研伴读
- **选字与高清框选**：在选字模式（`V`）与框选范围模式（`S`）之间快速切换，直接截取复杂公式、系统架构图或实验表格，支持复制高清截图或直接发送给多模态视觉模型拆解。
- **透明的发送范围控制**：每次提问均可独立勾选是否附带当前页原文、选中片段、框选截图及可选的「个人研究背景」，准确可控。
- **开放模型生态**：兼容 DeepSeek、Gemini、OpenAI 及本地离线 Ollama 等所有 OpenAI 协议接口，并保留与外部智能体协作的本地上下文桥接能力。

### 跨论文知识串联与综述辅助
- **跨论文知识图谱**：基于主题、共享标签与笔记 `[[双链]]` 自动构建文献关联网络；单击节点聚焦直接邻居并展示关联依据，支持导出带图例的矢量 **SVG** 与 2× 高清 **PNG**。
- **多论文横向对比矩阵**：支持从文献库或当前已打开标签页快速建表、自定义对比维度、AI 仅填充空白单元格以保护手工内容、自动保存，并一键复制或另存为 **Markdown / LaTeX（`booktabs`）** 表格，直接服务于 Related Work 写作。
- **全库检索与跨论文问答**：覆盖笔记与 PDF 全文的本地检索（点击直达命中页）与带出处编号的跨论文综合回答；内置 `Ctrl+K` 全局命令面板与扫描版 PDF 离线 OCR 检测。

### 本地优先与零数据锁定
- **统一本地文献目录**：统一管理本地 PDF/文件夹、Markdown/Obsidian 笔记库、arXiv 检索下载以及 **Zotero 本地库**（通过只读快照读取，绝不锁库或修改 Zotero 原始数据库）。
- **可靠的 Markdown 笔记系统**：支持编辑 / 分屏 / 预览三模式、格式工具栏、800ms 防抖自动保存、外部修改冲突检测与历史备份、自定义新建笔记模板（`{title}` / `{date}` / `{source}`），以及预览内 `[p.X]` 页码回跳原文。
- **隐私边界清晰**：API 密钥通过 Windows DPAPI 系统级加密存储；文献阅读、批注、笔记与基础检索完全离线可用，仅在用户主动触发 AI 或云端翻译时对外发送对应内容。

---

## 快速开始

### Windows 安装版（推荐）
1. 前往本仓库 [**Releases**](../../releases) 下载最新 `PaperStudio-Setup.exe`。
2. 双击安装，完成后从桌面或开始菜单直接启动（原生 WebView2 桌面窗口，无命令行黑框，无需配置 Python 或 Node.js 环境）。
3. 将任意 PDF 或文件夹拖入窗口，或连接已有的 Zotero / Markdown 笔记库即可开始阅读。

### 从源码运行

**环境要求**：Python 3.10+ · Node.js 18+

```bash
git clone https://github.com/Copperplates/PaperStudio.git
cd PaperStudio

pip install -r requirements.txt

cd frontend
npm install
npm run build
cd ..

# 启动原生桌面窗口（添加 --web 参数可在浏览器中运行）
python desktop.py
```

### 构建 Windows 安装包
```powershell
powershell -ExecutionPolicy Bypass -File pack.ps1
```
将在 `dist/` 下生成独立绿色版 `PaperStudio.exe`（PyInstaller）与安装程序 `PaperStudio-Setup.exe`（Inno Setup）。

---

## 常用快捷键

| 快捷键 | 功能 |
| :--- | :--- |
| `Ctrl+K` | 打开全局命令面板（搜索命令与论文） |
| `Ctrl+O` | 打开本地 PDF |
| `Ctrl+F` / `Ctrl+Shift+F` | 当前论文页内查找 / 全库搜索 |
| `V` / `S` | 切换选字模式 / 框选范围模式 |
| `H` | 使用上次颜色高亮当前选区 |
| `Ctrl+0` | 恢复自适应栏宽 |
| `Ctrl+Enter` | 将当前选区或框选截图发送给 AI 伴读 |
| `F` / `F11` | 切换专注阅读 / 原生全屏 |
| `Ctrl+Tab` / `Ctrl+W` / `Ctrl+Shift+T` | 切换 / 关闭 / 恢复已关闭标签页 |
| `Ctrl+S` | 立即保存当前笔记 |
| `Esc` | 取消选区、关闭浮层或退出当前临时模式 |

---

## 技术栈

- **桌面端与打包**：PyWebView (Windows Edge WebView2) · PyInstaller · Inno Setup
- **后端服务**：FastAPI · Uvicorn · PyMuPDF (`fitz`) · SQLite · `citeproc-py` · OpenAI SDK
- **前端界面**：React 18 · TypeScript · Vite · Tailwind CSS · `pdfjs-dist` · KaTeX · Lucide

---

## 开源协议

本项目采用 [MIT License](LICENSE) 开源，欢迎提交 Issue 与 Pull Request。

<div align="center">

<img src="assets/PaperStudio.png" width="88" height="88" alt="PaperStudio" />

# PaperStudio

**A Local-First Bilingual Research Reading & Knowledge Synthesis Workbench**

Unifying side-by-side PDF reading, layout-preserving translation, structured Markdown notes, context-aware AI tutoring, and cross-paper synthesis in a single native desktop workspace.

<p>
  <a href="README.md"><strong>English</strong></a> ·
  <a href="README_CN.md">简体中文</a>
</p>

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-4F46E5?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-1E293B?style=flat-square" alt="Windows" />
  <img src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20PyMuPDF-0F766E?style=flat-square" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Frontend-React%2018%20%2B%20PDF.js-0284C7?style=flat-square" alt="React + PDF.js" />
</p>

<br />

<img src="docs/screenshots/dual_reader.jpg" alt="PaperStudio — Synchronized EN/ZH Dual-Pane Reader with Context-Aware AI Companion" width="100%" />

</div>

---

## Motivation

Deep literature reading is rarely bottlenecked by access to PDFs—it is bottlenecked by **context fragmentation**.

In a typical research workflow, reading a single paper requires juggling four disconnected environments: a PDF viewer for the original text, a separate tool for translation, a chat window where you repeatedly paste equations and background context, and an external editor for notes that quickly drift out of sync with the rest of your library. After thirty papers, you accumulate isolated highlights rather than a coherent map of the field.

**PaperStudio** consolidates the complete literature reading loop—**Read → Annotate → Question → Synthesize**—into one local-first desktop application designed around how researchers actually work.

```mermaid
flowchart LR
    A["Sources<br/>Local PDFs · Zotero (Read-Only)<br/>Markdown Vault · arXiv"] --> B["Bilingual Reader<br/>EN ⇄ ZH Page Sync<br/>Highlights · Snip · TOC · Search"]
    B --> C["Understanding & Notes<br/>Context-Aware AI Tutor<br/>Live Markdown · CSL Citations"]
    C --> D["Cross-Paper Synthesis<br/>Knowledge Graph (SVG/PNG)<br/>Comparison Matrix (LaTeX/MD)<br/>Library-Wide Q&A"]
```

---

<!--
## More Screenshots

<p align="center">
  <img src="docs/screenshots/knowledge_graph.png" alt="Cross-Paper Knowledge Graph" width="49%" />
  <img src="docs/screenshots/comparison_matrix.png" alt="Literature Comparison Matrix" width="49%" />
</p>

---
-->

## Key Capabilities

### Synchronized Bilingual Reading
- **Page-Anchored EN ⇄ ZH Sync**: Synchronizes scrolling, page navigation, and zoom by actual page index and intra-page ratio, with optional independent scrolling and page-offset calibration when original and translated page counts differ.
- **Layout-Preserving Translation**: Integrates directly with local `pdf2zh` / `babeldoc` (streaming real-time progress, supporting custom OpenAI-compatible models as well as keyless Bing/Google services) and includes a built-in PyMuPDF fallback with TeX/LaTeX math-font protection and custom bilingual glossary support.
- **Ergonomic Desktop Layout**: Adaptive fit-to-width rendering, three freely resizable splitters (Library, EN/ZH divider, Workbench), Focus Mode (`F`), native Fullscreen (`F11`), and eye-friendly canvas tones that never alter original PDF pixels.

### Deep Annotation & Citation Workflow
- **Multi-Tab Parallel Reading**: Open multiple papers concurrently with independent scroll positions, zoom states, AI threads, and note drafts; supports `Ctrl+Tab`, `Ctrl+W`, and `Ctrl+Shift+T` tab restoration.
- **Unified Navigation Drawer**: Single switchable panel for Document Outline (TOC), 4-Color Persistent Highlights (with color filtering, inline comments, undoable deletion, and deduplicated export to notes), Page Bookmarks, and In-PDF Full-Text Search (`Ctrl+F`).
- **Accurate CSL Citations**: Powered by `citeproc-py` for **GB/T 7714**, **IEEE**, **APA**, and **BibTeX** with live preview and missing-field warnings—never fabricates authors, years, or venues.

### Context-Aware AI Reading Companion
- **Text & Visual Selection**: Switch between Text Select (`V`) and Area Snip (`S`) to capture equations, architecture diagrams, or tables at high DPI and send them directly to multimodal models (Vision) or copy to clipboard.
- **Transparent Context Control**: Explicitly toggle what is sent per query—current page text, selected passage, snipped image, and your optional personal research profile—so you stay in full control of accuracy and privacy.
- **OpenAI-Compatible & Local Models**: Works with DeepSeek, Gemini, OpenAI, or fully offline Ollama endpoints; includes an optional local handoff bridge for external agent workflows.

### Cross-Paper Synthesis
- **Knowledge Graph**: Dynamically connects papers across your library via topics, shared tags, and `[[wikilinks]]`. Click any node to focus its direct neighborhood and inspect relationship reasons; export clean **SVG** or **2× PNG** figures with legend.
- **Comparison Matrix**: Build structured multi-paper comparison tables from your library or currently open tabs, customize dimensions, AI-fill blank cells while preserving manual edits, auto-save continuously, and export directly to **Markdown** or **LaTeX (`booktabs`)** for Related Work sections.
- **Library-Wide Search & Synthesis Q&A**: Full-text search across Markdown notes and PDFs with direct page jump, plus cross-paper AI synthesis with traceable source citations.

### Local-First Architecture & Interoperability
- **Unified Local Catalog**: Combines local PDFs/folders, Markdown/Obsidian vaults, arXiv search & download, and **Zotero** (accessed via a temporary read-only SQLite snapshot—never locks or mutates your Zotero database).
- **Safe Markdown Notes**: Edit, Split, and Preview modes with formatting toolbar, 800ms debounced auto-save, external-edit conflict resolution, automatic backups, custom new-note templates (`{title}`, `{date}`, `{source}`), and clickable `[p.X]` page links.
- **Privacy & Offline Resilience**: API keys are encrypted at rest via Windows DPAPI (`CryptProtectData`); reading, annotating, notes, and scanned-PDF offline OCR detection work completely offline.

---

## Quick Start

### Windows Installer (Recommended)
1. Download `PaperStudio-Setup.exe` from [**Releases**](../../releases).
2. Run the installer and launch **PaperStudio** from the Desktop or Start Menu (native WebView2 GUI, no console window, no runtime setup required).
3. Drag and drop any PDF or folder into the window—or connect your existing Zotero / Markdown library—to begin reading.

### Run from Source

**Requirements**: Python 3.10+ · Node.js 18+

```bash
git clone https://github.com/Copperplates/PaperStudio.git
cd PaperStudio

pip install -r requirements.txt

cd frontend
npm install
npm run build
cd ..

# Launch native desktop window (pass --web to open in browser)
python desktop.py
```

### Build Windows Distribution
```powershell
powershell -ExecutionPolicy Bypass -File pack.ps1
```
Produces a standalone `dist/PaperStudio/PaperStudio.exe` (PyInstaller) and `dist/PaperStudio-Setup.exe` (Inno Setup).

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+K` | Open Command Palette (search commands & papers) |
| `Ctrl+O` | Open local PDF(s) |
| `Ctrl+F` / `Ctrl+Shift+F` | Search current PDF / Library-wide search |
| `V` / `S` | Switch between Text Select and Area Snip |
| `H` | Highlight current selection with last-used color |
| `Ctrl+0` | Reset zoom to Fit-to-Width |
| `Ctrl+Enter` | Send current selection or snip to AI Tutor |
| `F` / `F11` | Toggle Focus Mode / Native Fullscreen |
| `Ctrl+Tab` / `Ctrl+W` / `Ctrl+Shift+T` | Switch / Close / Reopen paper tabs |
| `Ctrl+S` | Force-save current Markdown note |
| `Esc` | Clear selection, close popover, or exit temporary mode |

---

## Tech Stack

- **Desktop Shell**: PyWebView (Windows Edge WebView2) · PyInstaller · Inno Setup
- **Backend**: FastAPI · Uvicorn · PyMuPDF (`fitz`) · SQLite · `citeproc-py` · OpenAI SDK
- **Frontend**: React 18 · TypeScript · Vite · Tailwind CSS · `pdfjs-dist` · KaTeX · Lucide

---

## License

MIT License — see [LICENSE](LICENSE) for details.

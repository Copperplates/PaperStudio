<div align="center">

<img src="assets/PaperStudio.ico" width="84" height="84" alt="PaperStudio Logo" />

# PaperStudio

**Stop alt-tabbing between your PDF reader, translator, notes app, and AI chat.**  
A local-first desktop workbench for bilingual academic paper reading, structured note-taking, AI tutoring, and cross-paper knowledge synthesis.

[English](README.md) | [简体中文](README_CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-indigo.svg)](LICENSE)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows%2010%2F11-blue.svg)](#quick-start)
[![Python 3.12+](https://img.shields.io/badge/Python-3.12+-3776AB.svg)](#run-from-source)
[![React 18](https://img.shields.io/badge/Frontend-React%2018%20%2B%20PDF.js-61DAFB.svg)](#run-from-source)

</div>

---

## Why PaperStudio?

Reading an English research paper usually forces you to juggle **4 disconnected windows**:

| The Old Way (Constant Context Switching) | The PaperStudio Way (All-in-One Workbench) |
| :--- | :--- |
| Open English PDF in Zotero / browser | **Dual-pane synchronized EN ⇄ ZH reader** (keeps formulas & figures intact) |
| Copy-paste paragraphs into a web translator | **Built-in & `pdf2zh` layout-preserving translation** with live progress & zero-key Bing option |
| Copy-paste context into ChatGPT every time you're stuck | **Context-aware AI Tutor** (text selection + area snip for figures/equations + your own research profile) |
| Maintain isolated notes in Obsidian/Notion & forget connections | **Live Markdown notes** + **Knowledge Graph** + **Comparison Matrix** (exports Markdown & LaTeX) |

---

## Screenshots

> Drop your screenshots into `docs/screenshots/` and uncomment the lines below before publishing:
> - `docs/screenshots/dual_reader.png` — Dual-pane bilingual PDF reader, highlights & AI companion
> - `docs/screenshots/knowledge_graph.png` — Interactive cross-paper Knowledge Graph
> - `docs/screenshots/comparison_matrix.png` — Multi-paper Comparison Matrix with LaTeX export

<!--
![Dual-Pane Bilingual Reader](docs/screenshots/dual_reader.png)
![Knowledge Graph](docs/screenshots/knowledge_graph.png)
![Comparison Matrix](docs/screenshots/comparison_matrix.png)
-->

---

## Core Features

### 1. Dual-Pane Synchronized Bilingual PDF Reader
- **Side-by-side EN ⇄ ZH reading** with page-accurate synchronized scrolling, zooming, and optional independent scroll lock.
- **Fit-to-width auto-scaling** & **3 freely draggable splitters** (Library | EN PDF | ZH PDF | AI & Notes), plus **Focus Mode (`F`)** and **Fullscreen (`F11`)**.
- **Text Select (`V`) & Area Snip (`S`)**: copy text, crop high-DPI screenshots of formulas/diagrams, or send directly to AI.
- **Zotero 7-inspired workflow**: multi-tab reading, unified `TOC | Annotations | Bookmarks | Search (Ctrl+F)` drawer, 4-color persistent highlights with Undo, one-click **Export Annotations to Notes**, and **CSL Citations** (GB/T 7714, IEEE, APA, BibTeX).

### 2. Foolproof Translation Setup (`pdf2zh` + Built-in Engine)
- **Live readiness indicator & 1-click self-check** in Settings.
- Supports **3 translation modes**: reuse your **AI model** (highest academic quality), **free zero-key Bing** (via `pdf2zh`), or **Google** (via `pdf2zh`).
- **Real-time progress bar** for both `pdf2zh` / `babeldoc` and the built-in PyMuPDF layout-preserving engine (with LaTeX math-font protection & custom bilingual glossary).

### 3. Unified Local Library & Seamless Integrations
- **4 paper sources in one place**: Local PDF / folder drag-and-drop, **Zotero local library** (read-only snapshot — never locks or modifies your Zotero DB), **Markdown / Obsidian Vault**, and **arXiv search & download**.
- **Continue Reading** with furthest-page tracking (never auto-marks papers as read just by scrolling to the end).

### 4. Context-Aware AI Tutor & Live Markdown Notes
- Works with any **OpenAI-compatible API** (DeepSeek, Gemini, OpenAI, local Ollama) with optional **multimodal vision** for snipped figures & equations.
- Optional **Research Profile** so the AI compares papers against *your* research direction.
- **Edit / Split / Preview** Markdown notes with auto-save, conflict protection, custom new-note templates, and clickable `[p.X]` page anchors.

### 5. Connect Your Whole Library
- **Knowledge Graph**: visualize papers by topic, tags, and `[[wikilinks]]`, focus neighbors, and export clean **SVG / 2x PNG**.
- **Comparison Matrix**: customize comparison dimensions, AI-fill blank cells, auto-save edits, and copy/export **Markdown** or **LaTeX `booktabs`** tables for your Related Work section.
- **Library-Wide Search & Cross-Paper AI Q&A** + **`Ctrl+K` Command Palette** + **Offline OCR** detection for scanned PDFs.

---

## Quick Start

### Option A: Windows Installer (Recommended — Zero Setup)
1. Download `PaperStudio-Setup.exe` from the [**GitHub Releases**](../../releases) page.
2. Run the installer and launch **PaperStudio** from your Desktop or Start Menu (no console window, no Python/Node required).
3. Drag & drop any PDF into the window to start reading immediately!

### Option B: Run from Source (Developers)

**Prerequisites**: Python 3.10+ and Node.js 18+

```bash
# 1. Clone the repository
git clone https://github.com/<your-username>/PaperStudio.git
cd PaperStudio

# 2. Install Python dependencies
pip install -r requirements.txt

# 3. Build the frontend
cd frontend
npm install
npm run build
cd ..

# 4. Launch native desktop window (add --web for browser mode)
python desktop.py
```

### Build Windows Installer Yourself
```powershell
# Builds standalone PaperStudio.exe (PyInstaller) + PaperStudio-Setup.exe (Inno Setup)
powershell -ExecutionPolicy Bypass -File pack.ps1
```

---

## Privacy & Local-First Design

- **100% Local Data**: Your PDFs, Markdown notes, highlights, bookmarks, and reading history stay on your own machine (`%LOCALAPPDATA%\PaperStudio`).
- **Encrypted Credentials**: API keys are stored using Windows DPAPI (`CryptProtectData`), never saved in plaintext.
- **Read-Only Zotero Access**: Zotero is queried via a temporary read-only snapshot; your original `zotero.sqlite` is never modified.
- **Explicit AI Sharing**: Nothing is sent to external APIs unless you explicitly ask the AI, run LLM translation, or trigger AI matrix extraction.

---

## License

Released under the [MIT License](LICENSE). Contributions, issues, and feature requests are welcome!

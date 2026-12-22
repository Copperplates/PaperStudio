<div align="center">

<img src="assets/PaperStudio.ico" width="84" height="84" alt="PaperStudio Logo" />

# PaperStudio

**告别读论文时在 PDF 阅读器、翻译软件、笔记软件和 AI 网页之间反复横跳。**  
一款**本地优先（Local-First）**的桌面科研工作台，把中英双栏对照精读、高亮批注、AI 伴读、Markdown 笔记与跨论文知识整理合四为一。

[English](README.md) | [简体中文](README_CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-indigo.svg)](LICENSE)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows%2010%2F11-blue.svg)](#快速开始)
[![Python 3.12+](https://img.shields.io/badge/Python-3.12+-3776AB.svg)](#从源码运行开发者)
[![React 18](https://img.shields.io/badge/Frontend-React%2018%20%2B%20PDF.js-61DAFB.svg)](#从源码运行开发者)

</div>

---

## 为什么做 PaperStudio？

平时精读一篇英文顶会论文，往往要同时开 **4 个互不连通的软件**，思路频繁被打断：

| 以前的痛点（来回切窗口） | PaperStudio 的解法（一站式工作台） |
| :--- | :--- |
| 在 Zotero / 浏览器里看英文原版 PDF | **双栏英中同步对照阅读器**，完整保留公式与图表，拖拽分栏实时自适应宽度 |
| 一段段复制粘贴到网页翻译器 | **傻瓜式保版翻译**：支持无缝调用本地 `pdf2zh`（带实时进度与免费免密钥 Bing 选项）及内置数学字体保护引擎 |
| 遇到不懂的公式/架构图，截图切去问 ChatGPT，还要反复交代背景 | **懂你研究背景的 AI 伴读**：划词或框选公式/架构图直接发给 AI，支持自定义研究背景与多模态看图 |
| 在 Obsidian / Word 里零散记笔记，读完几十篇根本串不起来 | **双向同步 Markdown 笔记 + 跨论文知识图谱 + 文献对比矩阵**（一键导出 Markdown / LaTeX 表格） |

---

## 界面预览

> 发布前可将你的实际软件截图放进 `docs/screenshots/` 目录，然后取消下方注释即可展示：
> - `docs/screenshots/dual_reader.png` — 双栏英中同步精读、高亮批注与 AI 伴读
> - `docs/screenshots/knowledge_graph.png` — 跨论文知识图谱
> - `docs/screenshots/comparison_matrix.png` — 多论文横向对比矩阵

<!--
![双栏精读工作台](docs/screenshots/dual_reader.png)
![跨论文知识图谱](docs/screenshots/knowledge_graph.png)
![文献对比矩阵](docs/screenshots/comparison_matrix.png)
-->

---

## 核心特性

### 1. 双栏英中同步精读（参考 Zotero 7 高效交互）
- **像素级同步对照**：按实际页码 + 页内相对位置同步滚动与缩放，也可随时解锁独立翻页或设置译文页码偏移。
- **全分栏自由拖拽**：左侧文献库、中间英/中分栏、右侧 AI/笔记栏全部支持拖拽调节（双击复位），默认**适宽不截断**，支持 **专注阅读 (`F`)** 与 **原生全屏 (`F11`)**。
- **选字 (`V`) + 框选范围 (`S`)**：支持复制文字、4 色持久化高亮（带撤销恢复）、**框选公式或架构图复制高清截图 / 发给 AI 看图**。
- **Zotero 7 风格细节**：多标签页并行精读（保留每篇独立阅读位置）、统一左侧「目录 | 批注 | 书签 | 查找 (`Ctrl+F`)」抽屉、**从批注一键生成笔记**、以及 **GB/T 7714 国标 / IEEE / APA / BibTeX** 标准引用生成。

### 2. 傻瓜式保版翻译配置（支持 `pdf2zh` 实时进度）
- 设置页提供 **🟢 实时就绪状态灯 + 一键自检 + 原生「浏览选择 `pdf2zh.exe`」按钮**。
- 支持 **3 种傻瓜模式**：跟随你的 AI 模型（学术质量最高）、**Bing 免费免密钥翻译**（国内直连可用，需 `pdf2zh`）、Google 免密钥翻译。
- 支持 **翻译本页 / 翻译 3 页 / 翻译整篇 / 失败页单独重试**，并支持自定义双语术语表。

### 3. 统一本地文献库，无缝打通你的现有习惯
- **四种文献来源统一管理**：拖拽本地单篇/整文件夹 PDF、**只读接入本地 Zotero 库**（绝不锁库、不修改原库，支持一键匹配附件）、**Markdown / Obsidian 笔记库**、**arXiv 关键词检索与下载**。
- 首页「继续阅读」记录最远阅读页数，移除记录不删除原文件。

### 4. 懂你研究方向的 AI 伴读 & 安全笔记系统
- 兼容任意 **OpenAI 协议大模型接口**（DeepSeek、Gemini、OpenAI、本地 Ollama 等），支持自定义「我的研究背景」与多模态看图开关。
- Markdown 笔记支持 **编辑 / 分屏 / 预览**、格式工具栏、800ms 自动防抖保存、外部修改冲突检测与历史备份、自定义新建笔记模板，预览点击 `[p.X]` 页码可跳回原文。

### 5. 把整个文献库真正“串起来”
- **知识图谱**：按主题、共享标签与 `[[双链]]` 自动串联全库，单击聚焦直接关联论文，支持导出 **SVG / 2x 高清 PNG**。
- **文献对比矩阵**：勾选多篇论文、自由增删对比维度、AI 仅填充空白项（保护手工内容）、自动保存并一键复制/另存为 **Markdown / LaTeX `booktabs`** 表格。
- **全库搜索与跨论文 AI 问答** + **`Ctrl+K` 全局命令面板** + **扫描版 PDF 离线 OCR 检测**。

---

## 快速开始

### 方式一：直接下载 Windows 安装版（推荐，零环境依赖）
1. 前往本仓库右侧 [**Releases**](../../releases) 下载最新 `PaperStudio-Setup.exe`；
2. 双击安装，完成后直接从桌面或开始菜单启动（无命令行黑框，无需安装 Python 或 Node.js）；
3. 直接把任意 PDF 拖进窗口，即可开始阅读、标注和记笔记！

### 方式二：从源码运行（开发者）

**环境要求**：Python 3.10+、Node.js 18+

```bash
# 1. 克隆仓库
git clone https://github.com/<你的用户名>/PaperStudio.git
cd PaperStudio

# 2. 安装 Python 依赖
pip install -r requirements.txt

# 3. 构建前端界面
cd frontend
npm install
npm run build
cd ..

# 4. 启动独立桌面窗口（加 --web 可用浏览器打开）
python desktop.py
```

---

## 本地优先与隐私安全

- **数据 100% 留在本机**：所有 PDF、Markdown 笔记、高亮、书签与阅读记录均保存在本机（`%LOCALAPPDATA%\PaperStudio`），离线可用。
- **密钥系统级加密**：API 密钥通过 Windows DPAPI 加密保存，绝不明文落盘。
- **只读访问 Zotero**：通过临时副本只读查询 Zotero 文献与附件，绝不改动你的原始 Zotero 数据库。
- **可控的外部调用**：仅在你主动发起 AI 提问、模型翻译或矩阵抽取时才发送对应片段，上下文范围可逐项勾选控制。

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎提 Issue、PR 或 Star 支持！

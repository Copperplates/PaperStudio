import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckSquare,
  Copy,
  Download,
  FileCode2,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { MatrixStore, PaperItem } from '../types';

interface ComparisonMatrixViewProps {
  papers: PaperItem[];
  openTabs?: PaperItem[];
  onOpenPaper: (paper: PaperItem) => void;
  onNotify: (msg: string) => void;
}

export const ComparisonMatrixView: React.FC<ComparisonMatrixViewProps> = ({
  papers,
  openTabs = [],
  onOpenPaper,
  onNotify,
}) => {
  const [store, setStore] = useState<MatrixStore>({ columns: [], rows: {} });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [newCol, setNewCol] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const autoSaveTimer = useRef<number | null>(null);

  useEffect(() => {
    api
      .getMatrix()
      .then((m) => {
        setStore(m);
        const existingIds = Object.keys(m.rows);
        if (existingIds.length > 0) {
          setSelectedIds(existingIds);
        } else {
          setSelectedIds(papers.slice(0, 5).map((p) => p.id));
        }
      })
      .catch(() => {});
  }, [papers.length]);

  const filteredPapers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return papers;
    return papers.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.topic || '').toLowerCase().includes(q) ||
        (p.venue || '').toLowerCase().includes(q),
    );
  }, [papers, search]);

  const selectedPapers = useMemo(() => {
    const map = new Map(papers.map((p) => [p.id, p]));
    return selectedIds.map((id) => map.get(id)).filter(Boolean) as PaperItem[];
  }, [papers, selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleAddColumn = () => {
    const col = newCol.trim();
    if (!col || store.columns.includes(col)) return;
    const next = { ...store, columns: [...store.columns, col] };
    setStore(next);
    setNewCol('');
    api.saveMatrix(next).catch(() => {});
  };

  const handleRemoveColumn = (col: string) => {
    if (store.columns.length <= 1) return;
    const next = { ...store, columns: store.columns.filter((c) => c !== col) };
    setStore(next);
    api.saveMatrix(next).catch(() => {});
  };

  const handleCellChange = (pid: string, col: string, value: string) => {
    setStore((prev) => {
      const next: MatrixStore = {
        ...prev,
        rows: {
          ...prev.rows,
          [pid]: {
            ...(prev.rows[pid] || {}),
            [col]: value,
          },
        },
      };
      if (autoSaveTimer.current) window.clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = window.setTimeout(() => {
        api.saveMatrix(next).catch(() => {});
      }, 800);
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.saveMatrix(store);
      onNotify('对比矩阵已保存到本地！');
    } catch (e: unknown) {
      onNotify(`保存失败: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleAiExtract = async () => {
    if (selectedIds.length === 0) {
      onNotify('请先在左侧勾选至少 1 篇论文');
      return;
    }
    setExtracting(true);
    try {
      await api.saveMatrix(store);
      const updated = await api.extractMatrix(selectedIds, store.columns);
      setStore(updated);
      onNotify(`AI 已完成 ${selectedIds.length} 篇论文的对比维度抽取！`);
    } catch (e: unknown) {
      onNotify(`AI 抽取失败: ${(e as Error).message}`);
    } finally {
      setExtracting(false);
    }
  };

  const handleExport = async (fmt: 'markdown' | 'latex', asFile = false) => {
    try {
      await api.saveMatrix(store);
      const res = await api.exportMatrix(selectedIds, fmt);
      if (asFile) {
        const blob = new Blob([res.text], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fmt === 'markdown' ? 'paper_comparison.md' : 'paper_comparison.tex';
        a.click();
        URL.revokeObjectURL(url);
        onNotify(fmt === 'markdown' ? '已下载 Markdown 对比表文件' : '已下载 LaTeX 对比表文件');
      } else {
        await navigator.clipboard.writeText(res.text);
        onNotify(
          fmt === 'markdown'
            ? '已复制 Markdown 对比表格到剪贴板'
            : '已复制 LaTeX (booktabs) 对比表格到剪贴板',
        );
      }
    } catch (e: unknown) {
      onNotify(`导出失败: ${(e as Error).message}`);
    }
  };

  return (
    <div className="flex-1 flex min-h-0 bg-[#F6F5F1] dark:bg-[#0E1116]">
      {/* Left Paper Picker */}
      <aside className="w-72 shrink-0 bg-[#FAF9F6] dark:bg-[#131720] border-r border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="p-3 border-b border-slate-200/80 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
            <span>选择待对比论文 ({selectedIds.length})</span>
            <div className="flex items-center gap-2">
              {openTabs.length > 0 && (
                <button
                  onClick={() => setSelectedIds(openTabs.map((t) => t.id))}
                  className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline font-normal"
                >
                  用已打开标签({openTabs.length})
                </button>
              )}
              <button
                onClick={() => setSelectedIds([])}
                className="text-[11px] text-slate-400 hover:text-rose-500 font-normal"
              >
                清空
              </button>
            </div>
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="筛选论文标题 / 主题..."
            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          />
        </div>
        <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
          {filteredPapers.map((p) => {
            const checked = selectedIds.includes(p.id);
            return (
              <button
                key={p.id}
                onClick={() => toggleSelect(p.id)}
                className={`w-full text-left p-2 rounded-lg text-xs flex items-start gap-2 transition ${
                  checked
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200'
                    : 'hover:bg-slate-200/50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                }`}
              >
                {checked ? (
                  <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0">
                  <div className="font-medium line-clamp-2 leading-snug">{p.title}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                    {p.topic || p.folder} {p.venue ? `· ${p.venue}` : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Right Matrix Table Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Toolbar */}
        <div className="p-3 bg-white dark:bg-[#161B24] border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                disabled={extracting || selectedIds.length === 0}
                onClick={handleAiExtract}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-50"
              >
                {extracting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {extracting ? 'AI 正在抽取填充...' : 'AI 仅填空白项（发送相关片段）'}
              </button>
              <button
                disabled={saving}
                onClick={handleSave}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Save className="w-3.5 h-3.5" />
                保存修改
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                onClick={() => handleExport('markdown', false)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Copy className="w-3.5 h-3.5" />
                复制 Markdown
              </button>
              <button
                onClick={() => handleExport('markdown', true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-medium text-slate-700 dark:text-slate-200"
                title="另存为 .md 文件"
              >
                <Download className="w-3.5 h-3.5" />
                .md
              </button>
              <button
                onClick={() => handleExport('latex', false)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <FileCode2 className="w-3.5 h-3.5" />
                复制 LaTeX
              </button>
              <button
                onClick={() => handleExport('latex', true)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-medium text-slate-700 dark:text-slate-200"
                title="另存为 .tex 文件"
              >
                <Download className="w-3.5 h-3.5" />
                .tex
              </button>
            </div>
          </div>

          {/* Customizable Columns Bar */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-400 text-[11px] mr-1">对比维度：</span>
            {store.columns.map((col) => (
              <span
                key={col}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                {col}
                {store.columns.length > 1 && (
                  <button
                    onClick={() => handleRemoveColumn(col)}
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
            <div className="inline-flex items-center gap-1">
              <input
                value={newCol}
                onChange={(e) => setNewCol(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddColumn();
                }}
                placeholder="新增维度..."
                className="px-2 py-0.5 w-28 rounded-md bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <button
                onClick={handleAddColumn}
                className="p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-indigo-600"
                title="添加对比列"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Editable Matrix Table */}
        <div className="flex-1 overflow-auto p-4">
          {selectedPapers.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-400 text-sm">
              请在左侧勾选需要横向对比的论文
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#161B24] overflow-hidden shadow-sm">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800">
                    <th className="p-3 text-left font-semibold text-slate-700 dark:text-slate-200 w-56 sticky left-0 bg-slate-50 dark:bg-slate-900/95">
                      论文标题
                    </th>
                    {store.columns.map((col) => (
                      <th
                        key={col}
                        className="p-3 text-left font-semibold text-slate-700 dark:text-slate-200 min-w-[210px] border-l border-slate-200/70 dark:border-slate-800"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                  {selectedPapers.map((p) => (
                    <tr key={p.id} className="align-top hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="p-3 sticky left-0 bg-white dark:bg-[#161B24]">
                        <button
                          onClick={() => onOpenPaper(p)}
                          className="text-left font-semibold text-indigo-700 dark:text-indigo-300 hover:underline flex items-start gap-1.5"
                          title="点击打开双栏精读"
                        >
                          <BookOpen className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{p.title}</span>
                        </button>
                        {p.venue && (
                          <div className="text-[10px] text-slate-400 mt-1">{p.venue}</div>
                        )}
                      </td>
                      {store.columns.map((col) => (
                        <td
                          key={col}
                          className="p-2 border-l border-slate-200/70 dark:border-slate-800"
                        >
                          <textarea
                            rows={4}
                            value={store.rows[p.id]?.[col] || ''}
                            onChange={(e) => handleCellChange(p.id, col, e.target.value)}
                            placeholder="点击输入，或点上方「AI 自动抽取」..."
                            className="w-full resize-y bg-transparent text-xs leading-relaxed text-slate-700 dark:text-slate-200 focus:outline-none focus:bg-indigo-50/40 dark:focus:bg-indigo-950/30 rounded p-1"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

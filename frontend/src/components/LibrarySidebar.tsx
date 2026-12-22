import {requestImport} from './ImportCenter';
import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  Database,
  FilePlus2,
  FolderOpen,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api } from '../api';
import type { PaperItem, ReadingProgressItem, ZoteroLibrary } from '../types';

interface LibrarySidebarProps {
  vaultPapers: PaperItem[];
  zotero: ZoteroLibrary | null;
  progress?: Record<string, ReadingProgressItem>;
  activePaperId: string | null;
  onSelectPaper: (paper: PaperItem) => void;
  onRefresh: () => void;
  onCreateLocalPaper: (paper: PaperItem) => void;
  onNotify: (msg: string) => void;
}

export const LibrarySidebar: React.FC<LibrarySidebarProps> = ({
  vaultPapers,
  zotero,
  progress = {},
  activePaperId,
  onSelectPaper,
  onRefresh,
}) => {
  const [tab, setTab] = useState<'vault' | 'zotero'>('vault');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'P0' | 'P1' | 'P2'>('ALL');
  const [selectedCollection, setSelectedCollection] = useState<number | 'ALL'>('ALL');


  const filteredVault = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vaultPapers.filter((p) => {
      if (priorityFilter !== 'ALL' && !(p.priority || '').includes(priorityFilter) && p.priority!==({P0:"重点",P1:"普通",P2:"稍后"})[priorityFilter]) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.topic || '').toLowerCase().includes(q) ||
        (p.venue || '').toLowerCase().includes(q)
      );
    });
  }, [vaultPapers, search, priorityFilter]);

  const filteredZotero = useMemo(() => {
    if (!zotero?.items) return [];
    const q = search.trim().toLowerCase();
    return zotero.items.filter((item) => {
      if (
        selectedCollection !== 'ALL' &&
        !(item.collection_ids || []).includes(selectedCollection)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.authors || '').toLowerCase().includes(q) ||
        (item.venue || '').toLowerCase().includes(q)
      );
    });
  }, [zotero, search, selectedCollection]);



  return (
    <aside className="w-full h-full flex flex-col bg-[#FAF9F6] dark:bg-[#131720]">
      {/* Source Tabs */}
      <div className="p-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-1">
        <button
          onClick={() => setTab('vault')}
          className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition ${
            tab === 'vault'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
          }`}
        >
          <BookMarked className="w-3.5 h-3.5" />
          <span>文献库</span>
        </button>
        <button
          onClick={() => setTab('zotero')}
          className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition ${
            tab === 'zotero'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          <span>Zotero</span>
        </button>
        <button
          onClick={() => requestImport('choose')}
          className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition ${
            false
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
          }`}
          title="快速导入本地 PDF 或 arXiv"
        >
          <FilePlus2 className="w-3.5 h-3.5 inline" /> 导入
        </button>
      </div>

      {/* Search + Filter */}
      {true && (
        <div className="p-2 space-y-2 border-b border-slate-200/70 dark:border-slate-800">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tab === 'vault' ? '搜索标题 / 主题 / 出处...' : '搜索 Zotero 文献...'}
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-indigo-500"
            />
            <button
              onClick={onRefresh}
              className="absolute right-2 text-slate-400 hover:text-indigo-500"
              title="刷新文献库"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {tab === 'vault' && (
            <>
              <div className="flex items-center gap-1">
                {(['ALL', 'P0', 'P1', 'P2'] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => setPriorityFilter(p)}
                    className={`flex-1 py-1 rounded text-[11px] font-medium transition ${
                      priorityFilter === p
                        ? 'bg-slate-800 dark:bg-indigo-500 text-white'
                        : 'bg-slate-200/60 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                    }`}
                  >
                    {p === 'ALL' ? `全部(${vaultPapers.length})` : ({P0:'重点',P1:'普通',P2:'稍后'})[p]}
                  </button>
                ))}
              </div>
              <button
                
                onClick={()=>requestImport('match')}
                className="w-full py-1.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-medium transition disabled:opacity-50"
              >
                从 Zotero 匹配 PDF
              </button>
            </>
          )}

          {tab === 'zotero' && zotero?.available && (
            <select
              value={selectedCollection}
              onChange={(e) =>
                setSelectedCollection(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
              }
              className="w-full px-2 py-1.5 text-xs rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              <option value="ALL">所有 Zotero 分类 ({zotero.items.length})</option>
              {zotero.collections.map((c) => (
                <option key={c.id} value={c.id}>
                  📁 {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* List Body */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
        {tab === 'vault' &&
          filteredVault.map((p) => {
            const active = p.id === activePaperId;
            const isP0 = (p.priority || '').includes('P0');
            return (
              <button
                key={p.id}
                onClick={() => onSelectPaper(p)}
                className={`w-full text-left p-2 rounded-lg transition border ${
                  active
                    ? 'bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700'
                    : 'bg-transparent border-transparent hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      isP0
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {({'P0':'重点','P1':'普通','P2':'稍后'} as Record<string,string>)[p.priority?.slice(0,2)||''] || (p.source_type==='local'?'本地':'笔记')}
                  </span>
                  <div className="flex items-center gap-1 text-[10px]">
                    {p.has_en_pdf && (
                      <span className="px-1 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                        EN
                      </span>
                    )}
                    {p.has_zh_pdf && (
                      <span className="px-1 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                        ZH
                      </span>
                    )}
                    <span
                      className={`w-2 h-2 rounded-full ${
                        p.status === 'done'
                          ? 'bg-emerald-500'
                          : p.status === 'reading'
                            ? 'bg-amber-400'
                            : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                      title={`阅读状态: ${p.status}`}
                    />
                  </div>
                </div>
                <div className="text-xs font-medium text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug">
                  {p.title}
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 truncate">
                  <span className="truncate">{p.topic || p.folder}</span>
                  <span className="shrink-0 ml-1">
                    {progress[p.id] ? `p.${progress[p.id].furthest_page}/${progress[p.id].total_pages || '?'} · ` : ''}
                    {p.venue}
                  </span>
                </div>
              </button>
            );
          })}

        {tab === 'zotero' && (
          <>
            {!zotero?.available ? (
              <div className="p-3 text-xs text-slate-500 leading-relaxed">
                {zotero?.error || '正在读取 Zotero 本地库…'}<button className="link block" onClick={()=>requestImport('zotero')}>重新选择目录</button>
              </div>
            ) : (
              filteredZotero.map((item) => {
                const active = item.id === activePaperId;
                return (
                  <button
                    key={item.id}
                    onClick={() => onSelectPaper(item)}
                    className={`w-full text-left p-2 rounded-lg transition border ${
                      active
                        ? 'bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700'
                        : 'bg-transparent border-transparent hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-0.5">
                      <span className="text-[10px] text-slate-500 truncate">
                        {item.authors || 'Zotero 条目'}
                      </span>
                      <div className="flex items-center gap-1 text-[10px] shrink-0">
                        {item.has_en_pdf && (
                          <span className="px-1 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                            PDF
                          </span>
                        )}
                        {item.has_zh_pdf && (
                          <span className="px-1 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                            ZH
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-xs font-medium text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug">
                      {item.title}
                    </div>
                    {item.venue && (
                      <div className="mt-0.5 text-[10px] text-slate-400 truncate">
                        {item.venue} {item.date}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </>
        )}
      </div>
    </aside>
  );
};

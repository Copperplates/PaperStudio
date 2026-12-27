import { requestImport } from './ImportCenter';
import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BookMarked,
  Database,
  FilePlus2,
  Languages,
  Link2,
  RefreshCw,
  Search,
  Star,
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

type StatusView = 'all' | 'recent' | 'unread' | 'reading' | 'done';
type SortMode = 'default' | 'recent' | 'year' | 'title';

function extractYear(p: PaperItem): number {
  const m = `${p.date || ''} ${p.venue || ''}`.match(/\b(19|20)\d{2}\b/);
  return m ? Number(m[0]) : 0;
}

function formatVenue(p: PaperItem): string {
  const venue = (p.venue || '').trim();
  const yearMatch = (p.date || '').match(/\b(19|20)\d{2}\b/);
  if (venue) {
    if (/\b(19|20)\d{2}\b/.test(venue) || !yearMatch) return venue;
    return `${venue} ${yearMatch[0]}`;
  }
  return yearMatch ? yearMatch[0] : '';
}

export const LibrarySidebar: React.FC<LibrarySidebarProps> = ({
  vaultPapers,
  zotero,
  progress = {},
  activePaperId,
  onSelectPaper,
  onRefresh,
  onNotify,
}) => {
  const [tab, setTab] = useState<'vault' | 'zotero'>('vault');
  const [search, setSearch] = useState('');
  const [statusView, setStatusView] = useState<StatusView>('all');
  const [topicFilter, setTopicFilter] = useState<string>('ALL');
  const [starredOnly, setStarredOnly] = useState(false);
  const [zhOnly, setZhOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [starOverrides, setStarOverrides] = useState<Record<string, boolean>>({});
  const [selectedCollection, setSelectedCollection] = useState<number | 'ALL'>('ALL');

  const isStarred = (p: PaperItem): boolean => {
    if (p.id in starOverrides) return starOverrides[p.id];
    const prio = (p.priority || '').trim();
    return prio.includes('P0') || prio === '重点';
  };

  const getStatusBucket = (p: PaperItem): 'unread' | 'reading' | 'done' => {
    if (p.status === 'done') return 'done';
    if (p.status === 'reading' || (progress[p.id]?.furthest_page ?? 0) > 0) return 'reading';
    return 'unread';
  };

  const handleToggleStar = async (e: React.MouseEvent, p: PaperItem) => {
    e.stopPropagation();
    const next = !isStarred(p);
    setStarOverrides((prev) => ({ ...prev, [p.id]: next }));
    try {
      await api.updateMetadata({ paper_id: p.id, priority: next ? '重点' : '普通' });
      onRefresh();
    } catch (err: unknown) {
      setStarOverrides((prev) => {
        const copy = { ...prev };
        delete copy[p.id];
        return copy;
      });
      onNotify(`更新星标失败: ${(err as Error).message}`);
    }
  };

  const topicStats = useMemo(() => {
    const counts = new Map<string, number>();
    let uncategorized = 0;
    for (const p of vaultPapers) {
      const label = (p.topic || p.folder || '').trim();
      if (!label) {
        uncategorized += 1;
      } else {
        counts.set(label, (counts.get(label) || 0) + 1);
      }
    }
    const items = Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { items, uncategorized };
  }, [vaultPapers]);

  const filteredVault = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = vaultPapers.filter((p) => {
      if (statusView === 'recent' && !progress[p.id]?.last_read_at) return false;
      if (statusView === 'unread' && getStatusBucket(p) !== 'unread') return false;
      if (statusView === 'reading' && getStatusBucket(p) !== 'reading') return false;
      if (statusView === 'done' && getStatusBucket(p) !== 'done') return false;

      if (starredOnly && !isStarred(p)) return false;
      if (zhOnly && !p.has_zh_pdf) return false;

      if (topicFilter !== 'ALL') {
        const label = (p.topic || p.folder || '').trim();
        if (topicFilter === '__uncategorized__') {
          if (label) return false;
        } else if (label !== topicFilter) {
          return false;
        }
      }

      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.topic || '').toLowerCase().includes(q) ||
        (p.venue || '').toLowerCase().includes(q) ||
        (p.authors || '').toLowerCase().includes(q) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });

    const effectiveSort: SortMode =
      statusView === 'recent' && sortMode === 'default' ? 'recent' : sortMode;

    if (effectiveSort === 'recent') {
      return [...list].sort((a, b) =>
        (progress[b.id]?.last_read_at || '').localeCompare(progress[a.id]?.last_read_at || ''),
      );
    }
    if (effectiveSort === 'year') {
      return [...list].sort((a, b) => extractYear(b) - extractYear(a) || a.title.localeCompare(b.title));
    }
    if (effectiveSort === 'title') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  }, [vaultPapers, search, statusView, topicFilter, starredOnly, zhOnly, sortMode, progress, starOverrides]);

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

  const hasActiveFilters =
    statusView !== 'all' || topicFilter !== 'ALL' || starredOnly || zhOnly || Boolean(search.trim());

  const resetFilters = () => {
    setStatusView('all');
    setTopicFilter('ALL');
    setStarredOnly(false);
    setZhOnly(false);
    setSearch('');
  };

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
          className="px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition"
          title="快速导入本地 PDF 或 arXiv"
        >
          <FilePlus2 className="w-3.5 h-3.5 inline" /> 导入
        </button>
      </div>

      {/* Search + Smart Filters */}
      <div className="p-2 space-y-2 border-b border-slate-200/70 dark:border-slate-800">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === 'vault' ? '搜索标题 / 主题 / 出处 / 标签...' : '搜索 Zotero 文献...'}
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
            {/* Row 1: Reading Status Views */}
            <div className="grid grid-cols-5 gap-1 bg-slate-200/55 dark:bg-slate-800/70 p-0.5 rounded-lg">
              {(
                [
                  ['all', '全部'],
                  ['recent', '最近'],
                  ['unread', '未读'],
                  ['reading', '在读'],
                  ['done', '已读'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setStatusView(key)}
                  className={`py-1 rounded-md text-[11px] font-medium transition ${
                    statusView === key
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Row 2: Topic Dropdown + Quick Toggles (Starred / ZH) + Sort */}
            <div className="flex items-center gap-1">
              <select
                aria-label="按主题筛选"
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
                className="flex-1 min-w-0 h-7 px-2 text-[11px] rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 focus:outline-none focus:border-indigo-500"
              >
                <option value="ALL">全部主题 ({vaultPapers.length})</option>
                {topicStats.items.map(([topic, count]) => (
                  <option key={topic} value={topic}>
                    {topic} ({count})
                  </option>
                ))}
                {topicStats.uncategorized > 0 && (
                  <option value="__uncategorized__">未分类 ({topicStats.uncategorized})</option>
                )}
              </select>

              <button
                onClick={() => setStarredOnly((v) => !v)}
                title="仅看星标重点"
                aria-pressed={starredOnly}
                className={`h-7 w-7 shrink-0 rounded-md border flex items-center justify-center transition ${
                  starredOnly
                    ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-500'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-amber-500'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${starredOnly ? 'fill-amber-400' : ''}`} />
              </button>

              <button
                onClick={() => setZhOnly((v) => !v)}
                title="仅看已有中文译文 (ZH)"
                aria-pressed={zhOnly}
                className={`h-7 w-7 shrink-0 rounded-md border flex items-center justify-center transition ${
                  zhOnly
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-300'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-indigo-500'
                }`}
              >
                <Languages className="w-3.5 h-3.5" />
              </button>

              <div className="relative shrink-0" title="排序方式">
                <select
                  aria-label="排序方式"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="h-7 pl-5 pr-1.5 text-[11px] rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 focus:outline-none focus:border-indigo-500 appearance-none cursor-pointer"
                >
                  <option value="default">默认</option>
                  <option value="recent">最近</option>
                  <option value="year">年份</option>
                  <option value="title">标题</option>
                </select>
                <ArrowUpDown className="w-3 h-3 text-slate-400 pointer-events-none absolute left-1.5 top-2" />
              </div>
            </div>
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
                {c.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* List Body */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
        {tab === 'vault' && filteredVault.length === 0 && (
          <div className="py-8 px-3 text-center text-xs text-slate-400 space-y-2">
            <p>{hasActiveFilters ? '当前筛选条件下没有匹配的论文' : '文献库暂无论文'}</p>
            {hasActiveFilters && (
              <button onClick={resetFilters} className="link text-xs">
                清除筛选条件
              </button>
            )}
          </div>
        )}

        {tab === 'vault' &&
          filteredVault.map((p) => {
            const active = p.id === activePaperId;
            const starred = isStarred(p);
            const bucket = getStatusBucket(p);
            const topicLabel = (p.topic || p.folder || '').trim();
            const venueLabel = formatVenue(p);
            return (
              <div
                key={p.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectPaper(p)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectPaper(p);
                  }
                }}
                className={`group w-full text-left px-2.5 py-2 rounded-lg transition border cursor-pointer ${
                  active
                    ? 'bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700'
                    : 'bg-transparent border-transparent hover:bg-slate-200/50 dark:hover:bg-slate-800/60'
                }`}
              >
                {/* Row 1: Publication Venue + EN/ZH + Star */}
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  {venueLabel ? (
                    <span
                      title={`发表会议/期刊：${venueLabel}`}
                      className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50/90 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60 truncate max-w-[148px]"
                    >
                      {venueLabel}
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-200/60 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      {p.source_type === 'local' ? '本地 PDF' : '未填出处'}
                    </span>
                  )}

                  <div className="flex items-center gap-1 shrink-0">
                    {p.has_en_pdf && (
                      <span className="px-1 rounded text-[9.5px] font-medium bg-emerald-100/90 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                        EN
                      </span>
                    )}
                    {p.has_zh_pdf && (
                      <span className="px-1 rounded text-[9.5px] font-medium bg-indigo-100/90 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                        ZH
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleToggleStar(e, p)}
                      title={starred ? '取消星标重点' : '设为星标重点'}
                      className={`shrink-0 p-0.5 rounded transition ${
                        starred
                          ? 'text-amber-500 opacity-100'
                          : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 hover:text-amber-500'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${starred ? 'fill-amber-400' : ''}`} />
                    </button>
                  </div>
                </div>

                {/* Row 2: Paper Title */}
                <div className="text-[12.5px] font-medium text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug">
                  {p.title}
                </div>

                {/* Row 3: Status Dot + Clickable Topic + Reading Progress */}
                <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[10.5px] text-slate-500">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        bucket === 'done'
                          ? 'bg-emerald-500'
                          : bucket === 'reading'
                            ? 'bg-amber-400'
                            : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                      title={`阅读状态: ${bucket === 'done' ? '已读' : bucket === 'reading' ? '在读' : '未读'}`}
                    />
                    {topicLabel && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTopicFilter((cur) => (cur === topicLabel ? 'ALL' : topicLabel));
                        }}
                        title="点击筛选该主题"
                        className={`px-1.5 py-0.5 rounded text-[10px] truncate max-w-[130px] transition ${
                          topicFilter === topicLabel
                            ? 'bg-indigo-100 dark:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 font-medium'
                            : 'bg-slate-200/60 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/60'
                        }`}
                      >
                        {topicLabel}
                      </button>
                    )}
                  </div>

                  {progress[p.id] && (
                    <span className="shrink-0 tabular-nums text-[10px] text-slate-400">
                      p.{progress[p.id].furthest_page}/{progress[p.id].total_pages || '?'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}

        {tab === 'zotero' && (
          <>
            {!zotero?.available ? (
              <div className="p-3 text-xs text-slate-500 leading-relaxed">
                {zotero?.error || '正在读取 Zotero 本地库…'}
                <button className="link block mt-1" onClick={() => requestImport('zotero')}>
                  重新选择目录
                </button>
              </div>
            ) : (
              filteredZotero.map((item) => {
                const active = item.id === activePaperId;
                const venueLabel = formatVenue(item);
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
                    <div className="flex items-center justify-between gap-1 mb-1">
                      {venueLabel ? (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50/90 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60 truncate max-w-[155px]">
                          {venueLabel}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 truncate">
                          {item.authors || 'Zotero 条目'}
                        </span>
                      )}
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
                    {venueLabel && item.authors && (
                      <div className="mt-1 text-[10px] text-slate-400 truncate">
                        {item.authors}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </>
        )}
      </div>

      {/* Subtle Footer Action for Vault */}
      {tab === 'vault' && (
        <div className="p-1.5 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-1 text-[11px] text-slate-500">
          <span className="px-1.5 tabular-nums">
            共 {filteredVault.length}
            {filteredVault.length !== vaultPapers.length ? ` / ${vaultPapers.length}` : ''} 篇
          </span>
          <button
            onClick={() => requestImport('match')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 font-medium transition"
          >
            <Link2 className="w-3 h-3" />
            <span>从 Zotero 匹配 PDF</span>
          </button>
        </div>
      )}
    </aside>
  );
};

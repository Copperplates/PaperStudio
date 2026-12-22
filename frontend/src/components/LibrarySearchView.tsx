import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { BookOpen, Loader2, Search, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { LibrarySearchHit, PaperItem } from '../types';

interface LibrarySearchViewProps {
  onOpenPaper: (paper: PaperItem, hit?:LibrarySearchHit) => void;
  onNotify: (msg: string) => void;
}

export const LibrarySearchView: React.FC<LibrarySearchViewProps> = ({
  onOpenPaper,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<LibrarySearchHit[]>([]);
  const [aiAnswer, setAiAnswer] = useState('');
  const [askingAi, setAskingAi] = useState(false);

  const runSearch = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setAiAnswer('');
    try {
      const res = await api.searchLibrary(q);
      setHits(res.hits || []);
      if (res.hits.length === 0) {
        onNotify('未检索到匹配文献，请尝试更换中英文关键词');
      }
    } catch (e: unknown) {
      onNotify(`检索失败: ${(e as Error).message}`);
    } finally {
      setSearching(false);
    }
  };

  const runLibraryQa = async () => {
    const q = query.trim();
    if (!q) return;
    setAskingAi(true);
    setAiAnswer('');
    try {
      setHits([]);
      await api.streamLibraryQa(q, (token) => {
        setAiAnswer((prev) => prev + token);
      }, setHits);
    } catch (e: unknown) {
      setAiAnswer(`❌ 问答失败：${(e as Error).message}`);
    } finally {
      setAskingAi(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F6F5F1] dark:bg-[#0E1116] overflow-hidden">
      {/* Top Search Hero */}
      <div className="p-5 bg-white dark:bg-[#131720] border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5" />
              <input
                data-library-search autoFocus disabled={askingAi||searching} value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') runSearch();
                }}
                placeholder="输入关键词或研究问题，跨全库笔记与已加载 PDF 联合检索..."
                className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <button
              disabled={searching || !query.trim()}
              onClick={runSearch}
              className="px-4 py-2.5 rounded-xl bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 text-white text-xs font-medium whitespace-nowrap disabled:opacity-50"
            >
              {searching ? '检索中...' : '全库检索'}
            </button>
            <button
              disabled={askingAi || !query.trim()}
              onClick={runLibraryQa}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium whitespace-nowrap disabled:opacity-50"
            >
              {askingAi ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>发送命中片段并问 AI</span>
            </button>
          </div>
        </div>
      </div>

      {/* Results Area */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="max-w-4xl mx-auto space-y-5">
          {aiAnswer && (
            <div className="rounded-2xl bg-white dark:bg-[#161B24] border border-indigo-200 dark:border-indigo-900 p-5 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold text-indigo-600 dark:text-indigo-300 mb-3">
                <Sparkles className="w-4 h-4" />
                <span>AI 跨论文综合综述回答（基于下方文献库检索片段）</span>
              </div>
              <div className="ai-markdown text-sm text-slate-800 dark:text-slate-100">
                <ReactMarkdown components={{a:({href,children})=>{
                    const hit=hits[Number(href?.split('#source-')[1])-1];
                    return hit?<button className="text-indigo-500 underline" onClick={()=>onOpenPaper(hit.paper,hit)}>[{children}]</button>:<span>{children}</span>
                  }}}
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={[rehypeKatex]}
                >
                  {aiAnswer.replace(/\[(\d+)\](?!\()/g,'[$1](#source-$1)')}
                </ReactMarkdown>
              </div>
            </div>
          )}

          {hits.length > 0 ? (
            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-500">
                命中 {hits.length} 篇相关文献（按相关度排序，点击直接打开双栏精读）
              </div>
              {hits.map((h, idx) => (
                <div
                  key={h.paper_id}
                  onClick={() => onOpenPaper(h.paper,h)}
                  className="p-4 rounded-xl bg-white dark:bg-[#161B24] border border-slate-200/90 dark:border-slate-800 hover:border-indigo-400 cursor-pointer transition shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 text-[11px] font-bold shrink-0">
                        [{idx + 1}]
                      </span>
                      <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {h.title}
                      </h4>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-400">
                      {h.venue && <span>{h.venue}</span>}
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {h.source==='note'?'笔记':h.source==='title'?'文献信息':(h.source.startsWith('mark')?'批注':h.source==='zh'?'译文':'原文')+' · 第 '+h.page+' 页'}
                      </span>
                      <BookOpen className="w-3.5 h-3.5 text-indigo-500" />
                    </div>
                  </div>
                  {h.snippet && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                      {h.snippet}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            !searching && (
              <div className="text-center py-16 text-slate-400 text-sm">
                在上方输入任意研究关键词或跨论文问题，支持一键检索整个文献库并由 AI 综合多篇文献作答。
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};

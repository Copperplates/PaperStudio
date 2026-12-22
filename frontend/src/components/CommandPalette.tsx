import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Command, Search } from 'lucide-react';
import type { PaperItem } from '../types';

export interface CommandAction {
  id: string;
  label: string;
  keywords: string;
  shortcut?: string;
  disabledReason?: string;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  commands: CommandAction[];
  papers: PaperItem[];
  onOpenPaper: (paper: PaperItem) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  commands,
  papers,
  onOpenPaper,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      prevFocusRef.current = document.activeElement as HTMLElement | null;
      setQuery('');
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    } else if (prevFocusRef.current) {
      prevFocusRef.current.focus?.();
      prevFocusRef.current = null;
    }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedCmds = commands
      .filter(
        (c) =>
          !q ||
          c.label.toLowerCase().includes(q) ||
          c.keywords.toLowerCase().includes(q) ||
          (c.shortcut || '').toLowerCase().includes(q),
      )
      .map((c) => ({ type: 'cmd' as const, cmd: c }));

    const matchedPapers = q
      ? papers
          .filter(
            (p) =>
              p.title.toLowerCase().includes(q) ||
              (p.topic || '').toLowerCase().includes(q) ||
              (p.venue || '').toLowerCase().includes(q),
          )
          .slice(0, 6)
          .map((p) => ({ type: 'paper' as const, paper: p }))
      : [];

    return [...matchedCmds, ...matchedPapers];
  }, [query, commands, papers]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const execute = (idx: number) => {
    const entry = items[idx];
    if (!entry) return;
    if (entry.type === 'cmd') {
      if (entry.cmd.disabledReason) return;
      onClose();
      entry.cmd.run();
    } else {
      onClose();
      onOpenPaper(entry.paper);
    }
  };

  return (
    <div
      role="dialog"
      aria-label="命令面板"
      className="overlay items-start pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel w-[540px] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(activeIdx);
              }
            }}
            placeholder="输入中文命令、快捷键或论文标题... (↑↓ 选择，Enter 执行，Esc 关闭)"
            className="flex-1 bg-transparent text-sm focus:outline-none text-slate-800 dark:text-slate-100"
          />
          <kbd className="px-1.5 py-0.5 text-[11px] rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
            Ctrl+K
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5 space-y-0.5 text-xs">
          {items.length === 0 ? (
            <div className="py-8 text-center text-slate-400">没有匹配的命令或论文</div>
          ) : (
            items.map((entry, idx) => {
              const active = idx === activeIdx;
              if (entry.type === 'cmd') {
                const disabled = Boolean(entry.cmd.disabledReason);
                return (
                  <button
                    key={entry.cmd.id}
                    disabled={disabled}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => execute(idx)}
                    className={`w-full px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition ${
                      active && !disabled
                        ? 'bg-indigo-600 text-white'
                        : disabled
                          ? 'text-slate-400 cursor-not-allowed'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Command className="w-3.5 h-3.5 shrink-0 opacity-70" />
                      <span className="font-medium truncate">{entry.cmd.label}</span>
                      {disabled && (
                        <span className="text-[11px] opacity-75">（{entry.cmd.disabledReason}）</span>
                      )}
                    </div>
                    {entry.cmd.shortcut && (
                      <kbd
                        className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 ${
                          active && !disabled
                            ? 'bg-indigo-500 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {entry.cmd.shortcut}
                      </kbd>
                    )}
                  </button>
                );
              }
              return (
                <button
                  key={entry.paper.id}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => execute(idx)}
                  className={`w-full px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-left transition ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate font-medium">打开：{entry.paper.title}</span>
                  <span className={`text-[11px] shrink-0 ${active ? 'text-indigo-100' : 'text-slate-400'}`}>
                    {entry.paper.venue || entry.paper.topic || '文献'}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

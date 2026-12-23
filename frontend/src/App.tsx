import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  BookOpenCheck,
  Focus,
  Maximize,
  Minimize,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  Settings,
  Sun,
  Table2,
  X,
} from 'lucide-react';
import { ImportCenter, Welcome, requestImport } from './components/ImportCenter';
import { CommandPalette, type CommandAction } from './components/CommandPalette';
import { friendly } from './api';
import { notebook } from './useNotebook';
import type {LibrarySearchHit, NoteData, ReadingProgressItem} from './types';
import { api } from './api';
import { ComparisonMatrixView } from './components/ComparisonMatrixView';
import { DualPdfReader } from './components/DualPdfReader';
import { KnowledgeGraphView } from './components/KnowledgeGraphView';
import { LibrarySearchView } from './components/LibrarySearchView';
import { LibrarySidebar } from './components/LibrarySidebar';
import { RightWorkbench } from './components/RightWorkbench';
import { SettingsModal } from './components/SettingsModal';
import type { PaperItem, ZoteroLibrary } from './types';

function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`paper_studio_${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<'reader' | 'graph' | 'matrix' | 'search'>('reader');
  const [dark, setDark] = useState(() => readPref('dark', false));
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(window.innerWidth>=1250);
  const [leftWidth, setLeftWidth] = useState(() => readPref('leftWidth', 250));
  const [rightWidth, setRightWidth] = useState(() => readPref('rightWidth', 350));
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [progress, setProgress] = useState<Record<string, ReadingProgressItem>>({});
  const [recentIds, setRecentIds] = useState<string[]>(() => readPref<string[]>('recent', []));

  const [vaultPapers, setVaultPapers] = useState<PaperItem[]>([]);
  const [zotero, setZotero] = useState<ZoteroLibrary | null>(null);
  const [openTabs, setOpenTabs] = useState<PaperItem[]>([]);
  const [activePaper, setActivePaper] = useState<PaperItem | null>(null);
  const [windowWidth,setWindowWidth]=useState(window.innerWidth);
  const [jump,setJump]=useState<(LibrarySearchHit & {stamp:number})|null>(null);
  const [selectionPage,setSelectionPage]=useState<number|null>(null);
  const [language,setLanguage]=useState<'en'|'zh'>('en');
  const initialized=React.useRef(false);
  const closed=React.useRef<PaperItem[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedText, setSelectedText] = useState('');
  const [snipImage, setSnipImage] = useState<string | null>(null);

  const [pendingAiTrigger, setPendingAiTrigger] = useState<{
    preset: string;
    text: string;
    ts: number;
  } | null>(null);
  const [pendingNoteAppend, setPendingNoteAppend] = useState<{
    snippet: string;
    ts: number;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(friendly(msg));
    window.setTimeout(() => {
      setToast((cur) => (cur === friendly(msg) ? null : cur));
    }, 3400);
  }, []);

  const loadLibraries = useCallback(async () => {
    try {
      const [vRes, zRes] = await Promise.all([
        api.getVaultPapers(),
        api.getZoteroLibrary(),
      ]);
      setVaultPapers(vRes.papers);
      setZotero(zRes);

      const all=[...vRes.papers,...zRes.items];
      const lookup=(id:string)=>all.find(item=>item.id===id);
      if(!initialized.current){
        initialized.current=true;
        const last=lookup(readPref('lastPaperId',''));
        const restored=readPref<string[]>('openTabs',[]).map(lookup).filter(Boolean) as PaperItem[];
        if(last&&!restored.some(tab=>tab.id===last.id))restored.push(last);
        setOpenTabs(restored);
        setActivePaper(last||restored[0]||null);
      }else{
        setOpenTabs(previous=>previous.map(item=>lookup(item.id)||item));
        setActivePaper(previous=>previous?(lookup(previous.id)||previous):null);
      }
    } catch (e: unknown) {
      notify(`加载文献库失败: ${(e as Error).message}`);
    }
  }, [notify]);

  useEffect(() => {
    loadLibraries();
    api.getSettings().then((s) => {
      document.documentElement.dataset.canvas = s.reader_canvas || 'default';
      document.documentElement.style.setProperty('--ps-font-scale', String(s.ui_font_scale || 1));
      if (s.reading_progress) setProgress(s.reading_progress);
    }).catch(() => {});
  }, [loadLibraries]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('paper_studio_dark', JSON.stringify(dark));
    } catch {}
  }, [dark]);

  useEffect(() => {
    try {
      localStorage.setItem('paper_studio_leftWidth', JSON.stringify(leftWidth));
      localStorage.setItem('paper_studio_rightWidth', JSON.stringify(rightWidth));
    } catch {}
  }, [leftWidth, rightWidth]);

  const toggleFullscreen = useCallback(async () => {
    if (window.pywebview?.api?.toggle_fullscreen) {
      await window.pywebview.api.toggle_fullscreen();
      setIsFullscreen((v) => !v);
      return;
    }
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen]);

  const startResizeLeft = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftWidth;
    const onMove = (ev: MouseEvent) => {
      setLeftWidth(Math.max(180, Math.min(440, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResizeRight = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = rightWidth;
    const onMove = (ev: MouseEvent) => {
      setRightWidth(Math.max(260, Math.min(600, startW - (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const beforeFocus=React.useRef([true,true]);
  const isFocusMode = !leftOpen && !rightOpen;
  const toggleFocusMode = () => {
    if (isFocusMode) {
      setLeftOpen(beforeFocus.current[0]);
      setRightOpen(beforeFocus.current[1]);
    } else {
      beforeFocus.current=[leftOpen,rightOpen];
      setLeftOpen(false);
      setRightOpen(false);
    }
  };

  const handleSelectPaper = (p: PaperItem,hit?:LibrarySearchHit) => {
    const nextRecent = [p.id, ...recentIds.filter(id => id !== p.id)].slice(0, 12);
    setRecentIds(nextRecent);
    localStorage.setItem('paper_studio_recent', JSON.stringify(nextRecent));
    setJump(hit?{...hit,stamp:Date.now()}:null);
    setSelectionPage(null);
    setLanguage(hit?.source.endsWith('zh')?'zh':'en');
    setPendingAiTrigger(null);
    setPendingNoteAppend(null);
    if(hit&&!hit.page)setRightOpen(true);
    setOpenTabs((tabs) => {
      if (tabs.some((t) => t.id === p.id)) return tabs;
      return [...tabs, p];
    });
    setActivePaper(p);
    setActiveView('reader');
    setCurrentPage(1);
    setSelectedText('');
    setSnipImage(null);
    try {
      localStorage.setItem('paper_studio_lastPaperId', JSON.stringify(p.id));
    } catch {}
  };

  const handleCloseTab = (event: React.MouseEvent|KeyboardEvent,id:string)=>{
    event.stopPropagation();
    const tab=openTabs.find(item=>item.id===id);
    if(tab)closed.current.push(tab);
    const rest=openTabs.filter(item=>item.id!==id);
    setOpenTabs(rest);
    if(activePaper?.id===id){
      if(rest.length)handleSelectPaper(rest[rest.length-1]);
      else {setActivePaper(null);setSelectedText('');setSnipImage(null);setJump(null)}
    }
  };

  useEffect(()=>{
    if(!initialized.current)return;
    localStorage.setItem('paper_studio_openTabs',JSON.stringify(openTabs.map(item=>item.id)));
    localStorage.setItem('paper_studio_lastPaperId',JSON.stringify(activePaper?.id||''));
  },[openTabs,activePaper?.id]);
  useEffect(()=>{
    const resize=()=>{setWindowWidth(window.innerWidth);if(window.innerWidth<1250)setRightOpen(false)};
    const showInfo=()=>{setRightOpen(true);setJump({source:"title",stamp:Date.now()} as LibrarySearchHit & {stamp:number})};
    window.addEventListener("paper-info",showInfo);
    const settings=()=>setSettingsOpen(true);
    const status=(event:Event)=>{const note=(event as CustomEvent<NoteData>).detail;handleStatusChanged(note.paper_id,note.status)};
    window.addEventListener('resize',resize);
    window.addEventListener('configure-ai',settings);
    window.addEventListener('paper-status',status);
    return ()=>{window.removeEventListener("paper-info",showInfo);window.removeEventListener('resize',resize);window.removeEventListener('configure-ai',settings);window.removeEventListener('paper-status',status)};
  },[]);
  useEffect(()=>{
    const keys=(event:KeyboardEvent)=>{
      if(settingsOpen||event.isComposing||document.querySelector('[role=dialog]'))return;
      const editing=(event.target as HTMLElement).closest('textarea,input,select,[contenteditable=true]');
      if(!event.ctrlKey){
        if(!editing&&activeView==='reader'&&!event.altKey&&!event.metaKey&&event.key.toLowerCase()==='f')toggleFocusMode();
        return;
      }
      if(event.key.toLowerCase()==='k'){event.preventDefault();setPaletteOpen((v)=>!v);return}
      if(event.key.toLowerCase()==='s'&&activePaper&&activeView==='reader'){event.preventDefault();void notebook(activePaper.id).save();return}
      if(editing)return;
      if(event.key.toLowerCase()==='o'){event.preventDefault();requestImport('pdf');return}
      if(event.shiftKey&&event.key.toLowerCase()==='f'){event.preventDefault();setActiveView('search');requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('[data-library-search]')?.focus());return}
      const key=event.key.toLowerCase();
      if(key==='tab'&&openTabs.length){
        event.preventDefault();
        handleSelectPaper(openTabs[(openTabs.findIndex(item=>item.id===activePaper?.id)+(event.shiftKey?-1:1)+openTabs.length)%openTabs.length])
      }else if(key==='w'&&activePaper){
        event.preventDefault();handleCloseTab(event,activePaper.id)
      }else if(key==='t'&&event.shiftKey&&closed.current.length){
        event.preventDefault();handleSelectPaper(closed.current.pop()!)
      }
    };
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  });
  const handlePaperUpdated = (updates: Partial<PaperItem>) => {
    setZotero(previous=>previous?{...previous,items:previous.items.map(item=>item.id===activePaper?.id?{...item,...updates}:item)}:previous);
    setActivePaper((prev) => (prev && prev.id===activePaper?.id ? { ...prev, ...updates } : prev));
    if (activePaper) {
      setOpenTabs((tabs) =>
        tabs.map((t) => (t.id === activePaper.id ? { ...t, ...updates } : t)),
      );
      setVaultPapers((list) =>
        list.map((item) => (item.id === activePaper.id ? { ...item, ...updates } : item)),
      );
    }
  };

  const handleStatusChanged = (paperId: string, status: string) => {
    setOpenTabs(tabs=>tabs.map(tab=>tab.id===paperId?{...tab,status}:tab));
    setVaultPapers((list) =>
      list.map((item) => (item.id === paperId ? { ...item, status } : item)),
    );
    setActivePaper((prev) => (prev && prev.id === paperId ? { ...prev, status } : prev));
  };

  const handleSendToAntigravity = async (text: string, imageBase64?: string | null) => {
    if (!activePaper) return;
    try {
      const res = await api.sendToAntigravity({
        paper_id: activePaper.id,
        paper_title: activePaper.title,
        paper_venue: activePaper.venue,
        page_num: selectionPage??currentPage,
        en_pdf_path: language==="zh"?activePaper.zh_pdf:activePaper.en_pdf,
        selected_text: text,
        question: '',
        image_base64: imageBase64 ?? snipImage,
      });
      try {
        await navigator.clipboard.writeText(res.clipboard_prompt);
        notify('已准备好上下文，请切换到 Antigravity 粘贴');
      } catch {
        notify(`提问内容已准备好：${res.clipboard_prompt}`);
      }
      setSelectedText('');
      setSnipImage(null);
    } catch (e: unknown) {
      notify(`发送失败: ${(e as Error).message}`);
    }
  };

  const available=windowWidth-510;
  const visibleRight=Math.min(rightWidth,available-(leftOpen?184:0));
  const visibleLeft=Math.min(leftWidth,available-(rightOpen?visibleRight+8:0));
  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#F6F5F1] dark:bg-[#0E1116]">
      {/* Top App Header */}
      <header className="h-11 shrink-0 px-3 flex items-center justify-between bg-white dark:bg-[#131720] border-b border-slate-200/90 dark:border-slate-800 select-none">
        <div className="flex items-center gap-2">
          {activeView === 'reader' && (
            <button
              onClick={() => setLeftOpen((v) => !v)}
              className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              title="折叠/展开左侧文献库"
            >
              {leftOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>
          )}
          <div className="flex items-center gap-2 mr-2">
            <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <BookOpenCheck className="w-3.5 h-3.5" />
            </div>
            <span className="font-bold text-sm tracking-tight text-slate-800 dark:text-slate-100">
              PaperStudio
            </span>
          </div>

          {/* Primary Workspace View Switcher */}
          <nav className="flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 text-xs">
            <button
              onClick={() => setActiveView('reader')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition ${
                activeView === 'reader'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>阅读</span>
            </button>
            <button
              onClick={() => setActiveView('graph')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition ${
                activeView === 'graph'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>知识图谱</span>
            </button>
            <button
              onClick={() => setActiveView('matrix')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition ${
                activeView === 'matrix'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>文献对比</span>
            </button>
            <button
              onClick={() => setActiveView('search')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition ${
                activeView === 'search'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>全库搜索</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-1">
          {activeView === 'reader' && (
            <button
              onClick={toggleFocusMode}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition ${
                isFocusMode
                  ? 'bg-indigo-600 text-white'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
              title="一键隐藏/恢复左右侧栏，沉浸式看双栏论文"
            >
              <Focus className="w-3.5 h-3.5" />
              <span>{isFocusMode ? '退出专注' : '专注阅读'}</span>
            </button>
          )}

          <button
            onClick={toggleFullscreen}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap"
            title="切换全屏窗口 (F11)"
          >
            {isFullscreen ? (
              <Minimize className="w-3.5 h-3.5" />
            ) : (
              <Maximize className="w-3.5 h-3.5" />
            )}
            <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
          </button>

          <button
            onClick={() => setDark((d) => !d)}
            className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            title="切换深浅主题"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>设置</span>
          </button>

          {activeView === 'reader' && (
            <button
              onClick={() => setRightOpen((v) => !v)}
              className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              title="折叠/展开右侧 AI 伴读与笔记"
            >
              {rightOpen ? (
                <PanelRightClose className="w-4 h-4" />
              ) : (
                <PanelRightOpen className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      </header>

      {/* Zotero-style Multi-Tab Paper Bar */}
      {openTabs.length > 0 && (
        <div className="h-9 shrink-0 px-2 pt-1.5 flex items-end gap-1 bg-[#ECEBE6] dark:bg-[#0D1016] border-b border-slate-200/90 dark:border-slate-800 overflow-x-auto select-none">
          {openTabs.map((tabItem) => {
            const active = activeView==='reader'&&tabItem.id === activePaper?.id;
            return (
              <div
                key={tabItem.id} onAuxClick={event=>{if(event.button===1)handleCloseTab(event,tabItem.id)}}
                onClick={() => handleSelectPaper(tabItem)}
                className={`group flex items-center gap-1.5 px-3 h-7 rounded-t-lg text-xs max-w-[220px] shrink-0 cursor-pointer transition border-t border-x ${
                  active
                    ? '-mb-px pb-px bg-white dark:bg-[#161B24] border-slate-200/90 dark:border-slate-700/90 text-indigo-700 dark:text-indigo-300 font-semibold shadow-[0_-1px_3px_rgba(15,23,42,0.04)]'
                    : 'bg-transparent border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                }`}
                title={tabItem.title}
              >
                <span className="truncate">{tabItem.title}</span>
                <button
                  onClick={(e) => handleCloseTab(e, tabItem.id)}
                  className="opacity-45 group-hover:opacity-100 hover:text-rose-500 shrink-0 rounded p-0.5 hover:bg-slate-200/70 dark:hover:bg-slate-700/70"
                  title="关闭标签页"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Content Area */}
      {activeView === 'graph' && <KnowledgeGraphView onOpenPaper={handleSelectPaper} />}

      {activeView === 'matrix' && (
        <ComparisonMatrixView
          papers={[...vaultPapers,...(zotero?.items||[])]}
          openTabs={openTabs}
          onOpenPaper={handleSelectPaper}
          onNotify={notify}
        />
      )}

      {activeView === 'search' && (
        <LibrarySearchView onOpenPaper={handleSelectPaper} onNotify={notify} />
      )}

      {activeView === 'reader' && (
        <main className="flex-1 flex min-h-0 overflow-hidden">
          {leftOpen && (
            <>
              <div style={{ width: visibleLeft }} className="shrink-0 h-full overflow-hidden">
                <LibrarySidebar
                  vaultPapers={vaultPapers}
                  zotero={zotero}
                  progress={progress}
                  activePaperId={activePaper?.id ?? null}
                  onSelectPaper={handleSelectPaper}
                  onRefresh={loadLibraries}
                  onCreateLocalPaper={handleSelectPaper}
                  onNotify={notify}
                />
              </div>
              <div
                onMouseDown={startResizeLeft}
                onDoubleClick={() => setLeftWidth(250)}
                title="拖拽调节文献库宽度（双击复位）"
                className="w-1 shrink-0 cursor-col-resize bg-slate-200/90 dark:bg-slate-800 hover:bg-indigo-500 active:bg-indigo-600 transition-colors"
              />
            </>
          )}

          {!activePaper?<Welcome
            open={handleSelectPaper}
            progress={progress}
            recent={recentIds.map(id=>[...vaultPapers,...zotero?.items||[]].find(item=>item.id===id)).filter(Boolean).slice(0,6) as PaperItem[]}
            onRemoveRecent={(id)=>{
              const next = recentIds.filter(x => x !== id);
              setRecentIds(next);
              localStorage.setItem('paper_studio_recent', JSON.stringify(next));
            }}
            onClearRecent={()=>{
              setRecentIds([]);
              localStorage.setItem('paper_studio_recent', JSON.stringify([]));
              notify('已清空最近阅读记录（未删除任何文件）');
            }}
          />:<DualPdfReader key={activePaper?.id} jump={jump} onLocation={(page,lang)=>{setSelectionPage(page);setLanguage(lang)}}
            paper={activePaper}
            currentPage={currentPage}
            onPageChange={setCurrentPage}
            onPaperUpdated={handlePaperUpdated}
            selectedText={selectedText}
            onSelectText={setSelectedText}
            snipImage={snipImage}
            onSnipImageChange={setSnipImage}
            onQuickAiAction={(preset, text) => {
              setRightOpen(true);
              setPendingAiTrigger({ preset, text, ts: Date.now() });
            }}
            onAppendNote={(snippet) => {
              setRightOpen(true);
              if(activePaper)notebook(activePaper.id).append(snippet);
                setPendingNoteAppend({snippet:'',ts:Date.now()});
            }}
            onSendToAntigravity={handleSendToAntigravity}
            onNotify={notify}
          />}
          {activePaper&&rightOpen && (
            <>
              <div
                onMouseDown={startResizeRight}
                onDoubleClick={() => setRightWidth(350)}
                title="拖拽调节 AI/笔记栏宽度（双击复位）"
                className="w-1 shrink-0 cursor-col-resize bg-slate-200/90 dark:bg-slate-800 hover:bg-indigo-500 active:bg-indigo-600 transition-colors"
              />
              <div style={{ width: visibleRight }} className="shrink-0 h-full overflow-hidden">
                <RightWorkbench key={activePaper?.id} language={language} jump={jump} onConsumed={()=>{setPendingAiTrigger(null);setPendingNoteAppend(null)}}
                  paper={activePaper}
                  currentPage={selectionPage??currentPage}
                  selectedText={selectedText}
                  snipImage={snipImage}
                  onClearSelection={() => {
                  setSelectionPage(null);
                    setSelectedText('');
                    setSnipImage(null);
                  }}
                  pendingAiTrigger={pendingAiTrigger}
                  pendingNoteAppend={pendingNoteAppend}
                  onStatusChanged={handleStatusChanged}
                  onPaperMetaUpdated={handlePaperUpdated}
                  onNotify={notify}
                />
              </div>
            </>
          )}
        </main>
      )}

      <ImportCenter open={handleSelectPaper} refresh={loadLibraries} papers={vaultPapers} connected={()=>{setLeftOpen(true);setActiveView('reader')}}/>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        papers={[...vaultPapers, ...(zotero?.items || [])]}
        onOpenPaper={handleSelectPaper}
        commands={([
          { id: 'open-pdf', label: '打开本地 PDF', keywords: 'import open pdf 导入', shortcut: 'Ctrl+O', run: () => requestImport('pdf') },
          { id: 'import-folder', label: '导入 PDF 文件夹', keywords: 'folder batch 文件夹', run: () => requestImport('folder') },
          { id: 'arxiv', label: '搜索并下载 arXiv 论文', keywords: 'arxiv search download', run: () => requestImport('arxiv') },
          { id: 'view-reader', label: '切换到阅读工作区', keywords: 'read pdf 双栏', run: () => setActiveView('reader') },
          { id: 'view-graph', label: '打开知识图谱', keywords: 'graph network 图谱', run: () => setActiveView('graph') },
          { id: 'view-matrix', label: '打开文献对比矩阵', keywords: 'matrix compare 对比', run: () => setActiveView('matrix') },
          { id: 'view-search', label: '全库搜索与跨论文问答', keywords: 'search rag 全库', shortcut: 'Ctrl+Shift+F', run: () => setActiveView('search') },
          { id: 'focus', label: isFocusMode ? '退出专注阅读' : '开启专注阅读', keywords: 'focus zen 专注', shortcut: 'F', disabledReason: activeView !== 'reader' ? '仅在阅读页可用' : undefined, run: toggleFocusMode },
          { id: 'fullscreen', label: isFullscreen ? '退出全屏' : '切换窗口全屏', keywords: 'fullscreen 全屏', shortcut: 'F11', run: () => void toggleFullscreen() },
          { id: 'theme', label: dark ? '切换到浅色主题' : '切换到深色主题', keywords: 'theme dark light 主题', run: () => setDark((d) => !d) },
          { id: 'bookmark', label: '将当前页加入书签', keywords: 'bookmark 书签', disabledReason: !activePaper ? '请先打开一篇论文' : undefined, run: () => window.dispatchEvent(new Event('add-pdf-bookmark')) },
          { id: 'settings', label: '打开设置', keywords: 'settings config 设置', run: () => setSettingsOpen(true) },
        ]) as CommandAction[]}
      />
      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => {
          window.dispatchEvent(new Event('settings-saved'));notify('设置已保存！');
          loadLibraries();
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-slate-900/95 text-white text-xs shadow-xl border border-slate-700 max-w-[85vw] break-words pointer-events-none">
          {toast}
        </div>
      )}
    </div>
  );
}

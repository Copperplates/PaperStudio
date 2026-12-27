import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Columns2,
  Copy,
  Crop,
  Download,
  FileUp,
  Highlighter,
  Image as ImageIcon,
  Languages,
  Link2,
  Link2Off,
  ListTree,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  MousePointer2,
  Quote,
  Search,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../api';
import { formatCitation } from '../utils/citations';
import type {
  BookmarkItem,
  PaperItem,
  PdfHighlight,
  PdfSearchMatch,
  PdfTocItem,
  TranslationStatus,
} from '../types';
import {useStored} from '../useNotebook';
import type {LibrarySearchHit} from '../types';
import { PdfPane,visiblePosition,positionPage, type SnipResult, type TextSelectionInfo } from './PdfPane';

interface DualPdfReaderProps {
  jump:LibrarySearchHit|null;
  onLocation:(page:number|null,lang:'en'|'zh')=>void;
  paper: PaperItem | null;
  currentPage: number;
  onPageChange: (page: number) => void;
  onPaperUpdated: (updates: Partial<PaperItem>) => void;
  selectedText: string;
  onSelectText: (text: string) => void;
  snipImage: string | null;
  onSnipImageChange: (img: string | null) => void;
  onQuickAiAction: (preset: string, text: string) => void;
  onAppendNote: (snippet: string) => void;
  onSendToAntigravity: (text: string, imageBase64?: string | null) => void;
  onNotify: (msg: string) => void;
}

export const DualPdfReader: React.FC<DualPdfReaderProps> = ({
  paper,
  currentPage,
  onPageChange,
  onPaperUpdated,
  selectedText,
  onSelectText,
  snipImage,
  onSnipImageChange,
  onQuickAiAction,
  onAppendNote,
  onSendToAntigravity,
  onNotify,jump,onLocation,
}) => {
  const key='reader:'+paper?.id;
  const [side,setSide]=useStored<'left'|'right'>(key+':side','left');
  const [offset,setOffset]=useStored(key+':offset',0);
  const [otherScale,setOtherScale]=useStored(key+':zoomR',1);
  const [otherFit,setOtherFit]=useStored(key+':fitR',true);
  const [rightCount,setRightCount]=useState(0);
  const [leftCount,setLeftCount]=useState(0);
  const [menu,setMenu]=useState(false);
  const [preview,setPreview]=useState('');
  const [anchor,setAnchor]=useState<DOMRect|null>(null);
  const [jumpHighlight,setJumpHighlight]=useState('');
  useEffect(()=>{
    if(!jump?.page)return;
    const match=jump.snippet.replace(/…/g,'').trim();
    setJumpHighlight(match);
    const timer=setTimeout(()=>setJumpHighlight(''),6500);
    return ()=>clearTimeout(timer);
  },[jump]);
  const [hasText,setHasText]=useState(false);
  const [activeSelection,setActiveSelection]=useState(1);
  const [rightDisplay,setRightDisplay]=useState(1);
  const readerRef=useRef<HTMLDivElement>(null);
  const floating=useRef<HTMLDivElement>(null);
  const [floatingPos,setFloatingPos]=useState({left:0,top:0});
  const [fitWidth, setFitWidth] = useStored(key+":fit",true);
  const [scale, setScale] = useStored(key+":zoom",1);
  const [displayScale, setDisplayScale] = useState(1.0);
  const [toolMode, setToolMode] = useState<'select' | 'snip'>('select');
  const [syncLock,setSyncLock]=useStored(key+":lock",true);
  const [viewMode, setViewMode] = useStored<'dual'|'en'|'zh'>(key+':mode','dual');
  const [splitRatio, setSplitRatio] = useStored("reader:split",50); // percentage for left pane in dual mode
  const activeRight=viewMode==='zh'||(viewMode==='dual'&&side==='right'&&!!paper?.zh_pdf);
  const pageCount=activeRight?rightCount:leftCount;
  const showingFit=activeRight&&!syncLock?otherFit:fitWidth;
  const showingScale=activeRight?(showingFit?rightDisplay:syncLock?scale:otherScale):fitWidth?displayScale:scale;
  const [tocOpen, setTocOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'toc' | 'annotations' | 'bookmarks' | 'search'>('toc');
  const [hlColorFilter, setHlColorFilter] = useState<'ALL' | 'yellow' | 'green' | 'red' | 'blue'>('ALL');
  const [lastColor, setLastColor] = useState<'yellow' | 'green' | 'red' | 'blue'>('yellow');
  const [deletedHl, setDeletedHl] = useState<PdfHighlight | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [deletedBm, setDeletedBm] = useState<BookmarkItem | null>(null);
  const [ocrStatus, setOcrStatus] = useState<{ has_text: boolean; ocr_available: boolean; cached?: { text: string; weak?: boolean; message?: string } | null } | null>(null);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [focusedHlId, setFocusedHlId] = useState<string | null>(null);
  const [matchIndex, setMatchIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [tocItems, setTocItems] = useState<PdfTocItem[]>([]);
  const [searchQuery,setSearchQuery]=useStored(key+":search","");
  const [searchMatches,setSearchMatches]=useStored<PdfSearchMatch[]>(key+":hits",[]);
  const [highlights, setHighlights] = useState<PdfHighlight[]>([]);
  const [selectionInfo, setSelectionInfo] = useState<TextSelectionInfo | null>(null);
  const [pollSequence,setPollSequence]=useState(0);
  const [zhVersion, setZhVersion] = useState(1);
  const [downloading, setDownloading] = useState(false);
  const [transStatus, setTransStatus] = useState<TranslationStatus>({
    status: 'idle',
    current_page: 0,
    total_pages: 0,
    message: '',
    engine: '',
  });

  const dualContainerRef = useRef<HTMLDivElement>(null);
  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const syncingFromRef = useRef<'left' | 'right' | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const enInputRef = useRef<HTMLInputElement>(null);
  const zhInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setHighlights([]);
    setBookmarks([]);
    setDeletedBm(null);
    setOcrStatus(null);
    setSelectionInfo(null);
    if (!paper) return;
    api
      .listHighlights(paper.id)
      .then((r) => setHighlights(r.items || []))
      .catch(() => setHighlights([]));
    api
      .listBookmarks(paper.id)
      .then((r) => setBookmarks(r.items || []))
      .catch(() => setBookmarks([]));
  }, [paper?.id]);

  // P2-03 Track reading progress quietly (never auto-marks done) + P2-10 Check scanned page OCR
  useEffect(() => {
    if (!paper) return;
    const t = window.setTimeout(() => {
      api.updateProgress(paper.id, currentPage, pageCount || 0).catch(() => {});
      const targetPath = activeRight ? paper.zh_pdf : paper.en_pdf;
      if (targetPath) {
        api.checkOcr(targetPath, currentPage).then(setOcrStatus).catch(() => setOcrStatus(null));
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [paper?.id, currentPage, pageCount, activeRight, paper?.en_pdf, paper?.zh_pdf]);

  // Listen for Ctrl+K bookmark trigger
  useEffect(() => {
    const onAddBm = () => {
      void handleAddBookmark();
    };
    window.addEventListener('add-pdf-bookmark', onAddBm);
    return () => window.removeEventListener('add-pdf-bookmark', onAddBm);
  });

  // Ctrl+F shortcut & P1-12 Reader shortcuts + jump-pdf-page from notes
  useEffect(() => {
    const onJumpPage = (e: Event) => {
      const p = Number((e as CustomEvent<number>).detail);
      if (p >= 1) jumpToPage(p);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('[role=dialog]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setDrawerTab('search');
        setTocOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        if (activeRight && !syncLock) setOtherFit(true);
        else setFitWidth(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && (selectedText || snipImage)) {
        e.preventDefault();
        onQuickAiAction('explain', selectedText);
        return;
      }
      const editing = (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]');
      if (editing || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'v') {
        clearSelection();
        setToolMode('select');
      } else if (k === 's') {
        clearSelection();
        setToolMode('snip');
      } else if (k === 'h' && selectionInfo && selectionInfo.rects.length > 0) {
        e.preventDefault();
        void handleAddHighlight(lastColor);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('jump-pdf-page', onJumpPage);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('jump-pdf-page', onJumpPage);
    };
  });

  useEffect(() => {
    setTocItems([]);
    if (!paper?.en_pdf) return;
    api
      .getPdfToc(paper.en_pdf)
      .then((r) => setTocItems(r.items || []))
      .catch(() => setTocItems([]));
  }, [paper?.en_pdf]);

  useEffect(() => {
    if (!paper) return;
    let active = true;
    let timer: number | null = null;

    const poll = async () => {
      try {
        const st = await api.getTranslateStatus(paper.id);
        if (!active) return;
        setTransStatus(st);
        if(st.status==='done' && st.output_path && (pollSequence>0||st.output_path!==paper.zh_pdf)) {
          setZhVersion(value=>value+1);
          onPaperUpdated({ zh_pdf: st.output_path, has_zh_pdf: true });
          onNotify('中文对照版 PDF 已生成并自动加载！');
        }
        if (st.status === 'running') {
          timer = window.setTimeout(poll, 1500);
        }
      } catch {
        if(active)timer=window.setTimeout(poll,3000);
      }
    };
    poll();

    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [paper?.id,pollSequence]);

  const activeRef=activeRight?rightScrollRef:leftScrollRef;
  const pendingJump=useRef(jump);
  const savePosition=(source:'left'|'right',element:HTMLDivElement)=>{
    const position=visiblePosition(element);
    localStorage.setItem(key+':'+source,JSON.stringify(position));
    return position;
  };
  const restore=(source:'left'|'right')=>{
    const element=(source==='left'?leftScrollRef:rightScrollRef).current;
    if(!element)return;
    const target=pendingJump.current;
    const own=target?.source.endsWith('zh')?'right':'left';
    if(target?.page&&(own===source||syncLock)){
      positionPage(element,target.page+(own===source?0:source==='right'?offset:-offset));
      if(own===source){onPageChange(target.page);setSide(source)}
    }else{
      const previous=JSON.parse(localStorage.getItem(key+':'+source)||'{"page":1,"fraction":0}');
      positionPage(element,previous.page,previous.fraction);
      if(source===(activeRight?'right':'left'))onPageChange(previous.page);
    }
  };
  useEffect(()=>{
    pendingJump.current=jump;
    if(!jump?.page)return;
    setViewMode('dual');
    restore('left');restore('right');
    const timer=setTimeout(()=>{pendingJump.current=null},1500);
    return ()=>clearTimeout(timer);
  },[jump]);
  const handleSyncScroll=(source:'left'|'right')=>{
    const element=(source==='left'?leftScrollRef:rightScrollRef).current;
    if(!element)return;
    const position=savePosition(source,element);
    if(syncingFromRef.current&&syncingFromRef.current!==source)return;
    setSide(source);onPageChange(position.page);
    if(!selectedText&&!snipImage)onLocation(null,source==='left'?'en':'zh');
    if(!syncLock)return;
    syncingFromRef.current=source;
    positionPage((source==='left'?rightScrollRef:leftScrollRef).current,position.page+(source==='left'?offset:-offset),position.fraction);
    if(syncTimerRef.current)clearTimeout(syncTimerRef.current);
    syncTimerRef.current=window.setTimeout(()=>{syncingFromRef.current=null},70);
  };
  useEffect(()=>{if(syncLock)handleSyncScroll(activeRight?'right':'left')},[syncLock,offset]);
  React.useLayoutEffect(()=>{
    if(!anchor||!floating.current||!readerRef.current)return;
    const rect=readerRef.current.getBoundingClientRect();
    const width=floating.current.offsetWidth,height=floating.current.offsetHeight;
    const above=anchor.top-rect.top-height-8;
    setFloatingPos({left:Math.max(5,Math.min(rect.width-width-5,anchor.left-rect.left+(anchor.width-width)/2)),top:above>45?above:Math.min(rect.height-height-5,anchor.bottom-rect.top+8)});
  },[anchor,snipImage,selectedText]);
  useEffect(()=>{
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){clearSelection();setMenu(false);setTocOpen(false);setPreview('')}};
    const dismiss=(event:PointerEvent)=>{
      const element=event.target as HTMLElement;
      if(!element.closest('.reader-menu,.reader-tools'))setMenu(false);
      if(element.closest('.pdf-page-wrapper')&&!floating.current?.contains(element))clearSelection();
    };
    window.addEventListener('keydown',escape);
    window.addEventListener('pointerdown',dismiss);
    return ()=>{window.removeEventListener('keydown',escape);window.removeEventListener('pointerdown',dismiss)};
  });

  const startInnerSplitDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = dualContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pct = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      setSplitRatio(Math.max(25, Math.min(75, pct)));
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

  const jumpToPage=(page:number)=>{
    const target=Math.max(1,Math.min(pageCount||1,Math.round(page)));
    positionPage(activeRef.current,target);
    onPageChange(target);
    if(syncLock)positionPage((activeRight?leftScrollRef:rightScrollRef).current,target+(activeRight?-offset:offset));
  };

  const handleUpload = async (lang: 'en' | 'zh', file: File) => {
    if (!paper) return;
    try {
      const res = await api.uploadPdf(paper.id, lang, file);
      onPaperUpdated({
        en_pdf: res.en_pdf ?? paper.en_pdf,
        zh_pdf: res.zh_pdf ?? paper.zh_pdf,
        has_en_pdf: Boolean(res.en_pdf ?? paper.en_pdf),
        has_zh_pdf: Boolean(res.zh_pdf ?? paper.zh_pdf),
      });
      onNotify(lang === 'en' ? '英文原版 PDF 已加载' : '中文对照版 PDF 已加载');
    } catch (e: unknown) {
      onNotify(`上传失败: ${(e as Error).message}`);
    }
  };

  const handlePickPdf = async (lang: 'en' | 'zh') => {
    if (!paper) return;
    if (window.pywebview?.api?.pick_pdf) {
      try {
        const pickedPath = await window.pywebview.api.pick_pdf(
          lang === 'en' ? '选择英文原版 PDF' : '选择中文翻译版 PDF',
        );
        if (!pickedPath) return;
        const res = await api.bindPdf(paper.id, lang, pickedPath);
        onPaperUpdated({
          en_pdf: res.en_pdf ?? paper.en_pdf,
          zh_pdf: res.zh_pdf ?? paper.zh_pdf,
          has_en_pdf: Boolean(res.en_pdf ?? paper.en_pdf),
          has_zh_pdf: Boolean(res.zh_pdf ?? paper.zh_pdf),
        });
        onNotify(lang === 'en' ? '已绑定本地英文原版 PDF！' : '已绑定本地中文对照版 PDF！');
      } catch (e: unknown) {
        onNotify(`绑定失败: ${(e as Error).message}`);
      }
      return;
    }
    if (lang === 'en') enInputRef.current?.click();
    else zhInputRef.current?.click();
  };

  const handleDownloadArxiv = async () => {
    if (!paper) return;
    setDownloading(true);
    try {
      const res = await api.downloadArxiv(paper.id, paper.url || '', paper.title);
      onPaperUpdated({ en_pdf: res.en_pdf, has_en_pdf: true });
      onNotify('arXiv 英文原版 PDF 下载成功！');
    } catch (e: unknown) {
      onNotify(`下载失败: ${(e as Error).message}`);
    } finally {
      setDownloading(false);
    }
  };

  const handleStartTranslate = async (startPage?: number, endPage?: number) => {
    if (!paper || !paper.en_pdf) {
      onNotify('请先加载英文原版 PDF');
      return;
    }
    try {
      setMenu(false);
      const st = await api.startTranslate(paper.id, paper.en_pdf, startPage, endPage);
      setTransStatus(st);
      setPollSequence(value=>value+1);
    } catch (e: unknown) {
      onNotify(`启动翻译失败: ${(e as Error).message}`);
    }
  };

  const handleAddHighlight = async (color: 'yellow' | 'green' | 'red' | 'blue') => {
    if (!paper || !selectionInfo || selectionInfo.rects.length === 0) {
      onNotify('请先在选字模式下划选文字再打高亮');
      return;
    }
    setLastColor(color);
    try {
      const res = await api.addHighlight({
        paper_id: paper.id,
        lang: selectionInfo.lang,
        page: selectionInfo.page,
        color,
        text: selectionInfo.text,
        rects: selectionInfo.rects,
      });
      setHighlights((prev) => [...prev, res.item]);
      clearSelection();
      onNotify('高亮已自动保存');
    } catch (e: unknown) {
      onNotify(`高亮失败: ${(e as Error).message}`);
    }
  };

  const handleFocusHighlight = (hlId: string) => {
    setFocusedHlId(hlId);
    setDrawerTab('annotations');
    setTocOpen(true);
  };

  const handleDeleteHighlight = async (hlId: string) => {
    if (!paper) return;
    const target = highlights.find((h) => h.id === hlId) || null;
    try {
      const res = await api.deleteHighlight(paper.id, hlId);
      setHighlights(res.items);
      if (target) setDeletedHl(target);
      onNotify('已删除批注，可在批注栏点击撤销恢复');
    } catch {}
  };

  const handleUndoDeleteHighlight = async () => {
    if (!paper || !deletedHl) return;
    try {
      const res = await api.addHighlight({
        paper_id: paper.id,
        lang: deletedHl.lang,
        page: deletedHl.page,
        color: deletedHl.color,
        text: deletedHl.text,
        rects: deletedHl.rects,
        note: deletedHl.note || '',
      });
      setHighlights((prev) => [...prev, res.item]);
      setDeletedHl(null);
      onNotify('已恢复刚才删除的批注');
    } catch {}
  };

  const handleUpdateHighlightNote = async (hlId: string, note: string) => {
    if (!paper) return;
    try {
      const res = await api.updateHighlightNote(paper.id, hlId, note);
      setHighlights(res.items);
    } catch {}
  };

  const handleAddBookmark = async () => {
    if (!paper) return;
    try {
      const lang: 'en' | 'zh' = activeRight ? 'zh' : 'en';
      const res = await api.addBookmark(paper.id, currentPage, lang, `第 ${currentPage} 页书签`);
      setBookmarks((prev) => [...prev, res.item].sort((a, b) => a.page - b.page));
      onNotify(`已添加第 ${currentPage} 页书签`);
    } catch (e: unknown) {
      onNotify(`添加书签失败: ${(e as Error).message}`);
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    if (!paper) return;
    const target = bookmarks.find((b) => b.id === id) || null;
    try {
      const res = await api.deleteBookmark(paper.id, id);
      setBookmarks(res.items);
      if (target) setDeletedBm(target);
      onNotify('已删除书签，可在书签栏撤销');
    } catch {}
  };

  const handleUndoDeleteBookmark = async () => {
    if (!paper || !deletedBm) return;
    try {
      const res = await api.addBookmark(paper.id, deletedBm.page, deletedBm.lang, deletedBm.note);
      setBookmarks((prev) => [...prev, res.item].sort((a, b) => a.page - b.page));
      setDeletedBm(null);
      onNotify('已恢复书签');
    } catch {}
  };

  const handleRunOcr = async () => {
    const targetPath = activeRight ? paper?.zh_pdf : paper?.en_pdf;
    if (!targetPath || ocrRunning) return;
    setOcrRunning(true);
    try {
      const res = await api.runOcr(targetPath, currentPage);
      setOcrStatus({ has_text: false, ocr_available: res.available, cached: res });
      onNotify(res.message);
    } catch (e: unknown) {
      onNotify(`离线 OCR 失败: ${(e as Error).message}`);
    } finally {
      setOcrRunning(false);
    }
  };

  const handleExportAnnotationsToNote = () => {
    const filtered = highlights.filter((h) => hlColorFilter === 'ALL' || h.color === hlColorFilter);
    if (filtered.length === 0) {
      onNotify('当前筛选条件下没有可导出的批注');
      return;
    }
    const colorNames: Record<string, string> = {
      yellow: '重点',
      green: '可借鉴',
      red: '质疑',
      blue: '公式/定义',
    };
    const sorted = [...filtered].sort((a, b) => a.page - b.page);
    const lines = ['### 批注高亮汇总', ''];
    for (const h of sorted) {
      lines.push(`- **[p.${h.page}]** [${colorNames[h.color] || h.color}]：> ${h.text}`);
      if (h.note?.trim()) {
        lines.push(`  - 批注：${h.note.trim()}`);
      }
    }
    onAppendNote(lines.join('\n'));
  };

  const handleCopyCitation=async(style:string)=>{
    if(!paper)return;
    try{setPreview(await formatCitation(paper,style));setMenu(false)}
    catch{onNotify('引用生成失败，请检查引用依赖和文献信息')}
  };

  const handlePdfSearch = async () => {
    const path=activeRight?paper?.zh_pdf:paper?.en_pdf;
    if(!path||!searchQuery.trim())return;
    try {
      const res = await api.searchInPdf(path, searchQuery.trim());
      const matches = res.matches || [];
      setSearchMatches(matches);
      setMatchIndex(0);
      if (matches.length > 0) {
        jumpToPage(matches[0].page);
      } else {
        onNotify('当前 PDF 未找到匹配关键词');
      }
    } catch (e: unknown) {
      onNotify(`搜索失败: ${(e as Error).message}`);
    }
  };

  const cycleSearchMatch = (delta: number) => {
    if (searchMatches.length === 0) return;
    const next = (matchIndex + delta + searchMatches.length) % searchMatches.length;
    setMatchIndex(next);
    jumpToPage(searchMatches[next].page);
  };

  const handleAreaSnipped = useCallback(
    (snip: SnipResult) => {
      setSelectionInfo(null);setAnchor(snip.bounds);setHasText(!!snip.text);
      setActiveSelection(snip.pageNumber);onLocation(snip.pageNumber,snip.lang);
      onSnipImageChange(snip.imageDataUrl);
      onSelectText(snip.text || `[第 ${snip.pageNumber} 页框选区域]`);

    },
    [onNotify, onSelectText, onSnipImageChange],
  );

  const handleCopyText = async () => {
    if (!selectedText) return;
    try {
      await navigator.clipboard.writeText(selectedText);
      onNotify('已复制选中文字到剪贴板！');
    } catch {
      onNotify('复制失败，请按 Ctrl+C 复制');
    }
  };

  const handleCopyImage = async () => {
    if (!snipImage) return;
    try {
      const res = await fetch(snipImage);
      const blob = await res.blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      onNotify('已复制框选区域截图到剪贴板！');
    } catch {
      onNotify('当前环境不支持直接复制图片，可点击“发给 Antigravity”自动保存高清图');
    }
  };

  const clearSelection = () => {
    setAnchor(null);onLocation(null,activeRight?"zh":"en");onSelectText('');
    onSnipImageChange(null);
    setSelectionInfo(null);
    window.getSelection()?.removeAllRanges();
  };

  const adjustManualZoom=(delta:number)=>{
    const next=Math.max(0.15,Math.min(3,showingScale+delta));
    if(activeRight&&!syncLock){setOtherScale(next);setOtherFit(false)}
    else {setScale(next);setFitWidth(false)}
  };

  if (!paper) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-[#F3F2EE] dark:bg-[#11141B] text-slate-500 px-8 text-center">
        <BookOpen className="w-12 h-12 text-indigo-400/70 mb-4" />
        <h2 className="text-lg font-semibold text-slate-700 dark:text-slate-200 mb-2">
          选择一篇论文开始双栏精读
        </h2>
        <p className="text-sm max-w-md leading-relaxed">
          从左侧 <strong>文献库</strong> 或 <strong>Zotero 本地库</strong> 选择论文，支持自由拖拽分栏、自适应宽度、双栏同步滚动、框选公式截图与 AI 伴读。
        </p>
      </div>
    );
  }

  return (
    <div ref={readerRef} className="reader flex-1 flex flex-col min-w-0 h-full bg-[#E6E4DD] dark:bg-[#141820] relative">
      {/* Hidden file inputs (browser fallback) */}
      <input
        ref={enInputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUpload('en', f);
          e.target.value = '';
        }}
      />
      <input
        ref={zhInputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUpload('zh', f);
          e.target.value = '';
        }}
      />

      <div className="reader-tools">
        <div className="reader-tools-group">
          <div className="reader-segment" role="group" aria-label="交互模式">
            <button aria-pressed={toolMode==='select'} title="选字 (V)" onClick={()=>{clearSelection();setToolMode('select')}}><MousePointer2/><span>选字</span></button>
            <button aria-pressed={toolMode==='snip'} title="框选范围 (S)" onClick={()=>{clearSelection();setToolMode('snip')}}><Crop/><span>框选</span></button>
          </div>
          <i className="reader-divider" aria-hidden="true" />
          <button aria-pressed={tocOpen&&drawerTab!=='search'} title="目录和批注" onClick={()=>{if(tocOpen&&drawerTab!=='search')setTocOpen(false);else{setDrawerTab('toc');setTocOpen(true)}}}><ListTree/><span>目录</span></button>
          <button aria-pressed={tocOpen&&drawerTab==='search'} title="查找 (Ctrl+F)" onClick={()=>{if(tocOpen&&drawerTab==='search')setTocOpen(false);else{setDrawerTab('search');setTocOpen(true);requestAnimationFrame(()=>{searchInputRef.current?.focus();searchInputRef.current?.select()})}}}><Search/><span>查找</span></button>
        </div>

        <div className="reader-tools-group">
          <div className="reader-stepper" role="group" aria-label="页码导航">
            <button title="上一页" onClick={()=>jumpToPage(currentPage-1)}>‹</button>
            <input aria-label="跳至页码" className="reader-page-input" key={currentPage} defaultValue={currentPage} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}} onBlur={event=>jumpToPage(Number(event.target.value)||1)}/>
            <small className="reader-page-total">/ {pageCount||'–'}</small>
            <button title="下一页" onClick={()=>jumpToPage(currentPage+1)}>›</button>
          </div>
          <i className="reader-divider" aria-hidden="true" />
          <div className="reader-stepper" role="group" aria-label="缩放控制">
            <button title="缩小" onClick={()=>adjustManualZoom(-.1)}><ZoomOut/></button>
            <button className="reader-zoom-label" title="恢复适宽 (Ctrl+0)" aria-pressed={showingFit} onClick={()=>activeRight&&!syncLock?setOtherFit(true):setFitWidth(true)}>{showingFit?'适宽':Math.round(showingScale*100)+'%'}</button>
            <button title="放大" onClick={()=>adjustManualZoom(.1)}><ZoomIn/></button>
          </div>
        </div>

        <div className="reader-tools-group">
          <button title="同步滚动" aria-pressed={syncLock} onClick={()=>{setOtherFit(fitWidth);setOtherScale(scale);setSyncLock(!syncLock)}}>{syncLock?<Link2/>:<Link2Off/>}<span>{syncLock?'同步':'独立'}</span></button>
          <select aria-label="显示原文或译文" value={viewMode} className="reader-view-select" onChange={event=>{const mode=event.target.value as typeof viewMode;setViewMode(mode);setSide(mode==='zh'?'right':'left');onLocation(null,mode==='zh'?'zh':'en')}}>
            <option value="dual">双栏</option><option value="en">原文</option><option value="zh">译文</option>
          </select>
          <button title="添加当前页书签" onClick={handleAddBookmark}><Bookmark/><span>书签</span></button>
          <button title="引用和更多" aria-pressed={menu} onClick={()=>setMenu(!menu)}>•••</button>
        </div>
      </div>
      {ocrStatus && !ocrStatus.has_text && (
        <div className="px-3 py-1.5 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-900 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
          <span className="truncate">
            {ocrStatus.cached?.text
              ? `已缓存本页离线 OCR（${ocrStatus.cached.weak ? '弱识别，建议核对原图' : '已就绪'}）`
              : '检测到当前页缺少可选文字层（可能是扫描件），可使用「框选」或离线 OCR 识别（不上传原文）'}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {ocrStatus.cached?.text ? (
              <button
                onClick={() => {
                  onSelectText(ocrStatus.cached!.text);
                  onNotify('已加载本页 OCR 文本到选区，可直接复制或问 AI');
                }}
                className="px-2 py-0.5 rounded bg-amber-600 text-white font-medium"
              >
                使用识别文字
              </button>
            ) : (
              <button
                disabled={ocrRunning}
                onClick={handleRunOcr}
                className="px-2 py-0.5 rounded bg-amber-600 text-white font-medium disabled:opacity-50"
              >
                {ocrRunning ? '识别中...' : '离线 OCR 本页'}
              </button>
            )}
          </div>
        </div>
      )}
      {menu&&<div className="reader-menu absolute top-11 right-2 z-40 rounded-xl shadow-xl p-3 bg-white dark:bg-slate-800 text-xs w-60 max-h-[85%] overflow-auto">
        <strong>生成引用</strong>
        {Object.entries({gbt7714:'GB/T 7714',apa:'APA',ieee:'IEEE',bibtex:'BibTeX'}).map(([style,label])=><button key={style} onClick={()=>handleCopyCitation(style)}>{label}</button>)}
        <hr/><button onClick={()=>handlePickPdf('en')}>替换原文</button><button onClick={()=>handlePickPdf('zh')}>替换译文</button>
        {transStatus.status==='error'&&<p className="text-rose-500">{transStatus.message}</p>}
        {transStatus.original_translation&&<button onClick={async()=>{const path=transStatus.original_translation!;await api.bindPdf(paper.id,'zh',path);onPaperUpdated({zh_pdf:path});setMenu(false)}}>恢复导入的译文</button>}
        <label>译文页码偏移 <input className="w-14 dark:bg-slate-700" type="number" value={offset} onChange={event=>setOffset(Number(event.target.value))}/></label>
        <hr/><p className="py-2">翻译会发送对应原文给配置的服务</p>
        <button onClick={()=>handleStartTranslate(currentPage,currentPage)}>翻译本页</button>
        <button onClick={()=>handleStartTranslate(currentPage,currentPage+2)}>从当前页翻译 3 页</button>
        <button onClick={()=>handleStartTranslate()}>翻译整篇</button>
        {Object.entries(transStatus.page_states||{}).map(([number,state])=><button key={number} disabled={state!=='error'} onClick={()=>handleStartTranslate(+number,+number)}>第 {number} 页 · {state==='error'?'重试':state==='done'?'已完成':'翻译中'}</button>)}
      </div>}
      {preview&&<div className="absolute inset-0 z-40 grid place-items-center bg-black/20" onClick={()=>setPreview('')}><div className="w-[85%] rounded-xl p-4 bg-white dark:bg-slate-800 space-y-3 text-sm" onClick={event=>event.stopPropagation()}>
        <strong>引用预览</strong><p>{(!paper.date||!paper.authors||!paper.kind||!paper.venue)&&'资料不全，请在「信息」核对年份、作者、文献类型和出处。'} <button className="text-indigo-500" onClick={()=>{setPreview('');window.dispatchEvent(new Event('paper-info'))}}>补全文献信息</button></p>
        <pre className="whitespace-pre-wrap break-all max-h-52 overflow-auto">{preview}</pre>
        <button className="mr-4 text-indigo-500" onClick={async()=>{await navigator.clipboard.writeText(preview);setPreview('');onNotify('已复制引用')}}>复制引用</button><button onClick={()=>setPreview('')}>关闭</button>
      </div></div>}
      {(selectedText||snipImage)&&anchor&&<div ref={floating} style={floatingPos} className="reader-actions">
        {hasText&&<button title="复制文字" onClick={handleCopyText}><Copy/><span>复制</span></button>}
        {selectionInfo&&(['yellow','green','red','blue'] as const).map((color,index)=><button key={color} title={['黄色高亮','绿色高亮','红色高亮','蓝色高亮'][index]} onClick={()=>handleAddHighlight(color)}><i className="w-3 h-3 rounded-full" style={{background:['#facc15','#34d399','#fb7185','#60a5fa'][index]}}/></button>)}
        {snipImage&&<button title="复制截图" onClick={handleCopyImage}><ImageIcon/><span>复制截图</span></button>}
        <button title="问 AI" className="bg-indigo-600" onClick={()=>onQuickAiAction('explain',selectedText)}><Sparkles/><span>问 AI</span></button>
        {hasText&&<button title="精翻" onClick={()=>onQuickAiAction('translate',selectedText)}><Languages/></button>}
        {hasText&&<button title="摘录笔记" onClick={()=>{onAppendNote('> '+selectedText+'（第 '+activeSelection+' 页）');clearSelection()}}><StickyNote/><span>摘录笔记</span></button>}
        <button title="准备 Antigravity 提问" onClick={()=>onSendToAntigravity(selectedText,snipImage)}><Send/></button>
        <button title="取消" onClick={clearSelection}><X/></button>
      </div>}

      {/* Dual Pane Body with Optional TOC Drawer + Draggable Middle Splitter */}
      <div ref={dualContainerRef} className="flex-1 flex min-h-0 relative">
        {tocOpen && (
          <div className="absolute left-0 shadow-xl w-64 shrink-0 h-full bg-[#FAF9F6] dark:bg-[#131720] border-r border-slate-200 dark:border-slate-800 flex flex-col z-20">
            <div className="p-1.5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 text-xs gap-1">
              <div className="flex items-center gap-1 flex-1">
                <button
                  onClick={() => setDrawerTab('toc')}
                  className={`flex-1 py-1 rounded font-medium ${
                    drawerTab === 'toc'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60'
                  }`}
                >
                  目录
                </button>
                <button
                  onClick={() => setDrawerTab('annotations')}
                  className={`flex-1 py-1 rounded font-medium ${
                    drawerTab === 'annotations'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60'
                  }`}
                >
                  批注 {highlights.length > 0 ? highlights.length : ''}
                </button>
                <button
                  onClick={() => setDrawerTab('bookmarks')}
                  className={`flex-1 py-1 rounded font-medium ${
                    drawerTab === 'bookmarks'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60'
                  }`}
                >
                  书签 {bookmarks.length > 0 ? bookmarks.length : ''}
                </button>
                <button
                  onClick={() => {
                    setDrawerTab('search');
                    requestAnimationFrame(() => searchInputRef.current?.focus());
                  }}
                  className={`flex-1 py-1 rounded font-medium ${
                    drawerTab === 'search'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60'
                  }`}
                >
                  查找
                </button>
              </div>
              <button onClick={() => setTocOpen(false)} className="p-1 text-slate-400 hover:text-slate-600" title="关闭 (Esc)">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {drawerTab === 'toc' && (
              <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 text-xs">
                {tocItems.length === 0 ? (
                  <div className="p-3 text-xs text-slate-400 leading-relaxed">
                    这篇论文没有目录，可直接输入页码或按 Ctrl+F 查找关键词。
                  </div>
                ) : (
                  tocItems.map((item, idx) => (
                    <button
                      key={idx}
                      onClick={() => jumpToPage(item.page)}
                      style={{ paddingLeft: `${Math.min(item.level - 1, 3) * 12 + 8}px` }}
                      className="w-full text-left py-1.5 pr-2 rounded hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{item.title}</span>
                      <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                        p.{item.page}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}

            {drawerTab === 'annotations' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="p-2 border-b border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <button
                      onClick={() => setHlColorFilter('ALL')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        hlColorFilter === 'ALL'
                          ? 'bg-slate-800 text-white dark:bg-indigo-500'
                          : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600'
                      }`}
                    >
                      全部
                    </button>
                    {(
                      [
                        ['yellow', 'bg-yellow-400', '重点'],
                        ['green', 'bg-emerald-400', '可借鉴'],
                        ['red', 'bg-rose-400', '质疑'],
                        ['blue', 'bg-sky-400', '公式'],
                      ] as const
                    ).map(([c, cls, label]) => (
                      <button
                        key={c}
                        title={label}
                        onClick={() => setHlColorFilter(hlColorFilter === c ? 'ALL' : c)}
                        className={`w-4 h-4 rounded-full ${cls} ${
                          hlColorFilter === c ? 'ring-2 ring-indigo-600 ring-offset-1' : 'opacity-75 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    disabled={highlights.length === 0}
                    onClick={handleExportAnnotationsToNote}
                    className="w-full py-1.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 text-xs font-medium disabled:opacity-40"
                  >
                    {hlColorFilter === 'ALL' ? '导出全部批注到笔记' : '导出当前筛选批注到笔记'}
                  </button>
                  {deletedHl && (
                    <div className="flex items-center justify-between px-2 py-1.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 text-[11px]">
                      <span>已删除 1 条批注</span>
                      <button onClick={handleUndoDeleteHighlight} className="font-semibold underline">
                        撤销
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto p-2 space-y-2 text-xs">
                  {highlights
                    .filter((h) => hlColorFilter === 'ALL' || h.color === hlColorFilter)
                    .sort((a, b) => a.page - b.page)
                    .map((h) => {
                      const borderCls =
                        h.color === 'yellow'
                          ? 'border-l-yellow-400'
                          : h.color === 'green'
                            ? 'border-l-emerald-400'
                            : h.color === 'red'
                              ? 'border-l-rose-400'
                              : 'border-l-sky-400';
                      const focused = focusedHlId === h.id;
                      return (
                        <div
                          key={h.id}
                          className={`p-2 rounded-lg bg-white dark:bg-slate-900 border ${
                            focused ? 'border-indigo-500 ring-1 ring-indigo-500/40' : 'border-slate-200/80 dark:border-slate-800'
                          } border-l-4 ${borderCls} space-y-1.5`}
                        >
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <button
                              onClick={() => jumpToPage(h.page)}
                              className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                            >
                              第 {h.page} 页 ({h.lang === 'zh' ? '译文' : '原文'})
                            </button>
                            <button
                              onClick={() => handleDeleteHighlight(h.id)}
                              className="hover:text-rose-500"
                              title="删除批注"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <p
                            onClick={() => jumpToPage(h.page)}
                            className="text-xs text-slate-700 dark:text-slate-200 line-clamp-3 cursor-pointer leading-snug"
                          >
                            “{h.text}”
                          </p>
                          <input
                            defaultValue={h.note || ''}
                            onBlur={(e) => handleUpdateHighlightNote(h.id, e.target.value)}
                            placeholder="添加简短批注..."
                            className="w-full px-2 py-1 text-xs rounded bg-slate-50 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700 focus:outline-none focus:border-indigo-400"
                          />
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {drawerTab === 'bookmarks' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="p-2 border-b border-slate-200/70 dark:border-slate-800 space-y-2">
                  <button
                    onClick={handleAddBookmark}
                    className="w-full py-1.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 text-xs font-medium"
                  >
                    + 将当前第 {currentPage} 页加入书签
                  </button>
                  {deletedBm && (
                    <div className="flex items-center justify-between px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 text-[11px]">
                      <span>已删除书签</span>
                      <button onClick={handleUndoDeleteBookmark} className="font-semibold underline">撤销</button>
                    </div>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-2 text-xs">
                  {bookmarks.length === 0 ? (
                    <div className="p-3 text-slate-400 text-center">暂无书签，点击上方按钮记录重点页面</div>
                  ) : (
                    bookmarks.map((bm) => (
                      <div key={bm.id} className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <button onClick={() => jumpToPage(bm.page)} className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline">
                            第 {bm.page} 页 ({bm.lang === 'zh' ? '译文' : '原文'})
                          </button>
                          <button onClick={() => handleDeleteBookmark(bm.id)} className="text-slate-400 hover:text-rose-500" title="删除书签">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          defaultValue={bm.note}
                          onBlur={(e) => {
                            if (paper) api.updateBookmark(paper.id, bm.id, e.target.value).then((r) => setBookmarks(r.items)).catch(() => {});
                          }}
                          placeholder="输入书签说明..."
                          className="w-full px-2 py-1 text-xs rounded bg-slate-50 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700"
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {drawerTab === 'search' && (
              <div className="flex-1 flex flex-col min-h-0">
                <div className="p-2 border-b border-slate-200/80 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center gap-1">
                    <input
                      ref={searchInputRef}
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (searchMatches.length > 0 && e.shiftKey) cycleSearchMatch(-1);
                          else if (searchMatches.length > 0 && searchQuery.trim()) cycleSearchMatch(1);
                          else void handlePdfSearch();
                        }
                      }}
                      placeholder="输入关键词按回车..."
                      className="flex-1 px-2 py-1 text-xs rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                    <button
                      onClick={handlePdfSearch}
                      className="px-2.5 py-1 rounded bg-indigo-600 text-white text-xs"
                    >
                      查找
                    </button>
                  </div>
                  {searchMatches.length > 0 && (
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        第 {matchIndex + 1} / {searchMatches.length} 处
                      </span>
                      <div className="flex items-center gap-1">
                        <button onClick={() => cycleSearchMatch(-1)} className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
                          上一处
                        </button>
                        <button onClick={() => cycleSearchMatch(1)} className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800">
                          下一处
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex-1 overflow-y-auto p-1.5 space-y-1 text-xs">
                  {searchMatches.map((m, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        setMatchIndex(idx);
                        jumpToPage(m.page);
                      }}
                      className={`w-full text-left p-2 rounded-md border ${
                        idx === matchIndex
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700'
                          : 'border-transparent hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-indigo-600 dark:text-indigo-300 font-semibold mb-0.5">
                        <span>第 {m.page} 页</span>
                        <span>{m.count} 处匹配</span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3 leading-snug">
                        {m.snippet}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* LEFT PANE: ENGLISH ORIGINAL */}
        {(viewMode === 'dual' || viewMode === 'en') && (
          <div
            className="flex flex-col min-w-0 h-full"
            style={{ width: viewMode === 'dual' ? `${splitRatio}%` : '100%' }}
          >
            <div className="h-7 shrink-0 px-3 flex items-center justify-between gap-2 bg-[#F7F6F2] dark:bg-[#191F2A] border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate">英文原版 · {paper.title}</span>
                {paper.venue && (
                  <span
                    title={`发表会议/期刊：${paper.venue}`}
                    className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60"
                  >
                    {paper.venue}
                  </span>
                )}
              </div>
              {toolMode === 'snip' && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 text-[10px]">
                  拖拽鼠标框选公式/图表
                </span>
              )}
            </div>
            <div className="flex-1 min-h-0">
              {paper.en_pdf ? (
                <PdfPane
                  url={api.pdfFileUrl(paper.en_pdf)}
                  lang="en"
                  scale={scale}
                  fitWidth={fitWidth}
                  toolMode={toolMode}
                  highlights={highlights}
                  onDeleteHighlight={handleFocusHighlight}
                  scrollRef={leftScrollRef}
                  onScroll={() => handleSyncScroll('left')}
                  onPageCountChange={setLeftCount} onReady={()=>restore('left')} highlightPage={jump?.page} highlightText={jumpHighlight}
                  onComputedScale={setDisplayScale}
                  onTextSelected={(info) => {
                    onSnipImageChange(null);
                    setAnchor(info.bounds);setHasText(true);setActiveSelection(info.page);onLocation(info.page,info.lang);setSelectionInfo(info);
                    onSelectText(info.text);
                  }}
                  onAreaSnipped={handleAreaSnipped}
                />
              ) : (
                <div className="h-full flex flex-col items-center justify-center p-6 text-center gap-3">
                  <Columns2 className="w-10 h-10 text-slate-400" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    尚未加载英文原版 PDF
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      disabled={downloading}
                      onClick={handleDownloadArxiv}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-50"
                    >
                      {downloading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      {downloading ? '正在从 arXiv 检索下载...' : '一键从 arXiv 检索下载'}
                    </button>
                    <button
                      onClick={() => handlePickPdf('en')}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50"
                    >
                      <FileUp className="w-3.5 h-3.5" /> 导入本地英文 PDF
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* DRAGGABLE MIDDLE SPLITTER */}
        {viewMode === 'dual' && (
          <div
            onMouseDown={startInnerSplitDrag}
            onDoubleClick={() => setSplitRatio(50)}
            title="左右拖拽调节英/中分栏比例（双击恢复 50/50）"
            className="w-1.5 shrink-0 cursor-col-resize bg-slate-300/60 dark:bg-slate-800 hover:bg-indigo-500/80 active:bg-indigo-600 transition-colors relative group"
          >
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-0.5 h-8 rounded-full bg-slate-400/80 group-hover:bg-white" />
          </div>
        )}

        {/* RIGHT PANE: CHINESE TRANSLATION */}
        {(viewMode === 'dual' || viewMode === 'zh') && (
          <div
            className="flex flex-col min-w-0 h-full"
            style={{ width: viewMode === 'dual' ? `${100 - splitRatio}%` : '100%' }}
          >
            <div className="h-7 shrink-0 px-3 flex items-center justify-between bg-[#F7F6F2] dark:bg-[#191F2A] border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span>{transStatus.status==='running'?'翻译中 '+transStatus.current_page+'/'+transStatus.total_pages:transStatus.status==='error'?'翻译失败 · 更多中重试':'中文译文'}</span>
              <div className="flex items-center gap-2">
                {paper.en_pdf && transStatus.status !== 'running' && (
                  <button
                    onClick={() => handleStartTranslate(currentPage, currentPage)}
                    className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 text-[10px]"
                    title="快速仅翻译当前页（几秒出结果，增量写入中文对照 PDF）"
                  >
                    <Zap className="w-3 h-3" /> 仅翻第 {currentPage} 页
                  </button>
                )}
                {paper.zh_pdf && (
                  <span className="truncate max-w-[140px] opacity-75" title={paper.zh_pdf}>
                    {paper.zh_pdf.split(/[\\/]/).pop()}
                  </span>
                )}
              </div>
            </div>
            <div className="flex-1 min-h-0">
              {paper.zh_pdf ? (
                <PdfPane
                  url={api.pdfFileUrl(paper.zh_pdf, zhVersion)}
                  lang="zh" onPageCountChange={setRightCount} onReady={()=>restore('right')} highlightPage={jump?.page} highlightText={jumpHighlight} onComputedScale={setRightDisplay}
                  scale={syncLock?scale:otherScale} fitWidth={syncLock?fitWidth:otherFit}
                  toolMode={toolMode}
                  highlights={highlights}
                  onDeleteHighlight={handleFocusHighlight}
                  scrollRef={rightScrollRef}
                  onScroll={() => handleSyncScroll('right')}
                  onTextSelected={(info) => {
                    onSnipImageChange(null);
                    setAnchor(info.bounds);setHasText(true);setActiveSelection(info.page);onLocation(info.page,info.lang);setSelectionInfo(info);
                    onSelectText(info.text);
                  }}
                  onAreaSnipped={handleAreaSnipped}
                />
              ) : (
                <div className="h-full flex flex-col items-center justify-center p-6 text-center gap-3">
                  <Languages className="w-10 h-10 text-indigo-400" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    还没有中文译文
                  </p>
                  <p className="text-xs text-slate-500 max-w-sm leading-relaxed">
                    导入自己的中文 PDF，或将原文发送给所选翻译服务。复杂公式与表格请对照原文核实。
                  </p>

                  {transStatus.status === 'running' ? (
                    <div className="w-full max-w-xs bg-white dark:bg-slate-800 rounded-xl p-4 border border-indigo-200 dark:border-indigo-900 shadow-sm">
                      <div className="flex items-center justify-center gap-2 text-xs font-medium text-indigo-600 dark:text-indigo-300 mb-2">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{transStatus.message || '正在生成中文对照版...'}</span>
                      </div>
                      {transStatus.total_pages > 0 && (
                        <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 transition-all duration-300"
                            style={{
                              width: `${Math.round(
                                (transStatus.current_page / transStatus.total_pages) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        onClick={() => handlePickPdf('zh')}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50"
                      >
                        <FileUp className="w-3.5 h-3.5" /> 导入已有中文 PDF
                      </button>
                      <button
                        disabled={!paper.en_pdf}
                        onClick={() => handleStartTranslate(currentPage, Math.min(pageCount || 3, currentPage + 2))}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-40"
                      >
                        <Zap className="w-3.5 h-3.5" /> 从本页翻译 3 页
                      </button>
                      <button
                        disabled={!paper.en_pdf}
                        onClick={() => handleStartTranslate()}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium disabled:opacity-40"
                      >
                        <MessageSquarePlus className="w-3.5 h-3.5" /> 整篇自动翻译
                      </button>
                    </div>
                  )}

                  {transStatus.status === 'error' && (
                    <p className="text-xs text-rose-500 max-w-sm mt-1">{transStatus.message}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

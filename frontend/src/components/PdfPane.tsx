import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import type { PdfHighlight, PdfHighlightRect } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface SnipResult {
  lang:'en'|'zh'; bounds:DOMRect;
  imageDataUrl: string;
  text: string;
  pageNumber: number;
}

export interface TextSelectionInfo {
  bounds:DOMRect;
  text: string;
  page: number;
  lang: 'en' | 'zh';
  rects: PdfHighlightRect[];
}

const HIGHLIGHT_COLORS: Record<string, string> = {
  yellow: 'rgba(250, 204, 21, 0.36)',
  green: 'rgba(74, 222, 128, 0.34)',
  red: 'rgba(251, 113, 133, 0.34)',
  blue: 'rgba(96, 165, 250, 0.34)',
};

interface PdfPaneProps {
  url: string;
  lang: 'en' | 'zh';
  scale: number;
  fitWidth: boolean;
  toolMode: 'select' | 'snip';
  highlights?: PdfHighlight[];
  onDeleteHighlight?: (id: string) => void;
  scrollRef: React.RefObject<HTMLDivElement>;
  highlightPage?:number;
  highlightText?:string;
  onReady?:()=>void;
  onScroll: (e: React.UIEvent<HTMLDivElement>) => void;
  onPageCountChange?: (count: number) => void;
  onCurrentPageChange?: (page: number) => void;
  onComputedScale?: (scale: number) => void;
  onTextSelected?: (info: TextSelectionInfo) => void;
  onAreaSnipped?: (snip: SnipResult) => void;
}

interface PageCanvasProps {
  lang:'en'|'zh';
  match?:string;
  fitPixels:number;
  pdf: pdfjsLib.PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  toolMode: 'select' | 'snip';
  pageHighlights: PdfHighlight[];
  onDeleteHighlight?: (id: string) => void;
  onAreaSnipped?: (snip: SnipResult) => void;
}

const PageCanvas: React.FC<PageCanvasProps> = React.memo(
  ({ pdf, lang,match,fitPixels,pageNumber, scale:manualScale, toolMode, pageHighlights, onDeleteHighlight, onAreaSnipped }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const textLayerRef = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(pageNumber <= 3);
  const [size,setSize]=useState({width:595,height:842});
  const scale=fitPixels>0?fitPixels/size.width:manualScale;
  const dims={w:Math.round(size.width*scale),h:Math.round(size.height*scale)};
  useEffect(()=>{
    let active=true;
    pdf.getPage(pageNumber).then(page=>{
      if(active){const viewport=page.getViewport({scale:1});setSize({width:viewport.width,height:viewport.height})}
    }).catch(()=>{});
    return ()=>{active=false};
  },[pdf,pageNumber]);

    // Area snip rubber-band rectangle
    const [dragRect, setDragRect] = useState<{
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(null);
    const dragStartRef = useRef<{ x: number; y: number } | null>(null);

    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const obs = new IntersectionObserver(
        (entries) => {
        setVisible(!!entries[0]?.isIntersecting);
        },
        { rootMargin: '600px 0px' },
      );
      obs.observe(el);
      return () => obs.disconnect();
    }, []);

    useEffect(() => {
      if(!visible){
      if(canvasRef.current)canvasRef.current.width=0;
      textLayerRef.current?.replaceChildren();
      return;
    }
      let cancelled = false;
      let renderTask: pdfjsLib.RenderTask | null = null;

      const renderTimer=window.setTimeout(async () => {
        try {
          const page = await pdf.getPage(pageNumber);
          if (cancelled) return;

          const viewport = page.getViewport({ scale });
  

          const canvas = canvasRef.current;
          if (!canvas) return;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;

          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          renderTask = page.render({ canvasContext: ctx, viewport });
          await renderTask.promise;
          if (cancelled) return;

          const textLayerDiv = textLayerRef.current;
          if (textLayerDiv) {
            textLayerDiv.innerHTML = '';
            const textContent = await page.getTextContent();
            if (cancelled) return;

            const measureCanvas = document.createElement('canvas');
            const measureCtx = measureCanvas.getContext('2d');
            const frag = document.createDocumentFragment();
            for (const item of textContent.items) {
              if (!('str' in item) || !item.str) continue;
              const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
              const fontHeight = Math.hypot(tx[2], tx[3]);
              if (fontHeight < 1) continue;
              const angle = Math.atan2(tx[1], tx[0]);
              const styleInfo = textContent.styles?.[item.fontName];
              const fontFamily = styleInfo?.fontFamily || 'serif';
              const ascent = typeof styleInfo?.ascent === 'number' && styleInfo.ascent > 0
                ? Math.min(1.05, Math.max(0.65, styleInfo.ascent))
                : 0.85;

              const span = document.createElement('span');
              span.textContent = item.str;
              if (match && item.str.trim().length > 3 && (match.includes(item.str.trim()) || item.str.includes(match))) {
                span.style.background = 'rgba(250,204,21,.38)';
              }
              const baseFontSize = Math.max(fontHeight, 16);
              const scaleY = fontHeight / baseFontSize;
              span.style.left = `${tx[4] + Math.sin(angle) * fontHeight * ascent}px`;
              span.style.top = `${tx[5] - Math.cos(angle) * fontHeight * ascent}px`;
              span.style.fontSize = `${baseFontSize}px`;
              span.style.fontFamily = fontFamily;
              span.style.lineHeight = '1';

              let scaleX = scaleY;
              const targetWidth = item.width > 0 ? item.width * scale : 0;
              if (measureCtx && targetWidth > 0) {
                measureCtx.font = `${baseFontSize}px ${fontFamily}`;
                const measuredWidth = measureCtx.measureText(item.str).width;
                if (measuredWidth > 0) {
                  scaleX = Math.max(0.05, Math.min(4, targetWidth / measuredWidth));
                }
              }
              if (Math.abs(angle) > 0.01) {
                span.style.transform = `rotate(${angle}rad) scale(${scaleX}, ${scaleY})`;
              } else if (Math.abs(scaleX - 1) > 0.005 || Math.abs(scaleY - 1) > 0.005) {
                span.style.transform = `scale(${scaleX}, ${scaleY})`;
              }
              frag.appendChild(span);
            }
            textLayerDiv.appendChild(frag);
          }
        } catch (err: unknown) {
          if ((err as { name?: string })?.name !== 'RenderingCancelledException') {
            // ignore cancelled render
          }
        }
      },90);

      return () => {
        clearTimeout(renderTimer);
      cancelled = true;
        if (renderTask) {
          try {
            renderTask.cancel();
          } catch {
            // ignore
          }
        }
      };
    }, [pdf, pageNumber, scale, visible,match]);

    const handleSnipMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
      if (toolMode !== 'snip' || e.button !== 0) return;
      e.preventDefault();
      const box = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - box.left;
      const y = e.clientY - box.top;
      dragStartRef.current = { x, y };
      setDragRect({ x, y, w: 0, h: 0 });
    };

    const handleSnipMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
      if (toolMode !== 'snip' || !dragStartRef.current) return;
      const box = e.currentTarget.getBoundingClientRect();
      const curX = Math.max(0, Math.min(e.clientX - box.left, box.width));
      const curY = Math.max(0, Math.min(e.clientY - box.top, box.height));
      const sx = dragStartRef.current.x;
      const sy = dragStartRef.current.y;
      setDragRect({
        x: Math.min(sx, curX),
        y: Math.min(sy, curY),
        w: Math.abs(curX - sx),
        h: Math.abs(curY - sy),
      });
    };

    const handleSnipMouseUp = () => {
      if (toolMode !== 'snip' || !dragStartRef.current || !dragRect) {
        dragStartRef.current = null;
        setDragRect(null);
        return;
      }
      const rect = dragRect;
      dragStartRef.current = null;
      setDragRect(null);

      if (rect.w < 12 || rect.h < 12) return;

      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      // Crop high-DPI PNG from the rendered PDF canvas
      const dprX = canvas.width / Math.max(1, dims.w);
      const dprY = canvas.height / Math.max(1, dims.h);
      const out = document.createElement('canvas');
      out.width = Math.max(1, Math.round(rect.w * dprX));
      out.height = Math.max(1, Math.round(rect.h * dprY));
      const octx = out.getContext('2d');
      let imageDataUrl = '';
      if (octx) {
        octx.drawImage(
          canvas,
          rect.x * dprX,
          rect.y * dprY,
          rect.w * dprX,
          rect.h * dprY,
          0,
          0,
          out.width,
          out.height,
        );
        imageDataUrl = out.toDataURL('image/png');
      }

      // Also extract any text spans overlapping the snipped box
      const containerRect = container.getBoundingClientRect();
      const selLeft = containerRect.left + rect.x;
      const selTop = containerRect.top + rect.y;
      const selRight = selLeft + rect.w;
      const selBottom = selTop + rect.h;

      const extracted: string[] = [];
      const spans = textLayerRef.current?.querySelectorAll('span') ?? [];
      spans.forEach((sp) => {
        const sr = sp.getBoundingClientRect();
        const overlap =
          sr.right > selLeft && sr.left < selRight && sr.bottom > selTop && sr.top < selBottom;
        if (overlap && sp.textContent) {
          extracted.push(sp.textContent);
        }
      });

      onAreaSnipped?.({
        lang,bounds:new DOMRect(selLeft,selTop,rect.w,rect.h),imageDataUrl,
        text: extracted.join(' ').replace(/\s+/g, ' ').trim(),
        pageNumber,
      });
    };

    return (
      <div
        ref={containerRef}
        data-page-number={pageNumber} data-scale={scale}
        className={`pdf-page-wrapper ${toolMode === 'snip' ? 'cursor-crosshair select-none' : ''}`}
        style={{ width: dims.w, height: dims.h }}
        onMouseDown={handleSnipMouseDown}
        onMouseMove={handleSnipMouseMove}
        onMouseUp={handleSnipMouseUp}
        onMouseLeave={() => {
          if (dragStartRef.current) handleSnipMouseUp();
        }}
      >
        <canvas ref={canvasRef} className="block" />
        {/* Persistent Highlight Overlay */}
        {pageHighlights.length > 0 && (
          <div className="absolute inset-0 pointer-events-none z-10">
            {pageHighlights.map((hl) =>
              hl.rects.map((r, idx) => (
                <div
                  key={`${hl.id}-${idx}`}
                  title={`${hl.text.slice(0, 80)}（点击在批注栏编辑或删除）`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteHighlight?.(hl.id);
                  }}
                  className="absolute rounded-[2px] pointer-events-auto cursor-pointer hover:ring-1 hover:ring-indigo-500/80"
                  style={{
                    left: r.x * scale,
                    top: r.y * scale,
                    width: r.w * scale,
                    height: r.h * scale,
                    backgroundColor: HIGHLIGHT_COLORS[hl.color] || HIGHLIGHT_COLORS.yellow,
                  }}
                />
              )),
            )}
          </div>
        )}
        <div
          ref={textLayerRef}
          className={`pdf-text-layer ${toolMode === 'snip' ? 'pointer-events-none' : ''}`}
        />
        {dragRect && (
          <div
            className="absolute border-2 border-indigo-500 bg-indigo-500/15 pointer-events-none z-20 rounded-sm"
            style={{
              left: dragRect.x,
              top: dragRect.y,
              width: dragRect.w,
              height: dragRect.h,
            }}
          />
        )}
      </div>
    );
  },
);

PageCanvas.displayName = 'PageCanvas';

export function visiblePosition(container:HTMLDivElement){
  let low=0, high=container.childElementCount-1;
  while(low<high){
    const middle=Math.ceil((low+high)/2);
    if((container.children[middle] as HTMLElement).offsetTop<=container.scrollTop+18)low=middle;
    else high=middle-1;
  }
  const element=container.children[low] as HTMLElement;
  return {page:low+1, fraction:element?Math.max(0,(container.scrollTop+16-element.offsetTop)/element.offsetHeight):0};
}
export function positionPage(container:HTMLDivElement|null,page:number,fraction=0){
  if(!container)return;
  const element=container.children[Math.min(container.childElementCount,Math.max(1,page))-1] as HTMLElement;
  if(element)container.scrollTop=element.offsetTop-16+fraction*element.offsetHeight;
}

export const PdfPane: React.FC<PdfPaneProps> = ({
  url,
  lang,
  scale,
  fitWidth,
  toolMode,
  highlights = [],
  onDeleteHighlight,
  scrollRef,
  onScroll,onReady,highlightPage,highlightText,
  onPageCountChange,
  onCurrentPageChange,
  onComputedScale,
  onTextSelected,
  onAreaSnipped,
}) => {
  const [pdf, setPdf] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [naturalWidth, setNaturalWidth] = useState(595);
  const [paneWidth, setPaneWidth] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 100) setPaneWidth(w);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scrollRef, loading]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPdf(null);
    setNumPages(0);

    const loadingTask = pdfjsLib.getDocument({ url, withCredentials: false });

    loadingTask.promise
      .then(async (doc) => {
        if (!active) {
          doc.destroy();
          return;
        }
        try {
          const p1 = await doc.getPage(1);
          const vp = p1.getViewport({ scale: 1 });
          if (active && vp.width > 100) setNaturalWidth(vp.width);
        } catch {
          // keep default
        }
        setPdf(doc);
        setNumPages(doc.numPages);
        onPageCountChange?.(doc.numPages);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'PDF 加载失败');
        setLoading(false);
      });

    return () => {
      active = false;
      loadingTask.destroy();
    };
  }, [url]);

  const effectiveScale =
    fitWidth && paneWidth > 120
      ? (paneWidth-28)/naturalWidth
      : scale;

  useEffect(() => {
    if (fitWidth && onComputedScale) {
      onComputedScale(effectiveScale);
    }
  }, [fitWidth, effectiveScale, onComputedScale]);

  const readyRef=useRef(onReady);
  readyRef.current=onReady;
  useEffect(()=>{
    if(!loading&&pdf&&paneWidth)readyRef.current?.();
  },[loading,pdf,paneWidth,scale,fitWidth]);
  const handleScrollInternal = (e: React.UIEvent<HTMLDivElement>) => {
    onScroll(e);
    if (onCurrentPageChange && numPages > 0) {
      const el = e.currentTarget;
      const first=visiblePosition(el);
      onCurrentPageChange(first.page);
    }
  };

  const handleMouseUp = () => {
    if (toolMode !== 'select' || !onTextSelected) return;
    const selection = window.getSelection();
    const sel = selection?.toString().trim();
    if (!sel || sel.length < 2 || !selection || selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    const anchorEl =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement;
    const pageEl = anchorEl?.closest('[data-page-number]') as HTMLElement | null;
    const pageNum = pageEl ? Number(pageEl.dataset.pageNumber || 1) : 1;

    const rects: PdfHighlightRect[] = [];
    if (pageEl) {
      const pRect = pageEl.getBoundingClientRect();
      const effectiveScale=Number(pageEl.dataset.scale)||1;
      const rawRects = Array.from(range.getClientRects());
      for (const rr of rawRects) {
        if (rr.width < 2 || rr.height < 2) continue;
        rects.push({
          x: +((rr.left - pRect.left) / effectiveScale).toFixed(2),
          y: +((rr.top - pRect.top) / effectiveScale).toFixed(2),
          w: +(rr.width / effectiveScale).toFixed(2),
          h: +(rr.height / effectiveScale).toFixed(2),
        });
      }
    }

    onTextSelected({ bounds:range.getBoundingClientRect(),text: sel, page: pageNum, lang, rects });
  };

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-slate-400 text-sm gap-2">
        <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
        <span>正在渲染 PDF 页面...</span>
      </div>
    );
  }

  if (error || !pdf) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-rose-500 text-sm px-6 text-center">
        <p className="font-medium mb-1">PDF 加载失败</p>
        <p className="text-xs opacity-80">{error}</p>
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      onScroll={handleScrollInternal}
      onMouseUp={handleMouseUp}
      className="relative h-full overflow-auto [overflow-anchor:none] px-3 py-4 bg-[#E6E4DD] dark:bg-[#141820]"
    >
      {Array.from({ length: numPages }, (_, i) => {
        const pn = i + 1;
        const pageHls = highlights.filter((h) => h.lang === lang && h.page === pn);
        return (
          <PageCanvas
            key={pn} lang={lang} match={pn===highlightPage?highlightText:undefined} fitPixels={fitWidth?Math.max(1,paneWidth-28):0}
            pdf={pdf}
            pageNumber={pn}
            scale={effectiveScale}
            toolMode={toolMode}
            pageHighlights={pageHls}
            onDeleteHighlight={onDeleteHighlight}
            onAreaSnipped={onAreaSnipped}
          />
        );
      })}
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Download, RefreshCw, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from '../api';
import type { GraphNode, KnowledgeGraphData, PaperItem } from '../types';

interface KnowledgeGraphViewProps {
  onOpenPaper: (paper: PaperItem) => void;
}

const TOPIC_COLORS = [
  '#6366f1',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#14b8a6',
  '#f97316',
  '#ef4444',
  '#06b6d4',
];

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({ onOpenPaper }) => {
  const [data, setData] = useState<KnowledgeGraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTopic, setSelectedTopic] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showBelongs, setShowBelongs] = useState(true);
  const [showTagEdges, setShowTagEdges] = useState(true);
  const [showWikilinks, setShowWikilinks] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const svgRef = useRef<SVGSVGElement>(null);

  // Pan & zoom state (persisted across view switches)
  const [zoom, setZoom] = useState(() => {
    try { return Number(sessionStorage.getItem('ps_graph_zoom')) || 0.88; } catch { return 0.88; }
  });
  const [pan, setPan] = useState(() => {
    try {
      const raw = sessionStorage.getItem('ps_graph_pan');
      return raw ? (JSON.parse(raw) as { x: number; y: number }) : { x: 0, y: 0 };
    } catch { return { x: 0, y: 0 }; }
  });
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem('ps_graph_zoom', String(zoom));
      sessionStorage.setItem('ps_graph_pan', JSON.stringify(pan));
    } catch {}
  }, [zoom, pan]);

  const loadGraph = () => {
    setLoading(true);
    api
      .getKnowledgeGraph()
      .then((g) => {
        setData(g);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  };

  useEffect(() => {
    loadGraph();
  }, []);

  // Compute deterministic radial-clustered positions
  const layout = useMemo(() => {
    if (!data) return { positions: new Map<string, { x: number; y: number; color: string }>() };
    const positions = new Map<string, { x: number; y: number; color: string }>();
    const topicNodes = data.nodes.filter((n) => n.kind === 'topic');
    const paperNodes = data.nodes.filter((n) => n.kind === 'paper');

    const cx = 640;
    const cy = 420;
    const topicRadius = Math.max(210, Math.min(340, topicNodes.length * 32));

    topicNodes.forEach((tn, idx) => {
      const angle = (idx / Math.max(1, topicNodes.length)) * Math.PI * 2 - Math.PI / 2;
      const tx = topicNodes.length === 1 ? cx : cx + Math.cos(angle) * topicRadius;
      const ty = topicNodes.length === 1 ? cy : cy + Math.sin(angle) * topicRadius;
      const color = TOPIC_COLORS[idx % TOPIC_COLORS.length];
      positions.set(tn.id, { x: tx, y: ty, color });

      const children = tn.id.startsWith("tag::") ? [] : paperNodes.filter((p) => p.topic === tn.label);
      const childRadius = Math.max(92, Math.min(160, 68 + children.length * 14));
      children.forEach((pn, cIdx) => {
        const spread = Math.min(Math.PI * 1.45, Math.max(0.8, children.length * 0.42));
        const baseAngle =
          children.length === 1
            ? angle
            : angle - spread / 2 + (cIdx / Math.max(1, children.length - 1)) * spread;
        const px = tx + Math.cos(baseAngle) * childRadius;
        const py = ty + Math.sin(baseAngle) * childRadius;
        positions.set(pn.id, { x: px, y: py, color });
      });
    });

    return { positions };
  }, [data]);

  const filteredNodeIds = useMemo(() => {
    if (!data) return new Set<string>();
    const q = search.trim().toLowerCase();
    const set = new Set<string>();
    for (const n of data.nodes) {
      if (n.kind === 'topic') {
        if (selectedTopic === 'ALL' || n.label === selectedTopic) set.add(n.id);
      } else {
        const topicMatch = selectedTopic === 'ALL' || n.topic === selectedTopic;
        const searchMatch =
          !q ||
          n.label.toLowerCase().includes(q) ||
          (n.topic || '').toLowerCase().includes(q) ||
          (n.venue || '').toLowerCase().includes(q);
        if (topicMatch && searchMatch) set.add(n.id);
      }
    }
    return set;
  }, [data, selectedTopic, search]);

  const visibleEdges = useMemo(() => {
    if (!data) return [];
    return data.edges.filter((e) => {
      if (!filteredNodeIds.has(e.source) || !filteredNodeIds.has(e.target)) return false;
      if (e.kind === 'wikilink') return showWikilinks;
      if ((e.kind as string) === 'tag' || e.target.startsWith('tag::') || e.source.startsWith('tag::')) return showTagEdges;
      return showBelongs;
    });
  }, [data, filteredNodeIds, showBelongs, showTagEdges, showWikilinks]);

  const neighborMap = useMemo(() => {
    const map = new Map<string, { id: string; reason: string; label: string }[]>();
    if (!data) return map;
    const nodeById = new Map(data.nodes.map((n) => [n.id, n]));
    for (const e of visibleEdges) {
      const reason =
        e.kind === 'wikilink'
          ? '笔记双向链接'
          : (e.kind as string) === 'tag' || e.target.startsWith('tag::')
            ? '共同标签'
            : '同一主题';
      const n1 = nodeById.get(e.source);
      const n2 = nodeById.get(e.target);
      if (n1 && n2) {
        map.set(e.source, [...(map.get(e.source) || []), { id: e.target, reason, label: n2.label }]);
        map.set(e.target, [...(map.get(e.target) || []), { id: e.source, reason, label: n1.label }]);
      }
    }
    return map;
  }, [data, visibleEdges]);

  const focusedNeighborIds = useMemo(() => {
    if (!selectedNode) return null;
    const s = new Set<string>([selectedNode.id]);
    for (const nb of neighborMap.get(selectedNode.id) || []) s.add(nb.id);
    return s;
  }, [selectedNode, neighborMap]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
        正在构建跨论文知识图谱...
      </div>
    );
  }

  if (!data || data.nodes.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-sm gap-2">
        <p>当前文献库暂无可绘制的节点</p>
        <p className="text-xs">请在「设置」中确认文献来源</p>
      </div>
    );
  }

  const exportGraph = (format: 'svg' | 'png') => {
    const svg = svgRef.current;
    if (!svg || !data || data.nodes.length === 0) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', '1400');
    clone.setAttribute('height', '900');
    clone.setAttribute('viewBox', '0 0 1400 900');
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '1400');
    bg.setAttribute('height', '900');
    bg.setAttribute('fill', '#ffffff');
    clone.insertBefore(bg, clone.firstChild);

    const legend = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    legend.setAttribute('x', '24');
    legend.setAttribute('y', '32');
    legend.setAttribute('fill', '#334155');
    legend.setAttribute('font-size', '14');
    legend.setAttribute('font-family', 'Microsoft YaHei UI, sans-serif');
    legend.textContent = `PaperStudio 知识图谱 · 共 ${data.stats.total_papers} 篇文献（绿=已读 / 黄=精读中 / 白=未读）`;
    clone.appendChild(legend);

    const svgStr = new XMLSerializer().serializeToString(clone);
    if (format === 'svg') {
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'paper_studio_graph.svg';
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const img = new Image();
    const svgUrl = URL.createObjectURL(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 2800;
      canvas.height = 1800;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0, 1400, 900);
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = 'paper_studio_graph.png';
        a.click();
      }
      URL.revokeObjectURL(svgUrl);
    };
    img.src = svgUrl;
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F6F5F1] dark:bg-[#0E1116]">
      {/* Top Filter Bar */}
      <div className="px-4 py-2.5 bg-white dark:bg-[#131720] border-b border-slate-200/90 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索节点标题 / 主题 / 出处..."
              className="pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 w-52 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            <button
              onClick={() => setSelectedTopic('ALL')}
              className={`px-2.5 py-1 rounded-full font-medium transition ${
                selectedTopic === 'ALL'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              全部主题 ({data.stats.total_papers})
            </button>
            {data.topics.slice(0, 10).map((t) => (
              <button
                key={t.name}
                onClick={() => setSelectedTopic(t.name === selectedTopic ? 'ALL' : t.name)}
                className={`px-2.5 py-1 rounded-full transition ${
                  selectedTopic === t.name
                    ? 'bg-indigo-600 text-white font-medium'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                {t.name} ({t.count})
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 text-[11px] mr-1">
            <button
              onClick={() => setShowBelongs((v) => !v)}
              className={`px-2 py-0.5 rounded border ${showBelongs ? 'border-indigo-400 text-indigo-600 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/40' : 'border-slate-200 dark:border-slate-700 text-slate-400'}`}
            >
              主题连线
            </button>
            <button
              onClick={() => setShowTagEdges((v) => !v)}
              className={`px-2 py-0.5 rounded border ${showTagEdges ? 'border-emerald-400 text-emerald-600 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/40' : 'border-slate-200 dark:border-slate-700 text-slate-400'}`}
            >
              标签连线
            </button>
            <button
              onClick={() => setShowWikilinks((v) => !v)}
              className={`px-2 py-0.5 rounded border ${showWikilinks ? 'border-amber-400 text-amber-600 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/40' : 'border-slate-200 dark:border-slate-700 text-slate-400'}`}
            >
              双链
            </button>
            <button
              onClick={() => setShowLabels((v) => !v)}
              className={`px-2 py-0.5 rounded border ${showLabels ? 'border-slate-400 text-slate-700 dark:text-slate-200' : 'border-slate-200 dark:border-slate-700 text-slate-400'}`}
            >
              文字标签
            </button>
            <button
              disabled={filteredNodeIds.size === 0}
              onClick={() => exportGraph('svg')}
              className="flex items-center gap-0.5 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-slate-700 dark:text-slate-200 disabled:opacity-40"
              title="导出当前图谱为矢量 SVG"
            >
              <Download className="w-3 h-3" /> SVG
            </button>
            <button
              disabled={filteredNodeIds.size === 0}
              onClick={() => exportGraph('png')}
              className="flex items-center gap-0.5 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-slate-700 dark:text-slate-200 disabled:opacity-40"
              title="导出高清 2x PNG 图片"
            >
              <Download className="w-3 h-3" /> PNG
            </button>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-500 mr-2">
            <span className="flex items-center gap-1">
              <i className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> 已读({data.stats.done})
            </span>
            <span className="flex items-center gap-1">
              <i className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" /> 精读中({data.stats.reading})
            </span>
            <span className="flex items-center gap-1">
              <i className="w-2.5 h-2.5 rounded-full bg-slate-400 inline-block" /> 未读({data.stats.unread})
            </span>
          </div>
          <button
            onClick={() => setZoom((z) => Math.max(0.45, +(z - 0.12).toFixed(2)))}
            className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200"
            title="缩小"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setZoom((z) => Math.min(2.0, +(z + 0.12).toFixed(2)))}
            className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200"
            title="放大"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              setZoom(0.88);
              setPan({ x: 0, y: 0 });
              loadGraph();
            }}
            className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200"
            title="重置视图与刷新"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main SVG Canvas + Node Inspector */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        <div
          className="flex-1 h-full cursor-grab active:cursor-grabbing overflow-hidden"
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.max(0.4, Math.min(2.2, +(z - e.deltaY * 0.0008).toFixed(3))));
          }}
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest('g[data-node]')) return;
            dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
          }}
          onMouseMove={(e) => {
            if (!dragRef.current) return;
            setPan({
              x: dragRef.current.px + (e.clientX - dragRef.current.x),
              y: dragRef.current.py + (e.clientY - dragRef.current.y),
            });
          }}
          onMouseUp={() => {
            dragRef.current = null;
          }}
        >
          <svg ref={svgRef} className="w-full h-full">
            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Edges */}
              {visibleEdges.map((e, idx) => {
                const p1 = layout.positions.get(e.source);
                const p2 = layout.positions.get(e.target);
                if (!p1 || !p2) return null;
                const active =
                  hoveredId === e.source ||
                  hoveredId === e.target ||
                  selectedNode?.id === e.source ||
                  selectedNode?.id === e.target;
                const dimmed = focusedNeighborIds && !active;
                return (
                  <line
                    key={idx}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={e.kind === 'wikilink' ? '#f59e0b' : active ? p1.color : '#94a3b8'}
                    strokeOpacity={dimmed ? 0.08 : active ? 0.85 : e.kind === 'wikilink' ? 0.65 : 0.32}
                    strokeWidth={e.kind === 'wikilink' ? 2 : active ? 2 : 1.2}
                    strokeDasharray={e.kind === 'wikilink' ? '5 3' : undefined}
                  />
                );
              })}

              {/* Nodes */}
              {data.nodes.map((n) => {
                if (!filteredNodeIds.has(n.id)) return null;
                const pos = layout.positions.get(n.id);
                if (!pos) return null;

                if (n.kind === 'topic') {
                  return (
                    <g
                      key={n.id}
                      data-node="1"
                      transform={`translate(${pos.x}, ${pos.y})`}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredId(n.id)}
                      onMouseLeave={() => setHoveredId(null)}
                      onClick={() =>
                        setSelectedTopic(selectedTopic === n.label ? 'ALL' : n.label)
                      }
                    >
                      <circle r={24} fill={pos.color} fillOpacity={0.18} stroke={pos.color} strokeWidth={2.2} />
                      <text
                        textAnchor="middle"
                        dy="0.35em"
                        className="text-[11px] font-bold fill-slate-800 dark:fill-slate-100 select-none"
                      >
                        {n.label}
                      </text>
                    </g>
                  );
                }

                const statusFill =
                  n.status === 'done'
                    ? '#10b981'
                    : n.status === 'reading'
                      ? '#f59e0b'
                      : '#ffffff';
                const isSelected = selectedNode?.id === n.id;

                return (
                  <g
                    key={n.id}
                    data-node="1"
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={focusedNeighborIds && !focusedNeighborIds.has(n.id) ? 0.2 : 1}
                    className="cursor-pointer transition-opacity"
                    onMouseEnter={() => setHoveredId(n.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => setSelectedNode(isSelected ? null : n)}
                    onDoubleClick={() => {
                      if (n.paper) onOpenPaper(n.paper);
                    }}
                  >
                    <circle
                      r={isSelected ? 12 : 9}
                      fill={statusFill}
                      stroke={pos.color}
                      strokeWidth={isSelected ? 3.5 : 2.2}
                    />
                    {showLabels && (
                      <text
                        y={21}
                        textAnchor="middle"
                        className="text-[10px] font-medium fill-slate-700 dark:fill-slate-200 select-none"
                      >
                        {n.short_label || n.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        </div>

        {/* Selected Paper Quick Card */}
        {selectedNode && selectedNode.kind === 'paper' && selectedNode.paper && (
          <div className="w-80 shrink-0 bg-white dark:bg-[#161B24] border-l border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between shadow-lg">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 text-[11px] font-medium">
                  {selectedNode.topic}
                </span>
                {selectedNode.venue && (
                  <span className="text-[11px] text-slate-500">{selectedNode.venue}</span>
                )}
              </div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 leading-snug">
                {selectedNode.label}
              </h3>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>
                  状态：
                  {selectedNode.status === 'done'
                    ? '🟢 已读完'
                    : selectedNode.status === 'reading'
                      ? '🟡 精读中'
                      : '⚪ 未读'}
                </span>
                <span>·</span>
                <span>{selectedNode.has_en_pdf ? '已有英文 PDF' : '未绑定 PDF'}</span>
              </div>
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  直接关联 ({(neighborMap.get(selectedNode.id) || []).length})
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {(neighborMap.get(selectedNode.id) || []).map((nb, idx) => (
                    <div key={idx} className="text-xs flex items-center justify-between gap-2 py-1 px-2 rounded bg-slate-50 dark:bg-slate-900">
                      <span className="truncate text-slate-700 dark:text-slate-200">{nb.label}</span>
                      <span className="shrink-0 text-[11px] text-indigo-500">{nb.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                双击节点直接打开双栏阅读，再次单击可取消聚焦。
              </p>
            </div>

            <button
              onClick={() => onOpenPaper(selectedNode.paper!)}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm"
            >
              <BookOpen className="w-4 h-4" />
              打开双栏精读
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

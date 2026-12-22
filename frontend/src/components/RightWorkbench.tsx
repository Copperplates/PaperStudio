import {useNotebook,useStored} from '../useNotebook';
import type {AppSettings,LibrarySearchHit} from '../types';
import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  Check,
  Eye,
  Info,
  Pencil,
  PlusCircle,
  Save,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { ChatMessage, NoteData, PaperItem } from '../types';

interface RightWorkbenchProps {
  language:'en'|'zh';
  jump:LibrarySearchHit|null;
  onConsumed:()=>void;
  paper: PaperItem | null;
  currentPage: number;
  selectedText: string;
  snipImage: string | null;
  onClearSelection: () => void;
  pendingAiTrigger: { preset: string; text: string; ts: number } | null;
  pendingNoteAppend: { snippet: string; ts: number } | null;
  onStatusChanged: (paperId: string, status: string) => void;
  onPaperMetaUpdated?: (updates: Partial<PaperItem>) => void;
  onNotify: (msg: string) => void;
}

const PRESET_BUTTONS = [
  { key: 'explain', label: '通俗拆解公式/段落' },
  { key: 'compare_thesis', label: '对比我的研究' },
  { key: 'key_points', label: '提炼贡献与局限' },
  { key: 'defense_qa', label: '模拟审稿/答辩追问' },
];

export const RightWorkbench: React.FC<RightWorkbenchProps> = ({
  paper,
  currentPage,
  selectedText,
  snipImage,
  onClearSelection,
  pendingAiTrigger,
  pendingNoteAppend,
  language,jump,onConsumed,
  onPaperMetaUpdated,
  onNotify,
}) => {
  const key='work:'+paper?.id;
  const [tab,setTab]=useStored<'ai'|'notes'|'info'>(key+':tab','ai');
  const [details,setDetails]=useState({kind:paper?.kind||'',date:paper?.date||'',volume:paper?.volume||'',issue:paper?.issue||'',pages:paper?.pages||'',doi:paper?.doi||''});
  const [config,setConfig]=useState<AppSettings>();
  const [usePage,setUsePage]=useState(true);
  const [useProfile,setUseProfile]=useState(true);
  const [useText,setUseText]=useState(true);
  const [useImage,setUseImage]=useState(true);
  const [hasPage,setHasPage]=useState(false);
  const pagePath=language==='zh'?paper?.zh_pdf:paper?.en_pdf;
  const controller=useRef<AbortController>();
  const consumed=useRef(0);
  useEffect(()=>{
    const refresh=()=>api.getSettings().then(setConfig).catch(()=>{});
    refresh();
    window.addEventListener('settings-saved',refresh);
    return ()=>{window.removeEventListener('settings-saved',refresh);controller.current?.abort()};
  },[]);
  useEffect(()=>{
    let active=true;
    setHasPage(false);
    if(pagePath)fetch('/api/pdf/context?path='+encodeURIComponent(pagePath)+'&page='+currentPage).then(res=>res.json()).then(data=>{if(active)setHasPage(!!data.available)}).catch(()=>{});
    return ()=>{active=false};
  },[pagePath,currentPage]);
  useEffect(()=>{if(jump?.source==='note')setTab('notes');if(jump?.source==='title')setTab('info')},[jump]);

  // Metadata Info tab state (Zotero style)
  const [metaTitle, setMetaTitle] = useState('');
  const [metaAuthors, setMetaAuthors] = useState('');
  const [metaVenue, setMetaVenue] = useState('');
  const [metaTopic, setMetaTopic] = useState('');
  const [metaPriority, setMetaPriority] = useState('');
  const [metaUrl, setMetaUrl] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  // AI Chat state
  const [messages, setMessages] = useStored<ChatMessage[]>(key+':chat',[]);
  const [input, setInput] = useStored(key+':input','');
  const [streaming, setStreaming] = useState(false);
  const [showPresets, setShowPresets] = useState(false);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const autoFollowRef = useRef(true);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const book=useNotebook(paper?.id||'');
  const note=book.note;
  const noteContent=book.draft?.content||'';
  const noteStatus=book.draft?.status||'unread';
  const dirty=book.dirty;
  const [noteView,setNoteView]=useState<'edit'|'split'|'preview'>('edit');
  const noteAreaRef=useRef<HTMLTextAreaElement>(null);
  const savingNote=book.message==='正在保存';
  useEffect(()=>{
    if(!paper)return;
    setMetaTitle(paper.title);
    setMetaAuthors(paper.authors||'');
    setMetaVenue(paper.venue||'');
    setMetaTopic(paper.topic||'');
    setMetaPriority(paper.priority||'');
    setMetaUrl(paper.url||'');
  },[paper?.id]);
  useEffect(()=>{
    if(pendingNoteAppend){setTab('notes');onConsumed()}
    if(pendingAiTrigger&&config&&consumed.current!==pendingAiTrigger.ts){
      consumed.current=pendingAiTrigger.ts;
      setTab('ai');
      void sendMessage('',pendingAiTrigger.preset,pendingAiTrigger.text);
      onConsumed();
    }
  },[pendingNoteAppend,pendingAiTrigger,config]);

  useEffect(() => {
    if (autoFollowRef.current) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const insertFormat = (before: string, after = '') => {
    const el = noteAreaRef.current;
    if (!el || !book.draft) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = noteContent.slice(start, end);
    const next = noteContent.slice(0, start) + before + selected + after + noteContent.slice(end);
    book.edit({ content: next });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const sendMessage = async (
    userText: string,
    preset?: string,
    overrideSelected?: string,
  ) => {
    if (!paper || streaming) return;
    if(!config?.has_key){onNotify('请先配置 AI 密钥，仍可使用本地笔记和 Antigravity');return}
    if(snipImage&&useImage&&!config.llm_vision_enabled){onNotify('未开启看图，请配置视觉模型或取消发送截图');return}
    const sel = useText?(overrideSelected ?? selectedText):'';
    controller.current=new AbortController();
    const displayUser =
      userText.trim() ||
      (preset ? `[快捷指令] ${PRESET_BUTTONS.find((b) => b.key === preset)?.label || preset}` : '');
    if (!displayUser) return;

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: 'user', content: displayUser, action:preset },
      { role: 'assistant', content: '',page:currentPage },
    ];
    setMessages(nextMessages);
    setInput('');
    setStreaming(true);

    try {
      await api.streamChat(
        {
          paper_id: paper.id,
          paper_title: paper.title,
          paper_venue: paper.venue,
          page_num: currentPage,
          en_pdf_path: pagePath, include_page:usePage, include_profile:useProfile,
          selected_text: sel,
          messages: nextMessages.slice(0, -1).filter(message=>!message.error&&message.content).map(({role,content})=>({role,content})),
          preset,
          image_base64: useImage?snipImage:null,
        },
        (token) => {
          setMessages((prev) => {
            const copy = [...prev];
            const last = copy[copy.length - 1];
            if (last && last.role === 'assistant') {
              copy[copy.length - 1] = { ...last, error:last.error||/❌|⚠️/.test(token),content:last.content+token };
            }
            return copy;
          });
        }, controller.current.signal,
      );
    } catch (e: unknown) {
      if(controller.current?.signal.aborted){setMessages(prev=>prev.filter(message=>message.content));return}
      setMessages((prev) => {
        const copy = [...prev];
        copy[copy.length - 1] = {
          role: 'assistant',
          error:true, content: `❌ 请求出错：${(e as Error).message}`,
        };
        return copy;
      });
    } finally {
      setStreaming(false);
    }
  };

  const handleBridgeAntigravity = async () => {
    if (!paper) return;
    try {
      const res = await api.sendToAntigravity({
        paper_id: paper.id,
        paper_title: paper.title,
        paper_venue: paper.venue,
        page_num: currentPage,
        en_pdf_path: pagePath,
        selected_text: selectedText,
        question: input.trim(),
        image_base64: snipImage,
      });
      try {
        await navigator.clipboard.writeText(res.clipboard_prompt);
        onNotify('已准备好提问内容，请切换到 Antigravity 粘贴');
      } catch {
        onNotify(`已准备好提问内容：${res.clipboard_prompt}`);
      }
    } catch (e: unknown) {
      onNotify(`发送失败: ${(e as Error).message}`);
    }
  };

  const handleSaveNote=(status?:string)=>{
    if(status)book.edit({status});
    void book.save();
  };
  const appendAiToNote=(content:string,page?:number)=>{
    book.append('### AI 伴读摘录（第 '+(page||currentPage)+' 页）\n\n'+content);
    setTab('notes');
  };

  const handleSaveMetadata = async () => {
    if (!paper) return;
    setSavingMeta(true);
    try {
      await api.updateMetadata({ ...details,
        paper_id: paper.id,
        title: metaTitle,
        authors: metaAuthors,
        venue: metaVenue,
        topic: metaTopic,
        priority: metaPriority,
        url: metaUrl,
      });
      onPaperMetaUpdated?.({ ...details,
        title: metaTitle,
        authors: metaAuthors,
        venue: metaVenue,
        topic: metaTopic,
        priority: metaPriority,
        url: metaUrl,
      });
      onNotify('文献元数据已保存并同步！');
    } catch (e: unknown) {
      onNotify(`保存元数据失败: ${(e as Error).message}`);
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <aside className="w-full h-full flex flex-col bg-[#FAF9F6] dark:bg-[#131720]">
      {/* Tabs */}
      <div className="p-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-1">
        <button
          onClick={() => setTab('ai')}
          className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition ${
            tab === 'ai'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>AI 伴读</span>
        </button>
        <button
          onClick={() => setTab('notes')}
          className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition ${
            tab === 'notes'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
          }`}
        >
          <StickyNote className="w-3.5 h-3.5" />
          <span>笔记{dirty ? ' •' : ''}</span>
        </button>
        <button
          onClick={() => setTab('info')}
          className={`px-2.5 flex items-center justify-center gap-1 py-1.5 rounded-md text-xs font-medium transition ${
            tab === 'info'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
          }`}
          title="Zotero 风格文献元数据与属性编辑"
        >
          <Info className="w-3.5 h-3.5" />
          <span>信息</span>
        </button>
      </div>

      {/* TAB 1: AI TUTOR */}
      {tab === 'ai' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Context Banner + Presets */}
          <div className="p-2.5 border-b border-slate-200/70 dark:border-slate-800 space-y-2 bg-white/60 dark:bg-slate-900/40">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <button onClick={()=>window.dispatchEvent(new Event('configure-ai'))}>{config?.has_key?'发送范围 · '+config.llm_model:'配置 AI'}</button>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleBridgeAntigravity}
                  disabled={!paper}
                  className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 hover:bg-amber-200 font-medium disabled:opacity-40"
                  title="复制本地提问指令，切换到 Antigravity 粘贴"
                >
                  准备 Antigravity 提问
                </button>
                {messages.length > 0 && (
                  <button
                    onClick={() => setMessages([])}
                    className="text-slate-400 hover:text-rose-500"
                    title="清空对话"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {hasPage&&<label><input type="checkbox" checked={usePage} onChange={()=>setUsePage(!usePage)}/> {language==='zh'?'译文':'原文'}第 {currentPage} 页</label>}
              {config?.has_profile&&<label><input type="checkbox" checked={useProfile} onChange={()=>setUseProfile(!useProfile)}/> 研究背景</label>}
              {selectedText&&<label><input type="checkbox" checked={useText} onChange={()=>setUseText(!useText)}/> 选文 {selectedText.length} 字</label>}
              {snipImage&&<label><input type="checkbox" checked={useImage} onChange={()=>setUseImage(!useImage)}/> {config?.llm_vision_enabled?'截图':'未开启看图'}</label>}
              {streaming&&<button onClick={()=>controller.current?.abort()}>停止回答</button>}
            </div>
            {(selectedText || snipImage) && (
              <div className="p-2 rounded-md bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800 text-[11px] text-indigo-900 dark:text-indigo-200 flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  {snipImage && (
                    <img
                      src={snipImage}
                      alt="框选截图"
                      className="h-10 w-auto max-w-[72px] rounded border border-indigo-300 bg-white object-contain shrink-0"
                    />
                  )}
                  <span className="line-clamp-3 leading-relaxed">
                    <strong>{snipImage ? '已框选：' : '已划选：'}</strong>
                    {selectedText}
                  </span>
                </div>
                <button
                  onClick={onClearSelection}
                  className="text-indigo-400 hover:text-indigo-600 shrink-0"
                >
                  ✕
                </button>
              </div>
            )}

            {(messages.length === 0 || showPresets) ? (
              <div className="flex flex-wrap gap-1">
                {PRESET_BUTTONS.map((b) => (
                  <button
                    key={b.key}
                    disabled={!paper || streaming}
                    onClick={() => {
                      setShowPresets(false);
                      void sendMessage('', b.key);
                    }}
                    className="px-2 py-1 rounded-md text-xs bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-slate-700 dark:text-slate-300 transition disabled:opacity-40"
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            ) : (
              <button
                onClick={() => setShowPresets(true)}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
              >
                展开快捷问题 ▾
              </button>
            )}
          </div>

          {/* Chat Stream */}
          <div
            ref={chatScrollRef}
            onScroll={() => {
              const el = chatScrollRef.current;
              if (!el) return;
              const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
              autoFollowRef.current = nearBottom;
            }}
            className="flex-1 overflow-y-auto p-3 space-y-3"
          >
            {messages.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-10 px-4 leading-relaxed">
                在左侧 PDF 划选任意公式或段落（或切换「框选范围」截取架构图），再点击上方快捷指令或直接提问，AI 会结合你的研究背景实时拆解。
              </div>
            ) : (
              messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl p-3 text-xs ${
                    m.role === 'user'
                      ? 'bg-indigo-600 text-white ml-6'
                      : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 mr-2'
                  }`}
                >
                  {m.role === 'user' ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                  ) : (
                    <>
                      <div className="ai-markdown">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm, remarkMath]}
                          rehypePlugins={[rehypeKatex]}
                        >
                          {m.content || (streaming ? '思考中...' : '')}
                        </ReactMarkdown>
                      </div>
                      {m.content&&!streaming&&<div className="flex gap-3 text-indigo-500"><button onClick={()=>navigator.clipboard.writeText(m.content)}>复制</button><button onClick={()=>sendMessage(messages[idx-1]?.content||'',messages[idx-1]?.action)}>重新生成</button></div>}
                      {m.content && !m.error && !streaming && (
                        <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                          <button
                            onClick={() => appendAiToNote(m.content,m.page)}
                            className="flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            <PlusCircle className="w-3 h-3" /> 写入笔记
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Input Box */}
          <div className="p-2.5 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161B24]">
            <div className="flex items-end gap-1.5">
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    sendMessage(input);
                  }
                }}
                placeholder="输入不懂的地方（Enter 发送，Shift+Enter 换行）..."
                className="flex-1 resize-none px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-indigo-500"
              />
              <button
                disabled={!paper || streaming || !input.trim()}
                onClick={() => sendMessage(input)}
                className="p-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                title="发送"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LIVE MARKDOWN NOTES */}
      {tab === 'notes' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-2.5 py-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
            <select
              value={noteStatus}
              onChange={(e) => {
                
                handleSaveNote(e.target.value);
              }}
              className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
            >
              <option value="unread">⚪ 未读</option>
              <option value="reading">🟡 精读中</option>
              <option value="done">🟢 已读完</option>
            </select>

            <div className="flex items-center gap-1">
              <div className="flex items-center rounded bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px]">
                {(['edit', 'split', 'preview'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setNoteView(m)}
                    className={`px-2 py-0.5 rounded transition ${
                      noteView === m
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-sm font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    {m === 'edit' ? '编辑' : m === 'split' ? '分屏' : '预览'}
                  </button>
                ))}
              </div>
              <button
                disabled={!paper || !book.draft || savingNote}
                onClick={() => handleSaveNote()}
                className="flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium disabled:opacity-50"
              >
                {dirty ? <Save className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                <span>{savingNote ? '保存中' : dirty ? '保存' : '已保存'}</span>
              </button>
            </div>
          </div>

          {noteView !== 'preview' && (
            <div className="px-2.5 py-1 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
              <button onClick={() => insertFormat('**', '**')} className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 font-bold" title="加粗">B</button>
              <button onClick={() => insertFormat('*', '*')} className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 italic" title="斜体">I</button>
              <button onClick={() => insertFormat('### ')} className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800" title="三级标题">H3</button>
              <button onClick={() => insertFormat('- ')} className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800" title="列表">•</button>
              <button onClick={() => insertFormat('> ')} className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800" title="引用">“</button>
              <button
                onClick={() => insertFormat(`[p.${currentPage}] `)}
                className="ml-auto px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 text-[11px]"
                title="插入当前页码锚点，预览时点击可跳回原文"
              >
                插入页码 p.{currentPage}
              </button>
            </div>
          )}

          <div className="px-3 py-1 text-xs">{book.message}</div>
          {book.conflict&&<div className="p-3 bg-amber-100 text-slate-900 text-xs">
            文件在外部有更新，请比较后选择
            <pre className="max-h-32 whitespace-pre-wrap overflow-auto">{book.conflict.content}</pre>
            <button className="mr-4 underline" onClick={()=>book.resolve(true)}>保留草稿并备份文件</button>
            <button onClick={()=>book.resolve(false)}>采用文件版本</button>
          </div>}
          {note && (
            <div className="px-3 py-1 text-[10px] text-slate-400 truncate border-b border-slate-100 dark:border-slate-800/80">
              {note.is_vault ? '笔记库 · ' : '📄 本地笔记: '}
              {note.path}
            </div>
          )}

          <div className={`flex-1 min-h-0 overflow-hidden ${noteView === 'split' ? 'grid grid-rows-2 divide-y divide-slate-200 dark:divide-slate-800' : 'flex flex-col'}`}>
            {noteView !== 'preview' && (
              <textarea
                ref={noteAreaRef}
                disabled={!book.draft}
                value={noteContent}
                onChange={(e) => {
                  book.edit({ content: e.target.value });
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    handleSaveNote();
                  }
                }}
                placeholder="在此记录精读笔记（支持 Markdown 与 LaTeX 公式，自动保存，Ctrl+S 立即保存）..."
                className="w-full h-full resize-none p-3.5 text-sm font-mono leading-relaxed bg-transparent text-slate-800 dark:text-slate-100 focus:outline-none overflow-auto"
              />
            )}
            {noteView !== 'edit' && (
              <div
                onClick={(e) => {
                  const text = (e.target as HTMLElement)?.textContent || '';
                  const m = text.match(/\[?p\.(\d+)\]?|第\s*(\d+)\s*页/);
                  const pg = Number(m?.[1] || m?.[2]);
                  if (pg >= 1) {
                    window.dispatchEvent(new CustomEvent('jump-pdf-page', { detail: pg }));
                  }
                }}
                className="p-3.5 text-sm ai-markdown text-slate-800 dark:text-slate-100 overflow-auto h-full"
              >
                <ReactMarkdown
                  remarkPlugins={[remarkGfm, remarkMath]}
                  rehypePlugins={[rehypeKatex]}
                >
                  {noteContent}
                </ReactMarkdown>
              </div>
            )}
          </div>
        </div>
      )}
      {/* TAB 3: ZOTERO-STYLE ITEM INFO */}
      {tab === 'info' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
          {!paper ? (
            <div className="text-slate-400 text-center py-8">请先选择一篇论文</div>
          ) : (
            <>
              <div className="px-2.5 py-1.5 rounded-md bg-slate-100 dark:bg-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400">
                {paper.source_type === 'zotero'
                  ? '存储位置：PaperStudio 本地覆盖（不会修改 Zotero 原始数据库）'
                  : paper.source_type === 'vault'
                    ? '存储位置：Markdown 笔记文件 Frontmatter（与本地库同步）'
                    : '存储位置：PaperStudio 本地文献索引'}
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">标题 (Title)</label>
                <textarea
                  rows={2}
                  value={metaTitle}
                  onChange={(e) => setMetaTitle(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">作者 (Authors)</label>
                <input
                  value={metaAuthors}
                  onChange={(e) => setMetaAuthors(e.target.value)}
                  placeholder="例如：Author A, Author B"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">出处 / 会议</label>
                  <input
                    value={metaVenue}
                    onChange={(e) => setMetaVenue(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">优先级</label>
                  <input
                    value={metaPriority}
                    onChange={(e) => setMetaPriority(e.target.value)}
                    placeholder="重点 / 普通 / 稍后"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">研究主题 / 模块 (Topic)</label>
                <input
                  value={metaTopic}
                  onChange={(e) => setMetaTopic(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">原文链接 / DOI</label>
                <input
                  value={metaUrl}
                  onChange={(e) => setMetaUrl(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                />
              </div>
              <select value={details.kind} className="w-full bg-transparent" onChange={event=>setDetails({...details,kind:event.target.value})}><option value="">选择文献类型</option><option value="journalArticle">期刊</option><option value="conferencePaper">会议</option><option value="thesis">学位论文</option><option value="preprint">预印本</option><option value="book">图书</option></select>
                {(['date','doi','volume','issue','pages'] as const).map(field=><label className="block" key={field}>{({date:'年份',doi:'DOI',volume:'卷',issue:'期',pages:'页码'})[field]}<input className="w-full border bg-transparent p-2 rounded" value={details[field]} onChange={event=>setDetails({...details,[field]:event.target.value})}/></label>)}
                <button
                  disabled={savingMeta}
                onClick={handleSaveMetadata}
                className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium disabled:opacity-50"
              >
                {savingMeta ? '保存中...' : '保存元数据到文献库'}
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
};

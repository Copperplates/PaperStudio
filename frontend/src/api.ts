import type {
  AppSettings,
  BookmarkItem,
  ChatMessage,
  GlossaryTerm,
  KnowledgeGraphData,
  LibrarySearchHit,
  MatrixStore,
  NoteData,
  PaperItem,
  PdfHighlight,
  PdfHighlightRect,
  PdfSearchMatch,
  PdfTocItem,
  ReadingProgressItem,
  TranslationStatus,
  ZoteroLibrary,
} from './types';

export function friendly(message:string) {
  if (/401|403|unauthoriz|invalid api key/i.test(message)) return '密钥无效或没有权限，请检查 AI 设置';
  if (/timeout|timed out|超时|504/i.test(message)) return '等待超时，请稍后重试';
  if (/failed to fetch|network|connection refused|load failed/i.test(message)) return '连接失败，请检查网络或重新启动 PaperStudio';
  if (/pdf2zh|pymupdf_llm/i.test(message)) return '翻译引擎不可用，请在设置中切换到内置翻译';
  if (/404|不存在|已移动/.test(message)) return '找不到文件，请重新选择文件或连接文献库';
  if (/HTTP 5|internal server error/i.test(message)) return '服务暂时不可用，请稍后重试';
  return message;
}
export async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init).catch(()=>{throw new Error(friendly('Failed to fetch'))});
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      msg = err.detail || err.message || msg;
    } catch {
      // ignore
    }
    throw Object.assign(new Error(friendly(typeof msg === 'string' ? msg : '请检查输入内容')), {status:res.status});
  }
  return res.json() as Promise<T>;
}

export type MatchReview={paper_id:string; title:string;lang:'en'|'zh'; choices:{title:string;path:string}[]};
export const api = {
  getSettings: () => jsonFetch<AppSettings>('/api/settings'),
  saveSettings: (data: Partial<AppSettings>) =>
    jsonFetch<AppSettings>('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  testLlm: (base_url: string, api_key: string, model: string, vision=false) =>
    jsonFetch<{ ok: boolean; message: string }>('/api/settings/test-llm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base_url, api_key, model, vision }),
    }),

  getVaultPapers: () => jsonFetch<{ papers: PaperItem[]; count: number }>('/api/vault/papers'),
  getZoteroLibrary: () => jsonFetch<ZoteroLibrary>('/api/zotero/library'),
  autoMatchZoteroToVault: () =>
    jsonFetch<{ ok: boolean; matched: number; message: string; review:MatchReview[] }>('/api/zotero/auto-match-vault', {
      method: 'POST',
    }),
  importFolder: (folder_path: string) =>
    jsonFetch<{ ok: boolean; count: number; duplicates: number; failed:string[]; items: PaperItem[] }>('/api/pdf/import-folder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder_path }),
    }),

  getNote: (paperId: string) =>
    jsonFetch<NoteData>(`/api/notes?paper_id=${encodeURIComponent(paperId)}`),
  saveNote: (payload: {
    paper_id: string;
    content?: string;
    status?: string;
    append_snippet?: string;
    revision?: string;
  }) =>
    jsonFetch<NoteData>('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  pdfFileUrl: (absPath: string, version?: number) =>
    `/api/pdf/file?path=${encodeURIComponent(absPath)}${version ? `&v=${version}` : ''}`,

  bindPdf: (paper_id: string, lang: 'en' | 'zh', file_path: string) =>
    jsonFetch<{ id:string; en_pdf?: string; zh_pdf?: string }>('/api/pdf/bind', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paper_id, lang, file_path }),
    }),

  uploadPdf: async (paperId: string, lang: 'en' | 'zh', file: File) => {
    const fd = new FormData();
    fd.append('paper_id', paperId);
    fd.append('lang', lang);
    fd.append('file', file);
    return jsonFetch<{ id:string; ok: boolean; path: string; en_pdf?: string; zh_pdf?: string }>(
      '/api/pdf/upload',
      { method: 'POST', body: fd },
    );
  },

  downloadArxiv: (paper_id: string, url: string, title = '') =>
    jsonFetch<{ id:string; ok: boolean; path: string; en_pdf?: string; zh_pdf?: string }>(
      '/api/pdf/download-arxiv',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paper_id, url, title }),
      },
    ),

  startTranslate: (
    paper_id: string,
    en_pdf_path?: string | null,
    start_page?: number,
    end_page?: number,
  ) =>
    jsonFetch<TranslationStatus>('/api/pdf/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paper_id, en_pdf_path, start_page, end_page }),
    }),

  searchInPdf: (absPath: string, q: string) =>
    jsonFetch<{ matches: PdfSearchMatch[] }>(
      `/api/pdf/search?path=${encodeURIComponent(absPath)}&q=${encodeURIComponent(q)}`,
    ),

  listHighlights: (paperId: string) =>
    jsonFetch<{ items: PdfHighlight[] }>(
      `/api/highlights?paper_id=${encodeURIComponent(paperId)}`,
    ),

  addHighlight: (payload: {
    paper_id: string;
    lang: 'en' | 'zh';
    page: number;
    color: 'yellow' | 'green' | 'red' | 'blue';
    text: string;
    rects: PdfHighlightRect[];
    note?: string;
  }) =>
    jsonFetch<{ ok: boolean; item: PdfHighlight }>('/api/highlights', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteHighlight: (paperId: string, highlightId: string) =>
    jsonFetch<{ ok: boolean; items: PdfHighlight[] }>(
      `/api/highlights/${encodeURIComponent(highlightId)}?paper_id=${encodeURIComponent(paperId)}`,
      { method: 'DELETE' },
    ),

  updateHighlightNote: (paper_id: string, highlightId: string, note: string) =>
    jsonFetch<{ ok: boolean; items: PdfHighlight[] }>(
      `/api/highlights/${encodeURIComponent(highlightId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paper_id, note }),
      },
    ),

  updateMetadata: (payload: {
    paper_id: string;
    title?: string;
    venue?: string;
    topic?: string;
    priority?: string;
    url?: string;
    status?: string;
    tags?: string[];
    authors?: string;
    date?: string; kind?: string; volume?: string; pages?: string; issue?: string; doi?: string;
  }) =>
    jsonFetch<NoteData>('/api/vault/metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  searchLibrary: (q: string) =>
    jsonFetch<{ hits: LibrarySearchHit[] }>(
      `/api/library/search?q=${encodeURIComponent(q)}`,
    ),

  streamLibraryQa: async (query: string, onToken: (token: string) => void, onHits:(hits:LibrarySearchHit[])=>void) => {
    const res = await fetch('/api/library/qa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') return;
        try {
          const parsed = JSON.parse(data);
          if (parsed.hits) onHits(parsed.hits);
          if (parsed.token) onToken(parsed.token);
        } catch {}
      }
    }
  },

  getTranslateStatus: (paperId: string) =>
    jsonFetch<TranslationStatus>(
      `/api/pdf/translate-status?paper_id=${encodeURIComponent(paperId)}`,
    ),

  checkTranslateReady: (pdf2zh_path: string, engine: string, provider: string) =>
    jsonFetch<{ ready: boolean; pdf2zh_found: boolean; pdf2zh_path: string; summary: string }>(
      `/api/pdf/translate-check?pdf2zh_path=${encodeURIComponent(pdf2zh_path)}&engine=${encodeURIComponent(engine)}&provider=${encodeURIComponent(provider)}`,
    ),

  createDesktopShortcut: () =>
    jsonFetch<{ ok: boolean; path: string; message: string }>('/api/system/create-shortcut', {
      method: 'POST',
    }),

  listBookmarks: (paperId: string) =>
    jsonFetch<{ items: BookmarkItem[] }>(`/api/bookmarks?paper_id=${encodeURIComponent(paperId)}`),
  addBookmark: (paper_id: string, page: number, lang: 'en' | 'zh', note = '') =>
    jsonFetch<{ ok: boolean; item: BookmarkItem }>('/api/bookmarks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paper_id, page, lang, note }),
    }),
  updateBookmark: (paper_id: string, id: string, note: string) =>
    jsonFetch<{ ok: boolean; items: BookmarkItem[] }>(`/api/bookmarks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paper_id, note }),
    }),
  deleteBookmark: (paperId: string, id: string) =>
    jsonFetch<{ ok: boolean; items: BookmarkItem[] }>(
      `/api/bookmarks/${encodeURIComponent(id)}?paper_id=${encodeURIComponent(paperId)}`,
      { method: 'DELETE' },
    ),

  updateProgress: (paper_id: string, page: number, total_pages: number) =>
    jsonFetch<{ ok: boolean; progress: ReadingProgressItem }>('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paper_id, page, total_pages }),
    }),

  previewGlossary: (raw_text: string) =>
    jsonFetch<{ items: GlossaryTerm[]; conflicts: { incoming: GlossaryTerm; existing: GlossaryTerm }[] }>(
      '/api/glossary/preview',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw_text }),
      },
    ),

  previewTemplate: (template: string) =>
    jsonFetch<{ preview: string }>('/api/notes/template-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template }),
    }),

  checkOcr: (path: string, page: number) =>
    jsonFetch<{ has_text: boolean; char_count: number; ocr_available: boolean; cached?: { text: string; weak?: boolean; message?: string } | null }>(
      `/api/ocr/check?path=${encodeURIComponent(path)}&page=${page}`,
    ),
  runOcr: (path: string, page: number) =>
    jsonFetch<{ ok: boolean; available: boolean; text: string; weak?: boolean; message: string }>(
      '/api/ocr/run',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, page }),
      },
    ),
  clearOcrCache: () =>
    jsonFetch<{ ok: boolean; message: string }>('/api/ocr/clear-cache', { method: 'POST' }),

  getPdfToc: (absPath: string) =>
    jsonFetch<{ items: PdfTocItem[] }>(`/api/pdf/toc?path=${encodeURIComponent(absPath)}`),

  getKnowledgeGraph: () => jsonFetch<KnowledgeGraphData>('/api/graph'),

  getMatrix: () => jsonFetch<MatrixStore>('/api/matrix'),
  saveMatrix: (data: MatrixStore) =>
    jsonFetch<MatrixStore>('/api/matrix/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  extractMatrix: (paper_ids: string[], columns: string[]) =>
    jsonFetch<MatrixStore>('/api/matrix/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paper_ids, columns }),
    }),
  exportMatrix: (paper_ids: string[], format: 'markdown' | 'latex') =>
    jsonFetch<{ text: string }>('/api/matrix/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paper_ids, format }),
    }),

  sendToAntigravity: (payload: {
    paper_id: string;
    paper_title: string;
    paper_venue?: string;
    page_num: number;
    en_pdf_path?: string | null;
    selected_text: string;
    question: string;
    image_base64?: string | null;
  }) =>
    jsonFetch<{ ok: boolean; inbox_path: string; clipboard_prompt: string }>(
      '/api/ai/antigravity-bridge',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  streamChat: async (
    payload: {
      paper_id: string;
      paper_title: string;
      paper_venue?: string;
      page_num: number;
      en_pdf_path?: string | null;
      selected_text: string;
      messages: ChatMessage[];
      include_profile?:boolean; include_page?:boolean;
      preset?: string;
      image_base64?: string | null;
    },
    onToken: (token: string) => void,
    signal?: AbortSignal,
  ) => {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`AI 请求失败 (HTTP ${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const data = trimmed.slice(5).trim();
        if (data === '[DONE]') return;
        try {
          const parsed = JSON.parse(data);
          if (parsed.token) onToken(parsed.token);
        } catch {
          // ignore partial chunks
        }
      }
    }
  },
};

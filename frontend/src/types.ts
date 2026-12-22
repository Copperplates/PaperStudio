export interface PaperItem {
  id: string;
  source_type: 'vault' | 'zotero' | 'local';
  title: string;
  tags?: string[];
  doi?: string; volume?: string; issue?: string; pages?: string; kind?: string;
  venue?: string;
  priority?: string;
  topic?: string;
  status?: string;
  url?: string;
  folder?: string;
  authors?: string;
  date?: string;
  collection_ids?: number[];
  attachments?: { attachment_key: string; filename: string; path: string }[];
  has_en_pdf: boolean;
  has_zh_pdf: boolean;
  en_pdf?: string | null;
  zh_pdf?: string | null;
}

export interface ZoteroCollection {
  id: number;
  name: string;
  parent_id: number | null;
}

export interface ZoteroLibrary {
  available: boolean;
  zotero_dir: string;
  error?: string;
  collections: ZoteroCollection[];
  items: PaperItem[];
}

export interface NoteData {
  revision: string;
  paper_id: string;
  is_vault: boolean;
  path: string;
  status: string;
  content: string;
}

export interface GlossaryTerm {
  source: string;
  target: string;
  aliases?: string;
  priority?: number;
}

export interface ReadingProgressItem {
  last_page: number;
  furthest_page: number;
  total_pages: number;
  last_read_at: string;
}

export interface BookmarkItem {
  id: string;
  paper_id: string;
  page: number;
  lang: 'en' | 'zh';
  note: string;
  created_at: string;
}

export interface AppSettings {
  has_key?: boolean; has_profile?: boolean;
  vault_dir: string;
  zotero_dir: string;
  llm_base_url: string;
  llm_api_key: string;
  llm_model: string;
  llm_vision_enabled: boolean;
  translation_engine: string;
  translation_provider?: 'ai' | 'bing' | 'google';
  pdf2zh_path?: string;
  research_profile_text: string;
  thesis_context_file: string;
  matrix_columns?: string[];
  reader_canvas?: 'default' | 'warm' | 'low_contrast';
  ui_font_scale?: number;
  note_template?: string;
  glossary_enabled?: boolean;
  glossary_terms?: GlossaryTerm[];
  reading_progress?: Record<string, ReadingProgressItem>;
}

export interface GraphNode {
  id: string;
  kind: 'topic' | 'paper';
  label: string;
  short_label?: string;
  count?: number;
  topic?: string;
  venue?: string;
  priority?: string;
  status?: string;
  has_en_pdf?: boolean;
  has_zh_pdf?: boolean;
  paper?: PaperItem;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: 'belongs_to' | 'wikilink' | 'tag';
}

export interface KnowledgeGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  topics: { name: string; count: number }[];
  stats: {
    total_papers: number;
    done: number;
    reading: number;
    unread: number;
  };
}

export interface MatrixStore {
  columns: string[];
  rows: Record<string, Record<string, string>>;
}

export interface PdfTocItem {
  level: number;
  title: string;
  page: number;
}

export interface PdfHighlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfHighlight {
  id: string;
  paper_id: string;
  lang: 'en' | 'zh';
  page: number;
  color: 'yellow' | 'green' | 'red' | 'blue';
  text: string;
  rects: PdfHighlightRect[];
  note?: string;
  created_at?: string;
}

export interface PdfSearchMatch {
  page: number;
  count: number;
  snippet: string;
}

export interface LibrarySearchHit {
  source: string;
  paper: PaperItem;
  paper_id: string;
  title: string;
  venue: string;
  topic: string;
  page: number;
  score: number;
  snippet: string;
}

export interface TranslationStatus {
  failed?: number[]; page_states?: Record<string,string>; original_translation?: string;
  status: 'idle' | 'running' | 'done' | 'error';
  current_page: number;
  total_pages: number;
  message: string;
  engine: string;
  output_path?: string | null;
}

export interface ChatMessage {
  error?: boolean; page?: number; action?:string;
  role: 'user' | 'assistant';
  content: string;
}

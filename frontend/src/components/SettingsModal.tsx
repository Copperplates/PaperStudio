import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, RotateCcw, Search, Trash2, X, XCircle } from 'lucide-react';
import { api } from '../api';
import type { AppSettings, GlossaryTerm } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

type GroupKey = 'reading' | 'library' | 'ai' | 'translation' | 'desktop';

const GROUPS: { key: GroupKey; label: string; keywords: string }[] = [
  { key: 'reading', label: '阅读外观', keywords: '画布 暖色 低对比 字体 缩放 护眼 外观' },
  { key: 'library', label: '文献库与模板', keywords: '笔记库 zotero obsidian 模板 占位符' },
  { key: 'ai', label: 'AI 伴读', keywords: 'api key 密钥 模型 看图 视觉 研究背景 deepseek gemini openai ollama' },
  { key: 'translation', label: '翻译与术语表', keywords: '翻译 引擎 pdf2zh 术语 批量导入 ocr 缓存' },
  { key: 'desktop', label: '桌面与系统', keywords: '快捷方式 桌面 windows 启动' },
];

const API_PRESETS = [
  { name: 'DeepSeek (默认)', base_url: 'https://api.deepseek.com/v1', model: 'deepseekv4.1flash' },
  { name: 'Gemini (OpenAI兼容)', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-2.5-flash' },
  { name: 'OpenAI', base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { name: '本地 Ollama', base_url: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:14b' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose, onSaved }) => {
  const [form, setForm] = useState<AppSettings | null>(null);
  const [group, setGroup] = useState<GroupKey>('reading');
  const [filter, setFilter] = useState('');
  const [forget, setForget] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Template preview
  const [tplPreview, setTplPreview] = useState('');

  // Glossary state
  const [newSrc, setNewSrc] = useState('');
  const [newTgt, setNewTgt] = useState('');
  const [newAliases, setNewAliases] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [bulkConflicts, setBulkConflicts] = useState<number | null>(null);
  const [transCheck, setTransCheck] = useState<{ ready: boolean; pdf2zh_found: boolean; pdf2zh_path: string; summary: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setForget(false);
    setTestResult(null);
    setTplPreview('');
    setBulkConflicts(null);
    api.getSettings().then((s) => {
      setForm(s);
      api.checkTranslateReady(s.pdf2zh_path || '', s.translation_engine, s.translation_provider || 'ai').then(setTransCheck).catch(() => {});
    }).catch(() => {});
  }, [open]);

  const refreshTransCheck = (next: AppSettings) => {
    api.checkTranslateReady(next.pdf2zh_path || '', next.translation_engine, next.translation_provider || 'ai').then(setTransCheck).catch(() => {});
  };

  if (!open || !form) return null;

  const visibleGroups = GROUPS.filter(
    (g) => !filter.trim() || g.label.includes(filter.trim()) || g.keywords.includes(filter.trim().toLowerCase()),
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.saveSettings({
        ...form,
        llm_api_key: forget ? '' : form.llm_api_key || undefined,
      });
      // Immediately apply appearance prefs
      document.documentElement.dataset.canvas = form.reader_canvas || 'default';
      document.documentElement.style.setProperty('--ps-font-scale', String(form.ui_font_scale || 1));
      onSaved();
      onClose();
    } catch {
      setTestResult({ ok: false, message: '保存失败，请检查本机存储与密钥保护服务' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetGroup = () => {
    if (group === 'reading') {
      setForm({ ...form, reader_canvas: 'default', ui_font_scale: 1.0 });
      setTestResult({ ok: true, message: '已恢复「阅读外观」默认设置（不影响密钥与文献绑定）' });
    } else if (group === 'library') {
      setForm({ ...form, note_template: '' });
      setTestResult({ ok: true, message: '已恢复默认笔记模板' });
    } else if (group === 'translation') {
      setForm({ ...form, translation_engine: 'auto', glossary_enabled: false });
      setTestResult({ ok: true, message: '已恢复翻译与术语表默认设置' });
    }
  };

  const handleTest = async (vision = false) => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testLlm(form.llm_base_url, form.llm_api_key, form.llm_model, vision);
      setTestResult(res);
    } catch (e: unknown) {
      setTestResult({ ok: false, message: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const addTerm = () => {
    if (!newSrc.trim() || !newTgt.trim()) return;
    const list: GlossaryTerm[] = [...(form.glossary_terms || [])];
    list.unshift({ source: newSrc.trim(), target: newTgt.trim(), aliases: newAliases.trim(), priority: 1 });
    setForm({ ...form, glossary_terms: list });
    setNewSrc('');
    setNewTgt('');
    setNewAliases('');
  };

  const handleBulkImport = async () => {
    if (!bulkText.trim()) return;
    try {
      const res = await api.previewGlossary(bulkText);
      setBulkConflicts(res.conflicts.length);
      const existing = new Map((form.glossary_terms || []).map((t) => [t.source.toLowerCase(), t]));
      for (const item of res.items) {
        existing.set(item.source.toLowerCase(), item);
      }
      setForm({ ...form, glossary_terms: Array.from(existing.values()) });
      setBulkText('');
      setTestResult({
        ok: true,
        message: `已导入 ${res.items.length} 条术语（覆盖 ${res.conflicts.length} 条同名术语）`,
      });
    } catch (e: unknown) {
      setTestResult({ ok: false, message: (e as Error).message });
    }
  };

  return (
    <div data-settings role="dialog" aria-label="设置" className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#161B24] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100 shrink-0">
            PaperStudio 设置
          </h3>
          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="搜索设置项..."
              className="w-full pl-8 pr-2.5 py-1 text-xs rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" title="关闭">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Left Groups + Right Content */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <nav className="w-40 shrink-0 border-r border-slate-200 dark:border-slate-800 p-2 space-y-1 bg-slate-50/70 dark:bg-slate-900/40 text-xs">
            {visibleGroups.map((g) => (
              <button
                key={g.key}
                onClick={() => setGroup(g.key)}
                className={`w-full text-left px-3 py-2 rounded-lg font-medium transition ${
                  group === g.key
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {g.label}
              </button>
            ))}
          </nav>

          <div className="flex-1 p-5 space-y-4 text-xs overflow-y-auto">
            {/* GROUP 1: READING APPEARANCE (P2-01) */}
            {group === 'reading' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <strong className="text-sm text-slate-800 dark:text-slate-100">阅读外观偏好</strong>
                  <button onClick={handleResetGroup} className="flex items-center gap-1 text-slate-500 hover:text-indigo-600">
                    <RotateCcw className="w-3.5 h-3.5" /> 恢复本组默认
                  </button>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-2">
                    阅读画布底色（不改变 PDF 正文原图像素）
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['default', '标准灰白', '#e6e4dd'],
                        ['warm', '柔和暖纸', '#ede5d4'],
                        ['low_contrast', '低对比护眼', '#dfe3e8'],
                      ] as const
                    ).map(([id, label, swatch]) => (
                      <button
                        key={id}
                        onClick={() => setForm({ ...form, reader_canvas: id })}
                        className={`p-2.5 rounded-lg border text-left transition flex items-center gap-2 ${
                          (form.reader_canvas || 'default') === id
                            ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 font-semibold'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full border border-slate-300 shrink-0" style={{ background: swatch }} />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-2">
                    笔记与 AI 伴读字号缩放 ({Math.round((form.ui_font_scale || 1) * 100)}%)
                  </label>
                  <div className="flex items-center gap-2">
                    {[0.92, 1.0, 1.08, 1.16].map((sc) => (
                      <button
                        key={sc}
                        onClick={() => setForm({ ...form, ui_font_scale: sc })}
                        className={`px-3 py-1.5 rounded-md border ${
                          Math.abs((form.ui_font_scale || 1) - sc) < 0.02
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {Math.round(sc * 100)}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* GROUP 2: LIBRARY & NOTE TEMPLATE (P2-05) */}
            {group === 'library' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <strong className="text-sm text-slate-800 dark:text-slate-100">文献库与新建笔记模板</strong>
                  <button onClick={handleResetGroup} className="flex items-center gap-1 text-slate-500 hover:text-indigo-600">
                    <RotateCcw className="w-3.5 h-3.5" /> 恢复默认模板
                  </button>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Markdown 笔记库目录（兼容 Obsidian）
                  </label>
                  <input
                    value={form.vault_dir}
                    onChange={(e) => setForm({ ...form, vault_dir: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Zotero 数据目录（只读快照，不改原库）
                  </label>
                  <input
                    value={form.zotero_dir}
                    onChange={(e) => setForm({ ...form, zotero_dir: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-medium text-slate-600 dark:text-slate-300">
                      新建笔记模板（仅作用于新建笔记，支持 {'{title}'} {'{date}'} {'{source}'}）
                    </label>
                    <button
                      onClick={async () => {
                        const r = await api.previewTemplate(form.note_template || '');
                        setTplPreview(r.preview);
                      }}
                      className="text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      预览渲染结果
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={form.note_template || ''}
                    onChange={(e) => setForm({ ...form, note_template: e.target.value })}
                    placeholder="留空使用内置通用精读模板。未知变量如 {custom} 会原样保留。"
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                  {tplPreview && (
                    <pre className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-900/90 text-[11px] whitespace-pre-wrap border border-slate-200 dark:border-slate-800">
                      {tplPreview}
                    </pre>
                  )}
                </div>
              </div>
            )}

            {/* GROUP 3: AI COMPANION */}
            {group === 'ai' && (
              <div className="space-y-3">
                <strong className="text-sm text-slate-800 dark:text-slate-100 block">AI 模型与研究背景</strong>
                <div className="flex flex-wrap gap-1.5">
                  {API_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      onClick={() => setForm({ ...form, llm_base_url: p.base_url, llm_model: p.model })}
                      className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-slate-700 dark:text-slate-300"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">服务地址 (OpenAI 兼容接口)</label>
                  <input
                    value={form.llm_base_url}
                    onChange={(e) => setForm({ ...form, llm_base_url: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">模型名称</label>
                    <input
                      value={form.llm_model}
                      onChange={(e) => setForm({ ...form, llm_model: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">API 密钥（本机加密保存）</label>
                    <input
                      type="password"
                      value={form.llm_api_key}
                      onChange={(e) => { setForget(false); setForm({ ...form, llm_api_key: e.target.value }); }}
                      placeholder={form.has_key && !forget ? '已保存，留空保持不变' : '输入 API 密钥'}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                    {form.has_key && !forget && (
                      <button type="button" onClick={() => { setForget(true); setForm({ ...form, llm_api_key: '' }); }} className="mt-1 text-[11px] text-rose-500">
                        清除已保存密钥
                      </button>
                    )}
                  </div>
                </div>
                <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={Boolean(form.llm_vision_enabled)}
                    onChange={(e) => setForm({ ...form, llm_vision_enabled: e.target.checked })}
                  />
                  <span>启用多模态看图（框选公式/架构图直发视觉模型）</span>
                </label>
                <div className="flex items-center gap-2">
                  <button onClick={() => handleTest(false)} disabled={testing} className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-medium flex items-center gap-1.5">
                    {testing && <Loader2 className="w-3.5 h-3.5 animate-spin" />} 测试对话
                  </button>
                  <button onClick={() => handleTest(true)} disabled={testing} className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-medium">
                    测试看图
                  </button>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">我的研究背景简介（可选）</label>
                  <textarea
                    rows={3}
                    value={form.research_profile_text || ''}
                    onChange={(e) => setForm({ ...form, research_profile_text: e.target.value })}
                    placeholder="留空则作为通用学术论文助手运行"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">研究背景参考文档路径（可选 .md/.txt）</label>
                  <input
                    value={form.thesis_context_file || ''}
                    onChange={(e) => setForm({ ...form, thesis_context_file: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                  />
                </div>
              </div>
            )}

            {/* GROUP 4: TRANSLATION & GLOSSARY (P2-09 / P2-10) */}
            {group === 'translation' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <strong className="text-sm text-slate-800 dark:text-slate-100">傻瓜式翻译配置与术语表</strong>
                  <button onClick={handleResetGroup} className="flex items-center gap-1 text-slate-500 hover:text-indigo-600">
                    <RotateCcw className="w-3.5 h-3.5" /> 恢复本组默认
                  </button>
                </div>

                {/* Live Foolproof Status Card */}
                {transCheck && (
                  <div className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${transCheck.ready ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200' : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'}`}>
                    <div className="flex items-center gap-2 min-w-0">
                      {transCheck.ready ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" /> : <XCircle className="w-4 h-4 shrink-0 text-amber-600" />}
                      <span className="font-medium leading-snug">{transCheck.summary}</span>
                    </div>
                    <button
                      onClick={() => refreshTransCheck(form)}
                      className="px-2.5 py-1 rounded-md bg-white/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0 hover:border-indigo-400"
                    >
                      一键自检
                    </button>
                  </div>
                )}

                {/* 3 Foolproof Translation Provider Cards */}
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1.5">翻译服务方式（点选即用）</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['ai', '跟随 AI 模型', '复用你的 AI 密钥，学术质量最高'],
                        ['bing', 'Bing 免费免密钥', '国内直连可用，需 pdf2zh'],
                        ['google', 'Google 免密钥', '需 pdf2zh 与可用网络'],
                      ] as const
                    ).map(([id, title, desc]) => (
                      <button
                        key={id}
                        onClick={() => {
                          const next = { ...form, translation_provider: id };
                          setForm(next);
                          refreshTransCheck(next);
                        }}
                        className={`p-2.5 rounded-lg border text-left transition ${
                          (form.translation_provider || 'ai') === id
                            ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="font-semibold text-slate-800 dark:text-slate-100">{title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">排版引擎</label>
                  <select
                    value={form.translation_engine}
                    onChange={(e) => {
                      const next = { ...form, translation_engine: e.target.value };
                      setForm(next);
                      refreshTransCheck(next);
                    }}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    <option value="auto">自动（推荐：优先 pdf2zh / babeldoc，未安装时自动用内置引擎）</option>
                    <option value="pymupdf_llm">内置版式保留引擎（含数学字体保护）</option>
                    <option value="pdf2zh">仅使用本地 pdf2zh / babeldoc 引擎</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    pdf2zh / babeldoc 可执行文件（可选，已配好则自动绿灯）
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      value={form.pdf2zh_path || ''}
                      onChange={(e) => {
                        const next = { ...form, pdf2zh_path: e.target.value };
                        setForm(next);
                      }}
                      onBlur={() => refreshTransCheck(form)}
                      placeholder="点击右侧「浏览选择」定位 pdf2zh.exe"
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                    />
                    <button
                      onClick={async () => {
                        if (!window.pywebview?.api?.pick_exe) {
                          setTestResult({ ok: false, message: '请在桌面客户端窗口中点击浏览，或直接粘贴 pdf2zh.exe 路径' });
                          return;
                        }
                        const picked = await window.pywebview.api.pick_exe('选择 pdf2zh.exe 或 babeldoc.exe');
                        if (picked) {
                          const next = { ...form, pdf2zh_path: picked };
                          setForm(next);
                          refreshTransCheck(next);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 font-medium shrink-0"
                    >
                      浏览选择…
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <label className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.glossary_enabled)}
                      onChange={(e) => setForm({ ...form, glossary_enabled: e.target.checked })}
                    />
                    <span>翻译时启用自定义双语术语表（关闭后恢复通用翻译，不改已有译文）</span>
                  </label>

                  <div className="grid grid-cols-3 gap-1.5">
                    <input value={newSrc} onChange={(e) => setNewSrc(e.target.value)} placeholder="英文术语" className="px-2 py-1 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700" />
                    <input value={newTgt} onChange={(e) => setNewTgt(e.target.value)} placeholder="中文译法" className="px-2 py-1 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700" />
                    <div className="flex gap-1">
                      <input value={newAliases} onChange={(e) => setNewAliases(e.target.value)} placeholder="别名(可选)" className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700" />
                      <button onClick={addTerm} className="px-2.5 py-1 rounded bg-indigo-600 text-white shrink-0">添加</button>
                    </div>
                  </div>

                  {(form.glossary_terms || []).length > 0 && (
                    <div className="max-h-32 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200/70 dark:border-slate-800 rounded-lg">
                      {(form.glossary_terms || []).map((t, idx) => (
                        <div key={idx} className="px-2.5 py-1.5 flex items-center justify-between">
                          <span>
                            <strong>{t.source}</strong> → {t.target}
                            {t.aliases && <span className="text-slate-400 ml-1">({t.aliases})</span>}
                          </span>
                          <button
                            onClick={() =>
                              setForm({
                                ...form,
                                glossary_terms: (form.glossary_terms || []).filter((_, i) => i !== idx),
                              })
                            }
                            className="text-slate-400 hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1">
                    <textarea
                      rows={2}
                      value={bulkText}
                      onChange={(e) => setBulkText(e.target.value)}
                      placeholder="批量导入（每行一条：英文=中文 或 CSV/TSV，如 Conformal Risk Control=共形风险控制）"
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                    />
                    <div className="flex items-center justify-between">
                      <button onClick={handleBulkImport} disabled={!bulkText.trim()} className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 text-indigo-600 disabled:opacity-40">
                        批量导入并检查冲突
                      </button>
                      {bulkConflicts !== null && <span className="text-[11px] text-slate-400">上次检测冲突：{bulkConflicts} 条</span>}
                    </div>
                  </div>
                </div>

                <div className="pt-1 flex items-center justify-between border-t border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500">离线 OCR 识别缓存（仅本地保存，不上传原文）</span>
                  <button
                    onClick={async () => {
                      const r = await api.clearOcrCache();
                      setTestResult({ ok: true, message: r.message });
                    }}
                    className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 text-slate-700 dark:text-slate-200"
                  >
                    清理 OCR 缓存
                  </button>
                </div>
              </div>
            )}

            {/* GROUP 5: DESKTOP */}
            {group === 'desktop' && (
              <div className="space-y-3">
                <strong className="text-sm text-slate-800 dark:text-slate-100 block">桌面与启动方式</strong>
                <p className="text-slate-500 leading-relaxed">
                  推荐使用正式安装版 PaperStudio-Setup.exe 安装，自动拥有专属图标、开始菜单搜索和无黑框任务栏身份。如需为当前开发目录补建快捷方式，可点击下方按钮：
                </p>
                <button
                  onClick={async () => {
                    try {
                      const r = await api.createDesktopShortcut();
                      setTestResult({ ok: true, message: r.message });
                    } catch (e: unknown) {
                      setTestResult({ ok: false, message: (e as Error).message });
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-slate-700 dark:text-slate-200 font-medium"
                >
                  创建 Windows 桌面快捷方式
                </button>
              </div>
            )}

            {testResult && (
              <div className={`flex items-center gap-1.5 p-2.5 rounded-lg ${testResult.ok ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300' : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300'}`}>
                {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                <span>{testResult.message}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2 bg-slate-50 dark:bg-slate-900/50">
          <button onClick={onClose} className="px-3.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/70">
            取消
          </button>
          <button disabled={saving} onClick={handleSave} className="px-4 py-1.5 rounded-lg text-xs bg-indigo-600 hover:bg-indigo-500 text-white font-medium disabled:opacity-50">
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
};

import React,{useRef,useState,useEffect} from 'react';
import {BookOpen, Database, FilePlus2, FolderOpen, Library, Search, X} from 'lucide-react';
import {api,jsonFetch,type MatchReview} from '../api';
import type {PaperItem, ReadingProgressItem} from '../types';

type Mode='pdf'|'folder'|'zotero'|'vault'|'arxiv'|'match'|'choose';
type Article=Pick<PaperItem,'title'|'authors'|'date'|'url'>;
export const requestImport=(mode:Mode)=>window.dispatchEvent(new CustomEvent('import-paper',{detail:mode}));
export function ImportActions(){
  return <div className="import-grid">
    <button onClick={()=>requestImport('pdf')}><FilePlus2/>打开 PDF<small>可多选 · Ctrl+O</small></button>
    <button onClick={()=>requestImport('folder')}><FolderOpen/>导入文件夹<small>包含子文件夹</small></button>
    <button onClick={()=>requestImport('zotero')}><Database/>连接 Zotero<small>只读访问本地库</small></button>
    <button onClick={()=>requestImport('vault')}><Library/>打开笔记库<small>Markdown / Obsidian</small></button>
  </div>
}
export function Welcome({
  recent,
  progress = {},
  open,
  onRemoveRecent,
  onClearRecent,
}: {
  recent: PaperItem[];
  progress?: Record<string, ReadingProgressItem>;
  open: (paper: PaperItem) => void;
  onRemoveRecent?: (id: string) => void;
  onClearRecent?: () => void;
}){
  return <section className="flex-1 min-w-0 overflow-auto flex items-start justify-center p-6">
    <div className="max-w-xl w-full my-auto py-5">
      <BookOpen size={36} className="text-indigo-500 mb-5"/>
      <h1 className="font-semibold text-2xl tracking-tight">开始阅读</h1>
      <p className="muted mt-2 mb-6">将论文或文件夹拖到窗口，即可在本地阅读、标注和记笔记。</p>
      <ImportActions/>
      <div className="flex justify-between mt-4"><button className="link" onClick={()=>requestImport('arxiv')}>搜索 arXiv</button>
      <button className="link" onClick={()=>window.dispatchEvent(new Event('configure-ai'))}>配置 AI 伴读（可选）</button></div>
      {!!recent.length&&<section className="mt-7 space-y-2">
        <div className="flex items-center justify-between">
          <strong className="text-sm">继续阅读</strong>
          {onClearRecent && <button className="text-xs text-slate-400 hover:text-rose-500" onClick={onClearRecent}>清空记录（不删文件）</button>}
        </div>
        <div className="divide-y divide-slate-200/70 dark:divide-slate-800 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#161B24]">
          {recent.map(paper=>{
            const prog = progress[paper.id];
            return <div key={paper.id} className="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50">
              <button title={paper.title} className="flex-1 min-w-0 text-left" onClick={()=>open(paper)}>
                <div className="text-sm font-medium truncate text-slate-800 dark:text-slate-100 hover:text-indigo-600">{paper.title}</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  {prog ? `上次读到第 ${prog.last_page} 页 · 最远第 ${prog.furthest_page}/${prog.total_pages || '?'} 页` : (paper.venue || '点击继续阅读')}
                </div>
              </button>
              {onRemoveRecent && <button title="从最近列表移除（不删除原文件）" onClick={()=>onRemoveRecent(paper.id)} className="p-1 text-slate-400 hover:text-rose-500 shrink-0"><X size={14}/></button>}
            </div>
          })}
        </div>
      </section>}
    </div>
  </section>
}

async function dropped(entry:FileSystemEntry):Promise<File[]> {
  if(entry.isFile)return [await new Promise<File>((resolve,reject)=>(entry as FileSystemFileEntry).file(resolve,reject))];
  const reader=(entry as FileSystemDirectoryEntry).createReader();
  const result:File[]=[];
  while(true){
    const batch=await new Promise<FileSystemEntry[]>((resolve,reject)=>reader.readEntries(resolve,reject));
    if(!batch.length)return result;
    for(const child of batch)result.push(...await dropped(child));
  }
}

export function ImportCenter({open,refresh,papers,connected}:{open:(paper:PaperItem)=>void;refresh:()=>Promise<void>;papers:PaperItem[];connected:()=>void}){
  const [mode,setMode]=useState<Mode|null>(null);
  const [busy,setBusy]=useState('');
  const [report,setReport]=useState('');
  const [review,setReview]=useState<MatchReview[]>([]);
  const [articles,setArticles]=useState<Article[]>([]);
  const [query,setQuery]=useState('');
  const file=useRef<HTMLInputElement>(null);
  const folder=useRef<HTMLInputElement>(null);
  const [drag,setDrag]=useState(false);
  const run=async(task:()=>Promise<void>)=>{
    if(busy)return;
    setReport('');setBusy('正在处理…');
    try{await task()}catch(error){setReport((error as Error).message)}
    finally{setBusy('')}
  };
  const batch=async(entries:(File|string)[])=>{
    setMode('pdf');
    const known=new Set(papers.map(paper=>paper.id));
    const valid=entries.filter(item=>/\.pdf$/i.test(typeof item==='string'?item:item.name));
    const errors:string[]=[];
    let first:PaperItem|undefined, added=0;
    for(const [index,entry] of valid.entries()){
      setBusy('正在导入 '+(index+1)+' / '+valid.length);
      const title=typeof entry==='string'?entry.split(/[\\/]/).pop()!:entry.name;
      try{
        const result=typeof entry==='string'?await api.bindPdf('new','en',entry):await api.uploadPdf('new','en',entry);
        if(!known.has(result.id))added++;
        known.add(result.id);
        first??=papers.find(paper=>paper.id===result.id)??{...result,title:title.replace(/\.pdf$/i,''),source_type:'local',has_en_pdf:true,has_zh_pdf:!!result.zh_pdf};
      }catch{errors.push(title)}
    }
    if(first)open(first);
    await refresh();
    if(valid.length===1&&first&&added)setMode(null);
    else setReport(valid.length?'新增 '+added+' 篇，重复 '+(valid.length-errors.length-added)+' 篇，失败 '+errors.length+' 篇 '+errors.join('、'):'没有找到 PDF，请重新选择');
  };
  const start=async(next:Mode)=>{
    setMode(next);setArticles([]);setReview([]);
    const native=window.pywebview?.api;
    if(next==='match'){
      const result=await api.autoMatchZoteroToVault();
      setReview(result.review||[]);setReport(result.message);await refresh();
    }else if(next==='pdf'){
      if(!native?.pick_many){file.current?.click();return}
      const paths=await native.pick_many();
      if(paths.length)await batch(paths);else setMode(null);
    }else if(next==='folder'&&!native)folder.current?.click();
    else if(['folder','zotero','vault'].includes(next)){
      if(!native){window.dispatchEvent(new Event('configure-ai'));setMode(null);return}
      const path=await native.pick_folder();
      if(!path){setMode(null);return}
      if(next==='folder'){
        const result=await api.importFolder(path);
        if(result.count)open(result.items[0]);
        setReport('新增 '+(result.count-result.duplicates)+' 篇，重复 '+result.duplicates+' 篇，失败 '+result.failed.length+' 篇 '+result.failed.join('、'));
      }else{
        await api.saveSettings(next==='vault'?{vault_dir:path}:{zotero_dir:path});
        connected();
        setReport(next==='vault'?'已打开笔记库':'已选择 Zotero 目录，可在左侧查看');
      }
      await refresh();
    }
  };
  useEffect(()=>{
    const launch=(event:Event)=>void run(()=>start((event as CustomEvent<Mode>).detail));
    const over=(event:DragEvent)=>{if(event.dataTransfer?.types.includes('Files')){event.preventDefault();setDrag(true)}};
    const leave=(event:DragEvent)=>{if(!event.relatedTarget)setDrag(false)};
    const drop=(event:DragEvent)=>{
      event.preventDefault();setDrag(false);
      if(!event.dataTransfer||document.querySelector('[data-settings]'))return;
      const entries=Array.from(event.dataTransfer.items,item=>item.webkitGetAsEntry()).filter(Boolean) as FileSystemEntry[];
      const files=Array.from(event.dataTransfer.files);
      void run(async()=>viewDrop(entries,files));
    };
    const viewDrop=async(entries:FileSystemEntry[],files:File[])=>{
      setMode('pdf');
      await batch(entries.length?(await Promise.all(entries.map(dropped))).flat():files);
    };
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!busy)setMode(null)};
    window.addEventListener('import-paper',launch);
    window.addEventListener('dragover',over);window.addEventListener('dragleave',leave);window.addEventListener('drop',drop);window.addEventListener('keydown',key);
    return ()=>{window.removeEventListener('import-paper',launch);window.removeEventListener('dragover',over);window.removeEventListener('dragleave',leave);window.removeEventListener('drop',drop);window.removeEventListener('keydown',key)};
  });
  const download=async(article:Article)=>{
    const data=await api.downloadArxiv('new',article.url||'');
    const paper:PaperItem={...article,...data,kind:'preprint',source_type:'local',has_en_pdf:true,has_zh_pdf:!!data.zh_pdf};
    if(article.authors)await api.updateMetadata({paper_id:data.id,...article});
    open(paper);await refresh();setMode(null);
  };
  const search=()=>run(async()=>{
    const input=query.trim();setArticles([]);
    if(/^(?:https?:\/\/(?:www\.)?arxiv\.org\/(?:pdf|abs|html)\/|arxiv:)?\d{4}\.\d{4,5}(?:v\d+)?(?:\.pdf)?$/i.test(input)){
      await download({title:'arXiv '+input.split('/').pop(),url:input});return;
    }
    const result=await jsonFetch<Article[]>('/api/arxiv/search?q='+encodeURIComponent(input));
    setArticles(result);if(!result.length)setReport('没有匹配的论文，请尝试更短的关键词');
  });
  const change=(event:React.ChangeEvent<HTMLInputElement>)=>{
    const entries=Array.from(event.target.files||[]);event.target.value='';
    if(entries.length)void run(()=>batch(entries));
  };
  return <>
    <input hidden type="file" multiple accept=".pdf" ref={file} onChange={change}/>
    <input hidden type="file" multiple {...{webkitdirectory:''}} ref={folder} onChange={change}/>
    {drag&&<div className="overlay pointer-events-none"><div className="panel p-10">松开鼠标导入 PDF 或文件夹</div></div>}
    {mode&&<div className="overlay" onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)setMode(null)}}>
      <section role="dialog" aria-label="导入文献" className="panel w-[540px] p-6 space-y-4">
        <div className="flex justify-between items-center"><h2 className="font-semibold text-lg">{mode==='match'?'匹配 Zotero 附件':'导入文献'}</h2><button title="关闭" disabled={!!busy} onClick={()=>setMode(null)}><X size={18}/></button></div>
        {mode==='choose'&&<ImportActions/>}
        {['choose','arxiv'].includes(mode)&&<form className="flex gap-2" onSubmit={event=>{event.preventDefault();if(!busy&&query.trim())void search()}}>
          <input className="field flex-1" autoFocus placeholder="arXiv 关键词、链接或编号" value={query} onChange={event=>setQuery(event.target.value)}/>
          <button className="primary" disabled={!!busy||!query.trim()}><Search size={16}/>搜索或下载</button>
        </form>}
        {articles.map(article=><button className="result" key={article.url} disabled={!!busy} onClick={()=>run(()=>download(article))}><strong>{article.title}</strong><small>{article.date} · {article.authors}</small><span className="link">下载并打开</span></button>)}
        {(busy||report)&&<p role="status" className="break-words muted">{busy||report}</p>}
        {review.map(item=><div key={item.paper_id+item.lang}><strong>{item.title} · {item.lang==='en'?'原文':'译文'}</strong>{item.choices.map(choice=><button key={choice.path} disabled={!!busy} className="result" onClick={()=>run(async()=>{
          await api.bindPdf(item.paper_id,item.lang,choice.path);
          setReview(current=>current.filter(row=>row!==item));setReport('已匹配附件');await refresh();
        })}>{choice.title}<small>{choice.path}</small></button>)}</div>)}
        {!busy&&!['choose','arxiv'].includes(mode)&&<button className="link" onClick={()=>run(()=>start(mode))}>重新选择或重试</button>}
      </section>
    </div>}
  </>
}

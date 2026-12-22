import {useEffect, useState, useSyncExternalStore} from 'react';
import type {NoteData} from './types';
import {api} from './api';

type Draft = Pick<NoteData,'content'|'status'|'revision'>;
class Notebook {
  private listeners = new Set<()=>void>();
  private serial=0;
  private key:string;
  private busy=false;
  private timer=0;
  private edits=0;
  private pending:string[]=[];
  note?: NoteData;
  conflict?: NoteData;
  draft?: Draft;
  message='正在读取…';
  dirty=false;
  constructor(public id:string) {
    this.key='paperstudio:draft:'+id;
    try {
      const saved=JSON.parse(localStorage.getItem(this.key)||'null');
      this.draft=saved?.draft;
      this.pending=saved?.pending||[];
      this.dirty=!!saved;
    } catch {}
  }
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return ()=>{this.listeners.delete(listener)}};
  snapshot=()=>this.serial;
  emit(){
    this.serial++;
    this.listeners.forEach(listener=>listener());
  }
  persist(){
    try {
      if(this.dirty) localStorage.setItem(this.key,JSON.stringify({draft:this.draft,pending:this.pending}));
      else localStorage.removeItem(this.key);
    } catch {this.message='草稿空间不足，请立即保存'}
    this.emit();
  }
  async read(){
    if(this.busy||this.conflict||!this.id)return;
    this.busy=true;
    try {
      const latest=await api.getNote(this.id);
      if(!this.dirty||!this.draft){
        this.draft={content:latest.content,status:latest.status,revision:latest.revision};
        this.message='已保存到本机';
      }else if(this.draft.revision!==latest.revision){
        if(this.draft.content===latest.content&&this.draft.status===latest.status){
          this.draft.revision=latest.revision;
          this.dirty=false;
        }else{
          this.conflict=latest;
          this.message='文件有外部改动';
        }
      }
      this.note=latest;
      this.pending.splice(0).forEach(snippet=>this.append(snippet));
      this.persist();
    }catch{this.message='读取失败，已保留草稿';this.emit()}
    finally{this.busy=false}
    if(this.dirty&&!this.conflict&&this.draft&&this.note)void this.save();
  }
  edit(fields:Partial<Draft>){
    if(!this.draft)return;
    this.edits++;
    this.draft={...this.draft,...fields};
    this.dirty=true;
    this.message='草稿待保存';
    this.persist();
    clearTimeout(this.timer);
    this.timer=window.setTimeout(()=>this.save(),800);
  }
  append(snippet:string){
    if(!this.draft){
      this.pending.push(snippet);
      this.dirty=true;
      this.persist();
      void this.read();
      return;
    }
    this.edit({content:this.draft.content.trimEnd()+'\n\n'+snippet.trim()+'\n'});
    void this.save();
  }
  resolve(local:boolean){
    if(!this.conflict)return;
    const latest=this.conflict;
    this.conflict=undefined;
    this.note=latest;
    if(local){
      this.edit({revision:latest.revision});
      void this.save();
    }else{
      this.draft={content:latest.content,status:latest.status,revision:latest.revision};
      this.dirty=false;
      this.message='已采用文件版本';
      this.persist();
    }
  }
  async save(){
    if(this.conflict||this.busy||!this.dirty||!this.draft||!this.note)return;
    this.busy=true;
    this.message='正在保存';
    this.emit();
    const version=this.edits;
    try {
      const updated=await api.saveNote({paper_id:this.id,...this.draft});
      this.note=updated;
      this.draft.revision=updated.revision;
      this.dirty=this.edits!==version;
      this.message=this.dirty?'草稿待保存':'已保存到本机';
      this.persist();
      window.dispatchEvent(new CustomEvent('paper-status',{detail:updated}));
    }catch(error){
      this.message='保存失败，草稿已保留';
      if((error as {status?:number}).status===409)window.setTimeout(()=>this.read(),0);
      this.emit();
    }finally{this.busy=false}
    if(this.edits!==version)void this.save();
  }
}
const notebooks=new Map<string,Notebook>();
export function notebook(id:string){
  if(!notebooks.has(id))notebooks.set(id,new Notebook(id));
  return notebooks.get(id)!;
}
export function useNotebook(id:string){
  const book=notebook(id);
  useSyncExternalStore(book.subscribe,book.snapshot);
  useEffect(()=>{
    if(!id)return;
    void book.read();
    const timer=setInterval(()=>{if(!book.dirty||!book.note)void book.read()},1800);
    const flush=()=>void book.save();
    window.addEventListener('pagehide',flush);
    return ()=>{clearInterval(timer);window.removeEventListener('pagehide',flush);flush()};
  },[book,id]);
  return book;
}
export function useStored<T>(key:string,initial:T){
  const [value,set]=useState<T>(()=>{try{return JSON.parse(localStorage.getItem(key)??'null')??initial}catch{return initial}});
  useEffect(()=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{}},[key,value]);
  return [value,set] as const;
}

import type {PaperItem} from '../types';

export async function formatCitation(paper:PaperItem,style:string) {
  const response=await fetch('/api/citation',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paper,style})});
  if(!response.ok)throw new Error('引用生成失败，请检查文献信息');
  return (await response.json()).text as string;
}

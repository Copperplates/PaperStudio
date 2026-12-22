/// <reference types="vite/client" />
declare module 'pdfjs-dist/build/pdf.worker.min.mjs?url' {
  const url: string;
  export default url;
}

interface Window {
  pywebview?: {
    api?: {
      pick_pdf: (title?: string) => Promise<string>;
      pick_exe?: (title?: string) => Promise<string>;
      pick_many:()=>Promise<string[]>;
      open_note:(paper:string,folder:boolean)=>Promise<boolean>;
      save_table:(content:string,format:string)=>Promise<boolean>;
      pick_folder: () => Promise<string>;
      toggle_fullscreen: () => Promise<boolean>;
    };
  };
}

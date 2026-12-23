import { useEffect, useState } from 'react';

import { FileText, ImagePlus, Loader2, X } from 'lucide-react';

import type { PapersLanguage } from '@/lib/papersStep';
import { TRAY_COPY } from '@/lib/twoMonths';

/** Past this many: the first ones and a "+11" tile, so "Done" stays on the screen. */
const SHOWN = 10;

/** One photo's picture; its memory is given back when it leaves the tray. */
function Thumb({ file }: { file: File }) {
   const [src, setSrc] = useState<string | null>(null);
   useEffect(() => {
      if (!file.type.startsWith('image/')) return undefined;
      const url = URL.createObjectURL(file);
      setSrc(url);
      return () => URL.revokeObjectURL(url);
   }, [file]);
   if (file.type.startsWith('image/'))
      return src ? <img alt="" className="size-full rounded-[8px] object-cover" decoding="async" src={src} /> : null;
   return (
      <span className="flex size-full flex-col items-center justify-center gap-1 px-0.5 text-center text-[11px] font-semibold leading-[13px] text-[#7b6b8c] dark:text-[#b9abcc]">
         <FileText aria-hidden="true" size={20} />
         <span className="line-clamp-2 break-all">{file.name}</span>
      </span>
   );
}

/** What they added so far: add 10, add 10 more, then "Done". Nothing is sent before that tap. */
export function FileTray({
   files,
   language,
   max,
   opening,
   onMore,
   onRemove,
   onDone
}: {
   files: File[];
   language: PapersLanguage;
   max: number;
   /** The phone's picker is opening. */
   opening: boolean;
   onMore: () => void;
   onRemove: (file: File) => void;
   onDone: () => void;
}) {
   const words = TRAY_COPY[language];
   const [all, setAll] = useState(false);
   const shown = all || files.length <= SHOWN ? files : files.slice(0, SHOWN - 1);
   const more = files.length - shown.length;
   return (
      <div className="flex flex-col gap-3" data-i18n-skip={language === 'fil' ? true : undefined} data-testid="file-tray">
         <p aria-live="polite" className="text-[15px] font-bold leading-[20px] text-[#2f7a3a] dark:text-[#7ee2a0]">
            {words.added(files.length)}
         </p>
         <ul className="ph-no-capture grid grid-cols-5 gap-2" data-clarity-mask="true">
            {shown.map((file, i) => (
               <li
                  className="relative aspect-[3/4] rounded-[10px] border-2 border-[#e2dcee] bg-[#f6f5f9] dark:border-[#3a2d4f] dark:bg-[#1b1526]"
                  key={`${file.name}-${file.size}-${file.lastModified}`}
               >
                  <Thumb file={file} />
                  <button
                     aria-label={words.remove(i + 1)}
                     // Looks small, but the area that takes the tap is 44px.
                     className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full before:absolute before:-inset-2 before:content-[''] border-2 border-white bg-[#594d65] text-white dark:border-[#171024]"
                     onClick={() => onRemove(file)}
                     type="button"
                  >
                     <X aria-hidden="true" size={14} strokeWidth={3} />
                  </button>
               </li>
            ))}
            {more ? (
               <li className="aspect-[3/4]">
                  <button
                     aria-label={words.showAll}
                     className="size-full rounded-[10px] bg-[#eee9ff] text-[17px] font-bold text-[#4b36d6] dark:bg-[#2a2145] dark:text-[#b4a6ff]"
                     data-testid="tray-all"
                     onClick={() => setAll(true)}
                     type="button"
                  >
                     +{more}
                  </button>
               </li>
            ) : null}
         </ul>
         {files.length < max ? (
            <button
               className="flex min-h-[48px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#b9aef9] text-[15px] font-bold text-[#6b55f7] dark:border-[#4a3d80] dark:text-[#b4a6ff]"
               data-testid="tray-more"
               onClick={onMore}
               type="button"
            >
               {opening ? (
                  <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={16} />
               ) : (
                  <ImagePlus aria-hidden="true" size={16} />
               )}
               {words.more}
            </button>
         ) : null}
         <button
            className="min-h-[48px] rounded-[12px] bg-[#6b55f7] text-[16px] font-bold text-white transition active:scale-[0.98]"
            data-testid="tray-done"
            onClick={onDone}
            type="button"
         >
            {words.done}
         </button>
      </div>
   );
}

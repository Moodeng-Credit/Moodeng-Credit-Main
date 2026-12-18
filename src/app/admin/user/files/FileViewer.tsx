import { useEffect, useRef, useState } from 'react';

import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';

import { freshLink } from '@/app/admin/user/files/filesApi';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import { LabelAsk, LabelLines, type Mark, Tile } from '@/app/admin/user/files/FilesSection';

// One file, large, next to its label. Left and right arrows go through every page of every file in the list, so a person
// can check a whole send without going back. Esc closes it.

const BTN =
   'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#3d1f6e] px-3 text-[13px] font-semibold text-white hover:bg-[#241044] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7] disabled:opacity-40';

export default function FileViewer({
   items,
   order,
   open,
   setOpen,
   onClose,
   onMark,
   urls
}: {
   items: SentItem[];
   /** The keys in the order the list shows them, fixed when the viewer opens (a mark must not move the next file). */
   order: string[];
   open: { key: string; file: number };
   setOpen: (o: { key: string; file: number }) => void;
   onClose: () => void;
   onMark: Mark;
   urls: Record<string, string>;
}) {
   const dialog = useRef<HTMLDialogElement>(null);
   const keys = useRef(order).current;
   const [failed, setFailed] = useState(false);
   const item = items.find((i) => i.key === open.key);
   const file = item?.files[open.file];
   const pages = keys.flatMap((key) => (items.find((i) => i.key === key)?.files ?? []).map((_, n) => ({ key, file: n })));
   const at = pages.findIndex((p) => p.key === open.key && p.file === open.file);
   const go = (step: number) => {
      const next = pages[at + step];
      if (next) {
         setFailed(false);
         setOpen(next);
      }
   };

   useEffect(() => {
      const el = dialog.current;
      if (el && !el.open) el.showModal?.();
   }, []);

   // A PDF shows in the page on a computer; phones only draw its first page, so there it opens in a new tab.
   const [pdf, setPdf] = useState<{ path: string; url: string } | null>(null);
   const pdfFile = file?.kind === 'pdf' ? file : null;
   const pdfPath = pdfFile?.path;
   useEffect(() => {
      if (!pdfFile || !window.matchMedia?.('(min-width: 768px) and (pointer: fine)').matches) return;
      let live = true;
      let url: string | null = null;
      // Its own copy, not the storage link: storage may refuse to be shown inside a page. No copy = the button below.
      void freshLink(pdfFile)
         .then((link) => fetch(link))
         .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
         .then((b) => {
            if (!live) return;
            url = URL.createObjectURL(new Blob([b], { type: 'application/pdf' }));
            setPdf({ path: pdfFile.path, url });
         })
         .catch(() => undefined);
      return () => {
         live = false;
         if (url) URL.revokeObjectURL(url);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [pdfPath]);

   if (!item || !file) return null;
   const openTab = () => {
      // Opened before the wait: a tab opened after it is blocked by the browser.
      const tab = window.open('', '_blank');
      void freshLink(file).then(
         (url) => {
            if (tab) tab.location.href = url;
         },
         () => {
            tab?.close();
            setFailed(true);
         }
      );
   };
   return (
      <dialog
         aria-label={item.name}
         className="m-auto h-[min(900px,94dvh)] w-[min(1180px,96vw)] max-w-none overflow-hidden rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-0 text-white backdrop:bg-black/60"
         onClick={(e) => e.target === dialog.current && onClose()}
         onClose={onClose}
         onKeyDown={(e) => {
            if ((e.target as HTMLElement).tagName === 'SELECT') return;
            if (e.key === 'ArrowRight') go(1);
            if (e.key === 'ArrowLeft') go(-1);
            // The call page closes its own sheet on Esc: here Esc only closes the picture.
            if (e.key === 'Escape') e.stopPropagation();
         }}
         ref={dialog}
      >
         <div className="flex h-full flex-col md:flex-row">
            <div className="flex min-h-0 flex-1 items-center justify-center bg-[#14062b] p-4">
               {file.kind === 'photo' && urls[file.path] ? (
                  <img
                     alt={`${item.name}, as they sent it`}
                     className="max-h-full max-w-full object-contain"
                     key={file.path}
                     src={urls[file.path]}
                  />
               ) : pdf && pdf.path === file.path ? (
                  <iframe className="h-full w-full rounded-lg border-0 bg-white" src={pdf.url} title={`${item.name}, as they sent it`} />
               ) : (
                  <div className="space-y-3 text-center">
                     <Tile className="mx-auto h-32 w-24" file={file} url={undefined} />
                     <p className="max-w-xs text-sm text-[#a89bb8]">
                        {file.kind === 'pdf'
                           ? 'A PDF. Open it in a new tab if it does not show here.'
                           : file.kind === 'heic'
                             ? 'This iPhone photo type does not show in the browser. Open it to download it.'
                             : 'This cannot be shown here.'}
                     </p>
                     <button className={BTN} onClick={openTab} type="button">
                        <ExternalLink aria-hidden="true" className="size-4" /> Open the file
                     </button>
                  </div>
               )}
            </div>
            <div className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto border-t border-[#2a1453] p-5 md:w-[21rem] md:border-l md:border-t-0">
               <div className="flex items-start justify-between gap-3">
                  <h3 className="text-lg font-bold leading-snug text-white">{item.name}</h3>
                  <button
                     aria-label="Close"
                     className="-mr-1 -mt-1 rounded-lg p-1.5 text-[#a89bb8] hover:bg-[#241044] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]"
                     onClick={onClose}
                     type="button"
                  >
                     <X aria-hidden="true" className="size-5" />
                  </button>
               </div>
               <div className="space-y-1.5">
                  <LabelLines item={item} />
               </div>
               <LabelAsk item={item} key={item.key} onMark={onMark} />
               {file.name ? <p className="break-all text-[13px] text-[#a89bb8]">File name: {file.name}</p> : null}
               <button className={`${BTN} self-start`} onClick={openTab} type="button">
                  <ExternalLink aria-hidden="true" className="size-4" /> Open full size
               </button>
               {failed ? (
                  <p className="text-[13px] font-semibold text-red-300" role="alert">
                     Could not open it. Try again.
                  </p>
               ) : null}
               <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                  <button aria-label="Previous file" className={BTN} disabled={at <= 0} onClick={() => go(-1)} type="button">
                     <ChevronLeft aria-hidden="true" className="size-4" /> Back
                  </button>
                  <span className="text-[13px] tabular-nums text-[#a89bb8]">
                     {at + 1} of {pages.length}
                  </span>
                  <button aria-label="Next file" className={BTN} disabled={at >= pages.length - 1} onClick={() => go(1)} type="button">
                     Next <ChevronRight aria-hidden="true" className="size-4" />
                  </button>
               </div>
            </div>
         </div>
      </dialog>
   );
}

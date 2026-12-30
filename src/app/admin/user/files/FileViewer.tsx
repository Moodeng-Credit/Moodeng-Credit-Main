import { useEffect, useRef, useState } from 'react';

import { ChevronLeft, ChevronRight, ExternalLink, PanelRight, RotateCw, X } from 'lucide-react';

import type { EvidenceKey } from '@/app/admin/scorecard/evidenceRows';
import { hasAmount, type Quote } from '@/app/admin/scorecard/paperRef';
import { FileCheckLines, useFileChecks } from '@/app/admin/user/files/FileCheckLines';
import { freshLink } from '@/app/admin/user/files/filesApi';
import { notSaved, notSavedText, type SentItem } from '@/app/admin/user/files/filesModel';
import { LabelAsk, LabelLines, type Mark, Tile } from '@/app/admin/user/files/FilesSection';
import { PaperStage, type StageMark } from '@/app/admin/user/files/PaperStage';
import '@/app/admin/user/files/paperTheatre.css';
import { pdfOf } from '@/app/admin/user/files/pdfOpen';
import type { PdfPages } from '@/app/admin/user/files/pdfPages';
import { MARK_LOOK, markName, quotedAmount, quotedItem, ROW_LOOK, splitMarks } from '@/app/admin/user/files/theatreModel';
import { useMarks } from '@/app/admin/user/files/useMarks';
import { MESSENGER_INBOX_URL } from '@/lib/callQueue';

// A paper on the big screen: the page on a dark stage as large as the window, with the useful parts circled by the AI,
// and beside it the list of those parts and the paper's label. Opened from "Files they sent", a loan request, or a row of
// the evidence card (`about`), which then says what to look for. Left and right arrows go through every page; Esc lets go
// of a picked part first, then closes.

const BTN =
   'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#3d1f6e] px-3 text-[13px] font-semibold text-white hover:bg-[#241044] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7] disabled:opacity-40';
const LINK =
   'inline-flex items-center gap-1 rounded text-[13px] font-semibold text-[#c9a7ff] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]';

/** Runs it once the browser has nothing else to do. Gives back how to call it off. */
const whenIdle = (run: () => void): (() => void) => {
   if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run);
      return () => window.cancelIdleCallback(id);
   }
   const id = window.setTimeout(run, 200);
   return () => window.clearTimeout(id);
};

export type About = { row: EvidenceKey; label: string; fact: string; quote?: Quote };

function MarkRow({ m, on, onPick }: { m: StageMark; on: boolean; onPick: (id: string | null) => void }) {
   const look = MARK_LOOK[m.mark.kind];
   return (
      <li>
         <button
            aria-pressed={on}
            className={`flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[#241044] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7] ${on ? 'bg-[#241044]' : ''}`}
            onClick={() => onPick(on ? null : m.id)}
            type="button"
         >
            <span aria-hidden="true" className="pt-dot" data-tone={look.tone}>
               {m.no}
            </span>
            <span className="min-w-0 text-[13px] leading-snug">
               <span className="block font-semibold text-white">{m.name}</span>
               <span className="block break-words text-[#cfc6dd]">{m.mark.text}</span>
            </span>
         </button>
      </li>
   );
}

export default function FileViewer({
   userId,
   items,
   order,
   open,
   setOpen,
   onClose,
   onMark,
   urls,
   about
}: {
   userId: string;
   items: SentItem[];
   /** The keys in the order the list shows them, fixed when the viewer opens (a mark must not move the next file). */
   order: string[];
   /** `here` = the page they were reading: it stays there, also when the row's number is on another. */
   open: { key: string; file: number; page?: number; here?: boolean };
   setOpen: (o: { key: string; file: number }) => void;
   onClose: () => void;
   onMark: Mark;
   urls: Record<string, string>;
   /** The evidence row it was opened from. */
   about?: About;
}) {
   const dialog = useRef<HTMLDialogElement>(null);
   const keys = useRef(order).current;
   const [failed, setFailed] = useState(false);
   const [wide, setWide] = useState(false);
   const [picked, setPicked] = useState<string | null>(null);
   const item = items.find((i) => i.key === open.key);
   const file = item?.files[open.file];
   const pages = keys.flatMap((key) => (items.find((i) => i.key === key)?.files ?? []).map((f, n) => ({ key, file: n, sent: f })));
   const at = pages.findIndex((p) => p.key === open.key && p.file === open.file);
   const checks = useFileChecks(pages.map((p) => p.sent));
   const found = useMarks(
      userId,
      pages.map((p) => p.sent),
      file,
      Boolean(about)
   );

   useEffect(() => {
      const el = dialog.current;
      if (!el || el.open) return;
      el.showModal?.();
      // Not the first button: its ring would be the first thing seen.
      el.focus();
   }, []);

   // A PDF is drawn page by page, so it zooms and carries marks like a photo.
   const [pdf, setPdf] = useState<{ path: string; pages: PdfPages } | 'failed' | null>(null);
   const [pdfPage, setPdfPage] = useState(open.page ?? 1);
   const [shown, setShown] = useState<{ pages: PdfPages; page: number; src: string } | null>(null);
   const pdfFile = file?.kind === 'pdf' ? file : null;
   const pdfPath = pdfFile?.path;
   useEffect(() => {
      setPdf(null);
      if (!pdfFile) return undefined;
      let live = true;
      // Never closed here: it stays open for the next look (pdfKeep.ts).
      void pdfOf(pdfFile, urls[pdfFile.path]).then(
         (p) => live && setPdf({ path: pdfFile.path, pages: p }),
         () => live && setPdf('failed')
      );
      return () => {
         live = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [pdfPath]);
   const pdfNow = pdf && pdf !== 'failed' && pdf.path === pdfPath ? pdf.pages : null;
   const count = pdfNow?.count ?? 1;
   // The reader's page can be past the end of the file.
   useEffect(() => {
      if (pdfNow && pdfPage > pdfNow.count) setPdfPage(1);
   }, [pdfNow, pdfPage]);
   useEffect(() => {
      if (!pdfNow || !pdfPath || pdfPage > pdfNow.count) return undefined;
      let live = true;
      void pdfNow.page(pdfPage).then(
         (src) => live && setShown({ pages: pdfNow, page: pdfPage, src }),
         () => live && setPdf('failed')
      );
      return () => {
         live = false;
      };
   }, [pdfNow, pdfPage, pdfPath]);

   // Once the page is there, the one after it and the next file get ready, so the arrows do not wait.
   const drawn = pdfNow !== null && shown?.pages === pdfNow && shown.page === pdfPage;
   const after = pages[at + 1]?.sent;
   const nextPdf = after?.kind === 'pdf' ? after : null;
   const nextPath = nextPdf?.path;
   /** Did not open ahead of time (still locked, gone): not asked again on every page, only when somebody goes there. */
   const shut = useRef(new Set<string>());
   useEffect(() => {
      if (!drawn || !pdfNow) return undefined;
      return whenIdle(() => {
         if (document.hidden) return;
         if (pdfPage < pdfNow.count) pdfNow.page(pdfPage + 1).catch(() => undefined);
         if (nextPdf && !shut.current.has(nextPdf.path)) pdfOf(nextPdf, urls[nextPdf.path]).catch(() => shut.current.add(nextPdf.path));
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [drawn, pdfNow, pdfPage, nextPath]);

   // Their screen recordings play right here.
   const videoFile = file?.kind === 'video' && !notSaved(file) ? file : null;
   const videoPath = videoFile?.path;
   const [video, setVideo] = useState<{ path: string; src: string } | null>(null);
   useEffect(() => {
      if (!videoFile) return undefined;
      let live = true;
      void freshLink(videoFile).then(
         (link) => live && setVideo({ path: videoFile.path, src: link }),
         () => undefined
      );
      return () => {
         live = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [videoPath]);

   // The amount the row quotes. Marks saved earlier take the view straight to it; ones made just now only offer to, so the
   // page never changes under someone who is reading it.
   const moved = useRef(false);
   const paper = quotedItem(items, about?.quote?.paper)?.key;
   const quoted = quotedAmount(
      pages.map((p) => {
         const m = found.of(p.sent);
         return { key: p.key, file: p.file, marks: Array.isArray(m) ? m : null };
      }),
      about?.quote,
      paper,
      about ? ROW_LOOK[about.row].kinds : []
   );
   const { ready } = found;
   useEffect(() => {
      if (!ready || moved.current) return;
      moved.current = true;
      if (open.here) return;
      const on = quoted.on;
      if (!on || on.key !== paper || (on.key === open.key && on.file === open.file && on.page === pdfPage)) return;
      setPdfPage(on.page);
      setOpen({ key: on.key, file: on.file });
      // Once, when the saved marks are in.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [ready]);

   if (!item || !file) return null;
   const page = file.kind === 'pdf' ? pdfPage : 1;
   const to = (next: { key: string; file: number } | undefined, pageNo = 1) => {
      if (!next) return;
      moved.current = true;
      setFailed(false);
      setPicked(null);
      setPdfPage(pageNo);
      setOpen({ key: next.key, file: next.file });
   };
   const go = (step: number) => {
      if (file.kind === 'pdf' && page + step >= 1 && page + step <= count) to(open, page + step);
      else to(pages[at + step]);
   };
   const src = file.kind === 'photo' ? urls[file.path] : drawn ? shown?.src : undefined;

   const marks = found.of(file);
   const row = about ? ROW_LOOK[about.row] : null;
   const { main, rest } = splitMarks(Array.isArray(marks) ? marks : [], page, row?.kinds ?? null);
   const numbered: StageMark[] = [...main, ...rest].map((mark, i) => ({
      mark,
      id: `${mark.kind}:${mark.page}:${mark.x}:${mark.y}`,
      no: i + 1,
      main: i < main.length,
      name: markName(mark.kind, item?.group)
   }));
   /** Other pages of this row that do have what it is about, to go straight there. */
   const elsewhere =
      row && !main.length
         ? pages.flatMap((p) => {
              const m = found.of(p.sent);
              const hit = Array.isArray(m) ? m.find((x) => row.kinds.includes(x.kind)) : undefined;
              return hit && !(p.key === open.key && p.file === open.file && hit.page === page) ? [{ ...p, page: hit.page }] : [];
           })[0]
         : undefined;
   const amountHere = main.some((m) => about?.quote?.amount != null && hasAmount(m.text, about.quote.amount));
   const hits = (n: number): number => {
      const m = found.of(pages[n].sent);
      return row && Array.isArray(m) ? m.filter((x) => row.kinds.includes(x.kind)).length : 0;
   };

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
   const first = at <= 0 && page <= 1;
   const last = at >= pages.length - 1 && page >= count;
   return (
      <dialog
         aria-label={about ? `${about.label}: ${item.name}` : item.name}
         className="pt ph-no-capture"
         data-clarity-mask="true"
         data-wide={wide || undefined}
         onCancel={(e) => {
            if (!picked) return;
            e.preventDefault();
            setPicked(null);
         }}
         onClose={onClose}
         onKeyDown={(e) => {
            // The call page closes its own sheet on Esc: here Esc only closes the picture.
            if (e.key === 'Escape') e.stopPropagation();
            if ((e.target as HTMLElement).tagName === 'SELECT') return;
            if (e.key === 'ArrowRight') go(1);
            if (e.key === 'ArrowLeft') go(-1);
         }}
         ref={dialog}
         tabIndex={-1}
      >
         <div className="pt-left">
            <div className="pt-bar">
               <p className="pt-title">
                  {about ? about.label : item.name}
                  <span>{[about ? item.name : null, count > 1 ? `page ${page} of ${count}` : null].filter(Boolean).join(', ')}</span>
               </p>
               <button
                  aria-label={wide ? 'Show the list' : 'Hide the list'}
                  aria-pressed={wide}
                  className="pt-icon pt-only-wide"
                  onClick={() => setWide((w) => !w)}
                  title={wide ? 'Show the list' : 'Hide the list'}
                  type="button"
               >
                  <PanelRight aria-hidden="true" />
               </button>
               <button aria-label="Close" className="pt-icon" onClick={() => dialog.current?.close()} title="Close" type="button">
                  <X aria-hidden="true" />
               </button>
            </div>
            <FileCheckLines className="fc-dark" file={file} load={checks} />
            {notSaved(file) ? (
               <div className="pt-stage">
                  <div className="pt-word">
                     <Tile className="mx-auto h-32 w-24" file={file} url={undefined} />
                     <p>{notSavedText(file)}</p>
                     <a className="pt-button" href={MESSENGER_INBOX_URL} rel="noopener noreferrer" target="_blank">
                        <ExternalLink aria-hidden="true" /> Open the Page inbox
                     </a>
                  </div>
               </div>
            ) : src ? (
               <PaperStage
                  alt={`${item.name}, as they sent it`}
                  key={`${file.path}:${page}`}
                  marks={numbered}
                  names={wide}
                  onPick={setPicked}
                  picked={picked}
                  src={src}
               />
            ) : file.kind === 'video' && video?.path === file.path ? (
               <div className="pt-stage">
                  <video className="pt-video" controls key={file.path} playsInline src={video.src} />
               </div>
            ) : file.kind === 'pdf' && pdf !== 'failed' ? (
               <div className="pt-stage">
                  <p className="pt-word">Opening the PDF…</p>
               </div>
            ) : (
               <div className="pt-stage">
                  <div className="pt-word">
                     <Tile className="mx-auto h-32 w-24" file={file} url={undefined} />
                     <p>
                        {file.kind === 'pdf'
                           ? 'This PDF does not open here. It may still be locked with a password.'
                           : file.kind === 'heic'
                             ? 'This iPhone photo type does not show in the browser. Open it to download it.'
                             : 'This cannot be shown here.'}
                     </p>
                     <button className="pt-button" onClick={openTab} type="button">
                        <ExternalLink aria-hidden="true" /> Open the file
                     </button>
                  </div>
               </div>
            )}
            {pages.length > 1 || count > 1 ? (
               <div className="pt-strip">
                  <button aria-label="Previous page" className="pt-icon" disabled={first} onClick={() => go(-1)} type="button">
                     <ChevronLeft aria-hidden="true" />
                  </button>
                  <div className="pt-thumbs">
                     {pages.map((p, n) => {
                        const name = items.find((i) => i.key === p.key)?.name ?? 'File';
                        const spots = hits(n);
                        return (
                           <button
                              aria-current={n === at || undefined}
                              aria-label={`${name}, ${n + 1} of ${pages.length}${spots ? `, ${spots} marked` : ''}`}
                              className="pt-thumb"
                              key={`${p.key}:${p.file}`}
                              onClick={() => to(p)}
                              ref={n === at ? (el) => el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) : undefined}
                              title={name}
                              type="button"
                           >
                              <Tile className="block h-14 w-11" file={p.sent} url={urls[p.sent.path]} />
                              {spots ? <span aria-hidden="true">{spots}</span> : null}
                           </button>
                        );
                     })}
                  </div>
                  <button aria-label="Next page" className="pt-icon" disabled={last} onClick={() => go(1)} type="button">
                     <ChevronRight aria-hidden="true" />
                  </button>
               </div>
            ) : null}
         </div>
         <div className="pt-side bg-[#1c0a3a] text-white">
            {about ? (
               <div>
                  <h3 className="text-lg font-bold leading-snug text-white">{about.label}</h3>
                  <p className="mt-0.5 text-[13px] leading-snug text-white">{about.fact}</p>
                  <div aria-live="polite" data-testid="quoted-amount">
                     {quoted.on && !amountHere ? (
                        <button className={`${LINK} mt-1`} onClick={() => quoted.on && to(quoted.on, quoted.on.page)} type="button">
                           Go to the page with {about.quote?.say}
                        </button>
                     ) : quoted.gone ? (
                        <p className="mt-1 text-[13px] font-semibold leading-snug text-amber-300">
                           {about.quote?.say} is not marked on any page here. The AI may have misread it or mixed two payslips, so go by the
                           paper.
                        </p>
                     ) : null}
                  </div>
               </div>
            ) : null}
            {found.markable ? (
               <section aria-label="Marked on this page" data-testid="paper-marks">
                  <h4 className="text-sm font-bold text-white">{about ? 'Look here' : 'Useful parts'}</h4>
                  <div aria-live="polite" className="mt-1 text-[13px] text-[#a89bb8]">
                     {marks === undefined || marks === 'looking' ? (
                        <p className="animate-pulse motion-reduce:animate-none">Our AI is looking for the useful parts…</p>
                     ) : marks === 'failed' ? (
                        <p>
                           Our AI could not mark this one.{' '}
                           <button className={LINK} onClick={found.again} type="button">
                              <RotateCw aria-hidden="true" className="size-3.5" /> Try again
                           </button>
                        </p>
                     ) : !main.length ? (
                        <p>
                           {row?.none ?? 'Nothing marked on this page.'}{' '}
                           {elsewhere ? (
                              <button className={LINK} onClick={() => to(elsewhere, elsewhere.page)} type="button">
                                 Go to the page that has it
                              </button>
                           ) : null}
                        </p>
                     ) : null}
                  </div>
                  {main.length ? (
                     <ul className="-mx-2 mt-1">
                        {numbered.slice(0, main.length).map((m) => (
                           <MarkRow key={m.id} m={m} on={m.id === picked} onPick={setPicked} />
                        ))}
                     </ul>
                  ) : null}
                  {rest.length ? (
                     <>
                        <h4 className="mt-3 text-sm font-bold text-white">Also on this page</h4>
                        <ul className="-mx-2 mt-1">
                           {numbered.slice(main.length).map((m) => (
                              <MarkRow key={m.id} m={m} on={m.id === picked} onPick={setPicked} />
                           ))}
                        </ul>
                     </>
                  ) : null}
                  {Array.isArray(marks) ? (
                     <p className="mt-2 text-[13px] leading-snug text-[#a89bb8]">
                        Marked by our AI. It can miss a line, so look at the page too.
                     </p>
                  ) : null}
               </section>
            ) : null}
            <section className={found.markable || about ? 'border-t border-[#2a1453] pt-4' : ''}>
               <h4 className="text-[15px] font-bold leading-snug text-white">{item.name}</h4>
               <div className="mt-1 space-y-1.5">
                  <LabelLines item={item} />
               </div>
            </section>
            <LabelAsk item={item} key={item.key} onMark={onMark} />
            {file.name ? <p className="break-all text-[13px] text-[#a89bb8]">File name: {file.name}</p> : null}
            {notSaved(file) ? null : (
               <button className={`${BTN} self-start`} onClick={openTab} type="button">
                  <ExternalLink aria-hidden="true" className="size-4" /> Open in a new tab
               </button>
            )}
            {failed ? (
               <p className="text-[13px] font-semibold text-red-300" role="alert">
                  Could not open it. Try again.
               </p>
            ) : null}
         </div>
      </dialog>
   );
}

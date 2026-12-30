import { type MouseEvent, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ChevronUp, ExternalLink, Maximize2 } from 'lucide-react';

import { BOX_EDGE, BOX_TITLE } from '@/app/admin/scorecard/scorecardLook';
import { FileCheckLines, useFileChecks } from '@/app/admin/user/files/FileCheckLines';
import { freshLink, listLink } from '@/app/admin/user/files/filesApi';
import { notSaved, notSavedText, type SentFile, type SentItem } from '@/app/admin/user/files/filesModel';
import { labelAt } from '@/app/admin/user/files/labelSteps';
import { LabelLayer, usePageLabels } from '@/app/admin/user/files/PaperLabels';
import '@/app/admin/user/files/paperTheatre.css';
import { pdfOf } from '@/app/admin/user/files/pdfOpen';
import { bkkDateTime } from '@/app/admin/user/userDossierModel';

// The papers behind one row of the evidence card: every paper and every page one after another (PaperList). On a computer they
// are in a window at the side (PaperWindow.tsx); on a small screen they drop down under the row (PaperInline). A click on a
// page makes it twice as large. The window can lay the AI's labels over the pages (PaperLabels.tsx); under a row there are
// none, "Open big" shows them there (FileViewer.tsx).

const BTN =
   'inline-flex items-center gap-1 rounded px-1 py-0.5 text-[13px] font-semibold text-[#c9a7ff] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]';
/** More pages than this in one PDF wait for a tap. */
const PAGES_FIRST = 12;
/** A page is drawn when it is this close to what is on screen. */
const AHEAD = '900px 0px';
/** Width by height of a page nobody has drawn yet (A4, upright). */
const A4 = 210 / 297;
/** A page this many times as tall as it is wide is a phone screenshot (the longest paper sold, legal, is 1.65). */
const PHONE = 1.7;
/** Drawn about as wide as a phone, never wider: as readable as on the phone, and not taller than it has to be. */
const PHONE_WIDTH = 'pw-phone mx-auto max-w-[420px]';

/** What scrolls this element; null = the window. The look-ahead only works measured from there. */
function scrollerOf(el: Element): Element | null {
   for (let up = el.parentElement; up && up !== document.body && up !== document.documentElement; up = up.parentElement)
      if (/auto|scroll/.test(getComputedStyle(up).overflowY) && up.scrollHeight > up.clientHeight) return up;
   return null;
}

/** True from the first time the element comes near the screen. Without IntersectionObserver: at once. */
function useNear(ref: RefObject<HTMLElement | null>, start = false): boolean {
   const [near, setNear] = useState(start);
   useEffect(() => {
      const el = ref.current;
      if (near || !el) return undefined;
      if (typeof IntersectionObserver === 'undefined') {
         setNear(true);
         return undefined;
      }
      const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), {
         root: scrollerOf(el),
         rootMargin: AHEAD
      });
      seen.observe(el);
      return () => seen.disconnect();
   }, [near, ref]);
   return near;
}

/** A page as wide as the list, a phone screenshot as wide as a phone. A click, or Enter, makes it twice as large in a box that
 *  scrolls sideways, and back. */
function PageImage({
   path,
   page = 1,
   src,
   alt,
   onError,
   onRatio,
   photo = false
}: {
   /** The file and the page in it: which labels lie on it. */
   path: string;
   page?: number;
   src: string;
   alt: string;
   onError: () => void;
   onRatio?: (r: number) => void;
   /** Most photos are phone screenshots: that wide until it is loaded, so none fills the list for a moment. */
   photo?: boolean;
}) {
   const box = useRef<HTMLDivElement>(null);
   const button = useRef<HTMLButtonElement>(null);
   const [big, setBig] = useState(false);
   const [phone, setPhone] = useState(photo);
   const labels = usePageLabels(path, page);
   /** The spot that was clicked: where on the page (0 to 1), and where on the screen it has to stay. */
   const spot = useRef<{ fx: number; fy: number; x: number; y: number } | null>(null);
   const flip = (e: MouseEvent) => {
      const r = e.currentTarget.getBoundingClientRect();
      // On a label: that one is picked. A second press on it makes the page larger, like anywhere else.
      const label =
         labels && e.detail && r.width && r.height
            ? labelAt(labels.steps, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
            : undefined;
      if (label && label.id !== labels?.picked) {
         labels?.pick(label.id);
         return;
      }
      // A key press has no spot.
      spot.current =
         e.detail && r.width && r.height
            ? { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height, x: e.clientX, y: e.clientY }
            : null;
      setBig((b) => !b);
   };
   useLayoutEffect(() => {
      const s = spot.current;
      spot.current = null;
      if (!s || !box.current || !button.current) return;
      const r = button.current.getBoundingClientRect();
      box.current.scrollLeft += r.left + s.fx * r.width - s.x;
      (scrollerOf(box.current) ?? document.scrollingElement)?.scrollBy?.(0, r.top + s.fy * r.height - s.y);
   }, [big]);
   return (
      <div className={`overflow-x-auto rounded-lg ${phone && !big ? PHONE_WIDTH : ''}`} ref={box}>
         <button
            aria-pressed={big}
            data-sheet=""
            className={`relative block focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#6b55f7] ${big ? 'w-[200%] cursor-zoom-out' : 'w-full cursor-zoom-in'}`}
            onClick={flip}
            ref={button}
            title={big ? 'Click to make it fit' : 'Click to make it larger'}
            type="button"
         >
            <img
               alt={alt}
               className="block h-auto w-full bg-white"
               draggable={false}
               onError={onError}
               onLoad={({ currentTarget: i }) => {
                  if (!i.naturalHeight || !i.naturalWidth) return;
                  setPhone(i.naturalHeight / i.naturalWidth > PHONE);
                  onRatio?.(i.naturalWidth / i.naturalHeight);
               }}
               src={src}
            />
            {labels?.steps.length ? <LabelLayer picked={labels.picked} quoted={labels.quoted} steps={labels.steps} /> : null}
         </button>
      </div>
   );
}

function Waiting({ children, ratio }: { children: ReactNode; ratio: number }) {
   return (
      <p
         className="flex w-full items-center justify-center rounded-lg bg-[#241044] text-[13px] text-[#a89bb8]"
         style={{ aspectRatio: String(ratio) }}
      >
         {children}
      </p>
   );
}
const Word = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-[#cfc6dd]">{children}</p>;

const NO_PDF = 'This PDF does not open here. Open it in a new tab.';

function Photo({ file, url, alt }: { file: SentFile; url: string | undefined; alt: string }) {
   const ref = useRef<HTMLDivElement>(null);
   const near = useNear(ref);
   // The first link that came stays: a newer one for the same photo would only load it again.
   const [src, setSrc] = useState(url);
   const [gone, setGone] = useState(false);
   const renewed = useRef(false);
   const renew = useCallback(() => {
      if (renewed.current) return setGone(true);
      renewed.current = true;
      // A chat photo has only its own link: the same one again would never say it failed.
      return void freshLink(file).then(
         (link) => (link === src ? setGone(true) : setSrc(link)),
         () => setGone(true)
      );
   }, [file, src]);
   useEffect(() => {
      if (src || !near) return undefined;
      if (url) {
         setSrc(url);
         return undefined;
      }
      let live = true;
      void listLink(file).then((link) => {
         if (!live) return;
         if (link) setSrc(link);
         else renew();
      });
      return () => {
         live = false;
      };
   }, [src, near, url, file, renew]);
   return (
      <div ref={ref}>
         {gone ? (
            <Word>This picture did not load. Open it in a new tab.</Word>
         ) : src && near ? (
            <PageImage alt={alt} onError={renew} path={file.path} photo src={src} />
         ) : (
            <Waiting ratio={A4}>Opening the photo…</Waiting>
         )}
      </div>
   );
}

/** One page of a PDF. It asks for the PDF again each time: with more than six open, the first ones are closed (pdfKeep.ts). */
function PdfPage({
   file,
   url,
   n,
   count,
   alt,
   first,
   ratio,
   onRatio
}: {
   file: SentFile;
   url: string | undefined;
   n: number;
   count: number;
   alt: string;
   first: boolean;
   ratio: number;
   onRatio?: (r: number) => void;
}) {
   const ref = useRef<HTMLDivElement>(null);
   const near = useNear(ref, first);
   const [src, setSrc] = useState<string | null>(null);
   const [turn, setTurn] = useState(0);
   const [failed, setFailed] = useState(false);
   const link = useRef(url);
   link.current = url;
   // One more try, for a PDF that was closed while this page was on its way; then it does not open.
   const again = useCallback(() => {
      setSrc(null);
      if (turn) setFailed(true);
      else setTurn(1);
   }, [turn]);
   useEffect(() => {
      if (!near) return undefined;
      let live = true;
      void pdfOf(file, link.current)
         .then((pdf) => pdf.page(n))
         .then(
            (page) => live && setSrc(page),
            () => live && again()
         );
      return () => {
         live = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [near, file.path, n, turn]);
   return (
      <div data-page={n} ref={ref}>
         {failed ? (
            <Word>{NO_PDF}</Word>
         ) : src ? (
            <PageImage alt={alt} onError={again} onRatio={onRatio} page={n} path={file.path} src={src} />
         ) : (
            <Waiting ratio={ratio}>
               Page {n} of {count}
            </Waiting>
         )}
      </div>
   );
}

function Pdf({ file, url, name, first, whole }: { file: SentFile; url: string | undefined; name: string; first: boolean; whole: boolean }) {
   const ref = useRef<HTMLDivElement>(null);
   const near = useNear(ref, first);
   const [count, setCount] = useState<number | null>(null);
   const [failed, setFailed] = useState(false);
   const [all, setAll] = useState(whole);
   const [ratio, setRatio] = useState(A4);
   const link = useRef(url);
   link.current = url;
   useEffect(() => {
      if (!near) return undefined;
      let live = true;
      void pdfOf(file, link.current).then(
         (pdf) => live && setCount(pdf.count),
         () => live && setFailed(true)
      );
      return () => {
         live = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [near, file.path]);
   const shown = all ? (count ?? 0) : Math.min(count ?? 0, PAGES_FIRST);
   const more = (count ?? 0) - shown;
   return (
      <div className="space-y-2" ref={ref}>
         {failed ? (
            <Word>{NO_PDF}</Word>
         ) : count === null ? (
            <Waiting ratio={A4}>Opening the PDF…</Waiting>
         ) : (
            Array.from({ length: shown }, (_, i) => (
               <PdfPage
                  alt={count > 1 ? `${name}, page ${i + 1} of ${count}` : name}
                  count={count}
                  file={file}
                  first={i === 0}
                  key={i}
                  n={i + 1}
                  onRatio={i === 0 ? setRatio : undefined}
                  ratio={ratio}
                  url={url}
               />
            ))
         )}
         {!failed && more > 0 ? (
            <button className={BTN} onClick={() => setAll(true)} type="button">
               Show the other {more} page{more === 1 ? '' : 's'}
            </button>
         ) : null}
      </div>
   );
}

/** "Open big" and "New tab" for one file. */
function FileButtons({ file, what, onBig }: { file: SentFile; what: string; onBig: () => void }) {
   const [failed, setFailed] = useState(false);
   const openTab = () => {
      setFailed(false);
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
      <div className="-mx-1 flex shrink-0 flex-wrap items-center gap-x-2">
         {failed ? (
            <span className="text-[13px] font-semibold text-red-300" role="alert">
               Could not open it. Try again.
            </span>
         ) : null}
         <button aria-label={`Open big: ${what}`} className={BTN} onClick={onBig} type="button">
            <Maximize2 aria-hidden="true" className="size-3.5" /> Open big
         </button>
         {notSaved(file) ? null : (
            <button aria-label={`New tab: ${what}`} className={BTN} onClick={openTab} type="button">
               <ExternalLink aria-hidden="true" className="size-3.5" /> New tab
            </button>
         )}
      </div>
   );
}

function FileBody({
   file,
   url,
   name,
   first,
   whole,
   onBig
}: {
   file: SentFile;
   url: string | undefined;
   name: string;
   first: boolean;
   whole: boolean;
   onBig: () => void;
}) {
   if (notSaved(file)) return <Word>{notSavedText(file)}</Word>;
   if (file.kind === 'photo') return <Photo alt={name} file={file} url={url} />;
   if (file.kind === 'pdf') return <Pdf file={file} first={first} name={name} url={url} whole={whole} />;
   if (file.kind === 'video')
      return (
         <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-[#cfc6dd]">
            This is a video. It plays in the big view.
            <button aria-label={`Open big: ${name}, the video`} className={BTN} onClick={onBig} type="button">
               Open big
            </button>
         </div>
      );
   return (
      <Word>
         {file.kind === 'heic'
            ? 'This iPhone photo type does not show in the browser. Open it in a new tab to download it.'
            : 'This cannot be shown here. Open it in a new tab.'}
      </Word>
   );
}

type ListProps = {
   /** The row's papers, the quoted one first. */
   items: SentItem[];
   urls: Record<string, string>;
   /** The file and page the row's number was read on: where "Open big" starts for that paper. */
   quoted: { key: string; file: number; page?: number } | null;
   onBig: (key: string, file: number, page?: number) => void;
   /** Every page of a long PDF at once: for a box that scrolls by itself. Left out, the first 12 and a button. */
   whole?: boolean;
};

export function PaperList({ items, urls, quoted, onBig, whole = false }: ListProps) {
   const checks = useFileChecks(items.flatMap((i) => i.files));
   return items.map((item, at) => {
      const many = item.files.length;
      const start = quoted?.key === item.key ? quoted : { file: 0, page: undefined };
      const nameOf = (n: number) => (many > 1 ? `${item.name}, file ${n + 1} of ${many}` : item.name);
      const big = (n: number) => onBig(item.key, n, n === start.file ? start.page : undefined);
      return (
         <article
            aria-label={item.name}
            className="overflow-hidden rounded-lg border border-[#2a1453] bg-[#1c0a3a]"
            data-testid="inline-paper"
            key={item.key}
         >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-[#2a1453] bg-[#241044] px-2.5 py-1.5">
               <div className="min-w-0 text-[13px] leading-snug text-[#a89bb8]">
                  <h5 className="inline text-sm font-bold text-white">{item.name}</h5>
                  {many > 1 ? `, ${many} files` : ''}. {item.place}, {bkkDateTime(item.at)}
               </div>
               <FileButtons file={item.files[start.file] ?? item.files[0]} onBig={() => big(start.file)} what={item.name} />
            </div>
            <div className="space-y-2 p-2">
               {item.files.map((file, n) => (
                  <div data-file={file.path} key={file.path}>
                     {n > 0 ? (
                        <div className="mb-1 mt-3 flex flex-wrap items-baseline justify-between gap-x-3 text-[13px] text-[#a89bb8]">
                           File {n + 1} of {many}
                           <FileButtons file={file} onBig={() => big(n)} what={nameOf(n)} />
                        </div>
                     ) : null}
                     <FileCheckLines className="fc-page" file={file} load={checks} />
                     <FileBody file={file} first={at + n === 0} name={nameOf(n)} onBig={() => big(n)} url={urls[file.path]} whole={whole} />
                  </div>
               ))}
            </div>
         </article>
      );
   });
}

/** Under the row, on a screen with no room at the side. */
export function PaperInline({
   id,
   label,
   onClose,
   ...list
}: ListProps & {
   id?: string;
   /** The row it is under. */
   label: string;
   onClose: () => void;
}) {
   const { items } = list;
   return (
      <section
         aria-label={`Papers: ${label}`}
         className={`ev-open ph-no-capture mt-2 space-y-2 bg-[#120429] px-3 py-2.5 ${BOX_EDGE}`}
         data-box="papers"
         data-clarity-mask="true"
         data-testid="paper-inline"
         id={id}
      >
         <h4 className={BOX_TITLE}>{items.length === 1 ? 'The paper' : `The papers: ${items.length}`}</h4>
         <PaperList {...list} />
         <button className={BTN} onClick={onClose} type="button">
            Hide the paper <ChevronUp aria-hidden="true" className="size-3.5" />
         </button>
      </section>
   );
}

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Check, ChevronDown, CircleHelp, Clock, TriangleAlert, X } from 'lucide-react';

import {
   type Check as FileCheck,
   fileChecks,
   onTheFile,
   papersSummary,
   requestDocuments,
   sentButNotCounted
} from '@/app/admin/documentChecks';
import { bkk, type RowPaper } from '@/app/admin/requestPipeline';
import { type FilesLoad, loadFiles, photoLinks, saveLabelCheck } from '@/app/admin/user/files/filesApi';
import { filesTheySent, type SentItem, shownLabel } from '@/app/admin/user/files/filesModel';
import { type Mark, Tile } from '@/app/admin/user/files/FilesSection';
import FileViewer from '@/app/admin/user/files/FileViewer';

// The documents of one opened request: what we need, if what they sent fits, how good it is, and the files themselves.
// The same reads, labels and large viewer as "Files they sent" on the person page.

const LINES = 'border-[#2a1453]';
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6b55f7]';
const STATUS = {
   good: { Icon: Check, text: 'text-emerald-300' },
   warn: { Icon: TriangleAlert, text: 'text-amber-300' },
   wait: { Icon: Clock, text: 'text-amber-300' },
   bad: { Icon: X, text: 'text-red-300' }
} as const;
const MARK = {
   yes: { Icon: Check, text: 'text-emerald-300' },
   no: { Icon: TriangleAlert, text: 'text-amber-300' },
   ask: { Icon: CircleHelp, text: 'text-[#a89bb8]' }
} as const;
/** Links to the pictures last 10 minutes; a request can stay open for longer. */
const LINK_MS = 8 * 60_000;
const FEW = 3;
const PAGES = 8;

function CheckLine({ check }: { check: FileCheck }) {
   const { Icon, text } = MARK[check.mark];
   return (
      <li className="flex items-start gap-1.5">
         <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${text}`} />
         <span className={check.mark === 'yes' ? 'text-[#cfc6dd]' : text}>{check.words}</span>
      </li>
   );
}

/** One document: its pages to open, what it is, and what we know about it. */
function Doc({
   item,
   paperId,
   urls,
   onOpen
}: {
   item: SentItem;
   paperId: string | null;
   urls: Record<string, string>;
   onOpen: (key: string, file: number) => void;
}) {
   const n = item.files.length;
   const shown = item.files.slice(0, PAGES);
   const facts = onTheFile(item);
   return (
      <li className={`flex gap-3 sm:flex-row sm:gap-5 ${n > 1 ? 'flex-col' : ''}`} data-testid="request-document">
         <div className="flex shrink-0 flex-wrap content-start gap-2 sm:w-[13rem]">
            {shown.map((f, i) => (
               <button
                  key={f.path}
                  type="button"
                  aria-label={`Open ${item.name}${n > 1 ? `, page ${i + 1} of ${n}` : ''}`}
                  onClick={() => onOpen(item.key, i)}
                  className={`relative rounded-lg hover:opacity-80 ${FOCUS}`}
               >
                  <Tile className={`block ${n > 1 ? 'h-[5.5rem] w-16' : 'h-28 w-20'}`} file={f} url={urls[f.path]} />
                  {i === PAGES - 1 && n > PAGES ? (
                     <span className="absolute bottom-1 right-1 rounded bg-black px-1.5 py-0.5 text-xs font-semibold text-white">
                        +{n - PAGES}
                     </span>
                  ) : null}
               </button>
            ))}
         </div>
         <div className="min-w-0 flex-1 text-sm">
            <button
               type="button"
               onClick={() => onOpen(item.key, 0)}
               className={`rounded text-left font-semibold text-[#c9a7ff] hover:underline ${FOCUS}`}
            >
               {item.name}
               {n > 1 ? `, ${n} pages` : ''}
            </button>
            <p className="text-[13px] text-[#a89bb8]">
               {bkk(item.at)}, {item.place.charAt(0).toLowerCase() + item.place.slice(1)}
            </p>
            <ul className="mt-1.5 space-y-0.5">
               {fileChecks(item, paperId).map((c) => (
                  <CheckLine key={c.key} check={c} />
               ))}
            </ul>
            {facts.length ? (
               <ul className="mt-1.5 space-y-0.5 break-words text-[#cfc6dd]">
                  {facts.map((f) => (
                     <li key={f}>{f.charAt(0).toUpperCase() + f.slice(1)}</li>
                  ))}
               </ul>
            ) : null}
         </div>
      </li>
   );
}

function Docs({
   items,
   paperId,
   urls,
   onOpen
}: {
   items: SentItem[];
   paperId: string | null;
   urls: Record<string, string>;
   onOpen: (key: string, file: number) => void;
}) {
   const [all, setAll] = useState(false);
   const shown = all ? items : items.slice(0, FEW);
   return (
      <>
         <ul className="space-y-5">
            {shown.map((item) => (
               <Doc key={item.key} item={item} paperId={paperId} urls={urls} onOpen={onOpen} />
            ))}
         </ul>
         {items.length > shown.length ? (
            <button
               type="button"
               onClick={() => setAll(true)}
               className={`mt-3 min-h-11 rounded text-[13px] font-semibold text-[#c9a7ff] hover:underline sm:min-h-0 ${FOCUS}`}
            >
               Show {items.length - shown.length} older
            </button>
         ) : null}
      </>
   );
}

export default function RequestDocuments({ userId, papers }: { userId: string; papers: RowPaper[] }) {
   const [load, setLoad] = useState<FilesLoad | null>(null);
   const [failed, setFailed] = useState(false);
   const [turn, setTurn] = useState(0);
   const [urls, setUrls] = useState<Record<string, string>>({});
   const linkedAt = useRef(0);
   const [open, setOpen] = useState<{ key: string; file: number } | null>(null);

   useEffect(() => {
      let live = true;
      setLoad(null);
      setFailed(false);
      loadFiles(userId).then(
         (l) => live && setLoad(l),
         () => live && setFailed(true)
      );
      return () => {
         live = false;
      };
   }, [userId, turn]);

   const view = useMemo(() => (load ? filesTheySent(load.input) : null), [load]);
   const docs = useMemo(() => requestDocuments(papers, view?.items ?? []), [papers, view]);
   const paths = view?.items.flatMap((i) => i.files.map((f) => f.path)).join('\n');
   const link = useCallback(async () => {
      if (!view) return;
      linkedAt.current = Date.now();
      setUrls(await photoLinks(view.items.flatMap((i) => i.files)).catch(() => ({})));
      // Links follow the files, not the marks made on them.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [paths]);
   useEffect(() => void link(), [link]);

   const onOpen = (key: string, file: number) => {
      if (Date.now() - linkedAt.current > LINK_MS) void link();
      setOpen({ key, file });
   };
   const onMark: Mark = async (item, verdict, correct) => {
      const labels = await saveLabelCheck(userId, { path: item.key, shown: shownLabel(item), verdict, correct });
      setLoad((cur) => (cur ? { ...cur, input: { ...cur.input, checks: labels.checks, sentFor: labels.sentFor } } : cur));
   };

   return (
      <div className="ph-no-capture" data-clarity-mask="true">
         <h3 className="text-sm font-semibold text-white">
            Documents{' '}
            <span className="font-normal text-[#a89bb8]">{papers.length ? papersSummary(docs.papers) : 'The loan form asks for none'}</span>
         </h3>
         {failed || load?.failed.length ? (
            <p role="alert" className="mt-1 text-sm text-red-300">
               {failed ? 'Could not load the files.' : `Could not load: ${load?.failed.join(', ')}. Some files may be missing here.`}{' '}
               <button type="button" onClick={() => setTurn((t) => t + 1)} className={`rounded font-semibold underline ${FOCUS}`}>
                  Try again
               </button>
            </p>
         ) : null}
         {papers.length ? (
            <ul className={`mt-3 border-t ${LINES}`}>
               {docs.papers.map((row) => {
                  const { paper, items } = row;
                  const again = sentButNotCounted(row);
                  const { Icon, text } = STATUS[again ? 'warn' : paper.tone];
                  return (
                     <li
                        key={paper.id}
                        data-paper={paper.id}
                        className={`grid gap-x-6 gap-y-3 border-b ${LINES} py-4 lg:grid-cols-[17rem_minmax(0,1fr)]`}
                     >
                        <div className="text-sm">
                           <h4 className="font-semibold text-white">{paper.label}</h4>
                           <p className={`mt-0.5 flex items-start gap-1.5 ${text}`}>
                              <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
                              <span className="min-w-0 break-words">{again ? 'Still needed' : paper.words}</span>
                           </p>
                        </div>
                        {items.length ? (
                           <div>
                              {again ? (
                                 <p className="mb-3 text-[13px] text-[#a89bb8]">They sent this, but it doesn’t count for this loan:</p>
                              ) : null}
                              <Docs items={items} paperId={paper.id} urls={urls} onOpen={onOpen} />
                           </div>
                        ) : load || failed ? (
                           <p className="text-sm text-[#a89bb8]">
                              {failed || load?.failed.length
                                 ? 'Not loaded'
                                 : paper.tone === 'bad'
                                   ? 'Nothing to open yet'
                                   : paper.id === 'papers_gscore' && paper.tone === 'good'
                                     ? 'No picture with this label. The score can be typed in too.'
                                     : /^They said/.test(paper.words)
                                       ? 'No file: they wrote an answer instead'
                                       : docs.others.length
                                         ? 'No file with this label. Look in the other files below.'
                                         : 'No file is saved for this one'}
                           </p>
                        ) : (
                           <div aria-busy="true" className="h-28 w-20 animate-pulse rounded-lg bg-[#241044] motion-reduce:animate-none" />
                        )}
                     </li>
                  );
               })}
            </ul>
         ) : null}
         {docs.others.length ? (
            <details
               className="group mt-3"
               open={docs.papers.every((p) => p.items.length || p.paper.tone === 'bad') && papers.length ? undefined : true}
            >
               <summary
                  className={`inline-flex min-h-11 cursor-pointer items-center rounded text-sm font-semibold text-[#c9a7ff] hover:underline sm:min-h-9 ${FOCUS}`}
               >
                  {papers.length ? 'Other files they sent' : 'Files they sent'} ({docs.others.length})
                  <ChevronDown
                     aria-hidden
                     className="ml-1 size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  />
               </summary>
               <div className="pt-3">
                  <Docs items={docs.others} paperId={null} urls={urls} onOpen={onOpen} />
               </div>
            </details>
         ) : load && !papers.length ? (
            <p className="mt-2 text-sm text-[#a89bb8]">They have sent no files.</p>
         ) : null}
         {open && view ? (
            <FileViewer
               items={view.items}
               onClose={() => setOpen(null)}
               onMark={onMark}
               open={open}
               order={[...docs.papers.flatMap((p) => p.items), ...docs.others].map((i) => i.key)}
               setOpen={setOpen}
               urls={urls}
            />
         ) : null}
      </div>
   );
}

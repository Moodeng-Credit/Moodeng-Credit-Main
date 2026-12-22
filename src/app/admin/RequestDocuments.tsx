'use client';

import { useState } from 'react';

import { Check, ChevronDown, CircleHelp, Clock, TriangleAlert, X } from 'lucide-react';

import { type Check as FileCheck, fileChecks, onTheFile, sentButNotCounted } from '@/app/admin/documentChecks';
import { bkk, type RowPaper } from '@/app/admin/requestPipeline';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import { Tile } from '@/app/admin/user/files/FilesSection';
import FileViewer from '@/app/admin/user/files/FileViewer';
import type { RequestFiles } from '@/app/admin/useRequestFiles';

// The documents of one opened request: what we need, if what they sent fits, how good it is, the files themselves, and
// what they typed on our links. The same reads, labels and large viewer as "Files they sent" on the person page.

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

type Open = (key: string, file: number) => void;
type DocsProps = { items: SentItem[]; paperId: string | null; urls: Record<string, string>; onOpen: Open };

/** One document: what it is, its pages to open, and what we know about it. One page sits next to its words; more run in a row. */
function Doc({ item, paperId, urls, onOpen }: Omit<DocsProps, 'items'> & { item: SentItem }) {
   const n = item.files.length;
   const facts = onTheFile(item);
   const name = (
      <div>
         <button
            type="button"
            onClick={() => onOpen(item.key, 0)}
            className={`rounded text-left text-sm font-semibold text-[#c9a7ff] hover:underline ${FOCUS}`}
         >
            {item.name}
            {n > 1 ? `, ${n} pages` : ''}
         </button>
         <p className="text-[13px] text-[#a89bb8]">
            {bkk(item.at)}, {item.place.charAt(0).toLowerCase() + item.place.slice(1)}
         </p>
      </div>
   );
   const pages = item.files.slice(0, PAGES).map((f, i) => (
      <button
         key={f.path}
         type="button"
         aria-label={`Open ${item.name}${n > 1 ? `, page ${i + 1} of ${n}` : ''}`}
         onClick={() => onOpen(item.key, i)}
         className={`relative shrink-0 rounded-lg hover:opacity-80 ${FOCUS}`}
      >
         <Tile className="block h-36 w-[6.5rem]" file={f} url={urls[f.path]} />
         {i === PAGES - 1 && n > PAGES ? (
            <span className="absolute bottom-1 right-1 rounded bg-black px-1.5 py-0.5 text-xs font-semibold text-white">+{n - PAGES}</span>
         ) : null}
      </button>
   ));
   const known = (
      <>
         <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {fileChecks(item, paperId).map((c) => (
               <CheckLine key={c.key} check={c} />
            ))}
         </ul>
         {facts.length ? (
            <ul className="mt-2 max-w-[70ch] space-y-0.5 break-words text-sm text-[#cfc6dd]">
               {facts.map((f) => (
                  <li key={f}>{f.charAt(0).toUpperCase() + f.slice(1)}</li>
               ))}
            </ul>
         ) : null}
      </>
   );
   return n > 1 ? (
      <li data-testid="request-document">
         {name}
         {/* On a phone the pages run off the edge, so it shows there is more to swipe. */}
         <div className="-mx-2 mt-1 flex gap-2 overflow-x-auto px-2 py-1 sm:-mx-1 sm:px-1">{pages}</div>
         {known}
      </li>
   ) : (
      <li className="flex gap-4" data-testid="request-document">
         {pages}
         <div className="min-w-0 flex-1">
            {name}
            {known}
         </div>
      </li>
   );
}

function Docs({ items, ...rest }: DocsProps) {
   const [all, setAll] = useState(false);
   const shown = all ? items : items.slice(0, FEW);
   return (
      <>
         <ul className="space-y-6">
            {shown.map((item) => (
               <Doc key={item.key} item={item} {...rest} />
            ))}
         </ul>
         {items.length > shown.length ? (
            <button
               type="button"
               onClick={() => setAll(true)}
               className={`mt-3 min-h-11 rounded text-[13px] font-semibold text-[#c9a7ff] hover:underline sm:min-h-9 ${FOCUS}`}
            >
               Show {items.length - shown.length} older
            </button>
         ) : null}
      </>
   );
}

export default function RequestDocuments({ papers, files }: { papers: RowPaper[]; files: RequestFiles }) {
   const { docs, urls, onOpen, failed, notLoaded, ready, answers } = files;
   const unread = answers.some((a) => !a.looked);
   return (
      <div className="ph-no-capture" data-clarity-mask="true">
         {failed || notLoaded.length ? (
            <p role="alert" className="mb-3 text-sm text-red-300">
               {failed ? 'Could not load the files.' : `Could not load: ${notLoaded.join(', ')}. Some files may be missing here.`}{' '}
               <button type="button" onClick={files.again} className={`rounded font-semibold underline ${FOCUS}`}>
                  Try again
               </button>
            </p>
         ) : null}
         {answers.length ? (
            <section className={`border-b ${LINES} pb-4`}>
               <h4 className="text-sm font-semibold text-white">
                  What they wrote back{unread ? <span className="font-normal text-amber-300"> (nobody has answered)</span> : null}
               </h4>
               <ul className="mt-1.5 space-y-2 text-sm">
                  {answers.map((a) => (
                     <li key={a.key} className="max-w-[70ch]">
                        <p className="break-words text-white">“{a.text}”</p>
                        <p className="text-[13px] text-[#a89bb8]">
                           {a.cant ? 'Said they can’t send' : 'About'}: {a.asked}. {bkk(a.at)}
                        </p>
                     </li>
                  ))}
               </ul>
            </section>
         ) : null}
         {papers.length ? (
            <ul>
               {docs.papers.map((row) => {
                  const { paper, items } = row;
                  const again = sentButNotCounted(row);
                  const { Icon, text } = STATUS[again ? 'warn' : paper.tone];
                  return (
                     <li key={paper.id} data-paper={paper.id} className={`border-b ${LINES} py-4`}>
                        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-0.5 text-sm">
                           <h4 className="font-semibold text-white">{paper.label}</h4>
                           <p className={`flex items-start gap-1.5 font-medium ${text}`}>
                              <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
                              <span className="min-w-0 break-words">{again ? 'Still needed' : paper.words}</span>
                           </p>
                        </div>
                        {items.length ? (
                           <div className="mt-3">
                              {again ? (
                                 <p className="mb-3 text-[13px] text-[#a89bb8]">They sent this, but it doesn’t count for this loan:</p>
                              ) : null}
                              <Docs items={items} paperId={paper.id} urls={urls} onOpen={onOpen} />
                           </div>
                        ) : ready || failed ? (
                           <p className="mt-1 text-sm text-[#a89bb8]">
                              {failed || notLoaded.length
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
                           <div
                              aria-busy="true"
                              className="mt-3 h-36 w-[6.5rem] animate-pulse rounded-lg bg-[#241044] motion-reduce:animate-none"
                           />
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
         ) : ready && !papers.length ? (
            <p className="mt-2 text-sm text-[#a89bb8]">They have sent no files.</p>
         ) : null}
         {files.open && ready ? (
            <FileViewer
               items={files.items}
               onClose={() => files.setOpen(null)}
               onMark={files.onMark}
               open={files.open}
               order={[...docs.papers.flatMap((p) => p.items), ...docs.others].map((i) => i.key)}
               setOpen={files.setOpen}
               urls={urls}
               userId={files.userId}
            />
         ) : null}
      </div>
   );
}

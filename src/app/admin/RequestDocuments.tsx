'use client';

import { useState } from 'react';

import { ChevronDown, CircleAlert, CircleCheck, CircleHelp } from 'lucide-react';

import { BentoState } from '@/app/admin/bento/Bento';
import { type Check as FileCheck, fileChecks, onTheFile, sentButNotCounted } from '@/app/admin/documentChecks';
import { bkk, type RowPaper } from '@/app/admin/requestPipeline';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import { Tile } from '@/app/admin/user/files/FilesSection';
import FileViewer from '@/app/admin/user/files/FileViewer';
import type { RequestFiles } from '@/app/admin/useRequestFiles';

// The documents of one opened request: what we need, if what they sent fits, how good it is, the files themselves, and
// what they typed on our links. The same reads, labels and large viewer as "Files they sent" on the person page.

const MARK = { yes: CircleCheck, no: CircleAlert, ask: CircleHelp } as const;
const FEW = 3;
const PAGES = 8;

function CheckLine({ check }: { check: FileCheck }) {
   const Icon = MARK[check.mark];
   return (
      <li className="bento-check" data-mark={check.mark}>
         <Icon aria-hidden strokeWidth={2.4} />
         <span>{check.words}</span>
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
         <button type="button" onClick={() => onOpen(item.key, 0)} className="bento-link bento-doc-name text-left">
            {item.name}
            {n > 1 ? `, ${n} pages` : ''}
         </button>
         <p className="bento-dim">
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
         className="bento-page-open"
      >
         <Tile className="bento-paper-page" file={f} url={urls[f.path]} />
         {i === PAGES - 1 && n > PAGES ? <span className="bento-page-more">+{n - PAGES}</span> : null}
      </button>
   ));
   const known = (
      <>
         <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            {fileChecks(item, paperId).map((c) => (
               <CheckLine key={c.key} check={c} />
            ))}
         </ul>
         {facts.length ? (
            <ul className="mt-2 max-w-[70ch] space-y-0.5 break-words">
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
      <li className="flex gap-4 max-sm:flex-col max-sm:gap-2" data-testid="request-document">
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
            <button type="button" onClick={() => setAll(true)} className="bento-link mt-2">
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
      <>
         {answers.length ? (
            <section data-full="answers" className="bento-line">
               <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
                  <h4>What they wrote back</h4>
                  {unread ? <BentoState tone="warn">Nobody has answered</BentoState> : null}
               </div>
               <ul className="mt-1.5 space-y-2">
                  {answers.map((a) => (
                     <li key={a.key} className="max-w-[70ch]">
                        <p className="break-words font-semibold">“{a.text}”</p>
                        <p className="bento-dim">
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
                  const tone =
                     again || (paper.tone === 'wait' && paper.words !== 'Sent, being read')
                        ? 'warn'
                        : paper.tone === 'wait'
                          ? 'plain'
                          : paper.tone;
                  return (
                     <li key={paper.id} data-paper={paper.id} className="bento-line">
                        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-0.5">
                           <h4>{paper.label}</h4>
                           <BentoState tone={tone}>{again ? 'Still needed' : paper.words}</BentoState>
                        </div>
                        {items.length ? (
                           <div className="mt-3">
                              {again ? <p className="bento-dim mb-3">They sent this, but it doesn’t count for this loan:</p> : null}
                              <Docs items={items} paperId={paper.id} urls={urls} onOpen={onOpen} />
                           </div>
                        ) : ready || failed ? (
                           <p className="bento-dim mt-1">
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
                           <span aria-busy="true" className="bento-wait mt-3 h-36 w-[6.5rem]" />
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
               <summary className="bento-link cursor-pointer">
                  {papers.length ? 'Other files they sent' : 'Files they sent'} ({docs.others.length})
                  <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
               </summary>
               <div className="pt-3">
                  <Docs items={docs.others} paperId={null} urls={urls} onOpen={onOpen} />
               </div>
            </details>
         ) : ready && !papers.length ? (
            <p className="bento-dim mt-2">They have sent no files.</p>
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
      </>
   );
}

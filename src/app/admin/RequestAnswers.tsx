'use client';

import type { ReactNode } from 'react';

import { BentoState, Peso } from '@/app/admin/bento/Bento';
import type { AnswerRow } from '@/app/admin/requestWalkModel';
import { countRows, PAY_PAPER } from '@/app/admin/requestWalkModel';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import { Tile } from '@/app/admin/user/files/FilesSection';
import type { RequestFiles } from '@/app/admin/useRequestFiles';

// "What they answered, and what they sent": one row for each thing we asked, always in the same three places. The
// question and the answer, the paper with an arrow to it, and what state it is in with the button for it.

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
/** The paper on a button: "Look at the payslips", "Ask for the electric bill". */
const NOUN: Record<string, string> = {
   papers_history: 'history',
   [PAY_PAPER]: 'payslips',
   papers_bill: 'bill',
   papers_electric: 'electric bill',
   papers_gscore: 'GScore',
   papers_pay_lands: 'page with their pay'
};
const noun = (id: string | null) => NOUN[id ?? ''] ?? 'paper';
/** A longer note is cut on the row; it is whole below. */
const LONG_NOTE = 140;

/** The first page of what they sent, with the next one behind it. */
export function Paper({ item, urls }: { item: SentItem; urls: Record<string, string> }) {
   const [front, back] = item.files;
   return (
      <span className="bento-paper" data-more={back ? '' : undefined}>
         {back ? <Tile className="bento-paper-page" file={back} url={urls[back.path]} /> : null}
         {front ? <Tile className="bento-paper-page" file={front} url={urls[front.path]} /> : null}
      </span>
   );
}

const Arrow = () => (
   <svg aria-hidden className="bento-arrow" viewBox="0 0 34 22">
      <path d="M32 11H4M11 4 3.5 11l7.5 7" />
   </svg>
);
const SadPaper = () => (
   <svg aria-hidden className="bento-sad" viewBox="-2 -1 84 110">
      <path className="bento-sad-edge" d="M6 2h56l16 16v82a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V8a6 6 0 0 1 6-6Z" />
      <circle cx="29" cy="50" r="3.4" />
      <circle cx="50" cy="50" r="3.4" />
      <path className="bento-sad-mouth" d="M32 66q7.5-6 15 0" />
      <path className="bento-sad-tear" d="M54 58q3 5 0 7q-3-2 0-7Z" />
   </svg>
);

function Sent({ row, files, onGo }: { row: AnswerRow; files: RequestFiles; onGo: (selector: string) => void }) {
   if (row.note) {
      const long = row.note.text.length > LONG_NOTE;
      return (
         <>
            <Arrow />
            <div className="min-w-0">
               <p className="bento-label">{row.note.from}</p>
               <p className="bento-note">“{long ? `${row.note.text.slice(0, LONG_NOTE).trimEnd()}…` : row.note.text}”</p>
               {long && row.go ? (
                  <button type="button" onClick={() => row.go && onGo(row.go)} className="bento-link">
                     Read all of it
                  </button>
               ) : null}
            </div>
         </>
      );
   }
   if (!row.files && row.key !== 'pay' && row.key !== 'job') return null;
   const [item, ...older] = row.files ?? [];
   if (!item) {
      // The job may have a letter among the files, so it waits for them too.
      if (row.files || row.key === 'job') {
         if (!files.ready && !files.failed) return <span role="img" aria-label="Loading the files" className="bento-paper bento-wait" />;
         if (files.failed || files.notLoaded.length) return <p className="bento-dim">Files not loaded</p>;
      }
      if (!row.files) return <p className="bento-dim">No paper asked</p>;
      return row.tone === 'missing' ? (
         <>
            <SadPaper />
            <b>Nothing sent yet</b>
         </>
      ) : (
         <p className="bento-dim">{/^They said/.test(row.words ?? '') ? 'They wrote an answer, no file' : 'No file with this label'}</p>
      );
   }
   const pages = item.files.length > 1 ? `${item.files.length} pages, ` : '';
   return (
      <>
         <Arrow />
         <div className="min-w-0">
            <button
               type="button"
               aria-label={`Open ${item.name}, ${pages}sent ${day(item.at)}`}
               onClick={() => files.onOpen(item.key, 0)}
               className="bento-paper-open"
            >
               <Paper item={item} urls={files.urls} />
               <span className="min-w-0">
                  <b>{item.name}</b>
                  <span className="bento-dim">
                     {pages}
                     {day(item.at)}
                  </span>
               </span>
            </button>
            {older.length && row.go ? (
               <button type="button" onClick={() => row.go && onGo(row.go)} className="bento-link">
                  and {older.length} older
               </button>
            ) : null}
         </div>
      </>
   );
}

type StateProps = { row: AnswerRow; files: RequestFiles; ask?: () => void; onGo: (selector: string) => void };

function State({ row, files, ask, onGo }: StateProps) {
   const { tone, words } = row;
   const first = row.files?.[0];
   const askButton = ask ? (
      <button type="button" data-do={`ask-${row.paperId}`} onClick={ask} className="bento-btn">
         Ask for the {noun(row.paperId)}
      </button>
   ) : null;
   if (tone === 'ok') return <BentoState tone="good">{words ?? 'OK'}</BentoState>;
   if (tone === 'need')
      return (
         <>
            <BentoState tone="warn" pill>
               Needs you
            </BentoState>
            {words ? <p className="bento-why">{words}</p> : null}
            {first ? (
               <button type="button" onClick={() => files.onOpen(first.key, 0)} className="bento-btn" data-kind="ink">
                  Look at the {noun(row.paperId)}
               </button>
            ) : row.go && (files.ready || files.failed) ? (
               <button type="button" onClick={() => row.go && onGo(row.go)} className="bento-link">
                  See it in full
               </button>
            ) : null}
         </>
      );
   if (tone === 'missing')
      return (
         <>
            <BentoState tone="bad" pill>
               {!row.paperId ? words : first ? 'Still needed' : 'Missing'}
            </BentoState>
            {row.paperId && words ? <p className="bento-why">{words}</p> : null}
            {askButton}
         </>
      );
   if (tone === 'theirs')
      return (
         <>
            <BentoState tone="plain" pill>
               Their move
            </BentoState>
            {words ? <p className="bento-why">{words}</p> : null}
            {askButton}
         </>
      );
   return words ? <BentoState tone="plain">{words}</BentoState> : null;
}

const BOX = { need: 'butter', theirs: undefined, wait: undefined, ok: undefined, plain: undefined } as const;

type Props = {
   rows: AnswerRow[];
   files: RequestFiles;
   /** The papers the ask form can ask for. */
   canAsk: readonly string[];
   onAsk: (paperId: string) => void;
   /** The row its ask form is open under, and the form. */
   askAt: string | null;
   askForm: ReactNode;
   onGo: (selector: string) => void;
};

export default function RequestAnswers({ rows, files, canAsk, onAsk, askAt, askForm, onGo }: Props) {
   const needs = countRows(rows, 'need');
   const theirs = countRows(rows, 'theirs');
   const missing = rows.filter((r) => r.tone === 'missing' && r.paperId).length;
   const ok = countRows(rows, 'ok');
   return (
      <section aria-labelledby="request-answers">
         <div className="bento-rows-head">
            <h2 id="request-answers">What they answered, and what they sent</h2>
            <p>
               {needs ? (
                  <BentoState tone="warn">
                     {needs} need{needs === 1 ? 's' : ''} you
                  </BentoState>
               ) : null}
               {missing ? <BentoState tone="bad">{missing} missing</BentoState> : null}
               {theirs ? <BentoState tone="plain">{theirs} waiting on them</BentoState> : null}
               {ok ? <BentoState tone="good">{ok} OK</BentoState> : null}
            </p>
         </div>
         {files.failed || files.notLoaded.length ? (
            <div role="alert" className="bento-alert">
               <BentoState tone="bad">
                  {files.failed
                     ? 'Could not load the files.'
                     : `Could not load: ${files.notLoaded.join(', ')}. Some papers may not show here.`}
               </BentoState>
               <button type="button" onClick={files.again} className="bento-link">
                  Try again
               </button>
            </div>
         ) : null}
         <ul className="bento-rows">
            {rows.map((r) => {
               const empty = r.tone === 'missing' && r.paperId && !r.files?.length && !files.failed && !files.notLoaded.length;
               const box = r.tone === 'missing' ? (empty ? 'missing' : 'blush') : BOX[r.tone];
               return (
                  <li
                     key={r.key}
                     data-row={r.key}
                     data-state={r.tone}
                     data-big={r.tone === 'need' || r.tone === 'theirs' || (r.tone === 'missing' && r.paperId) ? '' : undefined}
                     data-tone={box}
                     className="bento-box bento-row"
                  >
                     <div className="bento-row-said">
                        <p className={r.answer || r.loading ? 'bento-label' : 'bento-num'}>{r.label}</p>
                        {r.loading ? <span role="img" aria-label="Loading" className="bento-wait mt-1.5 h-5 w-3/4" /> : null}
                        {r.answer ? (
                           r.dim ? (
                              <p className="bento-dim">{r.answer}</p>
                           ) : (
                              <p className="bento-num">
                                 <Peso>{r.answer}</Peso>
                              </p>
                           )
                        ) : null}
                     </div>
                     <div className="bento-row-sent">
                        <Sent row={r} files={files} onGo={onGo} />
                     </div>
                     <div className="bento-row-state">
                        <State
                           row={r}
                           files={files}
                           onGo={onGo}
                           ask={
                              r.paperId && r.paperId !== askAt && canAsk.includes(r.paperId) ? () => onAsk(r.paperId as string) : undefined
                           }
                        />
                     </div>
                     {r.paperId && r.paperId === askAt ? <div className="bento-sheet bento-row-form">{askForm}</div> : null}
                  </li>
               );
            })}
         </ul>
      </section>
   );
}

'use client';

import { useState } from 'react';

import { Link } from 'react-router-dom';

import { adminRequestApprove, turnDownRequest } from '@/app/admin/adminSupabase';
import { afterAsk } from '@/app/admin/askPapers';
import { papersSummary } from '@/app/admin/documentChecks';
import RequestAskForm from '@/app/admin/RequestAskForm';
import RequestCallInfo from '@/app/admin/RequestCallInfo';
import RequestDocuments from '@/app/admin/RequestDocuments';
import { APPROVE, BAR, errorMessage, FOCUS, LINES, STOP, TAP } from '@/app/admin/requestLook';
import { bkk, groupOf, howLong, money, type PipelineRow, rowWords, STEP_LABELS, type StepState } from '@/app/admin/requestPipeline';
import { BUTTON, LINK } from '@/app/admin/user/pageParts';
import { useRequestFiles } from '@/app/admin/useRequestFiles';

const STEP_TEXT: Record<StepState, string> = {
   done: 'text-[#cfc6dd]',
   now: 'text-amber-300 font-semibold',
   todo: 'text-[#a89bb8]',
   skip: 'text-[#a89bb8]',
   bad: 'text-red-300 font-semibold'
};
// Said out loud by a screen reader; on screen the bar's colour says it.
const STEP_SAID: Record<StepState, string> = {
   done: 'done',
   now: 'waiting here',
   todo: 'not yet',
   skip: 'not needed',
   bad: 'stopped here'
};
/** One tap fills the reason; it can still be changed before it is saved. */
const REASONS = ['Papers checked by hand', 'Paid in cash, no payslip', 'Always paid us back on time'];

// On a phone one part at a time; from a tablet up everything is on the page at once.
const PARTS = [
   { key: 'documents', label: 'Documents' },
   { key: 'call', label: 'Call' },
   { key: 'request', label: 'Request' }
] as const;
type Part = (typeof PARTS)[number]['key'];

type Props = {
   row: PipelineRow;
   now: number;
   /** Funded, removed or blocked: it is over. */
   closed: boolean;
   /** Indonesian loans are paid from the whole-page view. */
   indonesian: boolean;
   onClose: () => void;
   /** It worked: say so above the table (this person moves to another tab) and read the list again. */
   onDone: (message: string) => Promise<void>;
   onRemove?: (loanId: string) => boolean;
   onWhole?: () => void;
};

/**
 * One request, dropped down under its line. The documents lead; the call sheet, the request and its steps stand beside
 * them (below them on a tablet, behind two buttons on a phone). The decision stays in reach at the bottom.
 */
export default function RequestPanel({ row, now, closed, indonesian, onClose, onDone, onRemove, onWhole }: Props) {
   const files = useRequestFiles(row.userId, row.papers);
   const [part, setPart] = useState<Part>('documents');
   const [doing, setDoing] = useState<'approve' | 'ask' | null>(null);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState<string | null>(null);
   // On a phone the keyboard would cover the one-tap reasons.
   const touch = Boolean(window.matchMedia?.('(pointer: coarse)').matches);

   const run = async (work: () => Promise<void>) => {
      setBusy(true);
      setFailed(null);
      try {
         await work();
      } catch (err) {
         setFailed(errorMessage(err));
      } finally {
         setBusy(false);
      }
   };
   const approve = () =>
      run(async () => {
         if (!row.approve || note.trim().length < 3) return;
         const r = await adminRequestApprove(row.userId, note.trim());
         const held = r.request?.hold;
         await onDone(
            row.requestId
               ? held
                  ? `${row.name}: approved, but the request is still off the board (${held.replace(/_/g, ' ')}).`
                  : `${row.name}: approved. On the board now, fund it from there.`
               : `${row.name}: approved. ${row.approve.after}`
         );
      });
   const closeAccount = () => {
      if (
         !window.confirm(
            `Close ${row.name}'s account? They get the kind message ("Thank you… We can't offer you a loan") and can't send a new request. ` +
               `A loan they owe stays the same. Undo in Telegram: /reopen, then /approve.`
         )
      )
         return;
      void run(async () => {
         const r = await turnDownRequest(row.userId);
         if (r.ok) await onDone(`${row.name}: ${r.summary}`);
         else setFailed(r.summary);
      });
   };
   const remove = () => {
      setFailed(null);
      if (row.requestId && !onRemove?.(row.requestId)) setFailed('This request is still loading. Try again in a few seconds.');
   };

   const { requestId, ask } = row;
   // Only once lenders could fund it too: before that, our check comes first.
   const pay = indonesian && groupOf(row) === 'board';
   const decides = Boolean(ask || row.approve || row.canClose || (requestId && (onRemove || (pay && onWhole))));
   const shown = (key: Part) => (part === key ? '' : 'max-md:hidden');
   const summary = row.papers.length ? papersSummary(files.docs.papers) : 'The loan form asks for none';
   return (
      <div
         role="region"
         aria-label={`Request from ${row.name}`}
         onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            if (doing) setDoing(null);
            else onClose();
         }}
      >
         <div
            role="group"
            aria-label="What to look at"
            className={`sticky top-16 z-10 grid grid-cols-3 border-b ${LINES} bg-[#1c0a3a] md:hidden`}
         >
            {PARTS.map((p) => (
               <button
                  key={p.key}
                  type="button"
                  aria-pressed={part === p.key}
                  onClick={() => setPart(p.key)}
                  className={`-mb-px min-h-12 border-b-2 text-sm ${FOCUS} ${
                     part === p.key ? 'border-[#8336f0] font-semibold text-white' : 'border-transparent font-medium text-[#a89bb8]'
                  }`}
               >
                  {p.label}
               </button>
            ))}
         </div>

         <div className="px-2 pb-6 pt-4 sm:px-4 sm:pt-5 xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-x-12">
            <div className={`min-w-0 ${shown('documents')}`}>
               {/* Only when the line above doesn't already say it. */}
               {row.headline.includes(rowWords(row)) ? null : (
                  <p className="mb-4 max-w-[70ch] text-sm leading-relaxed text-[#e8e0f2]">{row.headline}</p>
               )}
               <div className={`flex flex-wrap items-baseline justify-between gap-x-4 border-b ${LINES} pb-2`}>
                  <h3 className="text-base font-semibold text-white max-md:sr-only">Documents</h3>
                  <p className="text-sm text-[#a89bb8]">{summary}</p>
               </div>
               <div className="pt-3">
                  <RequestDocuments papers={row.papers} files={files} />
               </div>
               {row.checks.length ? (
                  <div className="mt-6">
                     <h3 className="mb-2 text-sm font-semibold text-white">What our checks found</h3>
                     <ul className="space-y-2 text-sm">
                        {row.checks.map((c) => (
                           <li key={`${c.label}|${c.words}`} className="grid gap-x-6 sm:grid-cols-[13rem_minmax(0,1fr)]">
                              <span className="text-white">{c.label}</span>
                              <span className={c.tone === 'wait' ? 'text-amber-300' : 'text-[#cfc6dd]'}>{c.words}</span>
                           </li>
                        ))}
                     </ul>
                  </div>
               ) : null}
            </div>

            <div className="min-w-0 md:max-xl:mt-8 md:max-xl:grid md:max-xl:grid-cols-2 md:max-xl:gap-x-10">
               <section className={shown('call')}>
                  <RequestCallInfo userId={row.userId} now={now} />
               </section>
               <div className={`xl:mt-6 xl:border-t xl:pt-5 ${LINES} ${shown('request')}`}>
                  <h3 className="mb-2 text-sm font-semibold text-white">The request</h3>
                  <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                     <dt className="text-[#a89bb8]">Asks for</dt>
                     <dd className="tabular-nums text-white">
                        {money(row.amount)}
                        {row.repay ? <span className="text-[#a89bb8]">, pays back {money(row.repay)}</span> : null}
                     </dd>
                     {row.reason ? (
                        <>
                           <dt className="text-[#a89bb8]">For</dt>
                           <dd className="break-words text-white">{row.reason}</dd>
                        </>
                     ) : null}
                     {row.since ? (
                        <>
                           <dt className="text-[#a89bb8]">{closed ? 'When' : 'Waiting'}</dt>
                           <dd className="text-white">{closed ? bkk(row.since) : `${howLong(row.since, now)}, since ${bkk(row.since)}`}</dd>
                        </>
                     ) : null}
                     {row.linkLines.length ? (
                        <>
                           <dt className="text-[#a89bb8]">Proof link</dt>
                           <dd className="text-white">
                              {row.linkLines.map((l) => (
                                 <span key={l} className="block">
                                    {l}
                                 </span>
                              ))}
                           </dd>
                        </>
                     ) : null}
                  </dl>
                  <h3 className="mb-1.5 mt-5 text-sm font-semibold text-white">Steps</h3>
                  <ol className="text-sm">
                     {row.steps.map((s) => (
                        <li key={s.key} className="grid grid-cols-[0.5rem_5.5rem_minmax(0,1fr)] items-baseline gap-x-2 py-1">
                           <span className={`size-2 rounded-full ${BAR[s.state]}`} aria-hidden />
                           <span className={s.state === 'todo' || s.state === 'skip' ? 'text-[#a89bb8]' : 'text-white'}>
                              {STEP_LABELS[s.key]}
                              <span className="sr-only"> ({STEP_SAID[s.state]})</span>
                           </span>
                           <span className={`min-w-0 break-words ${STEP_TEXT[s.state]}`}>{s.words}</span>
                        </li>
                     ))}
                  </ol>
                  <div className="mt-2 flex flex-col items-start">
                     {requestId && onWhole ? (
                        <button type="button" onClick={onWhole} className={`${LINK} min-h-11 text-left md:min-h-9`}>
                           {indonesian ? 'Payment, contact, scorecard and review note' : 'Scorecard and review note'}
                        </button>
                     ) : null}
                     <Link to={`/admin/user/${row.userId}`} className={`${LINK} min-h-11 md:!hidden`}>
                        Open their page
                     </Link>
                  </div>
               </div>
            </div>
         </div>

         <div
            className={`sticky bottom-0 z-10 border-t ${LINES} bg-[#1c0a3a] px-2 pt-3 sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${decides || failed ? '' : 'max-sm:hidden'}`}
         >
            {failed ? (
               <p role="alert" className="mb-2 text-sm text-red-300">
                  {failed}
               </p>
            ) : null}
            {doing === 'ask' && ask ? (
               <RequestAskForm
                  userId={row.userId}
                  ask={ask}
                  files={files}
                  onCancel={() => setDoing(null)}
                  onSent={(asked, removeAt) => onDone(afterAsk(row.name, asked, removeAt))}
               />
            ) : doing === 'approve' && row.approve ? (
               <form
                  onSubmit={(e) => {
                     e.preventDefault();
                     void approve();
                  }}
               >
                  <p className="text-[13px] font-medium text-white">Why is it OK?</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                     {REASONS.map((r, i) => (
                        <button
                           key={r}
                           type="button"
                           autoFocus={touch && i === 0}
                           onClick={() => setNote(r)}
                           className={`min-h-11 rounded-md bg-[#241044] px-2.5 text-[13px] text-[#e8e0f2] hover:bg-[#3d1f6e] sm:min-h-8 ${FOCUS}`}
                        >
                           {r}
                        </button>
                     ))}
                  </div>
                  <label className="block text-[13px] font-medium text-white">
                     <span className="sr-only">Or write why</span>
                     <input
                        autoFocus={!touch}
                        placeholder="Or write why"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        maxLength={300}
                        className={`mt-2 block w-full rounded-lg border border-[#3d1f6e] bg-[#1c0a3a] px-3 py-2 text-base font-normal text-white sm:text-sm ${FOCUS}`}
                     />
                  </label>
                  <p className="mt-2 text-[13px] text-[#a89bb8]">Saved with your name. Their proof link is marked as looked at.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                     <button type="submit" disabled={busy || note.trim().length < 3} className={`${APPROVE} max-sm:flex-1`}>
                        {busy ? 'Approving…' : row.approve.label}
                     </button>
                     <button type="button" onClick={() => setDoing(null)} className={`${BUTTON} ${TAP}`}>
                        Cancel
                     </button>
                  </div>
               </form>
            ) : (
               <div className="flex flex-wrap items-center gap-2">
                  {pay && requestId && onWhole ? (
                     <button type="button" onClick={onWhole} className={`${APPROVE} max-sm:flex-1`}>
                        Pay this loan
                     </button>
                  ) : null}
                  {row.approve ? (
                     <button type="button" onClick={() => setDoing('approve')} className={`${APPROVE} max-sm:min-w-full`}>
                        {row.approve.label}
                     </button>
                  ) : null}
                  {ask ? (
                     <button type="button" onClick={() => setDoing('ask')} className={`${BUTTON} ${TAP} max-sm:flex-1`}>
                        {ask.papers.length === 1 ? 'Ask for 1 missing paper' : `Ask for ${ask.papers.length} missing papers`}
                     </button>
                  ) : null}
                  {requestId && onRemove ? (
                     <button type="button" disabled={busy} onClick={remove} className={`${STOP} max-sm:flex-1`}>
                        Remove request
                     </button>
                  ) : null}
                  {row.canClose ? (
                     <button type="button" disabled={busy} onClick={closeAccount} className={`${STOP} max-sm:flex-1`}>
                        Close account
                     </button>
                  ) : null}
                  <Link to={`/admin/user/${row.userId}`} className={`${BUTTON} ${TAP} ml-auto max-sm:!hidden`}>
                     Open their page
                  </Link>
               </div>
            )}
         </div>
      </div>
   );
}

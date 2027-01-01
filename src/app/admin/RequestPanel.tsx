'use client';

import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';

import { ArrowRight } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';

import { pickedPurpose } from '@/app/admin/scorecard/emmaChecklist';
import { type AdminCallFace, adminRequestApprove, turnDownRequest } from '@/app/admin/adminSupabase';
import { afterAsk } from '@/app/admin/askPapers';
import { BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import { papersSummary } from '@/app/admin/documentChecks';
import { APPROVE_ANYWAY } from '@/app/admin/paperCheckLines';
import { CHECKING, usePaperWarnings } from '@/app/admin/PaperWarnings';
import RequestAnswers from '@/app/admin/RequestAnswers';
import RequestAskForm from '@/app/admin/RequestAskForm';
import RequestBetting from '@/app/admin/RequestBetting';
import RequestCallInfo from '@/app/admin/RequestCallInfo';
import RequestDocuments from '@/app/admin/RequestDocuments';
import { errorMessage } from '@/app/admin/requestLook';
import {
   bkk,
   currentStep,
   groupOf,
   howLong,
   money,
   type PipelineRow,
   rowWords,
   STEP_LABELS,
   type StepState
} from '@/app/admin/requestPipeline';
import { answerRows, type DossierLoad, dueWords, moveOf } from '@/app/admin/requestWalkModel';
import RequestWho from '@/app/admin/RequestWho';
import { sharedDossier } from '@/app/admin/sharedLoads';
import TeamNotes from '@/app/admin/TeamNotes';
import { saveTrail } from '@/app/admin/trail/adminTrail';
import type { PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { useRequestFiles } from '@/app/admin/useRequestFiles';

const STEP_LOOK: Record<StepState, { tone: BentoTone; said: string }> = {
   done: { tone: 'good', said: 'done' },
   now: { tone: 'warn', said: 'waiting here' },
   todo: { tone: 'plain', said: 'not yet' },
   skip: { tone: 'plain', said: 'not needed' },
   bad: { tone: 'bad', said: 'stopped here' }
};
/** One tap fills the reason; it can still be changed before it is saved. */
const REASONS = ['Papers checked by hand', 'Paid in cash, no payslip', 'Always paid us back on time'];
/** What the purple box need not say, because a row right under it says it with the paper. */
const ON_A_ROW = /^(Our reader failed|A person must look|Waiting for their papers)/;

/** The dossier, and a way to read it again. */
function useDossier(userId: string): { d: DossierLoad; again: () => void } {
   const [d, setD] = useState<DossierLoad>(undefined);
   const [turn, setTurn] = useState(0);
   useEffect(() => {
      let live = true;
      setD(undefined);
      sharedDossier(userId).then(
         (x) => live && setD(x ?? null),
         () => live && setD(null)
      );
      return () => {
         live = false;
      };
   }, [userId, turn]);
   return { d, again: () => setTurn((t) => t + 1) };
}

type Doing = { what: 'approve' } | { what: 'ask'; at: 'top' | string };
/** The button a form was opened with, to go back to when it closes. */
const buttonOf = (doing: Doing) => (doing.what === 'approve' ? 'approve' : `ask-${doing.at}`);

type Props = {
   row: PipelineRow;
   face: AdminCallFace | undefined;
   now: number;
   /** Funded, removed or blocked: it is over. */
   closed: boolean;
   /** Indonesian loans are paid from the whole-page view. */
   indonesian: boolean;
   nameRef: RefObject<HTMLHeadingElement | null>;
   onClose: () => void;
   /** It worked: say so above the list (this person moves to another group) and read the list again. */
   onDone: (message: string) => Promise<void>;
   onRemove?: (loanId: string) => boolean;
   onWhole?: () => void;
   /** The list this request was opened from, so the person page can go back to it and step on. */
   trail?: PersonLinkTrail;
};

/**
 * One request, opened: who they are and every time they borrowed, the purple box with the amount and the decision, one
 * row for each thing they answered and sent, and everything in full under it.
 */
export default function RequestPanel({ row, face, now, closed, indonesian, nameRef, onClose, onDone, onRemove, onWhole, trail }: Props) {
   const files = useRequestFiles(row.userId, row.papers);
   const { d, again } = useDossier(row.userId);
   const location = useLocation();
   const panel = useRef<HTMLDivElement>(null);
   const [doing, setDoing] = useState<Doing | null>(null);
   const [note, setNote] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState<string | null>(null);
   // On a phone the keyboard would cover the one-tap reasons.
   const touch = Boolean(window.matchMedia?.('(pointer: coarse)').matches);

   // Read again when the Approve form opens: the list may have been open for hours.
   const warnings = usePaperWarnings(doing?.what === 'approve' ? [row.userId] : [])(row.userId);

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
         const r = await adminRequestApprove(row.userId, note.trim(), warnings.at);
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
   const closeForm = () => {
      if (!doing) return;
      const from = buttonOf(doing);
      setDoing(null);
      requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>(`[data-do="${from}"]`)?.focus());
   };

   /** From a row to its full detail below. */
   const go = (selector: string) => {
      const target = panel.current?.querySelector<HTMLElement>(selector);
      if (!target) return;
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
      const title = target.querySelector<HTMLElement>('h3, h4') ?? target;
      if (title.tabIndex < 0) title.tabIndex = -1;
      title.focus({ preventScroll: true });
   };

   const { requestId, ask } = row;
   const { answers, items, docs } = files;
   const rows = useMemo(
      () => answerRows({ papers: docs.papers, answers, items }, d, now, closed),
      [docs.papers, answers, items, d, now, closed]
   );
   const move = moveOf(row, now);
   // Beside what they wrote: the two are two answers to one question, and do not always agree.
   const picked = d ? pickedPurpose(d.user) : null;
   const due = dueWords(row.due);
   const words = rowWords(row);
   // Papers nobody checked (photos not read for betting, a paper our AI could not read): said next to the decision,
   // and again at the yes. The full list is "What our checks found", further down.
   const open = closed ? [] : row.checks.filter((c) => c.open);
   const onARow = !closed && (currentStep(row)?.key === 'papers' || ON_A_ROW.test(words));
   // Only once lenders could fund it too: before that, our check comes first. A started payout keeps it (it may have failed).
   const pay = indonesian && (groupOf(row) === 'board' || row.paying) && requestId && onWhole;
   // Ours to decide, but not with a button here (not approved yet, over their cap): their own page has it.
   const elsewhere = row.whose === 'us' && !row.approve && !row.closesItself && !pay;
   const askForm = ask ? (
      <RequestAskForm
         userId={row.userId}
         ask={ask}
         files={files}
         onCancel={closeForm}
         onSent={(asked, removeAt) => onDone(afterAsk(row.name, asked, removeAt))}
      />
   ) : null;
   const page = `/admin/user/${row.userId}`;
   const rememberList = () => {
      if (trail) saveTrail({ ...trail, path: trail.path ?? `${location.pathname}${location.search}`, scrollY: window.scrollY });
   };

   return (
      <div
         ref={panel}
         role="region"
         aria-label={`Request from ${row.name}`}
         data-clarity-mask="true"
         className="ph-no-capture"
         onKeyDown={(e) => {
            // An open paper closes itself first.
            if (e.key !== 'Escape' || files.open) return;
            if (doing) closeForm();
            else onClose();
         }}
      >
         <div className="bento-opened">
            <RequestWho row={row} face={face} d={d} again={again} now={now} nameRef={nameRef} trail={trail} />

            <section aria-label="The request" className="bento-box bento-ask" data-tone="nori">
               <p className="bento-ask-label">{closed ? 'Asked for' : 'Asks for'}</p>
               <p className="bento-num bento-ask-amount" data-long={money(row.amount).length > 5 ? '' : undefined}>
                  {money(row.amount)}
               </p>
               {row.repay ? (
                  <p>
                     pays back{' '}
                     <b>
                        {money(row.repay)}
                        {due ? ` on ${due}` : ''}
                     </b>
                  </p>
               ) : null}
               {row.reason ? (
                  <p className="break-words">
                     For <b>“{row.reason}”</b>
                  </p>
               ) : null}
               {picked ? (
                  <p className="break-words" data-testid="ask-picked-purpose">
                     {picked.src} they picked: <b>{picked.text}</b>
                  </p>
               ) : null}
               <p className="mt-2">
                  <BentoState tone={move.tone} pill>
                     {move.words}
                  </BentoState>
               </p>
               {onARow ? null : <p className="break-words">{closed || row.closesItself ? row.headline : words}</p>}

               <div className="bento-ask-do">
                  {failed ? (
                     <p role="alert" className="bento-sheet">
                        <BentoState tone="bad">{failed}</BentoState>
                     </p>
                  ) : null}
                  {doing?.what === 'ask' && doing.at === 'top' && ask ? (
                     <div className="bento-sheet">{askForm}</div>
                  ) : doing?.what === 'approve' && row.approve ? (
                     <form
                        className="bento-sheet"
                        onSubmit={(e) => {
                           e.preventDefault();
                           void approve();
                        }}
                     >
                        <h3>Why is it OK?</h3>
                        <div className="mt-3 grid gap-2">
                           {REASONS.map((r, i) => (
                              <button
                                 key={r}
                                 type="button"
                                 autoFocus={touch && i === 0}
                                 aria-pressed={note === r}
                                 onClick={() => setNote(r)}
                                 className="bento-pick"
                              >
                                 {r}
                              </button>
                           ))}
                        </div>
                        <label className="mt-3 block">
                           <span className="sr-only">Or write why</span>
                           <input
                              autoFocus={!touch}
                              placeholder="Or write why"
                              value={note}
                              onChange={(e) => setNote(e.target.value)}
                              maxLength={300}
                              className="bento-field"
                           />
                        </label>
                        <p className="bento-dim mt-2">
                           Saved with your name. Anything still open is kept as a team note. Their proof link is marked as looked at.
                        </p>
                        {warnings.loading ? (
                           <p className="bento-dim mt-3" role="status">
                              {CHECKING}
                           </p>
                        ) : null}
                        {warnings.lines.length ? (
                           <div className="mt-3 grid gap-1">
                              {warnings.lines.map((w) => (
                                 <p key={w}>
                                    <BentoState tone="warn">{w}</BentoState>
                                 </p>
                              ))}
                              <p className="font-semibold">{APPROVE_ANYWAY}</p>
                           </div>
                        ) : null}
                        <div className="mt-3 grid gap-3">
                           <button
                              type="submit"
                              disabled={busy || warnings.loading || note.trim().length < 3}
                              className="bento-btn"
                              data-kind="go"
                           >
                              {busy ? 'Approving…' : row.approve.label}
                           </button>
                           <button type="button" onClick={closeForm} className="bento-btn">
                              Cancel
                           </button>
                        </div>
                     </form>
                  ) : (
                     <>
                        {open.length ? (
                           <div className="bento-sheet grid gap-2">
                              {open.map((c) => (
                                 <p key={`${c.label}|${c.words}`} className="break-words">
                                    <BentoState tone="warn">{c.label}</BentoState>
                                    <span className="block">{c.words}</span>
                                 </p>
                              ))}
                           </div>
                        ) : null}
                        {pay ? (
                           <button type="button" onClick={onWhole} className="bento-btn" data-kind="go">
                              Pay this loan
                           </button>
                        ) : null}
                        {row.approve ? (
                           <button
                              type="button"
                              data-do="approve"
                              onClick={() => setDoing({ what: 'approve' })}
                              className="bento-btn"
                              data-kind="go"
                           >
                              {row.approve.label}
                           </button>
                        ) : null}
                        {elsewhere ? (
                           <Link to={page} onClick={rememberList} className="bento-btn" data-kind="go">
                              Decide on their page
                           </Link>
                        ) : null}
                        {ask ? (
                           <button
                              type="button"
                              data-do="ask-top"
                              onClick={() => setDoing({ what: 'ask', at: 'top' })}
                              className="bento-btn"
                           >
                              {ask.papers.length === 1 ? 'Ask for 1 missing paper' : `Ask for ${ask.papers.length} missing papers`}
                           </button>
                        ) : null}
                     </>
                  )}
               </div>
            </section>

            <div className="bento-box bento-quiet">
               <Link to={page} onClick={rememberList} className="bento-link">
                  Open their page <ArrowRight aria-hidden className="size-[18px]" strokeWidth={2.6} />
               </Link>
               {requestId && onRemove ? (
                  <button type="button" disabled={busy} onClick={remove} className="bento-link" data-tone="bad">
                     Remove request
                  </button>
               ) : null}
               {row.canClose ? (
                  <button type="button" disabled={busy} onClick={closeAccount} className="bento-link" data-tone="bad">
                     Close account
                  </button>
               ) : null}
            </div>
         </div>

         {row.bet && !closed ? <RequestBetting userId={row.userId} name={row.name} trail={trail} /> : null}

         <TeamNotes look="bento" userId={row.userId} />

         <RequestAnswers
            rows={rows}
            files={files}
            canAsk={ask?.papers.map((p) => p.id) ?? []}
            onAsk={(at) => setDoing({ what: 'ask', at })}
            askAt={doing?.what === 'ask' && doing.at !== 'top' ? doing.at : null}
            askForm={askForm}
            onGo={go}
         />

         <section aria-labelledby="request-full" className="bento-full">
            <h2 id="request-full">Everything in full</h2>
            <div className="bento-box" data-tone="white">
               <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <h3>Documents</h3>
                  <p className="bento-dim">{row.papers.length ? papersSummary(docs.papers) : 'The loan form asks for none'}</p>
               </div>
               <RequestDocuments papers={row.papers} files={files} />
            </div>
            {row.checks.length ? (
               <div className="bento-box" data-tone="white">
                  <h3>What our checks found</h3>
                  <dl className="bento-facts mt-2">
                     {row.checks.map((c) => (
                        <div key={`${c.label}|${c.words}`}>
                           <dt>{c.label}</dt>
                           <dd>{c.tone === 'wait' ? <BentoState tone={c.red ? 'bad' : 'warn'}>{c.words}</BentoState> : c.words}</dd>
                        </div>
                     ))}
                  </dl>
               </div>
            ) : null}
            <div className="bento-full-two">
               <div data-full="call" className="bento-box" data-tone="white">
                  <RequestCallInfo userId={row.userId} d={d} again={again} now={now} />
               </div>
               <div data-full="request" className="bento-box" data-tone="white">
                  <h3>The request</h3>
                  <p className="mt-2 break-words">{row.headline}</p>
                  <dl className="bento-facts mt-2">
                     <div>
                        <dt>Asks for</dt>
                        <dd>
                           {money(row.amount)}
                           {row.repay ? `, pays back ${money(row.repay)}` : ''}
                           {row.repay && due ? ` on ${due}` : ''}
                        </dd>
                     </div>
                     {row.reason ? (
                        <div>
                           <dt>For</dt>
                           <dd>
                              {row.reason}
                              {picked ? `. ${picked.src} they picked: ${picked.text}` : ''}
                           </dd>
                        </div>
                     ) : null}
                     {row.since ? (
                        <div>
                           <dt>{closed ? 'When' : 'Waiting'}</dt>
                           <dd>{closed ? bkk(row.since) : `${howLong(row.since, now)}, since ${bkk(row.since)}`}</dd>
                        </div>
                     ) : null}
                     {row.linkLines.length ? (
                        <div>
                           <dt>Proof link</dt>
                           <dd>
                              {row.linkLines.map((l) => (
                                 <span key={l} className="block">
                                    {l}
                                 </span>
                              ))}
                           </dd>
                        </div>
                     ) : null}
                  </dl>
                  <h3 className="mt-5">Steps</h3>
                  <ol className="bento-facts mt-2">
                     {row.steps.map((s) => (
                        <li key={s.key}>
                           <BentoState tone={STEP_LOOK[s.state].tone}>
                              {STEP_LABELS[s.key]}
                              <span className="sr-only"> ({STEP_LOOK[s.state].said})</span>
                           </BentoState>
                           <span className="min-w-0 break-words">{s.words}</span>
                        </li>
                     ))}
                  </ol>
                  {requestId && onWhole ? (
                     <button type="button" onClick={onWhole} className="bento-btn mt-4 !whitespace-normal">
                        {indonesian ? 'Payment, contact, scorecard and review note' : 'Scorecard and review note'}
                     </button>
                  ) : null}
               </div>
            </div>
         </section>
      </div>
   );
}

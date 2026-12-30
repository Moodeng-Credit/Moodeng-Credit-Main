'use client';

import { useState } from 'react';

import { Check, Link2, Send, Undo2 } from 'lucide-react';

import { type AdminProofRequest, incomeDocumentUrl, resendProofRequest, reviewProofRequest } from '@/app/admin/adminSupabase';
import { proofNeedsReview, waitingText } from '@/app/admin/approvals/papersToDecide';
import { BentoState } from '@/app/admin/bento/Bento';
import { BentoFold } from '@/app/admin/bento/BentoPage';
import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { CheckBoxes, PaperHead } from '@/app/admin/papers/PaperBits';
import type { PaperCheck } from '@/app/admin/papers/paperWords';
import ProofItems from '@/app/admin/papers/ProofItems';
import { PaperWarnings, type Warnings } from '@/app/admin/PaperWarnings';
import { type LinkAnswer, linkLine, linkMove, paperStates } from '@/app/admin/proof/linkMarks';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import type { PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { askAgainNote, proofLink } from '@/lib/proofRequests';

import { linkBet } from '../../../../supabase/functions/_shared/betFind';

// One proof link: who, what happens next in one line, what stops a wrong yes, the papers we asked for, then "Looks good"
// or "Ask again". Where the app acts by itself there are no buttons until "Decide by hand" (the rule: proof/linkMarks.ts).

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
const bkk = (iso: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const WORRY = { serious: 'The AI is very worried', some: 'The AI has some worry', none: 'The AI has no worry' } as const;

export type ProofRequestCardProps = {
   r: AdminProofRequest;
   /** Their loan request is off the board until this is OK ($). */
   parked?: number;
   /** The list this card sits on: the name then opens the person's page. */
   trail?: PersonLinkTrail;
   /** What waits on it: "Asking for a loan now". */
   why?: string;
   /** Opened from a link to this one. */
   focused?: boolean;
   /** What the database says about this link; not set = no answer, so it is the team's. */
   answer?: LinkAnswer;
   onChanged: () => void;
   /** Call sheet: sent back after this time (ms) = NEW. */
   newSince?: number;
   /** Call sheet's "Since the call" card (Messenger photos are listed under it). */
   inSheet?: boolean;
   /** What nobody checked on their papers: said above "Looks good", which can put their request on the board. */
   warnings: Warnings;
};

export default function ProofRequestCard({
   r,
   onChanged,
   newSince,
   inSheet,
   parked,
   warnings,
   trail,
   why,
   focused,
   answer
}: ProofRequestCardProps) {
   const [busy, setBusy] = useState(false);
   const [asking, setAsking] = useState(false);
   const [note, setNote] = useState('');
   const [error, setError] = useState<string | null>(null);
   const [copied, setCopied] = useState(false);
   const [byHand, setByHand] = useState(false);

   const act = async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
         await fn();
         homeWorkDone('proof-requests');
         onChanged();
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(false);
      }
   };
   const states = paperStates(r);
   const nextStep = linkLine(r, answer);
   const appsMove = r.status === 'submitted' && linkMove(r, answer).whose === 'app';
   // What our checks say is still open, as the words to send them.
   const suggested = askAgainNote(r.ai_read?.checks);
   const bet = linkBet(r);
   // Say it when the AI hasn't read them: an empty card looked the same as one with nothing wrong.
   const notRead =
      r.status === 'submitted' &&
      !appsMove &&
      (r.files?.length ?? 0) > 0 &&
      (!r.ai_read || (!!r.ai_read.at && !!r.submitted_at && Date.parse(r.ai_read.at) < Date.parse(r.submitted_at)));
   // Sent on the loan form while our AI was down: only a person can check these.
   const unread = r.status === 'reviewed' ? [] : (r.papers ?? []).filter((p) => p.file);
   const openUnread = async (path: string) => {
      window.open(await incomeDocumentUrl(path), '_blank', 'noopener');
   };
   // Our AI's questions about what they sent, the newest send first.
   const asked = r.ai_ask
      ? [r.ai_ask, ...[...(r.ai_ask.past ?? [])].reverse()].flatMap((round, n) =>
           (round.list ?? []).map((q) => {
              const a = round.answers?.find((x) => x.id === q.id);
              const said = [a?.a ? `“${a.a}”` : '', a?.files ? `sent ${a.files} more ${a.files === 1 ? 'file' : 'files'}` : '']
                 .filter(Boolean)
                 .join(', ');
              return { key: `${n}-${q.id}`, q: q.en, said };
           })
        )
      : [];
   const expired = r.status === 'open' && new Date(r.expires_at).getTime() < Date.now();
   const isNew = newSince !== undefined && r.submitted_at != null && Date.parse(r.submitted_at) > newSince;
   const ours = Boolean(trail) && proofNeedsReview(r);
   const noChannel = Boolean(r.sent_at) && !r.sent_via?.length;
   const byEmail = r.created_by === 'Email';
   // The one line: what happens next when the rule knows it, else only where the link stands.
   const stands =
      r.status === 'submitted'
         ? `Sent back ${bkk(r.submitted_at ?? r.created_at)}.`
         : r.status === 'open'
           ? expired
              ? 'They did not send anything in time.'
              : `Waits for them. ${r.opened_at ? `They opened it ${bkk(r.opened_at)}.` : 'They have not opened it yet.'}`
           : r.reviewed_at
             ? `Closed ${bkk(r.reviewed_at)}.`
             : 'Closed.';
   const facts = [
      byEmail ? `Came by email ${bkk(r.created_at)}.` : `Asked ${bkk(r.created_at)}${r.created_by ? ` by ${r.created_by}` : ''}.`,
      byEmail
         ? ''
         : r.sent_at
           ? r.sent_via?.length
              ? `Sent on ${r.sent_via.join(', ')}.`
              : 'No channel reached them: copy the link and send it yourself.'
           : 'Link only, we did not send it.',
      byEmail ? '' : r.opened_at ? `Opened ${bkk(r.opened_at)}.` : 'Not opened yet.',
      r.submitted_at ? `Sent back ${bkk(r.submitted_at)}.` : '',
      r.submit_count > 1 ? `They sent it ${r.submit_count} times.` : '',
      r.message ? `Note to them: “${r.message}”` : ''
   ].filter(Boolean);
   // As before, the AI's read shows only when it wrote something. A warning stays in sight; a note is only to know.
   const read = r.ai_read?.lines?.length ? r.ai_read : null;
   const checks: PaperCheck[] = (read?.checks ?? [])
      .filter((c) => c.tone !== 'note')
      .map((c) => ({ key: c.text, tone: c.red ? 'bad' : c.tone === 'good' ? 'good' : 'warn', label: c.text, notes: [] }));
   const notes = (read?.checks ?? []).filter((c) => c.tone === 'note');
   const worry = read?.worry ?? null;

   return (
      <li className="papers-card" data-focused={focused ? '' : undefined}>
         <PaperHead
            isNew={isNew}
            person={r.user}
            trail={trail}
            waiting={ours ? waitingText(r.submitted_at ?? r.created_at) : null}
            why={trail ? why : null}
         >
            <button
               className="bento-link"
               onClick={async () => {
                  await navigator.clipboard.writeText(proofLink(r.token));
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
               }}
               type="button"
            >
               <Link2 aria-hidden className="size-[18px]" strokeWidth={2.4} />
               {copied ? 'Copied' : 'Copy link'}
            </button>
            {r.status === 'open' ? (
               <button className="bento-link" disabled={busy} onClick={() => void act(() => resendProofRequest(r.id))} type="button">
                  <Send aria-hidden className="size-[18px]" strokeWidth={2.4} />
                  Send again
               </button>
            ) : null}
         </PaperHead>

         <div className="bento-box papers-answer" data-tone={r.status === 'submitted' && !appsMove ? 'butter' : 'white'}>
            {r.review === 'ok' ? (
               <BentoState pill tone="good">
                  {r.reviewed_by === 'Papers read clean' ? 'Filled out correctly · closed by the app' : 'Looks good'}
               </BentoState>
            ) : null}
            {expired ? (
               <BentoState pill tone="bad">
                  Expired
               </BentoState>
            ) : null}
            {worry && worry !== 'none' ? (
               <BentoState pill tone={worry === 'serious' ? 'bad' : 'warn'}>
                  {WORRY[worry]}
               </BentoState>
            ) : null}
            {nextStep ? (
               <p className="papers-answer-words" data-testid="proof-next">
                  {nextStep}
               </p>
            ) : (
               <p className="papers-answer-words">{stands}</p>
            )}
            {r.submit_count > 1 ? <span className="papers-answer-why">Sent {r.submit_count} times</span> : null}
         </div>

         {parked !== undefined ? (
            <p className="papers-warn">
               <BentoState tone="warn">
                  Their ${parked} request is off the board until{' '}
                  {appsMove ? 'this link is closed' : `you tap “${r.status === 'submitted' ? 'Looks good' : 'We have what we need'}”`}.
               </BentoState>
            </p>
         ) : null}
         {r.status === 'open' && noChannel ? (
            <p className="papers-warn">
               <BentoState tone="warn">No channel reached them. Copy the link and send it yourself.</BentoState>
            </p>
         ) : null}
         {r.review === 'ask_again' && r.status === 'open' ? (
            <p className="papers-warn">
               <BentoState tone="warn">
                  {r.reviewed_by === 'Papers ask again' ? `The app asked again (${r.app_asks ?? 1} of 2)` : 'Asked again'}: “{r.review_note}
                  ”
               </BentoState>
            </p>
         ) : null}
         {notRead ? (
            <p className="papers-warn">
               <BentoState tone="warn">
                  The AI hasn’t read {r.ai_read ? 'the newest papers' : 'these papers'}. Open them and check by hand.
                  {/* The daily re-read (checkRefresh.ts) stops after 21 days. */}
                  {Date.now() - Date.parse(r.submitted_at ?? '') < 21 * 86_400_000 ? ' Our system keeps trying, two a morning.' : ''}
               </BentoState>
            </p>
         ) : null}
         {bet ? (
            <p className="papers-warn" data-testid="proof-betting" data-tone="bad">
               <span className="flex items-start gap-2">
                  <BentoIcon name="dice" size={26} />
                  <span className="min-w-0">
                     {bet.big ? 'Gambling found' : bet.unsure ? 'May be gambling, please look' : 'Some betting found'}: {bet.text}.
                  </span>
               </span>
            </p>
         ) : null}
         {unread.map((p) => (
            <div className="papers-warn" data-testid="unread-paper" key={p.id}>
               <BentoState tone="warn">{p.label ?? 'A paper'}: our AI could not read it. Please check it.</BentoState>
               <button className="bento-btn" onClick={() => void act(() => openUnread(p.file as string))} type="button">
                  Open it
               </button>
            </div>
         ))}

         <CheckBoxes checks={checks} />
         <ProofItems inSheet={inSheet} r={r} states={states} />

         {appsMove && !byHand ? (
            <div className="papers-act">
               <button className="papers-quiet" onClick={() => setByHand(true)} type="button">
                  Decide by hand
               </button>
            </div>
         ) : r.status === 'submitted' || (r.status === 'open' && !expired) ? (
            asking ? (
               <div className="papers-form">
                  <label className="font-bold" htmlFor={`ask-${r.id}`}>
                     What is still missing? They see this.
                  </label>
                  <textarea
                     className="bento-field"
                     id={`ask-${r.id}`}
                     maxLength={500}
                     onChange={(e) => setNote(e.target.value)}
                     placeholder="For example: The payslip is cut off. Please send the whole page with your name."
                     rows={note.length > 160 ? 7 : 2}
                     value={note}
                  />
                  {suggested && note === suggested ? (
                     <p className="bento-dim text-[15px]">Written from the checks above. Change anything, then send.</p>
                  ) : null}
                  <div className="papers-form-send">
                     <button
                        className="bento-btn"
                        data-kind="ink"
                        disabled={busy || !note.trim()}
                        onClick={() => void act(() => reviewProofRequest(r.id, 'ask_again', note.trim()))}
                        type="button"
                     >
                        <Undo2 aria-hidden className="size-[18px]" strokeWidth={2.6} />
                        Send back to them
                     </button>
                     <button className="bento-btn" onClick={() => setAsking(false)} type="button">
                        Cancel
                     </button>
                  </div>
               </div>
            ) : (
               <div className="papers-act">
                  <PaperWarnings ask="Is it still OK?" warnings={warnings} />
                  {/* Only they can sign a promise. */}
                  {r.items.some((i) => i.kind === 'promise') ? null : (
                     <button
                        className="bento-btn"
                        data-kind="go"
                        disabled={busy || warnings.loading}
                        onClick={() => void act(() => reviewProofRequest(r.id, 'ok', null, warnings.at))}
                        type="button"
                     >
                        <Check aria-hidden strokeWidth={3} />
                        {r.status === 'submitted' ? 'Looks good' : 'We have what we need'}
                     </button>
                  )}
                  <button
                     className="bento-btn"
                     onClick={() => {
                        setNote((n) => n || suggested);
                        setAsking(true);
                     }}
                     type="button"
                  >
                     <Undo2 aria-hidden className="size-[18px]" strokeWidth={2.6} />
                     {suggested ? 'Ask for what’s missing' : 'Ask again'}
                  </button>
                  <p className="papers-act-note">
                     {r.status === 'open' ? 'For info that came another way (Messenger, the documents page). ' : ''}
                     {parked !== undefined
                        ? 'The yes puts their loan request back on the board. It does not approve the loan.'
                        : 'The yes only closes this request. Approve the loan the usual way.'}
                  </p>
               </div>
            )
         ) : null}
         {error ? (
            <p className="papers-warn" data-tone="bad" role="alert">
               <BentoState tone="bad">{error}</BentoState>
            </p>
         ) : null}

         <div className="papers-folds">
            {read ? (
               <BentoFold art="robot" hint={worry ? WORRY[worry] : undefined} title="What the AI read">
                  <p className="bento-dim mb-2">Not a decision.{read.by ? ` Read by ${read.by}, our backup AI.` : ''}</p>
                  <ul className="list-disc space-y-1 pl-5">
                     {read.lines.map((line) => (
                        <li key={line}>{line}</li>
                     ))}
                  </ul>
                  {notes.length ? (
                     <ul className="bento-dim mt-2 grid gap-1">
                        {notes.map((c) => (
                           <li key={c.text}>{c.text}</li>
                        ))}
                     </ul>
                  ) : null}
               </BentoFold>
            ) : null}
            {asked.length ? (
               <BentoFold
                  art="question"
                  hint={`${asked.length} ${asked.length === 1 ? 'question' : 'questions'}, ${asked.filter((x) => x.said).length} answered`}
                  title="The AI asked them"
               >
                  <dl className="papers-qa" data-testid="proof-ai-questions">
                     {asked.map((x) => (
                        <div key={x.key}>
                           <dt>{x.q}</dt>
                           <dd data-none={x.said ? undefined : ''}>{x.said || 'No answer yet'}</dd>
                        </div>
                     ))}
                  </dl>
               </BentoFold>
            ) : null}
            <BentoFold art="link" hint={facts[0]} title="About this link">
               <ul className="papers-facts">
                  {facts.map((fact) => (
                     <li key={fact}>{fact}</li>
                  ))}
               </ul>
            </BentoFold>
         </div>
      </li>
   );
}

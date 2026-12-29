'use client';

import { Check, X } from 'lucide-react';

import { type AdminIncomeDocument, incomeDocumentUrl } from '@/app/admin/adminSupabase';
import { waitingText } from '@/app/admin/approvals/papersToDecide';
import { BentoState } from '@/app/admin/bento/Bento';
import { BentoFold } from '@/app/admin/bento/BentoPage';
import { paperWaitsForClaude, WAITS_FOR_CLAUDE, WAITS_FOR_CLAUDE_LINE } from '@/app/admin/incomeDocModel';
import IncomeDocRows from '@/app/admin/papers/IncomeDocRows';
import {
   accountsOf,
   checkBoxes,
   checksLine,
   decidedWords,
   READ_FAILED,
   sendFacts,
   sendTags,
   shownRisk,
   STATUS_LINE,
   verdictOf
} from '@/app/admin/papers/incomeDocWords';
import { CheckBoxes, PaperHead, PaperShots } from '@/app/admin/papers/PaperBits';
import { paperWorries } from '@/app/admin/proof/paperWorries';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import type { PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { usePictureLinks } from '@/app/admin/usePictureLinks';

// One tap fills the decline reason the borrower sees (still editable before sending).
const QUICK_REASONS = [
   'Please send your last 2–3 months of history, not just a few days.',
   'This is a company account. Please send your own personal account or payslip.',
   'The name on the document doesn’t match your ID. Please send one in your own name.',
   'The photo is too blurry to check. Please send a clearer screenshot with all 4 corners showing.',
   'Please send the original from your bank or GCash app, not an edited copy.'
];

const firstWords = (text: string, n = 6) => {
   const words = text.trim().split(/\s+/);
   return words.length > n ? `${words.slice(0, n).join(' ')}…` : words.join(' ');
};

export type IncomeDocCardProps = {
   doc: AdminIncomeDocument;
   /** Opened from a link to this one. */
   focused: boolean;
   isNew: boolean;
   /** Ours to decide now: it says how long it waits. */
   toDecide: boolean;
   /** What waits on it. */
   why?: string;
   trail?: PersonLinkTrail;
   busy: boolean;
   /** The reason step of a decline is open. */
   declining: boolean;
   /** A decided paper whose buttons were brought back with "Change decision". */
   changing: boolean;
   reason: string;
   onReason: (text: string) => void;
   onApprove: () => void;
   onDecline: () => void;
   onToggleDecline: () => void;
   onChange: () => void;
   onKeep: () => void;
   onOpenFile: (path: string) => void;
};

/**
 * One send of proof of income: who and how long, the answer in one line, the checks that are not fine, the files, then
 * Approve or Decline (with a reason the borrower sees). The memo, the questions and the rows open on a tap.
 */
export default function IncomeDocCard({
   doc,
   focused,
   isNew,
   toDecide,
   why,
   trail,
   busy,
   declining,
   changing,
   reason,
   onReason,
   onApprove,
   onDecline,
   onToggleDecline,
   onChange,
   onKeep,
   onOpenFile
}: IncomeDocCardProps) {
   const urls = usePictureLinks('income-docs', doc.files, incomeDocumentUrl);
   const accounts = accountsOf(doc);
   const rowCount = accounts.reduce((n, a) => n + (a.transactions?.length ?? 0), 0);
   const waits = paperWaitsForClaude(doc);
   const checks = checkBoxes(doc, waits);
   const risk = shownRisk(doc);
   const worries = paperWorries({ ...doc, decision: null }).filter((w) => w.level === 'red' || doc.risk === 'red');
   const verdict = waits ? null : verdictOf(doc);
   const read = doc.status === 'done' && Boolean(doc.memo);
   const line = waits
      ? WAITS_FOR_CLAUDE_LINE
      : doc.status === 'failed'
        ? READ_FAILED
        : read
          ? checksLine(checks)
          : (STATUS_LINE[doc.status] ?? checksLine(checks));
   const decided = doc.decision && !changing;
   const answered = (doc.questions ?? []).filter((q) => doc.answers?.some((a) => a.id === q.id)).length;
   const facts = sendFacts(doc);

   return (
      <li className="papers-card" data-focused={focused ? '' : undefined} data-risk={risk ?? undefined} id={`income-doc-${doc.id}`}>
         <PaperHead isNew={isNew} person={doc.user} trail={trail} waiting={toDecide ? waitingText(doc.created_at) : null}>
            {decided ? (
               <>
                  <BentoState pill tone={doc.decision === 'approved' ? 'good' : 'bad'}>
                     {doc.decision === 'approved' ? 'Approved' : 'Declined'}
                  </BentoState>
                  <span className="bento-dim text-[15px]">{decidedWords(doc)}</span>
                  {/* Deciding again sends the borrower another message, so a decided paper hides its buttons. */}
                  <button className="bento-link" onClick={onChange} type="button">
                     Change decision
                  </button>
               </>
            ) : null}
         </PaperHead>

         <div
            className="bento-box papers-answer"
            data-tone={
               waits || decided
                  ? 'white'
                  : worries.some((w) => w.level === 'red')
                    ? 'blush'
                    : toDecide && verdict?.tone !== 'good'
                      ? 'butter'
                      : 'white'
            }
         >
            {worries.map((w) => (
               <BentoState key={w.title} pill tone={w.level === 'red' ? 'bad' : 'warn'}>
                  {w.title}
               </BentoState>
            ))}
            {waits ? (
               <BentoState pill tone="plain">
                  {WAITS_FOR_CLAUDE}
               </BentoState>
            ) : verdict ? (
               <BentoState pill tone={verdict.tone}>
                  {verdict.words}
               </BentoState>
            ) : null}
            {line ? <p className="papers-answer-words">{line}</p> : null}
            {why ? <span className="papers-answer-why">{why}</span> : null}
            {doc.status === 'failed' && !waits && doc.error ? <p className="papers-raw">{doc.error}</p> : null}
            {doc.verdict === 'resend' && !doc.decision ? (
               <p className="papers-raw">They were asked to send it again ({(doc.resend_reason ?? '').replace(/_/g, ' ')}).</p>
            ) : null}
         </div>

         <ul className="papers-tags">
            {sendTags(doc).map(([name, fact]) => (
               <li className="papers-tag" key={name}>
                  {name} <b>{fact}</b>
               </li>
            ))}
         </ul>

         <div className="papers-body">
            <PaperShots files={doc.files} onOpen={onOpenFile} urls={urls} />
            <CheckBoxes checks={checks} />
         </div>

         {decided || waits ? null : (
            <div className="papers-act">
               <button className="bento-btn" data-kind="go" disabled={busy} onClick={onApprove} type="button">
                  <Check aria-hidden strokeWidth={3} />
                  Approve this paper
               </button>
               <button
                  aria-expanded={declining}
                  className="bento-btn"
                  data-kind="bad"
                  disabled={busy}
                  onClick={onToggleDecline}
                  type="button"
               >
                  <X aria-hidden strokeWidth={3} />
                  Decline
               </button>
               {doc.decision ? (
                  <>
                     <button className="bento-link" onClick={onKeep} type="button">
                        Keep it as it is
                     </button>
                     <span className="papers-act-note">They get another message.</span>
                  </>
               ) : null}
            </div>
         )}
         {declining && !waits && !decided ? (
            <div className="papers-form">
               <p className="font-bold">Why? They see this reason.</p>
               <div className="papers-form-chips">
                  {QUICK_REASONS.map((text) => (
                     <button aria-pressed={reason === text} className="bento-chip" key={text} onClick={() => onReason(text)} type="button">
                        {text.split('.')[0]}
                     </button>
                  ))}
               </div>
               <div className="papers-form-send">
                  <input
                     aria-label="Reason the borrower sees"
                     className="bento-field"
                     maxLength={300}
                     onChange={(event) => onReason(event.target.value)}
                     placeholder="Reason the borrower sees, for example: Please send your last 2 months, not 1 week."
                     value={reason}
                  />
                  <button className="bento-btn" data-kind="ink" disabled={busy} onClick={onDecline} type="button">
                     Send decline
                  </button>
               </div>
            </div>
         ) : null}
         {doc.decision === 'declined' && doc.decision_reason ? <p className="papers-told">Told them: “{doc.decision_reason}”</p> : null}

         <div className="papers-folds">
            {read || doc.ai_note ? (
               <BentoFold art="robot" hint={firstWords(doc.memo ?? doc.ai_note ?? '')} title="What the AI wrote">
                  {read ? <p className="papers-memo">{doc.memo}</p> : null}
                  {doc.ai_note ? (
                     <p className="papers-note">
                        <BentoIcon name="bulb" size={26} />
                        <span>{doc.ai_note}</span>
                     </p>
                  ) : null}
               </BentoFold>
            ) : null}
            {doc.questions?.length ? (
               <BentoFold
                  art="question"
                  hint={`${doc.questions.length} ${doc.questions.length === 1 ? 'question' : 'questions'}, ${answered} answered`}
                  title="Asked them"
               >
                  {doc.messenger_confirmed_at ? <p className="bento-dim mb-2">They sent DOCS on Messenger.</p> : null}
                  <dl className="papers-qa">
                     {doc.questions.map((q) => {
                        const a = doc.answers?.find((x) => x.id === q.id);
                        // A screenshot answer is saved as photo:<path in income-docs>.
                        const photoPath = a?.a.startsWith('photo:') ? a.a.slice('photo:'.length) : null;
                        return (
                           <div key={q.id}>
                              <dt>{q.en}</dt>
                              {photoPath ? (
                                 <dd>
                                    <button className="bento-link" onClick={() => onOpenFile(photoPath)} type="button">
                                       Open their screenshot
                                    </button>
                                 </dd>
                              ) : (
                                 <dd data-none={a ? undefined : ''}>
                                    {a ? `“${a.a}”${a.via === 'messenger' ? ' (on Messenger)' : ''}` : 'No answer yet'}
                                 </dd>
                              )}
                           </div>
                        );
                     })}
                  </dl>
               </BentoFold>
            ) : null}
            {rowCount ? (
               <BentoFold art="paper-look" hint="Every line the AI read" title={`Rows (${rowCount})`}>
                  <IncomeDocRows accounts={accounts} />
               </BentoFold>
            ) : null}
            <BentoFold art="letter" hint={facts[0]?.replace(/, Bangkok time.*$/, '')} title="About this send">
               <ul className="papers-facts">
                  {facts.map((fact) => (
                     <li key={fact}>{fact}</li>
                  ))}
                  {doc.decision ? (
                     <li>
                        {doc.decision === 'approved' ? 'Approved' : 'Declined'} {decidedWords(doc)}
                     </li>
                  ) : null}
               </ul>
            </BentoFold>
         </div>
      </li>
   );
}

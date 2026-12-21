import { useEffect, useState } from 'react';

import {
   isVagueReason,
   mentionsSickness,
   SICK_QUESTIONS,
   type SickAnswers,
   sickLevel,
   type SickQuestionKey,
   sickTitle,
   WHAT_HAPPENED
} from '@/lib/sickReason';
import { getLoanSickInfo, type LoanSickInfo } from '@/lib/sickReasonApi';

// Fund popup (George, 2026-12-15: "we should have asked how bad is it"): when the loan reason is about illness, what
// they answered, or that they were not asked. Shown for a person to judge; never blocks funding.
const LEVEL = {
   low: { label: 'Little or no cost left', className: 'bg-[#e7f6ec] text-[#1f7a3d]' },
   some: { label: 'Some cost still ahead', className: 'bg-[#fff4dc] text-[#8a5a00]' },
   high: { label: 'Big cost still ahead', className: 'bg-[#fde8e8] text-[#a12020]' }
} as const;

const ROW: Record<SickQuestionKey, string> = {
   who: 'Who is sick',
   severity: 'How they are',
   more_costs: 'More costs to come',
   payer: 'Who else helps'
};
// The options are the borrower's own words ("My parent"); the team reads them as a quote.
const answerOf = (a: SickAnswers, key: SickQuestionKey) =>
   SICK_QUESTIONS.find((q) => q.key === key)?.options.find((o) => o.value === a[key])?.label ?? null;

export function SickAnswersView({ info }: { info: LoanSickInfo }) {
   const asksAboutIllness = mentionsSickness(info.reason ?? '');
   const vague = isVagueReason(info.reason ?? '');
   if (!info.answers && !asksAboutIllness && !vague) return null;
   // "What happened?" was asked (the reason only said "emergency"); the four sick questions only after "sick".
   const happened = info.answers?.what_happened
      ? (WHAT_HAPPENED.options.find((o) => o.value === info.answers?.what_happened)?.label ?? null)
      : null;
   const sick = info.answers ? info.answers.who !== null : asksAboutIllness;
   const level = info.answers && sick ? LEVEL[sickLevel(info.answers)] : null;
   return (
      <div
         className="ph-no-capture mb-md-3 rounded-[16px] border border-[#f0f0f0] p-md-3"
         data-clarity-mask="True"
         data-testid="sick-answers-panel"
      >
         <div className="flex items-center justify-between gap-2">
            <span className="text-md-b2 font-semibold text-md-heading">{sick ? 'Someone is sick' : 'Emergency'}</span>
            {level && info.answers?.who !== 'nobody' ? (
               <span className={`rounded-md-pill px-2 py-0.5 text-[12px] font-semibold ${level.className}`}>{level.label}</span>
            ) : null}
         </div>
         {info.reason ? <p className="mt-1 text-md-b3 text-md-neutral-1500">Loan reason: “{info.reason}”</p> : null}
         {happened ? (
            <div className="mt-md-1 flex justify-between gap-3 text-md-b3" title={WHAT_HAPPENED.title}>
               <span className="text-md-neutral-1200">What happened</span>
               <span className="text-right font-semibold text-md-heading">{happened}</span>
            </div>
         ) : null}
         {!info.answers ? (
            <p className="mt-md-1 rounded-[10px] bg-[#fff4dc] px-md-2 py-1.5 text-md-b3 text-[#8a5a00]">
               {asksAboutIllness
                  ? 'No answers. Ask how serious it is and what it will still cost before you fund.'
                  : 'No answers. Ask what happened before you fund.'}
            </p>
         ) : !sick ? null : info.answers.who === 'nobody' ? (
            <p className="mt-md-1 text-md-b3 text-md-neutral-1500">They answered that no one is sick.</p>
         ) : (
            <dl className="mt-md-1 space-y-0.5">
               {SICK_QUESTIONS.map((q) => (
                  <div className="flex justify-between gap-3 text-md-b3" key={q.key} title={sickTitle(q.key, info.answers?.who ?? null)}>
                     <dt className="text-md-neutral-1200">{ROW[q.key]}</dt>
                     <dd className="text-right font-semibold text-md-heading">{answerOf(info.answers as SickAnswers, q.key) ?? '—'}</dd>
                  </div>
               ))}
            </dl>
         )}
      </div>
   );
}

export default function SickAnswersPanel({ loanId }: { loanId: string }) {
   const [info, setInfo] = useState<LoanSickInfo | 'error' | null>(null);
   useEffect(() => {
      let live = true;
      setInfo(null);
      getLoanSickInfo(loanId)
         .then((loaded) => live && setInfo(loaded))
         .catch(() => live && setInfo('error'));
      return () => {
         live = false;
      };
   }, [loanId]);
   if (info === 'error')
      return <p className="mb-md-3 text-md-b3 text-md-neutral-1200">Couldn’t check if this loan is about illness. Read the loan reason.</p>;
   return info ? <SickAnswersView info={info} /> : null;
}

import { useState } from 'react';

import {
   agreementLine,
   daysFromPicks,
   inFilter,
   STATUS_PILL,
   when,
   WORKER_FILTERS,
   type WorkerFilter
} from '@/app/admin/agencies/agenciesModel';
import { useAgencyActions } from '@/app/admin/agencies/agencyActions';
import { Button, ConfirmStep, PaydayPicker, PlaceNote, Section } from '@/app/admin/agencies/AgencyBits';
import BorrowerNameLink from '@/app/admin/BorrowerNameLink';
import { CARD, Empty, Pill } from '@/app/admin/user/pageParts';
import { type AgencyEmployer, type AgencyWorker, decideAgencyWorker } from '@/lib/agency/admin';
import { paydaysLabel } from '@/lib/agency/company';

const SAVED = { confirmed: 'Confirmed.', declined: 'Marked as not with them.', left: 'Marked as left.' } as const;

function WorkerCard({ worker, companyDays }: { worker: AgencyWorker; companyDays: number[] | null }) {
   const { preview, run } = useAgencyActions();
   const [step, setStep] = useState<'confirm' | 'decline' | 'left' | null>(null);
   const [picks, setPicks] = useState<[string, string]>(['', '']);
   const place = `worker:${worker.id}`;
   const pill = STATUS_PILL[worker.status];
   const days = daysFromPicks(picks);
   const agreement = agreementLine(worker);

   const decide = async (status: 'confirmed' | 'declined' | 'left') => {
      const done = await run(
         place,
         () => decideAgencyWorker(worker.id, status, status === 'confirmed' ? days : null),
         (reply) =>
            reply.status === 'already'
               ? { tone: 'warn', text: `Already answered: ${reply.now ? STATUS_PILL[reply.now].text.toLowerCase() : 'not known'}` }
               : { tone: 'good', text: SAVED[reply.status] }
      );
      if (done.ok) setStep(null);
   };
   const openConfirm = () => {
      setPicks([String(companyDays?.[0] ?? ''), String(companyDays?.[1] ?? '')]);
      setStep('confirm');
   };

   return (
      <li className={`${CARD} min-w-0 !p-4`}>
         <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
               <p className="break-words text-base font-bold text-white">
                  {/* The preview's people have no page to open. */}
                  <BorrowerNameLink userId={preview ? null : worker.user_id} username={worker.name} />
               </p>
               <p className="break-words text-sm text-[#a89bb8]">
                  {worker.username ? `@${worker.username} · ` : ''}
                  {worker.employer}
               </p>
            </div>
            <Pill tone={pill.tone}>{pill.text}</Pill>
         </div>
         <div className="mt-2 space-y-0.5 text-sm text-[#cfc6dd]">
            <p>
               Asked {when(worker.asked_at)}
               {worker.decided_at ? ` · answered by ${worker.decided_by ?? 'someone'} on ${when(worker.decided_at)}` : ''}
            </p>
            {worker.payday_days?.length ? <p>Company pays them on {paydaysLabel(worker.payday_days)}</p> : null}
            {agreement ? <p>{agreement}</p> : null}
         </div>
         {worker.payday_differs ? (
            <p className="mt-2 rounded-xl border border-amber-800 bg-amber-950 px-3 py-2 text-sm font-semibold text-amber-300">
               Company says {paydaysLabel(worker.payday_days)}. They told us {paydaysLabel(worker.said_before)}.
            </p>
         ) : null}
         {worker.status === 'asked' && !step ? (
            <div className="mt-3 flex flex-wrap gap-2">
               <Button main onClick={openConfirm}>
                  Confirm for the company
               </Button>
               <Button onClick={() => setStep('decline')}>Not with them</Button>
            </div>
         ) : null}
         {worker.status === 'confirmed' && !step ? (
            <div className="mt-3">
               <Button onClick={() => setStep('left')}>Left the company</Button>
            </div>
         ) : null}
         {worker.status === 'asked' && step === 'confirm' ? (
            <div className="mt-3 space-y-3">
               <p className="text-sm font-semibold text-white">Which days does the company pay them?</p>
               <PaydayPicker onChange={setPicks} picks={picks} />
               <div className="flex flex-wrap gap-2">
                  <Button disabled={!days.length} main onClick={() => void decide('confirmed')}>
                     Confirm
                  </Button>
                  <Button onClick={() => setStep(null)}>Cancel</Button>
               </div>
            </div>
         ) : null}
         {worker.status === 'asked' && step === 'decline' ? (
            <ConfirmStep
               ask={`Did ${worker.employer} say this person is not with them?`}
               onNo={() => setStep(null)}
               onYes={() => void decide('declined')}
               yes="Not with them"
            />
         ) : null}
         {worker.status === 'confirmed' && step === 'left' ? (
            <ConfirmStep
               ask="Their open loans come off the lists, and they pay Moodeng themselves."
               onNo={() => setStep(null)}
               onYes={() => void decide('left')}
               yes="They left"
            />
         ) : null}
         <PlaceNote place={place} />
      </li>
   );
}

export default function ConfirmationsPart({ workers, employers }: { workers: AgencyWorker[]; employers: AgencyEmployer[] }) {
   const { notes, clearNotes } = useAgencyActions();
   const [filter, setFilter] = useState<WorkerFilter>('all');
   // Someone just answered stays in view with the answer until the team picks a filter again.
   const shown = workers.filter((w) => inFilter(w, filter) || notes[`worker:${w.id}`]);
   return (
      <Section title="Confirmations">
         <div className="flex flex-wrap gap-2">
            {WORKER_FILTERS.map((f) => (
               <button
                  aria-pressed={filter === f.id}
                  className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${filter === f.id ? 'bg-[#8336f0] text-white' : 'border border-[#3d1f6e] text-[#c9bde0] hover:bg-[#2a1453]'}`}
                  key={f.id}
                  onClick={() => {
                     clearNotes();
                     setFilter(f.id);
                  }}
                  type="button"
               >
                  {f.label} {workers.filter((w) => inFilter(w, f.id)).length}
               </button>
            ))}
         </div>
         {shown.length ? (
            <ul className="grid items-start gap-3 min-[900px]:grid-cols-2">
               {shown.map((w) => (
                  <WorkerCard companyDays={employers.find((e) => e.id === w.employer_id)?.payday_days ?? null} key={w.id} worker={w} />
               ))}
            </ul>
         ) : (
            <Empty>Nobody.</Empty>
         )}
      </Section>
   );
}

import type { ReactNode } from 'react';

import { useSearchParams } from 'react-router-dom';

import type { InfoNeeded } from '@/lib/infoNeeded';
import type { DraftRequest, RequestCard, SentRequest } from '@/lib/requestStatus';
import RequestFixSheet from '@/views/dashboard/components/RequestFixSheet';
import RequestStatusCard from '@/views/dashboard/components/RequestStatusCard';
import SentRequestStatus from '@/views/dashboard/components/SentRequestStatus';
import SuccessModal from '@/views/dashboard/components/SuccessModal';

// /request-status-preview (dev only): every state of the "Your request" card. Made-up requests.
//   ?only=needs_you  one state · ?lang=fil · ?sheet the "What's missing" sheet (?sheet=income: read, and not enough) · ?sent=held|board the popup after Send
const draft: DraftRequest = {
   stage: 'draft',
   amount: 20,
   repay: 23,
   reason: 'Electric bill',
   at: '2026-12-21T05:00:00Z',
   dueDate: '2027-01-10',
   step: 'papers'
};
const sent: SentRequest = {
   stage: 'sent',
   loanId: 'sample',
   amount: 20,
   repay: 23,
   reason: 'Electric bill',
   at: '2026-12-21T05:00:00Z',
   hold: null
};
const paper = (label: string) => ({ kind: 'paper', label }) as const;

const STATES: Record<string, { request: DraftRequest | SentRequest; card: RequestCard }> = {
   needs_you: { request: draft, card: { key: 'needs_you', now: 0, items: [paper('One month of GCash or bank history')] } },
   needs_you_many: {
      request: draft,
      card: {
         key: 'needs_you',
         now: 0,
         items: [paper('One month of GCash or bank history'), paper('Payslips for the whole month'), paper('Your electric bill')]
      }
   },
   video: { request: draft, card: { key: 'needs_you', now: 0, items: [{ kind: 'video' }] } },
   checking: { request: draft, card: { key: 'checking', now: 1, items: [] } },
   // Sent before we had read their papers: held by the server, and up by itself when they are okay.
   reading: { request: { ...sent, hold: 'info', reading: true }, card: { key: 'reading', now: 1, items: [] } },
   ready: { request: draft, card: { key: 'ready', now: 2, items: [] } },
   team_paper: { request: sent, card: { key: 'team', now: 1, items: [paper('Payslips for the whole month')], noResend: true } },
   team: { request: sent, card: { key: 'team', now: 1, items: [] } },
   amount: { request: sent, card: { key: 'amount', now: 1, items: [] } },
   call: { request: sent, card: { key: 'call', now: 1, items: [] } },
   missed_call: { request: sent, card: { key: 'missed_call', now: 1, items: [] } },
   // A question of ours is open: not complete, held or already with moo-lenders (seen).
   question: { request: sent, card: { key: 'needs_you', now: 1, items: [{ kind: 'question' }] } },
   question_on_board: { request: sent, card: { key: 'needs_you', now: 1, items: [{ kind: 'question' }], seen: true } },
   on_board: { request: sent, card: { key: 'on_board', now: 3, items: [] } }
};

const info: InfoNeeded = {
   amount: 20,
   token: 'sample',
   items: [
      { label: 'Your electric bill', hint: 'The newest one, whole page' },
      { label: 'Your latest payslip', hint: null }
   ],
   locked: null,
   lockedLink: null
};

const nothing = () => undefined;

export default function RequestStatusPreview() {
   const [params] = useSearchParams();
   const language = params.get('lang') === 'fil' ? 'fil' : 'en';
   const only = params.get('only');
   const popup = params.get('sent');
   const block = (name: string, children: ReactNode) => (
      <section className="flex flex-col gap-2" data-state={name} key={name}>
         <p className="text-[12px] font-semibold text-[#70617F] dark:text-[#A89BB8]">{name}</p>
         {children}
      </section>
   );
   return (
      <main className="dashboard-v2 min-h-screen bg-[#F8F4FC] px-5 py-5 dark:bg-[#0f0b18]">
         <div className="mx-auto flex max-w-[400px] flex-col gap-6">
            {Object.entries(STATES)
               .filter(([name]) => !only || only === name)
               .map(([name, s]) =>
                  block(
                     name,
                     <RequestStatusCard
                        card={s.card}
                        language={language}
                        onAction={nothing}
                        onDismiss={s.request.stage === 'draft' ? nothing : undefined}
                        request={s.request}
                     />
                  )
               )}
            {only
               ? null
               : ['needs_you_many', 'team_paper', 'missed_call', 'on_board'].map((name) =>
                    block(
                       `inside the request card: ${name}`,
                       <div className="rounded-[20px] bg-white p-4 dark:bg-[#1A1426]">
                          <SentRequestStatus card={STATES[name].card} language={language} onCall={nothing} />
                       </div>
                    )
                 )}
         </div>
         {params.has('sheet') ? (
            <RequestFixSheet
               language={language}
               onClose={nothing}
               preview={params.get('sheet') === 'income' ? { ...info, token: null, items: [], income: { why: 'weak', days: 30 } } : info}
            />
         ) : null}
         {popup ? (
            <SuccessModal
               clickOutsideRef={undefined}
               isOpen
               language={language}
               onClose={nothing}
               status={popup === 'before' ? null : popup === 'held' ? STATES.team.card : STATES.on_board.card}
            />
         ) : null}
      </main>
   );
}

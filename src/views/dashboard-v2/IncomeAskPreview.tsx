import { useSearchParams } from 'react-router-dom';

import ShowIncomeCard, { ShowIncomeCardView } from '@/views/dashboard-v2/components/ShowIncomeCard';
import IncomeAskStep from '@/views/dashboard/components/IncomeAskStep';

/**
 * Dev only: the "show your income" prompts in each state, no account needed.
 * ?state=card|cardFil|step|stepFil|stepRequired|waiting shows one.
 */
const STATES = [
   { key: 'card', label: 'Dashboard card (English)' },
   { key: 'cardFil', label: 'Dashboard card (Filipino)' },
   { key: 'step', label: 'Loan request step, can skip' },
   { key: 'stepFil', label: 'Loan request step, can skip (Filipino)' },
   { key: 'stepRequired', label: 'Loan request step, required' },
   { key: 'waiting', label: 'Proof sent, waiting: nothing shows' }
] as const;

export default function IncomeAskPreview() {
   const [params] = useSearchParams();
   const only = params.get('state');
   const noop = () => {};
   return (
      <div className="dashboard-v2 flex min-h-screen flex-col gap-6 bg-[#F3EEFB] py-6">
         {STATES.filter((state) => !only || state.key === only).map((state) => (
            <div key={state.key} className="mx-auto flex w-full max-w-[393px] flex-col gap-2" data-testid={`preview-${state.key}`}>
               <p className="px-5 text-[12px] font-semibold uppercase tracking-wide text-[#70617F]">{state.label}</p>
               {state.key === 'card' || state.key === 'cardFil' ? (
                  <ShowIncomeCardView language={state.key === 'cardFil' ? 'fil' : 'en'} onLater={noop} />
               ) : state.key === 'waiting' ? (
                  // The real card with no account: the ceiling is unknown, so it renders nothing, the same
                  // as for a borrower whose proof is with the team (the documents page already told them).
                  <ShowIncomeCard userId="" language="en" verified={false} hasOpenOverdueLoan={false} />
               ) : (
                  <div className="mx-5 flex min-h-[520px] flex-col overflow-hidden rounded-[20px] bg-white">
                     <IncomeAskStep
                        language={state.key === 'stepFil' ? 'fil' : 'en'}
                        required={state.key === 'stepRequired'}
                        onAdd={noop}
                        onSkip={noop}
                     />
                  </div>
               )}
            </div>
         ))}
      </div>
   );
}

import { type ReactNode, StrictMode } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';

import { useCardsV2Enabled } from '@/components/cards2/flag';
import { EarlyPayerMedal } from '@/components/feeDiscount/EarlyPayerMedal';
import { FeeDiscountLine } from '@/components/feeDiscount/FeeDiscountLine';

import { useCardSwitchesLoader } from '@/hooks/useCardSwitches';

import { useLocalization } from '@/i18n';
import { useWhichLoanCardEnabled, type WhichLoanFull, whichLoanView } from '@/lib/whichLoan';
import AtTopCardV2 from '@/views/dashboard-v2/components/AtTopCardV2';
import LimitClaimCard from '@/views/dashboard-v2/components/LimitClaimCard';
import LimitSpinPrompt from '@/views/dashboard-v2/components/LimitSpinPrompt';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import WhichLoanCard from '@/views/dashboard/components/WhichLoanCard';
import { AffiliateUnlockedCard } from '@/views/referral/AffiliateUnlockedCard';

import '../harness.css';

// Runtime switch harness (not part of the app build): the REAL screen components that hold the cards v2 /
// which-loan hooks, with the real App-level switch loader and the real Supabase client. Every request goes to a
// made-up Supabase that Playwright answers (switch.spec.ts): card_switches decides the look. One scenario per
// page (?s=…). Made-up user and numbers only.

const USER_ID = '00000000-0000-4000-8000-00000000c0de';
const params = new URLSearchParams(window.location.search);
const scenario = params.get('s') ?? 'fee';

const store = configureStore({
   reducer: { auth: (state = { user: { id: USER_ID, username: 'sample', userRole: 'borrower' }, isAuthChecked: true }) => state }
});
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });

/** Mounted like App.tsx mounts it. */
function SwitchLoader() {
   useCardSwitchesLoader(USER_ID);
   return null;
}

/** The which-loan card where RequestBoard shows it: only with the which_loan_card switch on. */
function WhichLoan({ full, amount }: { full: WhichLoanFull; amount: number }) {
   const on = useWhichLoanCardEnabled();
   const { locale } = useLocalization();
   if (!on) return null;
   return <WhichLoanCard view={whichLoanView({ amount, full }, locale === 'fil' ? 'fil' : 'en')} onChoose={() => undefined} />;
}

/** The dashboard at their own top, as DashboardV2 places it: A2/B4 on top, "Your next loan" below. */
function AtTop({ variant, limit }: { variant: 'steps' | 'flag'; limit: number }) {
   const cardsV2 = useCardsV2Enabled();
   const { locale } = useLocalization();
   return (
      <div className="flex flex-col gap-4">
         {cardsV2 ? <AtTopCardV2 limit={limit} variant={variant} locale={locale} /> : null}
         <NextLoanCard dues={[]} limit={limit} nextLimit={limit} atCeiling ceiling={limit} />
      </div>
   );
}

const SCENES: Record<string, () => ReactNode> = {
   claim: () => <LimitClaimCard enabled />,
   'claim-held': () => <LimitClaimCard enabled />,
   spin: () => <LimitSpinPrompt enabled />,
   'spin-bonus': () => <LimitSpinPrompt enabled />,
   'spin-lost': () => <LimitSpinPrompt enabled />,
   resting: () => <LimitSpinPrompt enabled />,
   'paid-early': () => <EarlyPayerMedal />,
   earn: () => <AffiliateUnlockedCard />,
   'which-grow': () => <WhichLoan full="grow" amount={20} />,
   'which-spin': () => <WhichLoan full="spin" amount={15} />,
   'which-top': () => <WhichLoan full="top" amount={35} />,
   'at-top-steps': () => <AtTop variant="steps" limit={60} />,
   'at-top-flag': () => <AtTop variant="flag" limit={35} />,
   fee: () => (
      <div className="rounded-[20px] bg-white p-3">
         <FeeDiscountLine amount={20} total={22} discount={1} />
      </div>
   )
};

function App() {
   const scene = SCENES[scenario] ?? SCENES.fee;
   return (
      <div className="h-wrap">
         <SwitchLoader />
         <div data-h={scenario}>{scene()}</div>
      </div>
   );
}

createRoot(document.getElementById('root') as HTMLElement).render(
   <StrictMode>
      <Provider store={store}>
         <QueryClientProvider client={queryClient}>
            <MemoryRouter>
               <App />
            </MemoryRouter>
         </QueryClientProvider>
      </Provider>
   </StrictMode>
);

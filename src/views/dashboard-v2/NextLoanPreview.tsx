import { useState } from 'react';

import { drawLimitSpin, EARLY_MIN_DAYS, INCOME_LADDER_FROM, LADDER5_FROM } from '@/config/creditTiers';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';

const DAY = 86_400_000;

// The rule of a loan goes by when it was funded, so each family of sample loans gets a "today" inside its
// own period: the first spin ladder (2026-11-28 up to the switch) and the rule since the switch (after it).
const SPIN_TODAY = INCOME_LADDER_FROM + 5 * DAY;
const BUDGET_TODAY = Math.max(Date.now(), LADDER5_FROM + 40 * DAY);

const sampleDue = (daysToDue: number, daysSinceFunded: number, principal = 15, now: number = Date.now()): DashboardV2Due => {
   const funded = now - daysSinceFunded * DAY;
   const deadline = now + daysToDue * DAY;
   return {
      id: `sample-${daysToDue}`,
      amount: principal * 1.1,
      daysRemaining: daysToDue,
      deadline: new Date(deadline).toISOString(),
      rewardFrom: new Date(funded + (deadline - funded) / 2).toISOString(),
      fundedAt: new Date(funded).toISOString(),
      principal,
      zone: 'Asia/Manila',
      lenderName: 'a moo-lender',
      isOverdue: false
   };
};

// The real odds (drawLimitSpin), a fresh draw each time, with or without the Shark Chomp +$1.
function SpinPlayground() {
   const [round, setRound] = useState(0);
   const [bonus, setBonus] = useState(false);
   const [limit, setLimit] = useState(15);
   const [draw, setDraw] = useState(() => drawLimitSpin());
   const raise = Math.max(0, Math.min(draw + (bonus ? 1 : 0), 35 - limit));
   const shownBonus = Math.min(bonus ? 1 : 0, raise);
   return (
      <div className="flex flex-col items-center gap-3">
         <LimitSpinWheel
            key={round}
            amount={raise - shownBonus}
            bonus={shownBonus}
            toLimit={limit + raise}
            ceiling={35}
            onDone={() => setLimit(limit + raise)}
         />
         {/* Test controls (dev page only), kept small. */}
         <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px] text-[#8a7f99]">
            <button
               className="underline"
               onClick={() => {
                  setDraw(drawLimitSpin());
                  setRound(round + 1);
               }}
               type="button"
            >
               ↻ next loan
            </button>
            <button
               className="underline"
               onClick={() => {
                  setLimit(15);
                  setDraw(drawLimitSpin());
                  setRound(round + 1);
               }}
               type="button"
            >
               reset to $15
            </button>
            <label className="flex items-center gap-1">
               <input checked={bonus} onChange={(e) => setBonus(e.target.checked)} type="checkbox" /> shark bonus
            </label>
         </div>
      </div>
   );
}

const STREAK = { current: 1, best: 1, nextStep: 3, toGo: 2, nextPhp: 50 };

/**
 * Dev only: the "Your next loan" card in each state. ?state=best|early|less|none|ceiling|spin shows one; the
 * pay-anytime (spin) card states are spinNone|spinEarly|spinRoom2|spinRoom1|spinTop|spinLess, and `unknown`
 * is the card before the income ceiling has loaded (facts only).
 */
export default function NextLoanPreview() {
   const only = new URLSearchParams(window.location.search).get('state');
   const states: {
      key: string;
      label: string;
      dues: DashboardV2Due[];
      ceiling?: boolean;
      spin?: boolean;
      /** A pay-anytime borrower: limit and ceiling for the card. */
      anytime?: { limit: number; ceiling: number };
      /** A borrower on the rule since the switch: limit, ceiling, the month's cap, what is left of it (null = not known) and their step. */
      budget?: { limit: number; ceiling: number; budget: number; left: number | null; step: number };
      unknown?: boolean;
   }[] = [
      { key: 'best', label: 'Best days (2nd half)', dues: [sampleDue(10, 20)] },
      { key: 'early', label: 'Too early (just funded)', dues: [sampleDue(29, 1)] },
      { key: 'less', label: 'Borrowed less than the limit', dues: [sampleDue(20, 10, 10)] },
      { key: 'none', label: 'No loan out', dues: [] },
      { key: 'ceiling', label: 'At their income ceiling ($35)', dues: [], ceiling: true },
      { key: 'spin', label: 'Limit Spin', dues: [], spin: true },
      { key: 'spinNone', label: 'First spin ladder: no loan out', dues: [], anytime: { limit: 15, ceiling: 35 } },
      { key: 'spinEarly', label: 'First spin ladder: just funded', dues: [sampleDue(29.9, 0.1, 15, SPIN_TODAY)], anytime: { limit: 15, ceiling: 35 } },
      { key: 'spinRoom2', label: 'First spin ladder: $2 of room', dues: [sampleDue(29.9, 0.1, 33, SPIN_TODAY)], anytime: { limit: 33, ceiling: 35 } },
      { key: 'spinRoom1', label: 'First spin ladder: $1 of room', dues: [sampleDue(29.9, 0.1, 34, SPIN_TODAY)], anytime: { limit: 34, ceiling: 35 } },
      { key: 'spinTop', label: 'First spin ladder: at their ceiling', dues: [sampleDue(29.9, 0.1, 35, SPIN_TODAY)], anytime: { limit: 35, ceiling: 35 } },
      {
         key: 'spinLess',
         label: 'First spin ladder: borrowed less than the limit',
         dues: [sampleDue(29.9, 0.1, 10, SPIN_TODAY)],
         anytime: { limit: 15, ceiling: 35 }
      },
      { key: 'budgetNone', label: 'Rule since the switch (step $5): no loan out', dues: [], budget: { limit: 15, ceiling: 35, budget: 5, left: 5, step: 5 } },
      {
         key: 'budgetTooEarly',
         label: 'Rule since the switch: first days (nothing is earned yet)',
         dues: [sampleDue(26, 4, 15, BUDGET_TODAY)],
         budget: { limit: 15, ceiling: 35, budget: 5, left: 5, step: 5 }
      },
      {
         key: 'budgetEarly',
         label: 'Rule since the switch: after the first days, before the 2nd half (one spin)',
         dues: [sampleDue(20, 10, 15, BUDGET_TODAY)],
         budget: { limit: 15, ceiling: 35, budget: 5, left: 5, step: 5 }
      },
      {
         key: 'budgetFull',
         label: 'Rule since the switch: in the 2nd half',
         dues: [sampleDue(10, 20, 15, BUDGET_TODAY)],
         budget: { limit: 15, ceiling: 35, budget: 5, left: 5, step: 5 }
      },
      {
         key: 'budgetLeft1',
         label: 'Rule since the switch: $1 left this month',
         dues: [sampleDue(10, 20, 19, BUDGET_TODAY)],
         budget: { limit: 19, ceiling: 35, budget: 5, left: 1, step: 5 }
      },
      {
         key: 'budgetUsed',
         label: 'Rule since the switch: the month is used up',
         dues: [sampleDue(26, 4, 20, BUDGET_TODAY)],
         budget: { limit: 20, ceiling: 35, budget: 5, left: 0, step: 5 }
      },
      {
         key: 'budgetUnknown',
         label: 'Rule since the switch: what is left is not known',
         dues: [sampleDue(20, 10, 15, BUDGET_TODAY)],
         budget: { limit: 15, ceiling: 35, budget: 5, left: null, step: 5 }
      },
      {
         key: 'budget1Early',
         label: 'Rule since the switch (step $1, from $10): before the 2nd half',
         dues: [sampleDue(20, 10, 10, BUDGET_TODAY)],
         budget: { limit: 10, ceiling: 25, budget: 3, left: 3, step: 1 }
      },
      {
         key: 'budget1Full',
         label: 'Rule since the switch (step $1): in the 2nd half',
         dues: [sampleDue(10, 20, 10, BUDGET_TODAY)],
         budget: { limit: 10, ceiling: 25, budget: 3, left: 3, step: 1 }
      },
      { key: 'unknown', label: 'Ceiling not loaded yet (facts only)', dues: [sampleDue(29, 1)], unknown: true }
   ];
   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-6 px-5 py-6">
            {states
               .filter((state) => !only || state.key === only)
               .map((state) => (
                  <section key={state.key} className="rounded-[8px] bg-dv2-card px-2.5 pb-3.5 pt-4">
                     {/* The spin card has no label in the app, so none here either. */}
                     {state.spin ? null : <p className="px-1 text-[13px] font-semibold text-[#45556c]">{state.label}</p>}
                     {state.spin ? (
                        <div className="pt-3">
                           <SpinPlayground />
                        </div>
                     ) : state.anytime ? (
                        <NextLoanCard
                           dues={state.dues}
                           limit={state.anytime.limit}
                           nextLimit={Math.min(state.anytime.limit + 2, state.anytime.ceiling)}
                           atCeiling={state.anytime.limit >= state.anytime.ceiling}
                           ladder={{ mode: 'step', prior: 'spin', budget: null, budgetLeft: null }}
                           ceiling={state.anytime.ceiling}
                           streak={STREAK}
                           now={SPIN_TODAY}
                        />
                     ) : state.budget ? (
                        <NextLoanCard
                           dues={state.dues}
                           limit={state.budget.limit}
                           nextLimit={state.budget.limit}
                           atCeiling={state.budget.limit >= state.budget.ceiling}
                           ladder={{
                              mode: 'budget',
                              prior: 'step',
                              budget: state.budget.budget,
                              budgetLeft: state.budget.left,
                              step: state.budget.step,
                              earlyDays: EARLY_MIN_DAYS
                           }}
                           ceiling={state.budget.ceiling}
                           streak={STREAK}
                           now={BUDGET_TODAY}
                        />
                     ) : state.unknown ? (
                        <NextLoanCard dues={state.dues} limit={15} nextLimit={25} rulesKnown={false} streak={STREAK} />
                     ) : state.ceiling ? (
                        <NextLoanCard dues={state.dues} limit={35} nextLimit={35} atCeiling streak={STREAK} />
                     ) : (
                        <NextLoanCard dues={state.dues} limit={15} nextLimit={25} streak={STREAK} />
                     )}
                  </section>
               ))}
         </div>
      </div>
   );
}

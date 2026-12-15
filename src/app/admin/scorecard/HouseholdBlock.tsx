import {
   costsTakenText,
   type HouseholdBudget,
   householdMoney,
   householdText,
   NEEDS_PER_PERSON_PHP
} from '@/app/admin/scorecard/householdBudget';

// The scorecard's household line: who lives on their money, what basics cost, what the pay leaves after rent, bills
// and debts and after basics (each amount taken off named; one never asked said so), what they said on the "Your pay"
// card, and two flags for a person to ask about (nobody else on the money yet all of it
// goes out; pay that leaves and nothing they named explains). Drawn from householdBudget.ts; display only.

const LOAN_NAME = { sss: 'SSS', pagibig: 'Pag-IBIG', company: 'Company', coop: 'Co-op' } as const;
const LEFT_TEXT = {
   lt4: 'under 4 months left',
   '4to12': '4 to 12 months left',
   gt12: 'over a year left',
   unsure: 'not sure how long is left'
} as const;

const PAY_FROM = { payslip: '', seen: ' (seen arriving in their history)', said: ' (as they said)' } as const;
const ROUTE_TONE = { good: 'text-emerald-400', ask: 'font-bold text-amber-500', plain: 'text-[#8c7fa3]' } as const;

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function HouseholdBlock({ household: h }: { household: HouseholdBudget }) {
   const who = householdText(h);
   const left = h.leftAfterNeeds;
   const taken = costsTakenText(h.costs);
   const sent = h.sendsPhp > 0 ? `${householdMoney(h.sendsPhp)} sent to family and paluwagan` : null;
   /** "less ₱3,000 rent, ₱1,200 water and electricity, ₱500 sent to family and paluwagan" */
   const less = [taken, sent].filter(Boolean).join(', ');
   return (
      <div className="mt-3 border-t border-[#2a1453] pt-3" data-testid="scorecard-household">
         <p className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">Household</p>
         <ul className="mt-1.5 space-y-1 text-xs">
            <li data-testid="household-who">
               <span className="font-black">Lives on this money</span>{' '}
               <span className="text-[#cfc6dd]">
                  {who ??
                     (h.kids != null
                        ? `${h.kids >= 5 ? '5 or more' : h.kids} kid${h.kids === 1 ? '' : 's'} · other people not asked yet`
                        : 'Family size not asked yet')}
               </span>
            </li>
            {h.needsPhp != null ? (
               <li data-testid="household-needs">
                  <span className="font-black">Basics</span>{' '}
                  <span className="text-[#cfc6dd]">
                     about {householdMoney(h.needsPhp)} a month
                     <span className="text-[#8c7fa3]"> · {householdMoney(NEEDS_PER_PERSON_PHP)} a person, our estimate</span>
                  </span>
               </li>
            ) : null}
            {h.route ? (
               <li className="ph-no-capture" data-testid="household-route">
                  <span className="font-black">How they get paid</span> <span className="text-[#cfc6dd]">{h.route.said}</span>
                  <span className={`mt-0.5 block ${ROUTE_TONE[h.route.tone]}`}>{h.route.seen}</span>
               </li>
            ) : null}
            {h.payMonth != null ? (
               <li data-testid="household-left-bills">
                  <span className="font-black">Left after bills</span>{' '}
                  {h.leftAfterBills != null ? (
                     <span className={h.leftAfterBills <= 0 ? 'font-black text-amber-500' : 'text-[#cfc6dd]'}>
                        {h.leftAfterBills <= 0
                           ? `Nothing (short by ${householdMoney(-h.leftAfterBills)})`
                           : householdMoney(h.leftAfterBills)}
                     </span>
                  ) : (
                     <span className="font-bold text-amber-500">{capital(h.notAsked ?? 'rent and bills')} not asked yet</span>
                  )}
                  <span className="text-[#8c7fa3]">
                     {' '}
                     · from {householdMoney(h.payMonth)} pay after deductions a month
                     {PAY_FROM[h.payFrom ?? 'payslip']}
                     {less ? `, less ${less}` : ''}
                  </span>
               </li>
            ) : null}
            {left != null && h.payMonth != null ? (
               <li data-testid="household-left">
                  <span className="font-black">Left after basics</span>{' '}
                  <span className={left <= 0 ? 'font-black text-amber-500' : 'text-[#cfc6dd]'}>
                     {left <= 0 ? `Nothing (short by ${householdMoney(-left)})` : householdMoney(left)}
                  </span>
                  <span className="text-[#8c7fa3]">
                     {' '}
                     · from {householdMoney(h.payMonth)} pay after deductions a month
                     {PAY_FROM[h.payFrom ?? 'payslip']}
                     {less ? `, less ${less}` : ''}
                     {h.notAsked ? `, before ${h.notAsked} (not asked yet)` : ''}
                  </span>
               </li>
            ) : null}
            {h.pay ? (
               <>
                  <li data-testid="household-pay">
                     <span className="font-black">Pay, as they said</span>{' '}
                     <span className="text-[#cfc6dd]">
                        {householdMoney(h.pay.gross)} a month, {householdMoney(h.pay.net)} received
                        <span className="text-[#8c7fa3]"> · {Math.round(((h.pay.gross - h.pay.net) / h.pay.gross) * 100)}% taken</span>
                     </span>
                  </li>
                  <li data-testid="household-loans">
                     <span className="font-black">Loans from pay</span>{' '}
                     <span className="text-[#cfc6dd]">
                        {h.pay.loans.length
                           ? `${h.pay.loans.map((l) => LOAN_NAME[l]).join(', ')} · ${householdMoney(h.pay.loan_month)} a month${h.pay.months_left ? ` · ${LEFT_TEXT[h.pay.months_left]}` : ''}`
                           : 'None'}
                     </span>
                  </li>
                  <li data-testid="household-sends">
                     <span className="font-black">Also leaves</span>{' '}
                     <span className="text-[#cfc6dd]">
                        {[
                           h.pay.remit ? `${householdMoney(h.pay.remit)} a month to family` : null,
                           h.pay.paluwagan ? `${householdMoney(h.pay.paluwagan)} a month to paluwagan` : null,
                           h.pay.advance ? `${householdMoney(h.pay.advance)} cash advance this month` : null
                        ]
                           .filter(Boolean)
                           .join(' · ') || 'Nothing: no money to family, paluwagan or cash advance'}
                     </span>
                  </li>
               </>
            ) : null}
         </ul>
         {h.payGap ? (
            <p className="mt-2 rounded-lg bg-amber-400/15 px-2 py-1 text-xs font-bold text-amber-500" data-testid="household-pay-gap">
               Review: {h.payGap.text}
            </p>
         ) : null}
         {h.flag ? (
            <p className="mt-2 rounded-lg bg-amber-400/15 px-2 py-1 text-xs font-bold text-amber-500" data-testid="household-flag">
               Review: {h.flag.text}
               {h.flag.known ? <span className="font-normal"> Already seen: {h.flag.known}.</span> : null}
            </p>
         ) : null}
      </div>
   );
}

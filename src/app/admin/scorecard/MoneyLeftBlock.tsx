import {
   billsWords,
   type HouseholdBudget,
   householdMoney,
   householdText,
   NEEDS_PER_PERSON_PHP
} from '@/app/admin/scorecard/householdBudget';

// Opened under the evidence card's "Money left each month" row: the sum itself, one line for each amount, with where
// that amount comes from (a payslip, their history, a bill
// photo, or only their word). Then who lives on the money, and the two questions the sums raise for a person to ask. Drawn from householdBudget.ts; display only.

const LOAN_NAME = { sss: 'SSS', pagibig: 'Pag-IBIG', company: 'company', coop: 'co-op' } as const;
const LEFT_TEXT = {
   lt4: 'under 4 months left',
   '4to12': '4 to 12 months left',
   gt12: 'over a year left',
   unsure: 'not sure how long is left'
} as const;
const PAY_FROM = { payslip: 'payslip', seen: 'seen landing', said: 'they say' } as const;
const JOB_KIND = { bpo: 'Call center / BPO', va: 'Virtual assistant', other: 'A job' } as const;

type Line = { key: string; label: string; php: number | null; from: string; sum?: boolean };

const amount = (n: number) => (n < 0 ? `−${householdMoney(-n)}` : householdMoney(n));

function linesOf(h: HouseholdBudget): Line[] {
   if (h.payMonth == null) return [];
   const { rentPhp, rentShared, billsPhp, debtsPhp } = h.costs;
   const cost = (key: string, label: string, php: number | null, from = 'they say'): Line => ({
      key,
      label,
      php: php == null ? null : -php,
      from: php == null ? 'not asked yet' : from
   });
   // The photo's amount counts only where it is more than they typed; then both are said.
   const billsFrom = h.billsUsed.photo
      ? `${h.billsUsed.photo} bill photo${billsPhp == null ? ', the rest not asked yet' : `, they say ${householdMoney(billsPhp)}`}`
      : undefined;
   const lines: Line[] = [
      { key: 'pay', label: h.costs.moneyIn ? 'Money in' : 'Pay after deductions', php: h.payMonth, from: PAY_FROM[h.payFrom ?? 'said'] },
      cost('rent', rentShared ? 'Rent, their share' : 'Rent', rentPhp),
      cost('bills', billsWords(h.costs).replace(/^w/, 'W'), h.billsUsed.php, billsFrom),
      ...(h.internetPhp != null ? [cost('internet', 'Internet or phone', h.internetPhp, 'bill photo')] : []),
      cost('debts', 'Debts', debtsPhp)
   ];
   if (h.sendsPhp > 0) lines.push(cost('sends', h.sendsFromSignUp ? 'Sent to family' : 'Family and paluwagan', h.sendsPhp, h.sendsFromSignUp ? 'they say at sign-up' : undefined));
   // SIGN-UP PAYROLL PATH: betting in their history, and the medical question (asked in words, never as an amount).
   if (h.betPhp !== undefined)
      lines.push(h.betPhp == null ? { key: 'betting', label: 'Betting', php: null, from: 'no month of history read' } : cost('betting', 'Betting', h.betPhp, 'their history'));
   if (h.costs.job || h.costs.moneyIn) lines.push({ key: 'medical', label: 'Medical', php: null, from: 'asked in words at sign-up, no amount' });
   if (h.leftAfterBills != null) lines.push({ key: 'left-bills', label: 'Left after bills', php: h.leftAfterBills, from: '', sum: true });
   if (h.needsPhp != null && h.leftAfterNeeds != null) {
      lines.push({
         key: 'needs',
         label: `Basics for ${h.people === 1 ? 'one person' : `${h.people} people`}`,
         php: -h.needsPhp,
         from: `our estimate, ${householdMoney(NEEDS_PER_PERSON_PHP)} each`
      });
      lines.push({
         key: 'left-needs',
         label: h.notAsked ? `Left before ${h.notAsked}` : 'Left after basics',
         php: h.leftAfterNeeds,
         from: '',
         sum: true
      });
   }
   return lines;
}

export function MoneyLeftBlock({ household: h }: { household: HouseholdBudget }) {
   const lines = linesOf(h);
   const who =
      householdText(h) ??
      (h.kids != null
         ? `${h.kids >= 5 ? '5 or more' : h.kids} kid${h.kids === 1 ? '' : 's'}, other people not asked yet`
         : 'Not asked yet');
   return (
      <div className="text-[13px]" data-testid="scorecard-household">
         {lines.length ? (
            <table className="w-full tabular-nums">
               <tbody>
                  {lines.map((l) => (
                     <tr className={l.sum ? 'border-t border-[#2a1453] font-bold' : ''} data-line={l.key} key={l.key}>
                        <th className={`py-1 pr-2 text-left ${l.sum ? 'font-bold' : 'font-normal'} text-white`} scope="row">
                           {l.label}
                           {l.from ? <span className="font-normal text-[#a89bb8]"> ({l.from})</span> : null}
                        </th>
                        <td
                           className={`whitespace-nowrap py-1 text-right ${l.php == null ? 'text-[#a89bb8]' : l.sum && l.php < 0 ? 'text-amber-300' : 'text-white'}`}
                        >
                           {l.php == null ? '?' : amount(l.php)}
                        </td>
                     </tr>
                  ))}
               </tbody>
            </table>
         ) : null}
         <dl className={`space-y-1 ${lines.length ? 'mt-2 border-t border-[#2a1453] pt-2' : ''}`}>
            {h.costs.job ? (
               <div data-testid="household-job">
                  <dt className="inline text-[#a89bb8]">Job they named: </dt>
                  <dd className="inline text-white">
                     {JOB_KIND[h.costs.job.kind]} at {h.costs.job.company}
                  </dd>
               </div>
            ) : null}
            <div data-testid="household-who">
               <dt className="inline text-[#a89bb8]">Lives on this money: </dt>
               <dd className="inline text-white">{who}</dd>
            </div>
            {h.pay?.loans.length ? (
               <div data-testid="household-loans">
                  <dt className="inline text-[#a89bb8]">Loans already taken from the pay: </dt>
                  <dd className="inline text-white">
                     {h.pay.loans.map((l) => LOAN_NAME[l]).join(', ')}, {householdMoney(h.pay.loan_month)} a month
                     {h.pay.months_left ? `, ${LEFT_TEXT[h.pay.months_left]}` : ''}
                  </dd>
               </div>
            ) : null}
            {h.pay?.advance ? (
               <div>
                  <dt className="inline text-[#a89bb8]">Cash advance this month: </dt>
                  <dd className="inline text-white">{householdMoney(h.pay.advance)}</dd>
               </div>
            ) : null}
         </dl>
         {h.payGap ? (
            <p className="mt-2 text-amber-300" data-testid="household-pay-gap">
               {h.payGap.text}
            </p>
         ) : null}
         {h.flag ? (
            <p className="mt-2 text-amber-300" data-testid="household-flag">
               {h.flag.text}
               {h.flag.known ? ` Already seen: ${h.flag.known}.` : null}
            </p>
         ) : null}
      </div>
   );
}

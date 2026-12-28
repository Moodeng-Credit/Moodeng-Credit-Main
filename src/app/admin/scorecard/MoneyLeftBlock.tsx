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
      { key: 'pay', label: 'Pay after deductions', php: h.payMonth, from: PAY_FROM[h.payFrom ?? 'said'] },
      cost('rent', rentShared ? 'Rent, their share' : 'Rent', rentPhp),
      cost('bills', billsWords(h.costs).replace(/^w/, 'W'), h.billsUsed.php, billsFrom),
      ...(h.internetPhp != null ? [cost('internet', 'Internet or phone', h.internetPhp, 'bill photo')] : []),
      cost('debts', 'Debts', debtsPhp)
   ];
   if (h.sendsPhp > 0) lines.push(cost('sends', 'Family and paluwagan', h.sendsPhp));
   if (h.leftAfterBills != null) lines.push({ key: 'left-bills', label: 'Left after bills', php: h.leftAfterBills, from: '', sum: true });
   if (h.needsPhp != null && h.leftAfterNeeds != null) {
      // Kids answered, other people not: at least this many live on it.
      const n = h.peopleMin ?? h.people ?? 1;
      lines.push({
         key: 'needs',
         label: `Basics for ${h.needsAtLeast ? 'at least ' : ''}${n === 1 ? 'one person' : `${n} people`}`,
         php: -h.needsPhp,
         from: `our estimate, ${householdMoney(NEEDS_PER_PERSON_PHP)} each${h.needsAtLeast ? '; other people not asked yet' : ''}`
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

/** Who lives on the money, also when only one of the two questions was answered. */
function whoText(h: HouseholdBudget): string {
   const both = householdText(h);
   if (both) return both;
   const many = (n: number) => (n >= 5 ? '5 or more' : String(n));
   if (h.kids != null)
      return h.kids === 0
         ? 'Them, no kids. Other people: not asked yet'
         : `Them + ${many(h.kids)} kid${h.kids === 1 ? '' : 's'}. Other people: not asked yet`;
   if (h.others) return `Them + ${many(h.others)} other${h.others === 1 ? '' : 's'}. Kids: not asked yet`;
   return 'Not asked yet';
}

export function MoneyLeftBlock({ household: h }: { household: HouseholdBudget }) {
   const lines = linesOf(h);
   const who = whoText(h);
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

import { AnswerPair, BigFigure, BoxPair, FoldBox, MoreDetail } from '@/app/admin/scorecard/FoldBox';
import {
   billsWords,
   type HouseholdBudget,
   householdMoney,
   householdText,
   NEEDS_PER_PERSON_PHP
} from '@/app/admin/scorecard/householdBudget';

// Opened under the evidence card's "Money left each month" row. At once: what is left after bills and after basics, and the
// questions the sums raise. One tap further: the sum itself, one line for each amount with where it comes from (a payslip,
// their history, a bill photo, or only their word), and who lives on the money. Drawn from householdBudget.ts; display only.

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

/** One of the two answers; when it cannot be worked out the box says what is missing, so the two stay side by side. */
function Answer({ php, of, missing, narrow }: { php: number | null; of: string; missing: string; narrow: boolean }) {
   if (php == null) return <p className="text-[#cfc6dd]">Not worked out: {missing} not asked yet</p>;
   return (
      <>
         <p>
            <BigFigure small={narrow} tone={php < 0 ? 'text-amber-300' : 'text-white'}>
               {amount(php)}
            </BigFigure>
         </p>
         <p className="text-[#a89bb8]">{of}</p>
      </>
   );
}

/** The first sentence says what does not add up; the rest, quieter, what it often is and what to ask. */
function Question({ text, id }: { text: string; id: string }) {
   const end = text.indexOf('. ') + 1 || text.length;
   return (
      <p className="text-[#cfc6dd]" data-testid={id}>
         <span className="text-amber-300">{text.slice(0, end)}</span>
         {text.slice(end)}
      </p>
   );
}

export function MoneyLeftBlock({ household: h, narrow = false }: { household: HouseholdBudget; narrow?: boolean }) {
   const lines = linesOf(h);
   const people = h.peopleMin ?? h.people ?? 1;
   const loans = h.pay?.loans.length ? h.pay : null;
   const later = (
      <>
         {lines.length ? (
            <FoldBox name="sum" title="The sum">
               <table className="w-full tabular-nums">
                  <tbody>
                     {lines.map((l) => (
                        <tr className={l.sum ? 'border-t border-[#2a1453] font-bold' : ''} data-line={l.key} key={l.key}>
                           <th
                              className={`py-1 pl-0 pr-2 text-left align-top ${l.sum ? 'font-bold' : 'font-normal'} text-white`}
                              scope="row"
                           >
                              {l.label}
                              {l.from ? <span className="font-normal text-[#a89bb8]"> ({l.from})</span> : null}
                           </th>
                           <td
                              className={`whitespace-nowrap px-0 py-1 text-right align-top ${l.php == null ? 'text-[#a89bb8]' : l.sum && l.php < 0 ? 'text-amber-300' : 'text-white'}`}
                           >
                              {l.php == null ? '?' : amount(l.php)}
                           </td>
                        </tr>
                     ))}
                  </tbody>
               </table>
            </FoldBox>
         ) : null}
         <BoxPair
            boxes={[
               <FoldBox key="who" name="who" title="Who lives on this money">
                  <p className="text-white" data-testid="household-who">
                     {whoText(h)}
                  </p>
               </FoldBox>,
               loans || h.pay?.advance ? (
                  <FoldBox key="taken" name="taken" title="Already taken from the pay">
                     <dl className="space-y-1">
                        {loans ? (
                           <div data-testid="household-loans">
                              <dt className="inline text-[#a89bb8]">Loans: </dt>
                              <dd className="inline text-white">
                                 {loans.loans.map((l) => LOAN_NAME[l]).join(', ')}, {householdMoney(loans.loan_month)} a month
                                 {loans.months_left ? `, ${LEFT_TEXT[loans.months_left]}` : ''}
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
                  </FoldBox>
               ) : null
            ]}
            narrow={narrow}
         />
      </>
   );
   return (
      <div className="space-y-2 text-[13px]" data-testid="scorecard-household">
         {h.payMonth != null ? (
            <AnswerPair>
               <FoldBox name="after-bills" title="Left after bills" tone="answer">
                  <Answer
                     missing={h.notAsked ?? 'bills'}
                     narrow={narrow}
                     of={`of ${householdMoney(h.payMonth)} pay${h.payFrom === 'said' ? ', they say' : ''}`}
                     php={h.leftAfterBills}
                  />
               </FoldBox>
               <FoldBox
                  name="after-basics"
                  title={h.notAsked && h.leftAfterNeeds != null ? `Left before ${h.notAsked}` : 'Left after basics'}
                  tone="answer"
               >
                  <Answer
                     missing="kids"
                     narrow={narrow}
                     of={`${h.notAsked ? 'basics ' : ''}for ${h.needsAtLeast ? 'at least ' : ''}${people === 1 ? 'one person' : `${people} people`}`}
                     php={h.leftAfterNeeds}
                  />
               </FoldBox>
            </AnswerPair>
         ) : null}
         {h.payGap || h.flag ? (
            // The whole width: these are long questions, half of the card would make them a tall column.
            <FoldBox name="ask" title="To ask" tone="ask">
               <div className="space-y-2">
                  {h.payGap ? <Question id="household-pay-gap" text={h.payGap.text} /> : null}
                  {h.flag ? (
                     <Question id="household-flag" text={`${h.flag.text}${h.flag.known ? ` Already seen: ${h.flag.known}.` : ''}`} />
                  ) : null}
               </div>
            </FoldBox>
         ) : null}
         {/* No pay known: no sum and no answers, so there is nothing to keep this behind. */}
         {h.payMonth != null ? <MoreDetail>{later}</MoreDetail> : later}
      </div>
   );
}

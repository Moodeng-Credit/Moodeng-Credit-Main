import { type ReactNode, useId } from 'react';

import { Peso } from '@/app/admin/bento/Bento';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { MoreDetail } from '@/app/admin/scorecard/FoldBox';
import { signedMoney as amount, fromPay, type HouseholdBudget, householdText } from '@/app/admin/scorecard/householdBudget';
import { loansNotToldText } from '@/app/admin/scorecard/loansNotTold';
import { namedText, payBoxOf } from '@/app/admin/scorecard/payBox';
import { type PaperOf, PayBoxView } from '@/app/admin/scorecard/PayBoxView';
import { TileBox, type TileTone } from '@/app/admin/scorecard/StatTiles';

// Opened under the evidence card's "Money left each month" row: the pay as one box (PayBoxView.tsx), the questions the sums raise, and
// the one figure the box does not have, what is left after bills. One tap further only what the box cannot show. Drawn from
// householdBudget.ts; display only.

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

/** What is left once rent, bills and debts are paid, before the family. */
function AfterBills({ php, about, of, tone }: { php: number; about: boolean; of: ReactNode; tone: TileTone }) {
   const id = useId();
   return (
      <section aria-labelledby={id} className="ev-tile" data-big="" data-box="after-bills" data-testid="fold-box" data-tone={tone}>
         <div className="ev-name">
            <h4 id={id}>Left after bills</h4>
            <BentoIcon className="ev-art" name="piggy" size={30} />
         </div>
         <p className="ev-fig-row">
            <span className="ev-fig">
               {about ? <span className="text-[15px]">about </span> : null}
               <Peso>{amount(php)}</Peso>
            </span>
         </p>
         <p className="ev-note">{of}</p>
      </section>
   );
}

/** The first sentence says what does not add up; the rest, quieter, what it often is and what to ask. */
function Question({ text, id }: { text: string; id: string }) {
   const end = text.indexOf('. ') + 1 || text.length;
   return (
      <p data-testid={id}>
         <span className="font-bold">{text.slice(0, end)}</span>
         {text.slice(end)}
      </p>
   );
}

export function MoneyLeftBlock({
   household: h,
   man = false,
   narrow = false,
   paperOf
}: {
   household: HouseholdBudget;
   man?: boolean;
   narrow?: boolean;
   /** Opens the papers of an evidence row; undefined = it has none. */
   paperOf?: PaperOf;
}) {
   const box = payBoxOf(h);
   // The box has the family, unless only the other people were answered.
   const who = !box || h.needsPhp == null;
   // Loans they named that no block shows: a payslip without them, or no pay to draw.
   const named = box?.taken.some((b) => b.key === 'loans') ? null : namedText(h);
   const pick = h.payPick && !h.payPick.ask ? h.payPick.text : null;
   const later =
      who || named || pick ? (
         <>
            {who ? (
               <TileBox art="family" name="who" title="Who lives on this money" tone="rice">
                  <p data-testid="household-who">{whoText(h)}</p>
                  {h.familyChanged ? <p className="ev-note">{h.familyChanged}</p> : null}
               </TileBox>
            ) : null}
            {pick ? (
               <TileBox art="pay" name="pay-pick" title="Two numbers for their pay" tone="rice">
                  <p data-testid="household-pay-pick">{pick}</p>
               </TileBox>
            ) : null}
            {named ? (
               <TileBox art="loan" name="taken" title={box ? 'Loans the payslip does not show' : 'Already taken from the pay'} tone="rice">
                  <p data-testid="household-loans">{named}</p>
               </TileBox>
            ) : null}
         </>
      ) : null;
   const notTold = loansNotToldText(h);
   const ask =
      h.payGap || h.flag || h.payPick?.ask || notTold ? (
         <TileBox art="ask" name="ask" title="To ask" tone="butter">
            <div className="space-y-2">
               {h.payPick?.ask ? <Question id="household-pay-pick" text={h.payPick.text} /> : null}
               {/* A line to read: the amount is in the box, and is not asked about. */}
               {notTold ? <p data-testid="household-not-told">{notTold}</p> : null}
               {h.payGap ? <Question id="household-pay-gap" text={h.payGap.text} /> : null}
               {h.flag ? (
                  <Question id="household-flag" text={`${h.flag.text}${h.flag.known ? ` Already seen: ${h.flag.known}.` : ''}`} />
               ) : null}
            </div>
         </TileBox>
      ) : null;
   return (
      <div className="space-y-2" data-narrow={narrow || undefined} data-testid="scorecard-household">
         {box ? <PayBoxView box={box} man={man} narrow={narrow} paperOf={paperOf} /> : null}
         {ask}
         {h.payMonth != null && h.leftAfterBills != null ? (
            <AfterBills
               about={h.payAbout}
               // With the "Your family" card their own school figure is off already (householdBudget.ts): said, so the box below adds up.
               of={`of ${fromPay(h, h.payMonth)} pay${h.payFrom === 'said' ? ', they say' : ''}, ${h.family?.schoolPhp ? 'after school, before the basics' : 'before the family'}`}
               php={h.leftAfterBills}
               tone={h.leftAfterBills < 0 ? 'butter' : 'rice'}
            />
         ) : null}
         {/* No pay known: no box, so there is nothing to keep this behind. */}
         {box && later ? <MoreDetail>{later}</MoreDetail> : later}
      </div>
   );
}

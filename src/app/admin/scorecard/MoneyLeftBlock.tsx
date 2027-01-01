import { type ReactNode, useId } from 'react';

import { Peso } from '@/app/admin/bento/Bento';
import { BentoIcon, type BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import { AnswerPair, MoreDetail } from '@/app/admin/scorecard/FoldBox';
import {
   signedMoney as amount,
   basicsFor,
   basicsNote,
   billsWords,
   fromPay,
   type HouseholdBudget,
   householdMoney,
   householdText,
   unbroken
} from '@/app/admin/scorecard/householdBudget';
import type { IncomePicture } from '@/app/admin/scorecard/incomePicture';
import { payBoxOf } from '@/app/admin/scorecard/payBox';
import { type PaperOf, PayBoxView } from '@/app/admin/scorecard/PayBoxView';
import { Stat, StatGrid, StatGroup, TileBox, type TileTone } from '@/app/admin/scorecard/StatTiles';

// Opened under the evidence card's "Money left each month" row. At once: the pay as one box (PayBoxView.tsx), the questions the
// sums raise, and what is left after bills and after basics. One tap further: what the sum is made of, one box for each amount with where it comes from (a
// payslip, their history, a bill photo, or only their word), and who lives on the money. Drawn from householdBudget.ts; display only.

const LOAN_NAME = { sss: 'SSS', pagibig: 'Pag-IBIG', company: 'company', coop: 'co-op' } as const;
const LEFT_TEXT = {
   lt4: 'under 4 months left',
   '4to12': '4 to 12 months left',
   gt12: 'over a year left',
   unsure: 'not sure how long is left'
} as const;

const NO_RENT = {
   own: 'No rent: owns their home',
   family: 'No rent: lives with family',
   job: 'No rent: the job gives a place'
} as const;

/** `text` = the figure in words when it is not one plain amount: "about ₱18,000", a range. */
type Line = { key: string; art: BentoIconName; label: string; php: number | null; from: string; text?: string };

function linesOf(h: HouseholdBudget): Line[] {
   if (h.payMonth == null) return [];
   const { rentPhp, rentShared, rentHome, debtsPhp } = h.costs;
   const cost = (key: string, art: BentoIconName, label: string, php: number | null, from = 'they say'): Line => ({
      key,
      art,
      label,
      php: php == null ? null : -php,
      from: php == null ? 'not asked yet' : from
   });
   // They gave no amount: the one bill on file stands in for what we know.
   const billsFrom = h.billsUsed.photo
      ? `one ${h.billsUsed.photo} bill, the rest not asked yet`
      : h.billsBeside
        ? `they say; ${h.billsBeside}`
        : undefined;
   const lines: Line[] = [
      {
         key: 'pay',
         art: 'pay',
         label: 'Pay after deductions',
         php: h.payMonth,
         from: h.paySource ?? '',
         text: fromPay(h, h.payMonth)
      },
      cost('rent', 'home', rentShared ? 'Rent, their share' : 'Rent', rentPhp, rentHome && NO_RENT[rentHome]),
      cost('bills', 'home', billsWords(h.costs).replace(/^w/, 'W'), h.billsUsed.php, billsFrom),
      ...(h.internetPhp != null ? [cost('internet', 'home', 'Internet or phone', h.internetPhp, 'one bill')] : []),
      cost('debts', 'loan', 'Debts', debtsPhp)
   ];
   const f = h.family;
   if (f && (f.schoolPhp > 0 || f.unsure?.includes('school')))
      lines.push({ ...cost('school', 'family', 'School', f.schoolPhp || null), ...(f.schoolPhp ? {} : { from: 'they were not sure' }) });
   if (h.sendsPhp > 0)
      lines.push(cost('sends', 'family', 'Family and paluwagan', h.sendsPhp, f?.sentFromPay ? 'they say, on “Your pay”' : undefined));
   if (f?.unsure?.includes('money')) lines.push({ ...cost('unsure', 'family', 'More to family', null), from: 'they were not sure' });
   // What is left is not said again here: it is in the two boxes above.
   // Kids answered, other people not: at least this many live on it.
   if (h.needsPhp != null && h.needsHighPhp != null)
      lines.push({
         key: 'needs',
         art: 'family',
         label: `Basics${h.kids && !h.family ? ' and school' : ''} for ${basicsFor(h)}`,
         php: -h.needsPhp,
         text: unbroken(`${amount(-h.needsPhp)} to ${amount(-h.needsHighPhp)}`),
         from: basicsNote(h)
      });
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
function Answer({
   name,
   title,
   php,
   low = null,
   about,
   of,
   missing,
   tone
}: {
   name: string;
   title: string;
   /** The figure, or the high end of a range: the colour goes by this one. */
   php: number | null;
   /** The low end of a range, said first. */
   low?: number | null;
   about: boolean;
   of: ReactNode;
   missing: string;
   /** Its colour when there is something left. */
   tone: TileTone;
}) {
   const id = useId();
   return (
      <section
         aria-labelledby={id}
         className="ev-tile"
         data-big=""
         data-box={name}
         data-testid="fold-box"
         data-tone={php == null ? 'white' : php < 0 ? 'butter' : tone}
      >
         <div className="ev-name">
            <h4 id={id}>{title}</h4>
            <BentoIcon className="ev-art" name="piggy" size={30} />
         </div>
         {php == null ? (
            <p className="ev-note">Not worked out: {missing}</p>
         ) : (
            <>
               <p className="ev-fig-row">
                  <span className="ev-fig">
                     {about ? <span className="text-[15px]">about </span> : null}
                     <Peso>{amount(low ?? php)}</Peso>
                     {low == null ? null : (
                        <>
                           {' '}
                           <span className="whitespace-nowrap">
                              <span className="text-[15px]">to</span> <Peso>{amount(php)}</Peso>
                           </span>
                        </>
                     )}
                  </span>
               </p>
               <p className="ev-note">{of}</p>
            </>
         )}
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
   income = null,
   man = false,
   narrow = false,
   paperOf
}: {
   household: HouseholdBudget;
   /** Their payslips, for what is taken before the pay lands. */
   income?: IncomePicture | null;
   man?: boolean;
   narrow?: boolean;
   /** Opens the papers of an evidence row; undefined = it has none. */
   paperOf?: PaperOf;
}) {
   const box = payBoxOf(h, income);
   const lines = linesOf(h);
   const loans = h.pay?.loans.length ? h.pay : null;
   /** What family costs is not known, so neither answer is worked out. */
   const notSure = h.family?.unsure ? `not sure about ${h.family.unsure}` : null;
   const later = (
      <>
         {lines.length ? (
            <StatGroup name="sum" title="The sum">
               <StatGrid>
                  {lines.map((l, i) => (
                     <Stat
                        art={l.art}
                        key={l.key}
                        label={l.label}
                        line={l.key}
                        note={l.from || undefined}
                        tone={l.php == null ? 'white' : 'rice'}
                        // The pay the rest is taken from, and the last one when it is alone in its row.
                        wide={i === 0 || (lines.length % 2 === 0 && i === lines.length - 1)}
                     >
                        {l.php == null ? '?' : (l.text ?? amount(l.php))}
                     </Stat>
                  ))}
               </StatGrid>
            </StatGroup>
         ) : null}
         <TileBox art="family" name="who" title="Who lives on this money" tone="rice">
            <p data-testid="household-who">{whoText(h)}</p>
            {h.familyChanged ? <p className="ev-note">{h.familyChanged}</p> : null}
         </TileBox>
         {h.payPick && !h.payPick.ask ? (
            <TileBox art="pay" name="pay-pick" title="Two numbers for their pay" tone="rice">
               <p data-testid="household-pay-pick">{h.payPick.text}</p>
            </TileBox>
         ) : null}
         {loans || h.pay?.advance ? (
            <StatGroup name="taken" title="Already taken from the pay">
               <StatGrid>
                  {loans ? (
                     <Stat
                        art="loan"
                        label="Loans"
                        note={
                           <>
                              {loans.loans.map((l) => LOAN_NAME[l]).join(', ')}
                              {loans.months_left ? `, ${LEFT_TEXT[loans.months_left]}` : ''}
                           </>
                        }
                        testid="household-loans"
                        wide={!h.pay?.advance}
                     >
                        {`${householdMoney(loans.loan_month)} a month`}
                     </Stat>
                  ) : null}
                  {h.pay?.advance ? (
                     <Stat art="clock" label="Cash advance this month" wide={!loans}>
                        {householdMoney(h.pay.advance)}
                     </Stat>
                  ) : null}
               </StatGrid>
            </StatGroup>
         ) : null}
      </>
   );
   const ask =
      h.payGap || h.flag || h.payPick?.ask ? (
         <TileBox art="ask" name="ask" title="To ask" tone="butter">
            <div className="space-y-2">
               {h.payPick?.ask ? <Question id="household-pay-pick" text={h.payPick.text} /> : null}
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
         {h.payMonth != null ? (
            <AnswerPair>
               <Answer
                  about={h.payAbout}
                  missing={[h.notAsked ? `${h.notAsked} not asked yet` : null, notSure].filter(Boolean).join(', ')}
                  name="after-bills"
                  of={`of ${fromPay(h, h.payMonth)} pay${h.payFrom === 'said' ? ', they say' : ''}`}
                  php={h.leftAfterBills}
                  title="Left after bills"
                  // One dark box: the last figure that could be worked out.
                  tone={h.leftAfterNeeds == null ? 'nori' : 'rice'}
               />
               <Answer
                  about={h.payAbout}
                  low={h.leftAfterNeedsLow}
                  missing={notSure ?? 'kids not asked yet'}
                  name="after-basics"
                  of={`${h.notAsked ? 'basics ' : ''}for ${basicsFor(h)}${h.kids ? ', with school' : ''}`}
                  php={h.leftAfterNeeds}
                  title={h.notAsked && h.leftAfterNeeds != null ? `Left before ${h.notAsked}` : 'Left after basics'}
                  tone="nori"
               />
            </AnswerPair>
         ) : null}
         {/* No pay known: no sum and no answers, so there is nothing to keep this behind. */}
         {h.payMonth != null ? <MoreDetail>{later}</MoreDetail> : later}
      </div>
   );
}

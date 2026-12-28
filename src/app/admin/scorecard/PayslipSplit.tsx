import { dayMonth } from '@/app/admin/scorecard/evidenceRows';
import { govCheck, govVerdict } from '@/app/admin/scorecard/govDeductions';
import type { HouseholdBudget } from '@/app/admin/scorecard/householdBudget';
import {
   type BarPart,
   HEAVY_SHARE,
   type IncomePicture,
   moneyText,
   type PayslipPicture,
   type PayslipsTotal
} from '@/app/admin/scorecard/incomePicture';
import { BAR_FILL } from '@/app/admin/scorecard/scorecardLook';

// Opened under the evidence card's Payslip row: who lives on the pay, then a month of pay as a bar, split by kind of
// deduction (one payslip when we hold no whole month), what the government part should be, each payslip on its own line, and
// what the payslips do not explain. Drawn from incomePicture.ts and govDeductions.ts; display only.

const pct = (share: number) => `${share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)}%`;
/** What the payslip itself leaves open. The rest of what is missing has its own row on the card. */
const OPEN_KEYS = new Set(['deduction_lines', 'unexplained']);
type Money = (n: number) => string;

/** "them, 2 kids and 1 other person"; null = kids were never answered. */
function whoLives(h: HouseholdBudget | null | undefined): string | null {
   if (h?.kids == null) return null;
   const many = (n: number) => (n >= 5 ? '5 or more' : String(n));
   const kids = h.kids > 0 ? `${many(h.kids)} kid${h.kids === 1 ? '' : 's'}` : null;
   const others = h.others ? `${many(h.others)} other ${h.others === 1 ? 'person' : 'people'}` : null;
   const all = [kids, others].filter((x): x is string => x != null);
   const them = !all.length
      ? h.others == null
         ? 'them, no kids'
         : 'just them'
      : `them${all.length > 1 ? ', ' : ' and '}${all.join(' and ')}`;
   return `${them}.${h.others == null ? ' Other people: not asked yet.' : ''}`;
}

const datesOf = (from: string | null, to: string | null): string | null => {
   const [a, b] = [dayMonth(from), dayMonth(to)];
   return a && b && a !== b ? `${a} to ${b}` : (b ?? a);
};
const plural = (n: number) => `${n} payslip${n === 1 ? '' : 's'}`;

/** The payslips the month total was made of: the total keeps only its days. None marked when the days fit others too. */
function inMonth(income: IncomePicture): ReadonlySet<PayslipPicture> {
   const m = income.payslipsMonth;
   const newest = income.payslips[0];
   if (!m || !m.from || !m.to || !newest) return new Set();
   const within = income.payslips.filter((p) => p.periodStart && p.period && p.periodStart >= (m.from ?? '') && p.period <= (m.to ?? ''));
   const adds = (xs: PayslipPicture[]) => xs.length === m.count && Math.abs(xs.reduce((n, p) => n + p.net, 0) - m.net) <= 1;
   const same = within.filter((p) => !p.employer || !newest.employer || p.employer === newest.employer);
   return new Set([within, same].find(adds) ?? []);
}

function Split({ bar, money }: { bar: BarPart[]; money: Money }) {
   return (
      <>
         <div
            aria-label={`Gross pay split: ${bar.map((b) => `${b.label} ${pct(b.share)}`).join(', ')}`}
            className="flex h-3 w-full gap-px overflow-hidden rounded"
            data-testid="income-bar"
            role="img"
         >
            {bar.map((b) => (
               <span
                  className={`${BAR_FILL[b.key]} h-full`}
                  data-part={b.key}
                  key={b.key}
                  style={{ width: `${Math.max(b.share * 100, 1.5)}%` }}
                  title={`${b.label}: ${money(b.php)} (${pct(b.share)} of gross)`}
               />
            ))}
         </div>
         <ul className="mt-2 space-y-1">
            {bar.map((b) => (
               <li className="flex items-baseline gap-2 text-[13px]" data-part-row={b.key} key={b.key}>
                  <span aria-hidden="true" className={`${BAR_FILL[b.key]} size-2.5 shrink-0 translate-y-px rounded-sm`} />
                  <span className="min-w-0 flex-1 text-white">
                     {b.label}
                     {b.lines.length ? <span className="text-[#a89bb8]"> ({b.lines.map((l) => l.label).join(', ')})</span> : null}
                  </span>
                  <span className="shrink-0 tabular-nums text-white">{money(b.php)}</span>
                  <span className="w-10 shrink-0 text-right tabular-nums text-[#a89bb8]">{pct(b.share)}</span>
               </li>
            ))}
         </ul>
      </>
   );
}

/** What the government took next to what the official rates say. Pesos only: the rates are the Philippines'. */
function GovBlock({ month, money }: { month: PayslipsTotal; money: Money }) {
   // A 13th month or bonus is not what contributions and monthly tax are worked out on: the rates get the pay without it.
   const check = govCheck({ ...month, gross: month.gross - (month.oneTime?.php ?? 0) });
   const { expected: e, seenPhp, overPhp } = check;
   const verdict = govVerdict(check);
   const fund = e.gsis ? 'GSIS' : 'SSS';
   const one = month.count === 1;
   const rates = `By the official rates: about ${money(e.totalPhp)} (${fund} ${money(e.sssPhp)}, PhilHealth ${money(e.philhealthPhp)}, Pag-IBIG ${money(e.pagibigPhp)}, tax ${money(e.taxPhp)}). Our estimate.`;
   return (
      <div className="mt-3 text-[13px]" data-testid="gov-check" data-verdict={verdict}>
         <h4 className="font-bold text-white">Government deductions</h4>
         <p className="mt-0.5 text-white">
            {seenPhp == null
               ? `The payslip${one ? ' does' : 's do'} not list what was taken.`
               : `On the payslip${one ? '' : 's'}: ${money(seenPhp)}.`}{' '}
            {rates}
         </p>
         {verdict === 'more' ? (
            <p className="mt-0.5 text-amber-300">
               {money(overPhp ?? 0)} more than the rates explain. Ask what it is: often a loan repaid through {fund} or Pag-IBIG.
            </p>
         ) : verdict === 'less' ? (
            <p className="mt-0.5 text-[#a89bb8]">Less than the rates. Contributions may not be paid, or sit on a payslip we do not hold.</p>
         ) : null}
      </div>
   );
}

function EachPayslip({ income, money }: { income: IncomePicture; money: Money }) {
   const counted = inMonth(income);
   return (
      <div className="mt-3 text-[13px]" data-testid="payslip-each">
         <h4 className="font-bold text-white">Each payslip</h4>
         <ul className="mt-1 space-y-1.5">
            {income.payslips.map((p) => {
               const taken = p.bar.filter((b) => b.key !== 'left' && b.php > 0);
               return (
                  <li data-in-month={counted.has(p) || undefined} key={`${p.period} ${p.gross} ${p.net}`}>
                     <p className="text-white">
                        <span className="font-semibold">{datesOf(p.periodStart, p.period) ?? 'Dates not read'}</span>
                        {p.employer ? `, ${p.employer}` : ''}:{' '}
                        <span className="tabular-nums">{`${money(p.gross)} pay, ${money(p.net)} received`}</span>
                        {counted.has(p) ? <span className="text-emerald-300"> (in the month above)</span> : null}
                     </p>
                     <p className="text-[#a89bb8]">
                        {taken.length ? `Taken: ${taken.map((b) => `${b.label} ${money(b.php)}`).join(', ')}` : 'Nothing taken'}
                     </p>
                  </li>
               );
            })}
         </ul>
      </div>
   );
}

/** What the deductions leave unexplained: of the month when there is one, else of the one payslip that is drawn. */
function openLines(income: IncomePicture, money: Money): Array<{ key: string; text: string; why: string }> {
   const m = income.payslipsMonth;
   if (!m) return income.payslip ? income.missing.filter((x) => OPEN_KEYS.has(x.key)) : [];
   const gap = m.bar.find((b) => b.key === 'unexplained');
   if (!gap) return [];
   return m.detail === 'total'
      ? [
           {
              key: 'deduction_lines',
              text: `What ${money(gap.php)} of deductions is for`,
              why: m.count === 1 ? 'Only the total was read' : 'On at least one payslip only the total was read'
           }
        ]
      : [{ key: 'unexplained', text: `What ${money(gap.php)} of deductions is for`, why: 'The lines read do not reach the total taken' }];
}

export function PayslipSplit({ income, household }: { income: IncomePicture; household?: HouseholdBudget | null }) {
   const month = income.payslipsMonth;
   // The one read best; when none was picked, the newest.
   const single = income.payslip ?? income.payslips[0] ?? null;
   const drawn = month ?? single;
   if (!drawn) return null;
   const money: Money = (n) => moneyText(income.currency, n);
   const who = whoLives(household);
   const open = openLines(income, money);
   const short = month ? null : income.monthShort;
   const several = income.payslips.length > 1;
   const dates = month ? datesOf(month.from, month.to) : single ? datesOf(single.periodStart, single.period) : null;
   return (
      <div data-testid="payslip-split">
         {who ? (
            <div className="mb-3 text-[13px]" data-testid="payslip-who">
               <p className="text-white">
                  <span className="text-[#a89bb8]">Lives on this money:</span> {who}
               </p>
               {household?.kids ? (
                  <p className="text-[#a89bb8]">Children do not change what is taken from pay. They change what the family needs.</p>
               ) : null}
            </div>
         ) : null}
         {month ? (
            <div className="mb-2 text-[13px]" data-testid="payslip-month">
               <h4 className="font-bold text-white">
                  {month.count >= 4 ? `${month.count} weeks of pay` : 'A month of pay'}: {plural(month.count)}
                  {dates ? `, ${dates}` : ''}
               </h4>
               <p className="tabular-nums text-white">
                  {money(month.gross)} pay, {money(month.net)} received
               </p>
               {month.oneTime ? (
                  <p className="text-[#a89bb8]" data-testid="payslip-one-time">
                     {money(month.oneTime.php)} of it is 13th-month or bonus pay, which does not come every month. Without it:{' '}
                     {money(month.oneTime.normalNet)} received.
                  </p>
               ) : null}
               {month.count >= 4 ? (
                  <p className="text-[#a89bb8]" data-testid="payslip-weeks">
                     A full month is a little more: about{' '}
                     {money(Math.round(((month.oneTime?.normalNet ?? month.net) * 52) / 12 / month.count))} received.
                  </p>
               ) : null}
            </div>
         ) : several ? (
            <h4 className="mb-2 text-[13px] font-bold text-white">One payslip{dates ? `, ${dates}` : ', dates not read'}</h4>
         ) : null}
         {short ? (
            <p className="mb-2 text-[13px] text-white" data-testid="payslip-short">
               {short.have === 1
                  ? `This is 1 of ${short.need} payslips for the month.`
                  : `We hold ${short.have} of the ${short.need} payslips for the month.`}{' '}
               Contributions are often taken on {short.need === 2 ? 'the other one' : 'another one'}.
            </p>
         ) : null}
         <Split bar={drawn.bar} money={money} />
         {open.length ? (
            <ul className="mt-2 space-y-1 text-[13px]" data-testid="payslip-open">
               {open.map((m) => (
                  <li className={drawn.taken >= HEAVY_SHARE ? 'text-amber-300' : 'text-[#cfc6dd]'} data-missing={m.key} key={m.key}>
                     Not known: {m.text.charAt(0).toLowerCase() + m.text.slice(1)}. {m.why}.
                  </li>
               ))}
            </ul>
         ) : null}
         {month && income.currency === 'PHP' ? <GovBlock money={money} month={month} /> : null}
         {several ? <EachPayslip income={income} money={money} /> : null}
      </div>
   );
}

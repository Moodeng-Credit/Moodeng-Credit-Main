import { dayMonth } from '@/app/admin/scorecard/evidenceRows';
import { AmountLine, BigFigure, BoxPair, FoldBox, MoreDetail } from '@/app/admin/scorecard/FoldBox';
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
import { renamed, shortNames } from '@/app/admin/scorecard/lineNames';
import { BAR_FILL } from '@/app/admin/scorecard/scorecardLook';

// Opened under the evidence card's Payslip row. At once: a month of pay (one payslip when we hold no whole month) with who
// lives on it, where the pay goes as a bar, and what to ask. One tap further: what the government part should be, and each
// payslip on its own line. Drawn from incomePicture.ts and govDeductions.ts; display only.

const pct = (share: number) => `${share > 0 && share < 0.01 ? '<1' : Math.round(share * 100)}%`;
/** What the payslip itself leaves open. The rest of what is missing has its own row on the card. */
const OPEN_KEYS = new Set(['deduction_lines', 'unexplained']);
type Money = (n: number) => string;

/** "them, 2 kids and 1 other person"; null = kids were never answered. */
/** The lines of one kind, by the names the team uses ("SSS", "Pag-IBIG loan"). The words as printed show on hover. */
function LineNames({ labels }: { labels: string[] }) {
   const printed = renamed(labels) ? `As printed: ${labels.join(', ')}` : undefined;
   return (
      <span className="text-[#a89bb8]" data-testid="line-names" title={printed}>
         {' '}
         ({shortNames(labels).join(', ')})
      </span>
   );
}

function whoLives(h: HouseholdBudget | null | undefined): string | null {
   if (h?.kids == null) return null;
   const many = (n: number) => (n >= 5 ? '5 or more' : String(n));
   const kids = h.kids > 0 ? `${many(h.kids)} kid${h.kids === 1 ? '' : 's'}` : null;
   const others = h.others ? `${many(h.others)} other ${h.others === 1 ? 'person' : 'people'}` : null;
   const all = [kids, others].filter((x): x is string => x != null);
   if (!all.length) return h.others == null ? 'them, no kids' : 'just them';
   return `them${all.length > 1 ? ', ' : ' and '}${all.join(' and ')}`;
}

/** "16 Oct to 15 Nov", and "1 to 15 Nov" inside one month. */
const datesOf = (from: string | null, to: string | null): string | null => {
   const [a, b] = [dayMonth(from), dayMonth(to)];
   if (!a || !b || a === b) return b ?? a;
   const [day, month] = a.split(' ');
   return `${b.endsWith(` ${month}`) ? day : a} to ${b}`;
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
            className="flex h-3.5 w-full gap-px overflow-hidden rounded"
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
                     {b.lines.length ? <LineNames labels={b.lines.map((l) => l.label)} /> : null}
                  </span>
                  <span className="shrink-0 tabular-nums text-white">{money(b.php)}</span>
                  <span className="w-10 shrink-0 text-right tabular-nums text-[#a89bb8]">{pct(b.share)}</span>
               </li>
            ))}
         </ul>
      </>
   );
}

type Gov = { check: ReturnType<typeof govCheck>; fund: string; one: boolean };

/** What the government took next to what the official rates say. Pesos only: the rates are the Philippines'. */
function govOf(month: PayslipsTotal): Gov {
   // A 13th month or bonus is not what contributions and monthly tax are worked out on: the rates get the pay without it.
   const check = govCheck({ ...month, gross: month.gross - (month.oneTime?.php ?? 0) });
   return { check, fund: check.expected.gsis ? 'GSIS' : 'SSS', one: month.count === 1 };
}
const moreThanRates = (g: Gov, money: Money) => `${money(g.check.overPhp ?? 0)} more than the rates explain.`;

function GovBlock({ gov, money, wide }: { gov: Gov; money: Money; wide: boolean }) {
   const { expected: e, seenPhp, partly } = gov.check;
   const verdict = govVerdict(gov.check);
   const parts: Array<[string, number]> = [
      [gov.fund, e.sssPhp],
      ['PhilHealth', e.philhealthPhp],
      ['Pag-IBIG', e.pagibigPhp],
      ['Tax', e.taxPhp]
   ];
   return (
      <div className="text-[13px]" data-testid="gov-check" data-verdict={verdict}>
         {seenPhp == null && !partly ? (
            <p className="text-white">The payslip{gov.one ? ' does' : 's do'} not list what was taken.</p>
         ) : null}
         <dl>
            {partly ? (
               <AmountLine label={`Listed on ${partly.count} of ${partly.of} payslips`}>{money(partly.php)}</AmountLine>
            ) : seenPhp != null ? (
               <AmountLine label={`On the payslip${gov.one ? '' : 's'}`}>{money(seenPhp)}</AmountLine>
            ) : null}
            <AmountLine label={`By the official rates${partly ? ', whole month' : ''}`}>about {money(e.totalPhp)}</AmountLine>
         </dl>
         <dl
            className={`mt-1.5 grid gap-x-4 gap-y-0.5 border-t border-[#2a1453] pt-1.5 text-[#a89bb8] ${wide ? 'grid-cols-4' : 'grid-cols-2'}`}
         >
            {parts.map(([label, php]) => (
               <div className={`flex flex-wrap items-baseline gap-x-2 ${wide ? '' : 'justify-between'}`} key={label}>
                  <dt>{label}</dt>
                  <dd className="tabular-nums">{money(php)}</dd>
               </div>
            ))}
         </dl>
         <p className="mt-0.5 text-[#a89bb8]">Our estimate</p>
         {partly ? (
            <p className="mt-1 text-[#a89bb8]">
               Not compared:{' '}
               {partly.totalOnly > 1
                  ? `${partly.totalOnly} payslips show`
                  : `${partly.of === 2 ? 'the other payslip' : 'one payslip'} shows`}{' '}
               only a total.
            </p>
         ) : verdict === 'more' ? (
            <p className="mt-1 text-amber-300">{moreThanRates(gov, money)}</p>
         ) : verdict === 'less' ? (
            <div className="mt-1 text-[#a89bb8]">
               <p>Less than the rates.</p>
               <p>Not paid, or on a payslip we do not hold.</p>
            </div>
         ) : null}
      </div>
   );
}

function EachPayslip({ income, money, narrow }: { income: IncomePicture; money: Money; narrow: boolean }) {
   const counted = inMonth(income);
   // The same employer on every line says nothing.
   const jobs = new Set(income.payslips.map((p) => p.employer ?? '')).size > 1;
   return (
      <ul className="divide-y divide-[#2a1453] text-[13px]" data-testid="payslip-each">
         {income.payslips.map((p) => {
            const taken = p.bar.filter((b) => b.key !== 'left' && b.php > 0);
            return (
               <li
                  className="py-1.5 first:pt-0 last:pb-0"
                  data-in-month={counted.has(p) || undefined}
                  key={`${p.period} ${p.gross} ${p.net}`}
               >
                  <div className={narrow ? '' : 'flex items-baseline justify-between gap-3'}>
                     <h5 className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold text-white">{datesOf(p.periodStart, p.period) ?? 'Dates not read'}</span>
                        {jobs && p.employer ? <span className="font-normal text-[#cfc6dd]">{p.employer}</span> : null}
                        {counted.has(p) ? (
                           <span className="rounded bg-[#2a1453] px-1.5 text-[12px] font-normal text-[#cfc6dd]">in the month</span>
                        ) : null}
                     </h5>
                     <p className={`flex shrink-0 gap-3 tabular-nums text-white ${narrow ? 'justify-between' : ''}`}>
                        <span className={narrow ? '' : 'w-28 text-right'}>{money(p.gross)} pay</span>
                        <span className={narrow ? '' : 'w-36 text-right'}>{money(p.net)} received</span>
                     </p>
                  </div>
                  <p className="text-[#a89bb8]">
                     {taken.length ? `Taken: ${taken.map((b) => `${b.label} ${money(b.php)}`).join(', ')}` : 'Nothing taken'}
                  </p>
               </li>
            );
         })}
      </ul>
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
              why: m.count === 1 ? 'Only the total was read' : 'Only a total on at least one payslip'
           }
        ]
      : [{ key: 'unexplained', text: `What ${money(gap.php)} of deductions is for`, why: 'The lines read do not reach the total taken' }];
}

export function PayslipSplit({
   income,
   household,
   narrow = false
}: {
   income: IncomePicture;
   household?: HouseholdBudget | null;
   /** The card is one column wide: boxes go under each other. */
   narrow?: boolean;
}) {
   const month = income.payslipsMonth;
   // The one read best; when none was picked, the newest.
   const single = income.payslip ?? income.payslips[0] ?? null;
   const drawn = month ?? single;
   if (!drawn) return null;
   const money: Money = (n) => moneyText(income.currency, n);
   const who = whoLives(household);
   const open = openLines(income, money);
   const short = month ? null : income.monthShort;
   const dates = month ? datesOf(month.from, month.to) : single ? datesOf(single.periodStart, single.period) : null;
   const gov = month && income.currency === 'PHP' ? govOf(month) : null;
   const more = gov && govVerdict(gov.check) === 'more' ? gov : null;
   const asks = open.length > 0 || more != null;
   // Alone in its row: the whole width of a wide card.
   const wide = !narrow && !more;
   const govBox = gov ? (
      <FoldBox key="gov" name="gov" title="Government deductions">
         <GovBlock gov={gov} money={money} wide={wide} />
      </FoldBox>
   ) : null;
   const kids = household?.kids ? who : null;
   const several = income.payslips.length > 1;
   const govLater = more ? null : govBox;
   return (
      <div className="space-y-2" data-testid="payslip-split">
         <FoldBox
            name="month"
            title={!month ? 'One payslip' : month.count >= 4 ? `${month.count} weeks of pay` : 'A month of pay'}
            tone="answer"
         >
            <div className="space-y-1 text-[13px] text-white">
               <div data-testid={month ? 'payslip-month' : 'payslip-one'}>
                  {/* The figure of a usual month, the same one the row above says: 13th-month or bonus pay is named under it. */}
                  <p>
                     <BigFigure>{money(month?.oneTime?.normalNet ?? drawn.net)}</BigFigure> received
                  </p>
                  <p className="tabular-nums">of {money(drawn.gross - (month?.oneTime?.php ?? 0))} pay</p>
                  <p className="text-[#a89bb8]">
                     {month ? `${plural(month.count)}${dates ? `, ${dates}` : ''}` : (dates ?? 'Dates not read')}
                  </p>
               </div>
               {month?.oneTime ? (
                  <dl data-testid="payslip-one-time">
                     <AmountLine label="13th month or bonus on top">{money(month.oneTime.php)}</AmountLine>
                     <AmountLine label="Received with it, this time">{money(month.net)}</AmountLine>
                  </dl>
               ) : null}
               {month && month.count >= 4 ? (
                  <dl data-testid="payslip-weeks">
                     <AmountLine label="Received in a full month">
                        about {money(Math.round(((month.oneTime?.normalNet ?? month.net) * 52) / 12 / month.count))}
                     </AmountLine>
                  </dl>
               ) : null}
               {short ? (
                  <p className="text-amber-300" data-testid="payslip-short">
                     {short.have === 1
                        ? `This is 1 of ${short.need} payslips for the month.`
                        : `We hold ${short.have} of the ${short.need} payslips for the month.`}{' '}
                     Contributions are often taken on {short.need === 2 ? 'the other one' : 'another one'}.
                  </p>
               ) : null}
               {who ? (
                  <p data-testid="payslip-who">
                     Lives on it: {who}
                     {household?.others == null ? ', others not asked' : ''}
                  </p>
               ) : null}
            </div>
         </FoldBox>
         <FoldBox name="split" title="Where the pay goes">
            <Split bar={drawn.bar} money={money} />
         </FoldBox>
         <BoxPair
            boxes={[
               // More than the rates explain is a reason to ask, so it is not kept for later.
               more ? govBox : null,
               asks ? (
                  <FoldBox key="ask" name="ask" title="To ask" tone="ask">
                     <ul className="space-y-1.5 text-[13px]" data-testid="payslip-open">
                        {open.map((m) => (
                           <li data-missing={m.key} key={m.key}>
                              <p className={drawn.taken >= HEAVY_SHARE ? 'text-amber-300' : 'text-white'}>{m.text}.</p>
                              <p className="text-[#a89bb8]">{m.why}.</p>
                           </li>
                        ))}
                        {more ? (
                           <li className="text-amber-300" data-missing="over_rates">
                              {moreThanRates(more, money)} Ask what it is: often a loan repaid through {more.fund} or Pag-IBIG.
                           </li>
                        ) : null}
                     </ul>
                  </FoldBox>
               ) : null
            ]}
            narrow={narrow}
         />
         {govLater || several || kids ? (
            <MoreDetail>
               {govLater}
               {several ? (
                  <FoldBox name="each" title="Each payslip">
                     <EachPayslip income={income} money={money} narrow={narrow} />
                  </FoldBox>
               ) : null}
               {kids ? (
                  <FoldBox name="who" title="Who lives on this money">
                     <div className="text-[13px] text-[#a89bb8]">
                        <p className="text-white first-letter:uppercase">{kids}</p>
                        <p>Children do not change what is taken.</p>
                        <p>They change what the family needs.</p>
                     </div>
                  </FoldBox>
               ) : null}
            </MoreDetail>
         ) : null}
      </div>
   );
}

import type { BentoIconName } from '@/app/admin/scorecard/BentoIcon';
import { dayMonth } from '@/app/admin/scorecard/evidenceRows';
import { BoxPair, MoreDetail } from '@/app/admin/scorecard/FoldBox';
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
import { Stat, StatGrid, StatGroup, TileBox } from '@/app/admin/scorecard/StatTiles';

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
      <span data-testid="line-names" title={printed}>
         {shortNames(labels).join(', ')}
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
            className="ev-bar"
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
         <StatGrid className="mt-2">
            {bar.map((b, i) => (
               <Stat
                  aside={pct(b.share)}
                  key={b.key}
                  label={b.label}
                  fill={BAR_FILL[b.key]}
                  art={BAR_ART[b.key]}
                  name={b.key}
                  note={b.lines.length ? <LineNames labels={b.lines.map((l) => l.label)} /> : undefined}
                  // The last one alone in its row takes the row.
                  wide={bar.length % 2 === 1 && i === bar.length - 1}
               >
                  {money(b.php)}
               </Stat>
            ))}
         </StatGrid>
      </>
   );
}

const BAR_ART: Record<BarPart['key'], BentoIconName> = {
   government: 'bank',
   loans: 'loan',
   attendance: 'clock',
   company: 'office',
   unexplained: 'look',
   left: 'piggy'
};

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
            <p className="ev-note mb-1.5">The payslip{gov.one ? ' does' : 's do'} not list what was taken.</p>
         ) : null}
         <StatGrid>
            {partly ? (
               <Stat art="payslip" label={`Listed on ${partly.count} of ${partly.of} payslips`}>
                  {money(partly.php)}
               </Stat>
            ) : seenPhp != null ? (
               <Stat art="payslip" label={`On the payslip${gov.one ? '' : 's'}`}>
                  {money(seenPhp)}
               </Stat>
            ) : null}
            <Stat
               art="rates"
               label={`By the official rates${partly ? ', whole month' : ''}`}
               note="Our estimate"
               wide={!partly && seenPhp == null}
            >
               {`about ${money(e.totalPhp)}`}
            </Stat>
         </StatGrid>
         <StatGrid className="mt-1.5" four={wide}>
            {parts.map(([label, php]) => (
               <Stat key={label} label={label} small tone="white">
                  {money(php)}
               </Stat>
            ))}
         </StatGrid>
         {partly ? (
            <p className="ev-note mt-1.5">
               Not compared:{' '}
               {partly.totalOnly > 1
                  ? `${partly.totalOnly} payslips show`
                  : `${partly.of === 2 ? 'the other payslip' : 'one payslip'} shows`}{' '}
               only a total.
            </p>
         ) : verdict === 'more' ? (
            <p className="ev-note mt-1.5 !font-semibold !text-[#92400e]">{moreThanRates(gov, money)}</p>
         ) : verdict === 'less' ? (
            <div className="ev-note mt-1.5">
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
      <ul className="space-y-2 text-[13px]" data-testid="payslip-each">
         {income.payslips.map((p) => {
            const taken = p.bar.filter((b) => b.key !== 'left' && b.php > 0);
            return (
               <li data-in-month={counted.has(p) || undefined} key={`${p.period} ${p.gross} ${p.net}`}>
                  <h5 className="mb-1 flex min-w-0 flex-wrap items-baseline gap-x-2">
                     <span className="ev-box-title !mb-0">{datesOf(p.periodStart, p.period) ?? 'Dates not read'}</span>
                     {jobs && p.employer ? <span className="font-normal text-[#cfc6dd]">{p.employer}</span> : null}
                     {counted.has(p) ? (
                        <span className="rounded bg-[#2a1453] px-1.5 text-[12px] font-normal text-[#cfc6dd]">in the month</span>
                     ) : null}
                  </h5>
                  <StatGrid four={!narrow && taken.length > 0 && taken.length <= 2}>
                     <Stat label="Pay" small tone="white">
                        {money(p.gross)}
                     </Stat>
                     <Stat label="Received" small tone="white">
                        {money(p.net)}
                     </Stat>
                     {taken.length ? (
                        taken.map((b, i) => (
                           <Stat
                              key={b.key}
                              label={`Taken: ${b.label}`}
                              small
                              tone="white"
                              // Alone in its row: the whole row.
                              wide={narrow && taken.length % 2 === 1 && i === taken.length - 1}
                           >
                              {money(b.php)}
                           </Stat>
                        ))
                     ) : (
                        <Stat label="Taken" small tone="white" wide words>
                           Nothing
                        </Stat>
                     )}
                  </StatGrid>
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
      <StatGroup key="gov" name="gov" title="Government deductions">
         <GovBlock gov={gov} money={money} wide={wide} />
      </StatGroup>
   ) : null;
   const kids = household?.kids ? who : null;
   const several = income.payslips.length > 1;
   const weeks = month != null && month.count >= 4;
   // The boxes of the month: with an odd count the first one takes a row of its own.
   const tiles = 2 + (month?.oneTime ? 1 : 0) + (weeks ? 1 : 0) + (who ? 1 : 0);
   const govLater = more ? null : govBox;
   return (
      <div className="space-y-2" data-testid="payslip-split">
         <StatGroup name="month" title={!month ? 'One payslip' : weeks ? `${month.count} weeks of pay` : 'A month of pay'}>
            <StatGrid>
               {/* The figure of a usual month, the same one the row above says: 13th-month or bonus pay has its own box. */}
               <Stat
                  big
                  art="pay"
                  label={!month ? 'Received' : weeks ? `Received in ${month.count} weeks` : 'Received a month'}
                  note={month ? `${plural(month.count)}${dates ? `, ${dates}` : ''}` : (dates ?? 'Dates not read')}
                  testid={month ? 'payslip-month' : 'payslip-one'}
                  tone="nori"
                  wide={tiles % 2 === 1}
               >
                  {money(month?.oneTime?.normalNet ?? drawn.net)}
               </Stat>
               <Stat art="payslip" label="Before deductions" name="gross">
                  {money(drawn.gross - (month?.oneTime?.php ?? 0))}
               </Stat>
               {month?.oneTime ? (
                  <Stat
                     art="gift"
                     label="13th month or bonus"
                     note={`On top. ${money(month.net)} received with it.`}
                     testid="payslip-one-time"
                  >
                     {money(month.oneTime.php)}
                  </Stat>
               ) : null}
               {month && weeks ? (
                  <Stat art="payday" label="In a full month" testid="payslip-weeks">
                     {`about ${money(Math.round(((month.oneTime?.normalNet ?? month.net) * 52) / 12 / month.count))}`}
                  </Stat>
               ) : null}
               {who ? (
                  <Stat
                     art="family"
                     label="Lives on it"
                     note={household?.others == null ? 'Others not asked' : undefined}
                     testid="payslip-who"
                     words
                  >
                     {who}
                  </Stat>
               ) : null}
               {short ? (
                  <Stat
                     art="payday"
                     label="Not the whole month"
                     note={`Contributions are often taken on ${short.need === 2 ? 'the other one' : 'another one'}.`}
                     testid="payslip-short"
                     tone="butter"
                     wide
                  >
                     {`${short.have} of ${short.need} payslips`}
                  </Stat>
               ) : null}
            </StatGrid>
         </StatGroup>
         <StatGroup name="split" title="Where the pay goes">
            <Split bar={drawn.bar} money={money} />
         </StatGroup>
         <BoxPair
            boxes={[
               // More than the rates explain is a reason to ask, so it is not kept for later.
               more ? govBox : null,
               asks ? (
                  <TileBox art="ask" key="ask" name="ask" title="To ask" tone="butter">
                     <ul className="space-y-1.5" data-testid="payslip-open">
                        {open.map((m) => (
                           <li data-heavy={drawn.taken >= HEAVY_SHARE || undefined} data-missing={m.key} key={m.key}>
                              <p className="font-semibold">{m.text}.</p>
                              <p className="ev-quiet">{m.why}.</p>
                           </li>
                        ))}
                        {more ? (
                           <li className="font-semibold" data-missing="over_rates">
                              {moreThanRates(more, money)} Ask what it is: often a loan repaid through {more.fund} or Pag-IBIG.
                           </li>
                        ) : null}
                     </ul>
                  </TileBox>
               ) : null
            ]}
            narrow={narrow}
         />
         {govLater || several || kids ? (
            <MoreDetail>
               {govLater}
               {several ? (
                  <StatGroup name="each" title="Each payslip">
                     <EachPayslip income={income} money={money} narrow={narrow} />
                  </StatGroup>
               ) : null}
               {kids ? (
                  <TileBox art="family" name="who" title="Who lives on this money">
                     <p className="font-semibold first-letter:uppercase">{kids}</p>
                     <p className="ev-quiet">Children do not change what is taken.</p>
                     <p className="ev-quiet">They change what the family needs.</p>
                  </TileBox>
               ) : null}
            </MoreDetail>
         ) : null}
      </div>
   );
}

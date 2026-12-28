'use client';

import { type ReactNode, useMemo, useState } from 'react';

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import BorrowerNameLink from '@/app/admin/BorrowerNameLink';
import { useLiveSeries } from '@/app/admin/charts/useLiveSeries';
import { Panel, usd } from '@/app/admin/creditLineUi';
import { NOT_COUNTED_VIEW } from '@/app/admin/loanLabels';
import { loadLeaveOut, loadRepayment } from '@/app/admin/repaymentData';
import {
   curveRows,
   GROUP_LABEL,
   type LeftOutPerson,
   type LeftOutWhy,
   loansRate,
   moneyBack,
   type PersonStanding,
   REPAY_GROUPS,
   type RepayGroup,
   type RepayLoan,
   type RepaymentPicture,
   repaymentPicture,
   type Standing,
   STANDING_LABEL,
   STANDINGS
} from '@/app/admin/repaymentModel';
import '@/app/admin/repaymentPanel.css';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';

// Admin → Home, first thing on the page: four numbers. Tap one for its chart, tap the chart for the people behind it.

type View = 'loans' | 'people' | 'money' | 'autopay';

const pct = (n: number | null) => (n == null ? '–' : `${Math.round(n * 100)}%`);
const color = (name: string) => `var(--rv-${name})`;
const shortDay = (iso: string, timeZone = 'UTC') => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const dayWords = (day: number) =>
   day === 0 ? 'On the due day' : day < 0 ? `${plural(-day, 'day')} before due` : `${plural(day, 'day')} after due`;
const LIST_SHORT = 6;
/** Days a key must outlast the due day, as in autoPayLoans. */
const KEY_SPARE_DAYS = 3;

const STANDING_COLOR: Record<Standing, string> = { paid_all: color('good'), paid_then_late: color('warn'), never_paid: color('bad') };

const Dot = ({ fill }: { fill: string }) => <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: fill }} />;

function ChartTitle({ children, note }: { children: ReactNode; note?: ReactNode }) {
   return (
      <div className="mb-3">
         <h4 className="rv-ink text-sm font-black">{children}</h4>
         {note ? <p className="rv-ink-2 mt-0.5 text-sm">{note}</p> : null}
      </div>
   );
}

/** Rows of people under a chart: the first few, then all of them on a tap. */
function PeopleList({ title, empty, onClear, rows }: { title: string; empty: string; onClear?: () => void; rows: ReactNode[] }) {
   const [all, setAll] = useState(false);
   const shown = all ? rows : rows.slice(0, LIST_SHORT);
   return (
      <div className="mt-5" data-testid="repay-list">
         <div className="flex items-center justify-between gap-3">
            <h4 className="rv-ink text-sm font-black">
               {title} <span className="rv-ink-2 font-bold tabular-nums">{rows.length}</span>
            </h4>
            {onClear ? (
               <button className="text-xs font-bold text-[#b99cff] underline" onClick={onClear} type="button">
                  Show everyone
               </button>
            ) : null}
         </div>
         {rows.length ? <ul className="mt-1">{shown}</ul> : <p className="rv-ink-2 mt-2 text-sm">{empty}</p>}
         {rows.length > LIST_SHORT ? (
            <button className="mt-2 text-sm font-bold text-[#b99cff] underline" onClick={() => setAll(!all)} type="button">
               {all ? 'Show fewer' : `Show all ${rows.length}`}
            </button>
         ) : null}
      </div>
   );
}

function Row({
   userId,
   name,
   fill,
   detail,
   right,
   sub
}: {
   userId: string;
   name: string;
   fill: string;
   detail: string;
   right: string;
   sub: string;
}) {
   return (
      <li className="rv-line flex items-center gap-3 border-t py-2.5 first:border-t-0">
         <Dot fill={fill} />
         <div className="min-w-0 flex-1">
            <BorrowerNameLink className="rv-ink block truncate text-sm font-bold" userId={userId} username={name} />
            <p className="rv-ink-2 text-xs">{detail}</p>
         </div>
         <div className="shrink-0 text-right">
            <p className="rv-ink text-sm font-bold tabular-nums">{right}</p>
            <p className="rv-ink-2 text-xs">{sub}</p>
         </div>
      </li>
   );
}

function CurveTip({
   active,
   label,
   payload
}: {
   active?: boolean;
   label?: number;
   payload?: Array<{ dataKey?: unknown; value?: unknown }>;
}) {
   if (!active || !payload?.length) return null;
   return (
      <div className="rv-tip rounded-xl px-3 py-2 text-xs">
         <p className="font-bold">{dayWords(Number(label))}</p>
         {payload.map((p) => {
            const group = String(p.dataKey) as RepayGroup;
            return (
               <p className="mt-1 flex items-center gap-2" key={group}>
                  <span className="h-0.5 w-3 rounded" style={{ background: color(group) }} />
                  <strong className="tabular-nums">{pct(Number(p.value))}</strong>
                  <span className="rv-ink-2">{GROUP_LABEL[group]}</span>
               </p>
            );
         })}
      </div>
   );
}

/** Each group's share paid back with the range it could really be, given how few loans there are. */
function GroupRates({ due, picked, onPick }: { due: RepayLoan[]; picked: RepayGroup | null; onPick: (g: RepayGroup | null) => void }) {
   return (
      <div>
         {REPAY_GROUPS.map((group) => {
            const r = loansRate(due.filter((l) => l.group === group));
            const words = `${GROUP_LABEL[group]}: ${r.paid} of ${r.of} loans paid back, ${pct(r.rate)}. Likely range ${pct(r.low)} to ${pct(r.high)}`;
            return (
               <button
                  aria-label={words}
                  aria-pressed={picked === group}
                  className="rv-pick grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-lg px-2 py-2 text-left sm:grid-cols-[9.5rem_1fr_6.5rem]"
                  key={group}
                  onClick={() => onPick(picked === group ? null : group)}
                  title={words}
                  type="button"
               >
                  <span className="rv-ink flex items-center gap-2 text-sm font-bold">
                     <Dot fill={color(group)} />
                     {GROUP_LABEL[group]}
                  </span>
                  <span className="rv-ink text-right text-sm font-bold tabular-nums sm:order-3">
                     {pct(r.rate)} <span className="rv-ink-2 font-normal">{`${r.paid} of ${r.of}`}</span>
                  </span>
                  <span className="relative col-span-2 h-4 sm:order-2 sm:col-span-1">
                     <span className="absolute inset-x-0 top-1/2 h-px" style={{ background: color('grid') }} />
                     {r.rate == null ? null : (
                        <>
                           <span
                              className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded"
                              style={{ left: `${r.low * 100}%`, width: `${(r.high - r.low) * 100}%`, background: color(group) }}
                           />
                           <span
                              className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full"
                              style={{ left: `${r.rate * 100}%`, background: color(group), boxShadow: `0 0 0 2px ${color('surface')}` }}
                           />
                        </>
                     )}
                  </span>
               </button>
            );
         })}
      </div>
   );
}

function LoansView({ due }: { due: RepayLoan[] }) {
   const [picked, setPicked] = useState<RepayGroup | null>(null);
   const rows = useMemo(() => curveRows(due), [due]);
   const missed = due.filter((l) => l.day > 0);
   const paidLate = missed.filter((l) => l.paid);
   const lastPaid = Math.max(0, ...paidLate.map((l) => l.day));
   const list = due.filter((l) => !picked || l.group === picked).sort((a, b) => Number(a.paid) - Number(b.paid) || b.day - a.day);
   return (
      <>
         <ChartTitle
            note={
               missed.length
                  ? `${plural(missed.length, 'loan')} missed the due day. ${paidLate.length ? `${paidLate.length} paid later, within ${plural(lastPaid, 'day')}` : 'None paid later'}. ${missed.length - paidLate.length} still unpaid.`
                  : 'No loan has missed its due day.'
            }
         >
            Share of loans paid back, day by day
         </ChartTitle>
         <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
            {REPAY_GROUPS.map((group) => (
               <span className="rv-ink-2 inline-flex items-center gap-1.5 text-xs" key={group}>
                  <span className="h-0.5 w-4 rounded" style={{ background: color(group) }} />
                  {GROUP_LABEL[group]}
               </span>
            ))}
         </div>
         <div aria-label="Share of loans paid back by day, for the three groups listed below" className="h-60" role="img">
            <ResponsiveContainer height="100%" width="100%">
               <LineChart data={rows} margin={{ top: 18, right: 10, bottom: 4, left: 0 }}>
                  <CartesianGrid stroke={color('grid')} vertical={false} />
                  <XAxis
                     dataKey="day"
                     domain={['dataMin', 'dataMax']}
                     stroke={color('axis')}
                     tick={{ fill: color('ink-2'), fontSize: 12 }}
                     tickFormatter={(day: number) => (day === 0 ? 'Due' : day < 0 ? `${-day}d early` : `${day}d late`)}
                     tickLine={false}
                     ticks={[-30, -20, -10, 0, 10, 20, 30, 40, 50, 60].filter(
                        (d) => d >= (rows[0]?.day ?? 0) && d <= (rows.at(-1)?.day ?? 0)
                     )}
                     type="number"
                  />
                  <YAxis
                     axisLine={false}
                     domain={[0, 1]}
                     tick={{ fill: color('ink-2'), fontSize: 12 }}
                     tickFormatter={pct}
                     tickLine={false}
                     ticks={[0, 0.25, 0.5, 0.75, 1]}
                     width={42}
                  />
                  <Tooltip content={<CurveTip />} cursor={{ stroke: color('axis') }} isAnimationActive={false} />
                  <ReferenceLine stroke={color('ink-2')} strokeDasharray="6 4" strokeWidth={1.5} x={0} />
                  {REPAY_GROUPS.map((group) => (
                     <Line
                        activeDot={{ r: 4, stroke: color('surface'), strokeWidth: 2 }}
                        dataKey={group}
                        dot={false}
                        isAnimationActive={false}
                        key={group}
                        stroke={color(group)}
                        strokeOpacity={picked && picked !== group ? 0.2 : 1}
                        strokeWidth={2}
                        type="stepAfter"
                     />
                  ))}
               </LineChart>
            </ResponsiveContainer>
         </div>
         <div className="rv-line mt-4 border-t pt-4">
            <ChartTitle note="The line is where the true rate probably is. Few loans, long line.">Who pays back</ChartTitle>
            <GroupRates due={due} onPick={setPicked} picked={picked} />
         </div>
         <PeopleList
            empty="No loans here."
            key={picked ?? 'all'}
            onClear={picked ? () => setPicked(null) : undefined}
            rows={list.map((l) => (
               <Row
                  detail={`${GROUP_LABEL[l.group]} · due ${shortDay(l.due)}${l.movedDays ? ' (moved)' : ''}`}
                  fill={color(l.group)}
                  key={l.id}
                  name={l.name}
                  right={usd(l.lent, 0)}
                  sub={l.paid ? `Paid ${dayWords(l.day).toLowerCase()}` : `${plural(l.day, 'day')} late`}
                  userId={l.userId}
               />
            ))}
            title={picked ? GROUP_LABEL[picked] : 'Loans that came due'}
         />
      </>
   );
}

function PeopleView({ people }: { people: PersonStanding[] }) {
   const [picked, setPicked] = useState<Standing | null>(null);
   const list = people.filter((p) => !picked || p.standing === picked).sort((a, b) => b.late - a.late);
   return (
      <>
         <ChartTitle note="Each person counted once. Someone who repaid one loan and is late on the next counts as late.">
            Where new borrowers stand today
         </ChartTitle>
         <div className="flex h-6 gap-0.5">
            {STANDINGS.map((s) => {
               const n = people.filter((p) => p.standing === s).length;
               return n ? (
                  <button
                     aria-label={`${STANDING_LABEL[s]}: ${n} ${n === 1 ? 'person' : 'people'}`}
                     aria-pressed={picked === s}
                     className="h-full first:rounded-l last:rounded-r"
                     key={s}
                     onClick={() => setPicked(picked === s ? null : s)}
                     style={{ flexGrow: n, background: STANDING_COLOR[s], opacity: picked && picked !== s ? 0.3 : 1 }}
                     title={`${STANDING_LABEL[s]}: ${n}`}
                     type="button"
                  />
               ) : null;
            })}
         </div>
         <div className="mt-2 grid gap-1 sm:grid-cols-3">
            {STANDINGS.map((s) => {
               const n = people.filter((p) => p.standing === s).length;
               return (
                  <button
                     aria-pressed={picked === s}
                     className="rv-pick flex items-center gap-2 rounded-lg px-2 py-2 text-left text-sm"
                     key={s}
                     onClick={() => setPicked(picked === s ? null : s)}
                     type="button"
                  >
                     <Dot fill={STANDING_COLOR[s]} />
                     <span className="rv-ink min-w-0 flex-1 font-bold">{STANDING_LABEL[s]}</span>
                     <span className="rv-ink font-bold tabular-nums">{n}</span>
                  </button>
               );
            })}
         </div>
         <PeopleList
            empty="Nobody here."
            key={picked ?? 'all'}
            onClear={picked ? () => setPicked(null) : undefined}
            rows={list.map((p) => (
               <Row
                  detail={`${STANDING_LABEL[p.standing]} · ${plural(p.loans.length, 'loan')}, ${usd(p.lent, 0)} lent`}
                  fill={STANDING_COLOR[p.standing]}
                  key={p.userId}
                  name={p.name}
                  right={p.late ? usd(p.late) : '–'}
                  sub={p.late ? 'late' : 'nothing late'}
                  userId={p.userId}
               />
            ))}
            title={picked ? STANDING_LABEL[picked] : 'New borrowers with a loan come due'}
         />
      </>
   );
}

function MoneyView({ due }: { due: RepayLoan[] }) {
   const all = moneyBack(due);
   const line = all.breakEven ?? 1;
   const bars = [
      { id: 'all', label: 'Everyone', fill: color('neutral'), m: all },
      ...REPAY_GROUPS.map((g) => ({
         id: g as string,
         label: GROUP_LABEL[g],
         fill: color(g),
         m: moneyBack(due.filter((l) => l.group === g))
      }))
   ];
   const late = due.filter((l) => !l.paid).sort((a, b) => b.late - a.late);
   return (
      <>
         <ChartTitle note={`We need ${pct(line)} back just to recover what we lent, before calls, ID checks and salaries.`}>
            Share of the money due that came back
         </ChartTitle>
         <div className="relative pt-5">
            <div className="pointer-events-none absolute inset-y-0 left-0 right-16 sm:left-[9.5rem] sm:right-44" aria-hidden>
               <span className="absolute bottom-0 top-5" style={{ left: `${line * 100}%`, borderLeft: `1.5px dashed ${color('ink-2')}` }} />
               <span className="rv-ink-2 absolute top-0 -translate-x-full whitespace-nowrap text-xs" style={{ left: `${line * 100}%` }}>
                  Break even {pct(line)}
               </span>
            </div>
            {bars.map(({ id, label, fill, m }) => (
               <div
                  className="grid grid-cols-[1fr_4rem] items-center gap-y-1 py-2 sm:grid-cols-[9.5rem_1fr_11rem]"
                  key={id}
                  title={`${label}: ${usd(m.back)} of ${usd(m.due)} due`}
               >
                  <span className="rv-ink col-span-2 text-sm font-bold sm:col-span-1">{label}</span>
                  <span className="block h-4" style={{ background: color('wash') }}>
                     <span className="block h-full rounded-r" style={{ width: `${(m.share ?? 0) * 100}%`, background: fill }} />
                  </span>
                  <span className="rv-ink pl-3 text-right text-sm font-bold tabular-nums">
                     {pct(m.share)}
                     <span className="rv-ink-2 hidden font-normal sm:inline">{` ${usd(m.back, 0)} of ${usd(m.due, 0)}`}</span>
                  </span>
               </div>
            ))}
         </div>
         <PeopleList
            empty="Nothing late."
            rows={late.map((l) => (
               <Row
                  detail={`${GROUP_LABEL[l.group]} · due ${shortDay(l.due)}`}
                  fill={color(l.group)}
                  key={l.id}
                  name={l.name}
                  right={usd(l.late)}
                  sub={`${plural(l.day, 'day')} late`}
                  userId={l.userId}
               />
            ))}
            title="Late now, biggest first"
         />
      </>
   );
}

function AutoPayView({ open, withKey, earlyLeftOut }: RepaymentPicture['auto']) {
   const [picked, setPicked] = useState<string | null>(null);
   const early = withKey.filter((k) => k.endsEarly);
   const from = Math.min(-10, ...withKey.map((k) => k.spare - 3));
   const to = Math.max(50, ...withKey.map((k) => k.spare + 3));
   const x = (spare: number) => ((spare - from) / (to - from)) * 100;
   // Dots on the same day stack upwards, like geom_dotplot.
   const height = new Map<number, number>();
   const dots = withKey.map((k) => {
      const level = height.get(k.spare) ?? 0;
      height.set(k.spare, level + 1);
      return { ...k, level };
   });
   const tallest = Math.max(1, ...height.values());
   const pitch = tallest > 12 ? 10 : 15;
   const list = picked ? withKey.filter((k) => k.loanId === picked) : withKey;
   return (
      <>
         <ChartTitle note="Each dot is an open loan with auto-pay. A key has to last 3 days past the due day, so late money can still be collected.">
            Days the auto-pay key lasts after the due day
         </ChartTitle>
         {withKey.length ? (
            <div className="px-3">
               <div className="relative" style={{ height: 34 + tallest * pitch }}>
                  <span className="absolute inset-x-0 bottom-0 h-px" style={{ background: color('axis') }} />
                  <span
                     className="absolute bottom-0 top-0"
                     style={{ left: `${x(KEY_SPARE_DAYS)}%`, borderLeft: `1.5px dashed ${color('ink-2')}` }}
                  />
                  <span className="rv-ink-2 absolute top-0 whitespace-nowrap pl-1.5 text-xs" style={{ left: `${x(KEY_SPARE_DAYS)}%` }}>
                     Must last to here
                  </span>
                  {dots.map((k) => (
                     <button
                        aria-label={`${k.name}: due ${shortDay(k.due)}, key ends ${shortDay(k.keyEnds, 'Asia/Manila')}`}
                        aria-pressed={picked === k.loanId}
                        className="absolute flex w-5 -translate-x-1/2 items-center justify-center"
                        key={k.loanId}
                        onClick={() => setPicked(picked === k.loanId ? null : k.loanId)}
                        style={{ left: `${x(k.spare)}%`, height: pitch, bottom: 3 + k.level * pitch }}
                        title={`${k.name}: due ${shortDay(k.due)}, key ends ${shortDay(k.keyEnds, 'Asia/Manila')}`}
                        type="button"
                     >
                        <span
                           className="rounded-full"
                           style={{
                              width: pitch - 2,
                              height: pitch - 2,
                              background: k.endsEarly ? color('bad') : color('neutral'),
                              boxShadow: picked === k.loanId ? `0 0 0 2px ${color('surface')}, 0 0 0 4px ${color('ink')}` : undefined
                           }}
                        />
                     </button>
                  ))}
               </div>
               <div className="rv-ink-2 relative mt-1 h-4 text-xs tabular-nums">
                  {[0, 20, 40, 60, 80]
                     .filter((d) => d <= to)
                     .map((d) => (
                        <span className="absolute -translate-x-1/2 whitespace-nowrap" key={d} style={{ left: `${x(d)}%` }}>
                           {d === 0 ? 'Due day' : `+${d} days`}
                        </span>
                     ))}
               </div>
               <div className="rv-ink-2 mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span className="inline-flex items-center gap-1.5">
                     <Dot fill={color('bad')} /> Ends too early ({early.length})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                     <Dot fill={color('neutral')} /> Lasts long enough ({withKey.length - early.length})
                  </span>
               </div>
            </div>
         ) : (
            <p className="rv-ink-2 text-sm">No open loan has auto-pay.</p>
         )}
         {open > withKey.length ? (
            <p className="rv-ink mt-4 text-sm">{`${plural(open - withKey.length, 'open loan')} ${open - withKey.length === 1 ? 'has' : 'have'} no auto-pay.`}</p>
         ) : null}
         <PeopleList
            empty="No keys."
            key={picked ?? 'all'}
            onClear={picked ? () => setPicked(null) : undefined}
            rows={list.map((k) => (
               <Row
                  detail={`Due ${shortDay(k.due)} · key ends ${shortDay(k.keyEnds, 'Asia/Manila')}`}
                  fill={k.endsEarly ? color('bad') : color('neutral')}
                  key={k.loanId}
                  name={k.name}
                  right={usd(k.left)}
                  sub={
                     k.spare < 0
                        ? `ends ${plural(-k.spare, 'day')} before`
                        : k.spare === 0
                          ? 'ends on the due day'
                          : `lasts ${plural(k.spare, 'day')} after`
                  }
                  userId={k.userId}
               />
            ))}
            title={picked ? 'This loan' : 'All keys, shortest first'}
         />
         {earlyLeftOut.length ? (
            <p className="rv-ink mt-3 text-sm">
               {`Also ending too early, on loans left out of the numbers: ${earlyLeftOut.map((k) => k.name).join(', ')}`}
            </p>
         ) : null}
      </>
   );
}

const WHY_WORDS: Record<LeftOutWhy, string> = {
   scammed: 'Got scammed',
   separate: NOT_COUNTED_VIEW.separate.label,
   written_down: NOT_COUNTED_VIEW.written_down.label,
   scam: NOT_COUNTED_VIEW.scam.label
};
/** Under the numbers, always: who is not in them, and why. */
function LeftOut({ people }: { people: LeftOutPerson[] }) {
   const scammed = people.filter((p) => p.why === 'scammed').length;
   const marked = people.filter((p) => p.why !== 'scammed').reduce((sum, p) => sum + p.loans, 0);
   const words = [
      scammed ? `${scammed} ${scammed === 1 ? 'person' : 'people'} who got scammed` : '',
      marked ? `${plural(marked, 'loan')} we marked as not counted` : ''
   ].filter(Boolean);
   if (!words.length) return null;
   return (
      <details className="mt-3" data-testid="repay-left-out">
         <summary className="rv-ink-2 cursor-pointer text-xs">Left out of these numbers: {words.join(' and ')}</summary>
         <ul className="mt-1">
            {people.map((p) => (
               <Row
                  detail={WHY_WORDS[p.why]}
                  fill={color('neutral')}
                  key={`${p.userId} ${p.why}`}
                  name={p.name}
                  right={plural(p.loans, 'loan')}
                  sub={p.cameDue ? `${p.paid} of ${p.cameDue} due paid` : 'none due yet'}
                  userId={p.userId}
               />
            ))}
         </ul>
      </details>
   );
}

export function RepaymentCharts({
   picture,
   everyone = false,
   startView = null
}: {
   picture: RepaymentPicture;
   /** Who to leave out could not be read, so nobody is. */
   everyone?: boolean;
   startView?: View | null;
}) {
   const [view, setView] = useState<View | null>(startView);
   const { due, people, auto } = picture;
   const rate = loansRate(due);
   const money = moneyBack(due);
   const late = people.filter((p) => p.standing !== 'paid_all').length;
   const early = auto.withKey.filter((k) => k.endsEarly).length;

   const tiles: Array<{ id: View; label: string; value: string; sub: string }> = [
      { id: 'loans', label: 'Loans paid back', value: pct(rate.rate), sub: `${rate.paid} of ${rate.of} that came due` },
      {
         id: 'people',
         label: 'New borrowers late',
         value: pct(people.length ? late / people.length : null),
         sub: `${late} of ${people.length} people`
      },
      { id: 'money', label: 'Money back', value: pct(money.share), sub: `Need ${pct(money.breakEven)} to break even` },
      {
         id: 'autopay',
         label: 'On auto-pay',
         value: `${auto.withKey.length} of ${auto.open}`,
         sub: early ? `${plural(early, 'key')} ending too early` : 'No key ending early'
      }
   ];
   return (
      <div className="repay-viz">
         <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {tiles.map((t) => (
               <button
                  aria-expanded={view === t.id}
                  aria-pressed={view === t.id}
                  className="rv-pick rounded-xl border p-3 text-left"
                  data-testid={`repay-tile-${t.id}`}
                  key={t.id}
                  onClick={() => setView(view === t.id ? null : t.id)}
                  style={{ borderColor: view === t.id ? '#8336f0' : color('grid') }}
                  type="button"
               >
                  <span className="rv-ink-2 flex items-center justify-between gap-1 text-xs font-bold">
                     {t.label}
                     <span aria-hidden className={`transition-transform ${view === t.id ? 'rotate-180' : ''}`}>
                        ▾
                     </span>
                  </span>
                  <span className="rv-ink mt-1 block text-2xl font-black tabular-nums">{t.value}</span>
                  <span className="rv-ink-2 mt-0.5 block text-xs">{t.sub}</span>
               </button>
            ))}
         </div>
         {view ? (
            <div className="rv-line mt-5 border-t pt-5" data-testid={`repay-view-${view}`}>
               {view === 'loans' ? <LoansView due={due} /> : null}
               {view === 'people' ? <PeopleView people={people} /> : null}
               {view === 'money' ? <MoneyView due={due} /> : null}
               {view === 'autopay' ? <AutoPayView {...auto} /> : null}
            </div>
         ) : null}
         {everyone ? (
            <p className="mt-3 text-xs text-amber-300">
               Could not read who got scammed and which loans are marked, so everyone is in these numbers for now.
            </p>
         ) : (
            <LeftOut people={picture.leftOut} />
         )}
      </div>
   );
}

export default function RepaymentPanel() {
   // The numbers are worked out here too, so one odd row shows the message below instead of a blank admin page.
   // Marking a loan "not counted", or a person as scammed, only writes to the log.
   const { data, state } = useLiveSeries(['loans', 'admin_audit_logs'], async () => {
      const [{ rows, keys }, out] = await Promise.all([loadRepayment(), loadLeaveOut().catch(() => null)]);
      return { picture: repaymentPicture(rows, keys, Date.now(), out ?? undefined), everyone: !out };
   });
   const failed = state === 'failed';
   return (
      <Panel
         aside={<span className="text-xs text-[#a89bb8]">Loans given since Nov 1. Team accounts and scammed people left out</span>}
         title={
            <>
               <BentoIcon inline name="piggy" size={24} />
               Are people paying us back?
            </>
         }
      >
         {data ? (
            <RepaymentCharts everyone={data.everyone} picture={data.picture} />
         ) : (
            <p className="text-sm text-[#a89bb8]">{failed ? "Couldn't load the loans. Reload the page to try again." : 'Loading…'}</p>
         )}
      </Panel>
   );
}

'use client';

import { useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import {
   COMPARE_SORT_LABEL,
   type ComparePerson,
   type CompareRow,
   compareRows,
   type CompareSortKey,
   KNOWN_MAX,
   median,
   MISSING_LABEL,
   missingCounts,
   missingKeys,
   sortCompare
} from '@/app/admin/scorecard/compareModel';
import type { DirectoryScores } from '@/app/admin/scorecard/DirectoryScores';
import {
   BAR_LABEL,
   BAR_ORDER,
   type BarKey,
   HISTORY_ENOUGH_DAYS,
   isHalfMonth,
   moneyText,
   type StoredIncome
} from '@/app/admin/scorecard/incomePicture';
import { BAR_FILL, BOX } from '@/app/admin/scorecard/scorecardLook';
import { band } from '@/app/admin/scorecard/scorecardModel';

// Admin → Users → Compare: the borrowers shown, side by side on their stored income numbers, with what is missing
// across all of them on top. Sort by a column; pick a "missing" chip to see only the people missing that. Team only.
// Display only: it ranks what we know and what a payslip shows, not who will repay.

const GRID =
   'grid grid-cols-[minmax(9rem,1.4fr)_5.5rem_6.5rem_minmax(8rem,1.2fr)_4rem_4rem_5.5rem_4.5rem_3.5rem_minmax(9rem,1.5fr)] items-center gap-x-3';

function SplitBar({ income }: { income: StoredIncome }) {
   if (income.left == null) return <span className="text-xs text-[#8c7fa3]">no payslip</span>;
   const share: Record<BarKey, number> = {
      government: income.government ?? 0,
      loans: income.loans ?? 0,
      attendance: income.attendance ?? 0,
      company: income.company ?? 0,
      unexplained: income.unexplained ?? 0,
      left: income.left
   };
   const parts = BAR_ORDER.filter((k) => share[k] > 0);
   return (
      <span
         aria-label={parts.map((k) => `${BAR_LABEL[k]} ${share[k]}%`).join(', ')}
         className="flex h-3.5 w-full gap-px overflow-hidden rounded"
         data-testid="compare-bar"
         role="img"
      >
         {parts.map((k) => (
            <span
               className={`${BAR_FILL[k]} h-full`}
               key={k}
               style={{ width: `${Math.max(share[k], 2)}%` }}
               title={`${BAR_LABEL[k]}: ${share[k]}% of gross`}
            />
         ))}
      </span>
   );
}

function Known({ n }: { n: number | null }) {
   if (n == null) return <span className="text-xs text-[#8c7fa3]">–</span>;
   return (
      <span className="flex items-center gap-1.5" title={`${n} of ${KNOWN_MAX} things known: the 11 scorecard numbers and 4 about income`}>
         <span className="h-1.5 w-10 overflow-hidden rounded-full bg-[#2a1453]">
            <span className="block h-full rounded-full bg-[#6b55f7]" style={{ width: `${(n / KNOWN_MAX) * 100}%` }} />
         </span>
         <span className="text-xs font-black tabular-nums">
            {n}
            <span className="font-bold text-[#8c7fa3]">/{KNOWN_MAX}</span>
         </span>
      </span>
   );
}

function Row({ r }: { r: CompareRow }) {
   const i = r.income;
   const money = (n: number) => moneyText(i?.currency ?? 'PHP', n);
   const half = i ? isHalfMonth(i) : false;
   // Only the total read: the kinds are not known, so the loans cell is a "?" with no colour.
   const totalOnly = i?.detail === 'total';
   const loanBand = i?.loans == null ? 'none' : i.loans >= 25 ? 'weak' : i.loans > 0 ? 'check' : 'good';
   return (
      <li className={`${GRID} border-t border-[#2a1453] px-4 py-2 text-sm`} data-compare-row={r.id}>
         <Link className="truncate font-black text-white underline-offset-2 hover:underline" to={`/admin/user/${r.id}`}>
            {r.name}
         </Link>
         <Known n={r.known} />
         <span
            className="text-right tabular-nums"
            title={
               half ? 'A half-month payslip: about half a month of pay, and contributions are often all taken on one of the two' : undefined
            }
         >
            {i?.gross != null ? (
               <>
                  {money(i.gross)}
                  {half ? <span className="text-[#8c7fa3]"> ½</span> : null}
               </>
            ) : (
               <span className="text-[#8c7fa3]">–</span>
            )}
         </span>
         {i ? <SplitBar income={i} /> : <span className="text-xs text-[#8c7fa3]">not worked out</span>}
         <span className="text-right font-black tabular-nums">
            {i?.left != null ? `${i.left}%` : <span className="font-bold text-[#8c7fa3]">–</span>}
         </span>
         <span className="text-right">
            {i && (i.loans != null || totalOnly) ? (
               <span
                  className={`inline-grid h-5 min-w-[2.25rem] place-items-center rounded-md px-1 text-xs font-black tabular-nums ${BOX[loanBand]}`}
                  title={
                     totalOnly
                        ? 'Only the total was read: loans may be hidden in it'
                        : `${i.lenders} loan line${i.lenders === 1 ? '' : 's'} on the payslip`
                  }
               >
                  {totalOnly ? '?' : `${i.loans}%`}
               </span>
            ) : (
               <span className="text-[#8c7fa3]">–</span>
            )}
         </span>
         <span
            className="text-right tabular-nums"
            title={i?.landing != null && !i.landing_named ? 'A repeating deposit, not named as pay' : undefined}
         >
            {i?.landing != null ? `${money(i.landing)}${i.landing_named ? '' : ' ~'}` : <span className="text-[#8c7fa3]">–</span>}
         </span>
         <span
            className={`text-right tabular-nums ${i?.history_days != null && i.history_days < HISTORY_ENOUGH_DAYS ? 'text-amber-500' : ''}`}
         >
            {i?.history_days != null ? `${i.history_days} d` : <span className="text-[#8c7fa3]">–</span>}
         </span>
         <span className="text-right">
            <span
               className={`inline-grid h-5 min-w-[1.75rem] place-items-center rounded-md px-1 text-xs font-black tabular-nums ${BOX[band(r.repays)]}`}
            >
               {r.repays ?? '–'}
            </span>
         </span>
         <span
            className="truncate text-xs text-[#a89bb8]"
            title={missingKeys(r)
               .map((k) => MISSING_LABEL[k])
               .join(' · ')}
         >
            {missingKeys(r).length
               ? missingKeys(r)
                    .map((k) => MISSING_LABEL[k])
                    .join(' · ')
               : 'Nothing missing'}
         </span>
      </li>
   );
}

const HEAD: Array<{ key: CompareSortKey | null; label: string; right?: boolean }> = [
   { key: null, label: 'Borrower' },
   { key: 'known', label: 'Known' },
   { key: 'gross', label: 'Payslip gross', right: true },
   { key: null, label: 'Where the pay goes' },
   { key: 'left', label: 'Left', right: true },
   { key: 'loans', label: 'Loans', right: true },
   { key: 'landing', label: 'Landing', right: true },
   { key: 'history', label: 'History', right: true },
   { key: 'repays', label: 'Repays', right: true },
   { key: null, label: 'Missing' }
];

export function DirectoryCompare({ scores, users }: { scores: DirectoryScores; users: ComparePerson[] }) {
   const [sortKey, setSortKey] = useState<CompareSortKey>('known');
   const [direction, setDirection] = useState<'high' | 'low'>('high');
   const [only, setOnly] = useState<string | null>(null);

   const all = useMemo(() => compareRows(users, scores.stored), [users, scores.stored]);
   const counts = useMemo(() => missingCounts(all), [all]);
   const rows = useMemo(
      () =>
         sortCompare(
            all.filter((r) => !only || missingKeys(r).includes(only)),
            sortKey,
            direction
         ),
      [all, only, sortKey, direction]
   );
   const withPayslip = all.filter((r) => r.income?.left != null);
   const typicalLeft = median(all, 'left');
   const typicalLoans = median(
      all.filter((r) => r.income?.detail === 'lines'),
      'loans'
   );

   const pick = (key: CompareSortKey) => {
      if (key === sortKey) setDirection((d) => (d === 'high' ? 'low' : 'high'));
      else {
         setSortKey(key);
         setDirection('high');
      }
   };

   if (!all.length) return <p className="px-4 py-6 text-sm text-[#a89bb8]">No borrowers in this list.</p>;
   return (
      <div data-testid="directory-compare">
         <div className="space-y-2 px-4 py-3">
            <p className="text-sm text-[#cfc6dd]">
               <span className="font-black text-white">{all.length} borrowers.</span> {withPayslip.length} have a payslip we can read
               {typicalLeft != null ? `; they typically keep ${typicalLeft}% of gross` : ''}
               {typicalLoans != null ? `, with ${typicalLoans}% going to loans where the lines are read` : ''}. This ranks what we know and
               what a payslip shows. It does not predict who repays.
            </p>
            <div className="flex flex-wrap items-center gap-1.5" data-testid="compare-missing">
               <span className="text-[11px] font-black uppercase tracking-wide text-[#a89bb8]">Missing</span>
               {counts.map((c) => (
                  <button
                     aria-pressed={only === c.key}
                     className={`rounded-full px-2.5 py-1 text-xs font-black ${only === c.key ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#cfc6dd]'}`}
                     data-missing={c.key}
                     key={c.key}
                     onClick={() => setOnly(only === c.key ? null : c.key)}
                     type="button"
                  >
                     {c.label} <span className="tabular-nums opacity-80">{c.n}</span>
                  </button>
               ))}
               {only ? (
                  <button className="text-xs font-black text-[#c9a7ff] underline" onClick={() => setOnly(null)} type="button">
                     Show everyone
                  </button>
               ) : null}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#a89bb8]">
               {BAR_ORDER.map((k) => (
                  <span className="inline-flex items-center gap-1" key={k}>
                     <span aria-hidden="true" className={`${BAR_FILL[k]} size-2.5 rounded-sm`} />
                     {BAR_LABEL[k]}
                  </span>
               ))}
            </div>
         </div>
         <div className="overflow-x-auto">
            <div className="min-w-[68rem]">
               <div className={`${GRID} border-t border-[#2a1453] px-4 py-2 text-[11px] font-black uppercase tracking-wide text-[#8c7fa3]`}>
                  {HEAD.map((h) =>
                     h.key ? (
                        <button
                           className={`${h.right ? 'text-right' : 'text-left'} uppercase tracking-wide ${sortKey === h.key ? 'text-[#c9a7ff]' : ''}`}
                           data-sort={h.key}
                           key={h.label}
                           onClick={() => pick(h.key as CompareSortKey)}
                           title={`Sort by ${COMPARE_SORT_LABEL[h.key]}`}
                           type="button"
                        >
                           {h.label}
                           {sortKey === h.key ? (direction === 'high' ? ' ▾' : ' ▴') : ''}
                        </button>
                     ) : (
                        <span key={h.label}>{h.label}</span>
                     )
                  )}
               </div>
               <ul>
                  {rows.map((r) => (
                     <Row key={r.id} r={r} />
                  ))}
               </ul>
            </div>
         </div>
         <p className="px-4 py-2 text-[11px] text-[#8c7fa3]">
            Gross is what one payslip shows; ½ marks a half-month payslip. People with no number for the chosen column are always last.
            “Income not worked out yet” clears with Update numbers.
         </p>
      </div>
   );
}

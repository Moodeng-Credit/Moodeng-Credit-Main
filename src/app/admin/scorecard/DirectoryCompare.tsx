'use client';

import { useMemo, useState } from 'react';

import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';

import { BentoState } from '@/app/admin/bento/Bento';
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
import { checkView, type DirectoryScores } from '@/app/admin/scorecard/DirectoryScores';
import {
   BAR_LABEL,
   BAR_ORDER,
   type BarKey,
   HISTORY_ENOUGH_DAYS,
   isHalfMonth,
   moneyText,
   type StoredIncome
} from '@/app/admin/scorecard/incomePicture';
import { BAR_FILL } from '@/app/admin/scorecard/scorecardLook';

// Admin → Users → Compare: the borrowers shown, side by side on their stored income numbers, with what is missing
// across all of them on top. Sort by a column; pick a "missing" chip to see only the people missing that. Team only.
// Display only: it ranks what we know and what a payslip shows, not who will repay.

function SplitBar({ income }: { income: StoredIncome }) {
   if (income.left == null) return <span className="bento-dim">No payslip</span>;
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
         className="bento-cmp-bar"
         data-testid="compare-bar"
         role="img"
      >
         {parts.map((k) => (
            <span
               className={BAR_FILL[k]}
               key={k}
               style={{ width: `${Math.max(share[k], 2)}%` }}
               title={`${BAR_LABEL[k]}: ${share[k]}% of gross`}
            />
         ))}
      </span>
   );
}

const DASH = <span className="bento-dim">Not known</span>;

function Row({ r }: { r: CompareRow }) {
   const i = r.income;
   const money = (n: number) => moneyText(i?.currency ?? 'PHP', n);
   const missing = missingKeys(r).map((k) => MISSING_LABEL[k]);
   // Only the total read: the kinds are not known, so loans may be hidden in it.
   const totalOnly = i?.detail === 'total';
   const loanTone = i?.loans == null ? 'plain' : i.loans >= 25 ? 'bad' : i.loans > 0 ? 'warn' : 'good';
   const repays = checkView('repays', r.repays);
   return (
      <li className="bento-cmp-row" data-compare-row={r.id}>
         <Link title={r.name} to={`/admin/user/${r.id}`}>
            {r.name}
         </Link>
         <span title={`${r.known ?? 0} of ${KNOWN_MAX} things known: the 11 scorecard numbers and 4 about income`}>
            {r.known == null ? DASH : `${r.known} of ${KNOWN_MAX}`}
         </span>
         <span>
            {i?.gross != null ? money(i.gross) : DASH}
            {i?.gross != null && isHalfMonth(i) ? <small>half a month</small> : null}
         </span>
         {i ? <SplitBar income={i} /> : <span className="bento-dim">Not worked out</span>}
         <span>{i?.left != null ? <b>{i.left}%</b> : DASH}</span>
         <span>
            {i && (i.loans != null || totalOnly) ? (
               <BentoState tone={loanTone}>
                  {totalOnly ? 'May be hidden' : `${i.loans}%`}
                  {!totalOnly && i.lenders ? <small>{`${i.lenders} loan line${i.lenders === 1 ? '' : 's'}`}</small> : null}
               </BentoState>
            ) : (
               DASH
            )}
         </span>
         <span>
            {i?.landing != null ? money(i.landing) : DASH}
            {i?.landing != null && !i.landing_named ? <small>not named as pay</small> : null}
         </span>
         <span>
            {i?.history_days != null ? (
               i.history_days < HISTORY_ENOUGH_DAYS ? (
                  <BentoState tone="warn">{i.history_days} days</BentoState>
               ) : (
                  `${i.history_days} days`
               )
            ) : (
               DASH
            )}
         </span>
         <span>
            {r.repays == null ? (
               DASH
            ) : (
               <BentoState tone={repays.tone}>
                  {repays.words} <span className="bento-check-n">{r.repays}</span>
               </BentoState>
            )}
         </span>
         <span title={missing.join(', ')}>{missing.length ? missing.join(', ') : 'Nothing missing'}</span>
      </li>
   );
}

const HEAD: Array<{ key: CompareSortKey | null; label: string }> = [
   { key: null, label: 'Borrower' },
   { key: 'known', label: 'Known' },
   { key: 'gross', label: 'Payslip gross' },
   { key: null, label: 'Where the pay goes' },
   { key: 'left', label: 'Left' },
   { key: 'loans', label: 'Loans' },
   { key: 'landing', label: 'Landing' },
   { key: 'history', label: 'History' },
   { key: 'repays', label: 'Repays' },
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

   if (!all.length) return <p className="bento-box bento-users-none">No borrowers in this list.</p>;
   return (
      <div className="bento-cmp" data-testid="directory-compare">
         <p className="bento-cmp-say">
            <b>{all.length} borrowers.</b> {withPayslip.length} have a payslip we can read
            {typicalLeft != null ? `; they typically keep ${typicalLeft}% of gross` : ''}
            {typicalLoans != null ? `, with ${typicalLoans}% going to loans where the lines are read` : ''}. This does not predict who
            repays.
         </p>
         <div aria-label="Missing" className="bento-cmp-missing" data-testid="compare-missing" role="group">
            <span className="bento-dim">Missing</span>
            {counts.map((c) => (
               <button
                  aria-pressed={only === c.key}
                  className="bento-chip"
                  data-missing={c.key}
                  key={c.key}
                  onClick={() => setOnly(only === c.key ? null : c.key)}
                  type="button"
               >
                  {c.label} <b>{c.n}</b>
               </button>
            ))}
            {only ? (
               <button className="bento-link" onClick={() => setOnly(null)} type="button">
                  Show everyone
               </button>
            ) : null}
         </div>
         <div className="bento-cmp-key">
            {BAR_ORDER.map((k) => (
               <span key={k}>
                  <i aria-hidden="true" className={BAR_FILL[k]} />
                  {BAR_LABEL[k]}
               </span>
            ))}
         </div>
         <div aria-label="Side by side" className="bento-cmp-scroll" role="region" tabIndex={0}>
            <div className="bento-cmp-table">
               <div className="bento-cmp-row" data-head="">
                  {HEAD.map((h) =>
                     h.key ? (
                        <button
                           aria-pressed={sortKey === h.key}
                           data-sort={h.key}
                           key={h.label}
                           onClick={() => pick(h.key as CompareSortKey)}
                           title={`Sort by ${COMPARE_SORT_LABEL[h.key]}`}
                           type="button"
                        >
                           {h.label}
                           {sortKey === h.key ? (
                              <ChevronDown
                                 aria-label={direction === 'high' ? 'highest first' : 'lowest first'}
                                 data-up={direction === 'low' ? '' : undefined}
                                 size={16}
                                 strokeWidth={3}
                              />
                           ) : null}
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
      </div>
   );
}

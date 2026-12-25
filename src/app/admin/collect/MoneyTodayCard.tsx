'use client';

import type { ReactNode } from 'react';

import { Link, useNavigate } from 'react-router-dom';

import { ChartCard, useLiveSeries } from '@/app/admin/charts/chartKit';
import LateAgingChart from '@/app/admin/charts/LateAgingChart';
import { loadLateBook } from '@/app/admin/collect/collectData';
import {
   agingBands,
   bandHref,
   type BandKey,
   bandLabel,
   BANDS,
   collectCounts,
   firstOnTimeBand,
   owedSplit,
   rowsInBand,
   sumRows
} from '@/app/admin/collect/lateBook';
import { usd } from '@/app/admin/creditLineUi';
import { MONEY_VIEW } from '@/app/admin/loanLabels';

// Admin → Home: the money out with borrowers, from the same list as Collect (lateBook.ts), so both always say the same
// number. Loads itself and again when a loan changes. A failed read says so; it never shows $0. Every number opens the
// people behind it.

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

function Tile({ to, label, value, sub, dot }: { to: string; label: string; value: string; sub?: ReactNode; dot?: string }) {
   return (
      <Link className="min-w-0 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-3 hover:border-[#8336f0]" to={to}>
         <span className="flex items-center gap-1.5 text-xs font-bold text-[#a89bb8]">
            {dot ? <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${dot}`} /> : null}
            {label}
         </span>
         <span className="mt-0.5 block text-lg font-black tabular-nums text-white">{value}</span>
         {sub ? <span className="block text-xs text-[#a89bb8]">{sub}</span> : null}
      </Link>
   );
}

export default function MoneyTodayCard({ className }: { className?: string }) {
   const navigate = useNavigate();
   const { data, state, updatedAt, stale, busy, reload } = useLiveSeries(['loans', 'admin_audit_logs'], () =>
      loadLateBook({ people: false })
   );
   const split = data ? owedSplit(data) : null;
   const counts = data ? collectCounts(data) : null;
   const marked = data ? sumRows(rowsInBand(data, 'not-counted')) : null;
   const parts = split
      ? [
           { key: 'onTime', value: split.onTime, dot: 'bg-emerald-400' },
           { key: 'late', value: split.late, dot: 'bg-red-400' },
           { key: 'notCounted', value: split.notCounted, dot: 'bg-[#6f6385]' }
        ]
      : [];
   return (
      <ChartCard
         busy={busy}
         className={className}
         onRetry={reload}
         stale={stale}
         state={state === 'ready' && data && !data.rows.length ? 'empty' : state}
         emptyText="Nobody owes money right now."
         takeaway={
            split && counts
               ? `${people(split.people)} owe ${usd(split.total)}. ${counts.latePeople ? `${people(counts.latePeople)} late with ${usd(counts.lateDollars)}.` : 'Nobody is late.'}`
               : null
         }
         title="Money with borrowers"
         updatedAt={updatedAt}
      >
         {data && split && counts && marked ? (
            <div className="space-y-4">
               <div aria-hidden className="flex h-2.5 overflow-hidden rounded-full bg-[#241044]">
                  {parts.map((part) =>
                     part.value > 0 ? (
                        <div className={part.dot} key={part.key} style={{ width: `${(part.value / split.total) * 100}%` }} />
                     ) : null
                  )}
               </div>
               <div className="grid grid-cols-2 gap-2 min-[700px]:grid-cols-3">
                  <Tile
                     dot="bg-emerald-400"
                     label="Not late"
                     sub="Not due yet"
                     to={bandHref(firstOnTimeBand(data))}
                     value={usd(split.onTime)}
                  />
                  <Tile
                     dot="bg-red-400"
                     label="Late"
                     sub={counts.latePeople ? people(counts.latePeople) : 'Nobody'}
                     to={bandHref('late')}
                     value={usd(split.late)}
                  />
                  <Tile
                     dot="bg-[#6f6385]"
                     label={bandLabel('not-counted')}
                     sub={marked.people ? people(marked.people) : 'Nobody'}
                     to={bandHref('not-counted')}
                     value={usd(split.notCounted)}
                  />
                  <Tile
                     label={bandLabel('today')}
                     sub={people(counts.dueTodayPeople)}
                     to={bandHref('today')}
                     value={usd(counts.dueTodayDollars)}
                  />
                  <Tile
                     label={bandLabel('week')}
                     sub={people(counts.dueWeekPeople)}
                     to={bandHref('week')}
                     value={usd(counts.dueWeekDollars)}
                  />
               </div>
               {data.labelsMissing ? (
                  <p className="text-sm font-bold text-amber-300">
                     Could not read the “not counted” marks, so those loans are in the late number for now.
                  </p>
               ) : (
                  <p className="text-sm text-[#a89bb8]">
                     Whose money:{' '}
                     {split.byMoney
                        .map((part) => `${part.money ? MONEY_VIEW[part.money].label : 'Not known'} ${usd(part.dollars)}`)
                        .join(' · ')}
                  </p>
               )}
               <LateAgingChart
                  bands={agingBands(data).filter((band) => band.tone === 'warn' || band.tone === 'bad')}
                  compact
                  onPick={(key) => {
                     const band: BandKey | undefined = BANDS.find((option) => option.key === key)?.key;
                     if (band) navigate(bandHref(band));
                  }}
               />
            </div>
         ) : null}
      </ChartCard>
   );
}

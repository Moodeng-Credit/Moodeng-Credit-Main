'use client';

import { lazy, type ReactNode, Suspense } from 'react';

import type { DailyCheckLine } from '@/app/admin/adminHomeModel';
import type { AdminTab } from '@/app/admin/adminNav';
import { Panel, Pill } from '@/app/admin/creditLineUi';
import HomeWorklist from '@/app/admin/home/HomeWorklist';
import type { HomeWorkGroup } from '@/app/admin/home/homeWorkModel';
import RecentPeopleStrip from '@/app/admin/home/RecentPeopleStrip';
import SinceLastLooked from '@/app/admin/home/SinceLastLooked';
import MoneyForecastPanel from '@/app/admin/MoneyForecastPanel';
import StuckHomePanel from '@/app/admin/stuck/StuckHomePanel';

// Its own chunk: the chart library loads only here.
const RepaymentPanel = lazy(() => import('@/app/admin/RepaymentPanel'));

// Admin → Home: the first screen. "Are people paying us back?" on top, as George asked (four numbers, details fold out);
// then who needs you now, each opening the exact place to deal with it, and who is stuck; then the money out and what it should bring
// back; then charts, the people opened last, what changed since you last looked, and the daily data check.

interface AdminHomeProps {
   loaded: boolean;
   dailyCheck: { ran: boolean; ok: boolean; issues: number; checkedAt: string; lines: DailyCheckLine[] };
   onOpen: (tab: AdminTab) => void;
   /** The "owed, due today, late" card. */
   moneyToday?: ReactNode;
   /** Live charts, under the repayment panels. */
   charts?: ReactNode;
   /** Work loaded elsewhere, merged into the worklist (same key = replaces the worklist's own group). */
   extraGroups?: HomeWorkGroup[];
}

export default function AdminHome({ loaded, dailyCheck, onOpen, moneyToday, charts, extraGroups }: AdminHomeProps) {
   return (
      <section className="mx-auto max-w-5xl space-y-4">
         <h2 className="sr-only">Home</h2>

         <Suspense
            fallback={
               <Panel title="Are people paying us back?">
                  <p className="text-sm text-[#a89bb8]">Loading…</p>
               </Panel>
            }
         >
            <RepaymentPanel />
         </Suspense>

         <HomeWorklist extraGroups={extraGroups} />

         <StuckHomePanel onOpen={() => onOpen('stuck')} />

         {moneyToday}

         <MoneyForecastPanel onComingDue={() => onOpen('collect')} />

         {charts}

         <RecentPeopleStrip />

         <SinceLastLooked />

         <Panel
            aside={
               !dailyCheck.ran ? null : dailyCheck.ok ? (
                  <Pill tone="good">Passed</Pill>
               ) : (
                  <Pill tone="warn">{dailyCheck.issues} to review</Pill>
               )
            }
            title="Daily data check"
         >
            {!dailyCheck.ran ? (
               <p className="text-sm text-[#a89bb8]">{loaded ? 'No check has run yet.' : 'Loading…'}</p>
            ) : dailyCheck.ok ? (
               <p className="text-sm font-bold text-emerald-300">Loans, requests and accounts line up.</p>
            ) : dailyCheck.lines.length ? (
               <ul>
                  {dailyCheck.lines.map((line) => (
                     <li
                        className="flex items-center gap-3 border-t border-[#2a1453] py-2.5 text-sm first:border-t-0 first:pt-0 last:pb-0"
                        key={line.code}
                     >
                        <span className="w-7 shrink-0 text-right font-black tabular-nums text-amber-300">{line.count}</span>
                        <span className="min-w-0 flex-1 text-white">{line.label}</span>
                        {line.tab ? (
                           <button
                              className="shrink-0 text-xs font-bold text-[#b99cff] underline"
                              onClick={() => onOpen(line.tab as AdminTab)}
                              type="button"
                           >
                              Open
                           </button>
                        ) : null}
                     </li>
                  ))}
               </ul>
            ) : (
               <p className="text-sm text-amber-300">
                  {dailyCheck.issues} item{dailyCheck.issues === 1 ? '' : 's'} to review.
               </p>
            )}
            {dailyCheck.ran ? <p className="mt-3 text-xs text-[#a89bb8]">Last checked {dailyCheck.checkedAt}</p> : null}
         </Panel>
      </section>
   );
}

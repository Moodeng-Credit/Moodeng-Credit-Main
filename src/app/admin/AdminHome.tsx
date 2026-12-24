'use client';

import { lazy, Suspense } from 'react';

import { type DailyCheckLine, type HomeMoney, type HomeTask } from '@/app/admin/adminHomeModel';
import type { AdminTab } from '@/app/admin/adminNav';
import { DoNowRow, Panel, Pill, secondaryButton, SplitBar, Stat, usd } from '@/app/admin/creditLineUi';
import MoneyForecastPanel from '@/app/admin/MoneyForecastPanel';
import StuckHomePanel from '@/app/admin/stuck/StuckHomePanel';

// Its own chunk: the chart library loads only here.
const RepaymentPanel = lazy(() => import('@/app/admin/RepaymentPanel'));

// Admin → Home: the first screen. Repayment numbers with their charts, then "Key decisions" lists only what has something waiting, one button each;
// then who is stuck and on whom (stuck/StuckHomePanel.tsx), what the open loans should bring back, the money out with borrowers, the daily data check, and shortcuts to the tools opened most.

interface AdminHomeProps {
   loaded: boolean;
   tasks: HomeTask[];
   /** null = still loading. */
   money: HomeMoney | null;
   activeLoans: number;
   dailyCheck: { ran: boolean; ok: boolean; issues: number; checkedAt: string; lines: DailyCheckLine[] };
   shortcuts: Array<{ id: AdminTab; label: string }>;
   onOpen: (tab: AdminTab) => void;
}

export default function AdminHome({ loaded, tasks, money, activeLoans, dailyCheck, shortcuts, onOpen }: AdminHomeProps) {
   const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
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

         <Panel aside={tasks.length ? <Pill tone="warn">{tasks.length}</Pill> : null} title="Key decisions">
            {tasks.length ? (
               <ul>
                  {tasks.map((task) => (
                     <DoNowRow
                        action={
                           <button className={secondaryButton} onClick={() => onOpen(task.tab)} type="button">
                              Open
                           </button>
                        }
                        detail={task.detail}
                        key={task.id}
                        title={task.title}
                        tone={task.tone}
                     />
                  ))}
               </ul>
            ) : (
               <p className={`text-sm font-bold ${loaded ? 'text-emerald-300' : 'text-[#a89bb8]'}`}>
                  {loaded ? 'All clear. Nothing is waiting on you.' : 'Loading…'}
               </p>
            )}
         </Panel>

         <StuckHomePanel onOpen={() => onOpen('stuck')} />

         <MoneyForecastPanel onComingDue={() => onOpen('coming-due')} />

         <div className="grid gap-4 lg:grid-cols-2">
            <Panel
               aside={
                  <button className="text-xs font-bold text-[#b99cff] underline" onClick={() => onOpen('loans')} type="button">
                     All loans
                  </button>
               }
               title="Money with borrowers"
            >
               {money ? (
                  <>
                     <div className="grid grid-cols-2 gap-4">
                        <Stat big label="Owed to us" sub={plural(activeLoans, 'active loan')} value={usd(money.outstanding, 0)} />
                        <Stat
                           big
                           label="Late"
                           sub={money.borrowersLate ? plural(money.borrowersLate, 'late borrower') : 'Nobody late'}
                           tone={money.late > 0 ? 'bad' : 'good'}
                           value={usd(money.late, 0)}
                        />
                     </div>
                     <div className="mt-4">
                        <SplitBar
                           parts={[
                              { label: 'On time', value: Math.max(0, money.outstanding - money.late), className: 'bg-emerald-400' },
                              { label: 'Late', value: money.late, className: 'bg-red-400' }
                           ]}
                        />
                     </div>
                     <div className="mt-4 border-t border-[#2a1453] pt-4">
                        <Stat label="Paid back so far" tone="good" value={usd(money.repaid)} />
                     </div>
                  </>
               ) : (
                  <p className="text-sm text-[#a89bb8]">Loading…</p>
               )}
            </Panel>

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
         </div>

         <Panel title="Go to">
            <div className="flex flex-wrap gap-2">
               {shortcuts.map((shortcut) => (
                  <button
                     className="rounded-full border border-[#2a1453] px-4 py-2 text-sm font-bold text-[#a89bb8] hover:text-white"
                     key={shortcut.id}
                     onClick={() => onOpen(shortcut.id)}
                     type="button"
                  >
                     {shortcut.label}
                  </button>
               ))}
            </div>
         </Panel>
      </section>
   );
}

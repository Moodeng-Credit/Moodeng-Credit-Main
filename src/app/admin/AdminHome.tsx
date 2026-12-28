'use client';

import { lazy, type ReactNode, Suspense } from 'react';

import type { DailyCheckLine } from '@/app/admin/adminHomeModel';
import type { AdminTab } from '@/app/admin/adminNav';
import '@/app/admin/bento/home.css';
import CloseHome from '@/app/admin/close/CloseHome';
import { Panel } from '@/app/admin/creditLineUi';
import HomeFold from '@/app/admin/home/HomeFold';
import HomeWorklist from '@/app/admin/home/HomeWorklist';
import type { HomeWorkGroup } from '@/app/admin/home/homeWorkModel';
import LatePeople from '@/app/admin/home/LatePeople';
import RecentPeopleStrip from '@/app/admin/home/RecentPeopleStrip';
import SinceLastLooked from '@/app/admin/home/SinceLastLooked';
import MoneyForecastPanel from '@/app/admin/MoneyForecastPanel';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';

// Its own chunk: the chart library loads only here.
const RepaymentPanel = lazy(() => import('@/app/admin/RepaymentPanel'));
const AdsHomeCard = lazy(() => import('@/app/admin/ads/SpendHomeCard'));

// Admin → Home: the first screen, for today's work. "Are people paying us back?" on top, as George asked; then the late
// people to write to; then who is close to a loan, a card each; then what waits for our yes or no (this week only), as
// numbers: the cards name the people; then what the Facebook ads cost. Money and charts,
// and what changed since the last look, stay shut until somebody opens them, so the page is short and reads the database
// only for what is on it. The daily data check is one line.

export interface DailyCheck {
   ran: boolean;
   ok: boolean;
   issues: number;
   checkedAt: string;
   lines: DailyCheckLine[];
}

interface AdminHomeProps {
   loaded: boolean;
   dailyCheck: DailyCheck;
   onOpen: (tab: AdminTab) => void;
   /** The "owed, due today, late" card. */
   moneyToday?: ReactNode;
   /** Live charts, under the repayment panels. */
   charts?: ReactNode;
   /** Work loaded elsewhere, merged into the worklist (same key = replaces the worklist's own group). */
   extraGroups?: HomeWorkGroup[];
}

/** The daily data check: loud only when it found something, one quiet line when it passed or never ran. */
export function DailyCheckNote({ check, loaded, onOpen }: { check: DailyCheck; loaded: boolean; onOpen: (tab: AdminTab) => void }) {
   if (!check.ran) return loaded ? <p className="home-check">The daily data check has not run yet.</p> : null;
   if (check.ok) return <p className="home-check">Daily data check passed, {check.checkedAt}.</p>;
   return (
      <p className="home-check" data-testid="home-check" data-tone="warn">
         <span>
            Daily data check: {check.issues} to review ({check.checkedAt}).
         </span>
         {check.lines.map((line) =>
            line.tab ? (
               <button key={line.code} onClick={() => onOpen(line.tab as AdminTab)} type="button">
                  {line.count} {line.label}
               </button>
            ) : (
               <span key={line.code}>
                  {line.count} {line.label}
               </span>
            )
         )}
      </p>
   );
}

/** Where each part of Home goes. The parts come in ready, so the look check can fill them without the database. */
export function AdminHomeLayout({
   repayment,
   late,
   close,
   work,
   ads,
   money,
   charts,
   changes,
   recent,
   check,
   foldsOpen
}: {
   repayment: ReactNode;
   late: ReactNode;
   /** Who is close to a loan. */
   close: ReactNode;
   work: ReactNode;
   /** What the Facebook ads cost, one small card. */
   ads?: ReactNode;
   /** Only put on the page once its fold is opened. */
   money?: ReactNode;
   charts?: ReactNode;
   changes?: ReactNode;
   recent?: ReactNode;
   check?: ReactNode;
   /** For the look check: every fold open (or shut), whatever was remembered. */
   foldsOpen?: boolean;
}) {
   return (
      <section className="home-page">
         <h2 className="sr-only">Home</h2>
         {repayment}
         {late}
         {close}
         {work}
         {ads}
         {money || charts || changes ? (
            <div className="home-folds">
               {money ? (
                  <HomeFold
                     art="loan"
                     hint="Owed, due today, late, coming back"
                     id="money"
                     startOpen={foldsOpen}
                     title="Money with borrowers"
                  >
                     {money}
                  </HomeFold>
               ) : null}
               {charts ? (
                  <HomeFold art="bars" hint="Loans, approvals and sign-ups over time" id="charts" startOpen={foldsOpen} title="Charts">
                     {charts}
                  </HomeFold>
               ) : null}
               {changes ? (
                  <HomeFold
                     art="bell"
                     hint="Approvals, loans, repayments since last look"
                     id="changes"
                     startOpen={foldsOpen}
                     title="What changed"
                  >
                     {changes}
                  </HomeFold>
               ) : null}
            </div>
         ) : null}
         {recent}
         {check}
      </section>
   );
}

export default function AdminHome({ loaded, dailyCheck, onOpen, moneyToday, charts, extraGroups }: AdminHomeProps) {
   const lateInMenu = extraGroups?.find((group) => group.key === 'late');
   return (
      <AdminHomeLayout
         ads={
            <Suspense fallback={null}>
               <AdsHomeCard onOpen={() => onOpen('ads')} />
            </Suspense>
         }
         changes={<SinceLastLooked />}
         charts={charts}
         check={<DailyCheckNote check={dailyCheck} loaded={loaded} onOpen={onOpen} />}
         close={<CloseHome onOpenList={() => onOpen('stuck')} />}
         late={<LatePeople menuFailed={lateInMenu?.state === 'failed'} onRetryMenu={lateInMenu?.retry} />}
         money={
            <>
               {moneyToday}
               <MoneyForecastPanel onComingDue={() => onOpen('collect')} />
            </>
         }
         recent={<RecentPeopleStrip />}
         repayment={
            <Suspense
               fallback={
                  <Panel
                     title={
                        <>
                           <BentoIcon inline name="piggy" size={24} />
                           Are people paying us back?
                        </>
                     }
                  >
                     <p className="home-line">Loading…</p>
                  </Panel>
               }
            >
               <RepaymentPanel />
            </Suspense>
         }
         work={<HomeWorklist decisionNames={false} extraGroups={extraGroups} />}
      />
   );
}

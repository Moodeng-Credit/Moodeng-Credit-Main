'use client';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { RotateCw } from 'lucide-react';

import { AdsOffError, loadAdsReport, readMetaAgain } from '@/app/admin/ads/spendApi';
import { AdsIcon, type AdsIconName } from '@/app/admin/ads/SpendIcon';
import { AdsAds, AdsWho, AdsWinBack } from '@/app/admin/ads/SpendLists';
import {
   ADS_DEFAULT_RANGE,
   ADS_RANGES,
   type AdsRange,
   agoWords,
   cash,
   count,
   daysBetween,
   dayWords,
   headline,
   rangeDays,
   spanWords,
   wholeDays
} from '@/app/admin/ads/spendLook';
import { type AdsMoney, type AdsReport, type AdsScope, FEW } from '@/app/admin/ads/spendModel';
import AdsPath from '@/app/admin/ads/SpendPath';
import { BentoState } from '@/app/admin/bento/Bento';
import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/spend.css';
import { RangeSwitch } from '@/app/admin/charts/chartKit';
import { PageIcon } from '@/app/admin/PageIcon';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';

// Money → Facebook ads (/admin/ads): what the ads cost, and what one person costs at every step, from the ad to the
// loan that is paid back. Two ways of counting are always shown (spendModel.ts says why). The numbers are the saved ones;
// "Look again" asks Meta for new ones. A read that failed says so and keeps the old numbers; it never shows zero.

// The only part that needs the chart library, fetched when the page has numbers to draw.
const AdsDaysChart = lazy(() => import('@/app/admin/ads/SpendDaysChart'));

const UNITS = [
   { id: 'usd', label: '$' },
   { id: 'thb', label: '฿' }
] as const;
const SCOPES = [
   { id: 'all', label: 'All new accounts' },
   { id: 'tagged', label: 'Only with our ad tag' }
] as const;
const errorWords = (e: unknown) => (e instanceof Error && e.message ? e.message : 'That did not work.');

type Props = {
   /** For tests and the look check: skip the database. report = null: the database does not have the report yet. */
   preview?: { report: AdsReport | null; now: number };
};

export default function AdsSection({ preview }: Props) {
   const [report, setReport] = useState<AdsReport | null>(preview?.report ?? null);
   const [off, setOff] = useState(preview ? preview.report === null : false);
   const [error, setError] = useState<string | null>(null);
   const [lookFailed, setLookFailed] = useState(false);
   const [busy, setBusy] = useState(false);
   const [loading, setLoading] = useState(!preview);
   const [now, setNow] = useState(preview?.now ?? Date.now());
   const [range, setRange] = useState<AdsRange>(ADS_DEFAULT_RANGE);
   const [unit, setUnit] = useState<AdsMoney>('usd');
   const [scope, setScope] = useState<AdsScope>('all');
   const mounted = useRef(true);
   /** The newest ask wins: an older one that answers late is dropped. */
   const asked = useRef(0);

   const load = useCallback(async (days: AdsRange) => {
      const mine = (asked.current += 1);
      setLoading(true);
      try {
         const want = rangeDays(days, Date.now());
         const got = await loadAdsReport(want.from, want.to);
         if (!mounted.current || mine !== asked.current) return;
         setReport(got);
         setOff(false);
         setError(null);
         setNow(Date.now());
      } catch (err) {
         if (!mounted.current || mine !== asked.current) return;
         if (err instanceof AdsOffError) setOff(true);
         else setError(errorWords(err));
      }
      if (mounted.current && mine === asked.current) setLoading(false);
   }, []);

   const lookAgain = async () => {
      setBusy(true);
      try {
         await readMetaAgain();
         if (mounted.current) setLookFailed(false);
      } catch (err) {
         console.error('Facebook ads: a new look at Meta failed', err);
         if (mounted.current) setLookFailed(true);
      }
      await load(range);
      if (mounted.current) setBusy(false);
   };

   useEffect(() => {
      mounted.current = true;
      if (preview) return;
      void load(range);
      // "2 hours ago" moves on its own.
      const clock = window.setInterval(() => setNow(Date.now()), 30_000);
      return () => {
         mounted.current = false;
         window.clearInterval(clock);
      };
   }, [preview, load, range]);

   if (off) {
      return (
         <section className="bento bento-spend" data-testid="ads">
            <h1>
               <PageIcon tab="ads" />
               Facebook ads
            </h1>
            <p className="mt-3">These numbers are not ready yet. They show here as soon as the ads report is switched on.</p>
         </section>
      );
   }

   // Before the first read there is no rate to turn baht into dollars.
   const money: AdsMoney = report && !report.thbPerUsd ? 'thb' : unit;
   const noAds = report !== null && !report.adsStarted && report.meta.spend === 0;
   const readWords = report?.readAt ? agoWords(report.readAt, now) : null;
   // What went wrong, most important first. Old numbers stay on the page with their age.
   const trouble = error
      ? `${report ? 'Couldn’t refresh, so this may be old.' : 'Couldn’t load the numbers.'} (${error})`
      : report?.readError
        ? `Meta could not be read: ${report.readError}. ${readWords ? `These numbers are from ${readWords}.` : 'There are no numbers from Meta yet.'}`
        : lookFailed
          ? `The new look at Meta did not work${readWords ? `, so these numbers are from ${readWords}` : ''}.`
          : null;

   return (
      <section className="bento bento-spend" data-testid="ads">
         <div className="spend-title">
            <h1>
               <PageIcon tab="ads" />
               Facebook ads
            </h1>
            {preview ? null : (
               <button type="button" className="bento-link" disabled={busy} onClick={() => void lookAgain()}>
                  <RotateCw
                     aria-hidden
                     className={`size-[18px] ${busy ? 'animate-spin motion-reduce:animate-none' : ''}`}
                     strokeWidth={2.4}
                  />
                  {busy ? 'Looking' : 'Look again'}
               </button>
            )}
            {report ? <span className="bento-dim">{readWords ? `Meta read ${readWords}` : 'Meta not read yet'}</span> : null}
         </div>

         <div className="spend-controls">
            <RangeSwitch label="Which days" onChange={setRange} options={ADS_RANGES} value={range} />
            <RangeSwitch label="Who counts as a new account" onChange={setScope} options={SCOPES} value={scope} />
            {report && !report.thbPerUsd ? null : <RangeSwitch label="Money in" onChange={setUnit} options={UNITS} value={unit} />}
         </div>

         {trouble ? (
            <p role="alert" className="bento-notice">
               <BentoState tone="bad">{trouble}</BentoState>
               {error && !report ? (
                  <button type="button" className="spend-retry" onClick={() => void load(range)}>
                     Try again
                  </button>
               ) : null}
            </p>
         ) : null}

         {!report && !error ? (
            <div aria-busy="true" aria-label="Loading the numbers" className="bento-tray spend-tray grid gap-2">
               <span className="bento-wait h-[120px]" />
               {[0, 1, 2, 3].map((i) => (
                  <span key={i} className="bento-wait h-[56px]" />
               ))}
            </div>
         ) : null}

         {report && noAds ? (
            <div className="bento-tray spend-tray">
               <div className="bento-box" data-tone="white">
                  <p className="bento-num spend-top-big">No ads yet</p>
                  <p className="bento-dim">No ad has spent money so far. The numbers show here after the first day with ads.</p>
               </div>
            </div>
         ) : null}

         {report && !noAds ? (
            <div className="spend-body" aria-busy={loading || undefined} data-busy={loading ? '' : undefined}>
               <Top now={now} report={report} unit={money} />
               <AdsPath report={report} scope={scope} unit={money} />
               <Suspense fallback={<span aria-label="Loading the chart" className="bento-wait spend-chart-wait" role="status" />}>
                  <AdsDaysChart
                     days={report.days}
                     now={now}
                     scope={scope}
                     thbPerUsd={report.thbPerUsd}
                     unit={money}
                     updatedAt={report.readAt ? Date.parse(report.readAt) : null}
                  />
               </Suspense>
               <AdsWho report={report} scope={scope} unit={money} />
               <AdsAds report={report} unit={money} />
               <AdsWinBack report={report} scope={scope} />
            </div>
         ) : null}
      </section>
   );
}

/** The one look: what we spent, what a new account costs, and what a borrower who paid back costs against the target. */
function Top({ now, report, unit }: { now: number; report: AdsReport; unit: AdsMoney }) {
   const rate = report.thbPerUsd;
   const top = headline(report);
   const other: AdsMoney = unit === 'usd' ? 'thb' : 'usd';
   const days = daysBetween(report.from, report.to);
   const over = wholeDays(report.days, now);
   const target = rate ? report.targetUsd * rate : null;
   const targetWords = target === null ? `$${report.targetUsd.toFixed(2)}` : cash(target, unit, rate);
   const { all } = report.people;
   const paid = all.repaid > 0;
   // Where the two costs and the target stand on one line, from nothing to the dearest of them.
   const far = Math.max(top.repaid.high ?? top.repaid.low ?? 0, target ?? 0) * 1.06;
   const at = (baht: number) => `${Math.min(100, (baht / far) * 100)}%`;

   return (
      <div className="bento-tray spend-tray">
         <div className="spend-top">
            <div className="bento-box" data-tone="nori">
               <p className="spend-top-label">
                  <AdsIcon name="spend-spent" size={36} />
                  Spent on ads
               </p>
               <p className="bento-num spend-top-big">{cash(top.spend, unit, rate)}</p>
               {rate ? <p className="spend-top-quiet">{cash(top.spend, other, rate)}</p> : null}
            </div>

            <div className="bento-box" data-tone="white">
               <p className="spend-top-label">
                  <AdsIcon name="spend-account" size={36} />
                  One new account costs
               </p>
               <p className="bento-num spend-top-big">{spanWords(top.account, unit, rate)}</p>
               <p className="bento-dim">
                  {all.account
                     ? 'Low: every new account. High: only those with our ad tag. The tag often gets lost, so the true cost is in between.'
                     : 'No new account in these days yet.'}
               </p>
            </div>

            <div className="bento-box" data-tone="white">
               <p className="spend-top-label">
                  <AdsIcon name="spend-target" size={36} />
                  One borrower who paid back costs
               </p>
               {paid ? (
                  <>
                     <p className="bento-num spend-top-big">{spanWords(top.repaid, unit, rate)}</p>
                     {target !== null && far > 0 ? (
                        <div className="spend-aim" aria-hidden>
                           <span
                              className="spend-aim-span"
                              data-open={top.repaid.high === null ? '' : undefined}
                              style={{
                                 left: at(top.repaid.low ?? 0),
                                 right: top.repaid.high === null ? 0 : `calc(100% - ${at(top.repaid.high)})`
                              }}
                           />
                           <span className="spend-aim-target" style={{ left: at(target) }} />
                        </div>
                     ) : null}
                     {all.repaid < FEW ? <span className="spend-few">Too few to trust</span> : null}
                  </>
               ) : (
                  <>
                     <p className="bento-num spend-top-big">{all.funded ? 'Nobody paid back yet' : 'No loans yet'}</p>
                     <BentoState tone="plain">
                        {all.funded
                           ? report.firstDueOn
                              ? `The first loan is due on ${dayWords(report.firstDueOn)}.`
                              : 'No loan is due yet.'
                           : top.furthest
                             ? `The furthest so far: ${top.furthest.label}.`
                             : 'Nobody made an account yet.'}
                     </BentoState>
                  </>
               )}
            </div>
         </div>

         <StatGrid className="spend-tiles spend-top-tiles">
            <Stat
               label={<IconLabel icon="spend-days">Days</IconLabel>}
               note={report.from === report.to ? undefined : `${dayWords(report.from)} to ${dayWords(report.to)}`}
            >
               {count(days)}
            </Stat>
            <Stat label="Spent a day">
               {over.length && top.spend > 0 ? cash(over.reduce((sum, day) => sum + day.spend, 0) / over.length, unit, rate) : '–'}
            </Stat>
            <Stat label="Budget a day" note={report.dailyBudget > 0 ? undefined : 'No ad is running'}>
               {report.dailyBudget > 0 ? cash(report.dailyBudget, unit, rate) : '–'}
            </Stat>
            <Stat label="Target" note="For one who paid back" tone="white">
               {targetWords}
            </Stat>
            <Stat label="Got a loan" tone="white">
               {count(all.funded)}
            </Stat>
            <Stat label="Paid back" tone="white">
               {count(all.repaid)}
            </Stat>
            <Stat
               label="Loans not due yet"
               note={report.notDueYet > 0 && report.firstDueOn ? `First due ${dayWords(report.firstDueOn)}` : undefined}
               tone="white"
            >
               {count(report.notDueYet)}
            </Stat>
         </StatGrid>
      </div>
   );
}

function IconLabel({ icon, children }: { icon: AdsIconName; children: string }) {
   return (
      <span className="spend-icon-label">
         <AdsIcon name={icon} size={28} />
         {children}
      </span>
   );
}

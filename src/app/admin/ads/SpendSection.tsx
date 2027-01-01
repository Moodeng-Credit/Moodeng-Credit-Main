'use client';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { RotateCw } from 'lucide-react';

import { AdsOffError, loadAdsReport, loadPosters, readMetaAgain } from '@/app/admin/ads/spendApi';
import { AdsBorrowers } from '@/app/admin/ads/SpendBorrowers';
import { AdsClock } from '@/app/admin/ads/SpendClock';
import { AdsIcon, type AdsIconName } from '@/app/admin/ads/SpendIcon';
import { AdsAds, AdsWho, AdsWinBack } from '@/app/admin/ads/SpendLists';
import {
   ADS_DEFAULT_RANGE,
   ADS_RANGES,
   type AdsRange,
   agoWords,
   cameWords,
   cash,
   count,
   daysBetween,
   dayWords,
   rangeDays,
   stepOne,
   wholeDays
} from '@/app/admin/ads/spendLook';
import {
   type AdsMoney,
   type AdsReport,
   type AdsScope,
   type AdsStep,
   canStillWrite,
   costOf,
   FEW,
   seenTooOften,
   startScope
} from '@/app/admin/ads/spendModel';
import AdsPath from '@/app/admin/ads/SpendPath';
import { AdsMore, AdsPlan } from '@/app/admin/ads/SpendPlan';
import { AdsPoster } from '@/app/admin/ads/SpendPoster';
import { BentoState } from '@/app/admin/bento/Bento';
import { BentoFold } from '@/app/admin/bento/BentoPage';
import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/spend.css';
import { RangeSwitch } from '@/app/admin/charts/chartKit';
import { PageIcon } from '@/app/admin/PageIcon';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';

// Money → Facebook ads (/admin/ads): what the ads cost, and what one person costs at every step, from the ad to the
// loan that is paid back: everything spent, divided by the people who got there. The numbers are the saved ones;
// "Look again" asks Meta for new ones. A read that failed says so and keeps the old numbers; it never shows zero.

// The only part that needs the chart library, fetched when the page has numbers to draw.
const AdsDaysChart = lazy(() => import('@/app/admin/ads/SpendDaysChart'));

const UNITS = [
   { id: 'usd', label: '$' },
   { id: 'thb', label: '฿' }
] as const;
const SCOPES = [
   { id: 'facebook', label: 'From Facebook' },
   { id: 'all', label: 'Everyone' },
   { id: 'tagged', label: 'Our ad tag' }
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
   const [posters, setPosters] = useState<Record<string, string>>({});
   const [busy, setBusy] = useState(false);
   const [loading, setLoading] = useState(!preview);
   const [now, setNow] = useState(preview?.now ?? Date.now());
   const [range, setRange] = useState<AdsRange>(ADS_DEFAULT_RANGE);
   const [unit, setUnit] = useState<AdsMoney>('usd');
   const [picked, setPicked] = useState<AdsScope | null>(null);
   const scope = picked ?? (report ? startScope(report) : 'facebook');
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

   // The pictures come after the numbers, and never hold them up.
   const paths = report?.ads.flatMap((ad) => (ad.poster ? [ad.poster] : [])).join('\n') ?? '';
   useEffect(() => {
      if (preview || !paths) return;
      let live = true;
      loadPosters(paths.split('\n'))
         .then((got) => {
            if (live) setPosters(got);
         })
         .catch((err: unknown) => console.error('Facebook ads: the posters could not be opened', err));
      return () => {
         live = false;
      };
   }, [preview, paths]);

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
            {report && !report.thbPerUsd ? null : <RangeSwitch label="Money in" onChange={setUnit} options={UNITS} value={unit} />}
            <RangeSwitch label="Who counts as a new account" onChange={setPicked} options={SCOPES} value={scope} />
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
               <Top now={now} posters={posters} report={report} scope={scope} unit={money} />
               <AdsBorrowers report={report} />
               <AdsPlan report={report} scope={scope} unit={money} />
               <AdsPath report={report} scope={scope} unit={money} />
               <AdsClock report={report} scope={scope} />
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
               <AdsAds posters={posters} report={report} unit={money} />
               <div className="bento-tray spend-tray spend-folds">
                  <BentoFold art="people" hint="Age, place, phone" title="Who the ads reach">
                     <AdsWho report={report} scope={scope} unit={money} />
                  </BentoFold>
                  <BentoFold
                     art="chat"
                     hint={canStillWrite(report) ? `${count(canStillWrite(report))} we can still write to` : 'Nobody to write to'}
                     title="Who to win back"
                  >
                     <AdsWinBack report={report} />
                  </BentoFold>
                  <BentoFold
                     art="bulb"
                     hint={seenTooOften(report) ? 'Time for a new ad' : 'How fast people go, what we lent'}
                     title="Good to know"
                  >
                     <AdsMore report={report} unit={money} />
                  </BentoFold>
               </div>
            </div>
         ) : null}
      </section>
   );
}

/** On top: what we spent, and what that comes to for one person who got a loan (the main question), an interview, a new account. */
const TOP_STEPS: ReadonlyArray<{ key: AdsStep; label: string; icon: AdsIconName; many: string }> = [
   { key: 'funded', label: 'One person funded', icon: 'spend-loan', many: 'people funded' },
   { key: 'interview', label: 'One interview', icon: 'spend-interview', many: 'interviews' },
   { key: 'account', label: 'One person who came in', icon: 'spend-account', many: 'new accounts' }
];

type TopProps = { now: number; posters: Record<string, string>; report: AdsReport; scope: AdsScope; unit: AdsMoney };

function Top({ now, posters, report, scope, unit }: TopProps) {
   const rate = report.thbPerUsd;
   const spent = report.meta.spend;
   const other: AdsMoney = unit === 'usd' ? 'thb' : 'usd';
   const days = daysBetween(report.from, report.to);
   const over = wholeDays(report.days, now);
   const target = rate ? report.targetUsd * rate : null;
   const targetWords = target === null ? `$${report.targetUsd.toFixed(2)}` : cash(target, unit, rate);
   const counted = report.people[scope];
   const running = report.ads.filter((ad) => ad.status === 'ACTIVE').slice(0, 3);

   return (
      <div className="bento-tray spend-tray">
         <div className="spend-top">
            <div className="bento-box" data-tone="nori">
               <p className="spend-top-label">
                  <AdsIcon name="spend-spent" size={36} />
                  Spent on ads
               </p>
               <p className="bento-num spend-top-big">{cash(spent, unit, rate)}</p>
               {rate ? <p className="spend-top-quiet">{cash(spent, other, rate)}</p> : null}
            </div>
            {TOP_STEPS.map((step) => {
               const people = report.people[scope][step.key];
               return (
                  <div key={step.key} className="bento-box" data-tone={step.key === 'funded' ? 'butter' : 'white'}>
                     <p className="spend-top-label">
                        <AdsIcon name={step.icon} size={36} />
                        {step.label}
                     </p>
                     <p className="bento-num spend-top-big">{people ? cash(costOf(report, scope, step.key), unit, rate) : 'Nobody yet'}</p>
                     {people ? (
                        <p className="spend-top-sum">
                           {cash(spent, unit, rate)} ÷ {count(people)} {people === 1 ? stepOne(step.key) : step.many}
                        </p>
                     ) : null}
                     {people > 0 && people < FEW ? <span className="spend-few">Too few to trust</span> : null}
                     {step.key === 'funded' && report.people.all.funded ? <p className="spend-top-from">{cameWords(report)}</p> : null}
                  </div>
               );
            })}
         </div>

         {running.length ? (
            <div className="spend-running">
               <p className="spend-running-label">{running.length === 1 ? 'The ad running now' : 'The ads running now'}</p>
               {running.map((ad) => (
                  <AdsPoster key={ad.id} ad={ad} picture={(ad.poster && posters[ad.poster]) || null} />
               ))}
            </div>
         ) : null}

         <StatGrid className="spend-tiles spend-top-tiles">
            <Stat
               label={<IconLabel icon="spend-days">Days</IconLabel>}
               note={report.from === report.to ? undefined : `${dayWords(report.from)} to ${dayWords(report.to)}`}
            >
               {count(days)}
            </Stat>
            <Stat label="Spent a day">
               {over.length && spent > 0 ? cash(over.reduce((sum, day) => sum + day.spend, 0) / over.length, unit, rate) : '–'}
            </Stat>
            <Stat label="Budget a day" note={report.dailyBudget > 0 ? undefined : 'No ad is running'}>
               {report.dailyBudget > 0 ? cash(report.dailyBudget, unit, rate) : '–'}
            </Stat>
            <Stat
               label="One who paid back"
               note={
                  counted.repaid
                     ? counted.repaid < FEW
                        ? 'Too few to trust'
                        : undefined
                     : report.firstDueOn
                       ? `First loan due ${dayWords(report.firstDueOn)}`
                       : undefined
               }
               tone="white"
            >
               {counted.repaid ? cash(costOf(report, scope, 'repaid'), unit, rate) : 'Nobody yet'}
            </Stat>
            <Stat label="Target" note="For one who paid back" tone="white">
               {targetWords}
            </Stat>
            <Stat label="Loans not due yet" tone="white">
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

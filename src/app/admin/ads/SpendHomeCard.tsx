'use client';

import { useEffect, useState } from 'react';

import { ArrowRight } from 'lucide-react';

import { AdsOffError, loadAdsReport } from '@/app/admin/ads/spendApi';
import { AdsIcon, type AdsIconName } from '@/app/admin/ads/SpendIcon';
import { ADS_DEFAULT_RANGE, ADS_RANGES, agoWords, cash, count, daysWords, rangeDays } from '@/app/admin/ads/spendLook';
import { type AdsReport, costOf, FEW, startScope } from '@/app/admin/ads/spendModel';
import { BentoState } from '@/app/admin/bento/Bento';
import '@/app/admin/bento/home.css';
import '@/app/admin/bento/requests.css';
import '@/app/admin/bento/spend.css';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';

// Admin → Home: the Facebook ads in three numbers, from the same sums and the same days as the page itself
// (spendLook.ts), so both always agree. A read that failed says so; it never shows $0.

type Props = {
   onOpen: () => void;
   /** For tests and the look check: skip the database. report = null: the database does not have the report yet. */
   preview?: { report: AdsReport | null; now: number };
};

const DAYS = `Last ${ADS_RANGES.find((r) => r.id === ADS_DEFAULT_RANGE)!.label}`;

export default function AdsHomeCard({ onOpen, preview }: Props) {
   const [report, setReport] = useState<AdsReport | null>(preview?.report ?? null);
   const [state, setState] = useState<'loading' | 'ready' | 'off' | 'failed'>(preview ? (preview.report ? 'ready' : 'off') : 'loading');
   const [now, setNow] = useState(preview?.now ?? Date.now());

   useEffect(() => {
      if (preview) return;
      let live = true;
      const want = rangeDays(ADS_DEFAULT_RANGE, Date.now());
      loadAdsReport(want.from, want.to)
         .then((got) => {
            if (!live) return;
            setReport(got);
            setNow(Date.now());
            setState('ready');
         })
         .catch((err: unknown) => {
            if (live) setState(err instanceof AdsOffError ? 'off' : 'failed');
         });
      return () => {
         live = false;
      };
   }, [preview]);

   // Not switched on yet: nothing to say on Home.
   if (state === 'off') return null;

   // The same people as the page starts with.
   const scope = report ? startScope(report) : 'facebook';
   const people = report?.people[scope];
   const spent = report?.meta.spend ?? 0;
   const rate = report?.thbPerUsd ?? null;
   const unit = rate ? 'usd' : 'thb';
   const read = report?.readAt ? agoWords(report.readAt, now) : null;
   return (
      <section className="home-card spend-home" aria-labelledby="spend-home-title" data-testid="spend-home">
         <div className="home-head">
            <div>
               <h3 id="spend-home-title">Facebook ads</h3>
               <p className="home-sub">{report ? `${DAYS}: ${daysWords(report)}` : DAYS}</p>
            </div>
            <button type="button" className="bento-btn" onClick={onOpen}>
               Open Facebook ads
               <ArrowRight aria-hidden className="size-[18px]" strokeWidth={2.6} />
            </button>
         </div>

         {state === 'loading' ? (
            <div aria-busy="true" aria-label="Loading the numbers" className="spend-home-nums">
               {[0, 1, 2].map((i) => (
                  <span key={i} className="bento-wait h-[84px]" />
               ))}
            </div>
         ) : null}
         {state === 'failed' ? (
            <p role="alert" className="home-say" data-tone="bad">
               Couldn’t load the ad numbers. Nothing is shown, so nothing here is wrong.
            </p>
         ) : null}

         {report && people ? (
            <>
               <StatGrid className="spend-tiles spend-home-nums">
                  <Stat
                     big
                     label={<IconLabel icon="spend-spent">Spent</IconLabel>}
                     note={rate ? cash(spent, 'thb', rate) : undefined}
                     tone="nori"
                  >
                     {cash(spent, unit, rate)}
                  </Stat>
                  <Stat
                     big
                     label={<IconLabel icon="spend-account">One person who came in</IconLabel>}
                     note={
                        people.account
                           ? `${cash(spent, unit, rate)} ÷ ${count(people.account)} ${scope === 'facebook' ? 'who came from Facebook' : 'new accounts'}`
                           : 'No new account yet'
                     }
                  >
                     {cash(costOf(report, scope, 'account'), unit, rate)}
                  </Stat>
                  <Stat
                     big
                     label={<IconLabel icon="spend-loan">One person funded</IconLabel>}
                     note={
                        people.funded
                           ? `${cash(spent, unit, rate)} ÷ ${count(people.funded)}${people.funded < FEW ? '. Too few to trust' : ''}`
                           : undefined
                     }
                  >
                     {people.funded ? cash(costOf(report, scope, 'funded'), unit, rate) : 'Nobody yet'}
                  </Stat>
               </StatGrid>
               {report.readError ? (
                  <p role="alert" className="home-say" data-tone="bad">
                     <BentoState tone="bad">Meta could not be read{read ? `, so these numbers are from ${read}` : ''}.</BentoState>
                  </p>
               ) : (
                  <p className="home-dim spend-home-foot">{read ? `Meta read ${read}.` : 'Meta not read yet.'}</p>
               )}
            </>
         ) : null}
      </section>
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

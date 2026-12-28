'use client';

import { useId, useState } from 'react';

import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

import { AdsIcon, type AdsIconName } from '@/app/admin/ads/SpendIcon';
import { cash, count } from '@/app/admin/ads/spendLook';
import {
   ADS_STEPS,
   type AdsAd,
   type AdsMoney,
   type AdsReport,
   type AdsScope,
   type AdsSlice,
   type AdsSliceKind,
   type AdsStep,
   FEW,
   share,
   sliceCost
} from '@/app/admin/ads/spendModel';
import { AdsPoster } from '@/app/admin/ads/SpendPoster';
import { BentoState } from '@/app/admin/bento/Bento';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';

// The lists under the path on the Facebook ads page: who the ads reach, which ad, and who to win back.
// One figure per small box (scorecard/StatTiles), never a run of numbers in a sentence.

type Shared = { report: AdsReport; scope: AdsScope; unit: AdsMoney };

const KINDS: ReadonlyArray<{ id: AdsSliceKind; label: string; icon: AdsIconName }> = [
   { id: 'age', label: 'Age', icon: 'spend-age' },
   { id: 'gender', label: 'Gender', icon: 'spend-gender' },
   { id: 'place', label: 'Place', icon: 'spend-place' },
   { id: 'phone', label: 'Phone', icon: 'spend-phone' },
   { id: 'where_shown', label: 'Where the ad was shown', icon: 'spend-where' }
];
/** A long list (places) opens with at most this many groups. */
const FIRST = 6;
/** A group with less of the spend than this and almost nobody of ours waits behind "Show all". */
const SMALL = 0.03;
const per = (spend: number, n: number | null) => (n !== null && n > 0 && spend > 0 ? spend / n : null);
const stepOf = (key: AdsStep) => ADS_STEPS.find((s) => s.key === key)!;

export function AdsWho({ report, scope, unit }: Shared) {
   const [kind, setKind] = useState<AdsSliceKind>('age');
   const [step, setStep] = useState<AdsStep>('account');
   const [all, setAll] = useState(false);
   const pickId = useId();
   const rate = report.thbPerUsd;
   const list = [...report.slices[kind]].sort((a, b) => (b.meta?.spend ?? -1) - (a.meta?.spend ?? -1));
   const total = list.reduce((sum, slice) => sum + (slice.meta?.spend ?? 0), 0);
   const matters = (slice: AdsSlice) =>
      (slice.meta && total > 0 && slice.meta.spend / total >= SMALL) || (slice.people?.all.account ?? 0) >= FEW;
   const first = list.filter(matters).slice(0, FIRST);
   const shown = all || first.length === list.length ? list : first;
   // "Where the ad was shown" has no people of ours: Meta's own numbers stand in.
   const ours = list.some((slice) => slice.people);

   return (
      <div className="bento-tray spend-tray" role="group" aria-labelledby="spend-who-title">
         <div className="spend-head">
            <h2 id="spend-who-title">Who the ads reach</h2>
         </div>
         <div className="spend-who-bar">
            <div className="spend-chips" role="group" aria-label="Group people by">
               {KINDS.map((k) => (
                  <button
                     key={k.id}
                     type="button"
                     className="bento-chip"
                     aria-pressed={k.id === kind}
                     onClick={() => {
                        setKind(k.id);
                        setAll(false);
                     }}
                  >
                     <AdsIcon name={k.icon} size={28} />
                     {k.label}
                  </button>
               ))}
            </div>
            {ours ? (
               <label className="spend-pick" htmlFor={pickId}>
                  Show the cost at
                  <select id={pickId} className="bento-field" value={step} onChange={(event) => setStep(event.target.value as AdsStep)}>
                     {ADS_STEPS.map((s) => (
                        <option key={s.key} value={s.key}>
                           {s.label}
                        </option>
                     ))}
                  </select>
               </label>
            ) : null}
         </div>

         {kind === 'age' || kind === 'gender' ? (
            <p className="spend-say">
               This is for learning which ad speaks to whom. It is not for keeping an age or a gender out of loan ads.
            </p>
         ) : null}
         {list.length && !ours ? (
            <p className="spend-say">Our own steps are not known by where the ad was shown. These are Meta’s numbers.</p>
         ) : null}

         {list.length ? (
            <>
               <ul className="spend-rows">
                  {shown.map((slice) => {
                     const p = slice.people?.[scope] ?? null;
                     const n = p ? p[step] : null;
                     const cost = ours ? sliceCost(slice, scope, step) : slice.meta ? per(slice.meta.spend, slice.meta.signups) : null;
                     const few = ours && cost !== null && n !== null && n < FEW;
                     const part = slice.meta && total > 0 ? slice.meta.spend / total : null;
                     return (
                        <li key={slice.key} className="spend-row spend-who-row">
                           <div className="spend-row-name">
                              <b>{slice.label}</b>
                              {slice.late > 0 && scope === 'all' ? <BentoState tone="warn">{count(slice.late)} late now</BentoState> : null}
                              {part !== null ? (
                                 <span className="spend-meter" aria-hidden>
                                    <span style={{ width: `${Math.max(2, part * 100)}%` }} />
                                 </span>
                              ) : null}
                           </div>
                           <StatGrid className="spend-tiles spend-row-main">
                              <Stat label="Spent" aside={part !== null && part >= 0.01 ? share(part) : undefined} tone="white">
                                 {slice.meta ? cash(slice.meta.spend, unit, rate) : '–'}
                              </Stat>
                              <Stat
                                 label={ours ? 'One costs' : 'One sign-up'}
                                 note={few ? <span className="spend-few">Too few to trust</span> : undefined}
                                 tone="white"
                              >
                                 {cash(cost, unit, rate)}
                              </Stat>
                           </StatGrid>
                           <StatGrid className="spend-tiles spend-row-far" four>
                              {p ? (
                                 <>
                                    <Stat label="Accounts" small>
                                       {count(p.account)}
                                    </Stat>
                                    <Stat label="Finished" small>
                                       {count(p.finished)}
                                    </Stat>
                                    <Stat label="Loans" small>
                                       {count(p.funded)}
                                    </Stat>
                                    <Stat label="Paid back" small>
                                       {count(p.repaid)}
                                    </Stat>
                                 </>
                              ) : (
                                 <>
                                    <Stat label="Shown" small>
                                       {slice.meta ? count(slice.meta.shown) : '–'}
                                    </Stat>
                                    <Stat label="Clicks" small>
                                       {slice.meta ? count(slice.meta.clicks) : '–'}
                                    </Stat>
                                    <Stat label="Opened" small>
                                       {slice.meta?.opened != null ? count(slice.meta.opened) : '–'}
                                    </Stat>
                                    <Stat label="Sign-ups" small>
                                       {slice.meta?.signups != null ? count(slice.meta.signups) : '–'}
                                    </Stat>
                                 </>
                              )}
                           </StatGrid>
                        </li>
                     );
                  })}
               </ul>
               {shown.length < list.length || all ? (
                  <button type="button" className="bento-link spend-more" aria-expanded={all} onClick={() => setAll((was) => !was)}>
                     {all ? 'Show fewer' : `Show all ${list.length} groups`}
                  </button>
               ) : null}
               <p className="spend-foot bento-dim">
                  {ours ? 'The bar is the group’s part of the spend. ' : ''}A “–” means the number is not known. It is not zero.
               </p>
            </>
         ) : (
            <p className="spend-empty">No groups to show for these days yet.</p>
         )}
      </div>
   );
}

function adState(status: string): { tone: 'good' | 'plain'; words: string } {
   const s = status.toUpperCase();
   if (s === 'ACTIVE') return { tone: 'good', words: 'Running' };
   if (s === 'PAUSED' || s.endsWith('_PAUSED')) return { tone: 'plain', words: 'Paused' };
   const words = status.replace(/_/g, ' ').toLowerCase();
   return { tone: 'plain', words: words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Not known' };
}

export function AdsAds({ report, unit, posters }: Omit<Shared, 'scope'> & { posters: Record<string, string> }) {
   const rate = report.thbPerUsd;
   const ads = [...report.ads].sort((a, b) => b.spend - a.spend);
   const line = (ad: AdsAd) => {
      const state = adState(ad.status);
      return (
         <li key={ad.id} className="spend-row spend-item-row">
            <div className="spend-row-name">
               <AdsPoster ad={ad} picture={(ad.poster && posters[ad.poster]) || null} />
               <span>{ad.campaign}</span>
               <BentoState tone={state.tone}>{state.words}</BentoState>
            </div>
            <StatGrid className="spend-tiles spend-row-five">
               <Stat label="Spent" tone="white">
                  {cash(ad.spend, unit, rate)}
               </Stat>
               <Stat label="Clicks" tone="white">
                  {count(ad.clicks)}
               </Stat>
               <Stat label="One click" tone="white">
                  {cash(per(ad.spend, ad.clicks), unit, rate)}
               </Stat>
               <Stat label="Sign-ups" tone="white">
                  {count(ad.signups)}
               </Stat>
               <Stat label="One sign-up" tone="white">
                  {cash(per(ad.spend, ad.signups), unit, rate)}
               </Stat>
            </StatGrid>
         </li>
      );
   };
   return (
      <div className="bento-tray spend-tray" role="group" aria-labelledby="spend-items-title">
         <div className="spend-head">
            <h2 id="spend-items-title">
               <AdsIcon name="spend-item" size={36} />
               Which ad
            </h2>
            <p className="bento-dim">Clicks and sign-ups as Meta counts them. Our own steps are not known for each ad.</p>
         </div>
         {ads.length ? <ul className="spend-rows">{ads.map(line)}</ul> : <p className="spend-empty">No ad ran in these days.</p>}
      </div>
   );
}

export function AdsWinBack({ report, scope }: Omit<Shared, 'unit'>) {
   const rows = report.stopped.filter((row) => stepOf(row.step).stopped);
   const total = rows.reduce((sum, row) => sum + row.people[scope], 0);
   const reach = rows.reduce((sum, row) => sum + row.reachable, 0);
   return (
      <div className="bento-tray spend-tray" role="group" aria-labelledby="spend-back-title">
         <div className="spend-head spend-head-split">
            <h2 id="spend-back-title">
               <AdsIcon name="spend-back" size={36} />
               Who to win back
            </h2>
            <Link className="bento-btn" data-kind="ink" to="/admin/stuck">
               Open Stuck people
               <ArrowRight aria-hidden className="size-[18px]" strokeWidth={2.6} />
            </Link>
         </div>
         <StatGrid className="spend-tiles spend-back-top">
            <Stat label="Stopped on the way" big>
               {total ? count(total) : 'Nobody'}
            </Stat>
            <Stat label="We can still write to" big note="On Messenger" tone={reach ? 'butter' : 'rice'}>
               {reach ? count(reach) : 'Nobody'}
            </Stat>
            <Stat label="We said no to" big note="Not in the list below" tone="white">
               {count(report.saidNo[scope])}
            </Stat>
         </StatGrid>
         {rows.length ? (
            <ul className="spend-rows">
               {rows.map((row) => (
                  <li key={row.step} className="spend-row spend-back-row">
                     <div className="spend-row-name">
                        <b>{stepOf(row.step).stopped}</b>
                     </div>
                     <StatGrid className="spend-tiles">
                        <Stat label="People" tone="white">
                           {row.people[scope] ? count(row.people[scope]) : 'Nobody'}
                        </Stat>
                        <Stat
                           label="Can write to"
                           note={row.reachable ? undefined : row.step === 'account' ? 'No Messenger yet' : undefined}
                           tone="white"
                        >
                           {row.reachable ? count(row.reachable) : 'Nobody'}
                        </Stat>
                     </StatGrid>
                  </li>
               ))}
            </ul>
         ) : null}
         {scope !== 'all' ? (
            <p className="spend-foot bento-dim">
               People: only {scope === 'tagged' ? 'accounts with our ad tag' : 'those who came from Facebook'}. “Can write to” counts every
               new account.
            </p>
         ) : null}
      </div>
   );
}

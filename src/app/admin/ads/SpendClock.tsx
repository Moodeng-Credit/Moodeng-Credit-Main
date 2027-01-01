'use client';

import { useState } from 'react';

import {
   clockBest,
   clockCompare,
   type ClockDays,
   type ClockHour,
   clockHours,
   type ClockPart,
   clockParts,
   hourWords
} from '@/app/admin/ads/spendClockModel';
import { count, dayWords, people } from '@/app/admin/ads/spendLook';
import { type AdsReport, type AdsScope, FEW, share } from '@/app/admin/ads/spendModel';
import { BentoFold } from '@/app/admin/bento/BentoPage';
import { RangeSwitch } from '@/app/admin/charts/chartKit';

// Facebook ads, by the time of day (George 2027-01-01): people who first open our site in the evening get our yes more
// often. And since a mark (the ads start at another hour): is it better than before?

type Side = 'all' | 'since' | 'before';

export function AdsClock({ report, scope }: { report: AdsReport; scope: AdsScope }) {
   const [side, setSide] = useState<Side>('all');
   const mark = report.clockMarks?.at(-1) ?? null;
   const sides = mark ? clockCompare(report, scope, mark) : null;
   const split =
      mark !== null &&
      sides !== null &&
      mark.day >= report.from.slice(0, 10) &&
      mark.day <= report.to.slice(0, 10) &&
      sides.since.people > 0 &&
      sides.before.people > 0;
   const days: ClockDays = !split || side === 'all' ? 'all' : side === 'since' ? { since: mark.day } : { before: mark.day };
   const parts = clockParts(report, scope, days);
   const best = clockBest(parts);
   const hours = clockHours(report, scope, days);
   const busiest = hours.reduce((most, hour) => (hour.people > most.people ? hour : most));

   return (
      <div className="bento-tray spend-tray" role="group" aria-labelledby="spend-clock-title">
         <div className="spend-head">
            <h2 id="spend-clock-title">Time of day</h2>
            <p className="bento-dim">The hour they first opened our site, Philippine time, and how far those people got.</p>
            {mark && !split ? (
               <p className="bento-dim">
                  {mark.words}, since {dayWords(mark.day)}.
               </p>
            ) : null}
         </div>

         {split ? (
            <>
               <div className="spend-clock-days">
                  <RangeSwitch<Side>
                     label="Which days"
                     onChange={setSide}
                     options={[
                        { id: 'all', label: 'All these days' },
                        { id: 'since', label: `Since ${dayWords(mark.day)}` },
                        { id: 'before', label: `Before ${dayWords(mark.day)}` }
                     ]}
                     value={side}
                  />
               </div>
               <p className="spend-say">
                  {mark.words}, since {dayWords(mark.day)}. Since then {count(sides.since.yes)} of {people(sides.since.people)} got our yes
                  {shareWords(sides.since)}; before, {count(sides.before.yes)} of {count(sides.before.people)}
                  {shareWords(sides.before)}. New people have had less time to get our yes, so the newest days look weaker at first.
                  {sides.since.people < FEW || sides.before.people < FEW ? (
                     <>
                        {' '}
                        <span className="spend-few">Too few to trust</span>
                     </>
                  ) : null}
               </p>
            </>
         ) : null}

         {busiest.people ? (
            <>
               <ul className="spend-rows">
                  {parts.map((part) => (
                     <PartRow key={part.label} best={part === best} part={part} />
                  ))}
               </ul>
               <div className="spend-clock-fold">
                  <BentoFold art="clock" hint={`Busiest at ${hourWords(busiest.hour)}`} title="Hour by hour">
                     <Hours busiest={busiest} hours={hours} />
                  </BentoFold>
               </div>
            </>
         ) : (
            <p className="spend-empty">Nobody in these days yet.</p>
         )}
      </div>
   );
}

/** " (25%)". Nothing for a handful of people: a share of them says nothing. */
const shareWords = ({ people: all, yes }: Pick<ClockHour, 'people' | 'yes'>): string => (all < FEW ? '' : ` (${share(yes / all)})`);

function PartRow({ part, best }: { part: ClockPart; best: boolean }) {
   const few = part.people < FEW;
   const more = [
      [part.finished, 'finished sign-up'],
      [part.funded, 'got a loan'],
      [part.repaid, 'paid back'],
      [part.saidNo, 'got our no']
   ].filter(([n]) => n);
   return (
      <li className="spend-row spend-clock-row">
         <div className="spend-row-name">
            <b>{part.label}</b>
            {best ? <strong className="spend-clock-best">Best share so far</strong> : null}
         </div>
         {part.people ? (
            <>
               <p className="spend-clock-people">{people(part.people)}</p>
               <div className="spend-clock-yes">
                  <p>
                     {part.yes ? count(part.yes) : 'Nobody'} got our yes{part.yes ? shareWords(part) : null}
                  </p>
                  {few ? (
                     <span className="spend-few">Too few to trust</span>
                  ) : (
                     <span className="spend-meter" aria-hidden>
                        <span style={{ width: part.yes ? `${Math.max(2, part.yesShare! * 100)}%` : 0 }} />
                     </span>
                  )}
               </div>
               {more.length ? (
                  <p className="spend-clock-more">
                     {more.map(([n, words], i) => (
                        <span key={words}>
                           {count(Number(n))} {words}
                           {i < more.length - 1 ? ' · ' : null}
                        </span>
                     ))}
                  </p>
               ) : null}
            </>
         ) : (
            <p className="spend-clock-people bento-dim">Nobody</p>
         )}
      </li>
   );
}

/** One bar an hour. The words of each bar are in the list itself, so a screen reader hears every number once. */
function Hours({ hours, busiest }: { hours: ClockHour[]; busiest: ClockHour }) {
   return (
      <>
         <ol className="spend-clock-strip" aria-label="People by the hour">
            {hours.map((hour) => {
               const words = `${hourWords(hour.hour)}: ${people(hour.people)}, ${count(hour.yes)} got our yes`;
               return (
                  <li key={hour.hour}>
                     <span className="sr-only">{words}</span>
                     <span className="spend-clock-col" aria-hidden title={words}>
                        {hour.people ? (
                           <span className="spend-clock-bar" style={{ height: `${(hour.people / busiest.people) * 100}%` }}>
                              <span style={{ height: `${(hour.yes / hour.people) * 100}%` }} />
                           </span>
                        ) : null}
                     </span>
                  </li>
               );
            })}
         </ol>
         <div className="spend-clock-axis" aria-hidden>
            {[0, 6, 12, 18, 24].map((hour) => (
               <span key={hour}>{hourWords(hour)}</span>
            ))}
         </div>
         <p className="spend-foot bento-dim">
            Busiest at {hourWords(busiest.hour)}: {people(busiest.people)}. The dark part of a bar got our yes.
         </p>
      </>
   );
}

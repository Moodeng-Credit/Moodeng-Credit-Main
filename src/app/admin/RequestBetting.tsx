'use client';

import { useEffect, useState } from 'react';

import { BentoState } from '@/app/admin/bento/Bento';
import { type Betting, loadBetting } from '@/app/admin/bettingFacts';
import PersonLink, { type PersonLinkTrail } from '@/app/admin/trail/PersonLink';

import { whoseLines } from '../../../supabase/functions/_shared/betWhose';

// Why this request waits: how much went to betting, on which days, in which papers, and whose it looks like. The Telegram post
// links here (George, 2027-01-01), so everything the decision needs is on this one screen. It decides nothing itself.

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** "Dec 12": a calendar date, never moved by a time zone. */
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const sentOn = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function Summary({ b }: { b: Betting }) {
   const byDay = b.days.length > 0 && b.daySum >= b.biggest;
   const top = byDay ? b.daySum : b.biggest;
   const span = b.days.length ? `${day(b.days[0].d)}${b.days.length > 1 ? ` to ${day(b.days[b.days.length - 1].d)}` : ''}` : '';
   if (!top)
      return (
         <p>
            <BentoState tone="warn">Betting is in their history, but nobody could read how much. Open the papers and look.</BentoState>
         </p>
      );
   const big = b.biggest >= b.limit;
   return (
      <>
         <p className="bento-bet-sum">
            <span className="bento-num">{peso(top)}</span>
            <span>
               {byDay
                  ? `on ${count(b.days.length, 'day')}, ${span}`
                  : `in the paper that shows the most${b.days.length ? `. ${peso(b.daySum)} of it is on days we could read` : ''}`}
            </span>
         </p>
         <ul className="bento-bet-says">
            <li>
               <BentoState tone={big ? 'bad' : 'warn'}>
                  {b.papers.length > 1 ? 'Most in one paper: ' : 'Our line: '}
                  {b.papers.length > 1 ? `${peso(b.biggest)}, ` : ''}
                  {big ? `${peso(b.limit)} or more is a lot` : `under ${peso(b.limit)} is a little`}
               </BentoState>
            </li>
            {!big && top >= b.limit ? (
               <li>
                  <BentoState tone="warn">All their papers together are over {peso(b.limit)}</BentoState>
               </li>
            ) : null}
            {byDay && b.undated > 0 ? (
               <li>
                  <BentoState tone="plain">Up to {peso(b.undated)} more has no day on it</BentoState>
               </li>
            ) : null}
            {b.open > 0 ? (
               <li>
                  <BentoState tone="warn">{count(b.open, 'bet')} with an amount nobody could read</BentoState>
               </li>
            ) : null}
            {b.repaid > 0 ? (
               <li>
                  <BentoState tone="good">Paid us back {b.repaid === 1 ? 'once' : `${b.repaid} times`}, so nothing is stopped by itself</BentoState>
               </li>
            ) : null}
         </ul>
      </>
   );
}

function Whose({ b }: { b: Betting }) {
   if (!b.whose) return <p className="bento-dim">Nobody has looked at whose betting it is yet.</p>;
   const [title, said, money] = whoseLines(b.whose.whose, b.whose.facts, true).map((l) => l.replace(/^🎲 Whose betting: /, ''));
   return (
      <>
         <p className="font-semibold first-letter:uppercase">{title}</p>
         <p>{said}</p>
         <p>{money}</p>
      </>
   );
}

type Props = { userId: string; name: string; trail?: PersonLinkTrail };

export default function RequestBetting({ userId, name, trail }: Props) {
   const [b, setB] = useState<Betting | null | undefined>(undefined);
   const [turn, setTurn] = useState(0);
   useEffect(() => {
      let live = true;
      setB(undefined);
      loadBetting(userId).then(
         (x) => live && setB(x),
         () => live && setB(null)
      );
      return () => {
         live = false;
      };
   }, [userId, turn]);
   const to = { trail, userId };
   return (
      <section aria-labelledby="request-betting" className="bento-box bento-bet" data-tone="white" data-testid="request-betting">
         <h2 id="request-betting">Betting: why this waits for you</h2>
         {b === undefined ? (
            <p className="bento-dim" role="status">
               Loading what {name} sent
            </p>
         ) : b === null ? (
            <div>
               <p role="alert">
                  <BentoState tone="bad">Could not load the betting</BentoState>
               </p>
               <button type="button" className="bento-link" onClick={() => setTurn((t) => t + 1)}>
                  Try again
               </button>
            </div>
         ) : !b.papers.length ? (
            <p>
               <BentoState tone="plain">No paper shows betting any more. Somebody may have approved it since.</BentoState>
            </p>
         ) : (
            <div className="bento-bet-parts">
               <div>
                  <Summary b={b} />
               </div>
               {b.days.length ? (
                  <div>
                     <h3>Day by day</h3>
                     <ol className="bento-bet-days">
                        {b.days.map((x) => (
                           <li key={x.d}>
                              <span>{day(x.d)}</span>
                              <b>{peso(x.php)}</b>
                           </li>
                        ))}
                     </ol>
                     {b.papers.length > 1 ? <p className="bento-dim">A day that is in two papers counts once.</p> : null}
                  </div>
               ) : null}
               <div>
                  <h3>In which papers</h3>
                  <ul className="bento-bet-papers">
                     {b.papers.map((p) => (
                        <li key={p.key}>
                           <span>
                              {p.label}, sent {sentOn(p.at)}
                           </span>
                           <b>{p.php ? peso(p.php) : 'Not read'}</b>
                        </li>
                     ))}
                  </ul>
                  {b.names.length ? <p className="bento-dim">Names: {b.names.slice(0, 6).join(', ')}</p> : null}
                  <PersonLink {...to} className="bento-link" part="files">
                     Open their papers
                  </PersonLink>
               </div>
               <div>
                  <h3>Whose betting is it?</h3>
                  <Whose b={b} />
                  <PersonLink {...to} className="bento-link" part="evidence-card">
                     See everything that backs it
                  </PersonLink>
               </div>
            </div>
         )}
      </section>
   );
}

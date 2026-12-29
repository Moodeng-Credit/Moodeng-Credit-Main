import type { ReactNode } from 'react';

import { Stat, StatGrid, TileBox } from '@/app/admin/scorecard/StatTiles';

import {
   type BetFacts,
   type FactId,
   factLines,
   partnerNote,
   type Whose,
   whoseLines
} from '../../../../supabase/functions/_shared/betWhose';

/** The start of a line (whoseLines) that the title of its box says already. */
const SAID = 'They said: ';
const AGAINST = 'Against that: ';
const CLASH = '⚠️ Does not fit: ';
const NEXT = '👉 To settle it: ';
const HEAD = '🎲 Whose betting: ';

type Parts = { head: string[]; said: string[]; money: string[]; clash: string[]; next: string[]; rest: string[] };
/** The lines sorted into the boxes. A line that fits none stays a line of its own, so nothing is ever left out. Pure. */
function whoseParts(whose: Whose, facts: BetFacts): Parts {
   const parts: Parts = { head: [], said: [], money: [], clash: [], next: [], rest: [] };
   whoseLines(whose, facts).forEach((l, i) => {
      if (l.startsWith(HEAD)) parts.head.push(l.slice(HEAD.length));
      else if (l.startsWith(SAID)) parts.said.push(l.slice(SAID.length));
      // The second line is always about their words: this one says there are none.
      else if (i === 1) parts.said.push(l);
      else if (l.startsWith(CLASH)) parts.clash.push(l.slice(CLASH.length));
      else if (l.startsWith(NEXT)) parts.next.push(l.slice(NEXT.length));
      else if (i === 2 || l.startsWith(AGAINST) || l === partnerNote(facts)) parts.money.push(l);
      else parts.rest.push(l);
   });
   return parts;
}

/** "The money looks like …: fact; fact; fact." → the sentence, and its facts on lines of their own without those `shown`. */
function MoneyLine({ text, ids, facts, shown }: { text: string; ids: readonly FactId[]; facts: BetFacts; shown: ReadonlySet<FactId> }) {
   const all = new Map(factLines(facts).map((x) => [x.id, x.text]));
   const joined = ids.flatMap((id) => all.get(id) ?? []).join('; ');
   if (!joined || !text.endsWith(`: ${joined}.`)) return <p>{text}</p>;
   const own = ids.filter((id) => all.has(id) && !shown.has(id));
   return (
      <div>
         <p className="font-bold">
            {text.slice(0, -joined.length - 3)}
            {own.length ? ':' : '.'}
         </p>
         {own.length ? (
            <ul className="list-disc pl-4">
               {own.map((id) => (
                  <li key={id}>{all.get(id)}</li>
               ))}
            </ul>
         ) : null}
      </div>
   );
}

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const COUNTED: ReadonlySet<FactId> = new Set(['size', 'sites']);
const NONE: ReadonlySet<FactId> = new Set();
/** As many names as the facts say themselves. */
const MAX_NAMES = 5;

/** "Whose betting is it" under the Gambling row: their words, the facts and what would settle it (_shared/betWhose.ts). */
export function WhoseBettingBlock({ whose, facts, at }: { whose: Whose; facts: BetFacts; at: string }) {
   const day = at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Manila' }) : null;
   const { head, said, money, clash, next, rest } = whoseParts(whose, facts);
   const { bets } = facts;
   const lines = (list: string[]): ReactNode => list.map((l) => <p key={l}>{l}</p>);
   return (
      <div className="ph-no-capture space-y-1.5" data-clarity-mask="true" data-testid="whose-betting">
         {head.map((l) => (
            <p className="ev-label first-letter:uppercase" key={l}>
               {l}
            </p>
         ))}
         <TileBox art="note" name="bet-said" title="What they said" tone="rice">
            {lines(said)}
         </TileBox>
         <TileBox art="look" name="bet-money" title="What the money shows">
            {bets.n > 0 ? (
               <StatGrid className="mb-2">
                  <Stat label="Bets" small>
                     {bets.n.toLocaleString('en-US')}
                  </Stat>
                  <Stat label="In all" small>
                     {peso(bets.php)}
                  </Stat>
                  <Stat label="Most often" small>
                     {`about ${peso(bets.typical)}`}
                  </Stat>
                  <Stat
                     label="Betting names"
                     note={bets.sites
                        .slice(0, MAX_NAMES)
                        .map((s) => s.name)
                        .join(', ')}
                     small
                  >
                     {String(bets.sites.length)}
                  </Stat>
               </StatGrid>
            ) : null}
            <div className="space-y-1.5">
               {money.map((l) => (
                  <MoneyLine
                     facts={facts}
                     ids={l.startsWith(AGAINST) ? whose.con : whose.pro}
                     key={l}
                     shown={bets.n > 0 ? COUNTED : NONE}
                     text={l}
                  />
               ))}
            </div>
         </TileBox>
         {clash.length ? (
            <TileBox art="flag" name="bet-clash" title="Does not fit" tone="blush">
               {lines(clash)}
            </TileBox>
         ) : null}
         {next.length ? (
            <TileBox art="ask" name="bet-next" title="To settle it" tone="butter">
               {lines(next)}
            </TileBox>
         ) : null}
         {lines(rest)}
         <p className="ev-note">
            Counted from what we could read{facts.from && facts.to ? `, ${facts.from} to ${facts.to}` : ''}. Tiny print can be misread
            {day ? `. Looked at on ${day}` : ''}.
         </p>
      </div>
   );
}

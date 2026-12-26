import { type BetFacts, type Whose, whoseLines } from '../../../../supabase/functions/_shared/betWhose';

/** "Whose betting is it" under the Gambling row: their words, the facts and what would settle it (_shared/betWhose.ts). */
export function WhoseBettingBlock({ whose, facts, at }: { whose: Whose; facts: BetFacts; at: string }) {
   const day = at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Manila' }) : null;
   return (
      <div className="ph-no-capture mb-3" data-clarity-mask="true" data-testid="whose-betting">
         <ul className="space-y-1 text-[13px] leading-snug text-white">
            {whoseLines(whose, facts).map((l, i) => (
               <li className={i === 0 ? 'font-bold' : undefined} key={l}>
                  {l}
               </li>
            ))}
         </ul>
         <p className="mt-1 text-[13px] text-[#a89bb8]">
            Counted from what we could read{facts.from && facts.to ? `, ${facts.from} to ${facts.to}` : ''}. Tiny print can be misread
            {day ? `. Looked at on ${day}` : ''}.
         </p>
      </div>
   );
}

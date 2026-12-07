// "Your approval chances": a small bar with three colour zones (low / okay / good), never a number. Which zone
// and how far along are pure rules in src/lib/statement/meter.ts (low until readable proof is in). When it
// moves down it shakes once with a red ▼ and one line why ('less': an evidence card, a little); up gets a green ▲.
// Reduced motion: no shake.
// Shown only when proof is required at registration (switch proof_required); otherwise nothing is drawn.
import { useEffect, useRef, useState } from 'react';

import '@/components/statement/meter.css';

import type { ILang } from '@/lib/intake/interview';
import { type MeterEvent, type MeterFacts, meterOf } from '@/lib/statement/meter';
import { S } from '@/lib/statement/words';

export default function ChancesMeter({
   facts,
   lang,
   event,
   tone = 'scene'
}: {
   facts: MeterFacts;
   lang: ILang;
   event?: MeterEvent;
   tone?: 'scene' | 'card';
}) {
   const before = useRef<MeterFacts | null>(null);
   const [move, setMove] = useState<{ dir: 'down' | 'up'; n: number } | null>(null);
   const m = meterOf(facts, before.current);
   const key = JSON.stringify(facts);
   useEffect(() => {
      const r = meterOf(facts, before.current);
      before.current = facts;
      if (!r.move) return undefined;
      setMove((p) => ({ dir: r.move!, n: (p?.n ?? 0) + 1 }));
      const t = window.setTimeout(() => setMove(null), 4500);
      return () => window.clearTimeout(t);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- by value
   }, [key]);
   const why = move ? (move.dir === 'up' ? S(event === 'answer' ? 'mt_up_voice' : 'mt_up', lang) : S(event === 'wrong' ? 'mt_down_wrong' : event === 'silent' ? 'mt_down_silent' : event === 'less' ? 'mt_down_less' : 'mt_down_skip', lang)) : null;
   return (
      <div className={`cm cm-${tone}${move ? ` cm-${move.dir}` : ''}`} data-testid="chances-meter" data-zone={m.zone} key={move?.n ?? 0}>
         <div className="cm-top">
            <span className="cm-lab">{S('mt_label', lang)}</span>
            <span className="cm-zone">
               {move ? <i aria-hidden="true">{move.dir === 'down' ? '▼' : '▲'}</i> : null}
               {S(m.zone === 'good' ? 'mt_good' : m.zone === 'ok' ? 'mt_ok' : 'mt_low', lang)}
            </span>
         </div>
         <div
            aria-label={`${S('mt_label', lang)}: ${S(m.zone === 'good' ? 'mt_good' : m.zone === 'ok' ? 'mt_ok' : 'mt_low', lang)}`}
            className="cm-bar"
            role="img"
         >
            <u style={{ width: `${Math.round(m.fill * 100)}%` }} />
         </div>
         {why ? (
            <p className="cm-why" role="status">
               {why}
            </p>
         ) : null}
      </div>
   );
}

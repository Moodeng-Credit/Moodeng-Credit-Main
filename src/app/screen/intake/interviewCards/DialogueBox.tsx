// The dialogue box (designer handoff, reg-cards/HANDOFF.md): Moodeng's name tag, the line typed letter by
// letter at 36 characters a second with pauses after punctuation, peso amounts and **x** typed in bold, a
// faint ▸ while typing and a blinking ▸ when complete. The whole line is laid out first (invisible), so words
// never jump to the next row. aria-label carries the full sentence from the first frame; the letters are
// aria-hidden. A tap anywhere on the card (Scene) finishes the line; a second tap skips the pause between
// lines. Reduced motion: the whole turn at once, no blink. No sound.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';

import { plainOf, revealed, segmentsOf, startTurn, tapTurn, tickTurn, type Turn, type TurnLine } from '@/lib/intake/typewriter';

export const reducedMotion = () =>
   typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type DialogueHandle = { tap: () => void };

const DialogueBox = forwardRef<DialogueHandle, { name: string; lines: TurnLine[]; big?: boolean; kick?: string; onSaid?: () => void }>(
   function DialogueBox({ name, lines, big, kick, onSaid }, ref) {
      const key = lines.map((l) => `${l.think ? '~' : ''}${l.now ? '!' : ''}${l.text}`).join('\n');
      // The turn and the words it was started for (so "said" is told once, for these words only).
      const [st, setSt] = useState<{ key: string; turn: Turn }>(() => ({ key, turn: startTurn(lines, performance.now(), reducedMotion()) }));
      const turn = st.key === key ? st.turn : startTurn(lines, performance.now(), reducedMotion());
      const said = useRef<string | null>(null);
      const onSaidRef = useRef(onSaid);
      onSaidRef.current = onSaid;

      useEffect(() => {
         setSt((cur) => (cur.key === key ? cur : { key, turn: startTurn(lines, performance.now(), reducedMotion()) }));
         // eslint-disable-next-line react-hooks/exhaustive-deps -- a new turn when the words change
      }, [key]);
      useEffect(() => {
         if (st.turn.phase === 'done') return undefined;
         const id = window.setInterval(() => setSt((c) => ({ ...c, turn: tickTurn(c.turn, performance.now()) })), 16);
         return () => window.clearInterval(id);
      }, [st.turn.phase, st.turn.i, st.key]);
      useEffect(() => {
         if (st.key === key && st.turn.phase === 'done' && said.current !== key) {
            said.current = key;
            onSaidRef.current?.();
         }
      }, [st, key]);
      useImperativeHandle(ref, () => ({ tap: () => setSt((c) => ({ ...c, turn: tapTurn(c.turn, performance.now()) })) }), []);

      const line = turn.lines[Math.min(turn.i, turn.lines.length - 1)];
      const segs = useMemo(() => revealed(segmentsOf(line.text), turn.shown), [line.text, turn.shown]);
      return (
         <div className={`dlg${big ? ' big' : ''}`} data-s={turn.phase === 'done' ? 'done' : 'typing'} data-testid="dialogue">
            <span className="who">{name}</span>
            {kick ? <span className="kick">{kick}</span> : null}
            <p aria-label={plainOf(line.text)} aria-live="polite" className={`line${line.think ? ' think' : ''}`}>
               {segs.map((s, i) => {
                  const Tag = s.bold ? 'b' : 'span';
                  return (
                     // eslint-disable-next-line react/no-array-index-key -- position is the identity of a piece of the line
                     <Tag aria-hidden="true" key={i}>
                        <span>{s.shown}</span>
                        <span className="ghost">{s.rest}</span>
                     </Tag>
                  );
               })}
            </p>
            <i aria-hidden="true" className="cur">
               ▸
            </i>
         </div>
      );
   }
);
export default DialogueBox;

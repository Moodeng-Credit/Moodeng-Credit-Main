// The dialogue box (designer handoff, reg-cards/HANDOFF.md): Moodeng's name tag, the line typed letter by
// letter at 36 characters a second with pauses after punctuation, peso amounts and **x** typed in bold, a
// nothing else: a ▸ in the corner was tapped like a "next" button, also the faint one (12 people in three weeks). The whole line is laid out first
// (invisible), so words never jump to the next row. aria-label carries the full sentence from the first frame; the letters are
// aria-hidden. A tap anywhere on the card (Scene) finishes the line; a second tap skips the pause between
// lines; a tap on her words once they are said points at what to do (Scene). Reduced motion: the whole turn at once, no blink. No sound.
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';

import { wholeSentences } from '@/app/screen/intake/copy';
import { plainOf, revealed, segmentsOf, startTurn, tapTurn, tickTurn, type Turn, type TurnLine } from '@/lib/intake/typewriter';

export const reducedMotion = () =>
   typeof window !== 'undefined' &&
   typeof window.matchMedia === 'function' &&
   window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type DialogueHandle = { tap: () => void };

const DialogueBox = forwardRef<DialogueHandle, { name: string; lines: TurnLine[]; big?: boolean; kick?: string; onSaid?: () => void }>(
   function DialogueBox({ name, lines, big, kick, onSaid }, ref) {
      const key = lines.map((l) => `${l.think ? '~' : ''}${l.now ? '!' : ''}${l.text}`).join('\n');
      // The turn and the words it was started for (so "said" is told once, for these words only).
      const [st, setSt] = useState<{ key: string; turn: Turn }>(() => ({
         key,
         turn: startTurn(lines, performance.now(), reducedMotion())
      }));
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
      // Bahasa, Thai, Vietnamese: the page swaps a line for its translation once it is all typed (also in the pause before
      // the next one), as one piece of text. While she types, the half-written English is left alone.
      const swap = wholeSentences();
      const typed = turn.phase !== 'typing';
      const segs = useMemo(() => {
         if (!swap || !typed) return revealed(segmentsOf(line.text), turn.shown);
         // Reduced motion joins the lines of a turn into one: here each stays its own piece of text.
         const own = lines.filter((l) => l.text).map((l) => plainOf(l.text));
         const whole = turn.lines.length < own.length ? own : [plainOf(line.text)];
         return revealed(
            whole.map((text, i) => ({ text: i < whole.length - 1 ? `${text} ` : text, bold: false })),
            turn.shown
         );
         // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the lines
      }, [key, line.text, turn.lines.length, turn.shown, swap, typed]);
      return (
         <div className={`dlg${big ? ' big' : ''}`} data-s={turn.phase === 'done' ? 'done' : 'typing'} data-testid="dialogue">
            <span className="who">{name}</span>
            {kick ? <span className="kick">{kick}</span> : null}
            <div className="says">
               {/* Every line of this turn takes its room from the start: a longer one later never pushes her up. */}
               {lines.length > 1
                  ? lines.map((l, i) => (
                       <p aria-hidden="true" className="room" key={i}>
                          {plainOf(l.text)}
                       </p>
                    ))
                  : null}
               <p aria-label={plainOf(line.text)} aria-live="polite" className={`line${line.think ? ' think' : ''}`}>
                  {segs.map((s, i) => {
                     const Tag = s.bold ? 'b' : 'span';
                     return (
                        <Tag aria-hidden="true" data-i18n-skip={swap && !typed ? '' : undefined} key={swap ? `${turn.i}-${i}-${typed}` : i}>
                           <span>{s.shown}</span>
                           <span className="ghost">{s.rest}</span>
                        </Tag>
                     );
                  })}
               </p>
            </div>
         </div>
      );
   }
);
export default DialogueBox;

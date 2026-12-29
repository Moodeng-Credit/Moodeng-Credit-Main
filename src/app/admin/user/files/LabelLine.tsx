import type { SentFile } from '@/app/admin/user/files/filesModel';
import { canLabel, type LabelStep, TONE_WORD } from '@/app/admin/user/files/labelSteps';
import { MARK_LOOK, type MarkTone } from '@/app/admin/user/files/theatreModel';
import type { MarksOf } from '@/app/admin/user/files/useMarks';

// The line under the paper while its labels are shown: what is marked on the page being read, or what one picked label says.
// The words are here and not on the paper, where they would lie over other lines.

const CAN_MISS = 'Marked by our AI. It can miss a line, so look at the page too.';

type Says = { head: Array<{ text: string; tone?: MarkTone | 'stop' }>; more?: string; read?: string; button: 'next' | 'again' | null };

/** What the line says. Pure. */
export function labelSays(o: {
   /** The page being read. */
   at: { path: string; page: number };
   file: SentFile | undefined;
   marks: MarksOf;
   steps: LabelStep[];
   picked: string | null;
   /** What the row says when a page has nothing of its kind. */
   none: string;
}): Says {
   const button = o.steps.length ? ('next' as const) : null;
   const one = o.steps.find((s) => s.id === o.picked);
   const named = o.steps.filter((s) => s.mark);
   const ofFile = (path: string) => named.filter((s) => s.path === path).length;
   if (one && !one.mark)
      return {
         head: [{ text: 'The labels stop here', tone: 'stop' }],
         more: `Only the first ${ofFile(one.path)} lines of this file got one. Read the rest yourself.`,
         button
      };
   if (one?.mark) {
      const look = MARK_LOOK[one.mark.kind];
      return { head: [{ text: `${look.name}, label ${named.indexOf(one) + 1} of ${named.length}`, tone: look.tone }], read: one.mark.text, button };
   }
   if (!canLabel(o.file)) return { head: [{ text: 'This file can have no labels.' }], button };
   if (o.marks === 'failed')
      return { head: [{ text: 'The labels could not be made.' }], more: 'The paper itself is fine.', button: 'again' };
   if (!Array.isArray(o.marks))
      return { head: [{ text: 'Making the labels for this file…' }], more: 'It takes 5 to 60 seconds. You can read meanwhile.', button };
   const own = o.steps.filter((s) => s.path === o.at.path);
   const here = own.filter((s) => s.page === o.at.page);
   const stop = own.find((s) => !s.mark);
   if (stop && stop.page < o.at.page)
      return {
         head: [{ text: 'No labels from here on', tone: 'stop' }],
         more: 'They stopped on an earlier page of this file. Read this page yourself.',
         button
      };
   const tones = new Map<MarkTone, number>();
   for (const s of here) if (s.mark) tones.set(MARK_LOOK[s.mark.kind].tone, (tones.get(MARK_LOOK[s.mark.kind].tone) ?? 0) + 1);
   if (!tones.size) return { head: [{ text: o.none }], more: CAN_MISS, button };
   const head: Says['head'] = [...tones].map(([tone, n]) => ({ text: `${TONE_WORD[tone]}: ${n} label${n === 1 ? '' : 's'}`, tone }));
   return stop?.page === o.at.page
      ? { head: [...head, { text: 'then they stop', tone: 'stop' }], more: 'Read the lines under the dashed line yourself.', button }
      : { head, more: CAN_MISS, button };
}

export function LabelLine({ again, onNext, ...o }: Parameters<typeof labelSays>[0] & { again: () => void; onNext: () => void }) {
   const says = labelSays(o);
   return (
      <div className="pw-lab" data-testid="label-line">
         <div aria-live="polite" className="lab-say">
            <p className="lab-1">
               {says.head.map((h) => (
                  <span className="lab-word" data-tone={h.tone} key={h.text}>
                     {h.tone ? <i aria-hidden="true" /> : null}
                     {h.text}
                  </span>
               ))}
            </p>
            {says.read ? (
               <p className="lab-2" title={says.read}>
                  AI read: <q>{says.read}</q>
               </p>
            ) : (
               <p className="lab-2">{says.more}</p>
            )}
         </div>
         {says.button ? (
            <button className="pw-btn" data-kind="next" onClick={says.button === 'again' ? again : onNext} type="button">
               {says.button === 'again' ? 'Try again' : 'Next label'}
            </button>
         ) : null}
      </div>
   );
}

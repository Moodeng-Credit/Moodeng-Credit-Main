import type { SentFile } from '@/app/admin/user/files/filesModel';
import { canLabel, type LabelGroup, type LabelStep } from '@/app/admin/user/files/labelSteps';
import type { MarksOf } from '@/app/admin/user/files/useMarks';

// Under the paper while its labels are shown: one button for each thing that is marked, with the value our AI read, and a line
// about the page being read or the picked label. The words are here and not on the paper, where they would lie over other lines.

const CAN_MISS = 'Marked by our AI. It can miss a line, so look at the page too.';

type Says = { text: string; read?: string; button: 'next' | 'again' | null };

/** What the line says. Pure. */
export function labelSays(o: {
   /** The page being read. */
   at: { path: string; page: number };
   file: SentFile | undefined;
   marks: MarksOf;
   steps: LabelStep[];
   picked: string | null;
   /** The one with the number the row quotes. */
   quoted: string | null;
   /** What the row says when a page has nothing of its kind. */
   none: string;
}): Says {
   const button = o.steps.length ? ('next' as const) : null;
   const one = o.steps.find((s) => s.id === o.picked);
   if (one && !one.mark) {
      const n = o.steps.filter((s) => s.mark && s.path === one.path).length;
      return { text: `The labels stop here. Only the first ${n} of this file got one, so read the rest yourself.`, button };
   }
   if (one?.mark) {
      const same = o.steps.filter((s) => s.mark && s.name === one.name);
      const which = same.length > 1 ? `, label ${same.indexOf(one) + 1} of ${same.length}` : '';
      return { text: `${one.id === o.quoted ? 'In the row · ' : ''}${one.name}${which} · AI read:`, read: one.mark.text, button };
   }
   if (!canLabel(o.file)) return { text: 'This file can have no labels.', button };
   if (o.marks === 'failed') return { text: 'The labels could not be made. The paper itself is fine.', button: 'again' };
   if (!Array.isArray(o.marks))
      return { text: 'Making the labels for this file… It takes 5 to 60 seconds. You can read meanwhile.', button };
   const own = o.steps.filter((s) => s.path === o.at.path);
   const stop = own.find((s) => !s.mark);
   if (stop && stop.page < o.at.page)
      return { text: 'No labels from here on: they stopped on an earlier page of this file. Read this page yourself.', button };
   if (stop?.page === o.at.page) return { text: 'The labels stop at the dashed line. Read the lines under it yourself.', button };
   return { text: own.some((s) => s.page === o.at.page) ? CAN_MISS : `${o.none} ${CAN_MISS}`, button };
}

export function LabelLine({
   again,
   groups,
   onGo,
   onNext,
   ...o
}: Parameters<typeof labelSays>[0] & {
   groups: LabelGroup[];
   again: () => void;
   onGo: (ids: string[]) => void;
   onNext: () => void;
}) {
   const says = labelSays(o);
   // The row's number is in two buttons when there are more of its kind: only the first is lit then.
   const lit = groups.find((g) => o.picked !== null && g.ids.includes(o.picked));
   return (
      <div className="pw-lab" data-testid="label-line">
         {groups.length ? (
            <div aria-label="What is marked" className="lab-gos" role="group">
               {groups.map((g) => (
                  <button
                     aria-pressed={g === lit}
                     className="lab-go"
                     data-quoted={g.quoted}
                     data-tone={g.tone}
                     key={g.key}
                     onClick={() => onGo(g.ids)}
                     type="button"
                  >
                     <i aria-hidden="true" />
                     {g.name}
                     {g.value ? <b>{g.value}</b> : <small>{g.ids.length} labels</small>}
                  </button>
               ))}
            </div>
         ) : null}
         <div className="lab-foot">
            <p aria-live="polite" className="lab-2">
               {says.text}
               {says.read ? <q title={says.read}>{says.read}</q> : null}
            </p>
            {says.button ? (
               <button className="pw-btn" data-kind="next" onClick={says.button === 'again' ? again : onNext} type="button">
                  {says.button === 'again' ? 'Try again' : 'Next label'}
               </button>
            ) : null}
         </div>
      </div>
   );
}

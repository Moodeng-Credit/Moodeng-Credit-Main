import { createContext, type CSSProperties, useContext } from 'react';

import { isLine, type LabelStep } from '@/app/admin/user/files/labelSteps';
import { MARK_LOOK } from '@/app/admin/user/files/theatreModel';

// "Show labels" in the paper window: what our AI marked, drawn over the page itself. The numbers stay readable and the words are
// in the line under the paper (LabelLine in PaperWindow.tsx). Without the provider (under a row, on a small screen) a page has none.

export type Labels = {
   steps: LabelStep[];
   picked: string | null;
   /** The one with the number the row quotes. */
   quoted: string | null;
   pick: (id: string) => void;
};
export const LabelsContext = createContext<Labels | null>(null);

/** The labels of one page; null = they are not shown here. */
export function usePageLabels(path: string, page: number) {
   const labels = useContext(LabelsContext);
   return labels ? { ...labels, steps: labels.steps.filter((s) => s.path === path && s.page === page) } : null;
}

const percent = (n: number) => `${n / 10}%`;

/** Drawn inside the button that holds the picture, so it grows with the page; a press goes through to that button. */
export function LabelLayer({ steps, picked, quoted }: { steps: LabelStep[]; picked: string | null; quoted: string | null }) {
   return (
      <span aria-hidden="true" className="lb" data-picked={picked !== null || undefined}>
         {steps.map((s) => {
            const at = {
               '--x': percent(s.box.x),
               '--y': percent(s.box.y),
               '--w': percent(s.box.w),
               '--h': percent(s.box.h)
            } as CSSProperties;
            const on = s.id === picked || undefined;
            if (!s.mark) return <span className="lb-stop" data-on={on} key={s.id} style={at} />;
            return (
               <span
                  className={isLine(s.box) ? 'lb-line' : 'lb-spot'}
                  data-on={on}
                  data-quoted={s.id === quoted || undefined}
                  data-testid="paper-label"
                  data-tone={MARK_LOOK[s.mark.kind].tone}
                  key={s.id}
                  style={at}
               />
            );
         })}
      </span>
   );
}

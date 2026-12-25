'use client';

import { CHART } from '@/app/admin/charts/chartKit';
import { dollars, peopleWords } from '@/app/admin/charts/chartModel';

// Admin: who owes what by how late (due today, this week, 1–3 days late, … 30+). One row per band: the bar is the
// money, the words at its end are the people. Tap a row to pick that band. Only draws what it is given; put it in a
// ChartCard for the title, the takeaway and the loading / failed states.

export interface AgingBand {
   key: string;
   label: string;
   people: number;
   dollars: number;
   tone: 'soon' | 'warn' | 'bad' | 'muted';
}

const TONE: Record<AgingBand['tone'], string> = { soon: CHART.series[0], warn: CHART.warn, bad: CHART.bad, muted: CHART.muted };

export default function LateAgingChart({
   bands,
   activeKey = null,
   onPick,
   compact = false
}: {
   bands: AgingBand[];
   activeKey?: string | null;
   onPick?: (key: string) => void;
   /** A small version for a Home card. */
   compact?: boolean;
}) {
   const most = Math.max(0, ...bands.map((band) => band.dollars));
   const picked = bands.some((band) => band.key === activeKey);
   return (
      <ul aria-label="Money owed, by how late it is" className="ck-chart ck-aging text-sm" data-testid="late-aging-chart">
         {bands.map((band) => {
            const share = most > 0 ? Math.max(0, band.dollars) / most : 0;
            const active = band.key === activeKey;
            const row = {
               'aria-label': `${band.label}: ${peopleWords(band.people)}, ${dollars(band.dollars)}`,
               className: 'ck-row',
               'data-compact': compact,
               'data-dim': picked && !active
            };
            const inside = (
               <>
                  <span className="ck-ink truncate font-bold">{band.label}</span>
                  <strong className={`ck-row-value text-right tabular-nums ${band.dollars > 0 ? 'ck-ink' : 'ck-ink2'}`}>
                     {dollars(band.dollars)}
                  </strong>
                  <span className="ck-track">
                     {/* 5rem stay free at the end for the words. */}
                     <span
                        className="ck-fill"
                        data-some={band.dollars > 0}
                        style={{ width: `calc((100% - 5rem) * ${share.toFixed(4)})`, background: TONE[band.tone] }}
                     />
                     <span className="ck-row-end">{band.people > 0 ? peopleWords(band.people) : 'Nobody'}</span>
                  </span>
               </>
            );
            return (
               <li key={band.key}>
                  {onPick ? (
                     <button {...row} aria-pressed={active} onClick={() => onPick(band.key)} type="button">
                        {inside}
                     </button>
                  ) : (
                     <div {...row} role="group">
                        {inside}
                     </div>
                  )}
               </li>
            );
         })}
      </ul>
   );
}

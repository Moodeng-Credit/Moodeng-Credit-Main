import type { EvidenceKey } from '@/app/admin/scorecard/evidenceRows';
import type { GlanceTile } from '@/app/admin/scorecard/glance';

// Four figures on top of the call sheet's left side (glance.ts): the label, the figure, one quiet line. Amber only on what
// needs a question. A press goes to the row it is from.

const BOX = 'min-w-0 rounded-xl border border-[#e7e1f4] bg-white px-3 py-2 text-left';

export function GlanceTiles({ tiles, onGo }: { tiles: GlanceTile[] | null; onGo: (row: EvidenceKey) => void }) {
   if (!tiles)
      return (
         <div
            aria-busy="true"
            aria-label="Loading the main figures"
            className="grid grid-cols-2 gap-2"
            data-testid="glance-loading"
            role="group"
         >
            {[0, 1, 2, 3].map((i) => (
               <div className={BOX} key={i}>
                  {/* The same three lines, so nothing moves when the figures come. */}
                  <div className="animate-pulse motion-reduce:animate-none">
                     <p className="text-[13px] leading-snug">
                        <span className="inline-block h-3 w-20 rounded bg-[#efeafb]" />
                     </p>
                     <p className="text-lg leading-tight">
                        <span className="inline-block h-4 w-24 rounded bg-[#efeafb]" />
                     </p>
                     <p className="text-[13px] leading-snug">
                        <span className="inline-block h-3 w-28 rounded bg-[#efeafb]" />
                     </p>
                  </div>
               </div>
            ))}
         </div>
      );
   return (
      <div aria-label="The main figures" className="grid grid-cols-2 gap-2" data-testid="glance" role="group">
         {tiles.map((t) => (
            <button
               className={`${BOX} flex flex-col justify-start hover:border-[#b9a8e6] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#6d3cff]`}
               data-tile={t.key}
               data-warn={t.warn || undefined}
               key={t.key}
               onClick={() => onGo(t.row)}
               type="button"
            >
               <span className="block text-[13px] leading-snug text-[#6b6280]">{t.label}</span>
               <span className={`block text-lg font-bold leading-tight tabular-nums ${t.warn ? 'text-[#8a5200]' : 'text-[#1c1530]'}`}>
                  {t.value}
               </span>
               <span className="block text-[13px] leading-snug text-[#6b6280]">{t.line}</span>
            </button>
         ))}
      </div>
   );
}

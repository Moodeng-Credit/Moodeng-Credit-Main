import { useSearchParams } from 'react-router-dom';

import { HistoryTray } from '@/components/papersGuide/HistoryTray';
import { dayPlus } from '@/lib/historyDays';

/** Dev only: ?state=looking|missing|full, &lang=fil. Made-up days, no account, no calls. */
const WINDOW = { from: '2026-10-31', to: '2026-12-31' };
/** One made-up screenshot a day, two on every third: about what a busy bank list needs. */
const shots = (from: string, to: string) => {
   const out: Array<{ from: string; to: string }> = [];
   for (let d = from, n = 0; d <= to; d = dayPlus(d, 1), n += 1) for (let i = 0; i < (n % 9 === 0 ? 2 : 1); i += 1) out.push({ from: d, to: d });
   return out;
};
const STATES = {
   looking: { photos: shots('2026-12-02', '2026-12-31'), total: 52 },
   missing: { photos: [...shots('2026-10-31', '2026-11-16'), ...shots('2026-11-25', '2026-12-31')], total: 0 },
   full: { photos: shots('2026-10-31', '2026-12-31'), total: 0 }
};

export default function HistoryTrayPreview() {
   const [params] = useSearchParams();
   const state = STATES[params.get('state') as keyof typeof STATES] ?? STATES.missing;
   const fil = params.get('lang') === 'fil';
   return (
      <main className="min-h-screen bg-white px-4 pb-6 pt-5 dark:bg-[#120d1c]">
         <h1 className="mb-1 text-[24px] font-bold leading-[29px] tracking-[-0.02em] text-[#040033] dark:text-[#f5f0ff]">
            {fil ? 'Dalawang buwan ng history' : 'Two months of history'}
         </h1>
         <p className="mb-3 text-[15px] leading-[20px] text-[#594d65] dark:text-[#cdbfe0]">GCash, 31 Oct – 31 Dec 2026</p>
         <section className="rounded-[20px] border border-[#e7d8ff] p-4 dark:border-[#3a2d4f]">
            <HistoryTray
               language={fil ? 'fil' : 'en'}
               onAdd={() => undefined}
               onSend={() => undefined}
               pdfFrom="GCash"
               photos={state.photos}
               seen={[]}
               total={state.total || state.photos.length}
               window={WINDOW}
            />
         </section>
      </main>
   );
}

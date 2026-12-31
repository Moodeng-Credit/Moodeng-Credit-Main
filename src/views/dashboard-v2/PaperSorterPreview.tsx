import { useSearchParams } from 'react-router-dom';

import { PaperSorter, type Pile } from '@/components/papersGuide/PaperSorter';
import { dayPlus } from '@/lib/historyDays';

/** Dev only: ?state=start|sorting|missing|full, &lang=fil. Made-up days and the example papers: no account, no calls, no real person. */
const WINDOW = { from: '2026-10-31', to: '2026-12-31' };
const shots = (from: string, to: string) => {
   const out: Array<{ from: string; to: string }> = [];
   for (let d = from; d <= to; d = dayPlus(d, 1)) out.push({ from: d, to: d });
   return out;
};
const pic = (name: string) => `/papers-guide/${name}.webp`;
const piles = (history: number, photos: Array<{ from: string; to: string }>, slips: number, bill: number, fil: boolean): Pile[] => [
   {
      id: 'papers_history',
      label: fil ? 'Dalawang buwan ng history' : 'Two months of history',
      app: 'MariBank',
      count: history,
      thumbs: history ? [pic('history-list'), pic('history-scroll'), pic('history-one-screen')] : [],
      days: { window: WINDOW, seen: [], photos }
   },
   { id: 'papers_payslips', label: 'Payslips', count: slips, thumbs: slips ? [pic('payslip-halves')] : [] },
   { id: 'papers_electric', label: fil ? 'Bill ng kuryente' : 'Electric bill', count: bill, thumbs: bill ? ['/papers-guides/bill.webp'] : [] }
];

export default function PaperSorterPreview() {
   const [params] = useSearchParams();
   const fil = params.get('lang') === 'fil';
   const missing = [...shots('2026-10-31', '2026-11-16'), ...shots('2026-11-25', '2026-12-31')];
   const states = {
      start: { piles: piles(0, [], 0, 0, fil), added: 0, sorted: 0, doubles: 0, other: 0 },
      sorting: { piles: piles(29, shots('2026-12-02', '2026-12-31'), 2, 0, fil), added: 64, sorted: 34, doubles: 3, other: 0 },
      missing: { piles: piles(54, missing, 2, 1, fil), added: 64, sorted: 64, doubles: 5, other: 2 },
      full: { piles: piles(61, shots('2026-10-31', '2026-12-31'), 2, 1, fil), added: 71, sorted: 71, doubles: 5, other: 2 }
   };
   const state = states[params.get('state') as keyof typeof states] ?? states.missing;
   return (
      <main className="min-h-screen bg-white px-5 pb-6 pt-6 dark:bg-[#120d1c]">
         <PaperSorter {...state} language={fil ? 'fil' : 'en'} onAdd={() => undefined} onSeeLeftOut={() => undefined} onSend={() => undefined} />
      </main>
   );
}

import type { Row } from '../../supabase/functions/_shared/unnamedPays';
import { type WebPayLevel, webPayRead, type WebPayRead } from '../../supabase/functions/_shared/webPayRead';

// Made-up papers, read by the real rule (webPayRead.ts): one person for each answer. For the
// tests. Invented shops, days and amounts only.

type Pay = readonly [date: string, time: string, php: number, to?: string];
const PAYS: Record<WebPayLevel, { pays: readonly Pay[]; betting?: boolean }> = {
   betting: {
      pays: [
         ['2026-10-05', '8:10 PM', 50, 'Sample Casino'],
         ['2026-10-07', '9:15 PM', 100, 'Sample Casino'],
         ['2026-10-08', '7:40 PM', 20, 'Sample Bingo'],
         ['2026-10-09', '6:05 PM', 1240, 'Sample Bakery'],
         ['2026-10-10', '10:05 PM', 100]
      ]
   },
   likely: {
      pays: Array.from({ length: 14 }, (_, i) => [`2026-10-${String(i + 5).padStart(2, '0')}`, '8:20 PM', i % 3 ? 50 : 100] as const),
      betting: true
   },
   maybe: {
      pays: [
         ['2026-10-05', '8:10 PM', 50],
         ['2026-10-07', '9:15 PM', 100],
         ['2026-10-08', '7:40 PM', 20],
         ['2026-10-10', '10:05 PM', 100]
      ]
   },
   few: {
      pays: [
         ['2026-10-05', '8:10 PM', 50],
         ['2026-10-19', '9:15 PM', 100]
      ]
   },
   named: {
      pays: [
         ['2026-10-05', '8:10 PM', 350, 'Sample Bakery'],
         ['2026-10-12', '9:15 AM', 350, 'Sample Bakery'],
         ['2026-10-19', '1:30 PM', 480, 'Sample Books']
      ]
   }
};

const line = ([date, time, php]: Pay, description: string): Row => ({
   date,
   amount: -php,
   description,
   source_text: `${time} ${description} -${php}.00`
});

/** The app's list names nobody; GCash's own PDF of the same days names the shop. */
function readOf({ pays, betting = false }: { pays: readonly Pay[]; betting?: boolean }): WebPayRead {
   const read = webPayRead({
      papers: [
         { type: 'gcash_history', holder: null, rows: pays.map((p) => line(p, 'Online Payment - Web Pay')) },
         { type: 'gcash_history', holder: null, rows: pays.flatMap((p) => (p[3] ? [line(p, `Payment to ${p[3]}`)] : [])) }
      ],
      merchants: ['Sample Casino', 'Sample Bingo'],
      name: null,
      betting
   });
   if (!read) throw new Error('No Web Pay in the made-up papers');
   return read;
}

export const WEB_PAY_LEVELS = Object.keys(PAYS) as WebPayLevel[];
export const webPayFixture = (level: WebPayLevel): WebPayRead => readOf(PAYS[level]);

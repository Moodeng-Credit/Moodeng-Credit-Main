import { pesos } from '@/lib/evidence/docMeaning';

import { dayWords } from '../../../../supabase/functions/_shared/unnamedPays';
import type { WebPayRead } from '../../../../supabase/functions/_shared/webPayRead';

// What the "Web Pay payments" block of the person page shows (WebPayBlock.tsx), worked out from webPayRead.ts. For the team
// only, and it decides nothing. Red is only for a payment that was traced to a betting site. Pure.

/** Payments shown before "Show all". */
export const WEB_PAY_FIRST = 10;

/** `retrying` = it failed and is being read again: still not checked. */
export type WebPayState = 'loading' | 'failed' | 'retrying' | WebPayRead | null;

type Count = { key: 'bet' | 'other' | 'open'; text: string };
export type WebPayView = {
   /** `ask` = worth a look, `good` = all of them explained, `plain` = neither. */
   tone: 'ask' | 'good' | 'plain';
   line: string | null;
   counts: Count[];
   week: string | null;
   names: Array<{ name: string; bet: boolean; times: string; php: string }>;
   pays: Array<{ day: string; at: string | null; php: string; name: string | null; bet: boolean }>;
   ask: string | null;
};

const TONE: Record<WebPayRead['level'], WebPayView['tone']> = {
   betting: 'plain',
   likely: 'ask',
   maybe: 'ask',
   few: 'plain',
   named: 'good'
};
const COUNTS = [
   ['bet', 'traced to a betting site'],
   ['other', 'traced to somebody else'],
   ['open', 'name not found']
] as const;

/** The sentence for the team. `saidAbove`: "What doesn't add up" says "again and again, with no name" already. */
function lineOf(r: WebPayRead, saidAbove: boolean): string | null {
   if (!saidAbove) return r.line;
   if (r.level === 'maybe') return null;
   // The half the line above does not have.
   return r.level === 'likely' ? 'There is betting by name in their papers too.' : r.line;
}

function weekOf(r: WebPayRead, saidAbove: boolean): string | null {
   // Their own sentence has the same days, count and pesos.
   if (!r.week || (!saidAbove && (r.level === 'likely' || r.level === 'maybe'))) return null;
   const { from, to, n, php } = r.week;
   const when = from === to ? `${n} on one day, ${dayWords(from)}` : `${n} in 7 days, ${dayWords(from)} to ${dayWords(to)}`;
   return `${when} (${pesos(php)})${r.other.n ? ', without those traced to somebody else' : ''}`;
}

export function webPayView(r: WebPayRead, saidAbove = false): WebPayView {
   return {
      tone: TONE[r.level],
      line: lineOf(r, saidAbove),
      counts: COUNTS.flatMap(([key, words]) => (r[key].n ? [{ key, text: `${words}: ${r[key].n} (${pesos(r[key].php)})` }] : [])),
      week: weekOf(r, saidAbove),
      names: [...r.names]
         .sort((a, b) => Number(b.bet) - Number(a.bet))
         .map((x) => ({ name: x.name, bet: x.bet, times: `${x.n} payment${x.n === 1 ? '' : 's'}`, php: pesos(x.php) })),
      pays: r.pays.map((p) => ({ day: dayWords(p.day), at: p.at, php: pesos(p.php), name: p.name, bet: p.bet })),
      // The line above asks for the same PDF.
      ask: saidAbove ? null : r.ask
   };
}

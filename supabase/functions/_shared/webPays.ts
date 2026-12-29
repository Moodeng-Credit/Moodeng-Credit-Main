// "Web Pay" paid again and again on one day (2026-12-28).
//
// GCash prints "Online Payment - Web Pay" for a payment made on a website through its checkout. The line names nobody, so the
// betting check, which only knows names, says "Betting: ₱0" next to it. Many of them on one day is what an online betting
// site paid under cover looks like: small amounts, a few minutes apart, often with a cash-in in between. Most people we saw
// with such lines also had betting by name in other papers.
//
// So a run = 3 or more on ONE day, WHATEVER the amounts (unnamedPays.ts wants the same round amount of ₱500 or more: these
// are smaller and differ). It MAY BE betting, it is not proven: somebody can pay three small bills on a website too.
//   - the team is told and looks: no automatic yes, no automatic no, no points off (incomeDocPhotos.ts 'gambling_maybe');
//   - its pesos are never added to what was bet;
//   - the AI that writes questions for the borrower never gets this flag (incomeDocPhotos.ts flagsForOpinion). They are only
//     asked for a screenshot of one payment with a link, in fixed words that never name betting (webPayAsk.ts, its own switch).
// Saved under its own key, never inside `unnamed_pays`: whoever reads that key words a run as "QR payments of ₱X" to the
// borrower.
//
// What must not count, as in unnamedPays.ts: a payment that came back, one line seen on two screenshots, a line that does
// carry a name ("Web Pay Lazada"). Pure: no I/O, no clock, odd rows are skipped.
import { dayWords, isoDay, nameWords, num, paysOnce, peso, type Row, str } from './unnamedPays.ts';

/** `n` such payments on day `d`, `php` in all. */
export type WebRun = { d: string; n: number; php: number };

/** The key the runs are saved under, and the key of the line for the team (notAddingUp.ts). */
export const WEB_PAYS = 'web_pays';
export const WEB_RUN_MIN = 3;
const SHOWN = 2;

const WEB_PAY = /\bweb\s?pay\b/i;
/** The label itself and the app it is printed in: neither says who got the money. */
const LABEL = /\bweb\s?pay\b|\bg-?cash\b/gi;

/** A Web Pay line that names nobody, in the reader's words and in the printed line. Pure. */
export const isWebPay = (row: Pick<Row, 'description' | 'source_text'>): boolean => {
   const texts = [str(row.description), str(row.source_text)];
   return texts.some((t) => WEB_PAY.test(t)) && texts.every((t) => !nameWords(t.replace(LABEL, ' ')).length);
};

const biggestFirst = (runs: WebRun[]): WebRun[] => runs.sort((a, b) => b.php - a.php || a.d.localeCompare(b.d));

/** The days with three or more in one history, the most money first. Pure. */
export const webRuns = (rows: readonly Row[] | null | undefined): WebRun[] => {
   const by = new Map<string, WebRun>();
   for (const p of paysOnce(rows, (amount, r) => amount < 0 && isWebPay(r))) {
      const run = by.get(p.d) ?? { d: p.d, n: 0, php: 0 };
      by.set(p.d, { d: p.d, n: run.n + 1, php: Math.round((run.php + p.php) * 100) / 100 });
   }
   return biggestFirst([...by.values()].filter((r) => r.n >= WEB_RUN_MIN));
};

/** The runs over several papers that can show the same days: the paper that shows most of a day counts, never the sum. Pure. */
export const mostWebRuns = (papers: ReadonlyArray<readonly WebRun[]>): WebRun[] => {
   const by = new Map<string, WebRun>();
   for (const r of papers.flat()) {
      const before = by.get(r.d);
      if (!before || r.n > before.n || (r.n === before.n && r.php > before.php)) by.set(r.d, r);
   }
   return biggestFirst([...by.values()]);
};

/** Saved runs (jsonb) as they should be; anything odd is dropped. Pure. */
export const savedWebRuns = (raw: unknown): WebRun[] =>
   (Array.isArray(raw) ? raw : []).flatMap((x) => {
      const p = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
      const d = isoDay(p.d);
      const [n, php] = [num(p.n), num(p.php)];
      return d && n != null && n >= WEB_RUN_MIN && php != null && php > 0 ? [{ d, n, php }] : [];
   });

// ── words, for the team only ─────────────────────────────────────────────────
/** "5 on 17 Dec (₱450), 3 on 20 Dec (₱300) and 2 more". Pure. */
export const webRunsWords = (runs: readonly WebRun[]): string => {
   const shown = runs.slice(0, SHOWN).map((r) => `${r.n} on ${dayWords(r.d)} (${peso(r.php)})`);
   const more = runs.length - shown.length;
   return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(' and ');
};

/** How the flag on a paper starts: that is how it is told from the other "may be betting" flags. */
const WEB_MAYBE = '🎰 May be betting: “Web Pay” payments';
/** The flag on a paper (GAMBLING_MAYBE_FLAG). betFind.ts paperSeen cuts it from ". Please" on. Pure. */
export const webMaybeDetail = (runs: readonly WebRun[]): string =>
   `${WEB_MAYBE} with no name, again and again on one day: ${webRunsWords(runs)}. Online betting sites are often paid this way. Please ask for the screen of one of these payments: it names who got the money.`;
/** Is this flag the Web Pay one? Pure. */
export const isWebPayFind = (f: { code?: unknown; detail?: unknown }): boolean =>
   f.code === 'gambling_maybe' && typeof f.detail === 'string' && f.detail.startsWith(WEB_MAYBE);

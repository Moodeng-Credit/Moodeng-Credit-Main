// "Web Pay" paid again and again: on one day (2026-12-28), or within one week (2026-12-30).
//
// GCash prints "Online Payment - Web Pay" for a payment made on a website through its checkout. The line names nobody, so the
// betting check, which only knows names, says "Betting: ₱0" next to it. Many of them on one day is what an online betting
// site paid under cover looks like: small amounts, a few minutes apart, often with a cash-in in between. Most people we saw
// with such lines also had betting by name in other papers.
//
// So a run = 3 or more on ONE day, WHATEVER the amounts (unnamedPays.ts wants the same round amount of ₱500 or more: these
// are smaller and differ). It MAY BE betting, it is not proven: somebody can pay three small bills on a website too.
//
// A few every day is the same thing, spread out (George, 2026-12-30, from Emma: "constant small payments"). So a paper with no
// such day is looked at once more: 3 or more within 7 days in a row is a run too, with its last day in `to`. Of the people we
// held on 2026-12-30, all 4 with 3 or more also had betting by name; of the 6 with 1 or 2, four had none.
//
// What each payment was, over all their papers: webPayRead.ts.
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

/** `n` such payments on day `d`, `php` in all. With `to`: from `d` to `to`, at most 7 days, and no single day had three. */
export type WebRun = { d: string; n: number; php: number; to?: string };

/** The key the runs are saved under, and the key of the line for the team (notAddingUp.ts). */
export const WEB_PAYS = 'web_pays';
export const WEB_RUN_MIN = 3;
export const WEB_WEEK_DAYS = 7;
const SHOWN = 2;
const DAY = 86_400_000;

const WEB_PAY = /\bweb\s?pay\b/i;
/** The label itself and the app it is printed in: neither says who got the money. */
const LABEL = /\bweb\s?pay\b|\bg-?cash\b/gi;

/** A Web Pay line that names nobody, in the reader's words and in the printed line. Pure. */
export const isWebPay = (row: Pick<Row, 'description' | 'source_text'>): boolean => {
   const texts = [str(row.description), str(row.source_text)];
   return texts.some((t) => WEB_PAY.test(t)) && texts.every((t) => !nameWords(t.replace(LABEL, ' ')).length);
};

const biggestFirst = (runs: WebRun[]): WebRun[] => runs.sort((a, b) => b.php - a.php || a.d.localeCompare(b.d));

const add = (run: WebRun, php: number): WebRun => ({ ...run, n: run.n + 1, php: Math.round((run.php + php) * 100) / 100 });

/** The 7 days in a row with the most payments (then the most money), from three on. Null = never three. Pure. */
export const busiestWeek = (pays: ReadonlyArray<{ d: string; php: number }>): WebRun | null => {
   let best: WebRun | null = null;
   for (const from of new Set(pays.map((p) => p.d))) {
      const last = Date.parse(from) + (WEB_WEEK_DAYS - 1) * DAY;
      const week = pays.filter((p) => p.d >= from && Date.parse(p.d) <= last);
      const run = week.reduce<WebRun>((r, p) => ({ ...add(r, p.php), to: p.d > (r.to ?? from) ? p.d : (r.to ?? from) }), { d: from, n: 0, php: 0 });
      if (run.n >= WEB_RUN_MIN && (!best || run.n > best.n || (run.n === best.n && run.php > best.php))) best = run;
   }
   return best;
};

/** The days with three or more in one history, the most money first. No such day = their busiest week. Pure. */
export const webRuns = (rows: readonly Row[] | null | undefined): WebRun[] => {
   const by = new Map<string, WebRun>();
   const pays = paysOnce(rows, (amount, r) => amount < 0 && isWebPay(r));
   for (const p of pays) by.set(p.d, add(by.get(p.d) ?? { d: p.d, n: 0, php: 0 }, p.php));
   const days = [...by.values()].filter((r) => r.n >= WEB_RUN_MIN);
   const week = days.length ? null : busiestWeek(pays);
   return week ? [week] : biggestFirst(days);
};

/** The runs over several papers that can show the same days: the paper that shows most of a day counts, never the sum. A week
 *  is only said when no paper has a day with three. Pure. */
export const mostWebRuns = (papers: ReadonlyArray<readonly WebRun[]>): WebRun[] => {
   const by = new Map<string, WebRun>();
   const all = papers.flat();
   if (all.length && all.every((r) => r.to)) return [all.reduce((a, b) => (b.n > a.n || (b.n === a.n && b.php > a.php) ? b : a))];
   for (const r of all.filter((x) => !x.to)) {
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
      const [n, php, to] = [num(p.n), num(p.php), isoDay(p.to)];
      return d && n != null && n >= WEB_RUN_MIN && php != null && php > 0 ? [{ d, n, php, ...(to && to > d ? { to } : {}) }] : [];
   });

// ── words, for the team only ─────────────────────────────────────────────────
/** "5 on 17 Dec (₱450), 3 on 20 Dec (₱300) and 2 more", or "4 from 17 Dec to 22 Dec (₱380)". Pure. */
export const webRunsWords = (runs: readonly WebRun[]): string => {
   const shown = runs.slice(0, SHOWN).map((r) => `${r.n} ${r.to ? `from ${dayWords(r.d)} to ${dayWords(r.to)}` : `on ${dayWords(r.d)}`} (${peso(r.php)})`);
   const more = runs.length - shown.length;
   return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.join(' and ');
};

/** How the flag on a paper starts: that is how it is told from the other "may be betting" flags. */
const WEB_MAYBE = '🎰 May be betting: “Web Pay” payments';
/** The flag on a paper (GAMBLING_MAYBE_FLAG). betFind.ts paperSeen cuts it from ". Please" on. Pure. */
export const webMaybeDetail = (runs: readonly WebRun[]): string =>
   `${WEB_MAYBE} with no name, again and again: ${webRunsWords(runs)}. Online betting sites are often paid this way. Please ask for their GCash history as a PDF: it names who got each payment.`;
/** Is this flag the Web Pay one? Pure. */
export const isWebPayFind = (f: { code?: unknown; detail?: unknown }): boolean =>
   f.code === 'gambling_maybe' && typeof f.detail === 'string' && f.detail.startsWith(WEB_MAYBE);

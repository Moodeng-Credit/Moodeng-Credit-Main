// How much was bet, and is it a little or a lot (George 2026-12-22: "users with some betting, under a total of 1000
// pesos: it should warn us... create a loan hold instead of an outright rejection").
//
//   ₱1,000 or more in all  → held too, and asked first who it was for (George 2026-12-27, incomeDocGambling.ts); turned down
//                            automatically, as before that day, when gambling_ask_first is off
//   under ₱1,000 in all    → nobody is turned down: the team is warned and the loan waits for a person
//   amount not read        → the same as under: we don't turn someone down on an amount we never saw
//
// "In all" = money going OUT to betting. Money won back is said on the card, never added. The same history is often sent
// twice (sign-up and proof of income), so over several papers the biggest one counts, never the sum
// (app_private.betting_size does the same in SQL). The line is telegram_bot_settings.request_decline.gambling_hold_under
// (0 = off: any betting turns down, as before 2026-12-22).
//
// Pure, no imports.

export const SMALL_BETS_UNDER = 1000;
/** The setting that holds the line, next to the rule it belongs to: {"mode": "on", …, "gambling_hold_under": 1000}. */
export const BETS_SETTING_KEY = 'request_decline';

/** `php` = pesos bet that we could read; `open` = betting lines whose amount we could not. */
export type BetSize = {
   php: number;
   open: number;
   /** Pesos bet per day, for the lines whose day we know: tells new bets from ones a person accepted before (app_private.bet_php_after). */
   days?: BetDay[];
};
export type BetDay = { d: string; php: number };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The day in "2026-12-09 02:21 PM", "Dec 9, 2026 2:21 PM" or "9 December 2026". 12/09/2026 can be two days: null. Pure. */
export const dayIn = (text: string | null | undefined): string | null => {
   const t = text ?? '';
   const iso = /\b(20\d\d)-(\d\d)-(\d\d)/.exec(t);
   const md = /\b([a-z]{3})[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?,? (20\d\d)\b/i.exec(t);
   const dm = /\b(\d{1,2}) ([a-z]{3})[a-z]*\.?,? (20\d\d)\b/i.exec(t);
   const month = (m: string) => MONTHS.indexOf(m.toLowerCase()) + 1;
   const [y, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : md ? [+md[3], month(md[1]), +md[2]] : dm ? [+dm[3], month(dm[2]), +dm[1]] : [0, 0, 0];
   if (!y || !m || !d) return null;
   const at = new Date(Date.UTC(y, m - 1, d));
   return at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
};
/** Pesos per day, oldest first. An entry without a day we can read is left out: it then counts as new. Pure. */
export const betDays = (bets: ReadonlyArray<{ d?: string | null; php: number }>): BetDay[] => {
   const by = new Map<string, number>();
   for (const b of bets) {
      const d = dayIn(b.d);
      if (!d || !(b.php > 0)) continue;
      by.set(d, (by.get(d) ?? 0) + b.php);
   }
   return [...by]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(-120)
      .map(([d, php]) => ({ d, php: Math.round(php * 100) / 100 }));
};

/** The days of several reads: the same history is often sent twice, so the most seen on a day counts, never the sum. Pure. */
export const mergeDays = (reads: ReadonlyArray<ReadonlyArray<BetDay> | null | undefined>): BetDay[] => {
   const by = new Map<string, number>();
   for (const r of reads) for (const x of r ?? []) by.set(x.d, Math.max(by.get(x.d) ?? 0, x.php));
   return betDays([...by].map(([d, php]) => ({ d, php })));
};

/** telegram_bot_settings.request_decline → the line. A missing or broken setting reads as ₱1,000. Pure. */
export const smallBetsUnder = (setting: string | null | undefined): number => {
   try {
      const v = (JSON.parse(setting ?? '') as { gambling_hold_under?: unknown } | null)?.gambling_hold_under;
      return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : SMALL_BETS_UNDER;
   } catch {
      return SMALL_BETS_UNDER;
   }
};

/** The same setting: betting over the line is held and asked about before anybody says no. Only a clear true is on. Pure. */
export const askFirst = (setting: string | null | undefined): boolean => isOn(setting, 'gambling_ask_first');
/** The same setting: over the line is a no again, unless they look like an agent of a betting site (agentLook.ts, George
 *  2026-12-27). Goes before askFirst. Only a clear true is on. Pure. */
export const unlessAgent = (setting: string | null | undefined): boolean => isOn(setting, 'gambling_unless_agent');
const isOn = (setting: string | null | undefined, key: string): boolean => {
   try {
      return (JSON.parse(setting ?? '') as Record<string, unknown> | null)?.[key] === true;
   } catch {
      return false;
   }
};

/** Not proven to be at or over the line: a person decides. Pure. */
export const isSmallBetting = (size: BetSize | null | undefined, under: number = SMALL_BETS_UNDER): boolean =>
   under > 0 && (size?.php ?? 0) < under;

/** Several papers of one person: the biggest, because they are often the same history sent again. The days of all. Pure. */
export const biggestBet = (sizes: ReadonlyArray<BetSize | null | undefined>): BetSize | null => {
   const known = sizes.filter((s): s is BetSize => !!s);
   if (!known.length) return null;
   const { days: _own, ...most } = known.reduce((a, b) => (b.php > a.php || (b.php === a.php && b.open > a.open) ? b : a));
   const days = mergeDays(known.map((s) => s.days));
   return { ...most, ...(days.length ? { days } : {}) };
};

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** "₱80" · "₱80 or more (2 amounts not read)" · "amount not read" · "only money back from it, no bets seen". Pure. */
export const betWords = (size: BetSize | null | undefined): string => {
   if (!size || (size.php <= 0 && size.open)) return 'amount not read';
   // Every line was read and all of it came in: winnings, or money taken back out.
   if (size.php <= 0) return 'only money back from it, no bets seen';
   return size.open ? `${peso(size.php)} or more (${size.open} amount${size.open === 1 ? '' : 's'} not read)` : peso(size.php);
};
/** "₱100 on 2026-12-05, ₱60 on 2026-12-09". Pure. */
export const hiddenWords = (days: ReadonlyArray<{ d: string; php: number }>): string =>
   days.slice(0, 4).map((x) => `${peso(Number(x.php) || 0)} on ${x.d}`).join(', ') + (days.length > 4 ? ` and ${days.length - 4} more` : '');
/** What the team is told next to a small find. Pure. */
export const smallBetNote = (under: number = SMALL_BETS_UNDER): string => `Not over ${peso(under)} that we can see, so nobody is turned down: you decide.`;

const MONEY = /(?<![\d.,])(?:₱|PHP|Php|P)?\s?-?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?![\d.,])/g;
const CAME_IN = /\b(?:received|refund|winnings?|withdraw(?:al|n)?|cash ?out|payout)\b/i;
/**
 * The pesos on one line of a PDF's text: "2026-12-05 03:40 PM Payment to Play Zone # 20.00 88.40" is an amount and then
 * the balance after it. With one number there is no telling which of the two it is, so it counts as not read. Pure.
 */
export const amountOnLine = (line: string): number | null => {
   const found = [...line.matchAll(MONEY)].map((m) => Number(`${m[1].replace(/,/g, '')}.${m[2]}`));
   return found.length >= 2 ? found[0] : null;
};
/** Does this line say money came in (won or taken back out)? Pure. */
export const cameIn = (line: string): boolean => CAME_IN.test(line);

/**
 * Betting lines → what was bet. A line that says money came in is not a bet. The same bet on two screenshots that overlap
 * (same words, amount and printed time) counts once. Pure.
 */
export const sizeOfLines = (lines: ReadonlyArray<{ line: string; amount?: number | null; dir?: string | null; when?: string | null }>): BetSize => {
   const seen = new Set<string>();
   let php = 0;
   let open = 0;
   const dated: Array<{ d: string; php: number }> = [];
   for (const l of lines) {
      if (l.dir === 'in' || (l.dir !== 'out' && cameIn(l.line))) continue;
      const amount = typeof l.amount === 'number' && Number.isFinite(l.amount) && l.amount !== 0 ? Math.abs(l.amount) : null;
      if (amount == null) {
         open += 1;
         continue;
      }
      if (l.when) {
         const key = `${l.line}|${amount}|${l.when}`;
         if (seen.has(key)) continue;
         seen.add(key);
      }
      php += amount;
      dated.push({ d: `${l.when ?? ''} ${l.line}`, php: amount });
   }
   const days = betDays(dated);
   return { php: Math.round(php * 100) / 100, open, ...(days.length ? { days } : {}) };
};

/**
 * One statement (borrower_statements): what its rows add up to, or what was read on its photos and long PDFs, whichever
 * is more. Names with no amount anywhere count as one amount not read. Pure.
 */
export const statementBet = (s: { bet_total_php?: number | null; bet_by_day?: BetDay[] | null; page_capped?: boolean | null; files?: ReadonlyArray<{ bet?: BetSize | null }> | null }): BetSize => {
   const marks = (s.files ?? []).map((f) => f?.bet).filter((b): b is BetSize => !!b);
   const onFiles = { php: marks.reduce((a, b) => a + (Number(b.php) || 0), 0), open: marks.reduce((a, b) => a + (Number(b.open) || 0), 0) };
   const php = Math.max(0, Number(s.bet_total_php) || 0, onFiles.php);
   const days = mergeDays([Array.isArray(s.bet_by_day) ? s.bet_by_day : null, ...marks.map((b) => b.days)]);
   return { php, open: onFiles.open || (php > 0 && !(s.page_capped && !marks.length) ? 0 : 1), ...(days.length ? { days } : {}) };
};

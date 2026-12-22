// How much was bet, and is it a little or a lot (George 2026-12-22: "users with some betting, under a total of 1000
// pesos: it should warn us... create a loan hold instead of an outright rejection").
//
//   ₱1,000 or more in all  → as before (incomeDocGambling.ts, request_decline: turned down automatically)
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
export type BetSize = { php: number; open: number };

/** telegram_bot_settings.request_decline → the line. A missing or broken setting reads as ₱1,000. Pure. */
export const smallBetsUnder = (setting: string | null | undefined): number => {
   try {
      const v = (JSON.parse(setting ?? '') as { gambling_hold_under?: unknown } | null)?.gambling_hold_under;
      return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : SMALL_BETS_UNDER;
   } catch {
      return SMALL_BETS_UNDER;
   }
};

/** Not proven to be at or over the line: a person decides. Pure. */
export const isSmallBetting = (size: BetSize | null | undefined, under: number = SMALL_BETS_UNDER): boolean =>
   under > 0 && (size?.php ?? 0) < under;

/** Several papers of one person: the biggest, because they are often the same history sent again. Pure. */
export const biggestBet = (sizes: ReadonlyArray<BetSize | null | undefined>): BetSize | null => {
   const known = sizes.filter((s): s is BetSize => !!s);
   return known.length ? known.reduce((a, b) => (b.php > a.php || (b.php === a.php && b.open > a.open) ? b : a)) : null;
};

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
/** "₱80" · "₱80 or more (2 amounts not read)" · "amount not read" · "only money back from it, no bets seen". Pure. */
export const betWords = (size: BetSize | null | undefined): string => {
   if (!size || (size.php <= 0 && size.open)) return 'amount not read';
   // Every line was read and all of it came in: winnings, or money taken back out.
   if (size.php <= 0) return 'only money back from it, no bets seen';
   return size.open ? `${peso(size.php)} or more (${size.open} amount${size.open === 1 ? '' : 's'} not read)` : peso(size.php);
};
/** What the team is told next to a small find. Pure. */
export const smallBetNote = (under: number = SMALL_BETS_UNDER): string => `Not over ${peso(under)} that we can see, so nobody is turned down: you decide.`;

const MONEY = /(?<![\d.,])(?:₱|PHP|Php|P)?\s?-?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?![\d.,])/g;
const CAME_IN = /\b(?:received|refund|winnings?|withdraw(?:al|n)?|cash ?out|payout)\b/i;
/**
 * The pesos on one line of a PDF's text: "2026-12-06 02:21 PM Payment to Play Zone # 10.00 93.51" is an amount and then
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
   }
   return { php: Math.round(php * 100) / 100, open };
};

/**
 * One statement (borrower_statements): what its rows add up to, or what was read on its photos and long PDFs, whichever
 * is more. Names with no amount anywhere count as one amount not read. Pure.
 */
export const statementBet = (s: { bet_total_php?: number | null; page_capped?: boolean | null; files?: ReadonlyArray<{ bet?: BetSize | null }> | null }): BetSize => {
   const marks = (s.files ?? []).map((f) => f?.bet).filter((b): b is BetSize => !!b);
   const onFiles = { php: marks.reduce((a, b) => a + (Number(b.php) || 0), 0), open: marks.reduce((a, b) => a + (Number(b.open) || 0), 0) };
   const php = Math.max(0, Number(s.bet_total_php) || 0, onFiles.php);
   return { php, open: onFiles.open || (php > 0 && !(s.page_capped && !marks.length) ? 0 : 1) };
};

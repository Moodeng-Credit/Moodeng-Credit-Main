// Does the running balance of a list follow from row to row, and if not, whose fault is it? The one test of this: for the form (balanceFlags), for
// links (printedBreaks.ts) and for the dry calls (paperChecksRun.ts). Pure, no imports.
//
// A place counts only when nothing honest explains it. What does, learned from real papers (2026-12-12 and 2026-12-31):
//   order       GCash prints a payment one row BEFORE the cash-in that paid for it. The rows around the place can be put in an order that follows.
//   not moved   a payment that was not taken from this balance (a credit line, a linked bank, a voucher): the balance is right not to move. Only for
//               money OUT: money in that never reaches the balance is not explained by anything.
//   small       a row of 0.00 or 0.01, the daily interest of a bank.
//   no balance  the amount that is missing is on a row next to it that prints no balance.
//   two lists   two accounts printed in one list: each list follows by itself, and they take turns. (splitAccounts in docAccounts.ts parts accounts by the
//               bank or number printed on a page. In one list no row says whose it is: only the balances do.)
// What is left: the balance moves by an amount no row has. With the text of the PDF (no AI in it) the last question can be answered: does the file have
// that row and our reader lost it, or is it really not printed?
//
// An edit can't hide behind this: a changed number still leaves a balance that follows from nothing.
export const BALANCE_SLACK = 1;
const CENT = 0.005;
/** The most rows put in another order, and the most tries of one search: many equal rows could give millions of orders. */
const ORDER_WINDOW = 14;
const ORDER_TRIES = 20_000;
/** Lists in one: no more than this, each with this many rows, and they take turns at least this often. */
const LISTS = 3;
const LIST_ROWS = 3;
const LIST_TURNS = 3;

export type BalanceRow = { date: string; amount: number; balance: number | null };
type Row = { amount: number; balance: number };
export type Cause = 'order' | 'not_moved' | 'small' | 'no_balance' | 'two_lists';
/** One place nothing explains. `before` → `after` in the order of time, with a row of `amount`; `missing` = what the balance moved by without a row. */
export type BalanceBreak = { at: string; i: number; before: number; amount: number; after: number; missing: number };
export type BalancePlaces = { breaks: BalanceBreak[]; explained: number; causes: Partial<Record<Cause, number>>; /** Rows that did not move the balance. */ still: number[] };

const steps = (from: number, r: Row, slack = BALANCE_SLACK) => Math.abs(Math.abs(r.balance - from) - Math.abs(r.amount)) <= slack;
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Can these rows be put in an order where each balance follows, from `start` (null = anywhere) to a balance `done` accepts? By the size of the amount
 * only: the text of a PDF has no columns, so our reader guesses in or out, and in a swapped pair that guess is put right from the wrong row.
 */
const inSomeOrder = (rows: Row[], start: number | null, done: (end: number) => boolean): boolean => {
   const used = rows.map(() => false);
   let tries = 0;
   const go = (state: number | null, left: number): boolean => {
      if (!left) return state !== null && done(state);
      const seen = new Set<string>();
      for (let k = 0; k < rows.length; k++) {
         const r = rows[k];
         if (used[k] || (state !== null && !steps(state, r))) continue;
         // The same row twice is one choice.
         const same = `${r.balance}|${Math.abs(r.amount)}`;
         if (seen.has(same)) continue;
         seen.add(same);
         if (++tries > ORDER_TRIES) return false;
         used[k] = true;
         if (go(r.balance, left - 1)) return true;
         used[k] = false;
      }
      return false;
   };
   return go(start, rows.length);
};
const dayNumber = (date: string) => Math.floor(Date.parse(String(date ?? '').slice(0, 10)) / 86_400_000);
/**
 * The shortest run of rows around `at` that is only out of order: its first and last row, or null. Same day or the next. `open` = the run may also be
 * the top or the bottom of the list, where nothing says what came before or after it: a weaker reason, so it is asked last.
 */
const reordered = (tx: BalanceRow[], at: number, open: boolean): [number, number] | null => {
   for (let size = 1; size <= ORDER_WINDOW; size++) {
      for (let from = at; from >= Math.max(0, at - size + 1); from--) {
         const end = from + size - 1;
         if (end >= tx.length) continue;
         const rows = tx.slice(from, end + 1);
         const day = dayNumber(rows[0].date);
         if (rows.some((r) => r.balance == null || !(Math.abs(dayNumber(r.date) - day) <= 1))) continue;
         const before = from > 0 && tx[from - 1].balance != null ? (tx[from - 1] as Row) : null;
         const next = tx[end + 1]?.balance != null ? (tx[end + 1] as Row) : null;
         if (!open && (!before || !next)) continue;
         // Oldest on top: from the row above to the row below. Newest on top: the other way round.
         if (inSomeOrder(rows as Row[], before?.balance ?? null, (e) => !next || steps(e, next))) return [from, end];
         if (inSomeOrder(rows as Row[], next?.balance ?? null, (e) => !before || steps(e, before))) return [from, end];
      }
   }
   return null;
};
/** Is the newest row on top? By the steps that only fit one way. */
export const newestOnTop = (tx: BalanceRow[]): boolean => {
   let [down, up] = [0, 0];
   for (let i = 1; i < tx.length; i++) {
      const [a, b] = [tx[i - 1], tx[i]];
      if (a.balance == null || b.balance == null || Math.abs(a.balance - b.balance) < CENT) continue;
      if (steps(a.balance, b as Row)) down++;
      if (steps(b.balance, a as Row)) up++;
   }
   // The same amount in and out all the time fits both ways: then the days say it.
   return up === down ? tx.length > 1 && tx[0].date > tx[tx.length - 1].date : up > down;
};
/** Two or three lists that take turns, each following by itself: is that the whole list? */
const takeTurns = (rows: Row[]): boolean => {
   const lists: Array<{ end: number; rows: number }> = [];
   let now = -1;
   let turns = 0;
   for (const r of rows) {
      const fits = (k: number) => k >= 0 && steps(lists[k].end, r);
      const k = fits(now) ? now : lists.findIndex((_l, n) => fits(n));
      if (k < 0) {
         if (lists.length === LISTS) return false;
         lists.push({ end: r.balance, rows: 1 });
      } else {
         lists[k].end = r.balance;
         lists[k].rows++;
      }
      const at = k < 0 ? lists.length - 1 : k;
      if (now >= 0 && at !== now) turns++;
      now = at;
   }
   return lists.length > 1 && turns >= LIST_TURNS && lists.every((l) => l.rows >= LIST_ROWS);
};
/** The rows without a balance that stand next to row `i`, up to four each way. */
const bareNextTo = (tx: BalanceRow[], i: number): number[] => {
   const out: number[] = [];
   for (let k = i + 1; k < Math.min(tx.length, i + 5) && tx[k].balance == null; k++) out.push(tx[k].amount);
   for (let k = i - 2; k >= Math.max(0, i - 6) && tx[k].balance == null; k--) out.push(tx[k].amount);
   return out.slice(0, 6);
};
const someSum = (amounts: number[], wanted: number): boolean => {
   for (let mask = 1; mask < 1 << amounts.length; mask++) {
      const sum = amounts.reduce((n, a, k) => (mask & (1 << k) ? n + a : n), 0);
      if (Math.abs(Math.abs(sum) - Math.abs(wanted)) <= CENT) return true;
   }
   return false;
};

/** The places where the balance does not follow from the row next to it, and why. Pure. */
export const balancePlaces = (tx: BalanceRow[]): BalancePlaces => {
   const follows = (i: number): boolean => {
      const prev = tx[i - 1].balance;
      const cur = tx[i].balance;
      if (prev == null || cur == null) return true;
      // Newest-first exports (GCash) run the other way; accept either direction.
      return Math.abs(prev + tx[i].amount - cur) <= BALANCE_SLACK || Math.abs(cur + tx[i - 1].amount - prev) <= BALANCE_SLACK;
   };
   const off = tx.flatMap((_t, i) => (i > 0 && !follows(i) ? [i] : []));
   const why = new Map<number, Cause>();
   const byOrder = (open: boolean) => {
      for (const i of off) {
         if (why.has(i)) continue;
         // The run may start above: a swapped pair's first row can follow from the row before it by chance (same balance before
         // and after), so the pair that fails is the next one.
         const run = reordered(tx, i, open);
         // The row after the run was checked against it.
         if (run) for (const k of off) if (k >= run[0] && k <= run[1] + 1 && !why.has(k)) why.set(k, 'order');
      }
   };
   byOrder(false);
   const up = newestOnTop(tx);
   const still: number[] = [];
   /** In the order of time: the balance before, and the row that came after it. */
   const step = (i: number): { from: number; row: Row; k: number } => {
      const k = up ? i - 1 : i;
      return { from: tx[up ? i : i - 1].balance as number, row: tx[k] as Row, k };
   };
   for (const i of off) {
      if (why.has(i)) continue;
      const { from, row, k } = step(i);
      if (Math.abs(row.amount) <= 0.01 + CENT) why.set(i, 'small');
      else if (Math.abs(row.balance - from) < CENT && row.amount < 0) {
         why.set(i, 'not_moved');
         still.push(k);
      } else if ([row.amount, -row.amount].some((a) => someSum(bareNextTo(tx, i), row.balance - from - a))) why.set(i, 'no_balance');
   }
   byOrder(true);
   if (off.some((i) => !why.has(i))) {
      const inTime = tx.flatMap((t, k) => (t.balance == null || Math.abs(t.amount) <= 0.01 + CENT || still.includes(k) ? [] : [t as Row]));
      if (takeTurns(up ? inTime.reverse() : inTime)) for (const i of off) if (!why.has(i)) why.set(i, 'two_lists');
   }
   const causes: BalancePlaces['causes'] = {};
   for (const c of why.values()) causes[c] = (causes[c] ?? 0) + 1;
   return {
      breaks: off
         .filter((i) => !why.has(i))
         .map((i) => {
            const { from, row } = step(i);
            return { at: `T${i + 1}`, i, before: from, amount: row.amount, after: row.balance, missing: round2(row.balance - from - row.amount) };
         }),
      explained: why.size,
      causes,
      still
   };
};
/** Only the rows ("T5") that follow from nothing. Pure. */
export const balanceBreakRefs = (tx: BalanceRow[]): string[] => balancePlaces(tx).breaks.map((b) => b.at);

// ── held against the text inside the PDF ─────────────────────────────────────────────────────────────────────
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const DAY = /\b(\d{4})-(\d{2})-(\d{2})\b|\b([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}),? (\d{4})\b|\b(\d{1,2}) ([A-Z][a-z]{2})[a-z]*\.?,? (\d{4})\b/;
/** The day printed in a line, as 2026-12-05, or null. 05/12/2026 can be two days, so it is none. Pure. */
export const dayIn = (line: string): string | null => {
   const m = DAY.exec(line);
   if (!m) return null;
   const month = m[2] ? Number(m[2]) : MONTHS.indexOf((m[4] ?? m[8]).toLowerCase()) + 1;
   const [y, d] = [Number(m[1] ?? m[6] ?? m[9]), Number(m[3] ?? m[5] ?? m[7])];
   const day = new Date(Date.UTC(y, month - 1, d));
   return month > 0 && day.getUTCMonth() === month - 1 && day.getUTCDate() === d ? day.toISOString().slice(0, 10) : null;
};
/** Every amount of money in the text with its place. Pure. */
export const moneyAt = (text: string): Array<{ value: number; at: number }> =>
   [...text.matchAll(/(?<![\d.,])(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?![\d.,]*\d)/g)].map((m) => ({ value: Number(m[0].replace(/,/g, '')), at: m.index }));
/** Every amount of money in the text, in its order: "1,234.50", "76.00". A reference number has no cents. Pure. */
export const moneyIn = (text: string): string[] => moneyAt(text).map((m) => m.value.toFixed(2));
const cents = (n: number) => Math.abs(n).toFixed(2);
/**
 * printed   both rows stand in the file right after each other, exactly so, and no row anywhere in it makes the step: the paper itself does not add up
 * lost      the file has the row (or up to four) that makes the step, and our list has not: our reader dropped it
 * misread   the file does not have our numbers like that: our reader copied one wrong
 */
export type InText = 'printed' | 'lost' | 'misread';
export type CheckedBreak = BalanceBreak & { text: InText; /** How many rows our reader dropped there. */ rows?: number };
/** What the text of the PDF says about each of these places. An empty text = no answer, null. Pure. */
export const breaksInText = (tx: BalanceRow[], breaks: readonly BalanceBreak[], text: string): CheckedBreak[] | null => {
   const printed = moneyIn(text);
   if (!printed.length) return null;
   const fours = new Set(printed.map((_m, k) => printed.slice(k, k + 4).join('|')));
   const stands = (a: BalanceRow, b: BalanceRow) => fours.has([a.amount, a.balance as number, b.amount, b.balance as number].map(cents).join('|'));
   // The rows of the file that are not in our list: an amount with the balance right after it.
   const ours = new Map<string, number>();
   for (const t of tx) if (t.balance != null) ours.set(`${cents(t.amount)}|${cents(t.balance)}`, (ours.get(`${cents(t.amount)}|${cents(t.balance)}`) ?? 0) + 1);
   const others: Row[] = [];
   for (let k = 0; k + 1 < printed.length; k++) {
      const key = `${printed[k]}|${printed[k + 1]}`;
      const left = ours.get(key) ?? 0;
      if (left) ours.set(key, left - 1);
      else others.push({ amount: Number(printed[k]), balance: Number(printed[k + 1]) });
   }
   const way = (from: number, to: BalanceBreak, depth: number, used: ReadonlySet<Row>): number | null => {
      if (used.size && steps(from, { amount: to.amount, balance: to.after }, CENT)) return used.size;
      if (depth === 0) return null;
      for (const r of others) {
         if (used.has(r) || r.amount < CENT || !steps(from, r, CENT)) continue;
         const n = way(r.balance, to, depth - 1, new Set([...used, r]));
         if (n) return n;
      }
      return null;
   };
   return breaks.map((b) => {
      const rows = way(b.before, b, 4, new Set());
      if (rows) return { ...b, text: 'lost' as const, rows };
      const [a, c] = [tx[b.i - 1], tx[b.i]];
      return { ...b, text: stands(a, c) || stands(c, a) ? ('printed' as const) : ('misread' as const) };
   });
};

type Worded = BalanceRow & { description?: string };
/** Longer lists than this are paired one by one: the table below would get too big. */
const ALIGN_ROWS = 2_500;
/**
 * Which printed row each of ours is, when the same amount and balance come again and again (a wallet that goes to 0.06 ten times a day) and one of
 * them is lost: the most rows in the order of the file, and of equal ones those with the same day and words. One of ours that is out of order has none.
 */
const aligned = (tx: Worded[], printed: string[], linesOf: (k: number) => string): Array<number | undefined> => {
   const wanted = new Set(tx.map((t) => (t.balance == null ? '' : `${cents(t.amount)}|${cents(t.balance)}`)));
   const pairs = printed.flatMap((m, k) => (k + 1 < printed.length && wanted.has(`${m}|${printed[k + 1]}`) ? [{ k, key: `${m}|${printed[k + 1]}` }] : []));
   const days = pairs.map((p) => dayIn(linesOf(p.k)));
   const lines = pairs.map((p) => linesOf(p.k).toLowerCase());
   const run = (rows: Worded[]): { score: number; spots: Array<number | undefined> } => {
      const [n, m] = [rows.length, pairs.length];
      const best = new Uint32Array((n + 1) * (m + 1));
      const keys = rows.map((t) => (t.balance == null ? null : `${cents(t.amount)}|${cents(t.balance)}`));
      const words = rows.map((t) => (t.description ?? '').toLowerCase().match(/[\p{L}]{3,}/gu) ?? []);
      const worth = (a: number, b: number) => (keys[a] !== pairs[b].key ? 0 : 8 + (days[b] === rows[a].date.slice(0, 10) ? 2 : 0) + (words[a].length && words[a].filter((w) => lines[b].includes(w)).length * 2 > words[a].length ? 1 : 0));
      for (let a = n - 1; a >= 0; a--)
         for (let b = m - 1; b >= 0; b--) {
            const at = a * (m + 1) + b;
            const w = worth(a, b);
            best[at] = Math.max(best[at + m + 1], best[at + 1], w ? w + best[at + m + 2] : 0);
         }
      const spots: Array<number | undefined> = rows.map(() => undefined);
      for (let a = 0, b = 0; a < n && b < m; ) {
         const at = a * (m + 1) + b;
         const w = worth(a, b);
         if (w && best[at] === w + best[at + m + 2]) spots[a++] = pairs[b++].k;
         else if (best[at] === best[at + m + 1]) a++;
         else b++;
      }
      return { score: best[0], spots };
   };
   const down = run(tx);
   const up = run([...tx].reverse());
   return down.score >= up.score ? down.spots : up.spots.reverse();
};
/**
 * Our rows as the file prints them, by their place in the text (an amount with its balance), or null when it does not have most of them. Our reader, or
 * a day that can't be sorted, may have put a row somewhere else: that is no place, and a place next to it must not be hidden by it. `spots` = where
 * each row's amount stands among all the amounts of the text (moneyAt). Pure.
 */
export const fileOrder = (tx: Worded[], text: string): { order: number[]; spots: Array<number | undefined> } | null => {
   const money = moneyAt(text);
   const printed = money.map((m) => cents(m.value));
   const at = new Map<string, number[]>();
   for (let k = 0; k + 1 < printed.length; k++) at.set(`${printed[k]}|${printed[k + 1]}`, [...(at.get(`${printed[k]}|${printed[k + 1]}`) ?? []), k]);
   const times = new Map<string, number>();
   for (const t of tx) if (t.balance != null) times.set(`${cents(t.amount)}|${cents(t.balance)}`, (times.get(`${cents(t.amount)}|${cents(t.balance)}`) ?? 0) + 1);
   // Which of several equal ones is ours is only a question when the file has more of them than we have.
   const unsure = tx.length <= ALIGN_ROWS && [...times].some(([key, n]) => n < (at.get(key)?.length ?? 0));
   const lineOf = (k: number) => {
      const end = text.indexOf('\n', money[k].at);
      return text.slice(text.lastIndexOf('\n', money[k].at) + 1, end < 0 ? text.length : end);
   };
   const spots = unsure ? aligned(tx, printed, lineOf) : tx.map(() => undefined);
   const taken = new Set(spots);
   tx.forEach((t, i) => {
      if (spots[i] === undefined && t.balance != null) spots[i] = at.get(`${cents(t.amount)}|${cents(t.balance)}`)?.find((k) => !taken.has(k));
      taken.add(spots[i]);
   });
   if (spots.filter((s) => s !== undefined).length < 0.8 * tx.length) return null;
   let last = -1;
   // One we can't find stays behind the row it came after.
   const place = spots.map((s) => (last = s ?? last));
   return { order: tx.map((_t, k) => k).sort((a, b) => place[a] - place[b] || a - b), spots };
};
/**
 * The places of these rows, with the text of the PDF when there is one ('' = none): in the order of the file, and each held against it. `rows` = the
 * list the places are about; `at` names a row by its number in our own list. Pure.
 */
export const placesWithText = <T extends BalanceRow>(tx: T[], text: string): { rows: T[]; places: BalancePlaces; checked: CheckedBreak[] | null } => {
   const order = text ? (fileOrder(tx, text)?.order ?? null) : null;
   const rows = order ? order.map((k) => tx[k]) : tx;
   const places = balancePlaces(rows);
   const checked = text ? breaksInText(rows, places.breaks, text) : null;
   if (!order) return { rows, places, checked };
   const named = <B extends BalanceBreak>(b: B): B => ({ ...b, at: `T${order[b.i] + 1}` });
   return { rows, places: { ...places, breaks: places.breaks.map(named), still: places.still.map((k) => order[k]) }, checked: checked && checked.map(named) };
};

/** Between the texts of two PDFs of one send. */
export const NEXT_FILE = '\n\f\n';
/**
 * Is this the text of GCash's own PDF, "GCash Transaction History"? By what the file prints at its top, never by what our reader thinks the bank is:
 * the title on a line of its own, and under it the heads of the columns. Pure.
 */
export const isGcashList = (text: string): boolean => {
   const top = text.split('\n').filter((l) => l.trim()).slice(0, 14);
   const title = top.findIndex((l) => /^\s*GCash Transaction History\b/i.test(l));
   const heads = top.slice(title + 1).join(' ');
   return title >= 0 && ['description', 'reference', 'debit', 'credit', 'balance'].every((w) => new RegExp(`\\b${w}\\b`, 'i').test(heads));
};
/**
 * The places that stand in GCash's own PDF. GCash's list does not print every movement: seen on a real one (2027-01-01), a refund, money in and a payment
 * without a row, in both directions, with the stripes of the table unbroken. So there it is no sign of a change. A changed number can't be told from
 * a missing row on such a list, so there is no exception: a person looks at all of them. Pure.
 */
export const onGcashList = (rows: readonly BalanceRow[], breaks: readonly BalanceBreak[], text: string): BalanceBreak[] => {
   const lists = breaks.length ? text.split('\f').filter(isGcashList) : [];
   if (!lists.length) return [];
   const fours = new Set(lists.flatMap((t) => moneyIn(t).map((_m, k, all) => all.slice(k, k + 4).join('|'))));
   const four = (a: BalanceRow, b: BalanceRow) => [a.amount, a.balance as number, b.amount, b.balance as number].map(cents).join('|');
   return breaks.filter((b) => fours.has(four(rows[b.i - 1], rows[b.i])) || fours.has(four(rows[b.i], rows[b.i - 1])));
};
/** Money that moved and has no row in GCash's list (a person looks: it can be anything). The flag of its own, never "running_balance". */
export const GCASH_LIST_GAPS = 'gcash_list_gaps';
/** In the team's words, for the form and for links. Pure. */
export const gcashGapsLine = (places: readonly BalanceBreak[]): string => {
   const sum = (sign: 1 | -1) => Math.abs(round2(places.reduce((n, b) => (Math.sign(b.missing) === sign ? n + b.missing : n), 0)));
   const [out, into] = [sum(-1), sum(1)];
   const said = [out ? `${php(out)} went out` : '', into ? `${php(into)} came in` : ''].filter(Boolean).join(' and ');
   return `GCash’s list leaves some movements out: at ${places.length} places the balance moves with no row. ${said} that the list does not show.`;
};

const php = (n: number) => `${n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "from 4,858.81 to 3,858.81 with a row of −500.00: 500.00 has no row". The sign of the amount is our reader's: the smaller gap of the two is the one said. */
export const breakWords = (b: BalanceBreak): string => {
   const gap = Math.min(Math.abs(b.missing), Math.abs(b.after - b.before + b.amount));
   return `from ${php(b.before)} to ${php(b.after)} with a row of ${b.amount > 0 ? '+' : ''}${php(b.amount)}: ${php(gap)} has no row`;
};
/** All of them in one sentence, the first three with their numbers. Pure. */
export const breaksLine = (breaks: readonly BalanceBreak[]): string => `The balance goes ${breaks.slice(0, 3).map(breakWords).join('; ')}${breaks.length > 3 ? `; and ${breaks.length - 3} more places` : ''}.`;

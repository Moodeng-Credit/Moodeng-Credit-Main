// Rows our reader lost, put back from the text inside the PDF (2026-12-31).
//
// A long GCash history is read by the AI in pieces, and rows went missing: 35 on one real paper. The PDF still has them, letter for letter. A lost row
// holds up an honest person (rows_incomplete), and it can be the very bet we look for. So what the file prints is put back in code, no AI in it.
//
// A row is only put back when the balance proves it: it stands in the file between two rows we have, and from the balance above it, over it, to the
// balance below it, every step fits to the centavo. The same way one wrong digit of ours is put right. Nothing is ever taken from a photo or a scan.
// Pure, no I/O.
import { balancePlaces, type BalanceRow, DAY, dayIn, fileOrder, moneyAt, newestOnTop } from './balanceOrder.ts';

export type TextRow = BalanceRow & { description: string; page: number; source_text: string };
export type TextPage = { page: number; text: string };
type Printed = { amount: number; balance: number; k: number };

const CENT = 0.005;
/** Rows missing in one place, and the most tries for it. */
const MOST = 60;
const TRIES = 5_000;
const fits = (from: number, r: { amount: number; balance: number }) => Math.abs(Math.abs(r.balance - from) - Math.abs(r.amount)) <= CENT;

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
const MONEY = /(?<![\d.,])(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?![\d.,]*\d)/;

/** The longest way over these printed rows, in their order, from one balance to the row that follows: every one of them fits. Empty = none. */
const wayOver = (from: number, printed: Printed[], to: { amount: number; balance: number }): Printed[] => {
   let best: Printed[] = [];
   let tries = 0;
   const go = (at: number, balance: number, taken: Printed[]) => {
      if (taken.length > best.length && fits(balance, to)) best = taken;
      for (let n = at; n < printed.length && taken.length + printed.length - n > best.length; n++) {
         if (++tries > TRIES) return;
         // A row's own two numbers are never also part of the next one.
         if (printed[n].amount < CENT || !fits(balance, printed[n]) || (taken.length && Math.abs(printed[n].k - taken[taken.length - 1].k) < 2)) continue;
         go(n + 1, printed[n].balance, [...taken, printed[n]]);
      }
   };
   go(0, from, []);
   return best;
};

/**
 * These rows with the ones that only the file has, and `added` / `fixed` = how many were put back, and how many of ours got the number of the file.
 * The same list comes back when there is no text, when the file's rows are not ours, or when nothing is missing. Pure.
 */
export const withLostRows = <T extends TextRow>(tx: T[], pages: readonly TextPage[]): { rows: T[]; added: number; fixed: number } => {
   const none = { rows: tx, added: 0, fixed: 0 };
   const text = pages.map((p) => p.text).join('\n');
   const found = tx.length > 1 && text ? fileOrder(tx, text) : null;
   if (!found) return none;
   const money = moneyAt(text);
   const { order, spots } = found;
   const up = newestOnTop(order.map((k) => tx[k]));
   const lineAt = (at: number): { lines: string[]; n: number; page: number } => {
      let start = 0;
      for (const p of pages) {
         if (at < start + p.text.length + 1) {
            const n = p.text.slice(0, at - start).split('\n').length - 1;
            return { lines: p.text.split('\n'), n, page: p.page };
         }
         start += p.text.length + 1;
      }
      return { lines: [], n: 0, page: 1 };
   };
   /** One printed row as a row of the list: its day and words from its line, or from the lines without money next to it (a long name wraps). */
   const asRow = (p: Printed, from: number, near: [T, T]): T | null => {
      const { lines, n, page } = lineAt(money[p.k].at);
      const bare = (i: number) => (lines[i] !== undefined && !MONEY.test(lines[i]) ? flat(lines[i]) : '');
      const own = flat(lines[n] ?? '');
      const words = (s: string) => flat(s.replace(new RegExp(DAY.source, 'g'), ' ').replace(new RegExp(MONEY.source, 'g'), ' ').replace(/\b\d{1,2}:\d{2}(:\d{2})?\s*([AP]M)?\b/gi, ' ').replace(/\b(\d{13}|[AP]M)\b/g, ' '));
      const below = [bare(n + 1), bare(n + 1) && bare(n + 2)].filter((l) => l && !dayIn(l));
      const above = /[a-z]{2}/i.test(words(own)) && dayIn(own) ? [] : [bare(n - 1)].filter(Boolean);
      const printed = [...above, own, ...below];
      const date = dayIn(own) ?? printed.map(dayIn).find(Boolean) ?? (near[0].date.slice(0, 10) === near[1].date.slice(0, 10) ? near[0].date.slice(0, 10) : null);
      if (!date) return null;
      return { date, description: words(printed.join(' ')).slice(0, 200), amount: p.balance < from ? -p.amount : p.amount, balance: p.balance, page, source_text: printed.join(' ').slice(0, 300) } as T;
   };
   /** Rows to put in, by the row of ours they come after in the order of time. */
   const after = new Map<number, T[]>();
   const better = new Map<number, T>();
   /** Rows of ours without a balance (from a screenshot of the same days) that the file has too: the file's row takes their place, never a second one. */
   const swapped = new Set<number>();
   let added = 0;
   const placed = order.filter((k) => spots[k] !== undefined);
   for (let n = 1; n < placed.length; n++) {
      const [upper, lower] = [placed[n - 1], placed[n]];
      const [a, b] = [spots[upper] as number, spots[lower] as number];
      if (b - a < 4) continue;
      const between: Printed[] = [];
      for (let k = a + 2; k + 1 < b && between.length <= MOST * 2; k++) between.push({ amount: money[k].value, balance: money[k + 1].value, k });
      if (between.length > MOST * 2) continue;
      const [early, late] = up ? [lower, upper] : [upper, lower];
      const way = wayOver(tx[early].balance as number, up ? between.reverse() : between, tx[late] as { amount: number; balance: number });
      if (!way.length) continue;
      let from = tx[early].balance as number;
      const made = way.map((p) => {
         const row = asRow(p, from, [tx[early], tx[late]]);
         from = p.balance;
         return row;
      });
      if (made.some((r) => !r)) continue;
      const rows = made as T[];
      // Ours between the two that the file does not have like that: as many as the file has, each with one of its two numbers = ours, copied wrong.
      const ours = order.slice(order.indexOf(upper) + 1, order.indexOf(lower));
      if (up) ours.reverse();
      if (ours.length) {
         const same = ours.length === rows.length && ours.every((k, i) => Math.abs(Math.abs(tx[k].amount) - Math.abs(rows[i].amount)) < CENT || (tx[k].balance != null && Math.abs((tx[k].balance as number) - (rows[i].balance as number)) < CENT));
         if (same) ours.forEach((k, i) => better.set(k, { ...tx[k], amount: rows[i].amount, balance: rows[i].balance }));
         continue;
      }
      for (const r of rows) {
         const twin = tx.findIndex((t, k) => t.balance == null && !swapped.has(k) && t.date.slice(0, 10) === r.date && Math.abs(Math.abs(t.amount) - Math.abs(r.amount)) < CENT);
         if (twin >= 0) swapped.add(twin);
         else added++;
      }
      after.set(early, rows);
   }
   if (!added && !better.size && !swapped.size) return none;
   // Their place in our own list, which may run the other way or have the two apart.
   const oldestOnTop = !newestOnTop(tx);
   const rows = tx.flatMap((t, k) => {
      const own = swapped.has(k) ? [] : [better.get(k) ?? t];
      const more = after.get(k) ?? [];
      return oldestOnTop ? [...own, ...more] : [...[...more].reverse(), ...own];
   });
   // Never worse than before, in the order of the file.
   const breaks = (l: T[]) => balancePlaces(fileOrder(l, text)?.order.map((k) => l[k]) ?? l).breaks.length;
   if (breaks(rows) > breaks(tx)) return none;
   return { rows, added, fixed: better.size + swapped.size };
};

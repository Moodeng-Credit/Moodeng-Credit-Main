// Two real rows that look the same, thrown away as copies (2026-12-28).
//
// Screenshots of one history overlap, so a row that a second photo shows again is kept once (incomeDocs.ts mergeExtracted).
// A bank app that prints no balance on its rows and the same words on every transfer gives no way to tell a copy from a
// second transfer of the same amount on the same day. Some real ones were dropped, and less money went out than did.
//
// The balance at the end can prove it: counted back from there, an account with a row missing goes below zero. Then the least
// money that keeps it at zero or above is put back, only from rows that were really read and dropped. That is a floor, not a
// full read: there can be more. Nothing to prove it with, or no way to make it fit: nothing changes. Pure.
type Row = { date: string; amount: number; description: string; balance: number | null; page: number };

const MAX_WAYS = 20_000;
const cents = (n: number) => Math.round(n * 100);
const sameRow = (t: Row) => `${t.date}|${t.amount}|${t.description.trim().toLowerCase()}`;

/** `kept` and `dropped` (as copies) from the same reads, `closing` = the balance after the newest row. Pure. */
export const rowsToPutBack = <T extends Row>(kept: readonly T[], dropped: readonly T[], closing: number | null): T[] => {
   if (closing == null || closing < 0 || !dropped.length || [...kept, ...dropped].some((t) => t.balance != null || !t.date)) return [];
   // Only a row that one page shows twice: there it is sure that two of them exist.
   const onPage = new Map<string, number>();
   for (const t of [...kept, ...dropped]) onPage.set(`${t.page}|${sameRow(t)}`, (onPage.get(`${t.page}|${sameRow(t)}`) ?? 0) + 1);
   const twice = new Set([...onPage].filter(([, n]) => n > 1).map(([k]) => k.slice(k.indexOf('|') + 1)));
   const groups = new Map<string, T[]>();
   for (const t of dropped) if (t.amount < 0 && twice.has(sameRow(t))) groups.set(sameRow(t), [...(groups.get(sameRow(t)) ?? []), t]);
   const rows = [...groups.values()];
   if (!rows.length || rows.reduce((n, g) => n * (g.length + 1), 1) > MAX_WAYS) return [];

   // The balance before the first row of each day (the order inside a day is not known), counted back from the end.
   const days = [...new Set(kept.map((t) => t.date))].sort().reverse();
   let left = cents(closing);
   const short: Array<{ day: string; by: number }> = [];
   for (const day of days) {
      for (const t of kept) if (t.date === day) left -= cents(t.amount);
      if (left < 0) short.push({ day, by: -left });
   }
   if (!short.length) return [];

   let best: { php: number; n: number; take: number[] } | null = null;
   const take = rows.map(() => 0);
   const tryFrom = (i: number, php: number, n: number): void => {
      if (best && (php > best.php || (php === best.php && n >= best.n))) return;
      if (i === rows.length) {
         const enough = short.every(({ day, by }) => rows.reduce((s, g, k) => (g[0].date >= day ? s - cents(g[0].amount) * take[k] : s), 0) >= by);
         if (enough) best = { php, n, take: [...take] };
         return;
      }
      for (let k = 0; k <= rows[i].length; k++) {
         take[i] = k;
         tryFrom(i + 1, php - cents(rows[i][0].amount) * k, n + k);
      }
      take[i] = 0;
   };
   tryFrom(0, 0, 0);
   const found = best as { take: number[] } | null;
   return found ? rows.flatMap((g, i) => g.slice(0, found.take[i])) : [];
};

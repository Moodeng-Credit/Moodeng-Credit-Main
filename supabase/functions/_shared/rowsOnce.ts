// One payment is one row, whichever file it came in (2026-12-31).
//
// Two months sent as a PDF with screenshots of the same days: every row was read from both, the PDF's with its balance and the
// screenshot's without, and the two never matched. The pay of one day was counted twice, so the income was too high.
//
// THE SAME ROW: the same day and the same amount (in or out), on another page or in another file, and then the first of these
// that both of them print decides:
//   1. the balance after it: equal = the same row, unless the number AND the time both differ; another balance = another payment
//   2. its transaction number: the same = the same row; another = another payment
//   3. its time: the same minute = the same row, however it is worded; another = another payment
//   4. nothing of that on both: the words. Two rows without a balance must have the same words. A row with a balance (a statement)
//      and one without (an app screen): all the words of the shorter one are in the longer one, two words or more.
// Twice on ONE page is always two payments: a page is matched one row to one row, so ten equal payments stay ten when a
// screenshot shows five of them again. Two pages of ONE PDF do not overlap: the same amount and balance twice a day is two payments there too (a wallet
// that goes to 0.06 again and again), unless both print the same transaction number. Not known: a statement and a screen that share no number, time or words stay two rows.
// THE TOP OF A SCREENSHOT (2026-12-31): its first rows can have their date line above the picture. Such a row carries the day of the rows
// under it (date_unsure "near", historyDates.ts), which is the wrong day, so it matched nothing and was counted again. It is the same row
// as one of another picture, up to a week away, when the amount and the words are the same and the time or the number too.
// Pure, no imports.
export type OnceRow = { date: string; amount: number; description: string; balance: number | null; page: number; source_text?: string; date_unsure?: unknown };

const TIME = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*([ap])?\.?(?:m\b)?/i;
const LABELLED = /\bref(?:erence)?\.?\s*(?:no\.?|#|number)?\s*:?\s*(\d[\d ]*)/i;
type Time = { minute: number; half: boolean };
/** The time a row prints. half = "6:59" with no AM or PM: it can be either. */
const timeOf = (text: string): Time | null => {
   const m = TIME.exec(text);
   if (!m) return null;
   const h = Number(m[1]);
   const half = m[3] ? (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0) : h;
   return { minute: half * 60 + Number(m[2]), half: !m[3] && h <= 12 };
};
const sameTime = (a: Time, b: Time): boolean => (a.half || b.half ? a.minute % 720 === b.minute % 720 : a.minute === b.minute);

/** Its transaction number: after "Ref No.", else the one number of 13 digits (GCash). Shorter ones can be an account, the same on every row. */
const refOf = (text: string): string | null => {
   const labelled = LABELLED.exec(text)?.[1];
   if (labelled) {
      // "1234 567 890123" is one number; "9680061369435 9,300.00" is a number and an amount.
      const groups = labelled.trim().split(/ +/);
      const ref = groups[0].length >= 9 ? groups[0] : groups.join('').slice(0, 13);
      if (ref.length >= 6) return ref;
   }
   const long = [...new Set(text.match(/(?<![\d.,])\d{13}(?![\d.,]*\d)/g) ?? [])];
   return long.length === 1 ? long[0] : null;
};

const wordsOf = (t: OnceRow, ref: string | null): string[] =>
   t.description
      .toLowerCase()
      .replace(new RegExp(LABELLED.source, 'gi'), ' ')
      .replace(new RegExp(TIME.source, 'gi'), ' ')
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((w) => w !== ref) ?? [];

type Facts = { time: Time | null; ref: string | null; words: string[] };
const factsOf = (t: OnceRow): Facts => {
   const text = `${t.source_text ?? ''}\n${t.description}`;
   const ref = refOf(t.source_text ?? '') ?? refOf(t.description);
   return { time: timeOf(text), ref, words: wordsOf(t, ref) };
};

/** How sure: 1 = its balance, 2 = its number or time, 3 = its words, 0 = not the same row. The day and amount already match. */
const sameness = (a: OnceRow, x: Facts, b: OnceRow, y: Facts): 0 | 1 | 2 | 3 => {
   const otherRef = !!x.ref && !!y.ref && x.ref !== y.ref;
   const otherTime = !!x.time && !!y.time && !sameTime(x.time, y.time);
   if (a.balance != null && b.balance != null) return Math.abs(a.balance - b.balance) < 0.005 && !(otherRef && otherTime) ? 1 : 0;
   if (x.ref && y.ref) return otherRef ? 0 : 2;
   if (x.time && y.time) return otherTime ? 0 : 2;
   if (x.words.join(' ') === y.words.join(' ')) return 3;
   if ((a.balance == null) === (b.balance == null)) return 0;
   const [short, long] = x.words.length <= y.words.length ? [x.words, y.words] : [y.words, x.words];
   return short.length >= 2 && short.every((w) => long.includes(w)) ? 3 : 0;
};

const WEEK = 7 * 86_400_000;
/** Without the day to go by: the number, or the words and the printed time. A balance that differs says no. */
const sameEverywhere = (a: { row: OnceRow; facts: Facts }, b: { row: OnceRow; facts: Facts }): boolean => {
   if (a.row.balance != null && b.row.balance != null && Math.abs(a.row.balance - b.row.balance) >= 0.005) return false;
   if (a.facts.ref && b.facts.ref) return a.facts.ref === b.facts.ref;
   return !!a.facts.time && !!b.facts.time && sameTime(a.facts.time, b.facts.time) && a.facts.words.length > 0 && a.facts.words.join(' ') === b.facts.words.join(' ');
};

const cents = (n: number) => Math.round(n * 100);
const dayAndAmount = (t: OnceRow) => `${t.date.slice(0, 10)}|${cents(t.amount)}`;

/**
 * The rows of several reads, each once, and the ones left out as copies. The row with its balance is the one that stays.
 * Two pages of one read are two pages here too: screenshots read together overlap. `pdfOf` = the PDF whose text a page is from, null = a picture. Pure.
 */
export const rowsOnce = <T extends OnceRow>(reads: readonly (readonly T[])[], pdfOf: (page: number) => number | null = () => null): { rows: T[]; copies: T[] } => {
   type Kept = { row: T; facts: Facts; page: string; matched: Set<string> };
   const byKey = new Map<string, Kept[]>();
   const twoOfOnePdf = (k: Kept, t: T, f: Facts) => pdfOf(t.page) !== null && pdfOf(t.page) === pdfOf(k.row.page) && !(f.ref && f.ref === k.facts.ref);
   const place = new Map<T, Kept>();
   const copies: T[] = [];
   reads.forEach((read, n) => {
      const facts = new Map(read.map((t) => [t, factsOf(t)]));
      const pages = new Map<string, T[]>();
      for (const t of read) pages.set(`${n}|${t.page}`, [...(pages.get(`${n}|${t.page}`) ?? []), t]);
      for (const [page, rows] of pages) {
         let left = rows;
         // The surest matches first, so a row that only looks alike never takes the place of the real one.
         for (const sure of [1, 2, 3] as const) {
            left = left.filter((t) => {
               const f = facts.get(t) as Facts;
               const same = byKey
                  .get(dayAndAmount(t))
                  ?.find((k) => k.page !== page && !k.matched.has(page) && !twoOfOnePdf(k, t, f) && sameness(k.row, k.facts, t, f) === sure);
               if (!same) return true;
               same.matched.add(page);
               if (same.row.balance == null && t.balance != null) {
                  copies.push(same.row);
                  place.delete(same.row);
                  // What only the other copy printed still counts for the next one.
                  same.facts = { time: f.time ?? same.facts.time, ref: f.ref ?? same.facts.ref, words: f.words };
                  same.row = t;
                  place.set(t, same);
               } else {
                  same.facts = { ...same.facts, time: same.facts.time ?? f.time, ref: same.facts.ref ?? f.ref };
                  copies.push(t);
               }
               return false;
            });
         }
         for (const t of left) {
            const k: Kept = { row: t, facts: facts.get(t) as Facts, page, matched: new Set() };
            byKey.set(dayAndAmount(t), [...(byKey.get(dayAndAmount(t)) ?? []), k]);
            place.set(t, k);
         }
      }
   });
   for (const t of [...place.keys()].filter((r) => r.date_unsure === 'near')) {
      const mine = place.get(t) as Kept;
      const same = [...place.values()].some(
         (k) =>
            k !== mine &&
            k.page !== mine.page &&
            k.row.date_unsure !== 'near' &&
            k.row.date !== t.date &&
            cents(k.row.amount) === cents(t.amount) &&
            Math.abs(Date.parse(k.row.date) - Date.parse(t.date)) <= WEEK &&
            sameEverywhere(k, mine)
      );
      if (!same) continue;
      place.delete(t);
      copies.push(t);
   }
   return { rows: reads.flatMap((read) => read.filter((t) => place.has(t))), copies };
};

const MOST = 12;
/**
 * A row only the screenshots show has no balance. Where the balances of the statement around it jump by exactly that much, that
 * is its place: the running balance is then right, and not a sign of an edit. `rows` oldest first. Pure.
 */
export const inTheirPlace = <T extends OnceRow>(rows: readonly T[]): T[] => {
   const out = [...rows];
   if (!rows.some((t) => t.balance == null) || !rows.some((t) => t.balance != null)) return out;
   const moved = new Set<T>();
   let prev: T | null = null;
   for (const t of rows) {
      if (t.balance == null) continue;
      const before: T | null = prev;
      prev = t;
      if (!before) continue;
      const gap = cents(t.balance) - cents(before.balance as number) - cents(t.amount);
      if (Math.abs(gap) <= 100) continue;
      const loose = rows.filter((x) => x.balance == null && !moved.has(x) && x.date >= before.date && x.date <= t.date).slice(0, MOST);
      let found: T[] | null = null;
      for (let mask = 1; mask < 1 << loose.length; mask++) {
         const some = loose.filter((_, i) => mask & (1 << i));
         if (some.reduce((s, x) => s + cents(x.amount), 0) === gap && (!found || some.length < found.length)) found = some;
      }
      if (!found) continue;
      for (const x of found) {
         moved.add(x);
         out.splice(out.indexOf(x), 1);
      }
      out.splice(out.indexOf(t), 0, ...found);
   }
   return out;
};

/** For the team: "12 rows came twice (PDF and screenshots) and were counted once". Null = none. Pure. */
export const twiceWords = (n: number | undefined, mixed: boolean): string | null =>
   n
      ? `${n} ${n === 1 ? 'row' : 'rows'} came twice (${mixed ? 'PDF and screenshots' : 'pages that overlap'}) and ${n === 1 ? 'was' : 'were'} counted once`
      : null;

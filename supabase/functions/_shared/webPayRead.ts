// What was each "Web Pay" payment? (George, 2026-12-30, from Emma: small Web Pay payments again and again can hide betting.)
//
// A GCash screenshot prints "Online Payment - Web Pay" and names nobody. GCash's own PDF of the same days prints who got the
// money: "Payment to Casino Plus". So when we hold both, the same payment is in our papers twice, once with a name and once
// without. It is found by the day, the amount and the clock (the app shows it 0 to 2 minutes later than the PDF).
//
//   traced    the named line of the same payment is in ANOTHER paper: we know who got it
//   open      no named line found. "Name not found", never "betting"
//
// Then all papers together: how many are there in their busiest 7 days, and is there betting by name elsewhere.
//
// For the team only. It decides nothing: no level is a no, nothing is added to what was bet (a traced payment to a betting
// site is already counted, under its name, in the paper that names it), and nothing here is ever shown to the borrower.
// webPays.ts is the check of ONE paper, when it comes in. This looks at everything we hold, when somebody opens the person.
// Pure: no AI, no database. The admin page runs it (src/app/admin/user/webPayApi.ts).
import { clockOf, siteOf } from './agentProof.ts';
import { nameLevel } from './nameLevel.ts';
import { dayWords, isoDay, nameWords, num, paysOnce, peso, type Row, str } from './unnamedPays.ts';
import { busiestWeek, isWebPay } from './webPays.ts';

/** One history we hold, as public.admin_web_pay_papers gives it. */
export type WebPayPaper = { type: string | null; holder: string | null; rows: readonly Row[] | null };
export type WebPayPapers = {
   papers: readonly WebPayPaper[];
   /** The team's list of betting names. */
   merchants: readonly string[];
   /** Their own name: a history in another person's name is left out. */
   name: string | null;
   /** Betting by name was found on a photo, where we have no lines to look at. */
   betting: boolean;
};

export type WebPayLevel = 'betting' | 'likely' | 'maybe' | 'few' | 'named';
type Sum = { n: number; php: number };
export type WebPayOne = { day: string; at: string | null; php: number; name: string | null; bet: boolean };
export type WebPayRead = {
   level: WebPayLevel;
   /** All Web Pay payments, each counted once over all papers. */
   n: number;
   php: number;
   /** Traced to a betting site · traced to somebody else · name not found. */
   bet: Sum;
   other: Sum;
   open: Sum;
   names: Array<Sum & { name: string; bet: boolean }>;
   /** Their busiest 7 days, only from 3 payments on. Those traced to somebody else are not in it. */
   week: (Sum & { from: string; to: string }) | null;
   /** Newest first. */
   pays: WebPayOne[];
   /** For the team: what we see, and what would settle it. */
   line: string;
   ask: string | null;
};

/** The PDF's clock against the app's: seen 0 to 2 minutes earlier (11 payments, 2026-12-30). */
const EARLIER_MIN = 3;
const LATER_MIN = 1;

const textOf = (r: Row) => `${str(r.description)} ${str(r.source_text)}`;
const minutes = (day: string, at: string) => Date.parse(`${day}T${at}:00Z`) / 60_000;
const sum = (list: readonly { php: number }[]): Sum => ({ n: list.length, php: Math.round(list.reduce((t, p) => t + p.php * 100, 0)) / 100 });
const rowsOf = (p: WebPayPaper): Row[] => (Array.isArray(p.rows) ? p.rows.filter((r) => !!r && typeof r === 'object') : []);

/** The same payment on several papers is one; two alike on ONE paper are two. Pure. */
const once = <T extends { key: string }>(papers: ReadonlyArray<readonly T[]>): Array<T & { on: number[] }> => {
   const by = new Map<string, Array<T & { on: number[] }>>();
   papers.forEach((list, i) => {
      const seen = new Map<string, number>();
      for (const x of list) {
         const nth = seen.get(x.key) ?? 0;
         seen.set(x.key, nth + 1);
         const same = by.get(x.key) ?? [];
         if (same[nth]) same[nth].on.push(i);
         else same.push({ ...x, on: [i] });
         by.set(x.key, same);
      }
   });
   return [...by.values()].flat();
};

/** Who got the money, on a line that is a payment: a betting site, or the shop's own name. Null = the line does not say. */
const paidTo = (r: Row, merchants: readonly string[]): { name: string; bet: boolean } | null => {
   const text = textOf(r);
   const site = siteOf(text, merchants);
   if (site) return { name: site, bet: true };
   const said = str(r.description) || str(r.source_text);
   if (!/\bpay(?:ment|ments|mongo)?\b|\bpaid\b|\bpurchase\b/i.test(said) || !nameWords(said).length) return null;
   const name = said.replace(/^\s*(?:online\s+)?(?:payments?|paid|purchase)\s*(?:to|at|from|-|:)?\s*/i, '').trim();
   return { name: (name || said).slice(0, 40), bet: false };
};

const days = (from: string, to: string) => (from === to ? `on ${dayWords(from)}` : `from ${dayWords(from)} to ${dayWords(to)}`);
const pays = (n: number) => `${n} payment${n === 1 ? '' : 's'}`;
const PDF_ASK = 'Ask for their GCash history as a PDF (in GCash: Transactions, then Request transaction history). It names who got each payment.';

const words = (r: Omit<WebPayRead, 'line' | 'ask'>): Pick<WebPayRead, 'line' | 'ask'> => {
   const list = (bet: boolean) =>
      r.names
         .filter((x) => x.bet === bet)
         .slice(0, 3)
         .map((x) => x.name)
         .join(', ');
   const week = r.week ? `${pays(r.week.n)} ${days(r.week.from, r.week.to)} (${peso(r.week.php)})` : '';
   if (r.level === 'betting')
      return {
         line:
            `${r.bet.n} of ${r.n} “Web Pay” payments went to ${list(true)} (${peso(r.bet.php)}): another paper of theirs names the same payment.` +
            (r.other.n ? ` ${r.other.n} went to ${list(false)}.` : '') +
            (r.open.n ? ` For ${r.open.n} (${peso(r.open.php)}) we have no name.` : ''),
         ask: r.open.n ? PDF_ASK : null
      };
   if (r.level === 'named')
      return { line: `${r.n === 1 ? 'The one “Web Pay” payment' : r.n === 2 ? 'Both “Web Pay” payments' : `All ${r.n} “Web Pay” payments`} went to ${list(false)}, not to a betting site.`, ask: null };
   if (r.level === 'few') return { line: `Only a few “Web Pay” payments with no name: ${r.open.n} (${peso(r.open.php)}). That alone says nothing.`, ask: null };
   return {
      line:
         `“Web Pay” payments with no name, again and again: ${week}. Betting sites are often paid this way` +
         (r.level === 'likely' ? ', and there is betting by name in their papers.' : ', but it is not proven.'),
      ask: PDF_ASK
   };
};

/** Null = no Web Pay in anything they sent. Pure. */
export const webPayRead = (input: WebPayPapers): WebPayRead | null => {
   const own = input.papers.filter((p) => !p.holder || !input.name || nameLevel(p.holder, input.name) !== 'different');
   const web = once(
      own.map((p) =>
         paysOnce(rowsOf(p), (amount, r) => amount < 0 && isWebPay(r)).map((x) => {
            const at = /^t(\d\d:\d\d)/.exec(x.k)?.[1] ?? null;
            return { key: `${x.d}|${x.php}|${at ?? x.k}`, day: x.d, at, php: x.php };
         })
      )
   );
   if (!web.length) return null;
   let bettingToo = input.betting;
   // A bank's line "to GCash" for the same amount a minute before is the cash-in, not the payment: only GCash histories name it.
   const named = once(
      own.map((p) =>
         rowsOf(p).flatMap((r) => {
            const [day, amount, at] = [isoDay(r.date), num(r.amount), clockOf(str(r.source_text)) ?? clockOf(str(r.description))];
            if (siteOf(textOf(r), input.merchants)) bettingToo = true;
            if (p.type !== 'gcash_history' || !day || !at || amount == null || amount >= 0 || isWebPay(r)) return [];
            const to = paidTo(r, input.merchants);
            return to ? [{ key: `${day}|${-amount}|${at}|${to.name}`, php: -amount, min: minutes(day, at), ...to }] : [];
         })
      )
   );
   const used = new Set<(typeof named)[number]>();
   const all: WebPayOne[] = web
      .sort((a, b) => a.day.localeCompare(b.day) || (a.at ?? '').localeCompare(b.at ?? ''))
      .map((p) => {
         const min = p.at ? minutes(p.day, p.at) : null;
         const fits =
            min == null
               ? []
               : named
                    // On a paper that shows this payment as Web Pay, a named line next to it is another payment.
                    .filter((x) => !used.has(x) && x.php === p.php && x.min >= min - EARLIER_MIN && x.min <= min + LATER_MIN && x.on.some((i) => !p.on.includes(i)))
                    .sort((a, b) => Math.abs(a.min - min) - Math.abs(b.min - min));
         const hit = fits[0];
         // Two different names fit equally well: we can't say which.
         const unsure = hit && fits.some((x) => x.name !== hit.name && Math.abs(x.min - min!) === Math.abs(hit.min - min!));
         if (hit && !unsure) used.add(hit);
         return { day: p.day, at: p.at, php: p.php, name: hit && !unsure ? hit.name : null, bet: !!hit && !unsure && hit.bet };
      });
   const by = new Map<string, WebPayOne[]>();
   for (const p of all) if (p.name) by.set(p.name, [...(by.get(p.name) ?? []), p]);
   const bet = all.filter((p) => p.bet);
   const other = all.filter((p) => p.name && !p.bet);
   const open = all.filter((p) => !p.name);
   const top = busiestWeek(all.filter((p) => !p.name || p.bet).map((p) => ({ d: p.day, php: p.php })));
   // For "again and again" only the open ones count: a week made of traced ones is already explained.
   const manyOpen = !!busiestWeek(open.map((p) => ({ d: p.day, php: p.php })));
   const r: Omit<WebPayRead, 'line' | 'ask'> = {
      level: bet.length ? 'betting' : !open.length ? 'named' : !manyOpen ? 'few' : bettingToo ? 'likely' : 'maybe',
      ...sum(all),
      bet: sum(bet),
      other: sum(other),
      open: sum(open),
      names: [...by].map(([name, list]) => ({ name, bet: list[0].bet, ...sum(list) })).sort((a, b) => Number(b.bet) - Number(a.bet) || b.n - a.n),
      week: top ? { from: top.d, to: top.to ?? top.d, n: top.n, php: top.php } : null,
      pays: all.reverse()
   };
   return { ...r, ...words(r) };
};

// Papers that can't all be true (George, 2026-12-29). A person sent two histories of one bank for the same days, one with
// ₱4.15 left and one with ₱152,500, a payslip stamped PAID on a day still to come, and pay that was a different amount on
// every paper. Each paper was fine on its own, so they got 88 points and no warning.
//
// Three rules, each about what is printed and nothing else:
//   historyClash   two histories of one account, the same days, balances or money in that can't both be true
//   paidTooEarly   a payslip that says it was paid, on a day after the day it was sent
//   payClashes     the same employer's pay, a different amount on the payslip, the transfer and the bank
//
// They stop every automatic yes and show red to the team. They never turn anybody down, and never say "fake": two real
// accounts at one bank look the same, so the words say what differs and a person decides. NEVER FOR THE BORROWER.
// Pure, and no imports from the web: the admin page reads proofChecks.ts, which reads this file.
import { bankOf, plainName } from './bankNames.ts';
import { currencyOf, moneyText, moneyWithPhp, toPhp } from './foreignPay.ts';

const DAY = 86_400_000;
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && Number.isFinite(Date.parse(v.slice(0, 10)));
const dayOf = (v: unknown): string | null => (isDay(v) ? v.slice(0, 10) : null);
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / DAY;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDay = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
/** To the centavo when there are any: ₱4.15 next to ₱152,500 is the whole point. */
const exact = (n: number, currency: unknown) => {
   if (Number.isInteger(n)) return moneyText(n, currency);
   const code = currencyOf(currency);
   return `${code === 'PHP' ? '₱' : `${code} `}${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

// ── two histories of one account ───────────────────────────────────────────────────────────────────────
export type HistoryRow = { date: string; amount: number; balance?: number | null };
export type SeenHistory = {
   /** The bank or wallet as printed. Nothing printed = never compared. */
   bank: string | null;
   currency: string | null;
   /** The last digits of the account number, when one is printed. */
   account: string | null;
   /** The name printed on it. */
   name: string | null;
   from: string | null;
   to: string | null;
   open: number | null;
   close: number | null;
   rows: readonly HistoryRow[];
   /** Only the money that came in was copied (proof links): between the first and the last day we don't know what was left. */
   inOnly?: boolean;
   /** Of the files it was read from: the same file read twice is one history. */
   hashes?: readonly string[];
};
export type HistoryClash = { bank: string; currency: string; from: string; to: string; in: [number, number]; balance: [number, number] | null; text: string };

/** GSave next to GCash, Maya Savings next to the Maya wallet, a time deposit: another pocket with its own balance. */
const POCKET = /sav(e|ings?)\b|gsave|time deposit|credit|loan|invest|crypto|goal|maribank/i;
const FILLER = /\b(bank|bangko|app|mobile|online|wallet|e-?wallet|inc|corp|corporation|philippines|phils?|ph|digital|the|of)\b/gi;
// "SunnyBank" and "Sunny Bank" are one name.
const brandOf = (name: string) => bankOf(name) ?? (plainName(name.replace(FILLER, ' ')).replace(/bank$/, '') || plainName(name));
/** The same bank and the same kind of account, by the names printed on both. Pure. */
export const sameAccountName = (a: string | null, b: string | null): boolean =>
   !!a && !!b && brandOf(a).length > 1 && brandOf(a) === brandOf(b) && POCKET.test(a) === POCKET.test(b);

const digits = (s: string | null) => (s ?? '').replace(/\D/g, '');
/** Both print an account number, and they are two different ones. Pure. */
const twoNumbers = (a: SeenHistory, b: SeenHistory) => {
   const [x, y] = [digits(a.account).slice(-4), digits(b.account).slice(-4)];
   return x.length === 4 && y.length === 4 && x !== y;
};

/** Fewer days together than this says nothing. */
const SAME_DAYS = 3;
/**
 * The same money, give or take a day (screens group the rows under a date). With the same balance next to it, on any day:
 * our reader sometimes puts rows under the wrong date, and that is no contradiction.
 */
const sameRow = (a: HistoryRow, b: HistoryRow) =>
   Math.abs(a.amount - b.amount) < 0.01 && (daysApart(a.date, b.date) <= 1 || (a.balance != null && b.balance != null && Math.abs(a.balance - b.balance) < 0.01));
const farApart = (a: number, b: number, least: number, times: number) => {
   const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
   return hi - lo >= least && hi >= times * Math.max(lo, 0);
};

/** The balances a history can have had at a day: those of its last day with any, up to that day. Pure. */
const balancesBy = (h: SeenHistory) => {
   const by = new Map<string, number[]>();
   const put = (d: string | null, n: number | null | undefined) => {
      if (d && typeof n === 'number' && Number.isFinite(n)) by.set(d, [...(by.get(d) ?? []), n]);
   };
   put(h.from ? addDays(h.from, h.inOnly ? 0 : -1) : null, h.open);
   for (const r of h.rows) put(dayOf(r.date), r.balance);
   // The last one printed counts from the last row on: the days after it change nothing.
   const last = h.inOnly ? h.to : (h.rows.map((r) => dayOf(r.date)).filter(isDay).sort().pop() ?? h.to);
   if (h.rows.every((r) => r.balance == null)) put(last, h.close);
   const days = [...by.keys()].sort();
   const unknown = h.rows.filter((r) => r.balance == null).map((r) => dayOf(r.date)).filter(isDay);
   const at = (d: string): number[] | null => {
      const day = days.filter((x) => x <= d).pop();
      // Money moved since, and nothing says what was left.
      if (!day || (day !== d && (h.inOnly || unknown.some((u) => u > day && u <= d)))) return null;
      return by.get(day) ?? null;
   };
   return { days, at };
};

/**
 * Two histories that can't be the same account's: the same bank, days in common, and either their balances are far apart on
 * two days or more, or one that prints both its balances shows far less money in than the other. Null = nothing to say:
 * also when they share rows (the same account read twice) or print two account numbers (two real accounts). Pure.
 */
export const historyClash = (a: SeenHistory, b: SeenHistory): HistoryClash | null => {
   if (!sameAccountName(a.bank, b.bank) || currencyOf(a.currency) !== currencyOf(b.currency) || twoNumbers(a, b)) return null;
   const [af, at, bf, bt] = [dayOf(a.from), dayOf(a.to), dayOf(b.from), dayOf(b.to)];
   if (!af || !at || !bf || !bt) return null;
   const from = af > bf ? af : bf;
   const to = at < bt ? at : bt;
   if (from > to || daysApart(from, to) + 1 < SAME_DAYS) return null;
   const inside = (h: SeenHistory) => h.rows.filter((r) => isDay(r.date) && r.date.slice(0, 10) >= from && r.date.slice(0, 10) <= to);
   const [ra, rb] = [inside(a), inside(b)];
   const [few, other] = ra.length <= rb.length ? [ra, b] : [rb, a];
   // One of them shows nothing on those days: its photos may just not reach that far.
   if (!few.length) return null;
   if (few.filter((r) => other.rows.some((m) => isDay(m.date) && sameRow(r, m))).length / few.length >= 0.25) return null;

   const [ba, bb] = [balancesBy(a), balancesBy(b)];
   let far = 0;
   let near = 0;
   let last: [number, number] | null = null;
   for (const d of [...new Set([...ba.days, ...bb.days])].filter((x) => x >= from && x <= to).sort()) {
      const [x, y] = [ba.at(d), bb.at(d)];
      if (!x || !y) continue;
      // The two that are nearest: a day with several rows has several balances, and one of them is the day's last.
      const pair = x.flatMap((m) => y.map((n): [number, number] => [m, n])).sort((p, q) => Math.abs(p[0] - p[1]) - Math.abs(q[0] - q[1]))[0];
      if (farApart(pair[0], pair[1], 2000, 3)) {
         far++;
         last = pair;
      } else near++;
   }
   const balances = far >= 2 && near === 0;
   const inOf = (rows: readonly HistoryRow[]) => Math.round(rows.reduce((n, r) => n + (r.amount > 0 ? r.amount : 0), 0) * 100) / 100;
   const money: [number, number] = [inOf(ra), inOf(rb)];
   // A statement with both its balances printed says all that came in; screenshots may leave out rows.
   const whole = money[0] < money[1] ? a : b;
   const totals = whole.open != null && whole.close != null && near === 0 && farApart(money[0], money[1], 5000, 3);
   if (!balances && !totals) return null;

   const cur = currencyOf(a.currency);
   const bank = (a.bank as string).trim();
   const m = (n: number) => exact(n, cur);
   // What is printed as left at the end, when the history ends in these days; else its last balance in them.
   const left = (h: SeenHistory, n: number) => (h.close != null && (dayOf(h.to) as string) <= addDays(to, 1) ? h.close : n);
   if (last) last = [left(a, last[0]), left(b, last[1])];
   const named = [a, b].filter((h) => h.name?.trim()).length;
   const says = [`money in ${m(money[0])} on one, ${m(money[1])} on the other`, ...(last ? [`${m(last[0])} left on one, ${m(last[1])} on the other`] : [])];
   const who = named === 1 ? ' Only one of them prints a name.' : named === 0 ? ' Neither prints a name.' : '';
   return {
      bank,
      currency: cur,
      from,
      to,
      in: money,
      balance: last,
      text: `Two ${bank} histories for the same days (${shortDay(from)} to ${shortDay(to)}) can't both be true for one account: ${says.join('; ')}.${who} It may be two accounts: look at both before you count this money.`
   };
};

const oneFile = (a: SeenHistory, b: SeenHistory) => (a.hashes ?? []).some((h) => b.hashes?.includes(h));
const size = (c: HistoryClash) => Math.max(Math.abs(c.in[0] - c.in[1]), c.balance ? Math.abs(c.balance[0] - c.balance[1]) : 0);
export const biggest = (x: HistoryClash, y: HistoryClash): number => size(y) - size(x);
/** One history against the others, the biggest difference first. Pure. */
export const clashesWith = (one: SeenHistory, others: readonly SeenHistory[]): HistoryClash[] =>
   others.flatMap((o) => (oneFile(one, o) ? [] : (historyClash(one, o) ?? []))).sort(biggest);
/** Every pair, the biggest difference first; the same bank is said once. Pure. */
export const historyClashes = (all: readonly SeenHistory[]): HistoryClash[] => {
   const found = all.flatMap((a, i) => clashesWith(a, all.slice(i + 1)));
   const seen = new Set<string>();
   return found.sort(biggest).filter((c) => (seen.has(brandOf(c.bank)) ? false : (seen.add(brandOf(c.bank)), true)));
};

// ── a payslip paid on a day still to come ──────────────────────────────────────────────────────────────
/**
 * "PAID" on a payslip with a pay date after the day we got it. A payslip handed out a few days before payday is normal, so
 * without a paid stamp nothing is said. One day later is a clock or a bank's night, not a finding. Pure.
 */
export const paidTooEarly = (p: { paid: string | null; pay_date: string | null }, sentDay: string): string | null => {
   const payday = dayOf(p.pay_date);
   if (!p.paid?.trim() || !payday || payday <= addDays(sentDay, 1)) return null;
   return `A payslip says it was already paid (“${p.paid.trim().slice(0, 40)}”) on ${shortDay(payday)}, but they sent it on ${shortDay(sentDay)}, before that day. Ask for proof that this pay arrived.`;
};

// ── the same pay, another amount on every paper ────────────────────────────────────────────────────────
export type SeenSlip = {
   employer: string | null;
   currency: string | null;
   net: number;
   gross: number | null;
   /** The pay date printed on it. */
   payday: string | null;
   /** The last day of the pay period: used when no pay date is printed (paid up to about three weeks later). */
   ends?: string | null;
};
/** One transfer (a Wise or bank receipt), or one row of a history with the sender's words. */
export type SeenPayment = { from: string | null; currency: string | null; amount: number; date: string | null };

const GENERIC = new Set(
   `inc corp corporation company co ltd llc llp opc limited incorporated services service solutions solution group international global
   philippines philippine phils phil the and of for from to via bank transfer payment salary payroll sahod pay credit deposit client wise
   paypal gcash maya payoneer received money online bpi bdo mr mrs ms`.split(/\s+/)
);
const wordsOf = (s: string | null) => [...new Set((s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !GENERIC.has(w) && !/^\d+$/.test(w)))];
/** The same employer or client, by the words that name it: every word of the shorter name is in the other. Pure. */
export const sameEmployer = (a: string | null, b: string | null): boolean => {
   const [x, y] = [wordsOf(a), wordsOf(b)];
   const [few, many] = x.length <= y.length ? [x, y] : [y, x];
   return few.length > 0 && few.join('').length >= 4 && few.every((w) => many.includes(w));
};

/** The same money: fees and rounding in one currency; the day's rate and fees across two. Null = we have no rate. Pure. */
const sameMoney = (a: number, ca: string | null, b: number, cb: string | null): boolean | null => {
   if (currencyOf(ca) === currencyOf(cb)) return Math.abs(a - b) <= Math.max(1, 0.05 * Math.max(a, b));
   const [x, y] = [toPhp(a, ca), toPhp(b, cb)];
   return x == null || y == null ? null : Math.abs(x - y) <= 0.15 * Math.max(x, y);
};
const PAY_ROW = /\b(salary|payroll|sahod|sweldo)\b/i;
const total = (ns: readonly number[]) => ns.reduce((n, x) => n + x, 0);

/**
 * One line per employer whose pay is a different amount on different papers. Half-month payslips, two payslips that make a
 * month, gross next to net, fees and the exchange rate are all normal: only when no payslip, no sum of them and no gross pay
 * is that money does it say something. A payment is compared with the payslips paid within ten days of it (no date on it =
 * with the newest). `payments` = transfers and history rows; only those that name this employer count. A row that only says
 * "Salary Credit" is shown next to a difference, never the reason for one (3 of 49 real people had such a row for other
 * money, 2026-12-29). Pure.
 */
export const payClashes = (slips: readonly SeenSlip[], payments: { transfers: readonly SeenPayment[]; history: readonly SeenPayment[] }): string[] => {
   const out: string[] = [];
   const done = new Set<SeenSlip>();
   const when = (s: SeenSlip) => dayOf(s.payday) ?? dayOf(s.ends);
   // The same payslip sent twice is one: two of them would look like two halves of a month.
   const same = (a: SeenSlip, b: SeenSlip) =>
      Math.abs(a.net - b.net) < 0.01 && currencyOf(a.currency) === currencyOf(b.currency) && sameEmployer(a.employer, b.employer) && (dayOf(a.ends) && dayOf(b.ends) ? dayOf(a.ends) === dayOf(b.ends) : !when(a) || !when(b) || when(a) === when(b));
   const newestFirst = slips
      .filter((s, i) => s.net > 0 && s.employer && !slips.slice(0, i).some((x) => same(x, s)))
      .sort((a, b) => (when(b) ?? '').localeCompare(when(a) ?? ''));
   for (const slip of newestFirst) {
      if (done.has(slip)) continue;
      const job = newestFirst.filter((s) => currencyOf(s.currency) === currencyOf(slip.currency) && (s === slip || sameEmployer(s.employer, slip.employer)));
      job.forEach((s) => done.add(s));
      // The pays of one month: this payslip and those within a month before it.
      const month = job.filter((s) => s === slip || (when(s) && when(slip) && daysApart(when(s) as string, when(slip) as string) <= 31));
      const near = (p: SeenPayment) => {
         const d = dayOf(p.date);
         if (!d) return true;
         return month.some((s) => (dayOf(s.payday) ? daysApart(s.payday as string, d) <= 10 : dayOf(s.ends) ? d >= (s.ends as string) && daysApart(s.ends as string, d) <= 20 : false));
      };
      const pick = (ps: readonly SeenPayment[]) => ps.filter((p) => p.amount > 0 && sameEmployer(p.from, slip.employer) && near(p));
      // Each payslip, and every run of payslips after each other: two halves, or a few weeks paid at once.
      const runs = month.flatMap((_, i) => month.slice(i).map((__, n) => month.slice(i, i + n + 1)));
      const fits = (amount: number, currency: string | null) => {
         const sums = runs.flatMap((r) => [total(r.map((s) => s.net)), total(r.map((s) => s.gross ?? s.net))]);
         const said = sums.map((n) => sameMoney(amount, currency, n, slip.currency));
         return said.every((x) => x === null) ? null : said.some(Boolean);
      };
      const off = (ps: SeenPayment[]) => {
         if (!ps.length || ps.some((p) => fits(p.amount, p.currency) !== false)) return null;
         // Paid in parts: together they may be the pay.
         const one = ps.every((p) => currencyOf(p.currency) === currencyOf(ps[0].currency));
         return one && fits(total(ps.map((p) => p.amount)), ps[0].currency) ? null : ps[0];
      };
      const [transfers, history] = [pick(payments.transfers), pick(payments.history)];
      const [t, h] = [off(transfers), off(history)];
      if (!t && !h) continue;
      // One job: a pay row without a name is this pay.
      const payRow = history.length || newestFirst.some((s) => !job.includes(s)) ? undefined : payments.history.find((p) => p.amount > 0 && PAY_ROW.test(p.from ?? '') && near(p));
      const parts = [
         `payslip ${moneyWithPhp(slip.net, slip.currency)}`,
         ...(transfers.length ? [`transfer ${moneyWithPhp((t ?? transfers[0]).amount, (t ?? transfers[0]).currency)}`] : []),
         ...(history.length ? [`bank history ${moneyWithPhp((h ?? history[0]).amount, (h ?? history[0]).currency)}`] : []),
         ...(payRow ? [`bank history ${moneyWithPhp(payRow.amount, payRow.currency)}`] : [])
      ];
      out.push(`The pay from ${(slip.employer as string).trim().slice(0, 40)}${when(slip) ? ` around ${shortDay(when(slip) as string)}` : ''} is a different amount on their papers: ${parts.join(', ')}. Ask which one is right.`);
   }
   return out;
};

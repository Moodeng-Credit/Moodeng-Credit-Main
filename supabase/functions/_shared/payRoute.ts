// "How do you get paid?" (George, 2026-12-16): the borrower says where their pay arrives, which day, how much and who
// sends it. Here code compares that with the histories they sent us, and says what it saw:
//   matched     the pay is there, as they said
//   mismatch    pay is there, but another day, less money, or another sender's name
//   not_found   a history of that account covers their payday and no such pay is in it
//   no_history  no history of that account covers a payday yet: ask for it (app_private.pay_route_from)
//   cash        paid in cash: nothing to look for
// For the team only. It never approves, rejects, grades or changes a limit, and a borrower never reads it.
// payRouteCheck is pure (no I/O, no clock); refreshPayRoute loads, works it out and saves one row per person.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { computeMetrics, type Extracted, type ExtractedTransaction, notIncomeRows, PER_USD } from './incomeDocs.ts';
import { bankOf, coversPayday, type HistoryDoc, isOtherBank, refreshPayLanding } from './payLanding.ts';
import { isCashIn, senderOf } from './scanFacts.ts';

export type PayRoute = {
   where: 'gcash' | 'maya' | 'bank' | 'cash';
   /** The bank or app by name when where = bank. */
   account: string | null;
   when: 'once' | 'twice' | 'weekly' | 'changes';
   /** Days of the month; 31 = the last day. Empty for weekly and changes. */
   days: number[];
   /** Pesos each time they are paid; for "changes", in a normal month. */
   amount: number;
   who: 'employer' | 'customers' | 'family';
   from: string | null;
};
export type PayRouteCheck = {
   status: 'matched' | 'mismatch' | 'not_found' | 'no_history' | 'cash';
   /** The payday that was looked at. */
   payday: string | null;
   /** no_history: the first day the history must show. */
   ask_from: string | null;
   /** The pay that was seen, as printed. */
   seen_amount: number | null;
   seen_currency: string | null;
   seen_on: string | null;
   seen_sender: string | null;
   seen_in: string | null;
   /** The pay seen, in pesos a month (for what is left after bills). */
   monthly: number | null;
   day_ok: boolean | null;
   amount_ok: boolean | null;
   /** null = the history does not say who sent it. */
   sender_ok: boolean | null;
   detail: string;
};

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}/;
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
const addDays = (day: string, n: number) => new Date(ms(day) + n * DAY).toISOString().slice(0, 10);
const dayOf = (v: string | null | undefined) => (v && ISO.test(v) ? v.slice(0, 10) : null);
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMonth = (day: string) => `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;

/** Histories this far back count: the papers rule keeps a history for 90 days too. */
const LOOK_BACK = 90;
/** Pay comes early for a weekend or a holiday, or a few days late. */
const EARLY = 4;
const LATE = 5;
const PAY_WORD = /\b(payroll|salary|sahod|sweldo|wages?|pay\s?out)\b/i;

/** Their paydays from `today` back, newest first. A 29, 30 or 31 in a short month is that month's last day. Pure. */
export const paydaysBack = (days: number[], today: string, back = LOOK_BACK): string[] => {
   const out = new Set<string>();
   const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
   for (let i = 0; i <= Math.ceil(back / 28) + 1; i++) {
      const last = new Date(Date.UTC(y, m - i + 1, 0)).getUTCDate();
      for (const d of days) {
         const day = new Date(Date.UTC(y, m - i, Math.min(d, last))).toISOString().slice(0, 10);
         if (day <= today && ms(today) - ms(day) <= back * DAY) out.add(day);
      }
   }
   return [...out].sort().reverse();
};

// Words that are in many companies' names, and the small words of Filipino surnames: they never make two names the same.
const COMMON = new Set(
   (
      'the and of inc incorporated corp corporation co company ltd llc wll opc services service solutions group holdings trading enterprises enterprise store stores philippines phils phil international intl global manpower agency ' +
      'de del dela delos los las san santa santo sta sto jr sr iii mr mrs ms'
   ).split(' ')
);
/** A lender is never the employer: "ABC Lending" is not "ABC Trading". */
const LENDER = /\b(lending|loans?|financing|finance)\b/i;
const words = (s: string) =>
   s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean);
const textOf = (t: Pick<ExtractedTransaction, 'description' | 'source_text'>) => `${t.description ?? ''} ${t.source_text ?? ''}`;
/** Names as GCash hides them ("AN***A C."): the letters before and after the stars, and the surname's initial. */
const hiddenNames = (text: string): Array<[string, string, string]> =>
   [...text.matchAll(/([A-Za-z]+)[*•]+([A-Za-z]*)(?:\s+([A-Za-z])\b)?/g)].map((m) => [m[1].toLowerCase(), m[2].toLowerCase(), (m[3] ?? '').toLowerCase()]);
/**
 * Is the sender they named in this line of the history? true, false (another name is printed) or null (no name, or one
 * we can't judge). person = they named a person: one shared first name is then not enough ("Maria Santos", "MARIA
 * REYES"). Pure.
 */
export const senderMatches = (said: string | null, t: Pick<ExtractedTransaction, 'description' | 'source_text'>, person = false): boolean | null => {
   if (!said) return null;
   const text = textOf(t);
   const line = words(text);
   const all = words(said);
   const own = all.filter((w) => w.length >= 3 && !COMMON.has(w));
   const joined = line.join('');
   // "SAMPLETRADING PAYROLL" is Sample Trading; a short word must stand on its own.
   const has = (w: string) => line.includes(w) || (w.length >= 5 && joined.includes(w));
   const seen = senderOf(t);
   if (!LENDER.test(text) || LENDER.test(said)) {
      const got = own.filter(has);
      // A name made only of common words ("Global Services"): every one of them must be there.
      if (!own.length ? all.length > 0 && all.every(has) : got.length === own.length || got.length >= 2) return true;
      if (all.length >= 3 && line.includes(all.map((w) => w[0]).join(''))) return true;
      if (got.length === 1) {
         // One word of several: yes with an initial of another one ("MARIA S."), or when nothing else is printed.
         if (all.some((w) => w !== got[0] && line.includes(w[0]))) return true;
         const saidJoined = all.join('');
         const another = words(seen ?? '').some((w) => w.length >= 3 && !COMMON.has(w) && !PAY_WORD.test(w) && !saidJoined.includes(w));
         return another ? (person ? false : null) : true;
      }
   }
   const hidden = hiddenNames(text);
   if (hidden.length) {
      const fits = ([a, b, c]: [string, string, string]) =>
         a.length + b.length >= 2 && all.some((w, i) => w.length > a.length + b.length && w.startsWith(a) && w.endsWith(b) && (!c || all.length < 2 || all.some((o, j) => j !== i && o.startsWith(c))));
      return hidden.some(fits) ? true : null;
   }
   // "Payroll credit", a bank's own name, a number: nobody is named.
   if (!seen || PAY_WORD.test(seen) || bankOf(seen) || !/[a-z]{3}/i.test(seen)) return null;
   return false;
};

type Row = { t: ExtractedTransaction; h: HistoryDoc; php: number | null; day: string };
const phpOf = (amount: number, currency: string | null | undefined): number | null => {
   const rate = PER_USD[(currency ?? 'PHP').toUpperCase()];
   return rate ? (amount / rate) * PER_USD.PHP : null;
};
/** Money in that could be pay: never a refund, a loan paid out, or their own money coming back. */
const moneyIn = (h: HistoryDoc): Row[] => {
   const not = new Set(notIncomeRows(h.transactions).filter((x) => x.kind === 'loan' || x.kind === 'reversal').flatMap((x) => x.refs));
   return h.transactions.flatMap((t, i) => {
      const day = dayOf(t.date);
      return t.amount > 0 && day && !not.has(`T${i + 1}`) ? [{ t, h, day, php: phpOf(t.amount, h.currency) }] : [];
   });
};
const where = (r: PayRoute) => (r.where === 'gcash' ? 'GCash' : r.where === 'maya' ? 'Maya' : r.where === 'bank' ? (r.account ?? 'their bank') : 'cash');
const printed = (r: Row) => `${(r.h.currency ?? 'PHP').toUpperCase() === 'PHP' ? '₱' : `${r.h.currency} `}${num(r.t.amount)}`;
const perMonth: Record<PayRoute['when'], number> = { once: 1, twice: 2, weekly: 52 / 12, changes: 1 };

const printedBank = (h: HistoryDoc): string | null =>
   h.institution ?? (h.doc_type === 'gcash_history' ? 'GCash' : h.doc_type === 'maya_history' ? 'Maya' : null);
/**
 * Is this history the account they named? theirs: the same bank, or none printed (it could be). other: a bank we know,
 * and not the one they named. maybe: one of the two is a name we don't know ("ATM payroll card", a SeaBank statement
 * after they said GCash): theirs only when the pay itself is in it, or when it came as the answer to our ask. Pure.
 */
const sideOf = (r: PayRoute, h: HistoryDoc, answeredAt: string | null): 'theirs' | 'maybe' | 'other' => {
   const bank = printedBank(h);
   if (!bank) return 'theirs';
   const [a, b] = [bankOf(where(r)), bankOf(bank)];
   if (a && b) return a === b ? 'theirs' : 'other';
   const printedWords = words(bank).join('');
   if (words(where(r)).some((w) => w.length >= 4 && w !== 'bank' && printedWords.includes(w))) return 'theirs';
   return sentAfter(h, answeredAt) ? 'theirs' : 'maybe';
};
const sentAfter = (h: HistoryDoc, at: string | null): boolean => !!at && !!h.sent_at && Date.parse(h.sent_at) >= Date.parse(at);
/** So many histories of that account were sent after the card, and still none shows a payday: stop asking, the team looks. */
const ENOUGH_ASKED = 2;

/** What they said, in one line for the team. Pure. */
export const payRouteSaid = (r: PayRoute): string => {
   const ord = (d: number) => (d === 31 ? 'the last day' : `the ${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`);
   const when = r.when === 'weekly' ? 'every week' : r.when === 'changes' ? 'a month, days change' : `on ${r.days.map(ord).join(' and ')}`;
   const who = r.who === 'customers' ? 'from customers' : `from ${r.from}${r.who === 'family' ? ' (family)' : ''}`;
   return `₱${num(r.amount)} ${when}, ${who}, into ${where(r)}`;
};

const NONE = { payday: null, ask_from: null, seen_amount: null, seen_currency: null, seen_on: null, seen_sender: null, seen_in: null, monthly: null, day_ok: null, amount_ok: null, sender_ok: null };
type Judged = { x: Row; sender: boolean | null; amount: boolean | null; own: boolean; worth: number; isPay: boolean; off: number };

/**
 * Their answer against their own histories. answeredAt = when they answered the card: a history sent after it is the
 * answer to our ask. The pay is looked for first, and only then whether a history is long enough to say "not there":
 * someone who sent the history with their pay in it is never asked for it again. Pure.
 */
export const payRouteCheck = (r: PayRoute, histories: HistoryDoc[], today: string, answeredAt: string | null = null): PayRouteCheck => {
   if (r.where === 'cash') return { ...NONE, status: 'cash', detail: 'Paid in cash: there is no history to look in. Ask the employer.' };
   const from = addDays(today, -LOOK_BACK);
   const recent = histories.filter((h) => !h.period_end || h.period_end >= from);
   const theirs = recent.filter((h) => sideOf(r, h, answeredAt) === 'theirs');
   const maybe = new Set(recent.filter((h) => sideOf(r, h, answeredAt) === 'maybe'));
   const answers = theirs.filter((h) => sentAfter(h, answeredAt));
   const sentOn = (h: HistoryDoc) => h.sent ?? today;
   const askAgain = (payday: string | null, ask: string | null): PayRouteCheck => ({
      ...NONE, status: 'no_history', payday, ask_from: ask,
      detail: `No ${where(r)} history ${payday ? `that shows payday ${dayMonth(payday)}` : 'long enough to see their pay'} yet.`
   });
   const notThere = (payday: string | null, h: HistoryDoc | undefined, more = ''): PayRouteCheck => ({
      ...NONE, status: 'not_found', payday, seen_in: h ? (printedBank(h) ?? where(r)) : where(r),
      detail: `${where(r)} history${payday ? ` covers payday ${dayMonth(payday)}` : ''}: no pay like that in it.${more}`
   });
   /** How many days of the last 90 a history shows. Up to the day it was sent, when its last row is just before that. */
   const span = (h: HistoryDoc): number => {
      if (!h.period_start || !h.period_end) return 0;
      const end = sentOn(h) > h.period_end && sentOn(h) <= addDays(h.period_end, 14) ? sentOn(h) : h.period_end;
      const start = h.period_start > from ? h.period_start : from;
      return end < start ? 0 : (ms(end) - ms(start)) / DAY + 1;
   };
   const longEnough = (need: number) => {
      const long = theirs.filter((h) => span(h) >= need);
      return long.length || answers.length < ENOUGH_ASKED ? long : answers;
   };

   // Customers pay all the time, in any amount: a month of real money in is held against the month they said.
   const asTotal = (): PayRouteCheck => {
      const long = longEnough(21);
      if (!long.length) return askAgain(null, addDays(today, -30));
      const said = r.amount * perMonth[r.when];
      const best = long
         .map((h) => ({ h, php: phpOf(computeMetrics(h as Extracted).income_in ?? 0, h.currency) }))
         .sort((a, b) => (b.php ?? -1) - (a.php ?? -1))[0];
      const ok = best.php == null ? null : best.php >= said * 0.75;
      const money = best.php == null ? `money in ${best.h.currency}, not compared` : `about ₱${num(best.php)} a month comes in`;
      const at = printedBank(best.h) ?? where(r);
      return { ...NONE, status: ok === false ? 'mismatch' : 'matched', seen_in: at, monthly: best.php == null ? null : Math.round(best.php), amount_ok: ok, detail: `${at}: ${money}${ok === false ? `, they said ₱${num(said)}` : ''}.` };
   };
   if (r.who === 'customers') return asTotal();

   const payWord = (x: Row) => PAY_WORD.test(textOf(x.t));
   const senderOk = (x: Row) => senderMatches(r.from, x.t, r.who === 'family');
   const tolerance = r.when === 'once' ? 0.15 : 0.25;
   const judge = (x: Row): Judged => {
      const sender = senderOk(x);
      const said = sender === true || payWord(x);
      const amount =
         x.php == null ? null
         : // "Changes" is a month's money: one payment can only be too big for it, never too small.
         r.when === 'changes' ? x.php <= r.amount * 1.25
         : // More than they said is not a worry when it is plainly the pay (a 13th month, overtime).
           Math.abs(x.php - r.amount) <= Math.max(500, r.amount * tolerance) || (said && x.php > r.amount && x.php <= r.amount * 3);
      // "Cash in from GCash 0917…", "Cash deposit": as likely their own money as their pay.
      const own = !said && isCashIn(x.t, [(x.h as Partial<Extracted>).holder_name ?? ''].filter(Boolean));
      // Something must say it is the pay: the name, the word, or the amount. The amount alone says nothing for
      // "changes", nor in a history that may be another account.
      const isPay = said || (amount === true && r.when !== 'changes' && !maybe.has(x.h));
      const worth = (sender === true ? 4 : sender === false ? -1 : 0) + (payWord(x) ? 2 : 0) + (amount === true ? 3 : 0) - (own ? 2 : 0);
      return { x, sender, amount, own, worth, isPay, off: x.php == null ? 0 : Math.abs(x.php - r.amount) };
   };
   const rows = [...theirs, ...maybe].flatMap(moneyIn).filter((x) => x.day >= from);
   const best = (list: Judged[]): Judged | null => [...list].sort((a, b) => b.worth - a.worth || a.off - b.off || b.x.day.localeCompare(a.x.day))[0] ?? null;
   const pick = (list: Row[]) => best(list.map(judge).filter((j) => j.isPay));

   let hit: Judged | null = null;
   let payday: string | null = null;
   let dayOk: boolean | null = null;
   if (r.when === 'once' || r.when === 'twice') {
      const paydays = paydaysBack(r.days, today);
      const near = (x: Row, d: string) => x.day >= addDays(d, -EARLY) && x.day <= addDays(d, LATE);
      const covering = (d: string) => theirs.find((h) => coversPayday({ start: h.period_start ?? null, end: h.period_end ?? null }, d, sentOn(h)));
      // The newest payday where the pay is there, or where a history looked far enough to say it is not (pay can come
      // LATE days after payday: a history sent before that says nothing yet).
      for (const d of paydays) {
         hit = pick(rows.filter((x) => near(x, d)));
         if (hit || theirs.some((h) => coversPayday({ start: h.period_start ?? null, end: h.period_end ?? null }, d, sentOn(h)) && (h.period_end! >= addDays(d, LATE) || sentOn(h) >= addDays(d, LATE)))) {
            payday = d;
            break;
         }
      }
      const ask = paydays.find((d) => d <= addDays(today, -3)) ?? paydays[0] ?? null;
      if (!payday) {
         if (answers.length < ENOUGH_ASKED) return askAgain(ask, ask);
         return { ...notThere(null, answers[0]), payday: ask, detail: `They sent ${answers.length} ${where(r)} histories; none shows payday ${ask ? dayMonth(ask) : ''}.` };
      }
      dayOk = hit ? true : null;
      if (!hit) {
         // Not around that day: the same sender or a payroll line on another day means the day is wrong, not the pay.
         // Not a line that belongs to another of their paydays (then the last pay did not come).
         const day = payday;
         const other = rows.filter((x) => x.day > addDays(day, -31) && !paydays.some((d) => near(x, d))).map(judge);
         hit = [...other].filter((j) => (j.sender === true || payWord(j.x)) && j.amount !== false).sort((a, b) => b.worth - a.worth || b.x.day.localeCompare(a.x.day))[0] ?? null;
         if (!hit) {
            const before = paydays.filter((d) => d < day).map((d) => pick(rows.filter((x) => near(x, d)))).find(Boolean) ?? null;
            return notThere(day, covering(day), before ? ` Last seen ${dayMonth(before.x.day)}: ${printed(before.x)}.` : '');
         }
         dayOk = false;
      }
   } else {
      hit = pick(rows);
      if (!hit) {
         // Family sends with the name hidden ("AN***A"), or none: a month of money in is all there is to compare.
         if (r.who === 'family' && r.when === 'changes') return asTotal();
         const long = longEnough(r.when === 'weekly' ? 10 : 21);
         return long.length ? notThere(null, long[0]) : askAgain(null, addDays(today, r.when === 'weekly' ? -14 : -30));
      }
   }

   const { x, sender, amount, own } = hit;
   // A 13th month or overtime does not make a normal month bigger.
   const usual = x.php == null ? null : x.php > r.amount * (1 + tolerance) ? r.amount : x.php;
   let monthly = usual == null ? null : usual * perMonth[r.when];
   let amountOk = amount;
   if (r.when === 'changes' && x.php != null) {
      // "It changes": every payment by that sender, a month. Two ways to make a month of it: over the days the history
      // shows, and from one payment to the next. Too little only when a whole month is shown and both say so.
      const same = rows.filter((y) => y.h === x.h && (sender === true ? senderOk(y) === true : payWord(y))).sort((a, b) => a.day.localeCompare(b.day));
      const total = same.reduce((sum, y) => sum + (y.php ?? 0), 0);
      const gap = (ms(same[same.length - 1].day) - ms(same[0].day)) / DAY;
      const shown = span(x.h);
      const rates = [...(shown >= 28 ? [total / (shown / 30.4)] : []), ...(gap >= 5 ? [((total - (same[0].php ?? 0)) / gap) * 30.4] : [])];
      const fits = rates.find((n) => n >= r.amount * 0.75);
      monthly = fits ?? (shown >= 28 ? rates[0] : null);
      amountOk = fits != null ? true : shown >= 28 ? false : null;
   }
   const seenBy = senderOf(x.t);
   const at = `${printedBank(x.h) ?? where(r)}${maybe.has(x.h) ? ` (they said ${where(r)})` : ''}`;
   const foreign = !!x.h.currency && x.h.currency.toUpperCase() !== 'PHP';
   const wrong = [
      dayOk === false ? `paid on ${dayMonth(x.day)}, not ${r.days.map((d) => (d === 31 ? 'the last day' : `day ${d}`)).join(' or ')}` : null,
      amountOk !== false ? null
      : r.when === 'changes' ? `about ₱${num(monthly ?? 0)} a month came in, they said ₱${num(r.amount)}`
      : `${printed(x)}${foreign ? ` (about ₱${num(x.php ?? 0)})` : ''} came in, they said ₱${num(r.amount)}`,
      own ? `${printed(x)} on ${dayMonth(x.day)} came in as “${(x.t.description || x.t.source_text || '').replace(/\s+/g, ' ').trim().slice(0, 40)}”, which can be their own money`
      : sender === false ? `sent by “${seenBy}”, they said ${r.from}`
      : null
   ].filter((s): s is string => s !== null);
   const by = sender === true ? `, from ${seenBy ?? r.from}` : seenBy && !bankOf(seenBy) ? `, sender shown as “${seenBy}”` : ' (the history does not say who sent it)';
   return {
      status: wrong.length ? 'mismatch' : 'matched',
      payday,
      ask_from: null,
      seen_amount: x.t.amount,
      seen_currency: (x.h.currency ?? 'PHP').toUpperCase(),
      seen_on: x.day,
      seen_sender: seenBy,
      seen_in: at,
      monthly: monthly == null || own ? null : Math.round(monthly),
      day_ok: dayOk,
      amount_ok: amountOk,
      sender_ok: sender,
      detail: wrong.length ? `Not as they said: ${wrong.join('; ')}.` : `${printed(x)} on ${dayMonth(x.day)} in ${at}${by}${x.php == null ? ` (${x.h.currency}: amount not compared)` : ''}.`
   };
};

/** A saved answer, or null when it is missing or not one. Pure. */
export const payRouteFrom = (v: unknown): PayRoute | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<PayRoute>) : null;
   if (!o || !['gcash', 'maya', 'bank', 'cash'].includes(o.where as string) || !['once', 'twice', 'weekly', 'changes'].includes(o.when as string)) return null;
   if (!['employer', 'customers', 'family'].includes(o.who as string) || !Number.isFinite(o.amount) || (o.amount as number) <= 0 || !Array.isArray(o.days)) return null;
   const days = o.days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 31);
   if ((o.when === 'once' && days.length !== 1) || (o.when === 'twice' && days.length !== 2)) return null;
   // One line each, as short as the card allows: these go into a team message.
   const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '') || null;
   return { where: o.where!, account: line(o.account, 40), when: o.when!, days, amount: o.amount!, who: o.who!, from: line(o.from, 60) };
};

type Svc = Pick<SupabaseClient, 'from'>;
/** Work it out from these histories and save it, when they answered the card. Never throws. */
export const savePayRouteCheck = async (svc: Svc, userId: string, histories: HistoryDoc[], o: { today: string; checkedAt: string; dry?: boolean }): Promise<PayRouteCheck | null> => {
   try {
      const { data, error } = await svc.from('users').select('pay_route, pay_route_at').eq('id', userId).maybeSingle();
      const user = data as { pay_route?: unknown; pay_route_at?: string | null } | null;
      const route = error ? null : payRouteFrom(user?.pay_route);
      if (!route) return null;
      const check = payRouteCheck(route, histories, o.today, user?.pay_route_at ?? null);
      if (!o.dry) {
         // As pay_landings: a run that started earlier never saves over one that started later.
         const row = { ...check, route_at: user?.pay_route_at ?? null, checked_at: o.checkedAt };
         const changed = await svc.from('pay_route_checks').update(row).eq('user_id', userId).lte('checked_at', o.checkedAt).select('user_id');
         const { error: bad } =
            changed.error || changed.data?.length
               ? changed
               : await svc.from('pay_route_checks').upsert({ user_id: userId, ...row }, { onConflict: 'user_id', ignoreDuplicates: true });
         if (bad) console.warn('pay route: not saved', bad.message);
      }
      return check;
   } catch (err) {
      console.warn('pay route failed', err instanceof Error ? err.message : String(err));
      return null;
   }
};

export const PAY_ROUTE_KINDS = new Set(['pay_route_check']);
/**
 * Right after they save the card (check-loan-input kind pay_route_check): look in the histories we already hold, and say
 * only whether the account's history is still needed and from which day. Never what matched or didn't. The same rule as
 * app_private.pay_route_from: not when their payslip's pay was already seen landing. Never throws; when in doubt, no ask.
 */
export const payRouteReply = async (svc: Svc, userId: string, now = Date.now()): Promise<{ ok: boolean; ask: boolean; from: string | null }> => {
   const no = { ok: false, ask: false, from: null };
   try {
      const landing = await refreshPayLanding(svc, userId, { now });
      if (!landing) return no;
      const { data, error } = await svc.from('pay_route_checks').select('status, ask_from').eq('user_id', userId).maybeSingle();
      if (error) return no;
      const c = data as Pick<PayRouteCheck, 'status' | 'ask_from'> | null;
      const ask = landing.status !== 'landed' && c?.status === 'no_history' && !!c.ask_from;
      return { ok: true, ask, from: ask ? (c?.ask_from ?? null) : null };
   } catch (err) {
      console.warn('pay route reply failed', err instanceof Error ? err.message : String(err));
      return no;
   }
};

const ICON: Record<PayRouteCheck['status'], string> = { matched: '✅', mismatch: '⚠️', not_found: '⚠️', no_history: '❔', cash: '💵' };
/** The team's line on a loan request: what they said, and what their history shows. Pure. */
export const payRouteLine = (route: PayRoute, check: Pick<PayRouteCheck, 'status' | 'detail'> | null): string =>
   `💰 Pay: ${payRouteSaid(route)}\n${check ? `${ICON[check.status]} ${check.detail}` : '❔ Not checked against a history yet.'}`;

/** The same, loaded for one person. Nothing when they never answered, or on any failure. */
export const loadPayRouteLines = async (svc: Svc, userId: string | null | undefined): Promise<string[]> => {
   if (!userId) return [];
   try {
      const [u, c] = await Promise.all([
         svc.from('users').select('pay_route, pay_route_at').eq('id', userId).maybeSingle(),
         svc.from('pay_route_checks').select('status, detail, route_at').eq('user_id', userId).maybeSingle()
      ]);
      const user = u.error ? null : (u.data as { pay_route?: unknown; pay_route_at?: string | null } | null);
      const route = payRouteFrom(user?.pay_route);
      const check = c.error ? null : (c.data as (Pick<PayRouteCheck, 'status' | 'detail'> & { route_at: string | null }) | null);
      // A check of an older answer says nothing about this one.
      const fresh = check && Date.parse(check.route_at ?? '') === Date.parse(user?.pay_route_at ?? '') ? check : null;
      return route ? [payRouteLine(route, fresh)] : [];
   } catch {
      return [];
   }
};

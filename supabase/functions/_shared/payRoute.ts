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
import { matchGambling } from './intakeInterviewSignals.ts';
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
/** "Ate Joy" is Joy. These words are never on the bank's line. */
const KIN = new Set(
   (
      'mother mom mommy mama mum nanay inay ina father dad daddy papa tatay itay ama parent parents magulang brother sister bro sis kuya ate kapatid husband wife asawa hubby misis mister ' +
      'partner spouse boyfriend girlfriend bf gf jowa son daughter anak child children aunt auntie tita uncle tito cousin pinsan lola lolo grandmother grandfather grandma grandpa relative relatives kamag friend kaibigan in law'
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
/** Names as GCash hides them ("AN***A C.", "MA**A TE**A R."): each hidden word's first and last letters, and the surname's initial. */
const hiddenNames = (text: string): Array<{ parts: Array<[string, string]>; initial: string }> =>
   [...text.matchAll(/((?:[A-Za-z]+[*•]+[A-Za-z]*\s+)*[A-Za-z]+[*•]+[A-Za-z]*)(?:\s+([A-Za-z])\b)?/g)].map((m) => ({
      parts: [...m[1].matchAll(/([A-Za-z]+)[*•]+([A-Za-z]*)/g)].map((w): [string, string] => [w[1].toLowerCase(), w[2].toLowerCase()]),
      initial: (m[2] ?? '').toLowerCase()
   }));
/** Letters a statement line prints anyway: never a company's initials ("Ref No", "ATM deposit"). A bank's name neither. */
const NOT_INITIALS = new Set('ref atm pos trn txn tax fee net php usd pin otp app web sms'.split(' '));
/** Words beside a name on a line: nobody's name. */
const LINE_WORDS = new Set('via from to instapay pesonet ref reference no number account acct transfer transferred mobile app online received sent money gcash maya paymaya bank'.split(' '));
/**
 * Is the sender they named in this line of the history? true, false (another name is printed) or null (no name, or one
 * we can't judge). person = they named a person: one shared first name is then not enough ("Maria Santos", "MARIA
 * REYES"). Pure.
 */
export const senderMatches = (said: string | null, t: Pick<ExtractedTransaction, 'description' | 'source_text'>, person = false): boolean | null => {
   if (!said) return null;
   const text = textOf(t);
   const line = words(text);
   const all = words(said).filter((w) => !person || !KIN.has(w));
   if (!all.length) return null;
   const own = all.filter((w) => w.length >= 3 && !COMMON.has(w));
   const joined = line.join('');
   // "SAMPLETRADING PAYROLL" is Sample Trading; a short word must stand on its own.
   const has = (w: string) => line.includes(w) || (w.length >= 5 && joined.includes(w));
   const seen = senderOf(t);
   if (!LENDER.test(text) || LENDER.test(said)) {
      const got = own.filter(has);
      // A name made only of common or very short words ("Global Services", "J&T"): all of them, in that order.
      if (!own.length ? ` ${line.join(' ')} `.includes(` ${all.join(' ')} `) : got.length === own.length || got.length >= 2) return true;
      const initials = all.map((w) => w[0]).join('');
      if (!person && initials.length >= 3 && !NOT_INITIALS.has(initials) && !bankOf(initials) && line.includes(initials)) return true;
      if (got.length === 1) {
         // One word of several: yes when no other name is printed, and the initial right after it fits ("MARIA S.").
         const saidJoined = all.join('');
         const another = words(seen ?? '').some((w) => w.length >= 3 && !COMMON.has(w) && !LINE_WORDS.has(w) && !PAY_WORD.test(w) && !bankOf(w) && !saidJoined.includes(w));
         if (another) return person ? false : null;
         const next = line[line.indexOf(got[0]) + 1] ?? '';
         return line.includes(got[0]) && /^[a-z]$/.test(next) && !all.some((w) => w !== got[0] && w[0] === next) ? null : true;
      }
   }
   const hidden = hiddenNames(text);
   if (hidden.length) {
      const same = ({ parts, initial }: (typeof hidden)[number]) => {
         const found = parts.map(([a, b]) => (a.length + b.length < 2 ? -1 : all.findIndex((w) => w.length > a.length + b.length && w.startsWith(a) && w.endsWith(b)))).filter((i) => i >= 0);
         if (!found.length) return false;
         if (all.length < 2) return true;
         // The surname decides: its initial, or the second hidden word.
         return initial ? all.some((o, j) => !found.includes(j) && o.startsWith(initial)) : parts.length < 2 || new Set(found).size > 1;
      };
      return hidden.some(same) ? true : null;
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
   if (words(where(r)).some((w) => w.length >= 4 && !BANK_COMMON.has(w) && printedWords.includes(w))) return 'theirs';
   return sentAfter(h, answeredAt) ? 'theirs' : 'maybe';
};
/** Words in many banks' names: "Philippine Savings Bank" is not the Bank of the Philippine Islands. */
const BANK_COMMON = new Set('bank banks banking philippine philippines savings saving national islands island rural commercial universal digital network development united city first'.split(' '));
const sentAfter = (h: HistoryDoc, at: string | null): boolean => !!at && !!h.sent_at && Date.parse(h.sent_at) >= Date.parse(at);
/** So many histories of that account were sent after the card, and still none shows a payday: stop asking, the team looks. */
const ENOUGH_ASKED = 2;
/** The same for histories of any account: they may have picked the wrong bank on the card, which does not come back. */
const ENOUGH_SENT = 3;
const sendsIn = (list: HistoryDoc[]) => new Set(list.map((h, i) => h.send ?? h.sent_at ?? `#${i}`)).size;

/** What they said, in one line for the team. Pure. */
export const payRouteSaid = (r: PayRoute): string => {
   const ord = (d: number) => (d === 31 ? 'the last day' : `the ${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`);
   const when = r.when === 'weekly' ? 'every week' : r.when === 'changes' ? 'a month, days change' : `on ${r.days.map(ord).join(' and ')}`;
   const who = r.who === 'customers' ? 'from customers' : `from ${r.from}${r.who === 'family' ? ' (family)' : ''}`;
   return `₱${num(r.amount)} ${when}, ${who}, into ${where(r)}`;
};

const NONE = { payday: null, ask_from: null, seen_amount: null, seen_currency: null, seen_on: null, seen_sender: null, seen_in: null, monthly: null, day_ok: null, amount_ok: null, sender_ok: null };
type Judged = { x: Row; sender: boolean | null; amount: boolean | null; own: boolean; worth: number; isPay: boolean; weak: boolean; off: number };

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
   const elsewhere = new Set(recent.filter((h) => sideOf(r, h, answeredAt) === 'other'));
   const answers = theirs.filter((h) => sentAfter(h, answeredAt));
   const anySent = sendsIn(recent.filter((h) => sentAfter(h, answeredAt)));
   const enough = sendsIn(answers) >= ENOUGH_ASKED || anySent >= ENOUGH_SENT;
   const sentOn = (h: HistoryDoc) => h.sent ?? today;
   const askAgain = (payday: string | null, ask: string | null): PayRouteCheck => ({
      ...NONE, status: 'no_history', payday, ask_from: ask,
      detail: `No ${where(r)} history ${payday ? `that shows payday ${dayMonth(payday)}` : 'long enough to see their pay'} yet.`
   });
   const notThere = (payday: string | null, h: HistoryDoc | undefined, more = ''): PayRouteCheck => ({
      ...NONE, status: 'not_found', payday, seen_in: h ? (printedBank(h) ?? where(r)) : where(r),
      detail: `${where(r)} history${payday ? ` covers payday ${dayMonth(payday)}` : ''}: no pay like that in it.${more}`
   });
   /** Asked often enough: the team looks, with what they did send. */
   const stopped = (payday: string | null): PayRouteCheck => ({
      ...notThere(payday, answers[0]),
      detail: answers.length
         ? `They sent ${sendsIn(answers)} ${where(r)} histor${sendsIn(answers) === 1 ? 'y' : 'ies'}; none shows ${payday ? `payday ${dayMonth(payday)}` : 'their pay'}.`
         : `They sent ${anySent} histories; none of them is ${where(r)}.`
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
      return long.length || !enough ? long : answers;
   };

   // Customers pay all the time, in any amount: a month of real money in is held against the month they said.
   // only = which rows count (family money with the sender's name hidden).
   const asTotal = (only: ((x: Row) => boolean) | null = null): PayRouteCheck => {
      const all = longEnough(21);
      if (!all.length) return enough ? stopped(null) : askAgain(null, addDays(today, -30));
      const long = only ? all.filter((h) => moneyIn(h).some((x) => x.day >= from && only(x))) : all;
      if (!long.length) return notThere(null, all[0]);
      const aMonth = (h: HistoryDoc): number | null => {
         if (!only) return phpOf(computeMetrics(h as Extracted).income_in ?? 0, h.currency);
         const php = moneyIn(h).filter((x) => x.day >= from && only(x)).map((x) => x.php);
         return php.includes(null) ? null : php.reduce((sum: number, n) => sum + (n ?? 0), 0) / Math.max(1, span(h) / 30.4);
      };
      const said = r.amount * perMonth[r.when];
      const best = long
         .map((h) => ({ h, php: aMonth(h) }))
         .sort((a, b) => (b.php ?? -1) - (a.php ?? -1))[0];
      const ok = best.php == null ? null : best.php >= said * 0.75;
      const money = best.php == null ? `money in ${best.h.currency}, not compared` : `about ₱${num(best.php)} a month comes in`;
      const at = printedBank(best.h) ?? where(r);
      return { ...NONE, status: ok === false ? 'mismatch' : 'matched', seen_in: at, monthly: best.php == null ? null : Math.round(best.php), amount_ok: ok, detail: `${at}: ${money}${ok === false ? `, they said ₱${num(said)}` : ''}.` };
   };
   if (r.who === 'customers') return asTotal();

   // "CASINO PLUS payout" is no pay.
   const payWord = (x: Row) => PAY_WORD.test(textOf(x.t)) && !matchGambling(textOf(x.t));
   const senderOk = (x: Row) => senderMatches(r.from, x.t, r.who === 'family');
   const tolerance = r.when === 'once' ? 0.15 : 0.25;
   const ownMoney = (x: Row) => isCashIn(x.t, [(x.h as Partial<Extracted>).holder_name ?? ''].filter(Boolean));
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
      const own = !said && ownMoney(x);
      // ₱350 back from the employer next to a pay of ₱18,000 is not the pay.
      const tiny = r.when !== 'changes' && x.php != null && x.php < r.amount * 0.2;
      // Something must say it is the pay: the name, the word, or the amount. The amount alone says nothing for
      // "changes", nor in a history that may be another account.
      const isPay = said || (amount === true && r.when !== 'changes' && !maybe.has(x.h) && !elsewhere.has(x.h) && !matchGambling(textOf(x.t)));
      const worth = (sender === true ? 4 : sender === false ? -1 : 0) + (payWord(x) ? 2 : 0) + (amount === true ? 3 : 0) - (own ? 2 : 0) - (tiny ? 4 : 0);
      // Another name, maybe their own money, or next to nothing: shown to the team only when nothing better is there.
      return { x, sender, amount, own, worth, isPay, weak: sender === false || own || tiny, off: x.php == null ? 0 : Math.abs(x.php - r.amount) };
   };
   const rows = [...theirs, ...maybe].flatMap(moneyIn).filter((x) => x.day >= from);
   const best = (list: Judged[]): Judged | null => [...list].sort((a, b) => b.worth - a.worth || a.off - b.off || b.x.day.localeCompare(a.x.day))[0] ?? null;
   const pick = (list: Row[]) => best(list.map(judge).filter((j) => j.isPay));

   /** Their pay in an account they did not name: the sender's name, or a payroll line of that amount. */
   const inAnother = (): Judged | null =>
      best([...elsewhere].flatMap(moneyIn).filter((x) => x.day >= from).map(judge).filter((j) => (j.sender === true && j.amount !== false) || (payWord(j.x) && j.amount === true && j.sender !== false)));

   let hit: Judged | null = null;
   let payday: string | null = null;
   let dayOk: boolean | null = null;
   // A payday still to come counts too: pay comes early for a weekend.
   const paydays = paydaysBack(r.days, addDays(today, EARLY), LOOK_BACK + EARLY);
   const near = (x: Row, d: string) => x.day >= addDays(d, -EARLY) && x.day <= addDays(d, LATE);
   // A history that looked far enough to say the pay is not there (pay can come LATE days after payday: a history sent
   // before that says nothing yet).
   const looked = (h: HistoryDoc, d: string) =>
      coversPayday({ start: h.period_start ?? null, end: h.period_end ?? null }, d, sentOn(h)) && (h.period_end! >= addDays(d, LATE) || sentOn(h) >= addDays(d, LATE));
   if (r.when === 'once' || r.when === 'twice') {
      // The newest payday where the pay is there, or where a history says it is not.
      let weak: { j: Judged; d: string } | null = null;
      for (const d of paydays) {
         const j = pick(rows.filter((x) => near(x, d)));
         if (j && !j.weak) hit = j;
         else if (j) weak ??= { j, d };
         if (hit || theirs.some((h) => looked(h, d))) {
            payday = d;
            break;
         }
      }
      if (hit) dayOk = true;
      if (!hit) {
         // Not around that day: the same sender or a payroll line on another day means the day is wrong, not the pay.
         // Not a line that belongs to another of their paydays (then the last pay did not come).
         const after = payday ? addDays(payday, -31) : from;
         const other = rows.filter((x) => x.day > after && !paydays.some((d) => near(x, d))).map(judge);
         hit = best(other.filter((j) => (j.sender === true || payWord(j.x)) && j.amount !== false));
         if (hit) dayOk = false;
      }
      if (!hit && (hit = inAnother())) {
         const day = hit.x;
         payday = paydays.find((d) => near(day, d)) ?? null;
         dayOk = payday !== null;
      }
      if (!hit && weak) [hit, payday, dayOk] = [weak.j, weak.d, true];
      if (!hit) {
         const past = paydays.filter((d) => d <= today);
         const ask = past.find((d) => d <= addDays(today, -3)) ?? past[0] ?? null;
         const day = payday;
         if (!day) return enough ? { ...stopped(ask), payday: ask } : askAgain(ask, ask);
         const before = paydays.filter((d) => d < day).map((d) => pick(rows.filter((x) => near(x, d)))).find(Boolean) ?? null;
         return notThere(day, theirs.find((h) => looked(h, day)), before ? ` Last seen ${dayMonth(before.x.day)}: ${printed(before.x)}.` : '');
      }
   } else {
      hit = pick(rows);
      if (!hit || hit.weak) hit = inAnother() ?? hit;
      if (!hit) {
         // Family sends with the name hidden ("AN***A"), or none: a month of that money is all there is to compare. Never
         // money with another name on it, nor what may be their own.
         if (r.who === 'family' && r.when === 'changes') return asTotal((x) => senderOk(x) !== false && !ownMoney(x) && !matchGambling(textOf(x.t)));
         const long = longEnough(r.when === 'weekly' ? 10 : 21);
         if (long.length) return notThere(null, long[0]);
         return enough ? stopped(null) : askAgain(null, addDays(today, r.when === 'weekly' ? -14 : -30));
      }
   }

   const { x, sender, amount, own } = hit;
   const all = elsewhere.has(x.h) ? moneyIn(x.h).filter((y) => y.day >= from) : rows;
   // Sent in two parts on one day: the pay is both.
   const parts = amount === false && r.when !== 'changes' && (x.php ?? 0) < r.amount ? all.filter((y) => y.h === x.h && Math.abs(ms(y.day) - ms(x.day)) <= DAY && (senderOk(y) === true || payWord(y))) : [];
   const whole = parts.reduce((sum, y) => sum + (y.php ?? 0), 0);
   const inParts = parts.length > 1 && whole >= r.amount - Math.max(500, r.amount * tolerance) && whole <= r.amount * 3;
   const php = inParts ? whole : x.php;
   const seenAmount = inParts ? parts.reduce((sum, y) => sum + y.t.amount, 0) : x.t.amount;
   // A 13th month or overtime does not make a normal month bigger.
   const usual = php == null ? null : php > r.amount * (1 + tolerance) ? r.amount : php;
   let monthly = usual == null ? null : usual * perMonth[r.when];
   let amountOk = inParts ? true : amount;
   // Paid twice a month or every week, and some of those days show no pay: the month is what was seen, not what was said.
   let missing: string | null = null;
   const seenOn = (paid: number, of: number, text: string) => {
      if (!paid || paid >= of) return;
      if (monthly != null) monthly *= paid / of;
      if (paid / of < 0.75) missing = text;
   };
   if (r.when === 'twice' && dayOk) {
      const from2 = (h: HistoryDoc, d: string) => !!h.period_start && h.period_start <= addDays(d, -EARLY) && looked(h, d);
      const shown = paydays.filter((d) => (elsewhere.has(x.h) ? [x.h] : theirs).some((h) => from2(h, d)));
      const paid = shown.filter((d) => {
         const j = pick(all.filter((y) => near(y, d)));
         return !!j && !j.weak;
      });
      seenOn(paid.length, shown.length, `the pay shows on ${paid.length} of ${shown.length} paydays`);
   } else if (r.when === 'weekly') {
      const weeks = Math.floor(span(x.h) / 7);
      const paid = new Set(all.filter((y) => y.h === x.h).map(judge).filter((j) => j.isPay && !j.weak).map((j) => j.x.day)).size;
      if (weeks >= 3) seenOn(paid, weeks, `the pay shows ${paid} time${paid === 1 ? '' : 's'} in ${weeks} weeks`);
   }
   if (r.when === 'changes' && x.php != null) {
      // "It changes": every payment by that sender, a month. Two ways to make a month of it: over the days the history
      // shows, and from one payment to the next. Too little only when a whole month is shown and both say so.
      const same = all.filter((y) => y.h === x.h && (sender === true ? senderOk(y) === true : payWord(y))).sort((a, b) => a.day.localeCompare(b.day));
      const total = same.reduce((sum, y) => sum + (y.php ?? 0), 0);
      const gap = (ms(same[same.length - 1].day) - ms(same[0].day)) / DAY;
      const shown = span(x.h);
      const rates = [...(shown >= 28 ? [total / (shown / 30.4)] : []), ...(gap >= 5 ? [((total - (same[0].php ?? 0)) / gap) * 30.4] : [])];
      const fits = rates.find((n) => n >= r.amount * 0.75);
      monthly = fits ?? (shown >= 28 ? rates[0] : null);
      amountOk = fits != null ? true : shown >= 28 ? false : null;
   }
   const seenBy = senderOf(x.t);
   const printedSeen = inParts ? `${printed(x).replace(/[\d,]+$/, '')}${num(seenAmount)}` : printed(x);
   const at = `${printedBank(x.h) ?? where(r)}${maybe.has(x.h) ? ` (they said ${where(r)})` : ''}`;
   const foreign = !!x.h.currency && x.h.currency.toUpperCase() !== 'PHP';
   const wrong = [
      elsewhere.has(x.h) ? `${printedSeen} on ${dayMonth(x.day)} came into ${printedBank(x.h)}, they said ${where(r)}` : null,
      missing,
      dayOk === false ? `paid on ${dayMonth(x.day)}, not ${r.days.map((d) => (d === 31 ? 'the last day' : `day ${d}`)).join(' or ')}` : null,
      amountOk !== false ? null
      : r.when === 'changes' ? `about ₱${num(monthly ?? 0)} a month came in, they said ₱${num(r.amount)}`
      : `${printedSeen}${foreign ? ` (about ₱${num(x.php ?? 0)})` : ''} came in, they said ₱${num(r.amount)}`,
      own ? `${printed(x)} on ${dayMonth(x.day)} came in as “${(x.t.description || x.t.source_text || '').replace(/\s+/g, ' ').trim().slice(0, 40)}”, which can be their own money`
      : sender === false ? `sent by “${seenBy}”, they said ${r.from}`
      : null
   ].filter((s): s is string => s !== null);
   const by = sender === true ? `, from ${seenBy ?? r.from}` : seenBy && !bankOf(seenBy) ? `, sender shown as “${seenBy}”` : ' (the history does not say who sent it)';
   return {
      status: wrong.length ? 'mismatch' : 'matched',
      payday,
      ask_from: null,
      seen_amount: seenAmount,
      seen_currency: (x.h.currency ?? 'PHP').toUpperCase(),
      seen_on: x.day,
      seen_sender: seenBy,
      seen_in: at,
      monthly: monthly == null || own ? null : Math.round(monthly),
      day_ok: dayOk,
      amount_ok: amountOk,
      sender_ok: sender,
      detail: wrong.length ? `Not as they said: ${wrong.join('; ')}.` : `${printedSeen} on ${dayMonth(x.day)} in ${at}${by}${x.php == null ? ` (${x.h.currency}: amount not compared)` : ''}.`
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

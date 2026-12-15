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
import { senderOf } from './scanFacts.ts';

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

// Words that are in many companies' names: they never make two names the same.
const COMMON = new Set(
   'the and of inc incorporated corp corporation co company ltd llc wll opc services service solutions group holdings trading enterprises enterprise store stores philippines phils phil international intl global manpower agency'.split(' ')
);
const words = (s: string) =>
   s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean);
/** Is the sender they named in this line of the history? true, false (another name is printed) or null (no name). Pure. */
export const senderMatches = (said: string | null, t: Pick<ExtractedTransaction, 'description' | 'source_text'>): boolean | null => {
   if (!said) return null;
   const line = words(`${t.description ?? ''} ${t.source_text ?? ''}`);
   const all = words(said);
   const own = all.filter((w) => w.length >= 3 && !COMMON.has(w));
   const joined = line.join('');
   // "SAMPLETRADING PAYROLL" is Sample Trading; a short word must stand on its own.
   const has = (w: string) => line.includes(w) || (w.length >= 5 && joined.includes(w));
   // A name made only of common words ("Global Services"): every one of them must be there.
   if (own.length ? own.some(has) : all.length > 0 && all.every(has)) return true;
   if (all.length >= 2 && line.includes(all.map((w) => w[0]).join('')) && all.length >= 3) return true;
   const seen = senderOf(t);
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

/** A history of another account than the one they named. When we can't tell, it could be theirs. Pure. */
const notTheirs = (r: PayRoute, h: HistoryDoc): boolean => {
   const bank = h.institution ?? (h.doc_type === 'gcash_history' ? 'GCash' : h.doc_type === 'maya_history' ? 'Maya' : null);
   if (bankOf(where(r))) return isOtherBank(where(r), bank);
   // A bank we don't know by name ("Sample Remit"): a history of one we do know is another account, unless the names share a word.
   return !!bankOf(bank) && !words(where(r)).some((w) => w.length >= 4 && words(bank ?? '').join('').includes(w));
};

/** What they said, in one line for the team. Pure. */
export const payRouteSaid = (r: PayRoute): string => {
   const ord = (d: number) => (d === 31 ? 'the last day' : `the ${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`);
   const when = r.when === 'weekly' ? 'every week' : r.when === 'changes' ? 'a month, days change' : `on ${r.days.map(ord).join(' and ')}`;
   const who = r.who === 'customers' ? 'from customers' : `from ${r.from}${r.who === 'family' ? ' (family)' : ''}`;
   return `₱${num(r.amount)} ${when}, ${who}, into ${where(r)}`;
};

/** Their answer against their own histories. Pure. */
export const payRouteCheck = (r: PayRoute, histories: HistoryDoc[], today: string): PayRouteCheck => {
   const none = { payday: null, ask_from: null, seen_amount: null, seen_currency: null, seen_on: null, seen_sender: null, seen_in: null, monthly: null, day_ok: null, amount_ok: null, sender_ok: null };
   if (r.where === 'cash') return { ...none, status: 'cash', detail: 'Paid in cash: there is no history to look in. Ask the employer.' };
   // A history whose bank we can't read could be theirs: only one we know to be another account is left out.
   const mine = histories.filter((h) => !notTheirs(r, h));
   const from = addDays(today, -LOOK_BACK);
   const fixed = r.when === 'once' || r.when === 'twice';
   const paydays = fixed ? paydaysBack(r.days, today) : [];
   const covers = (h: HistoryDoc, day: string) => coversPayday({ start: h.period_start ?? null, end: h.period_end ?? null }, day, h.sent ?? today);
   const covering = fixed
      ? paydays.filter((d) => mine.some((h) => covers(h, d)))
      : [];
   const span = (h: HistoryDoc) => (h.period_start && h.period_end && h.period_end >= from ? (ms(h.period_end) - ms(h.period_start)) / DAY + 1 : 0);
   const long = fixed ? [] : mine.filter((h) => span(h) >= (r.when === 'weekly' ? 10 : 21));
   if (fixed ? !covering.length : !long.length) {
      const ask = fixed ? (paydays.find((d) => d <= addDays(today, -3)) ?? null) : addDays(today, r.when === 'weekly' ? -14 : -30);
      return { ...none, status: 'no_history', payday: fixed ? ask : null, ask_from: ask, detail: `No ${where(r)} history ${fixed && ask ? `that shows payday ${dayMonth(ask)}` : 'long enough to see their pay'} yet.` };
   }

   // "It changes": there is no one payment to find, so a month of real money in is held against the month they said.
   if (r.when === 'changes' && r.who !== 'employer') {
      const best = long
         .map((h) => ({ h, php: phpOf(computeMetrics(h as Extracted).income_in ?? 0, h.currency) }))
         .sort((a, b) => (b.php ?? -1) - (a.php ?? -1))[0];
      const ok = best.php == null ? null : best.php >= r.amount * 0.75;
      const money = best.php == null ? `money in ${best.h.currency}, not compared` : `about ₱${num(best.php)} a month comes in`;
      return { ...none, status: ok === false ? 'mismatch' : 'matched', seen_in: best.h.institution ?? where(r), monthly: best.php == null ? null : Math.round(best.php), amount_ok: ok, detail: `${best.h.institution ?? where(r)}: ${money}${ok === false ? ', less than they said' : ''}.` };
   }

   const tolerance = r.when === 'weekly' || r.when === 'changes' ? 0.25 : 0.15;
   const amountOk = (x: Row): boolean | null => {
      if (x.php == null) return null;
      // "Changes" is a month's money: one payment can only be too big for it, never too small.
      if (r.when === 'changes') return x.php <= r.amount * 1.25;
      const slack = Math.max(500, r.amount * tolerance);
      // More than they said is not a worry when it is plainly the pay (a 13th month, overtime).
      return Math.abs(x.php - r.amount) <= slack || (x.php > r.amount && x.php <= r.amount * 3 && (senderMatches(r.from, x.t) === true || PAY_WORD.test(`${x.t.description} ${x.t.source_text}`)));
   };
   const judge = (x: Row) => {
      const sender = senderMatches(r.from, x.t);
      const pay = PAY_WORD.test(`${x.t.description} ${x.t.source_text}`);
      const amount = amountOk(x);
      const worth = (sender === true ? 4 : sender === false ? -1 : 0) + (pay ? 2 : 0) + (amount === true ? 3 : 0);
      // Something must say it is the pay: the name, the word, or the amount (the amount alone means nothing for "changes").
      const isPay = sender === true || pay || (amount === true && r.when !== 'changes');
      return { x, sender, amount, worth, isPay, off: x.php == null ? 0 : Math.abs(x.php - r.amount) };
   };
   const rows = mine.filter((h) => !h.period_end || h.period_end >= from).flatMap(moneyIn).filter((x) => x.day >= from);
   const pick = (list: Row[]) => list.map(judge).filter((j) => j.isPay).sort((a, b) => b.worth - a.worth || a.off - b.off || b.x.day.localeCompare(a.x.day))[0] ?? null;

   // The newest payday a history covers decides; an earlier one only says when the pay was last seen.
   const payday = covering[0] ?? null;
   const inWindow = (day: string) => rows.filter((x) => x.day >= addDays(day, -EARLY) && x.day <= addDays(day, LATE));
   let hit = payday ? pick(inWindow(payday)) : pick(rows);
   let dayOk: boolean | null = payday && hit ? true : null;
   if (payday && !hit) {
      // Not around that day: the same sender or a payroll line on another day means the day is wrong, not the pay. Not
      // a line that belongs to another of their paydays (then the last pay did not come).
      const other = rows.filter((x) => x.day > addDays(payday, -31) && !paydays.some((d) => x.day >= addDays(d, -EARLY) && x.day <= addDays(d, LATE)));
      const named = other.map(judge).filter((j) => (j.sender === true || PAY_WORD.test(`${j.x.t.description} ${j.x.t.source_text}`)) && j.amount !== false);
      hit = named.sort((a, b) => b.worth - a.worth || b.x.day.localeCompare(a.x.day))[0] ?? null;
      dayOk = hit ? false : null;
   }
   if (!hit) {
      const before = covering.slice(1).map((d) => pick(inWindow(d))).find(Boolean) ?? null;
      return { ...none, status: 'not_found', payday, seen_in: (payday ? mine.find((h) => covers(h, payday)) : long[0])?.institution ?? where(r),
         detail: `${where(r)} history${payday ? ` covers payday ${dayMonth(payday)}` : ''}: no pay like that in it.${before ? ` Last seen ${dayMonth(before.x.day)}: ${printed(before.x)}.` : ''}` };
   }
   const { x, sender, amount } = hit;
   // "Changes" with an employer: every payment by that sender in the history, a month.
   let monthly = x.php == null ? null : x.php * perMonth[r.when];
   let amountFits = amount;
   if (r.when === 'changes' && x.php != null) {
      const same = rows.filter((y) => y.h === x.h && (sender === true ? senderMatches(r.from, y.t) === true : PAY_WORD.test(`${y.t.description} ${y.t.source_text}`)));
      monthly = same.reduce((s, y) => s + (y.php ?? 0), 0) / Math.max(1, span(x.h) / 30.4);
      amountFits = monthly >= r.amount * 0.75;
   }
   const seenBy = senderOf(x.t);
   const wrong = [
      dayOk === false ? `paid on ${dayMonth(x.day)}, not ${r.days.map((d) => (d === 31 ? 'the last day' : `day ${d}`)).join(' or ')}` : null,
      amountFits === false ? (r.when === 'changes' ? `about ₱${num(monthly ?? 0)} a month, they said ₱${num(r.amount)}` : `${printed(x)}${x.h.currency && x.h.currency.toUpperCase() !== 'PHP' ? ` (about ₱${num(x.php ?? 0)})` : ''}, they said ₱${num(r.amount)}`) : null,
      sender === false ? `sent by “${seenBy}”, they said ${r.from}` : null
   ].filter((s): s is string => s !== null);
   return {
      status: wrong.length ? 'mismatch' : 'matched',
      payday,
      ask_from: null,
      seen_amount: x.t.amount,
      seen_currency: (x.h.currency ?? 'PHP').toUpperCase(),
      seen_on: x.day,
      seen_sender: seenBy,
      seen_in: x.h.institution ?? where(r),
      monthly: monthly == null ? null : Math.round(monthly),
      day_ok: dayOk,
      amount_ok: amountFits,
      sender_ok: sender,
      detail: wrong.length
         ? `Not as they said: ${wrong.join('; ')}.`
         : `${printed(x)} on ${dayMonth(x.day)} in ${x.h.institution ?? where(r)}${sender === true ? `, from ${seenBy ?? r.from}` : r.who === 'customers' ? '' : ' (the history does not say who sent it)'}${amountFits === null ? ` (${x.h.currency}: amount not compared)` : ''}.`
   };
};

/** A saved answer, or null when it is missing or not one. Pure. */
export const payRouteFrom = (v: unknown): PayRoute | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<PayRoute>) : null;
   if (!o || !['gcash', 'maya', 'bank', 'cash'].includes(o.where as string) || !['once', 'twice', 'weekly', 'changes'].includes(o.when as string)) return null;
   if (!['employer', 'customers', 'family'].includes(o.who as string) || !Number.isFinite(o.amount) || (o.amount as number) <= 0 || !Array.isArray(o.days)) return null;
   const days = o.days.filter((d) => Number.isInteger(d) && d >= 1 && d <= 31);
   if ((o.when === 'once' && days.length !== 1) || (o.when === 'twice' && days.length !== 2)) return null;
   return { where: o.where!, account: o.account ?? null, when: o.when!, days, amount: o.amount!, who: o.who!, from: o.from ?? null };
};

type Svc = Pick<SupabaseClient, 'from'>;
/** Work it out from these histories and save it, when they answered the card. Never throws. */
export const savePayRouteCheck = async (svc: Svc, userId: string, histories: HistoryDoc[], o: { today: string; checkedAt: string; dry?: boolean }): Promise<PayRouteCheck | null> => {
   try {
      const { data, error } = await svc.from('users').select('pay_route, pay_route_at').eq('id', userId).maybeSingle();
      const route = error ? null : payRouteFrom((data as { pay_route?: unknown } | null)?.pay_route);
      if (!route) return null;
      const check = payRouteCheck(route, histories, o.today);
      if (!o.dry) {
         const { error: bad } = await svc
            .from('pay_route_checks')
            .upsert({ user_id: userId, ...check, route_at: (data as { pay_route_at: string | null }).pay_route_at, checked_at: o.checkedAt }, { onConflict: 'user_id' });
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
         svc.from('users').select('pay_route').eq('id', userId).maybeSingle(),
         svc.from('pay_route_checks').select('status, detail').eq('user_id', userId).maybeSingle()
      ]);
      const route = u.error ? null : payRouteFrom((u.data as { pay_route?: unknown } | null)?.pay_route);
      return route ? [payRouteLine(route, c.error ? null : (c.data as Pick<PayRouteCheck, 'status' | 'detail'> | null))] : [];
   } catch {
      return [];
   }
};

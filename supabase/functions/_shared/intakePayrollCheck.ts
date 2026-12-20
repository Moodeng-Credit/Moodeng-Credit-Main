// SIGN-UP PAYROLL PATH (switch signup_payroll_path, migration 20261220180000): the history they sent on the sign-up
// against their own "How do you get paid?" answer, with the same compare the loan form's card uses
// (payRoute.ts payRouteCheck). Only on a pre-screening stamped with rules.payroll, for someone with a job, and only
// when their pay card answer is whole. Pure: the reader (intakeRead.ts) gives it the rows it already has in memory.
import type { Extracted, ExtractedTransaction } from './incomeDocs.ts';
import type { IntakeAnswers, IntakeReads, PaidLine, PayCtxLine, PayLine, PayrollCheck } from './intakeCards.ts';
import { familyRouteKey, famnameOk, isAbroad, onMoneyIn, onPayroll, payrollRouteKey } from './intakeCards.ts';
import { type PayRoute, validPayRoute } from './intakePayroll.ts';
import { bankOf, historiesOf } from './payLanding.ts';
import { paydaysBack, payRouteCheck, senderMatches, underOwnName } from './payRoute.ts';
import { type PayRouteCheck, where } from './payRouteLine.ts';
import { notPayLines, payWordOf, type SenderKind, senderKind, senderToken, typeWords } from './payLines.ts';
import { senderOf } from './scanFacts.ts';

/** Their answers and rules, when this pre-screening is on the payroll path with a whole pay card answer; else null. Pure. */
export const payrollRouteOf = (answers: unknown, reads: unknown): PayRoute | null => {
   const a = (answers && typeof answers === 'object' ? answers : {}) as IntakeAnswers;
   const r = (reads && typeof reads === 'object' ? reads : {}) as IntakeReads;
   // A client abroad: never "How do you get paid?" (intakeAbroadCheck.ts looks at their history instead).
   if (!onPayroll(a, r) || isAbroad(a)) return null;
   const route = a.payroute;
   return route && validPayRoute(route) && route.who === 'employer' ? route : null;
};

// The words payRouteCheck writes when the money came from the borrower themselves (ownMoneyNote).
const OWN_MONEY = /\b(under their own name|from their own number)\b/;
const DAY_MS = 86_400_000;
const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const gapDays = (a: string, b: string) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;
const isoOf = (v: unknown) => (ISO_DAY.test(String(v ?? '')) ? String(v).slice(0, 10) : null);
/** Pay comes up to 4 days early and 5 days late (payRoute.ts EARLY / LATE). */
const EARLY = 4;
const LATE = 5;
/** A first money line this many days before the next one, in a history with no printed period, is stray (a misread date). */
const STRAY_DAYS = 20;

/**
 * The days a history shows (review R1 / R4). Its printed period when it has one (a stray line dated outside it does not
 * stretch it); else its first to last money line, a stray first line far before the rest left out. Never past today: a
 * misread date in the future never makes a payday the history "shows". Pure.
 */
export const historySpan = (doc: Pick<Extracted, 'transactions' | 'period_start' | 'period_end'>, today?: string | null): { from: string; to: string } | null => {
   const lines = (doc.transactions ?? [])
      .map((t) => isoOf(t.date))
      .filter((d): d is string => d !== null)
      .sort();
   const ps = isoOf(doc.period_start);
   const pe = isoOf(doc.period_end);
   let from: string;
   let to: string;
   if (ps && pe && ps <= pe) {
      from = ps;
      // Money lines after the printed end (a period misread short) still show those days.
      to = lines.length && lines[lines.length - 1] > pe ? lines[lines.length - 1] : pe;
   } else {
      const days = [...lines, ...[ps, pe].filter((d): d is string => d !== null)].sort();
      if (!days.length) return null;
      let i = 0;
      while (i < days.length - 2 && gapDays(days[i], days[i + 1]) > STRAY_DAYS) i += 1;
      from = days[i];
      to = days[days.length - 1];
   }
   if (today && to > today) to = today;
   return from <= to ? { from, to } : null;
};

/**
 * One payday of a history, as the sign-up check sees it (review R1). paid = the pay is in its window (4 days early to
 * 5 late); not_due = it was sent no later than 5 days after the payday (the pay can still come); missing = due, and the
 * history shows its whole window with nothing in it; uncovered = due, but the history stops before the window ends
 * (ends_early: a newer history is asked for, never a reject); partial = the window starts before the history (not looked at).
 */
export type PaydayState = 'paid' | 'not_due' | 'missing' | 'uncovered' | 'partial';
export const paydayState = (d: string, paid: boolean, span: { from: string; to: string }, sentDay: string): PaydayState => {
   if (paid) return 'paid';
   if (sentDay <= shiftDay(d, LATE)) return 'not_due';
   if (shiftDay(d, -EARLY) < span.from) return 'partial';
   return span.to >= shiftDay(d, LATE) ? 'missing' : 'uncovered';
};

const dayOf = (t: { date?: unknown }) => String(t.date ?? '').slice(0, 10);
const PAYABLE = new Set<SenderKind>(['company', 'none', 'person', 'masked', 'phone', 'number']);
const PERSONISH = new Set<SenderKind>(['person', 'masked', 'phone', 'number']);
const RANK: Partial<Record<SenderKind, number>> = { company: 0, none: 1, masked: 2, phone: 2, number: 2, person: 2 };
/** Lines kept for the AI around each candidate (sanitized: tokens only) and candidates kept, at most. */
const CTX_MAX = 30;
const LINES_MAX = 10;

/**
 * The check for one history read (all its pages merged). today = Manila's day it was sent (the read is made when it is
 * sent: the "sending day" of review R1); idName = their own name when known (else the name on the history). Pure.
 *
 * Once or twice a month, every payday whose window the history reaches is looked at, newest first (review P1 / R1):
 * a payday is "not due yet" ONLY while the sending day is no later than 5 days after it. The newest payday that is due
 * or paid decides: paid → matched (older due paydays the history shows whole with nothing on them: missed, the paymatch
 * hold); due and shown whole with nothing → not_found ("last seen" = the pay before it); due but the history stops before
 * its window ends → ends_before (ends_early, a person looks; the pay before it, when seen, is matched). Never "covered"
 * from the history's last day alone. The pay on a payday (review R4, payRouteCheck's own rules): the amount they said
 * (15% / 25%), a bigger pay up to 3× from the company or with a payroll word in the bank's own words (a 13th month), pay
 * in parts on one day, and in a history in another currency the company or a payroll word (amount not compared). Pay
 * from a person's name, a masked name, a phone or account number (review P3 / R2): person_line (a person looks). The
 * loan form's payRouteCheck is unchanged: weekly and "it changes" keep its answer, and its own mismatch (another
 * account, another sender, their own money) stands.
 */
export const intakePayrollCheck = (route: PayRoute, doc: Extracted, o: { today: string; sentAt: string; idName?: string | null }): PayrollCheck => {
   const histories = historiesOf([{ source: 'intake', group: 'gcash', extracted: doc, created_at: o.sentAt }]);
   // A history sent with the sign-up is the answer to the card: there is no earlier card time.
   const asked = { ...route, was: route.was ?? null };
   const first = payRouteCheck(asked, histories, o.today, null, o.idName ?? null);
   const own = o.idName ?? doc.holder_name ?? null;
   const said = route.amount;
   const tol = Math.max(500, said * (route.when === 'once' ? 0.15 : 0.25));
   const php = (doc.currency ?? 'PHP').toUpperCase() === 'PHP';
   const all = (doc.transactions ?? []).filter((t) => ISO_DAY.test(dayOf(t)));
   const notPay = notPayLines(doc.transactions ?? []);
   const kinds = new Map(all.map((t) => [t, senderKind(t, route.from, own)] as const));
   const kindOf = (t: ExtractedTransaction) => kinds.get(t)!.kind;
   const ins = all.filter((t) => t.amount > 0 && !notPay.has(t) && PAYABLE.has(kindOf(t)));
   /** Plainly the pay: from the company, or a payroll word in the bank's own words for it. */
   const strong = (t: ExtractedTransaction) => kindOf(t) === 'company' || payWordOf(t);
   const rank = (list: ExtractedTransaction[], amount: number) =>
      [...list].sort((a, b) => (RANK[kindOf(a)] ?? 9) - (RANK[kindOf(b)] ?? 9) || Math.abs(a.amount - amount) - Math.abs(b.amount - amount));
   /** The pay candidates kept for the AI and the team: about the amount, from the company, no one, or a person. */
   const cands = php ? ins.filter((t) => Math.abs(t.amount - said) <= tol).sort((a, b) => dayOf(b).localeCompare(dayOf(a))) : [];
   type Pay = { t: ExtractedTransaction; amount: number };
   const inWin = (t: ExtractedTransaction, d: string) => dayOf(t) >= shiftDay(d, -EARLY) && dayOf(t) <= shiftDay(d, LATE);
   /** This payday's pay: the company first, then no sender, then a person; the amount as payRouteCheck allows it. */
   const payOn = (d: string): Pay | null => {
      const w = ins.filter((t) => inWin(t, d));
      if (!php) {
         const t = rank(w.filter(strong), said)[0];
         return t ? { t, amount: t.amount } : null;
      }
      const fits = w.filter((t) => Math.abs(t.amount - said) <= tol || (strong(t) && t.amount > said && t.amount <= said * 3));
      if (fits.length) {
         const t = rank(fits, said)[0];
         return { t, amount: t.amount };
      }
      // Sent in two parts on one day: the pay is both.
      const parts = w.filter(strong);
      for (const t of parts) {
         const group = parts.filter((y) => Math.abs(gapDays(dayOf(t), dayOf(y))) <= 1);
         const sum = group.reduce((n, y) => n + y.amount, 0);
         if (group.length > 1 && sum >= said - tol && sum <= said * 3) return { t: rank(group, said)[0], amount: sum };
      }
      return null;
   };
   type C = Pick<PayRouteCheck, 'status' | 'payday' | 'day_ok' | 'amount_ok' | 'sender_ok' | 'seen_on' | 'seen_amount' | 'seen_currency' | 'seen_sender' | 'detail'>;
   const matchedAt = (d: string, p: Pay): C => ({
      status: 'matched', payday: d, day_ok: true, amount_ok: php ? true : null, sender_ok: kindOf(p.t) === 'company' ? true : null,
      seen_on: dayOf(p.t), seen_amount: p.amount, seen_currency: php ? 'PHP' : (doc.currency ?? 'PHP').toUpperCase(), seen_sender: senderOf(p.t), detail: ''
   });
   const bare = (status: 'not_found' | 'no_history', d: string | null): C => ({ status, payday: d, day_ok: null, amount_ok: null, sender_ok: null, seen_on: null, seen_amount: null, seen_currency: null, seen_sender: null, detail: '' });

   const span = historySpan(doc, o.today);
   const monthly = route.when === 'once' || route.when === 'twice';
   type Day = { d: string; pay: Pay | null; state: PaydayState };
   const days: Day[] =
      monthly && span
         ? paydaysBack(route.days, shiftDay(o.today, EARLY), 400)
              // Every payday from the history's start on, those after its end too (due ones are "uncovered").
              .filter((d) => shiftDay(d, LATE) >= span.from)
              .map((d) => {
                 const pay = payOn(d);
                 return { d, pay, state: paydayState(d, Boolean(pay), span, o.today) };
              })
         : [];
   // The paydays that say something, newest first.
   const rel = days.filter((x) => x.state === 'paid' || x.state === 'missing' || x.state === 'uncovered');
   let mine: { c: C; at: Day | null; missed: string[]; ends: string | null; last: Day | null } | null = null;
   const from = (i: number, ends: string | null) => {
      const x = rel[i];
      if (!x) return null;
      if (x.state === 'paid') return { c: matchedAt(x.d, x.pay!), at: x, missed: rel.slice(i + 1).filter((y) => y.state === 'missing').map((y) => y.d), ends, last: null };
      if (x.state === 'missing') return { c: bare('not_found', x.d), at: null, missed: [], ends, last: rel.slice(i + 1).find((y) => y.state === 'paid') ?? null };
      return null;
   };
   if (rel.length) {
      // Due paydays the history stops before: the newest is named (ends_early); the newest payday it does show decides.
      const k = rel.findIndex((x) => x.state !== 'uncovered');
      const ends = k === 0 ? null : rel[0].d;
      mine = (k >= 0 ? from(k, ends) : null) ?? { c: bare('no_history', rel[0].d), at: null, missed: [], ends, last: null };
   }

   // payRouteCheck's own "some paydays show no pay" (only that, the pay itself as they said): the paydays above decide.
   // Its words are pinned in a test.
   const onlyMissing = first.status === 'mismatch' && first.day_ok === true && first.amount_ok !== false && first.sender_ok !== false && /^Not as they said: the pay shows on \d+ of \d+ paydays\.$/.test(first.detail ?? '');
   // Another sender on the day and the amount, and that sender is a person, a masked name or a number: the paydays
   // decide (matched, and a person looks at who sent it, P3), rather than "another sender".
   const onDay = first.payday ? payOn(first.payday) : null;
   const personOnDay = first.status === 'mismatch' && first.day_ok === true && first.amount_ok !== false && first.sender_ok === false && onDay !== null && PERSONISH.has(kindOf(onDay.t));
   const fromSelf = OWN_MONEY.test(first.detail ?? '');
   // A history printed with another bank than the pay card's: not their pay account (payRouteCheck's no_history stands).
   const [mineBank, printed] = [bankOf(where(route)), bankOf(doc.institution)];
   const otherAccount = Boolean(mineBank && printed && mineBank !== printed);
   let c: C;
   let at: Day | null = null;
   if (first.status === 'cash' || !monthly || fromSelf || otherAccount) c = first;
   else if (first.status === 'mismatch' && !onlyMissing && !personOnDay) c = first;
   else if (mine) {
      c = mine.c;
      at = mine.at;
   } else c = first.status === 'mismatch' ? bare('no_history', null) : first;
   const ours = Boolean(mine && c === mine.c);

   // The line seen on the payday looked at, as the classifier reads it (a person's name is never shown whole).
   const seenLine = at?.pay?.t ?? (c.seen_on ? (all.find((t) => dayOf(t) === c.seen_on && t.amount === c.seen_amount) ?? null) : null);
   const seenKind = seenLine ? kinds.get(seenLine)! : null;
   const shownOf = (t: ExtractedTransaction) => {
      const k = kinds.get(t)!;
      return k.kind === 'company' ? senderOf(t) : k.shown;
   };
   const seen = c.seen_on && c.seen_amount != null && (c.seen_currency ?? 'PHP') === 'PHP' ? [{ date: c.seen_on, amount: c.seen_amount, sender: seenLine ? shownOf(seenLine) : c.seen_sender }] : [];
   // The pay on each payday that has it (review R3: what unnamed pay is checked on), newest first.
   const paidDays = ours && c.status === 'matched' ? days.filter((x) => x.state === 'paid' && x.d <= (c.payday as string)) : [];
   // Matched: one more pay like it on another payday, when the history shows one (at most 2 lines, as the card says).
   if (seen.length && !fromSelf && c.status === 'matched') {
      const other = paidDays.find((x) => dayOf(x.pay!.t) !== seen[0].date)?.pay?.t ?? cands.find((t) => dayOf(t) !== seen[0].date && (c.sender_ok === true ? kindOf(t) === 'company' : true));
      if (other) seen.push({ date: dayOf(other), amount: other.amount, sender: shownOf(other) });
   }
   const missed = ours && c.status === 'matched' ? mine!.missed : [];
   const lastLine = ours && c.status === 'not_found' ? (mine!.last?.pay ?? null) : null;
   // P3 / R2: pay on a payday from a person's name, a masked name, a phone or account number: a person looks.
   const personT = [seenLine, ...paidDays.map((x) => x.pay!.t)].find((t) => t && PERSONISH.has(kindOf(t))) ?? null;
   const endsBefore = ours ? mine!.ends : null;
   // The candidates and the lines around them, as tokens (P2: no text as written), for the unnamed-pay check and its AI.
   const lineOf = (t: ExtractedTransaction, amount = t.amount): PayLine => ({
      date: dayOf(t),
      amount,
      kind: kindOf(t) as PayLine['kind'],
      sender: senderToken(kinds.get(t)!),
      words: typeWords(t)
   });
   const lines: PayLine[] = cands.slice(0, LINES_MAX).map((t) => lineOf(t));
   const paid: PaidLine[] = php ? paidDays.slice(0, LINES_MAX).map((x) => ({ payday: x.d, ...lineOf(x.pay!.t, x.pay!.amount) })) : [];
   const near = (t: ExtractedTransaction) => [...lines, ...paid].some((l) => Math.abs(gapDays(dayOf(t), l.date)) <= 3);
   const ctx: PayCtxLine[] = php ? all.filter(near).slice(0, CTX_MAX).map((t) => ({ date: dayOf(t), amount: t.amount, sender: senderToken(kinds.get(t)!), words: typeWords(t) })) : [];
   return {
      // Their own money is never their pay.
      status: fromSelf && c.status === 'matched' ? 'mismatch' : c.status,
      rows: seen.slice(0, 2),
      from_self: fromSelf,
      route: payrollRouteKey(route),
      payday: c.payday,
      day_ok: c.day_ok,
      amount_ok: c.amount_ok,
      sender_ok: seenKind && seenKind.kind !== 'company' && c.sender_ok === true ? null : c.sender_ok,
      ...(missed.length ? { missed } : {}),
      ...(lastLine ? { last_seen: { date: dayOf(lastLine.t), amount: lastLine.amount } } : {}),
      ...(personT && c.status === 'matched' && !fromSelf ? { person_line: { date: dayOf(personT), amount: personT.amount, shown: kinds.get(personT)!.shown ?? 'a person' } } : {}),
      ...(endsBefore && (c.status === 'matched' || c.status === 'no_history') ? { ends_before: endsBefore } : {}),
      ...(span ? { span } : {}),
      lines,
      ...(paid.length ? { paid } : {}),
      ctx
   };
};

/** FAMILY MONEY: the first name they typed and the account it arrives in, when this row is on the path; else null. Pure. */
export const familySenderOf = (answers: unknown, reads: unknown): { name: string; key: string } | null => {
   const a = (answers && typeof answers === 'object' ? answers : {}) as IntakeAnswers;
   const r = (reads && typeof reads === 'object' ? reads : {}) as IntakeReads;
   if (!onMoneyIn(a, r) || a.work !== 'family' || !famnameOk(a.famname) || !a.lands || a.lands === 'cash') return null;
   return { name: a.famname.trim(), key: familyRouteKey(a.famname, a.lands) };
};

/**
 * FAMILY MONEY: is there money in from the name they typed? matched (at least one line in from that name, never under
 * their own name), not_found (money came in, none from that name) or no_history (nothing came in, or not pesos). The
 * name matching is the pay card's (payRoute.ts senderMatches, a person: one shared first name with another surname is
 * not enough). A flag for the team only, never a hold. Pure.
 */
export const intakeFamilyCheck = (who: { name: string; key: string }, doc: Extracted, o: { idName?: string | null } = {}): PayrollCheck => {
   const base = { rows: [] as PayrollCheck['rows'], from_self: false, route: who.key };
   if ((doc.currency ?? 'PHP').toUpperCase() !== 'PHP') return { status: 'no_history', ...base };
   const own = o.idName ?? doc.holder_name ?? null;
   const ins = (doc.transactions ?? []).filter((t) => t.amount > 0 && !underOwnName(t, own));
   if (!ins.length) return { status: 'no_history', ...base };
   const from = ins.filter((t) => senderMatches(who.name, t, true) === true);
   const rows = from.slice(0, 2).map((t) => ({ date: String(t.date).slice(0, 10), amount: t.amount, sender: senderOf(t) }));
   return { status: from.length ? 'matched' : 'not_found', ...base, rows, sender_ok: from.length > 0 };
};

/**
 * The sign-up path's check of one history read: the pay card for a job, the sender's name for family money; null for
 * anyone else (sellers have no check: the proof's own mismatch cards stay their check). Pure.
 */
export const signupPayCheck = (answers: unknown, reads: unknown, doc: Extracted, o: { today: string; sentAt: string; idName?: string | null }): PayrollCheck | null => {
   const route = payrollRouteOf(answers, reads);
   if (route) return intakePayrollCheck(route, doc, o);
   const fam = familySenderOf(answers, reads);
   return fam ? intakeFamilyCheck(fam, doc, o) : null;
};

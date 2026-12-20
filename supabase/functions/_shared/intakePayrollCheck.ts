// SIGN-UP PAYROLL PATH (switch signup_payroll_path, migration 20261220120000): the history they sent on the sign-up
// against their own "How do you get paid?" answer, with the same compare the loan form's card uses
// (payRoute.ts payRouteCheck). Only on a pre-screening stamped with rules.payroll, for someone with a job, and only
// when their pay card answer is whole. Pure: the reader (intakeRead.ts) gives it the rows it already has in memory.
import type { Extracted, ExtractedTransaction } from './incomeDocs.ts';
import type { IntakeAnswers, IntakeReads, PayCtxLine, PayLine, PayrollCheck } from './intakeCards.ts';
import { familyRouteKey, famnameOk, isAbroad, onMoneyIn, onPayroll, payrollRouteKey } from './intakeCards.ts';
import { type PayRoute, validPayRoute } from './intakePayroll.ts';
import { historiesOf } from './payLanding.ts';
import { paydaysBack, payRouteCheck, senderMatches, underOwnName } from './payRoute.ts';
import type { PayRouteCheck } from './payRouteLine.ts';
import { notPayLines, type SenderKind, senderKind, senderToken, typeWords } from './payLines.ts';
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
const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;
/** Pay comes up to 4 days early and 5 days late (payRoute.ts EARLY / LATE). */
const EARLY = 4;
const LATE = 5;
/** A payday in the last 3 days of a history is not yet covered: pay can land late around a weekend. */
const NOT_YET = 3;

/** The days a history shows: from its first printed day or money line to its last (the printed period when wider). Pure. */
export const historySpan = (doc: Pick<Extracted, 'transactions' | 'period_start' | 'period_end'>): { from: string; to: string } | null => {
   const days = [
      ...(doc.transactions ?? []).map((t) => String(t.date ?? '')),
      String(doc.period_start ?? ''),
      String(doc.period_end ?? '')
   ]
      .filter((d) => ISO_DAY.test(d))
      .map((d) => d.slice(0, 10))
      .sort();
   return days.length ? { from: days[0], to: days[days.length - 1] } : null;
};
/**
 * SIGN-UP PAYROLL PATH (review P1): the paydays a history covers, newest first. Covered = the payday's window (4 days
 * early) starts inside the history and the payday is not in its last 3 days. Once or twice a month only. Pure.
 */
export const coveredPaydays = (route: Pick<PayRoute, 'when' | 'days'>, span: { from: string; to: string } | null): string[] => {
   if (!span || (route.when !== 'once' && route.when !== 'twice')) return [];
   return paydaysBack(route.days, span.to, 400).filter((d) => shiftDay(d, -EARLY) >= span.from && d <= shiftDay(span.to, -NOT_YET));
};

const dayOf = (t: { date?: unknown }) => String(t.date ?? '').slice(0, 10);
const PAYABLE = new Set<SenderKind>(['company', 'none', 'person', 'masked', 'phone']);
const RANK: Record<string, number> = { company: 0, none: 1, masked: 2, phone: 2, person: 2 };
/** Lines kept for the AI around each candidate (sanitized: tokens only) and candidates kept, at most. */
const CTX_MAX = 30;
const LINES_MAX = 10;

/**
 * The check for one history read (all its pages merged). today = Manila's day; sentAt = when it was sent (now); idName
 * = their own name when known (else the name on the history). Pure.
 *
 * EVERY payday the history covers must show the pay (review P1; no "as if it were an earlier day" re-run: a person whose
 * pay stopped is never matched on the payday before). The newest covered payday without the pay: not_found, naming the
 * day, with the last pay seen before it. An older covered payday without it while a newer one has it: matched stays, the
 * day is kept in missed (the paymatch hold, "nothing seen on {day}" for the team). A payday after the history's last day
 * that was due 3+ days before it was sent: ends_before (a person looks). Pay from a person's name, a masked name or a
 * phone number (review P3): person_line (a person looks). The loan form's payRouteCheck is unchanged; this only
 * re-decides its answer for the sign-up.
 */
export const intakePayrollCheck = (route: PayRoute, doc: Extracted, o: { today: string; sentAt: string; idName?: string | null }): PayrollCheck => {
   const histories = historiesOf([{ source: 'intake', group: 'gcash', extracted: doc, created_at: o.sentAt }]);
   // A history sent with the sign-up is the answer to the card: there is no earlier card time.
   const asked = { ...route, was: route.was ?? null };
   const first = payRouteCheck(asked, histories, o.today, null, o.idName ?? null);
   const own = o.idName ?? doc.holder_name ?? null;
   const tol = Math.max(500, route.amount * (route.when === 'once' ? 0.15 : 0.25));
   const php = (doc.currency ?? 'PHP').toUpperCase() === 'PHP';
   const all = (doc.transactions ?? []).filter((t) => ISO_DAY.test(dayOf(t)));
   const notPay = notPayLines(doc.transactions ?? []);
   const kinds = new Map(all.map((t) => [t, senderKind(t, route.from, own)] as const));
   const ins = php ? all.filter((t) => t.amount > 0 && !notPay.has(t)) : [];
   /** The pay candidates: about the amount, from the company, no one, or a person (never their own money or another company). */
   const cands = ins
      .filter((t) => Math.abs(t.amount - route.amount) <= tol && PAYABLE.has(kinds.get(t)!.kind))
      .sort((a, b) => dayOf(b).localeCompare(dayOf(a)));
   /** The line that is this payday's pay: in its window; the company first, then no sender, then a person. */
   const lineOn = (d: string) =>
      cands
         .filter((t) => dayOf(t) >= shiftDay(d, -EARLY) && dayOf(t) <= shiftDay(d, LATE))
         .sort((a, b) => RANK[kinds.get(a)!.kind] - RANK[kinds.get(b)!.kind] || Math.abs(a.amount - route.amount) - Math.abs(b.amount - route.amount))[0] ?? null;
   const span = historySpan(doc);
   const covered = coveredPaydays(route, span);
   // payRouteCheck's own "some paydays show no pay" (only that, the pay itself as they said): matched, with the days
   // missed worked out below (every covered payday, the paymatch hold). Its words are pinned in a test.
   const onlyMissing = first.status === 'mismatch' && first.day_ok === true && first.amount_ok !== false && first.sender_ok !== false && /^Not as they said: the pay shows on \d+ of \d+ paydays\.$/.test(first.detail ?? '');
   type C = Pick<PayRouteCheck, 'status' | 'payday' | 'day_ok' | 'amount_ok' | 'sender_ok' | 'seen_on' | 'seen_amount' | 'seen_currency' | 'seen_sender' | 'detail'>;
   const matchedAt = (d: string, t: ExtractedTransaction): C => ({ status: 'matched', payday: d, day_ok: true, amount_ok: true, sender_ok: kinds.get(t)!.kind === 'company' ? true : null, seen_on: dayOf(t), seen_amount: t.amount, seen_currency: 'PHP', seen_sender: senderOf(t), detail: '' });
   const notFoundAt = (d: string): C => ({ status: 'not_found', payday: d, day_ok: null, amount_ok: null, sender_ok: null, seen_on: null, seen_amount: null, seen_currency: null, seen_sender: null, detail: '' });
   let c: C = onlyMissing ? { ...first, status: 'matched' } : first;
   // Another sender on the day and the amount, and that sender is a person, a masked name or a number: matched, and a
   // person looks at who sent it (P3), rather than "another sender".
   if (c.status === 'mismatch' && c.day_ok === true && c.amount_ok !== false && c.sender_ok === false && c.payday) {
      const t = lineOn(c.payday);
      if (t && ['person', 'masked', 'phone'].includes(kinds.get(t)!.kind)) c = matchedAt(c.payday, t);
   }
   const newest = covered[0];
   const missedNewest: string[] = [];
   // A payday after the history's last day is not looked at again here: payRouteCheck's answer stands. One in the
   // history's last 3 days is not yet covered.
   const pastEnd = Boolean(c.payday && span && c.payday > span.to);
   if (newest && !pastEnd && c.status !== 'cash' && c.status !== 'mismatch' && c.payday !== newest && !(c.status === 'no_history' && !c.payday)) {
      // payRouteCheck looked at another payday than the newest one the history covers: decide that one. Pay found on a
      // newer payday (in the history's last 3 days) stands; the newest covered one without it is then a day missed.
      const t = lineOn(newest);
      const newer = c.status === 'matched' && Boolean(c.payday && c.payday > newest);
      if (newer && !t) missedNewest.push(newest);
      else if (!newer) c = t ? matchedAt(newest, t) : notFoundAt(newest);
   }
   const fromSelf = OWN_MONEY.test(c.detail ?? '');
   // The line seen on the payday looked at, as the classifier reads it (a person's name is never shown whole).
   const seenLine = c.seen_on ? (all.find((t) => dayOf(t) === c.seen_on && t.amount === c.seen_amount) ?? null) : null;
   const seenKind = seenLine ? kinds.get(seenLine)! : null;
   const shownOf = (t: ExtractedTransaction) => {
      const k = kinds.get(t)!;
      return k.kind === 'company' ? senderOf(t) : k.shown;
   };
   const seen = c.seen_on && c.seen_amount != null && (c.seen_currency ?? 'PHP') === 'PHP' ? [{ date: c.seen_on, amount: c.seen_amount, sender: seenLine ? shownOf(seenLine) : c.seen_sender }] : [];
   // Matched: one more pay like it on another day, when the history shows one (at most 2 lines, as the card says).
   if (seen.length && !fromSelf && c.status === 'matched') {
      const other = cands.find((t) => dayOf(t) !== seen[0].date && (c.sender_ok === true ? kinds.get(t)!.kind === 'company' : true));
      if (other) seen.push({ date: dayOf(other), amount: other.amount, sender: shownOf(other) });
   }
   // Every older covered payday must show the pay too.
   const older = c.payday ? covered.filter((d) => d < (c.payday as string)) : [];
   const missed = c.status === 'matched' && !fromSelf ? [...missedNewest, ...older.filter((d) => d !== missedNewest[0] && !lineOn(d))].sort().reverse() : [];
   // Not found: the last pay seen on a covered payday before it ("Last seen").
   const lastDay = c.status === 'not_found' ? older.find((d) => lineOn(d)) : undefined;
   const lastLine = lastDay ? lineOn(lastDay) : null;
   // P3: pay on a payday from a person's name, a masked name or a phone number.
   const paidLines = c.status === 'matched' && c.payday ? [c.payday, ...older].map(lineOn).filter((t): t is ExtractedTransaction => Boolean(t)) : [];
   const personT = [seenLine, ...paidLines].find((t) => t && ['person', 'masked', 'phone'].includes(kinds.get(t)!.kind)) ?? null;
   // A payday after the history's last line, already paid 3+ days before it was sent: the history stops before it.
   const due = paydaysBack(route.days, shiftDay(o.today, -NOT_YET), 40).filter((d) => route.when === 'once' || route.when === 'twice');
   const endsBefore = span && due[0] && due[0] > span.to ? due[0] : null;
   // The candidates and the lines around them, as tokens (P2: no text as written), for the unnamed-pay check and its AI.
   const lines: PayLine[] = cands.slice(0, LINES_MAX).map((t) => ({ date: dayOf(t), amount: t.amount, kind: kinds.get(t)!.kind as PayLine['kind'] }));
   const near = (t: ExtractedTransaction) => lines.some((l) => Math.abs(Date.parse(`${dayOf(t)}T00:00:00Z`) - Date.parse(`${l.date}T00:00:00Z`)) <= 3 * DAY_MS);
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
      ...(lastLine ? { last_seen: { date: dayOf(lastLine), amount: lastLine.amount } } : {}),
      ...(personT && c.status === 'matched' && !fromSelf ? { person_line: { date: dayOf(personT), amount: personT.amount, shown: kinds.get(personT)!.shown ?? 'a person' } } : {}),
      ...(endsBefore && c.status === 'matched' ? { ends_before: endsBefore } : {}),
      ...(span ? { span } : {}),
      lines,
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

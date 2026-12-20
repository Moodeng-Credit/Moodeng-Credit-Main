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
 * The days a history shows (review R1 / R4, round Q2). Never wider than its money lines: from the first line to the last
 * (a page with no money lines shows nothing). A printed period only narrows it: a line dated before the printed start is
 * a misread date and does not stretch it; a line after the printed end still shows those days (a period misread short),
 * and the printed end never stretches it past the last line (a long statement cut to its last 35 days of lines, or a
 * short printed page next to older screenshots, shows only the days its lines show). No printed period: a stray first
 * line far before the rest is left out. Never past today: a misread future date never makes a payday "shown". Pure.
 */
export const historySpan = (doc: Pick<Extracted, 'transactions' | 'period_start' | 'period_end'>, today?: string | null): { from: string; to: string } | null => {
   let lines = (doc.transactions ?? [])
      .map((t) => isoOf(t.date))
      .filter((d): d is string => d !== null)
      .sort();
   if (today) lines = lines.filter((d) => d <= today);
   if (!lines.length) return null;
   const ps = isoOf(doc.period_start);
   const pe = isoOf(doc.period_end);
   let from: string;
   if (ps && pe && ps <= pe) {
      const inside = lines.filter((d) => d >= ps);
      if (!inside.length) return null;
      from = inside[0];
      lines = inside;
   } else {
      let i = 0;
      while (i < lines.length - 2 && gapDays(lines[i], lines[i + 1]) > STRAY_DAYS) i += 1;
      from = lines[i];
   }
   const to = lines[lines.length - 1];
   return from <= to ? { from, to } : null;
};

/**
 * Round Q2: the history the check is given when its rows come from several files (the GCash card's chunks, the statement
 * step's files and the draft before them): the rows as they are, and a printed period only when EVERY file has one and
 * no earlier rows are mixed in (then the span of all of them: the first start to the last end). Anything else: no
 * printed period, so the days come from the rows alone (historySpan). Pure.
 */
export const checkDocOf = <D extends Pick<Extracted, 'period_start' | 'period_end'>>(doc: D, files: Array<Pick<Extracted, 'period_start' | 'period_end'>>, earlierRows = false): D => {
   const ps = files.map((f) => isoOf(f.period_start));
   const pe = files.map((f) => isoOf(f.period_end));
   const all = !earlierRows && files.length > 0 && ps.every(Boolean) && pe.every(Boolean);
   return { ...doc, period_start: all ? (ps as string[]).sort()[0] : null, period_end: all ? (pe as string[]).sort().slice(-1)[0] : null };
};

/**
 * One payday of a history, as the sign-up check sees it (review P1, replacing R1's 5-day rule). paid = the pay is in its
 * window (`early` days before to `late` after); not_due = the payday is on or after the day the history was sent (the
 * sending day itself counts as not due); every payday BEFORE the sending day must be answered by the history: missing =
 * it shows the payday and the whole landing window after it with nothing in it (paymatch); pending = it shows the payday
 * but stops inside the landing window, with nothing yet (paycheck: "pay for <date> not seen yet"); uncovered = it stops
 * before the payday (ends_early); partial = the window starts before the history. A partial payday counts for nothing
 * either way (round Q1): older than the newest paid one it is the history's start; newer, it is "not shown" (a hold).
 * Holds only: the borrower is never stopped by any of them. Pure.
 */
export type PaydayState = 'paid' | 'not_due' | 'missing' | 'pending' | 'uncovered' | 'partial';
export const paydayState = (d: string, paid: boolean, span: { from: string; to: string }, sentDay: string, early = EARLY, late = LATE): PaydayState => {
   // Round Q1: a payday on or after the sending day is never judged, paid early or not (it never stands in for one before).
   if (d >= sentDay) return 'not_due';
   if (paid) return 'paid';
   if (shiftDay(d, -early) < span.from) return 'partial';
   if (span.to < d) return 'uncovered';
   return span.to >= shiftDay(d, late) ? 'missing' : 'pending';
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
 * Every payday BEFORE the sending day must be answered by the history (review P1; the sending day and later are not due
 * yet), newest first, and an older payday never stands in for a newer one: paid → matched (older paydays the history
 * shows whole with nothing on them: missed, the paymatch hold); shown whole with nothing → not_found ("last seen" = the
 * pay before it); the history stops inside its landing window → not_yet (paycheck "pay for <date> not seen yet"); the
 * history stops before it → ends_before (ends_early). Once or twice a month: the paydays they said. Weekly (review P2):
 * the paydays the pay lines show (every 7 or 14 days from the newest); no steady rhythm → weekly_unchecked (paycheck).
 * The pay on a payday (review R4, payRouteCheck's own rules): the amount they said (15% / 25%), a bigger pay up to 3×
 * from the company or with a payroll word in the bank's own words (a 13th month), pay in parts on one day, and in a
 * history in another currency the company or a payroll word (amount not compared). Pay from a person's name, a masked
 * name, a phone or account number (review P3 / R2): person_line (a person looks). The loan form's payRouteCheck is
 * unchanged: "it changes" keeps its answer, and its own mismatch (another account, another sender, their own money)
 * stands. All of these are holds on the automatic ✅ only: the borrower always goes on.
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
   /** The pay on a payday: the line shown, the amount (the parts' total), and every line it took (round Q4). */
   type Pay = { t: ExtractedTransaction; amount: number; used: ExtractedTransaction[] };
   const inWin = (t: ExtractedTransaction, d: string) => dayOf(t) >= shiftDay(d, -EARLY) && dayOf(t) <= shiftDay(d, LATE);
   /**
    * This payday's pay: the company first, then no sender, then a person; the amount as payRouteCheck allows it. Round Q4:
    * never a line another (newer) payday already took: one pay line answers one payday only.
    */
   const payOn = (d: string, taken: ReadonlySet<ExtractedTransaction> = new Set()): Pay | null => {
      const w = ins.filter((t) => inWin(t, d) && !taken.has(t));
      if (!php) {
         const t = rank(w.filter(strong), said)[0];
         return t ? { t, amount: t.amount, used: [t] } : null;
      }
      const fits = w.filter((t) => Math.abs(t.amount - said) <= tol || (strong(t) && t.amount > said && t.amount <= said * 3));
      if (fits.length) {
         const t = rank(fits, said)[0];
         return { t, amount: t.amount, used: [t] };
      }
      // Sent in two parts on one day: the pay is both.
      const parts = w.filter(strong);
      for (const t of parts) {
         const group = parts.filter((y) => Math.abs(gapDays(dayOf(t), dayOf(y))) <= 1);
         const sum = group.reduce((n, y) => n + y.amount, 0);
         if (group.length > 1 && sum >= said - tol && sum <= said * 3) return { t: rank(group, said)[0], amount: sum, used: group };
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
   const weekly = route.when === 'weekly';
   type Day = { d: string; pay: Pay | null; state: PaydayState };
   // Newest payday first; a line one payday took is never another's (round Q4: "twice, the 15th and 16th" with one line
   // is one payday paid and one with nothing, so the stated pay is never doubled by one line).
   const judge = (list: string[], payAt: (d: string, taken: ReadonlySet<ExtractedTransaction>) => Pay | null, early: number, late: number): Day[] => {
      const taken = new Set<ExtractedTransaction>();
      return list.map((d) => {
         const pay = payAt(d, taken);
         for (const t of pay?.used ?? []) taken.add(t);
         return { d, pay, state: paydayState(d, Boolean(pay), span!, o.today, early, late) };
      });
   };
   // Review P2: weekly pay. The answers hold no weekday, so the rhythm (every 7 or 14 days) and the paydays come from the
   // pay lines themselves: the newest one anchors them, and every payday from it to the sending day is judged as above.
   // No rhythm (one line, or lines at no steady gap): every_days null, a person looks.
   let everyDays: 7 | 14 | null | undefined;
   let weekFits = 0;
   let days: Day[] = [];
   if (monthly && span)
      days = judge(
         // Every payday from the history's start on, those after its end too (due ones are "uncovered").
         paydaysBack(route.days, shiftDay(o.today, EARLY), 400).filter((d) => shiftDay(d, LATE) >= span.from),
         payOn,
         EARLY,
         LATE
      );
   else if (weekly && span) {
      const fit = (t: ExtractedTransaction) => (php ? Math.abs(t.amount - said) <= tol || (strong(t) && t.amount > said && t.amount <= said * 3) : strong(t));
      const fits = ins.filter(fit);
      weekFits = fits.length;
      // Pay days, a pay in two parts a day apart counted once.
      const seen = [...new Set(fits.map(dayOf))].sort().filter((d, i, l) => i === 0 || gapDays(l[i - 1], d) > 1);
      const gaps = seen.slice(1).map((d, i) => gapDays(seen[i], d));
      everyDays = gaps.some((g) => g >= 5 && g <= 9) ? 7 : gaps.some((g) => g >= 12 && g <= 16) ? 14 : null;
      if (everyDays) {
         const [early, late] = everyDays === 7 ? [2, 2] : [EARLY, LATE];
         const anchor = seen[seen.length - 1];
         const list: string[] = [];
         for (let d = anchor; d <= shiftDay(o.today, early); d = shiftDay(d, everyDays)) list.unshift(d);
         for (let d = shiftDay(anchor, -everyDays); shiftDay(d, late) >= span.from; d = shiftDay(d, -everyDays)) list.push(d);
         const payAt = (d: string, taken: ReadonlySet<ExtractedTransaction>): Pay | null => {
            const t = rank(
               fits.filter((x) => dayOf(x) >= shiftDay(d, -early) && dayOf(x) <= shiftDay(d, late) && !taken.has(x)),
               said
            )[0];
            return t ? { t, amount: t.amount, used: [t] } : null;
         };
         days = judge(list, payAt, early, late);
      }
   }
   // Every payday BEFORE the sending day must be answered (review P1), newest first; never an older payday instead.
   // Precedence: a payday shown whole with nothing (not_found / missed: paymatch) > one the history stops inside the
   // landing window of (not_yet: paycheck) > one the history stops before (ends_early: paycheck).
   // Round Q1: a partial payday (its window starts before the history) newer than the newest paid one is "not shown":
   // the history does not reach back to it, so it is never skipped; older than the newest paid one it is the history's
   // own start and counts for nothing.
   const due = days.filter((x) => x.state !== 'not_due');
   const p0 = due.findIndex((x) => x.state === 'paid');
   const unshown = (p0 < 0 ? due : due.slice(0, p0)).find((x) => x.state === 'partial') ?? null;
   const rel = due.filter((x) => x.state !== 'partial');
   let mine: { c: C; at: Day | null; missed: string[]; ends: string | null; wait: { payday: string; ends: string } | null; last: Day | null } | null = null;
   if (rel.length) {
      const p = rel.findIndex((x) => x.state === 'paid');
      const newer = p < 0 ? rel : rel.slice(0, p);
      const miss = newer.find((x) => x.state === 'missing');
      const pend = newer.find((x) => x.state === 'pending');
      const unc = newer.find((x) => x.state === 'uncovered');
      const wait = pend && span ? { payday: pend.d, ends: span.to } : null;
      const ends = !pend && unc ? unc.d : null;
      if (miss) mine = { c: bare('not_found', miss.d), at: null, missed: [], ends: null, wait: null, last: rel.slice(rel.indexOf(miss) + 1).find((y) => y.state === 'paid') ?? null };
      else if (p >= 0)
         mine = { c: matchedAt(rel[p].d, rel[p].pay!), at: rel[p], missed: rel.slice(p + 1).filter((y) => y.state === 'missing').map((y) => y.d), ends, wait, last: null };
      else mine = { c: bare('no_history', (pend ?? unc ?? rel[0]).d), at: null, missed: [], ends, wait, last: null };
   }

   // payRouteCheck's own "some paydays show no pay" (only that, the pay itself as they said): the paydays above decide.
   // Its words are pinned in a test.
   const onlyMissing =
      first.status === 'mismatch' &&
      first.day_ok !== false &&
      first.amount_ok !== false &&
      first.sender_ok !== false &&
      /^Not as they said: the pay shows (on \d+ of \d+ paydays|\d+ times? in \d+ weeks)\.$/.test(first.detail ?? '');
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
   if (first.status === 'cash' || !(monthly || weekly) || fromSelf || otherAccount) c = first;
   else if (first.status === 'mismatch' && !onlyMissing && !personOnDay) c = first;
   else if (mine) {
      c = mine.c;
      at = mine.at;
   } else if (weekly) c = weekFits && span ? bare('no_history', null) : first;
   else c = first.status === 'mismatch' ? bare('no_history', null) : first;
   const ours = Boolean(mine && c === mine.c);
   // Round Q1: FAIL CLOSED. The automatic ✅ needs a payday BEFORE the sending day that the history shows paid (judged),
   // with no payday after it left unanswered. Anything else that came out "matched" (they said the payday changes, no
   // dated lines, every payday partial or not due yet, payRouteCheck's route-only "matched", a payday the history does not
   // reach back to) is no_history with the reason: the paycheck hold "Paydays not checked: …", never the ✅.
   const judged = ours && c.status === 'matched' && at?.state === 'paid' && at.d < o.today && !unshown ? at.d : null;
   const uncheckedWhy =
      c.status === 'matched' && !judged && !fromSelf
         ? !(monthly || weekly)
            ? 'they said the payday changes'
            : !span
              ? 'the history has no dated money lines'
              : unshown
                ? `the history does not show the payday of ${unshown.d} whole`
                : weekly && !everyDays
                  ? 'weekly pay with no steady rhythm in the history'
                  : 'no payday before the day it was sent shows paid in the history'
         : null;
   // Review P2: weekly pay with lines like it but no rhythm to judge the last paydays by: a person looks.
   const weekUnchecked = weekly && everyDays === null && weekFits > 0 && c !== first;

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
   const notYet = ours && (c.status === 'matched' || c.status === 'no_history') ? mine!.wait : null;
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
      status: fromSelf && c.status === 'matched' ? 'mismatch' : uncheckedWhy ? 'no_history' : c.status,
      ...(judged ? { judged } : {}),
      ...(uncheckedWhy ? { unchecked: uncheckedWhy } : {}),
      // Round Q3: the day it was read (the "sending day" its paydays were judged by); Send checks the paydays since.
      read_day: o.today,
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
      ...(notYet ? { not_yet: notYet } : {}),
      ...(weekly && everyDays !== undefined ? { every_days: everyDays } : {}),
      ...(weekUnchecked ? { weekly_unchecked: true } : {}),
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

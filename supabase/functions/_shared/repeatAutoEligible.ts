// Would this repeat request be safe to approve without a person? (2026-11-29, first step toward fewer
// manual approvals.) OBSERVE ONLY: the team card gets one line ("🤖 Would auto-approve: yes / no — why")
// and the verdict is saved in repeat_autofund_verdicts. Nothing is approved, funded or rejected by it.
//
// Eligible only when ALL hold:
//   1. at least one loan fully repaid (not refunded, not a test loan)
//   2. the last repaid loan was on time (isRepaidOnTime: end of the due day, loan's zone) AND paid in its
//      second half (countsFromAt: loans funded before 2026-11-27 keep the 48h rule). The low-income
//      "counts any time" ladder is deliberately NOT applied here: a fast repay is still a human check.
//   3. asking no more than the last repaid loan's principal
//   4. no other unpaid / partly paid / overdue funded loan
//   5. not over a hard or a soft cap
//   6. linked-accounts check clean (run server-side at request time; a failed lookup = not eligible)
//   7. the stored next-loan read for the last repaid loan isn't "hold" (no stored read = fine: older
//      loans, test loans, the read switched off or DeepSeek failing all leave none)
//   8. no loan-timing ⚠️ (Messenger "may be gaming the limit") since the last funding
//   9. not asked within 24h of an early repayment (paid a day or more before the due day)
//  10. not "salary delayed" as the Why-now answer on 2+ requests in a row (a reason, never a reject)
//  11. the last loan was not repaid early with "Borrowed elsewhere" money (the repay source card, data
//      first 2026-11-30; a reason, never a reject; no answer = nothing)
//  12. statement step (spec 3.11 update), only while statement_required is not off: a fresh complete 30-day
//      history is on file, without betting or repayments to other lenders (reasons, never a reject; switch
//      off / not asked = not evaluated, so every verdict is exactly as before)
// Pure: no Supabase, no Deno, so vitest (src/test/repeatAutoEligible.test.ts) runs it too.
import { isRepaidOnTime, isTooEarlyRepay } from './creditAndPoints.ts';
import { rewardDueDate } from './rewardDueDate.ts';
import { quickAnswerLine } from './quickQuestions.ts';
import { type StatementElig, statementReasons } from './statementTeam.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type AutoFundMode = 'off' | 'observe' | 'on';

/** Switch value → mode. Anything unexpected (missing, typo) is off. */
export const parseAutoFundMode = (value: unknown): AutoFundMode => {
   const v = String(value ?? '')
      .trim()
      .toLowerCase();
   return v === 'observe' ? 'observe' : v === 'on' ? 'on' : 'off';
};

export type EligLoan = {
   id: string;
   loan_amount: number | string | null;
   loan_status: string | null;
   repayment_status: string | null;
   created_at?: string | null;
   funded_at: string | null;
   due_date: string | null;
   due_timezone?: string | null;
   /** "Move my due date": days the borrower moved it themselves (loans.due_moved_days); the reward day leaves them out. */
   due_moved_days?: number | null;
   repaid_at?: string | null;
   updated_at?: string | null;
   refunded_at?: string | null;
   is_test?: boolean | null;
};

export type WhyNowCategory = 'salary_delayed' | 'emergency' | 'business_stock' | 'bills_due' | 'keep_building';

export type EligInput = {
   now: number;
   request: { id: string; loan_amount: number | string | null; created_at?: string | null };
   /** All the borrower's loans (the request itself may be in here; it's skipped). */
   loans: EligLoan[];
   /** Cap check for this request (loanCap.capStatus; capped false = no cap). Null = the lookup failed. */
   cap: { capped: boolean; soft: boolean; over: boolean; cap: number | null } | null;
   /** How many linked accounts are "bad". Null = the lookup failed. */
   linkedBad: number | null;
   /** Stored next-loan read for the last repaid loan, if any. */
   lastRead: { verdict: string | null } | null;
   /** Loan-timing ⚠️ flags (loan_timing_flags.created_at) for this borrower. */
   timingFlagsAt: string[];
   /** A lookup that failed (each one = "couldn't check …", never a silent pass). */
   failed?: { read?: boolean; flags?: boolean };
   /** Why-now answers by loan id. */
   context: Record<string, WhyNowCategory | undefined>;
   /** "Where did the money come from?" answers by loan id (repay_sources). Missing = none given. */
   repaySources?: Record<string, string | undefined>;
   /** Statement step (statementTeam.statementEligOf). Missing / null = switch off or not asked: not evaluated. */
   statement?: StatementElig | null;
};

export type EligResult = { eligible: boolean; reasons: string[] };

const num = (v: unknown) => {
   const n = Number(v);
   return Number.isFinite(n) ? n : 0;
};
const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const t = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Number.NaN);

/** When it was paid: repaid_at, else the last update (older rows). */
export const paidAtOf = (l: EligLoan) => l.repaid_at ?? l.updated_at ?? null;

const isRealRepaid = (l: EligLoan) =>
   l.repayment_status === 'Paid' && !l.refunded_at && !l.is_test && Boolean(l.funded_at) && Boolean(paidAtOf(l));

/** The most recently repaid real loan, or null. Pure. */
export const lastRepaidLoan = (loans: EligLoan[]): EligLoan | null =>
   loans.filter(isRealRepaid).sort((a, b) => t(paidAtOf(b)) - t(paidAtOf(a)))[0] ?? null;

/**
 * Paid a day or more before its due date (the "early repayment" the 24h rule is about). "Move my due date": the due
 * date before the borrower's own moves (a borrower who moved it and paid by the old date did not pay early). Pure.
 */
export const isEarlyRepayment = (l: EligLoan) => {
   const paid = t(paidAtOf(l));
   const due = t(rewardDueDate(l.due_date, l.due_moved_days, l.due_timezone));
   return Number.isFinite(paid) && Number.isFinite(due) && paid < due - DAY;
};

/**
 * How many requests in a row (newest first, starting with this one) said "salary delayed". A request
 * with another answer, or none, ends the run. Pure.
 */
export const salaryDelayedStreak = (requestId: string, loans: EligLoan[], context: EligInput['context']) => {
   const earlier = loans
      .filter((l) => l.id !== requestId && !l.is_test && Number.isFinite(t(l.created_at)))
      .sort((a, b) => t(b.created_at) - t(a.created_at))
      .map((l) => l.id);
   let n = 0;
   for (const id of [requestId, ...earlier]) {
      if (context[id] !== 'salary_delayed') break;
      n++;
   }
   return n;
};

export const repeatAutoEligible = (input: EligInput): EligResult => {
   const reasons: string[] = [];
   const others = input.loans.filter((l) => l.id !== input.request.id);
   const last = lastRepaidLoan(others);
   const amount = num(input.request.loan_amount);

   if (!last) {
      return { eligible: false, reasons: ['no repaid loan yet'] };
   }

   const paidAt = paidAtOf(last)!;
   // 4. Something still out (funded, not fully paid, not refunded).
   const open = others.filter((l) => l.loan_status === 'Lent' && l.repayment_status !== 'Paid' && !l.refunded_at && !l.is_test);
   const overdue = open.some((l) => l.due_date && t(l.due_date) + DAY < input.now);
   if (open.length) reasons.push(overdue ? 'has an overdue loan' : 'still has an unpaid loan');

   // 2. Last loan: on time, in its 2nd half.
   if (!last.due_date || !isRepaidOnTime(paidAt, last.due_date, last.due_timezone)) reasons.push('last loan was paid late');
   // "Move my due date": the 2nd half counts from the date before the borrower's own moves; on time keeps the real one.
   else if (isTooEarlyRepay(last.funded_at, paidAt, rewardDueDate(last.due_date, last.due_moved_days, last.due_timezone), last.due_timezone))
      reasons.push('last loan repaid before its 2nd half');

   // 9. Asked within 24h of an early repayment.
   const asked = t(input.request.created_at) || input.now;
   if (isEarlyRepayment(last) && asked - t(paidAt) < DAY && asked >= t(paidAt)) reasons.push('asked within 24h of repaying early');

   // 3. Not more than last time.
   const lastAmount = num(last.loan_amount);
   if (amount > lastAmount + 1e-9) reasons.push(`asks ${money(amount)}, more than last loan ${money(lastAmount)}`);

   // 5. Caps.
   if (input.cap === null) reasons.push("couldn't check their cap");
   else if (input.cap.capped && input.cap.over) reasons.push(input.cap.soft ? 'over their soft cap' : 'over their cap');

   // 6. Linked accounts.
   if (input.linkedBad === null) reasons.push('linked-accounts check failed');
   else if (input.linkedBad > 0) reasons.push(`linked to ${input.linkedBad === 1 ? 'a bad account' : `${input.linkedBad} bad accounts`}`);

   // 7. Stored next-loan read.
   if (input.failed?.read) reasons.push("couldn't check the next-loan read");
   else if (String(input.lastRead?.verdict ?? '').toLowerCase() === 'hold') reasons.push('next-loan read said hold');

   // 8. Loan-timing ⚠️ since the last funding (any loan funded, newest).
   const lastFunded = Math.max(...input.loans.map((l) => t(l.funded_at)).filter(Number.isFinite), Number.NEGATIVE_INFINITY);
   if (input.failed?.flags) reasons.push("couldn't check loan-timing flags");
   else if (input.timingFlagsAt.some((at) => t(at) >= lastFunded)) reasons.push('loan-timing ⚠️ since their last loan');

   // 10. Why-now "salary delayed" again and again.
   const streak = salaryDelayedStreak(input.request.id, input.loans, input.context);
   if (streak >= 2) reasons.push(`said salary delayed ${streak} times in a row`);

   // 11. Repaid the last loan early with borrowed money.
   if (input.repaySources?.[last.id] === 'borrowed_elsewhere') reasons.push('repaid last loan with borrowed money');

   // 12. The 30-day history (statement step), only when it is switched on for them.
   reasons.push(...statementReasons(input.statement));

   return { eligible: reasons.length === 0, reasons };
};

/** The one line on the team's request card. Up to 2 reasons. Pure. */
export const autoApproveLine = (r: EligResult) =>
   r.eligible ? '🤖 Would auto-approve: yes' : `🤖 Would auto-approve: no — ${r.reasons.slice(0, 2).join('; ') || 'unknown'}`;

// ── Why now? ───────────────────────────────────────────────────────────────────────────────────
export const WHY_NOW_LABEL: Record<WhyNowCategory, string> = {
   salary_delayed: 'Salary delayed',
   emergency: 'An emergency',
   business_stock: 'Stock for business',
   bills_due: 'Bills are due',
   keep_building: 'Keep building'
};

export const isWhyNowCategory = (v: unknown): v is WhyNowCategory => typeof v === 'string' && v in WHY_NOW_LABEL;

/**
 * "🕒 Why now: Salary delayed — 'they paid us late'" (+ 📷 when a photo came, + " · ❓ Next payday: this
 * week" when the rotating quick question was answered). Pure.
 */
export const whyNowLine = (c: {
   category: string;
   note?: string | null;
   photo_path?: string | null;
   quick_question?: string | null;
   quick_answer?: string | null;
}) => {
   const label = isWhyNowCategory(c.category) ? WHY_NOW_LABEL[c.category] : c.category;
   const note = c.note?.trim() ? ` — '${c.note.trim().replace(/\s+/g, ' ').slice(0, 200)}'` : '';
   const quick = quickAnswerLine(c.quick_question, c.quick_answer);
   return `🕒 Why now: ${label}${note}${c.photo_path ? ' · 📷 photo' : ''}${quick ? ` · ${quick}` : ''}`;
};

/**
 * The team copy of a request card: soft-cap note, then the income-proof line and any extra lines
 * (why-now, would-auto-approve), then the card. With no extra lines it is exactly what it was before. Pure.
 */
export const composeAdminMessage = (softCapNote: string, incomeLine: string | null | undefined, extra: string[], message: string) => {
   const head = [incomeLine, ...extra].filter((l): l is string => Boolean(l));
   return softCapNote + (head.length ? `${head.join('\n')}\n\n${message}` : message);
};

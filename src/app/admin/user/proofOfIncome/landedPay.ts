import type { AdminIncomeDocument } from '@/app/admin/adminSupabase';
import { HISTORY_TYPES } from '@/app/admin/scorecard/incomePicture';
import { claimedIncome } from '@/app/admin/truthFunnelModel';
import { cleanPayslip, landedPays, money, type ProofDoc, readRightIn } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import { AGREE_SHARE, docMeaningOf, type IncomeDoc, pesos } from '@/lib/evidence/docMeaning';
import { type IncomePart, type IncomeView, isPayLine } from '@/lib/evidence/teamView';

// Three things the shared income read (teamView.ts incomeParts) cannot see, added for the "Proof of income" section only:
//   - a deposit whose own line says payroll or salary. The read's monthly pay needs a deposit that REPEATS, so a short
//     history with one payroll line had nothing to compare with the paper ("can't be compared yet").
//   - a payslip's own take-home pay found landing on payday (the reader's salary_landed flag, incomeDocs.ts salaryCheck).
//     Monthly averages could still differ, and step 4 then said the numbers don't agree.
//   - the income band they picked on their profile (users.monthly_income holds a code such as "200_400", not a number).
// Team only and shown only: the scorecard, scores, limits and decisions keep their own reads. Pure: no I/O, no clock.

export type LandedDoc = Pick<AdminIncomeDocument, 'doc_type' | 'verdict'> & { extracted?: unknown };
export type PayrollLine = { php: number; date: string | null; text: string; type: string };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMonth = (iso: string | null): string | null => {
   const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
   const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
   return m && month ? `${Number(m[3])} ${month}` : null;
};

/** Peso deposits named payroll or salary in their histories (never a loan); the same line in two sends counts once. Pure. */
export function payrollLines(docs: LandedDoc[]): PayrollLine[] {
   const seen = new Set<string>();
   const out: PayrollLine[] = [];
   // Two accounts in one send (docAccounts.ts): the pay can land in either one.
   const each = docs.flatMap((d) => {
      const others = obj(d.extracted).accounts;
      return [d, ...(Array.isArray(others) ? others : []).map((a): LandedDoc => ({ verdict: d.verdict, doc_type: str(obj(a).doc_type), extracted: a }))];
   });
   for (const d of each) {
      if (!d.doc_type || !HISTORY_TYPES.has(d.doc_type) || d.verdict === 'resend') continue;
      const ex = obj(d.extracted);
      if ((str(ex.currency) ?? 'PHP').toUpperCase() !== 'PHP') continue;
      for (const t of (Array.isArray(ex.transactions) ? ex.transactions : []).map(obj)) {
         const php = positive(t.amount);
         const text = str(t.description) ?? '';
         if (php == null || !isPayLine(text)) continue;
         const date = str(t.date);
         const key = `${date ?? text}|${php}`;
         if (seen.has(key)) continue;
         seen.add(key);
         out.push({ php, date, text, type: d.doc_type });
      }
   }
   return out;
}

type Candidate = { php: number; lines: PayrollLine[] };

/** Each payroll deposit alone, and each calendar month's deposits added up (paid on the 15th and the 30th). */
function candidatesOf(lines: PayrollLine[]): Candidate[] {
   const months = new Map<string, PayrollLine[]>();
   for (const l of lines) {
      const month = l.date?.slice(0, 7);
      if (month) months.set(month, [...(months.get(month) ?? []), l]);
   }
   return [
      ...lines.map((l) => ({ php: l.php, lines: [l] })),
      ...[...months.values()].filter((ls) => ls.length > 1).map((ls) => ({ php: ls.reduce((n, l) => n + l.php, 0), lines: ls }))
   ];
}

function landedText(c: Candidate): string {
   const days = c.lines.map((l) => dayMonth(l.date)).filter((d): d is string => d !== null);
   return `${pesos(c.php)} landed${days.length ? ` on ${days.join(' and ')}` : ''} (${c.lines[0].text})`;
}

const replacePart = (parts: IncomePart[], key: IncomePart['key'], next: Partial<IncomePart>): IncomePart[] =>
   parts.map((p) => (p.key === key ? { ...p, ...next } : p));

/** The band picked on their profile fills "They said what they earn" when nothing else does. Pure. */
export function withProfileBand(view: IncomeView, monthlyIncome: unknown): IncomeView {
   const claim = claimedIncome(monthlyIncome);
   if (!claim || view.parts.find((p) => p.key === 'stated')?.ok) return view;
   return { ...view, parts: replacePart(view.parts, 'stated', { ok: true, text: `${claim.label} a month, picked on their profile` }) };
}

/**
 * Step 4 from a named payroll deposit, only when a paper says a monthly pay and the shared read had no landed figure.
 * The deposit (or the month's deposits together) closest to the paper is compared with the shared 25% rule. One that is
 * about half the monthly pay is a half-month payday: said so, and left waiting, never called a mismatch. Pure.
 */
export function withPayrollLanding(view: IncomeView, docs: LandedDoc[]): IncomeView {
   if (view.strength.level !== 'says_and_lands') return view;
   // A payslip whose own sums are off stays the thing to look at.
   if (view.parts.find((p) => p.key === 'adds_up')?.text.startsWith('Payslip:')) return view;
   const monthly = (role: 'says' | 'lands') =>
      view.docs
         .filter((d) => docMeaningOf(d.type).role === role && d.type !== 'remittance')
         .map((d) => positive(d.monthly_php))
         .filter((n): n is number => n !== null);
   const saidAll = monthly('says');
   if (!saidAll.length || monthly('lands').length) return view;
   const said = Math.max(...saidAll);
   const best = candidatesOf(payrollLines(docs)).sort((a, b) => Math.abs(a.php - said) - Math.abs(b.php - said))[0];
   if (!best) return view;

   const paper = view.parts.find((p) => p.key === 'says')?.text ?? 'The paper';
   const facts = `${paper} says ${pesos(said)} a month, ${landedText(best)}`;
   const landed: IncomeDoc = { type: best.lines[0].type, monthly_php: best.php };
   if (Math.abs(best.php - said) <= AGREE_SHARE * said) {
      return {
         ...view,
         docs: [...view.docs, landed],
         strength: { ...view.strength, level: 'agrees', gap: null },
         parts: replacePart(view.parts, 'adds_up', { ok: true, text: facts })
      };
   }
   const half = said / 2;
   if (Math.abs(best.php - half) <= AGREE_SHARE * half) {
      const gap = `${facts}: about half, so one half-month payday. The other one is not seen yet`;
      return { ...view, strength: { ...view.strength, gap }, parts: replacePart(view.parts, 'adds_up', { ok: false, text: gap }) };
   }
   return {
      ...view,
      docs: [...view.docs, landed],
      strength: { ...view.strength, gap: facts },
      parts: replacePart(view.parts, 'adds_up', { ok: false, text: facts })
   };
}

const DAY = 86_400_000;
/** What a payslip's pay comes to in a month (before and after deductions), from its own pay period; [] when that is not known. Pure. */
function monthlyOf(doc: ProofDoc): number[] {
   const ex = obj(doc.extracted);
   const slip = obj(ex.payslip);
   const days = (Date.parse(str(ex.period_end) ?? '') - Date.parse(str(ex.period_start) ?? '')) / DAY + 1;
   const times = days >= 5 && days <= 9 ? 52 / 12 : days >= 12 && days <= 17 ? 2 : days >= 26 && days <= 32 ? 1 : null;
   return times === null ? [] : [positive(slip.gross_pay), positive(slip.net_pay)].filter((n): n is number => n !== null).map((n) => n * times);
}

/**
 * Step 4 from the payslip itself: its take-home pay was found in their history around payday, so the paper and the
 * money do agree. Only from the NEWEST payslip, with no red flag on it, and only when nothing else disagrees: a sum
 * that is off (and was not read right in another send), a pay that was looked for and not found, or another paper
 * that states a different monthly pay. Any of those leaves the view as it was. Pure.
 */
export function withPayslipLanding(view: IncomeView, docs: ProofDoc[]): IncomeView {
   const addsUp = view.parts.find((p) => p.key === 'adds_up');
   if (addsUp?.ok || !['says_and_lands', 'agrees'].includes(view.strength.level)) return view;
   // The amounts agree and something else doesn't (the money comes from a person, not the employer): that stays.
   if (view.strength.level === 'agrees' && view.strength.gap) return view;
   const misread = docs.filter((d) => readRightIn(d, docs));
   const slips = docs
      .filter((d) => d.doc_type === 'payslip' && d.verdict !== 'resend' && d.decision !== 'declined' && !misread.includes(d) && positive(obj(obj(d.extracted).payslip).net_pay))
      .sort((a, b) => (str(obj(b.extracted).period_end) ?? b.created_at).localeCompare(str(obj(a.extracted).period_end) ?? a.created_at));
   const newest = slips[0];
   if (!newest || !cleanPayslip(newest)) return view;
   // A sum that is off in another read (the sign-up cards) has no send here that explains it.
   if (slips.some((d) => d.flags?.some((f) => f.code === 'payslip_math')) || (addsUp?.text.startsWith('Payslip:') && !misread.length)) return view;

   const netOf = (d: ProofDoc) => positive(obj(obj(d.extracted).payslip).net_pay) ?? 0;
   const wrongNets = misread.map(netOf);
   const notFound = docs
      .filter((d) => d.verdict !== 'resend' && d.decision !== 'declined')
      .flatMap((d) => (d.flags ?? []).filter((f) => f.code === 'salary_not_landed'))
      .some((f) => !wrongNets.includes(Number(/net pay ([\d.]+)/.exec(f.detail)?.[1] ?? NaN)));
   if (notFound) return view;

   const found = landedPays(docs).filter((f) => slips.some((d) => cleanPayslip(d) && Math.abs(netOf(d) - f.net) <= 1));
   // Fixed pay is the same amount every payday: it must have landed for THIS pay period (as in incomeDocs.ts salaryCheck).
   const [start, end] = [Date.parse(str(obj(newest.extracted).period_start) ?? ''), Date.parse(str(obj(newest.extracted).period_end) ?? '')];
   const earliest = Math.min(end - 3 * DAY, Number.isFinite(start) ? start : end);
   const forNewest = (f: { net: number; date: string }) =>
      Math.abs(netOf(newest) - f.net) <= 1 && Date.parse(f.date) >= earliest && Date.parse(f.date) <= end + 10 * DAY;
   if (!found.some(forNewest)) return view;

   const others = view.docs
      .filter((d) => docMeaningOf(d.type).role === 'says' && d.type !== 'payslip')
      .map((d) => positive(d.monthly_php))
      .filter((n): n is number => n !== null);
   const pay = monthlyOf(newest);
   if (others.some((said) => !pay.some((n) => Math.abs(n - said) <= AGREE_SHARE * said))) return view;

   const currency = str(obj(newest.extracted).currency);
   const where = [...new Set(found.map((f) => f.where))];
   const each = found.map((f) => `${money(f.net, currency)} on ${dayMonth(f.date)}${where.length > 1 ? ` in ${f.where}` : ''}`).join(' and ');
   const text = `The take-home pay on the payslip${found.length > 1 ? 's' : ''} landed${where.length === 1 ? ` in ${where[0]}` : ''}: ${each}`;
   return { ...view, strength: { ...view.strength, level: 'agrees', gap: null }, parts: replacePart(view.parts, 'adds_up', { ok: true, text }) };
}

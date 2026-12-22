import { type Payslip, payslipAddsUp, reconcilePayslip } from './payslipMath.ts';

// "Why are these two numbers different?": asked in the app when a payslip's own numbers don't add up (George, 2026-12-22:
// "we would ask them in the app for it ... and ask why"). Proof links did this already (proofChecks.ts sumChecks); the loan
// form and the Documents page only asked "did you edit this photo?", and an older payslip in the same send was not added up.
// Every payslip of the send is checked. Asked only when a second read gives exactly the same numbers: otherwise it is our
// reading that is off, and nobody is asked about that. Pure.

export type SumSlip = {
   period_start: string | null;
   period_end: string | null;
   gross_pay: number | null;
   net_pay: number | null;
   total_deductions?: number | null;
   deduction_sections?: Payslip['deduction_sections'];
};
/** A payslip whose printed pay minus deductions is not its printed take-home pay, read twice with the same numbers. */
export type SumOff = { period_start: string | null; period_end: string | null; gross: number; deductions: number; net: number };
type Read = { doc_type: string; payslip?: Payslip | null; slips?: SumSlip[] | null; period_start: string | null; period_end: string | null };

export const PAYSLIP_SUM_ID = 'n2';
/** An older payslip of the send is off (the newest has payslip_math). Orange: a person looks, nobody is called a fake. */
export const OTHER_PAYSLIP_FLAG = 'other_payslip_math';

const near = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && Math.abs(a - b) <= 1;
const round2 = (n: number) => Math.round(n * 100) / 100;

const offOf = (p: Pick<SumSlip, 'gross_pay' | 'net_pay' | 'total_deductions' | 'deduction_sections'>, days: Pick<SumSlip, 'period_start' | 'period_end'>): SumOff | null => {
   const r = reconcilePayslip({ employer: null, gross_pay: p.gross_pay, net_pay: p.net_pay, total_deductions: p.total_deductions ?? null, deduction_sections: p.deduction_sections ?? [] });
   return payslipAddsUp(r) === false
      ? { period_start: days.period_start, period_end: days.period_end, gross: r.gross_pay as number, deductions: r.total_deductions as number, net: r.net_pay as number }
      : null;
};

/** The payslips of one read that don't add up. The newest is judged on its own full read, never on its line in the list. Pure. */
export const slipsOff = (doc: Read): SumOff[] => {
   if (doc.doc_type !== 'payslip') return [];
   const slips = Array.isArray(doc.slips) ? doc.slips : [];
   const p = doc.payslip ?? null;
   // Without its own deductions the newest is judged on its line in the list, like the others.
   const isMain = (s: SumSlip) => !!p && p.total_deductions != null && near(s.net_pay, p.net_pay) && near(s.gross_pay, p.gross_pay);
   const main = p ? offOf(p, slips.find(isMain) ?? (slips.length > 1 ? { period_start: null, period_end: null } : doc)) : null;
   return [...(main ? [main] : []), ...slips.filter((s) => !isMain(s)).flatMap((s) => offOf(s, s) ?? [])];
};

/** The ones both reads agree on, to the peso. Pure. */
export const sameOff = (first: SumOff[], again: SumOff[]): SumOff[] =>
   first.filter((a) => again.some((b) => near(a.gross, b.gross) && near(a.deductions, b.deductions) && near(a.net, b.net)));

const EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${EN[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : null);
const daysOf = (s: SumOff) => {
   const [a, b] = [day(s.period_start), day(s.period_end)];
   return a && b ? `${a} - ${b}` : b;
};
const money = (n: number, currency: string | null) => {
   const s = n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
   const c = (currency ?? 'PHP').toUpperCase();
   return c === 'PHP' ? `₱${s}` : c === 'IDR' ? `Rp ${s}` : `${c} ${s}`;
};

/** One line for the team: "Payslip Nov 16 - Nov 30: ₱35,296.55 pay minus ₱4,663.41 …". Pure. */
export const sumOffLine = (s: SumOff, currency: string | null) =>
   `Payslip${daysOf(s) ? ` ${daysOf(s)}` : ''}: ${money(s.gross, currency)} pay minus ${money(s.deductions, currency)} deductions is ${money(round2(s.gross - s.deductions), currency)}, but the take-home pay says ${money(s.net, currency)} (read twice, same result).`;

/** The question, one for the whole send, about the first payslip that is off. Just the two numbers and "why": a bonus, a
 * loan or a payroll mistake is a normal answer. Pure. */
export const payslipSumQuestion = (off: SumOff[], country: 'Philippines' | 'Indonesia', currency: string | null) => {
   const s = off[0];
   const days = daysOf(s);
   const want = money(round2(s.gross - s.deductions), currency);
   const net = money(s.net, currency);
   return {
      id: PAYSLIP_SUM_ID,
      team: `${off.map((o) => sumOffLine(o, currency)).join(' ')} Why are they different?`,
      en: `On your payslip${days ? ` for ${days}` : ''}, your pay minus the deductions is ${want}, but the take-home pay says ${net}. Why are they different?`,
      local:
         country === 'Indonesia'
            ? `Di slip gajimu${days ? ` untuk ${days}` : ''}, gaji dikurangi potongan jadinya ${want}, tapi gaji bersihnya tertulis ${net}. Kenapa berbeda?`
            : `Sa payslip mo${days ? ` para sa ${days}` : ''}, ang sahod minus mga kaltas ay ${want}, pero ang take-home pay ay ${net}. Bakit magkaiba?`,
      kind: 'text' as const
   };
};

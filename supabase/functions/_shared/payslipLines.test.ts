import { assert, assertEquals } from 'jsr:@std/assert@1';

import { isSubtotal, settledByLines, takenOff, trueLines } from './payslipLines.ts';
import { payslipAddsUp, reconcilePayslip, type Payslip } from './payslipMath.ts';

// Invented payslips. The first shape is the one that was missed on 2026-12-24.
const l = (label: string, amount: number) => ({ label, amount });
const lines = [l('SSS Contribution', 900), l('Demo Salary Loan', 2000), l('Claim from previous month', 700)];

Deno.test('one line that is no deduction costs that line, not the loan', () => {
   assertEquals(trueLines(lines, 2900)?.map((x) => x.label), ['SSS Contribution', 'Demo Salary Loan']);
   // All of them fit: all of them stay.
   assertEquals(trueLines(lines, 3600)?.length, 3);
   // Two lines could each be the one too many: neither is certain, both go.
   assertEquals(trueLines([l('A', 500), l('B', 500), l('Demo Loan', 2000)], 2500)?.map((x) => x.label), ['Demo Loan']);
   // No single line explains it (two payslips, a block read twice): nothing can be trusted.
   assertEquals(trueLines([...lines, ...lines], 2900), null);
});

Deno.test('a subtotal is no line, whatever tax it names', () => {
   for (const s of ['AFTER TAX DEDUCTIONS', 'Before Tax Deductions', 'TOTAL DEDUCTIONS', 'Deductions', 'Total Government']) assert(isSubtotal(s), s);
   for (const s of ['Withholding Tax', 'Tax', 'Other loan deduction', 'Cash advance']) assert(!isSubtotal(s), s);
   assertEquals(trueLines([l('AFTER TAX DEDUCTIONS', 2000)], 2000), null);
   assertEquals(takenOff({ gross: 10000, net: 7000, total: 2500 }), 3000);
});

const slip = (over: Partial<Payslip> = {}): Payslip => ({ employer: 'Demo Co', gross_pay: 10000, total_deductions: 2200, net_pay: 7100, deduction_sections: [], deduction_lines: lines, ...over }) as Payslip;

Deno.test('a real payslip whose total had the claim taken out of it adds up', () => {
   assertEquals(payslipAddsUp(slip()), false);
   const fixed = reconcilePayslip(slip());
   assertEquals([fixed.total_deductions, payslipAddsUp(fixed)], [2900, true]);
});

Deno.test('a changed number stays red', () => {
   // Take-home pay raised by hand.
   assertEquals(payslipAddsUp(reconcilePayslip(slip({ net_pay: 9100 }))), false);
   // A line lowered to match, the printed total left as it was.
   assertEquals(payslipAddsUp(reconcilePayslip(slip({ net_pay: 8100, deduction_lines: [l('SSS Contribution', 900), l('Demo Salary Loan', 1000), l('Claim from previous month', 700)] }))), false);
   // No carried line among them.
   assertEquals(settledByLines({ gross: 10000, net: 7100, total: 2200 }, [l('SSS', 900), l('Loan', 2000), l('Meals', 700)]), null);
});

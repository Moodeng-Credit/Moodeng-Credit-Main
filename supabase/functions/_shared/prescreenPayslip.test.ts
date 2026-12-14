import { assertEquals } from 'jsr:@std/assert@1';

import { payMonth, type Slip } from './payslipMonth.ts';
import { addPayslips, fitsGrade, otherHalfAsk, otherHalfDue, type PrescreenPayslips } from './prescreenPayslip.ts';

const slip = (start: string | null, end: string, net: number, gross = net): Slip => ({
   period_start: start,
   period_end: end,
   net_pay: net,
   gross_pay: gross,
   employer: null,
   frequency: null
});
const first = slip('2026-11-01', '2026-11-15', 8000, 9500);
const second = slip('2026-11-16', '2026-11-30', 8500, 9500);
const at = '2026-12-03T00:00:00Z';

Deno.test('one half is part of a month; the other half makes it full', () => {
   const one = addPayslips(null, [first], { net_pay: 8000 }, at);
   assertEquals([one.status, one.agreed, one.gross], ['part', true, 9500]);
   const both = addPayslips(one, [second], { net_pay: 8000 }, at);
   assertEquals([both.status, both.gross, both.net, both.count], ['full', 19000, 16500, 2]);
});

Deno.test('the same payslip again adds nothing', () => {
   const one = addPayslips(null, [first], { net_pay: 8000 }, at);
   assertEquals(addPayslips(one, [first], { net_pay: 8000 }, at).slips.length, 1);
});

Deno.test('a list that does not fit what the grader read never counts', () => {
   assertEquals(fitsGrade([first], payMonth([first]), { net_pay: 30000 }), false);
   assertEquals(fitsGrade([first, second], payMonth([first, second]), { net_pay: 16500 }), true);
   assertEquals(fitsGrade([first], payMonth([first]), { net_pay: null, gross_pay: 9500 }), true);
   assertEquals(fitsGrade([first], payMonth([first]), {}), false);
});

Deno.test('a kept half loses that mark once the month is full', () => {
   const kept: PrescreenPayslips = { ...addPayslips(null, [first], { net_pay: 8000 }, at), grandfathered: true };
   assertEquals(addPayslips(kept, [], { net_pay: 8000 }, at).grandfathered, true);
   assertEquals(addPayslips(kept, [second], { net_pay: 8000 }, at).grandfathered, undefined);
});

Deno.test('asked once, only after a fresh ✅ with half a month', () => {
   const now = Date.parse('2026-12-03T06:00:00Z');
   const month = addPayslips(null, [first], { net_pay: 8000 }, at);
   const row = {
      user_id: 'u',
      payslip_month: month,
      team_decision: 'good',
      team_decided_at: '2026-12-03T01:00:00Z',
      team_rejected_at: null,
      followup_questions: null,
      asks: null
   };
   assertEquals(otherHalfDue(row, now), true);
   assertEquals(otherHalfDue({ ...row, payslip_month: { ...month, asked_at: at } }, now), false);
   assertEquals(otherHalfDue({ ...row, payslip_month: { ...month, status: 'full' } }, now), false);
   assertEquals(otherHalfDue({ ...row, team_decision: null }, now), false);
   assertEquals(otherHalfDue({ ...row, team_decided_at: '2026-12-01T01:00:00Z' }, now), false);
   assertEquals(
      otherHalfDue({ ...row, followup_questions: [{ en: 'Please also send your payslip for the other cut-off, Nov 16–30.' }] }, now),
      false
   );
});

Deno.test('the ask names the missing cut-off when the dates are printed', () => {
   const text = otherHalfAsk(null, { slips: [first] }, 'en', '2026-12-03');
   assertEquals(text.includes('Nov 16–30'), true);
   assertEquals(otherHalfAsk(null, { slips: [slip(null, '2026-11-15', 8000)] }, 'en', '2026-12-03').includes('other payslip'), true);
});

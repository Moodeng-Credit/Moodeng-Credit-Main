import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { combineCoeReads, strongCoe, toCoeRead } from './coeSalary.ts';

// All people and employers here are made up.
const raw = (over: Record<string, unknown> = {}, salary: Record<string, unknown> = {}) => ({
   kind: 'salary_notice',
   readable: true,
   name_matches: true,
   employer: 'City Government of Sample',
   issued_on: '2026-10-01',
   salary: { amount: 18500, currency: 'PHP', per: 'month', basis: 'basic', ...salary },
   warnings: [],
   ...over
});
const read = (over: Record<string, unknown> = {}, salary: Record<string, unknown> = {}) => toCoeRead(raw(over, salary));

Deno.test('toCoeRead cleans amounts, dates and unknown values', () => {
   const r = toCoeRead(
      raw({ issued_on: 'last week', kind: 'letter' }, { amount: '₱18,500.00', per: 'monthly', basis: 'take home', currency: 'php' })
   );
   assertEquals(r?.amount, 18500);
   assertEquals(r?.issued_on, null);
   assertEquals(r?.kind, null);
   assertEquals(r?.per, null);
   assertEquals(r?.basis, 'unknown');
   assertEquals(r?.currency, 'PHP');
   assertEquals(toCoeRead(null), null);
   assertEquals(toCoeRead({ salary: { amount: -5 } })?.amount, null);
});

Deno.test('three agreeing reads: agreed, the lowest amount, the earliest date', () => {
   const c = combineCoeReads([read(), read({ issued_on: '2026-09-30' }, { amount: 18600 }), read({}, { amount: 18500 })]);
   assertEquals(c.agreed, true);
   assertEquals(c.amount, 18500);
   assertEquals(c.issued_on, '2026-09-30');
   assertEquals(c.per, 'month');
   assertEquals(c.basis, 'basic');
   assertEquals(c.problem, null);
});

Deno.test('two of three reads agree: still agreed; one read alone never is', () => {
   assertEquals(combineCoeReads([read(), read(), null]).agreed, true);
   assertEquals(combineCoeReads([read(), null, null]).agreed, false);
   assertEquals(combineCoeReads([read(), read({}, { amount: null }), read({ kind: 'contract' })]).agreed, false);
});

Deno.test('amounts more than 5% apart do not agree', () => {
   const c = combineCoeReads([read({}, { amount: 18500 }), read({}, { amount: 25000 }), read({}, { amount: 30000 })]);
   assertEquals(c.agreed, false);
   assertEquals(c.problem, 'the reads did not agree on the salary');
});

Deno.test('a different period or currency splits the reads', () => {
   assertEquals(combineCoeReads([read(), read({}, { per: 'year' }), read({}, { currency: 'USD' })]).agreed, false);
   const yearly = combineCoeReads([read({}, { per: 'year', amount: 300000 }), read({}, { per: 'year', amount: 300000 }), read()]);
   assertEquals(yearly.agreed, true);
   assertEquals(yearly.per, 'year');
   assertEquals(yearly.amount, 300000);
});

Deno.test('not theirs, a contract, a payslip or no period: never usable', () => {
   for (const bad of [{ name_matches: false }, { name_matches: null }, { kind: 'contract' }, { kind: 'payslip' }, { readable: false }]) {
      const c = combineCoeReads([read(bad), read(bad), read(bad)]);
      assertEquals(c.agreed, false, JSON.stringify(bad));
      assertEquals(c.problem, 'no salary figure on a COE in their name');
   }
   assertEquals(combineCoeReads([read({}, { per: null }), read({}, { per: null }), read({}, { per: null })]).agreed, false);
});

Deno.test('net only when every agreeing read says net', () => {
   assertEquals(combineCoeReads([read({}, { basis: 'net' }), read({}, { basis: 'net' }), read({}, { basis: 'net' })]).basis, 'net');
   assertEquals(combineCoeReads([read({}, { basis: 'net' }), read({}, { basis: 'net' }), read({}, { basis: 'gross' })]).basis, 'gross');
});

Deno.test('warnings from any read are kept', () => {
   const c = combineCoeReads([read({ warnings: ['numbers pasted in'] }), read(), read()]);
   assertEquals(c.agreed, true);
   assertEquals(c.warnings, ['numbers pasted in']);
});

Deno.test('nothing came back', () => {
   const c = combineCoeReads([null, null, null]);
   assertEquals(c.agreed, false);
   assertEquals(c.reads, 0);
   assertEquals(c.problem, 'no read came back');
});

Deno.test('strongCoe: only a sent COE scored 9 or 10', () => {
   const answers = [{ q: 'coe', doc: 'p/coe.jpg', doc_mime: 'image/jpeg' }];
   assertEquals(strongCoe({ answers, grade: { answers: [{ q: 'coe', score: 9 }] } }), { doc: 'p/coe.jpg', mime: 'image/jpeg', score: 9 });
   assertEquals(strongCoe({ answers, grade: { answers: [{ q: 'coe', score: 8 }] } }), null);
   assertEquals(strongCoe({ answers, grade: { answers: [{ q: 'coe', score: null }] } }), null);
   assertEquals(strongCoe({ answers: [{ q: 'coe' }], grade: { answers: [{ q: 'coe', score: 10 }] } }), null);
   assertEquals(strongCoe({ answers: null, grade: null }), null);
});

Deno.test('effective date: read, earliest kept; no period printed is said plainly', () => {
   const c = combineCoeReads([
      read({ issued_on: null, effective_on: '2026-01-01' }),
      read({ issued_on: null, effective_on: '2026-02-01' }),
      read({ issued_on: null })
   ]);
   assertEquals(c.agreed, true);
   assertEquals(c.issued_on, null);
   assertEquals(c.effective_on, '2026-01-01');
   assertEquals(read({ effective_on: 'January 2026' })?.effective_on, null);
   const noPer = combineCoeReads([read({}, { per: null }), read({}, { per: null }), read({}, { per: null })]);
   assertEquals(noPer.problem, 'a salary is printed but not what period it is for (never guessed)');
});

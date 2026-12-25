import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { checklistFact, gapInPaper, loadChecklist, loadStage, type PersonChecklist } from './personChecklist.ts';
import { preScreenCard, type PreScreenCardInput } from './preScreenCard.ts';

const line = (key: string, label: string, state: string, text = '') => ({ key, label, state, text });
const LIST = {
   answer: 'them',
   missing: ['one month of GCash or bank history'],
   lines: [
      line('id', 'ID', 'later'),
      line('job', 'Job', 'done'),
      line('pay', 'Pay', 'checking'),
      line('history', 'Money history', 'missing'),
      line('betting', 'Betting', 'person', 'betting, by their own answers'),
      line('loans', 'Other loans', 'none'),
      line('other', 'To look at', 'person', 'weak answers in the interview')
   ]
} as PersonChecklist;

Deno.test('the one line: what we have, what is missing, what is being checked, what to look at', () => {
   assertEquals(
      checklistFact(LIST),
      'Have: job. Missing: one month of GCash or bank history. Being checked: pay. Look yourself: betting.'
   );
   assertEquals(
      checklistFact({ answer: 'ready', missing: [], lines: [line('id', 'ID', 'done')] } as PersonChecklist, ['the other half of the payslip'], ['gambling (our AI could not check it)']),
      'Have: ID. Missing: the other half of the payslip. Look yourself: gambling (our AI could not check it).'
   );
   assertEquals([checklistFact(null), checklistFact({ answer: '', missing: [], lines: [line('id', 'ID', 'later')] } as PersonChecklist)], [null, null]);
});

Deno.test('read from the database; no account, no lines or a fault = none, and nothing breaks', async () => {
   const svc = (data: unknown, error: unknown = null) => ({ rpc: () => Promise.resolve({ data, error }) }) as never;
   assertEquals(await loadChecklist(svc(LIST), 'u'), LIST);
   for (const s of [svc(null), svc({ answer: 'no', lines: [] }), svc(LIST, { message: 'function missing' }), { rpc: () => Promise.reject(new Error('down')) } as never])
      assertEquals(await loadChecklist(s, 'u'), null);
   assertEquals(await loadChecklist(svc(LIST), null), null);
});

Deno.test('the step they stand on: read as it is, null when there is none or it fails', async () => {
   const svc = (data: unknown, error: unknown = null) => ({ rpc: () => Promise.resolve({ data, error }) }) as never;
   assertEquals(await loadStage(svc({ stage: 'form', whose: 'them', lines: [] }), 'u'), { stage: 'form', whose: 'them' });
   assertEquals(await loadStage(svc({ stage: 'active' }), 'u'), { stage: 'active', whose: '' });
   for (const s of [svc(null), svc({ lines: [] }), svc({ stage: 'form' }, { message: 'down' }), { rpc: () => Promise.reject(new Error('down')) } as never])
      assertEquals(await loadStage(s, 'u'), null);
});

Deno.test('a gap inside a paper that is missing anyway is not said twice', () => {
   assertEquals(['history_dates', 'too_old', 'payslip_other_half', 'bank_source'].map((c) => gapInPaper(['history'], c)), [true, true, false, false]);
});

Deno.test('the card: one Checklist line in the place of Goals, Still missing and Not checked; without it the older lines', () => {
   const input = (checklist: PersonChecklist | null) =>
      ({
         row: {
            name: 'Test Person',
            grade: {
               overall: 70,
               graded_by: 'deepseek',
               gambling: { count: 0, error: 'not read', names: [] },
               goal_check: { goals: [{ goal: 'work', result: 'proven', because: '' }], problems: [], challenger: 'deepseek' }
            }
         },
         url: 'https://example.com',
         account: '@test',
         missing: ['📋 Missing: the bank account the money came from'],
         checklist,
         buttons: []
      }) as unknown as PreScreenCardInput;
   const labels = (c: PersonChecklist | null) => preScreenCard(input(c)).facts.map((f) => f.label).filter((l) => ['Checklist', 'Goals', 'Still missing', 'Not checked'].includes(l));
   assertEquals(labels(LIST), ['Checklist']);
   assertEquals(labels(null), ['Goals', 'Still missing', 'Not checked']);
   const said = preScreenCard(input(LIST)).facts.find((f) => f.label === 'Checklist')?.value ?? '';
   assertEquals(['the bank account the money came from', 'our AI could not see them', 'could not check it'].map((w) => said.includes(w)), [true, true, true]);
});

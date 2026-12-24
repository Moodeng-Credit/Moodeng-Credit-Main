import { assert, assertEquals } from 'jsr:@std/assert@1';

import { countMisses, loadPaperLessons, missedByAi, missLines, type MissRow, recordMisses, toPaperLessons, withPaperLessons } from './checkMisses.ts';
import type { Doubts } from './notAddingUp.ts';

const line = (key: string, topic: string, over = {}) => ({ key, topic, label: '', text: '', ask: '', file: null, ...over }) as Doubts['lines'][number];
const found = (...lines: Doubts['lines']): Doubts => ({ lines, clear: [], unread: [] });
const row = (kind: string, over: Partial<MissRow> = {}): MissRow => ({ id: kind, kind, found_by: 'code', note: null, created_at: '2026-12-24T00:00:00Z', ...over });

Deno.test('a miss = our code found it and the AI wrote nothing about it', () => {
   const d = found(line('debts_payslip', 'debts'));
   assertEquals(missedByAi(d, 'LEND: steady pay from one employer, three months in a row.'), [{ kind: 'debts_payslip', topic: 'debts' }]);
   assertEquals(missedByAi(d, 'MAYBE: the payslip shows a salary loan they did not mention.'), []);
   // Their own claim repeated, or a loan from us, is not noticing it.
   assertEquals(missedByAi(d, 'LEND: a paper says her pay is 9,000 after debt deductions, though it is not seen landing. This small $15 loan is easy.').length, 1);
   assertEquals(missedByAi(d, 'MAYBE: says no debts, but the payslip takes a salary loan.'), []);
   assertEquals(missedByAi(d, 'LEND: steady pay. They have no loans. They repaid their first loan on time.').length, 1);
   // It gave no opinion, or judged the clip itself: nothing was missed.
   assertEquals(missedByAi(d, null), []);
   assertEquals(missedByAi(found(line('video_1', 'video', { ai: true }), line('bill_name', 'bill')), 'LEND: fine.'), []);
});

Deno.test('the Monday post: counted by kind, notes from people, and what to approve', () => {
   const rows = [row('debts_payslip'), row('debts_payslip', { id: '2' }), row('person_note', { found_by: 'person', note: 'The statement was page 1 of 7.' })];
   assertEquals(countMisses(rows)[0], { kind: 'debts_payslip', n: 2 });
   const text = missLines(rows, [{ lesson: 'Check the page count printed on a statement.' }]).join('\n');
   assert(text.includes('Missed by the AI on papers: 3') && text.includes('said no debts, payslip shows a loan: 2') && text.includes('page 1 of 7') && text.includes('1. Check the page count'));
   assert(missLines([], []).join('').includes('Nothing new was missed'));
});

Deno.test('lessons: at most 2, never one we have, and none = the very same instructions', () => {
   const raw = { lessons: [{ lesson: 'Known one.' }, { lesson: 'New one here.', why: 'x' }, { lesson: 'Second new one.' }, { lesson: 'Third new one.' }] };
   assertEquals(toPaperLessons(raw, ['known one.']).map((l) => l.lesson), ['New one here.', 'Second new one.']);
   assertEquals(toPaperLessons('nonsense', []), []);
   assertEquals(withPaperLessons('RULES', []), 'RULES');
   assert(withPaperLessons('RULES', ['Look at every page.']).endsWith('- Look at every page.'));
});

Deno.test('the database being down never stops a paper or a request', async () => {
   const down = { from: () => { throw new Error('down'); } };
   assertEquals(await loadPaperLessons(down), []);
   assertEquals(await recordMisses(down, 'u', null, [{ kind: 'debts_payslip', topic: 'debts' }]), 0);
});

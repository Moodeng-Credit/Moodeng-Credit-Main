import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { onlyProofHolds } from './intakeEvaluate.ts';

Deno.test('80+ rule: only proof holds are waved through; any risk hold still goes to a person', () => {
   assertEquals(onlyProofHolds(['unproven', 'tier1_not_now']), true);
   assertEquals(onlyProofHolds(['no_read']), true);
   assertEquals(onlyProofHolds(['incomplete', 'no_history']), true);
   assertEquals(onlyProofHolds([]), true);
   assertEquals(onlyProofHolds(['unproven', 'costs', 'tier1_not_now']), false);
   for (const risk of ['health', 'unsure', 'remit', 'famirreg', 'relatives', 'loanloan', 'late', 'debtlate', 'costs', 'bet', 'betmiss'])
      assertEquals(onlyProofHolds(['unproven', risk]), false, risk);
});

import { fitIncomeFiles } from './geminiPreScreen.ts';

Deno.test('grader size limit: keeps proof files in order until the room runs out', () => {
   assertEquals(fitIncomeFiles([3, 3, 3], 10), 3);
   assertEquals(fitIncomeFiles([3, 3, 3, 3], 10), 3);
   assertEquals(fitIncomeFiles([12, 1], 10), 0);
   assertEquals(fitIncomeFiles([], 10), 0);
});

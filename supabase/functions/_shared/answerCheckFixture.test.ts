// The history the admin page's answer checks are tested on (src/test/answerChecks.test.ts) keeps the numbers the REAL
// card works out for it: src cannot import incomeDocs.ts, so the test there reads src/test/fixtures/answerCheckHistory.json
// and this one fails when computeMetrics / notIncomeRows no longer give what the fixture says. Everyone is made up.
// After a wanted change: UPDATE_FIXTURE=1 deno test -A supabase/functions/_shared/answerCheckFixture.test.ts
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { computeMetrics, type Extracted } from './incomeDocs.ts';

const FILE = new URL('../../../src/test/fixtures/answerCheckHistory.json', import.meta.url);

Deno.test('the answer-check history fixture holds what the proof-of-income card really stores', () => {
   const fixture = JSON.parse(Deno.readTextFileSync(FILE)) as { extracted: Extracted; metrics: unknown };
   const metrics = JSON.parse(JSON.stringify(computeMetrics(fixture.extracted)));
   if (Deno.env.get('UPDATE_FIXTURE') === '1')
      Deno.writeTextFileSync(FILE, `${JSON.stringify({ extracted: fixture.extracted, metrics }, null, 3)}\n`);
   else assertEquals(fixture.metrics, metrics);
});

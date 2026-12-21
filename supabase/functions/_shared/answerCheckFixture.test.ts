// The histories the admin page's answer checks are tested on (src/test/answerChecks.test.ts) keep the numbers the REAL
// card works out for them: src cannot import incomeDocs.ts, so the tests there read src/test/fixtures/answerCheck*.json
// and these fail when computeMetrics / notIncomeRows no longer give what a fixture says. Everyone is made up.
// After a wanted change: UPDATE_FIXTURE=1 deno test -A supabase/functions/_shared/answerCheckFixture.test.ts
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { computeMetrics, type Extracted, normalizeExtracted } from './incomeDocs.ts';

const at = (name: string) => new URL(`../../../src/test/fixtures/${name}`, import.meta.url);
const update = Deno.env.get('UPDATE_FIXTURE') === '1';
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

Deno.test('the answer-check history fixture holds what the proof-of-income card really stores', () => {
   const FILE = at('answerCheckHistory.json');
   const fixture = JSON.parse(Deno.readTextFileSync(FILE)) as { extracted: Extracted; metrics: unknown };
   const metrics = plain(computeMetrics(fixture.extracted));
   if (update) Deno.writeTextFileSync(FILE, `${JSON.stringify({ extracted: fixture.extracted, metrics }, null, 3)}\n`);
   else assertEquals(fixture.metrics, metrics);
});

// Many small cases of money in (side income): only the parts of the metrics the checks read are kept.
type Row = [date: string, description: string, amount: number];
Deno.test('the side income cases hold what the proof-of-income card really stores', () => {
   const FILE = at('answerCheckSideCases.json');
   const fixture = JSON.parse(Deno.readTextFileSync(FILE)) as {
      filler: Row[];
      cases: Array<{ name: string; rows: Row[]; metrics: unknown }>;
   };
   const cases = fixture.cases.map((c) => {
      const extracted = normalizeExtracted({
         readable: true,
         doc_type: 'gcash_history',
         institution: 'GCash',
         currency: 'PHP',
         holder_name: 'Carla Demo',
         transactions: [...fixture.filler, ...c.rows]
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([date, description, amount]) => ({ date, description, amount }))
      });
      const { income_in, not_income } = computeMetrics(extracted);
      return { ...c, metrics: plain({ income_in, not_income }) };
   });
   if (update) {
      const line = (c: (typeof cases)[number]) => `      ${JSON.stringify(c)}`;
      Deno.writeTextFileSync(
         FILE,
         `{\n   "filler": ${JSON.stringify(fixture.filler)},\n   "cases": [\n${cases.map(line).join(',\n')}\n   ]\n}\n`
      );
   } else assertEquals(fixture.cases, cases);
});

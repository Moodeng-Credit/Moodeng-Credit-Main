import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { matchedOnlyThemselves, withoutOwnFace } from './ownFace.ts';

// Shape copied from Didit's /session/{id}/decision/ on 2026-12-29, ids made up.
const decision = (matches: Array<[string, string | null]>, duplicated = matches[0]?.[0]) => ({
   liveness_checks: [
      {
         matches: matches.map(([session_id, vendor_data]) => ({ session_id, vendor_data })),
         warnings: [{ risk: 'DUPLICATED_FACE', additional_data: { duplicated_session_id: duplicated } }]
      }
   ]
});
const own = new Set(['s1', 's2', 's3']);

Deno.test('own face: only when every match is their own check', () => {
   assertEquals(
      matchedOnlyThemselves(
         decision([
            ['s1', 'me'],
            ['s2', 'me']
         ]),
         'me',
         own
      ),
      true
   );
   assertEquals(matchedOnlyThemselves(decision([['s1', null]]), 'me', own), true); // known by its id
   assertEquals(
      matchedOnlyThemselves(
         decision([
            ['s1', 'me'],
            ['x9', 'other']
         ]),
         'me',
         own
      ),
      false
   );
   assertEquals(matchedOnlyThemselves(decision([['s1', 'me']], 'x9'), 'me', own), false); // it names another check
   assertEquals(matchedOnlyThemselves(decision([]), 'me', own), false);
   for (const odd of [null, {}, { liveness_checks: null }]) assertEquals(matchedOnlyThemselves(odd, 'me', own), false);
});

const svc = (rows: unknown, error: unknown = null) => ({
   from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: rows, error }) }) })
});
const rows = [
   { session_id: 's1', warnings: [] },
   { session_id: 's2', warnings: ['DUPLICATED_FACE'] },
   { session_id: 's3', warnings: ['DUPLICATED_FACE'] }
];
const facts = { didit_warnings: ['DUPLICATED_FACE', 'LOW_FACE_MATCH_SIMILARITY'], a: 1 };

Deno.test('own face: only that warning goes, the others stay', async () => {
   const mine = () => Promise.resolve(decision([['s1', 'me']]));
   assertEquals(await withoutOwnFace(svc(rows), 'me', facts, mine), { didit_warnings: ['LOW_FACE_MATCH_SIMILARITY'], a: 1 });
});

Deno.test('own face: somebody else in one of them, or no answer, keeps the warning', async () => {
   const mixed = (id: string) => Promise.resolve(decision([id === 's2' ? ['s1', 'me'] : ['x9', 'other']]));
   assertEquals(await withoutOwnFace(svc(rows), 'me', facts, mixed), facts);
   assertEquals(await withoutOwnFace(svc(rows), 'me', facts, () => Promise.reject(new Error('down'))), facts);
   assertEquals(await withoutOwnFace(svc(null, { message: 'down' }), 'me', facts, () => Promise.resolve(null)), facts);
});

Deno.test('own face: nobody is asked about when there is no such warning', async () => {
   const never = () => {
      throw new Error('asked');
   };
   const none = { didit_warnings: ['LOW_FACE_MATCH_SIMILARITY'] };
   assertEquals(await withoutOwnFace(svc(rows), 'me', none, never), none);
});

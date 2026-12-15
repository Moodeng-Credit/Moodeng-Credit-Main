// Made-up rows only.
import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { unreadLinks } from './checkRefresh.ts';

const row = (id: string, files: unknown, ai_read: { at?: string; worry?: string; unchecked?: boolean } | null) => ({ id, user_id: 'u', files, submitted_at: '2026-12-10T10:00:00Z', ai_read });

Deno.test('links to catch up: never read, sent again since, or red under the old bill rule; not the ones without files', () => {
   const rows = [
      row('never', [{ path: 'a' }], null),
      row('no files (papers came with the loan form)', [], null),
      row('null files', null, null),
      row('read', [{ path: 'a' }], { at: '2026-12-10T10:02:00Z' }),
      row('read without our sums', [{ path: 'a' }], { at: '2026-12-16T10:02:00Z', unchecked: true }),
      row('sent again', [{ path: 'a' }], { at: '2026-12-09T10:02:00Z' }),
      row('old read without a time', [{ path: 'a' }], {}),
      row('red under the old bill rule', [{ path: 'a' }], { at: '2026-12-10T10:02:00Z', worry: 'serious' }),
      row('red since the new rule', [{ path: 'a' }], { at: '2026-12-16T10:02:00Z', worry: 'serious' })
   ];
   assertEquals(unreadLinks(rows).map((r) => r.id), ['never', 'read without our sums', 'sent again', 'red under the old bill rule']);
});

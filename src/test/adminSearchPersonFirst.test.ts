import { describe, expect, it } from 'vitest';

import { personFirst } from '@/app/admin/AdminSearch';
import type { AdminSearchResult } from '@/app/admin/adminSearchModel';

describe('personFirst', () => {
   it('puts matching people above page suggestions, keeping the rest in order', () => {
      const results = [
         { kind: 'ai', id: 'users', title: 'Directory', detail: '' },
         { kind: 'page', id: 'loans', title: 'All loans', detail: '' },
         { kind: 'user', id: 'u1', title: 'Test Person', detail: '' },
         { kind: 'request', id: 'r1', title: 'Request', detail: '' }
      ] as AdminSearchResult[];
      expect(personFirst(results).map((r) => r.id)).toEqual(['u1', 'users', 'loans', 'r1']);
   });

   it('leaves the list alone when no person matches', () => {
      const results = [{ kind: 'page', id: 'loans', title: 'All loans', detail: '' }] as AdminSearchResult[];
      expect(personFirst(results)).toEqual(results);
   });
});

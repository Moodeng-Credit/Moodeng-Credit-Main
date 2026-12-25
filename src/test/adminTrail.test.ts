import { describe, expect, it } from 'vitest';

import { parseTrail, TRAIL_MAX_AGE_MS, trailIds, trailStep } from '@/app/admin/trail/adminTrail';
import { parseRecentPeople, RECENT_PEOPLE_MAX, withRecentPerson } from '@/app/admin/trail/recentPeople';

describe('admin trail: the list a person was opened from', () => {
   const now = 1_800_000_000_000;
   const saved = (over: Record<string, unknown> = {}) => JSON.stringify({ label: 'Overdue', path: '/admin/users?stage=late', ids: ['a', 'b', 'c'], savedAt: now - 1000, ...over });

   it('steps to the person before and after', () => {
      const trail = parseTrail(saved(), now);
      expect(trailStep(trail, 'b')).toEqual({ index: 1, total: 3, prevId: 'a', nextId: 'c' });
      expect(trailStep(trail, 'a')).toEqual({ index: 0, total: 3, prevId: null, nextId: 'b' });
      expect(trailStep(trail, 'c')?.nextId).toBeNull();
   });

   it('offers no Previous / Next for someone who is not on the list', () => {
      expect(trailStep(parseTrail(saved(), now), 'z')).toBeNull();
      expect(trailStep(null, 'a')).toBeNull();
   });

   it('forgets a trail from another sitting, a broken one, and one that leaves the admin', () => {
      expect(parseTrail(saved({ savedAt: now - TRAIL_MAX_AGE_MS - 1 }), now)).toBeNull();
      expect(parseTrail('not json', now)).toBeNull();
      expect(parseTrail(saved({ path: 'https://elsewhere.example/admin' }), now)).toBeNull();
      expect(parseTrail(null, now)).toBeNull();
   });

   it('keeps each person once, in order, and drops blanks', () => {
      expect(trailIds(['a', null, 'b', 'a', undefined, '', 'c'])).toEqual(['a', 'b', 'c']);
   });
});

describe('recently opened people', () => {
   it('puts the person just opened first, once', () => {
      const list = withRecentPerson([{ id: 'a', name: 'Ana', at: 1 }, { id: 'b', name: 'Ben', at: 2 }], { id: 'b', name: 'Ben' }, 3);
      expect(list.map((entry) => entry.id)).toEqual(['b', 'a']);
      expect(list[0].at).toBe(3);
   });

   it('stays short and keeps a known name when the new one is blank', () => {
      let list = [{ id: 'keep', name: 'Known name', at: 0 }];
      list = withRecentPerson(list, { id: 'keep', name: '  ' }, 1);
      expect(list[0].name).toBe('Known name');
      for (let i = 0; i < 30; i += 1) list = withRecentPerson(list, { id: `p${i}`, name: `Person ${i}` }, i + 2);
      expect(list).toHaveLength(RECENT_PEOPLE_MAX);
   });

   it('reads nothing from a broken store', () => {
      expect(parseRecentPeople('{"oops":1}')).toEqual([]);
      expect(parseRecentPeople(null)).toEqual([]);
   });
});

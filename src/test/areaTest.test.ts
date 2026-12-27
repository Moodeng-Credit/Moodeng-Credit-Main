import { describe, expect, it } from 'vitest';

import { countAreaTest, differenceLine, isAreaTestMissing, parseAreaTest } from '@/app/admin/areaTest/areaTestModel';
import { AREA_TEST_SAMPLE, AREA_TEST_SAMPLE_ROWS } from '@/app/admin/areaTest/areaTestSamples';

// The test "one answer per area" beside today's rules (Admin → AI rules). The rule itself is tested in
// supabase/tests/area_answers.test.sql; here: reading its answer and the words on the page.
describe('parseAreaTest', () => {
   it('reads every person, their two steps and their areas', () => {
      expect(AREA_TEST_SAMPLE).toHaveLength(4);
      const one = AREA_TEST_SAMPLE[0];
      expect([one.name, one.today, one.next, one.differs]).toEqual(['Sample One', 'call', 'ask', true]);
      expect(one.areas.map((a) => a.key)).toEqual(['id', 'job', 'pay', 'history', 'betting', 'loans', 'bills']);
      expect(one.areas.find((a) => a.key === 'history')).toMatchObject({ answer: 'missing', label: 'Money history' });
   });
   it('keeps the odd thing of an area that is also missing', () => {
      expect(AREA_TEST_SAMPLE[3].areas.find((a) => a.key === 'history')?.also).toBe('Money passing through.');
   });
   it('leaves out what it cannot read, never guesses a step or an answer', () => {
      expect(parseAreaTest(null)).toEqual([]);
      expect(parseAreaTest([{ user_id: 'x', today: 'call', new: 'approve' }])).toEqual([]);
      expect(parseAreaTest([{ today: 'call', new: 'ask' }])).toEqual([]);
      const [p] = parseAreaTest([{ user_id: 'x', today: 'look', new: 'ask', areas: [{ key: 'pay', answer: 'great' }, { key: 'job', answer: 'fine' }] }]);
      expect(p.areas.map((a) => a.key)).toEqual(['job']);
      expect([p.name, p.score, p.differs, p.notCounted, p.todayWhy]).toEqual(['No name', null, false, [], null]);
   });
});

describe('differenceLine', () => {
   it('says nothing when the two ways agree', () => {
      expect(differenceLine(AREA_TEST_SAMPLE[1])).toBe('');
   });
   it('says in plain words what differs', () => {
      expect(differenceLine(AREA_TEST_SAMPLE[0])).toBe('Today they get a call. By area, a paper is asked for first.');
      expect(differenceLine(AREA_TEST_SAMPLE[2])).toBe('Today a person must decide (To look at: weak answers in the interview). By area, nothing is open.');
      expect(differenceLine(AREA_TEST_SAMPLE[3])).toBe('Today they are still waiting. By area, the answer is no.');
   });
   it('has words for every pair of steps that can differ', () => {
      const steps = ['no', 'ask', 'look', 'call', 'wait', 'loan'] as const;
      for (const today of steps) for (const next of steps) expect(differenceLine({ ...AREA_TEST_SAMPLE[0], today, next, differs: true }).length).toBeGreaterThan(10);
   });
});

describe('countAreaTest', () => {
   it('counts who differs, by kind, and the warnings that fit no area', () => {
      const c = countAreaTest(AREA_TEST_SAMPLE);
      expect([c.people, c.differ]).toEqual([4, 3]);
      expect(c.kinds.map((k) => k.count)).toEqual([1, 1, 1]);
      expect(c.kinds.map((k) => k.line)).toContain('Today a person must decide. By area, nothing is open.');
      expect(c.notCounted).toEqual([
         { words: 'a warning on their page', count: 1 },
         { words: 'weak answers in the interview', count: 1 }
      ]);
   });
   it('adds the same kind up, and counts a warning once per person', () => {
      const twice = parseAreaTest([AREA_TEST_SAMPLE_ROWS[0], { ...(AREA_TEST_SAMPLE_ROWS[0] as object), user_id: 'b', not_counted: ['x', 'x'] }]);
      const c = countAreaTest(twice);
      expect(c.kinds).toEqual([{ line: 'Today they get a call. By area, a paper is asked for first.', count: 2 }]);
      expect(c.notCounted).toEqual([{ words: 'x', count: 1 }]);
   });
   it('nobody waiting', () => {
      expect(countAreaTest([])).toEqual({ people: 0, differ: 0, kinds: [], notCounted: [] });
   });
});

describe('isAreaTestMissing', () => {
   it('knows the database without the test from a real error', () => {
      expect(isAreaTestMissing({ code: 'PGRST202', message: 'Could not find the function public.admin_area_test' })).toBe(true);
      expect(isAreaTestMissing({ code: '42883', message: 'function public.admin_area_test(integer) does not exist' })).toBe(true);
      expect(isAreaTestMissing({ code: '42501', message: 'Admins only' })).toBe(false);
      expect(isAreaTestMissing({ code: '57014', message: 'canceling statement due to statement timeout' })).toBe(false);
   });
});

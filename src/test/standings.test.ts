import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { homeWorkDone } from '@/app/admin/home/homeWorkStore';
import { forgetStuckPeople, loadStandings, loadStuckPeople, loadStuckPerson, OLD_LIST_OK_MS } from '@/app/admin/stuck/stuckApi';
import { STUCK_FIXTURES, STUCK_NOW, STUCK_PATHS } from '@/app/admin/stuck/stuckFixtures';
import {
   isPageMissing,
   isPersonMissing,
   isStandingMissing,
   type StuckFacts,
   stuckRow,
   stuckRows,
   whereNow
} from '@/app/admin/stuck/stuckModel';

// The menu and the person page ask about a few people, never for the whole list, over a database that answers as the real
// one does. Made-up people only.

type Answer = { data: unknown; error: unknown };
type Args = { p_users?: string[]; p_user?: string };
const calls: Array<[string, string[]]> = [];
/** Functions this database does not have yet. */
let missing: string[] = [];
/** The database of these tests does not keep its last answer: src/test/stuckLoading.test.ts has the one that does. */
const OLDER = ['admin_stuck_now'];
/** The next call of this function fails. */
let down: string | null = null;
let people: StuckFacts[] = [];
const sample = STUCK_FIXTURES[0];
const at = (id: string, stage = 'decision'): StuckFacts => ({ ...sample, user_id: id, stage });
const answer = (fn: string, args: Args): Answer => {
   if (missing.includes(fn)) return { data: null, error: { code: 'PGRST202', message: `Could not find the function public.${fn}` } };
   if (down === fn) {
      down = null;
      return { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } };
   }
   if (fn === 'admin_stuck_people' || fn === 'admin_stuck_page') return { data: people, error: null };
   if (fn === 'admin_stuck_person') return { data: people.find((f) => f.user_id === args.p_user) ?? null, error: null };
   const few = people.filter((f) => args.p_users?.includes(f.user_id));
   return {
      data: few.map(({ user_id, stage, whose, since, detail, team_line }) => ({ user_id, stage, whose, since, detail, team_line })),
      error: null
   };
};
/** Calls that wait until the test lets them go on. */
let held: Array<() => void> | null = null;
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args: Args) => {
         if (fn !== 'admin_stuck_now') calls.push([fn, args.p_users ?? (args.p_user ? [args.p_user] : [])]);
         if (held && fn === 'admin_stuck_page') await new Promise<void>((go) => held!.push(go));
         return answer(fn, args);
      }
   })
}));

beforeEach(() => {
   vi.useFakeTimers({ now: new Date('2026-12-27T03:00:00Z') });
   calls.length = 0;
   missing = OLDER;
   down = null;
   held = null;
   people = [at('a'), at('b', 'asked'), at('c')];
   forgetStuckPeople();
});
afterEach(() => vi.useRealTimers());
const stages = async (ids: string[]) => Object.fromEntries([...((await loadStandings(ids)) ?? [])].map(([id, s]) => [id, s.stage]));

describe('the menu asks where a few people stand', () => {
   it('only about them, each once in 10 minutes, and then only about who is new', async () => {
      expect(await stages(['a', 'b', 'a', 'not-listed'])).toEqual({ a: 'decision', b: 'asked' });
      expect(calls).toEqual([['admin_people_standing', ['a', 'b', 'not-listed']]]);
      vi.advanceTimersByTime(9 * 60_000);
      expect(await stages(['a', 'not-listed'])).toEqual({ a: 'decision' });
      expect(calls).toHaveLength(1);
      expect(await stages(['a', 'b', 'c'])).toEqual({ a: 'decision', b: 'asked', c: 'decision' });
      expect(calls[1]).toEqual(['admin_people_standing', ['c']]);
      vi.advanceTimersByTime(60_000);
      await stages(['a', 'c']);
      expect(calls[2]).toEqual(['admin_people_standing', ['a']]);
   });

   it('nobody waits: nothing is asked', async () => {
      expect(await loadStandings([])).toEqual(new Map());
      expect(calls).toEqual([]);
   });

   it('a yes or no made here asks again at once', async () => {
      await stages(['a']);
      people = [at('a', 'book_call')];
      homeWorkDone('bills');
      expect(await stages(['a'])).toEqual({ a: 'decision' });
      homeWorkDone('pre-screening');
      expect(await stages(['a'])).toEqual({ a: 'book_call' });
      expect(calls).toHaveLength(2);
   });

   it('the list is here already: it is used. While it still loads nobody waits for it', async () => {
      held = [];
      const list = loadStuckPeople();
      await vi.advanceTimersByTimeAsync(0);
      expect(await stages(['a'])).toEqual({ a: 'decision' });
      expect(calls.map(([fn]) => fn)).toEqual(['admin_stuck_page', 'admin_people_standing']);
      held.forEach((go) => go());
      await list;
      expect(await stages(['b'])).toMatchObject({ b: 'asked' });
      expect(calls).toHaveLength(2);
   });

   it('more than 400 people: several calls', async () => {
      people = Array.from({ length: 450 }, (_, i) => at(`p${i}`));
      expect(Object.keys(await stages(people.map((p) => p.user_id)))).toHaveLength(450);
      expect(calls.map(([, ids]) => ids.length)).toEqual([400, 50]);
   });

   it('a call that failed says so and is not kept', async () => {
      down = 'admin_people_standing';
      await expect(loadStandings(['a'])).rejects.toMatchObject({ code: '57014' });
      expect(await stages(['a'])).toEqual({ a: 'decision' });
      expect(calls).toHaveLength(2);
   });

   it('an older database: the whole list, read once in 10 minutes as before', async () => {
      missing = [...OLDER, 'admin_people_standing', 'admin_stuck_person', 'admin_stuck_page'];
      expect(await stages(['a'])).toMatchObject({ a: 'decision' });
      expect(await stages(['b'])).toMatchObject({ b: 'asked' });
      expect((await loadStuckPerson('c')).on).toBe(true);
      expect(calls.map(([fn]) => fn)).toEqual(['admin_people_standing', 'admin_stuck_page', 'admin_stuck_people']);
      missing.push('admin_stuck_people');
      forgetStuckPeople();
      expect(await loadStandings(['a'])).toBeNull();
      expect(await loadStuckPerson('a')).toEqual({ on: false });
   });
});

describe('the person page asks for its one person', () => {
   it('once in 10 minutes; a change on the page asks again, and the menu too', async () => {
      const facts = async (id: string, fresh = false) => {
         const load = await loadStuckPerson(id, fresh);
         return load.on ? load.facts : null;
      };
      await stages(['a']);
      expect(await facts('a')).toEqual([people[0]]);
      expect(await facts('a')).toHaveLength(1);
      expect(await facts('not-listed')).toEqual([]);
      expect(calls.map(([fn]) => fn)).toEqual(['admin_people_standing', 'admin_stuck_person', 'admin_stuck_person']);
      people = [at('a', 'book_call')];
      expect((await facts('a', true))?.[0].stage).toBe('book_call');
      expect(await stages(['a'])).toEqual({ a: 'book_call' });
      expect(calls).toHaveLength(5);
      vi.advanceTimersByTime(OLD_LIST_OK_MS);
      await facts('a');
      expect(calls).toHaveLength(6);
   });

   it('a change also drops the list: nobody is shown where they were', async () => {
      await loadStuckPeople();
      expect((await loadStuckPerson('a')).on).toBe(true);
      expect(calls).toHaveLength(1);
      people = [at('a', 'book_call')];
      await loadStuckPerson('a', true);
      expect(calls[1]).toEqual(['admin_stuck_person', ['a']]);
      const list = await loadStuckPeople(false, OLD_LIST_OK_MS);
      expect(list.on && list.facts[0].stage).toBe('book_call');
   });

   it('a change with an older database reads the whole list again', async () => {
      missing = [...OLDER, 'admin_stuck_person'];
      await loadStuckPerson('a');
      people = [at('a', 'book_call')];
      const load = await loadStuckPerson('a', true);
      expect(load.on && load.facts[0].stage).toBe('book_call');
   });

   it('a call that failed says so and is not kept', async () => {
      down = 'admin_stuck_person';
      await expect(loadStuckPerson('a')).rejects.toMatchObject({ code: '57014' });
      expect((await loadStuckPerson('a')).on).toBe(true);
   });

   it('says the same as with the whole list, for every sample person', () => {
      // The one thing it does not carry is the risk group, which this page does not show.
      const noRisk = <T extends { risk?: unknown }>(x: T): T => ({ ...x, risk: undefined });
      for (const f of STUCK_FIXTURES) {
         const one = noRisk(f);
         const path = STUCK_PATHS[f.user_id];
         expect(noRisk(stuckRow(one, STUCK_NOW, path))).toEqual(noRisk(stuckRow(f, STUCK_NOW, path)));
         expect(whereNow([one], f.user_id, STUCK_NOW)?.words).toBe(whereNow(STUCK_FIXTURES, f.user_id, STUCK_NOW)?.words);
         const listed = (facts: StuckFacts[]) => stuckRows(facts, STUCK_NOW).some((r) => r.userId === f.user_id);
         expect(listed([one])).toBe(listed(STUCK_FIXTURES));
      }
   });
});

it('a function that is not there yet is told apart from a real fault', () => {
   expect(isStandingMissing({ code: '42883', message: 'function public.admin_people_standing(uuid[]) does not exist' })).toBe(true);
   expect(isPersonMissing({ code: 'PGRST202', message: 'Could not find the function' })).toBe(true);
   expect(isPageMissing({ code: '42883', message: 'function public.admin_stuck_page(integer) does not exist' })).toBe(true);
   expect(isPageMissing({ code: '57014', message: 'canceling statement due to statement timeout' })).toBe(false);
   expect(isPersonMissing({ code: '42883', message: 'function app_private.person_stage(uuid) does not exist' })).toBe(false);
   expect(isStandingMissing({ code: '42501', message: 'Admins only' })).toBe(false);
});

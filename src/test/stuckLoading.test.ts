import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { forgetStuckPeople, loadStandings, loadStuckAll, loadStuckPeople, sendUpdate } from '@/app/admin/stuck/stuckApi';
import { STUCK_FIXTURES, STUCK_NOW, STUCK_PATHS } from '@/app/admin/stuck/stuckFixtures';
import { type PathFacts, type StuckFacts, stuckRows, stuckView, tabCounts } from '@/app/admin/stuck/stuckModel';
import StuckPeopleSection from '@/app/admin/stuck/StuckPeopleSection';

// The real loader and the real page over a database that answers when the test says so: the list first, then the dots.
// Made-up people only.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Answer = { data: unknown; error: unknown };
type Call = { fn: string; ids: string[]; args: { p_fresh?: boolean }; answer: (a: Answer) => Promise<void> };
let calls: Call[] = [];
/** The list with the dots in it (admin_stuck_page). Off = an older database: the list first, the dots after it. */
let dotsInList = false;
/** The database keeps its last answer (admin_stuck_now, admin_stuck_saved). */
let keepsLast = false;
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: false,
   getSupabaseBrowserClient: () => ({
      functions: { invoke: async () => ({ data: { ok: true, ways: ['Messenger'] }, error: null }) },
      rpc: (fn: string, args: { p_users?: string[]; p_fresh?: boolean } = {}) =>
         new Promise<Answer>((done) => {
            if (fn === 'admin_stuck_page' && !dotsInList) return done({ data: null, error: { code: 'PGRST202' } });
            if (/admin_stuck_(now|saved)/.test(fn) && !keepsLast) return done({ data: null, error: { code: 'PGRST202' } });
            calls.push({ fn, args, ids: args.p_users ?? [], answer: (a) => act(async () => done(a)) });
         })
   })
}));
vi.mock('@/app/admin/adminSupabase', () => ({ getAdminCallFaces: async () => ({}) }));
vi.mock('@/app/admin/close/closeApi', async (real) => ({
   ...(await real<typeof import('@/app/admin/close/closeApi')>()),
   claudeFolder: async () => null
}));

// 70 people who wait for our yes or no or for papers. Person 000 waits longest and is furthest away; every tenth is closest.
const FAR = STUCK_PATHS['u-gino'];
const CLOSE = STUCK_PATHS['u-bea'];
const base = STUCK_FIXTURES.find((f) => f.user_id === 'u-gino')!;
const id = (i: number) => `u-${String(i).padStart(3, '0')}`;
const crowd = (n: number, start = 0): StuckFacts[] =>
   Array.from({ length: n }, (_, k) => {
      const i = k + start;
      return {
         ...base,
         user_id: id(i),
         username: `borrower-${i}`,
         name: `Person ${String(i).padStart(3, '0')}`,
         check_in_at: null,
         since: new Date(STUCK_NOW - (150 - i) * 3600_000).toISOString()
      };
   });
const factsOf = (ids: readonly string[]): PathFacts[] =>
   ids.map((user) => ({ ...(Number(user.slice(2)) % 10 === 9 ? CLOSE : FAR), user_id: user }));

let root: Root;
let host: HTMLDivElement;
const show = (url = '/admin/stuck') =>
   act(async () => root.render(createElement(MemoryRouter, { initialEntries: [url] }, createElement(StuckPeopleSection))));
const open = (fn: string) => calls.filter((c) => c.fn === fn);
const listCall = (n = 0) => open('admin_stuck_people')[n];
const dotCalls = () => open('admin_people_paths');
const listBack = (facts: StuckFacts[], n = 0) => listCall(n).answer({ data: facts, error: null });
const dotsBack = (call: Call) => call.answer({ data: factsOf(call.ids), error: null });
const names = () => [...host.querySelectorAll('[data-testid=stuck-row] .bento-sr-who b')].map((n) => n.textContent);
const rowOf = (name: string) => [...host.querySelectorAll('[data-testid=stuck-row]')].find((r) => r.textContent?.includes(name))!;
const chip = (label: string) => [...host.querySelectorAll('.bento-chip')].find((b) => b.textContent?.startsWith(label))?.textContent;
const at = (testid: string) => host.querySelector(`[data-testid=${testid}]`);
const tap = (text: string) =>
   act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text) && !b.disabled)!.click());
const person = (i: number) => `Person ${String(i).padStart(3, '0')}`;
/** Answers every call for dots, also the ones that only come after another. */
const allDots = async (from = 0) => {
   for (let i = from; i < dotCalls().length; i += 1) await dotsBack(dotCalls()[i]);
};

beforeEach(() => {
   vi.useFakeTimers({ toFake: ['Date'] });
   vi.setSystemTime(STUCK_NOW);
   calls = [];
   dotsInList = false;
   keepsLast = false;
   // Something decided here long ago, so that nothing of the test before is kept.
   vi.setSystemTime(STUCK_NOW - 10 * 60_000);
   forgetStuckPeople();
   vi.setSystemTime(STUCK_NOW);
   host = document.createElement('div');
   document.body.append(host);
   root = createRoot(host);
   Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.restoreAllMocks();
   vi.useRealTimers();
});

describe('Stuck people: the list first, the dots after it', () => {
   it('shows everyone as soon as the first call is back, and says that the dots are still loading', async () => {
      await show();
      expect(at('stuck-loading')).not.toBeNull();
      expect(names()).toEqual([]);
      await listBack(crowd(70));
      // No dot has come yet.
      expect(at('stuck-loading')).toBeNull();
      expect(names()).toHaveLength(60);
      expect(host.querySelectorAll('[data-testid=path-wait]')).toHaveLength(60);
      expect(at('path-line')).toBeNull();
      // The lists and their counts come from the first call.
      expect(chip('All')).toBe('All70');
      expect(chip('Waiting on them')).toBe('Waiting on them70');
      // What would need the dots is not there, or says that it loads.
      expect(at('path-counts-wait')?.textContent).toBe('Where they standStill loading');
      expect(host.textContent).not.toContain('Not on a dot');
      expect(host.textContent).not.toContain(' done');
      expect(at('missing-items')).toBeNull();
      expect(host.querySelector('.bento-sr-rank')).toBeNull();
      expect(names().slice(0, 3)).toEqual([person(0), person(1), person(2)]);
      expect(at('stuck-order')?.textContent).toContain('Who waits longest is on top for now.');
   });

   it('nobody can be sent an update before we know what they were told last', async () => {
      await show();
      await listBack(crowd(30));
      const button = () => host.querySelector<HTMLButtonElement>(`[aria-label="Send ${person(0)} an update"]`)!;
      expect(button().disabled).toBe(true);
      // Not "No reminder on record" either: an update may have gone out an hour ago.
      expect(rowOf(person(0)).querySelector('.bento-sr-told')?.textContent).not.toMatch(/reminder|Told/);
      await tap(person(0));
      expect(at('update-box')).toBeNull();
      expect(at('stuck-opened')?.textContent).toContain('Loading their steps and what we told them last.');
      // It turns out that somebody told them an hour ago.
      const update = { at: new Date(STUCK_NOW - 3600_000).toISOString(), by: 'Rosa', ways: ['Messenger'] };
      const data = factsOf(dotCalls()[0].ids).map((f) => (f.user_id === id(0) ? { ...f, update } : f));
      await dotCalls()[0].answer({ data, error: null });
      expect(at('update-box')?.textContent).toContain('by Rosa. You can send the next one 12 hours after it.');
      await tap(person(0));
      expect(button()).toBeNull();
      expect(rowOf(person(0)).querySelector('.bento-sr-told')?.textContent).toContain('by Rosa');
      expect(host.querySelector<HTMLButtonElement>(`[aria-label="Send ${person(1)} an update"]`)?.disabled).toBe(false);
   });

   it('asks first for the people on screen, 15 in a call, and never more than two calls at once', async () => {
      await show();
      await listBack(crowd(130));
      expect(dotCalls().map((c) => c.ids)).toEqual([
         Array.from({ length: 15 }, (_, i) => id(i)),
         Array.from({ length: 15 }, (_, i) => id(i + 15))
      ]);
      await dotsBack(dotCalls()[1]);
      expect(dotCalls()).toHaveLength(3);
      await dotsBack(dotCalls()[0]);
      // The 60 on screen are asked for with the first four calls.
      expect(new Set(dotCalls().flatMap((c) => c.ids))).toEqual(new Set(names().map((n) => id(Number(n?.slice(-3))))));
      await allDots();
      // Everybody once.
      const asked = dotCalls().flatMap((c) => c.ids);
      expect(asked).toHaveLength(130);
      expect(new Set(asked).size).toBe(130);
   });

   it('what is picked while it loads decides who is asked next', async () => {
      await show();
      await listBack([...crowd(60), ...crowd(60, 60).map((f) => ({ ...f, whose: 'system' }))]);
      await tap('Our system');
      await dotsBack(dotCalls()[0]);
      expect(dotCalls()[2].ids).toEqual(Array.from({ length: 15 }, (_, i) => id(i + 60)));
   });

   it('does not ask for the dots of somebody who is not on the page', async () => {
      await show();
      const quiet = { ...crowd(1)[0], user_id: id(200), check_in_at: new Date(STUCK_NOW - 30 * 3600_000).toISOString() };
      const old = { ...crowd(1)[0], user_id: id(201), since: new Date(STUCK_NOW - 9 * 86_400_000).toISOString() };
      await listBack([...crowd(3), quiet, old]);
      expect(dotCalls().map((c) => c.ids)).toEqual([[id(0), id(1), id(2)]]);
   });

   it('some dots here: those rows have them, but no order, place or count is made from a part', async () => {
      await show();
      await listBack(crowd(70));
      const before = names();
      await dotsBack(dotCalls()[0]);
      expect(rowOf(person(9)).querySelector('[data-testid=path-line]')).not.toBeNull();
      expect(rowOf(person(30)).querySelector('[data-testid=path-wait]')).not.toBeNull();
      expect(names()).toEqual(before);
      expect(at('path-counts-wait')).not.toBeNull();
      expect(host.textContent).not.toContain('Not on a dot');
      expect(host.querySelector('.bento-sr-rank')).toBeNull();
      expect(at('stuck-order')?.textContent).toContain('they are still loading');
   });

   it('all of them here: the closest to a loan comes first, with places and the counts', async () => {
      await show();
      await listBack(crowd(70));
      await allDots();
      expect(names().slice(0, 8)).toEqual([9, 19, 29, 39, 49, 59, 69, 0].map(person));
      expect(host.querySelector('.bento-sr-rank')?.textContent).toBe('Number 1');
      expect(at('path-wait')).toBeNull();
      expect(at('path-counts-wait')).toBeNull();
      expect(at('stuck-order')).toBeNull();
      expect(host.textContent).toContain('Where they stand');
      expect(chip('All')).toBe('All70');
   });

   it('somebody who already reads a person keeps their place: the new order waits for a tap', async () => {
      await show();
      await listBack(crowd(70));
      const before = names();
      await tap(person(5));
      await allDots();
      expect(names()).toEqual(before);
      expect(at('stuck-opened')).not.toBeNull();
      expect(host.querySelector('.bento-sr-rank')).toBeNull();
      expect(at('stuck-order')?.textContent).toBe('Everybody’s steps are here now.Put the closest first');
      await tap('Put the closest first');
      expect(names()[0]).toBe(person(9));
      expect(at('stuck-order')).toBeNull();
      expect(host.querySelector('.bento-sr-rank')?.textContent).toBe('Number 1');
   });

   it('"Waiting longest" and "Newest" need no dots: right at once, with places', async () => {
      await show();
      await listBack(crowd(70));
      await tap('Newest');
      expect(names()[0]).toBe(person(69));
      expect(host.querySelector('.bento-sr-rank')?.textContent).toBe('Number 1');
      expect(at('stuck-order')).toBeNull();
      await allDots();
      expect(names()[0]).toBe(person(69));
   });

   it('a link to one dot: says that it is looking, never shows everybody as the answer', async () => {
      await show('/admin/stuck?step=interview');
      await listBack(crowd(70));
      expect(names()).toEqual([]);
      expect(at('stuck-finding')?.textContent).toContain('Looking who is at “Interview”');
      expect(host.textContent).not.toContain('Nobody');
      await dotsBack(dotCalls()[0]);
      expect(names()).toEqual([]);
      await allDots(1);
      expect(at('stuck-finding')).toBeNull();
      expect(names().length).toBeGreaterThan(0);
      expect(names()).not.toContain(person(9));
   });

   it('a link to one person opens them with the first call, asks for them first, and they stay in place', async () => {
      await show(`/admin/stuck?person=${id(66)}`);
      await listBack(crowd(70));
      expect(host.querySelector('[data-open]')?.textContent).toContain(person(66));
      expect(dotCalls()[0].ids[0]).toBe(id(66));
      const before = names();
      await allDots();
      expect(names()).toEqual(before);
      expect(host.querySelector('[data-open]')?.textContent).toContain(person(66));
   });

   it('one part of the dots fails: those rows go without, the rest keep theirs, and no order or count is made', async () => {
      const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await show();
      await listBack(crowd(70));
      await dotCalls()[0].answer({ data: null, error: new Error('too slow') });
      await allDots(1);
      expect(said).toHaveBeenCalled();
      expect(names()).toHaveLength(60);
      expect(names()[0]).toBe(person(0));
      expect(at('path-wait')).toBeNull();
      expect(rowOf(person(0)).querySelector('[data-testid=path-line]')).toBeNull();
      expect(rowOf(person(30)).querySelector('[data-testid=path-line]')).not.toBeNull();
      expect(host.querySelector('[role=status]')?.textContent).toContain('Some dots could not be loaded. The list itself is right.');
      expect(host.textContent).not.toContain('Where they stand');
      expect(host.textContent).not.toContain('Not on a dot');
      expect(host.querySelector('.bento-sr-rank')).toBeNull();
      // Refresh reads both again.
      await tap('Refresh');
      expect(open('admin_stuck_people')).toHaveLength(2);
      const had = dotCalls().length;
      await listBack(crowd(70), 1);
      await allDots(had);
      expect(host.textContent).not.toContain('could not be loaded');
      expect(names()[0]).toBe(person(9));
   });

   it('Refresh keeps the last answer, people and dots together, until the new one is whole', async () => {
      await show();
      await listBack(crowd(70));
      await allDots();
      const before = names();
      const had = dotCalls().length;
      await tap('Refresh');
      expect(names()).toEqual(before);
      // One person is gone from the new list. Until its dots are all here, nothing on the screen moves.
      await listBack(crowd(69), 1);
      expect(names()).toEqual(before);
      expect(chip('All')).toBe('All70');
      expect(at('path-wait')).toBeNull();
      await dotsBack(dotCalls()[had]);
      expect(chip('All')).toBe('All70');
      await allDots(had + 1);
      expect(chip('All')).toBe('All69');
      expect(names()[0]).toBe(person(9));
      expect(at('path-wait')).toBeNull();
   });

   it('Refresh fails: the last answer stays and it says that it may be old', async () => {
      await show();
      await listBack(crowd(5));
      await allDots();
      await tap('Refresh');
      await listCall(1).answer({ data: null, error: new Error('no connection') });
      expect(names()).toHaveLength(5);
      expect(host.querySelectorAll('[data-testid=path-line]')).toHaveLength(5);
      expect(host.querySelector('[role=alert]')?.textContent).toContain('Couldn’t refresh, so this may be old.');
   });

   it('back on the page while it still loads: what is here already, without asking again', async () => {
      await show();
      await listBack(crowd(70));
      await dotsBack(dotCalls()[0]);
      const had = calls.length;
      await act(async () => root.unmount());
      root = createRoot(host);
      await show();
      expect(names()).toHaveLength(60);
      expect(rowOf(person(9)).querySelector('[data-testid=path-line]')).not.toBeNull();
      expect(calls).toHaveLength(had);
      await allDots(1);
      expect(names()[0]).toBe(person(9));
      expect(open('admin_stuck_people')).toHaveLength(1);
   });
});

const whole = (facts: StuckFacts[]) => {
   const dots = Object.fromEntries(factsOf(facts.map((f) => f.user_id)).map((d) => [d.user_id, d]));
   return facts.map((f) => ({ ...f, path: dots[f.user_id] }));
};

describe('Stuck people: the dots come with the list', () => {
   const pageCall = (n = 0) => open('admin_stuck_page')[n];
   beforeEach(() => {
      dotsInList = true;
   });

   it('one call: everybody with their dots, the closest to a loan first, with places and counts', async () => {
      await show();
      expect(names()).toEqual([]);
      await pageCall().answer({ data: whole(crowd(70)), error: null });
      expect(calls.map((c) => c.fn)).toEqual(['admin_stuck_page']);
      expect(names()).toHaveLength(60);
      expect(names()[0]).toBe(person(9));
      expect(at('path-wait')).toBeNull();
      expect(at('path-counts-wait')).toBeNull();
      expect(host.querySelectorAll('[data-testid=path-line]')).toHaveLength(60);
      expect(host.querySelector('.bento-sr-rank')).not.toBeNull();
   });

   it('shows the same as the list and the dots read apart', async () => {
      const seen = () => host.innerHTML;
      await show();
      await pageCall().answer({ data: whole(crowd(40)), error: null });
      const together = seen();
      await act(async () => root.unmount());
      root = createRoot(host);
      forgetStuckPeople();
      dotsInList = false;
      calls = [];
      await show();
      await listBack(crowd(40));
      await allDots();
      expect(seen()).toBe(together);
   });

   it('somebody came without dots: only theirs are asked for, and the list is there meanwhile', async () => {
      await show();
      await pageCall().answer({
         data: whole(crowd(20)).map((f) => (f.user_id === id(3) || f.user_id === id(4) ? { ...f, path: undefined } : f)),
         error: null
      });
      expect(names()).toHaveLength(20);
      expect(dotCalls().map((c) => c.ids)).toEqual([[id(3), id(4)]]);
      expect(host.querySelectorAll('[data-testid=path-wait]')).toHaveLength(2);
      await allDots();
      expect(at('path-wait')).toBeNull();
      expect(names()[0]).toBe(person(9));
   });

   it('after an update to one person only their dots are read again', async () => {
      const first = loadStuckAll();
      await vi.waitFor(() => expect(pageCall()).toBeDefined());
      await pageCall().answer({ data: whole(crowd(20)), error: null });
      const all = await first;
      expect(all.on && all.waiting.size).toBe(0);
      await sendUpdate(id(3), 'papers', 'Hi!');
      const again = loadStuckAll();
      await vi.waitFor(() => expect(dotCalls()).toHaveLength(1));
      expect(dotCalls()[0].ids).toEqual([id(3)]);
      const update = { at: new Date(STUCK_NOW).toISOString(), by: 'Rosa', ways: ['Messenger'] };
      await dotCalls()[0].answer({ data: factsOf([id(3)]).map((f) => ({ ...f, update })), error: null });
      const now = await again;
      expect(now.on && now.paths[id(3)].update).toEqual(update);
      expect(now.on && Object.keys(now.paths)).toHaveLength(20);
      expect(open('admin_stuck_page')).toHaveLength(1);
   });

   it('it fails: the page says so, it does not try the older way on top of it', async () => {
      await show();
      await pageCall().answer({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
      expect(calls).toHaveLength(1);
      expect(names()).toEqual([]);
      expect(host.querySelector('[role=alert]')).not.toBeNull();
   });
});

describe('Stuck people: the last answer is there at once, then the new one', () => {
   const savedCall = (n = 0) => open('admin_stuck_saved')[n];
   const newCall = (n = 0) => open('admin_stuck_now')[n];
   const savedBack = (facts: StuckFacts[], age_s = 40 * 60, n = 0) =>
      savedCall(n).answer({ data: { age_s, people: whole(facts) }, error: null });
   const newBack = (facts: StuckFacts[], n = 0) => newCall(n).answer({ data: { age_s: 0, people: whole(facts) }, error: null });
   const note = () => at('head-note')?.textContent;
   const leave = async () => {
      await act(async () => root.unmount());
      root = createRoot(host);
   };
   beforeEach(() => {
      keepsLast = true;
      dotsInList = true;
   });

   it('shows the last one whole, and says how old it is and that the newest is on its way', async () => {
      await show();
      expect(calls.map((c) => c.fn).sort()).toEqual(['admin_stuck_now', 'admin_stuck_saved']);
      await savedBack(crowd(70));
      expect(at('stuck-loading')).toBeNull();
      expect(names()).toHaveLength(60);
      expect(names()[0]).toBe(person(9));
      expect(host.querySelectorAll('[data-testid=path-line]')).toHaveLength(60);
      expect(chip('All')).toBe('All70');
      expect(note()).toBe('From 40 min ago. The newest is on its way.');
      expect(host.textContent).not.toContain('Updated');
      // Then the new one, by itself.
      await newBack(crowd(69));
      expect(chip('All')).toBe('All69');
      expect(note()).toBeUndefined();
      expect(host.textContent).toContain('Updated');
      expect(calls).toHaveLength(2);
   });

   it('the new one is here first: the last one never takes its place', async () => {
      await show();
      await newBack(crowd(5));
      await savedBack(crowd(70));
      expect(chip('All')).toBe('All5');
      expect(note()).toBeUndefined();
   });

   it.each([
      ['there is none', { data: null, error: null }],
      ['it cannot be read', { data: null, error: new Error('no') }],
      ['it is empty', { data: { age_s: 5, people: [] }, error: null }]
   ])('%s: the page waits for the new one as before, and never says "nobody"', async (_label, answer) => {
      await show();
      await savedCall().answer(answer);
      expect(at('stuck-loading')).not.toBeNull();
      expect(host.textContent).not.toContain('Nobody got stuck');
      await newBack(crowd(5));
      expect(names()).toHaveLength(5);
   });

   it('the new one fails: the last one stays, with its age, and the page says that it may be old', async () => {
      await show();
      await savedBack(crowd(5));
      await newCall().answer({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
      expect(names()).toHaveLength(5);
      expect(note()).toBe('From 40 min ago');
      expect(host.querySelector('[role=alert]')?.textContent).toContain('Couldn’t refresh, so this may be old.');
   });

   it('Refresh asks for one that is worked out now, and never for the last one', async () => {
      await show();
      expect(newCall().args.p_fresh).toBe(false);
      await newBack(crowd(5));
      await tap('Refresh');
      expect(newCall(1).args.p_fresh).toBe(true);
      expect(open('admin_stuck_saved')).toHaveLength(1);
      expect(names()).toHaveLength(5);
   });

   it('after a decision here: one that is worked out after it; later an answer of a moment ago is good enough again', async () => {
      await show();
      await newBack(crowd(5));
      await leave();
      forgetStuckPeople();
      await show();
      expect(newCall(1).args.p_fresh).toBe(true);
      // The database reads who was decided on again for its last answer, so that one may be shown meanwhile.
      await savedBack(crowd(4), 120, 1);
      expect(names()).toHaveLength(4);
      expect(note()).toBe('From 2 min ago. The newest is on its way.');
      await newBack(crowd(4), 1);
      await leave();
      vi.setSystemTime(STUCK_NOW + 5 * 60_000);
      await show();
      expect(newCall(2).args.p_fresh).toBe(false);
   });

   it('after an update to somebody too', async () => {
      const first = loadStuckAll();
      await newBack(crowd(5));
      await first;
      await sendUpdate(id(3), 'papers', 'Hi!');
      void loadStuckPeople(false, 0);
      expect(newCall(1).args.p_fresh).toBe(true);
   });

   it('only this page gets the last answer: not the menu, not another page that borrows the list', async () => {
      await show();
      await savedBack(crowd(5));
      let borrowed = false;
      void loadStuckPeople().then(() => (borrowed = true));
      void loadStandings([id(1)]);
      await act(async () => undefined);
      expect(borrowed).toBe(false);
      expect(open('admin_people_standing').map((c) => c.ids)).toEqual([[id(1)]]);
      await newBack(crowd(5));
      expect(borrowed).toBe(true);
      expect(open('admin_stuck_now')).toHaveLength(1);
   });

   it('back on the page while the new one still loads: the last one is there, nothing is asked again', async () => {
      await show();
      await savedBack(crowd(5));
      await leave();
      await show();
      expect(names()).toHaveLength(5);
      expect(calls).toHaveLength(2);
      await newBack(crowd(6));
      expect(names()).toHaveLength(6);
   });

   it('a link to somebody who is only in the new one: they open then, and nobody says that they are not stuck', async () => {
      await show(`/admin/stuck?person=${id(66)}`);
      await savedBack(crowd(5));
      expect(host.textContent).not.toContain('not stuck right now');
      expect(host.querySelector('[data-open]')).toBeNull();
      await newBack(crowd(70));
      expect(host.querySelector('[data-open]')?.textContent).toContain(person(66));
   });

   it('somebody who reads a person keeps them under their finger when the new one comes', async () => {
      const moved = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      // Rows of 100 pixels, one under the other.
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
         const top = [...document.querySelectorAll('[data-testid=stuck-row]')].indexOf(this) * 100;
         return { top, bottom: top + 100 } as DOMRect;
      });
      await show();
      await savedBack(crowd(30));
      await tap(person(9));
      expect(names().indexOf(person(9))).toBe(0);
      // One more who is closer to a loan and waits longer: 9 is the second now.
      const closer = {
         ...whole(crowd(1, 19))[0],
         user_id: id(219),
         username: 'new',
         name: 'Person 219',
         since: new Date(STUCK_NOW - 160 * 3600_000).toISOString()
      };
      await newCall().answer({ data: { age_s: 0, people: [closer, ...whole(crowd(30))] }, error: null });
      expect(names().indexOf(person(9))).toBe(1);
      expect(host.querySelector('[data-open]')?.textContent).toContain(person(9));
      expect(moved).toHaveBeenLastCalledWith(0, 100);
   });

   it('nobody touched the page yet: it just shows the new one', async () => {
      const moved = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
      await show();
      await savedBack(crowd(30));
      await newBack(crowd(31));
      expect(moved).not.toHaveBeenCalled();
   });
});

describe('What the page may say before the dots are here', () => {
   const all = new Set(STUCK_FIXTURES.map((f) => f.user_id));
   it('who is on the list and each list’s count never depend on the dots', () => {
      const without = stuckRows(STUCK_FIXTURES, STUCK_NOW, {}, all);
      const withDots = stuckRows(STUCK_FIXTURES, STUCK_NOW, STUCK_PATHS);
      expect(without.map((r) => r.userId)).toEqual(withDots.map((r) => r.userId));
      expect(tabCounts(without)).toEqual(tabCounts(withDots));
      const parts = (rows: typeof without) =>
         stuckView(rows, { tab: 'all', sort: 'longest' }).groups.map((g) => [g.key, g.rows.map((r) => r.userId)]);
      expect(parts(without)).toEqual(parts(withDots));
   });

   it('a row that waits has the sentence about what is missing, and no buttons that count it', () => {
      const faye = STUCK_FIXTURES.filter((f) => f.user_id === 'u-faye').map((f) => ({ ...f, missing: 'Missing from them: the bill.' }));
      const [waits] = stuckRows(faye, STUCK_NOW, {}, all);
      expect(waits).toMatchObject({ wait: true, items: [], path: null, update: null });
      expect(waits.gaps).toContain('Missing from them: the bill.');
      const [here] = stuckRows(faye, STUCK_NOW, STUCK_PATHS);
      expect(here.wait).toBe(false);
      expect(here.items.length).toBeGreaterThan(0);
      expect(here.gaps).not.toContain('Missing from them: the bill.');
   });
});

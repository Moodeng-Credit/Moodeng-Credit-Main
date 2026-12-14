// The stored scorecard numbers (scorecardStore.ts): the row the browser saves, when a row is out of date, the Users
// tab sort, who "Update numbers" works through, and how a run treats the database (pauses, stop after 3 unread).
// Invented data only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type CellKey, type Scorecard, SCORECARD_RULES_VERSION } from '@/app/admin/scorecard/scorecardModel';
import {
   CELL_KEYS,
   type DueWhy,
   FILL_PAUSE_AFTER_UNREAD_MS,
   FILL_PAUSE_MS,
   fillQueue,
   isOutOfDate,
   listStoredScorecards,
   outOfDateWhy,
   readScorecardsDue,
   readStoredScorecards,
   runFill,
   saveScorecard,
   sortDirectory,
   STALE_AFTER_MS,
   type StoredScorecard,
   toStoredRow
} from '@/app/admin/scorecard/scorecardStore';

const db = vi.hoisted(() => ({
   pages: [] as Array<{ data: unknown[] | null; error: { message: string } | null }>,
   ranges: [] as Array<[number, number]>,
   upserts: [] as Array<{ table: string; row: unknown; opts: unknown }>,
   upsertResult: { error: null } as { error: { message: string } | null } | 'throw',
   rpcs: [] as string[]
}));

vi.mock('@/lib/supabase/client', () => {
   const from = (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'order', 'eq']) q[m] = () => q;
      q.range = (a: number, b: number) => {
         db.ranges.push([a, b]);
         return Promise.resolve(db.pages.shift() ?? { data: [], error: null });
      };
      q.upsert = (row: unknown, opts: unknown) => {
         db.upserts.push({ table, row, opts });
         if (db.upsertResult === 'throw') throw new Error('offline');
         return Promise.resolve(db.upsertResult);
      };
      return q;
   };
   const rpc = (name: string) => {
      db.rpcs.push(name);
      return from(`rpc:${name}`);
   };
   return { getSupabaseBrowserClient: () => ({ from, rpc }) };
});

beforeEach(() => {
   db.pages = [];
   db.ranges = [];
   db.upserts = [];
   db.upsertResult = { error: null };
   db.rpcs = [];
});

const NOW = Date.parse('2026-12-13T12:00:00.000Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

function fakeCard(scores: Partial<Record<CellKey, number | null>>, extra: Partial<Scorecard> = {}): Scorecard {
   const cells = CELL_KEYS.map((key) => ({ key, label: key, group: 'money' as const, score: scores[key] ?? null, fact: '' }));
   return {
      name: 'Test Borrower',
      line: '',
      verdict: 'careful',
      showVerdict: true,
      weakMusts: [],
      musts: cells.slice(0, 3),
      groups: [],
      cells,
      seen: { n: cells.filter((c) => c.score != null).length, m: cells.length },
      axes: [],
      last5: [],
      ...extra
   };
}

function stored(id: string, numbers: Partial<Record<CellKey, number | null>>, over: Partial<StoredScorecard> = {}): StoredScorecard {
   return {
      ...toStoredRow(id, fakeCard(numbers)),
      computed_at: hoursAgo(1),
      ...over
   };
}

const person = (id: string, user_role: string | null = 'borrower') => ({ id, user_role });

describe('toStoredRow', () => {
   it('keeps every number by key, nulls stay null, and counts what was seen', () => {
      const card = fakeCard({ gambling: 0, job: 60, call: 75, repays: 100 }, { weakMusts: ['Gambling'], verdict: 'stop' });
      const row = toStoredRow('u-1', card);
      expect(row.user_id).toBe('u-1');
      expect(row.gambling).toBe(0);
      expect(row.job).toBe(60);
      expect(row.call).toBe(75);
      expect(row.repays).toBe(100);
      expect(row.ambition).toBeNull();
      expect(row.income_proof).toBeNull();
      expect(row.fraud).toBeNull();
      expect(row.seen).toBe(4);
      expect(row.verdict).toBe('stop');
      expect(row.weak_musts).toEqual(['Gambling']);
      expect(row.rules_version).toBe(SCORECARD_RULES_VERSION);
      // Exactly the 11 numbers and the four extras: no text facts.
      expect(Object.keys(row).sort()).toEqual([...CELL_KEYS, 'user_id', 'seen', 'verdict', 'weak_musts', 'rules_version', 'income'].sort());
   });

   it('a card with no verdict and nothing seen', () => {
      const row = toStoredRow('u-2', fakeCard({}, { verdict: null }));
      expect(row.seen).toBe(0);
      expect(row.verdict).toBeNull();
      expect(row.weak_musts).toEqual([]);
      for (const k of CELL_KEYS) expect(row[k]).toBeNull();
   });
});

describe('isOutOfDate', () => {
   it('missing is out of date', () => {
      expect(isOutOfDate(undefined, NOW)).toBe(true);
      expect(outOfDateWhy(undefined, NOW)).toBe('missing');
   });
   it('made by older rules is out of date, however fresh', () => {
      const row = stored('u-1', { job: 50 }, { rules_version: SCORECARD_RULES_VERSION - 1, computed_at: hoursAgo(0.1) });
      expect(isOutOfDate(row, NOW)).toBe(true);
      expect(outOfDateWhy(row, NOW)).toBe('old_rules');
   });
   it('the backstop is 30 days: 2 days old is fine, 29 days fine, 31 days out of date', () => {
      expect(STALE_AFTER_MS).toBe(30 * 24 * 3_600_000);
      expect(isOutOfDate(stored('u-1', {}, { computed_at: hoursAgo(25) }), NOW)).toBe(false);
      expect(isOutOfDate(stored('u-1', {}, { computed_at: hoursAgo(48) }), NOW)).toBe(false);
      expect(isOutOfDate(stored('u-1', {}, { computed_at: hoursAgo(29 * 24) }), NOW)).toBe(false);
      expect(isOutOfDate(stored('u-1', {}, { computed_at: hoursAgo(31 * 24) }), NOW)).toBe(true);
      expect(outOfDateWhy(stored('u-1', {}, { computed_at: hoursAgo(31 * 24) }), NOW)).toBe('old');
   });
   it('listed as due by the database (any reason) = changed, after missing and old rules, before old', () => {
      const fresh = stored('u-1', {}, { computed_at: hoursAgo(1) });
      for (const why of ['changed', 'loan_due', 'call_time'] as DueWhy[]) expect(outOfDateWhy(fresh, NOW, why)).toBe('changed');
      expect(outOfDateWhy(undefined, NOW, 'changed')).toBe('missing');
      expect(outOfDateWhy({ ...fresh, rules_version: SCORECARD_RULES_VERSION - 1 }, NOW, 'changed')).toBe('old_rules');
      expect(outOfDateWhy(stored('u-1', {}, { computed_at: hoursAgo(31 * 24) }), NOW, 'loan_due')).toBe('changed');
      expect(outOfDateWhy(fresh, NOW, null)).toBeNull();
      expect(outOfDateWhy(fresh, NOW, undefined)).toBeNull();
   });
   it('an unreadable time counts as out of date', () => {
      expect(isOutOfDate(stored('u-1', {}, { computed_at: 'not a time' }), NOW)).toBe(true);
   });
});

describe('sortDirectory', () => {
   const users = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => person(id));
   // a 40, b no row, c 80, d no gambling number, e 40 (ties a), f 0 (a real zero)
   const rows = new Map<string, StoredScorecard>([
      ['a', stored('a', { gambling: 40 })],
      ['c', stored('c', { gambling: 80 })],
      ['d', stored('d', { gambling: null, job: 90 })],
      ['e', stored('e', { gambling: 40 })],
      ['f', stored('f', { gambling: 0 })]
   ]);
   const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id).join('');

   it('newest first returns the list untouched', () => {
      expect(sortDirectory(users, rows, 'newest', 'high')).toBe(users);
      expect(sortDirectory(users, rows, 'newest', 'low')).toBe(users);
   });
   it('highest first: numbers high to low, ties keep order, no number last in original order', () => {
      expect(ids(sortDirectory(users, rows, 'gambling', 'high'))).toBe('caefbd');
   });
   it('lowest first: a stored 0 is a real 0 (first), no number still last in original order', () => {
      expect(ids(sortDirectory(users, rows, 'gambling', 'low'))).toBe('faecbd');
   });
   it('sorting by a number most people lack puts them all last, in order', () => {
      expect(ids(sortDirectory(users, rows, 'job', 'low'))).toBe('dabcef');
      expect(ids(sortDirectory(users, rows, 'job', 'high'))).toBe('dabcef');
   });
   it('does not change the list it was given', () => {
      const copy = users.slice();
      sortDirectory(users, rows, 'gambling', 'low');
      expect(users).toEqual(copy);
   });
});

describe('fillQueue', () => {
   it('borrowers only, out of date only: missing first in list order, then oldest worked out first', () => {
      const users = [
         person('fresh'),
         person('old31d'),
         person('lender', 'lender'),
         person('missing1'),
         person('oldrules'),
         person('norole', null),
         person('old40d'),
         person('missing2')
      ];
      const rows = new Map<string, StoredScorecard>([
         ['fresh', stored('fresh', {}, { computed_at: hoursAgo(2) })],
         ['old31d', stored('old31d', {}, { computed_at: hoursAgo(31 * 24) })],
         ['oldrules', stored('oldrules', {}, { computed_at: hoursAgo(1), rules_version: SCORECARD_RULES_VERSION + 1 })],
         ['old40d', stored('old40d', {}, { computed_at: hoursAgo(40 * 24) })]
      ]);
      expect(fillQueue(users, rows, NOW).map((u) => u.id)).toEqual(['missing1', 'missing2', 'old40d', 'old31d', 'oldrules']);
   });
   it('with the due list: due people queued, a 2-day-old not-due person NOT queued, 31 days old queued', () => {
      const users = [person('due'), person('quiet2d'), person('old31d'), person('missing'), person('lenderdue', 'lender')];
      const rows = new Map<string, StoredScorecard>([
         ['due', stored('due', {}, { computed_at: hoursAgo(3) })],
         ['quiet2d', stored('quiet2d', {}, { computed_at: hoursAgo(48) })],
         ['old31d', stored('old31d', {}, { computed_at: hoursAgo(31 * 24) })],
         ['lenderdue', stored('lenderdue', {}, { computed_at: hoursAgo(3) })]
      ]);
      const due = new Map<string, DueWhy>([
         ['due', 'loan_due'],
         ['lenderdue', 'changed']
      ]);
      expect(fillQueue(users, rows, NOW, due).map((u) => u.id)).toEqual(['missing', 'old31d', 'due']);
   });
   it('due list could not be read: only missing, older rules and over 30 days (never everyone)', () => {
      const users = [person('quiet2d'), person('quiet20d'), person('old31d'), person('missing'), person('oldrules')];
      const rows = new Map<string, StoredScorecard>([
         ['quiet2d', stored('quiet2d', {}, { computed_at: hoursAgo(48) })],
         ['quiet20d', stored('quiet20d', {}, { computed_at: hoursAgo(20 * 24) })],
         ['old31d', stored('old31d', {}, { computed_at: hoursAgo(31 * 24) })],
         ['oldrules', stored('oldrules', {}, { computed_at: hoursAgo(1), rules_version: SCORECARD_RULES_VERSION - 1 })]
      ]);
      expect(fillQueue(users, rows, NOW, null).map((u) => u.id)).toEqual(['missing', 'old31d', 'oldrules']);
   });
   it('nothing to do when everyone is fresh', () => {
      const rows = new Map([['a', stored('a', {})]]);
      expect(fillQueue([person('a')], rows, NOW)).toEqual([]);
   });
});

describe('saving and reading', () => {
   it('saves one upsert on user_id', async () => {
      await expect(saveScorecard('u-1', fakeCard({ gambling: 100 }))).resolves.toBe(true);
      expect(db.upserts).toHaveLength(1);
      expect(db.upserts[0].table).toBe('borrower_scorecards');
      expect(db.upserts[0].opts).toEqual({ onConflict: 'user_id' });
      expect((db.upserts[0].row as { gambling: number }).gambling).toBe(100);
   });
   it('a failed save returns false and never throws', async () => {
      db.upsertResult = { error: { message: 'permission denied' } };
      await expect(saveScorecard('u-1', fakeCard({}))).resolves.toBe(false);
      db.upsertResult = 'throw';
      await expect(saveScorecard('u-1', fakeCard({}))).resolves.toBe(false);
   });
   it('reads 1000 rows at a time until a short page', async () => {
      const page = (n: number, start: number) => ({
         data: Array.from({ length: n }, (_, i) => stored(`u-${start + i}`, {})),
         error: null
      });
      db.pages = [page(1000, 0), page(1000, 1000), page(3, 2000)];
      const rows = await listStoredScorecards();
      expect(rows.size).toBe(2003);
      expect(db.ranges).toEqual([
         [0, 999],
         [1000, 1999],
         [2000, 2999]
      ]);
   });
   it('a failed read: null from readStoredScorecards, an empty map from listStoredScorecards', async () => {
      db.pages = [{ data: null, error: { message: 'relation does not exist' } }];
      await expect(readStoredScorecards()).resolves.toBeNull();
      db.pages = [{ data: null, error: { message: 'relation does not exist' } }];
      const rows = await listStoredScorecards();
      expect(rows.size).toBe(0);
   });
});

describe('readScorecardsDue', () => {
   it('reads public.admin_scorecards_due 1000 at a time into person → reason; odd rows are skipped', async () => {
      db.pages = [
         {
            data: [
               { user_id: 'a', why: 'changed' },
               { user_id: 'b', why: 'loan_due' },
               { user_id: 'c', why: 'call_time' },
               { user_id: 'd', why: 'something new' },
               { user_id: 5, why: 'changed' }
            ],
            error: null
         }
      ];
      const due = await readScorecardsDue();
      expect(db.rpcs).toEqual(['admin_scorecards_due']);
      expect(db.ranges).toEqual([[0, 999]]);
      expect([...(due ?? new Map())]).toEqual([
         ['a', 'changed'],
         ['b', 'loan_due'],
         ['c', 'call_time']
      ]);
   });
   it('pages past 1000', async () => {
      const page = (n: number, start: number) => ({
         data: Array.from({ length: n }, (_, i) => ({ user_id: `u-${start + i}`, why: 'changed' })),
         error: null
      });
      db.pages = [page(1000, 0), page(2, 1000)];
      expect((await readScorecardsDue())?.size).toBe(1002);
   });
   it('a failed read is null (then the button falls back to missing / old rules / 30 days)', async () => {
      db.pages = [{ data: null, error: { message: 'function does not exist' } }];
      await expect(readScorecardsDue()).resolves.toBeNull();
   });
});

describe('runFill (Update numbers: one person at a time, pauses, stops when the database is busy)', () => {
   type Step = 'ok' | 'unread';
   /** A run over `steps` (one per person). Records every call with the fake time it happened at. */
   function setup(steps: Step[], opts: { saveFails?: boolean } = {}) {
      const log: string[] = [];
      const start = Date.now();
      const t = () => Date.now() - start;
      const saved: string[] = [];
      const compute = vi.fn(async (id: string) => {
         log.push(`${t()} compute ${id}`);
         const i = Number(id.slice(1));
         return steps[i] === 'ok' ? { card: fakeCard({ job: 60 }), complete: true } : { card: null, complete: false };
      });
      const save = vi.fn(async (id: string) => {
         log.push(`${t()} save ${id}`);
         return !opts.saveFails;
      });
      const controller = new AbortController();
      const queue = steps.map((_, i) => `p${i}`);
      const progress: number[] = [];
      const result = runFill(queue, controller.signal, {
         compute,
         save,
         onProgress: (at) => progress.push(at),
         onSaved: (id) => saved.push(id)
      });
      return { log, saved, compute, save, controller, result, progress };
   }

   beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
   });
   afterEach(() => {
      vi.useRealTimers();
   });

   it('pauses 1 second between people (none before the first or after the last)', async () => {
      const run = setup(['ok', 'ok', 'ok']);
      await vi.advanceTimersByTimeAsync(0);
      expect(run.compute).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(FILL_PAUSE_MS - 1);
      expect(run.compute).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(run.compute).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(FILL_PAUSE_MS);
      await expect(run.result).resolves.toEqual({ end: 'done', total: 3, worked: 3, unread: 0 });
      expect(run.log).toEqual(['0 compute p0', '0 save p0', '1000 compute p1', '1000 save p1', '2000 compute p2', '2000 save p2']);
      expect(run.saved).toEqual(['p0', 'p1', 'p2']);
      expect(run.progress).toEqual([1, 2, 3]);
   });

   it('waits 5 seconds after a person who could not be read', async () => {
      const run = setup(['unread', 'ok', 'ok']);
      await vi.advanceTimersByTimeAsync(FILL_PAUSE_AFTER_UNREAD_MS - 1);
      expect(run.compute).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(run.compute).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(FILL_PAUSE_MS);
      await expect(run.result).resolves.toEqual({ end: 'done', total: 3, worked: 2, unread: 1 });
      expect(run.log.filter((l) => l.includes('compute'))).toEqual(['0 compute p0', '5000 compute p1', '6000 compute p2']);
   });

   it('three people in a row not read: stops at once as busy; the rest are never tried', async () => {
      const run = setup(['ok', 'unread', 'unread', 'unread', 'ok', 'ok']);
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(run.result).resolves.toEqual({ end: 'busy', total: 6, worked: 1, unread: 3 });
      expect(run.compute.mock.calls.map((c) => c[0])).toEqual(['p0', 'p1', 'p2', 'p3']);
      expect(run.saved).toEqual(['p0']);
      expect(run.log.filter((l) => l.includes('compute'))).toEqual([
         '0 compute p0',
         '1000 compute p1',
         '6000 compute p2',
         '11000 compute p3'
      ]);
   });

   it('two not read, then one read: the count starts again and the run goes on', async () => {
      const run = setup(['unread', 'unread', 'ok', 'unread', 'unread', 'ok']);
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(run.result).resolves.toEqual({ end: 'done', total: 6, worked: 2, unread: 4 });
      expect(run.saved).toEqual(['p2', 'p5']);
   });

   it('Stop during a pause ends the run at once, without waiting out the pause', async () => {
      const run = setup(['unread', 'ok', 'ok']);
      await vi.advanceTimersByTimeAsync(100);
      expect(run.compute).toHaveBeenCalledTimes(1);
      run.controller.abort();
      // No time passes: the 5-second pause is cut short.
      await vi.advanceTimersByTimeAsync(0);
      await expect(run.result).resolves.toEqual({ end: 'stopped', total: 3, worked: 0, unread: 1 });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(run.compute).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
   });

   it('Stop while a person is being worked out: that person is still saved, nobody after', async () => {
      let release = () => undefined as void;
      const held = new Promise<void>((ok) => {
         release = ok;
      });
      const saved: string[] = [];
      const controller = new AbortController();
      const result = runFill(['p0', 'p1'], controller.signal, {
         compute: async () => {
            await held;
            return { card: fakeCard({ job: 60 }), complete: true };
         },
         save: async () => true,
         onSaved: (id) => saved.push(id)
      });
      await vi.advanceTimersByTimeAsync(0);
      controller.abort();
      release();
      await vi.advanceTimersByTimeAsync(0);
      await expect(result).resolves.toEqual({ end: 'stopped', total: 2, worked: 1, unread: 0 });
      expect(saved).toEqual(['p0']);
   });

   it('a failed save stops the run', async () => {
      const run = setup(['ok', 'ok'], { saveFails: true });
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(run.result).resolves.toEqual({ end: 'save_failed', total: 2, worked: 0, unread: 0 });
      expect(run.compute).toHaveBeenCalledTimes(1);
   });

   it('the last person not read still ends as done (fewer than 3 in a row)', async () => {
      const run = setup(['ok', 'unread']);
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(run.result).resolves.toEqual({ end: 'done', total: 2, worked: 1, unread: 1 });
   });
});

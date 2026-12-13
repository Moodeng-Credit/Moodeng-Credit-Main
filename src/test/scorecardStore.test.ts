// The stored scorecard numbers (scorecardStore.ts): the row the browser saves, when a row is out of date, the Users
// tab sort, and who "Update numbers" works through. Invented data only.
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type CellKey, SCORECARD_RULES_VERSION, type Scorecard } from '@/app/admin/scorecard/scorecardModel';
import {
   CELL_KEYS,
   fillQueue,
   isOutOfDate,
   listStoredScorecards,
   outOfDateWhy,
   readStoredScorecards,
   saveScorecard,
   sortDirectory,
   type StoredScorecard,
   toStoredRow
} from '@/app/admin/scorecard/scorecardStore';

const db = vi.hoisted(() => ({
   pages: [] as Array<{ data: unknown[] | null; error: { message: string } | null }>,
   ranges: [] as Array<[number, number]>,
   upserts: [] as Array<{ table: string; row: unknown; opts: unknown }>,
   upsertResult: { error: null } as { error: { message: string } | null } | 'throw'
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
   return { getSupabaseBrowserClient: () => ({ from }) };
});

beforeEach(() => {
   db.pages = [];
   db.ranges = [];
   db.upserts = [];
   db.upsertResult = { error: null };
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
      expect(Object.keys(row).sort()).toEqual([...CELL_KEYS, 'user_id', 'seen', 'verdict', 'weak_musts', 'rules_version'].sort());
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
   it('23 hours old is fine, 25 hours old is out of date', () => {
      expect(isOutOfDate(stored('u-1', {}, { computed_at: hoursAgo(23) }), NOW)).toBe(false);
      expect(isOutOfDate(stored('u-1', {}, { computed_at: hoursAgo(25) }), NOW)).toBe(true);
      expect(outOfDateWhy(stored('u-1', {}, { computed_at: hoursAgo(25) }), NOW)).toBe('old');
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
         person('old30'),
         person('lender', 'lender'),
         person('missing1'),
         person('oldrules'),
         person('norole', null),
         person('old48'),
         person('missing2')
      ];
      const rows = new Map<string, StoredScorecard>([
         ['fresh', stored('fresh', {}, { computed_at: hoursAgo(2) })],
         ['old30', stored('old30', {}, { computed_at: hoursAgo(30) })],
         ['oldrules', stored('oldrules', {}, { computed_at: hoursAgo(1), rules_version: SCORECARD_RULES_VERSION + 1 })],
         ['old48', stored('old48', {}, { computed_at: hoursAgo(48) })]
      ]);
      expect(fillQueue(users, rows, NOW).map((u) => u.id)).toEqual(['missing1', 'missing2', 'old48', 'old30', 'oldrules']);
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

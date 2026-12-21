// The "Call sheet" button on a person's page knows no call time. It must open the sheet that was saved, never an empty
// one, and saving must change that same sheet. Made-up people.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
   sheets: [] as Array<Record<string, unknown>>,
   sheetError: null as { message: string } | null
}));

/** Just enough of the client: eq / is / order / limit on the made-up sheets, and update or insert of one. */
const client = vi.hoisted(() => {
   const query = (table: string) => {
      let rows: Array<Record<string, unknown>> = table === 'call_screenings' ? [...db.sheets] : [];
      let write: 'update' | 'insert' | null = null;
      let values: Record<string, unknown> = {};
      const result = () => {
         if (table === 'users') return { data: { id: 'maria', display_name: 'Maria Santos', profession: 'Baker' }, error: null };
         if (table === 'loans') return { data: [], error: null };
         if (db.sheetError) return { data: null, error: db.sheetError };
         if (write === 'update') rows.forEach((r) => Object.assign(r, values));
         if (write === 'insert') {
            rows = [{ id: `new-${db.sheets.length}`, ...values }];
            db.sheets.push(rows[0]);
         }
         return { data: rows[0] ?? null, error: null };
      };
      const q = {
         select: () => q,
         eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === undefined || r[k] === v)), q),
         is: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), q),
         order: (k: string, o: { ascending: boolean }) => (
            rows.sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (o.ascending ? 1 : -1)),
            q
         ),
         limit: () => q,
         update: (v: Record<string, unknown>) => ((write = 'update'), (values = v), q),
         insert: (v: Record<string, unknown>) => ((write = 'insert'), (values = v), q),
         maybeSingle: () => Promise.resolve(result()),
         single: () => Promise.resolve(result()),
         then: (done: (r: unknown) => unknown) => Promise.resolve(result()).then(done)
      };
      return q;
   };
   return { from: query, auth: { getUser: () => Promise.resolve({ data: { user: { id: 'host' } } }) } };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => client }));

const { loadCallSheet, saveCallScreening } = await import('@/app/admin/callSheetData');

const FIRST = '2026-03-02T10:00:00+00:00';
const SECOND = '2026-05-04T10:00:00+00:00';
const sheet = (over: Row): Row => ({
   user_id: 'maria',
   answers: { role: 'Baker' },
   notes: null,
   red_flags: null,
   score: null,
   updated_at: over.created_at,
   ...over
});

beforeEach(() => {
   db.sheetError = null;
   db.sheets = [
      sheet({ id: 'a', call_starts_at: FIRST, created_at: '2026-03-02T10:05:00Z', notes: 'Sells bread with her sister', score: 3 }),
      // Somebody else's, newer than all of hers.
      sheet({ id: 'z', user_id: 'liza', call_starts_at: SECOND, created_at: '2026-06-01T10:05:00Z', notes: 'Not hers' })
   ];
});

describe('the call sheet opened without a call time', () => {
   it('opens the sheet that was saved, with its notes and the call it was for', async () => {
      const { screening } = await loadCallSheet('maria', null);
      expect(screening).toMatchObject({ id: 'a', notes: 'Sells bread with her sister', score: 3, callStartsAt: FIRST });
   });

   it('opens the newest one when they had two calls', async () => {
      db.sheets.push(sheet({ id: 'b', call_starts_at: SECOND, created_at: '2026-05-04T10:05:00Z', notes: 'Second call' }));
      expect((await loadCallSheet('maria', null)).screening.id).toBe('b');
   });

   it('saves into that same sheet, never a second one', async () => {
      const { screening } = await loadCallSheet('maria', null);
      await saveCallScreening({
         id: screening.id,
         userId: 'maria',
         callStartsAt: null,
         answers: screening.answers,
         notes: `${screening.notes}. Called back.`,
         redFlags: '',
         score: 3
      });
      expect(db.sheets.filter((s) => s.user_id === 'maria')).toHaveLength(1);
      expect(db.sheets[0]).toMatchObject({ id: 'a', call_starts_at: FIRST, notes: 'Sells bread with her sister. Called back.' });
   });

   it('is empty only when nothing was ever saved', async () => {
      db.sheets = db.sheets.filter((s) => s.user_id !== 'maria');
      expect((await loadCallSheet('maria', null)).screening).toMatchObject({ id: null, notes: '', callStartsAt: null });
   });
});

describe('the call sheet of one call', () => {
   it('a new call still starts with an empty sheet', async () => {
      expect((await loadCallSheet('maria', SECOND)).screening.id).toBeNull();
      expect((await loadCallSheet('maria', FIRST)).screening.id).toBe('a');
   });

   it('a read that failed is an error, never an empty sheet', async () => {
      db.sheetError = { message: 'timeout' };
      await expect(loadCallSheet('maria', FIRST)).rejects.toMatchObject({ message: 'timeout' });
   });
});

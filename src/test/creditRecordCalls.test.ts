import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchMyRecord, fetchSharedRecord, turnSharingOff, turnSharingOn } from '@/lib/creditRecord';

// Credit record: what the app does with each answer from the database, and above all in the days between
// "the app is live" and "the migration is applied", when the record's functions do not exist yet. That state
// must look exactly like the switch being off: no card, the neutral line on /r/CODE, nothing tried again.

type Reply = { data: unknown; error: { code?: string; message?: string } | null; status?: number };
const supa = vi.hoisted(() => ({ configured: true, reply: { data: null, error: null } as Reply, rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: supa.rpc }),
   isSupabaseBrowserConfigured: () => supa.configured
}));

const NOT_THERE: Reply = {
   data: null,
   error: { code: 'PGRST202', message: 'Could not find the function public.credit_record_by_code(p_code) in the schema cache' },
   status: 404
};
const PAGE = {
   name: 'Kristine D.',
   first_name: 'Kristine',
   id_verified: true,
   payslip_checked: false,
   job: null,
   shared_on: '2026-12-20',
   code: '7KQ2-M4XD',
   as_of: '2026-12-20',
   loans_repaid: 1,
   on_time: 1,
   late: 0,
   not_paid: 0,
   open_now: 0,
   overdue_now: 0,
   late_days: [],
   overdue_days: [],
   building_since: '2026-12',
   stamps: [{ kind: 'on_time', day: '2026-12-15' }]
};

beforeEach(() => {
   supa.configured = true;
   supa.reply = { data: null, error: null };
   supa.rpc.mockReset();
   supa.rpc.mockImplementation(async () => supa.reply);
});

describe('the shared page read', () => {
   it('asks the one function, with the tidied code and nothing else', async () => {
      supa.reply = { data: PAGE, error: null, status: 200 };
      const page = await fetchSharedRecord('7kq2m4xd');
      expect(supa.rpc).toHaveBeenCalledTimes(1);
      expect(supa.rpc).toHaveBeenCalledWith('credit_record_by_code', { p_code: '7KQ2-M4XD' });
      expect(page?.name).toBe('Kristine D.');
   });

   it('does not ask at all for something that cannot be a code', async () => {
      expect(await fetchSharedRecord('nope')).toBeNull();
      expect(await fetchSharedRecord(undefined)).toBeNull();
      expect(supa.rpc).not.toHaveBeenCalled();
   });

   it('unknown, turned off or switch off: the neutral line', async () => {
      supa.reply = { data: null, error: null, status: 200 };
      expect(await fetchSharedRecord('7KQ2-M4XD')).toBeNull();
   });

   it('a database without the functions yet: the neutral line too, not "try again"', async () => {
      supa.reply = NOT_THERE;
      expect(await fetchSharedRecord('7KQ2-M4XD')).toBeNull();
      supa.reply = { data: null, error: { message: 'Not Found' }, status: 404 };
      expect(await fetchSharedRecord('7KQ2-M4XD')).toBeNull();
   });

   it('a read that really failed says so, so the page offers "Try again"', async () => {
      supa.reply = { data: null, error: { message: 'Failed to fetch' }, status: 0 };
      await expect(fetchSharedRecord('7KQ2-M4XD')).rejects.toThrow();
      supa.reply = { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' }, status: 500 };
      await expect(fetchSharedRecord('7KQ2-M4XD')).rejects.toThrow();
   });
});

describe('her own record read', () => {
   it('a database without the functions yet: no card, and it never throws (so it is not tried again)', async () => {
      supa.reply = { ...NOT_THERE };
      await expect(fetchMyRecord()).resolves.toBeNull();
      expect(supa.rpc).toHaveBeenCalledTimes(1);
   });

   it('any failed read: no card', async () => {
      supa.reply = { data: null, error: { message: 'Failed to fetch' }, status: 0 };
      await expect(fetchMyRecord()).resolves.toBeNull();
   });

   it('switch off: no card', async () => {
      supa.reply = { data: { on: false }, error: null };
      await expect(fetchMyRecord()).resolves.toBeNull();
   });

   it('no database configured (a preview build): asks nothing', async () => {
      supa.configured = false;
      await expect(fetchMyRecord()).resolves.toBeNull();
      expect(supa.rpc).not.toHaveBeenCalled();
   });
});

describe('turning sharing on and off', () => {
   const switches = { showFullName: false, showJob: true, job: 'va' as const };

   it('sends the consent version she read, and never a job while "Show my job" has none picked', async () => {
      supa.reply = {
         data: { ok: true, share: { code: '7KQ2-M4XD', show_full_name: false, show_job: true, job: 'va', created_on: '2026-12-20' } },
         error: null
      };
      const reply = await turnSharingOn(switches, '2026-12-20');
      expect(supa.rpc).toHaveBeenCalledWith('credit_record_share_on', {
         p_show_full_name: false,
         p_show_job: true,
         p_job: 'va',
         p_version: '2026-12-20'
      });
      expect(reply).toMatchObject({ ok: true, share: { code: '7KQ2-M4XD', showJob: true, job: 'va' } });
      await turnSharingOn({ showFullName: true, showJob: true, job: null }, '2026-12-20');
      expect(supa.rpc).toHaveBeenLastCalledWith('credit_record_share_on', {
         p_show_full_name: true,
         p_show_job: false,
         p_job: null,
         p_version: '2026-12-20'
      });
   });

   it('a refusal or a failed call is never read as "shared"', async () => {
      supa.reply = { data: { ok: false, reason: 'too_many' }, error: null };
      expect(await turnSharingOn(switches, '2026-12-20')).toEqual({ ok: false, reason: 'too_many' });
      supa.reply = NOT_THERE;
      expect(await turnSharingOn(switches, '2026-12-20')).toEqual({ ok: false, reason: 'failed' });
      supa.reply = { data: { ok: true }, error: null };
      expect(await turnSharingOn(switches, '2026-12-20')).toEqual({ ok: false, reason: 'failed' });
   });

   it('"turned off" only when the database says so', async () => {
      supa.reply = { data: { ok: true }, error: null };
      expect(await turnSharingOff()).toBe(true);
      supa.reply = { data: null, error: { message: 'Failed to fetch' } };
      expect(await turnSharingOff()).toBe(false);
      supa.reply = { data: { ok: false }, error: null };
      expect(await turnSharingOff()).toBe(false);
   });
});

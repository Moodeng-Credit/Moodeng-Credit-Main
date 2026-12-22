import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
   checkStaffCode,
   cleanStaffCode,
   companyLine,
   fetchMyAgency,
   joinCompany,
   leaveCompany,
   loanLine,
   type MyAgencyLoan,
   parseMyAgency,
   showStaffCode
} from '@/lib/agency/worker';
import { MY_AGENCY_SAMPLES } from '@/lib/agency/workerSample';

// The worker's "Pay from your pay" card: with the switch off nothing renders, her agreement goes out with the
// version of the words she read, and the card never says "comes out of your pay" for a loan she must pay herself.

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
const supa = vi.hoisted(() => ({ configured: true, reply: { data: null, error: null } as Reply, rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: supa.rpc }),
   isSupabaseBrowserConfigured: () => supa.configured
}));

beforeEach(() => {
   supa.configured = true;
   supa.reply = { data: null, error: null };
   supa.rpc.mockReset();
   supa.rpc.mockImplementation(async () => supa.reply);
});

const loan: MyAgencyLoan = {
   loanId: 'l1',
   state: 'listed',
   reason: null,
   payOn: '2027-01-15',
   moved: false,
   sent: false,
   amount: 16.5,
   dueOn: '2027-01-16'
};

describe('her state', () => {
   it('switch off, signed out, a failed read or no functions yet: nothing to show, nothing thrown', async () => {
      for (const raw of [null, {}, { on: false }, { on: true }, { on: true, state: 'new state', version: 'v' }])
         expect(parseMyAgency(raw)).toBeNull();
      supa.reply = { data: null, error: { code: 'PGRST202' } };
      expect(await fetchMyAgency()).toBeNull();
      supa.configured = false;
      supa.rpc.mockClear();
      expect(await fetchMyAgency()).toBeNull();
      expect(supa.rpc).not.toHaveBeenCalled();
   });

   it('reads the company, the pay days and each open loan', () => {
      const mine = parseMyAgency({
         on: true,
         state: 'confirmed',
         version: '2026-12-22',
         company: 'Northwind Support Co.',
         auto: false,
         payday_days: [15, 31],
         asked_on: '2026-12-20',
         consent: { agreed_at: '2026-12-20T01:00:00Z', wording: 'I agree…', withdrawn_at: null },
         loans: [
            {
               loan_id: 7,
               state: 'listed',
               reason: null,
               pay_on: '2027-01-15',
               planned_pay_on: '2027-01-15',
               moved: false,
               sent: false,
               amount: '16.5',
               due_on: '2027-01-16'
            },
            { loan_id: 8, state: 'unknown', amount: 5 }
         ]
      });
      expect(mine?.loans).toEqual([{ ...loan, loanId: '7' }]);
      expect(mine ? companyLine(mine) : '').toBe('Northwind Support Co. · paid on the 15th and the last day');
   });
});

describe('the words on her card', () => {
   it('"comes out of your pay" only for a loan on the company\'s list', () => {
      expect(loanLine(loan, 'Northwind')).toEqual({ text: '$16.50 comes out of your pay on 15 January.', warn: false });
      expect(loanLine({ ...loan, payOn: '2027-01-18', moved: true }, 'Northwind').text).toBe(
         '$16.50 comes out of your pay on 18 January. Your company moved pay day.'
      );
      expect(loanLine({ ...loan, state: 'not_taken' }, 'Northwind')).toEqual({
         text: 'Northwind could not take $16.50 from your pay. Pay it yourself by 16 Jan.',
         warn: true
      });
      expect(loanLine({ ...loan, state: 'self', payOn: null }, 'Northwind')).toEqual({
         text: "Pay $16.50 yourself by 16 Jan. It is not on your company's list.",
         warn: true
      });
      // A listed loan with no pay day to name is never promised.
      expect(loanLine({ ...loan, payOn: null }, 'Northwind').warn).toBe(true);
   });

   it('tidies the code she types', () => {
      expect(cleanStaffCode(' nw7k-4m2q ')).toBe('NW7K4M2Q');
      expect(cleanStaffCode('nw7k4m2q-extra')).toBe('NW7K4M2Q');
      expect(showStaffCode('NW7K4')).toBe('NW7K-4');
      expect(showStaffCode('NW7')).toBe('NW7');
   });

   it('every sample is a state the card can draw', () => {
      for (const sample of Object.values(MY_AGENCY_SAMPLES)) expect(sample.version).toBe('2026-12-22');
   });
});

describe('agreeing and turning it off', () => {
   it('shows the exact words for a code, and "I agree" sends the version she read', async () => {
      supa.reply = {
         data: { ok: true, company: 'Northwind Support Co.', auto: false, wording: 'I agree that…', version: '2026-12-22' },
         error: null
      };
      expect(await checkStaffCode('nw7k-4m2q')).toEqual({
         ok: true,
         company: 'Northwind Support Co.',
         auto: false,
         wording: 'I agree that…',
         version: '2026-12-22'
      });
      expect(supa.rpc).toHaveBeenLastCalledWith('agency_code_check', { p_code: 'NW7K4M2Q' });
      supa.reply = { data: { status: 'asked' }, error: null };
      expect(await joinCompany('nw7k-4m2q', '2026-12-22')).toEqual({ status: 'asked' });
      expect(supa.rpc).toHaveBeenLastCalledWith('agency_join', { p_code: 'NW7K4M2Q', p_version: '2026-12-22' });
   });

   it('a wrong code, the switch off, and words that changed are never an agreement', async () => {
      supa.reply = { data: { ok: false }, error: null };
      expect(await checkStaffCode('AAAAAAAA')).toEqual({ ok: false, off: false });
      supa.reply = { data: { ok: false, off: true }, error: null };
      expect(await checkStaffCode('AAAAAAAA')).toEqual({ ok: false, off: true });
      supa.reply = { data: { status: 'changed', wording: 'New words', version: '2027-01-01' }, error: null };
      expect(await joinCompany('NW7K4M2Q', '2026-12-22')).toEqual({ status: 'changed', wording: 'New words', version: '2027-01-01' });
      supa.reply = { data: { status: 'what' }, error: null };
      expect(await joinCompany('NW7K4M2Q', '2026-12-22')).toEqual({ status: 'off' });
      supa.reply = { data: null, error: { message: 'down' } };
      await expect(joinCompany('NW7K4M2Q', '2026-12-22')).rejects.toThrow();
   });

   it('turning it off says so only when the server did it', async () => {
      supa.reply = { data: { status: 'off' }, error: null };
      expect(await leaveCompany()).toBe(true);
      supa.reply = { data: { status: 'none' }, error: null };
      expect(await leaveCompany()).toBe(false);
      supa.reply = { data: null, error: { message: 'down' } };
      expect(await leaveCompany()).toBe(false);
   });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { saveTalk, sendContact } from '@/app/admin/collect/collectData';
import {
   agoWords,
   contactWords,
   facebookLink,
   promiseOf,
   promiseWords,
   readContacts,
   whatsappLink
} from '@/app/admin/collect/contactModel';
import type { BookRow } from '@/app/admin/collect/lateBook';
import type { CallRow } from '@/lib/callQueue';

const mocks = vi.hoisted(() => ({ log: vi.fn(), nudge: vi.fn(), connect: vi.fn(), mark: vi.fn() }));
vi.mock('@/app/admin/adminSupabase', () => ({ logAdminAction: mocks.log, nudgeBorrower: mocks.nudge, connectBorrower: mocks.connect }));
vi.mock('@/lib/callQueue', async (original) => ({ ...(await original<typeof import('@/lib/callQueue')>()), markCall: mocks.mark }));

const NOW = Date.parse('2027-01-20T02:00:00Z');
const row = { loanId: 'loan-1', userId: 'user-1' } as BookRow;
const call = { loan_id: 'loan-1', phone: '+639170000011', promised_on: '2027-01-18' } as CallRow;
const saved = (action: string, at: string, metadata: Record<string, unknown> = {}) => ({
   action,
   created_at: at,
   target_id: 'loan-1',
   target_user_id: 'user-1',
   actor_user_id: 'team-1',
   metadata
});
const names = new Map([['team-1', 'emma']]);

beforeEach(() => {
   vi.clearAllMocks();
   mocks.log.mockResolvedValue({});
   mocks.mark.mockResolvedValue('saved');
});

describe('last contact', () => {
   it('puts the newest first and says who did it', () => {
      const contacts = readContacts(
         [
            saved('repayment_nudge_sent', '2027-01-18T02:00:00Z'),
            saved('repayment_talked', '2027-01-19T23:00:00Z', { outcome: 'no_answer' }),
            saved('loan_extended', '2027-01-20T01:00:00Z')
         ],
         names
      );
      expect(contacts.map((contact) => contactWords(contact, NOW))).toEqual(['No answer 3 hours ago by emma', 'Nudged 2 days ago by emma']);
      expect(agoWords('2027-01-20T01:59:00Z', NOW)).toBe('just now');
   });

   it('goes by the last talk for the promise, else by the call list', () => {
      const promised = readContacts(
         [saved('repayment_talked', '2027-01-18T02:00:00Z', { outcome: 'will_pay', promised_on: '2027-01-22' })],
         names
      );
      const cannot = readContacts([saved('repayment_talked', '2027-01-19T02:00:00Z', { outcome: 'cant_pay' })], names);
      expect(promiseOf(promised, 'loan-1', call)).toBe('2027-01-22');
      expect(promiseOf([...cannot, ...promised], 'loan-1', call)).toBeNull();
      expect(promiseOf(promised, 'loan-2', undefined)).toBeNull();
      expect(promiseOf([], 'loan-1', call)).toBe('2027-01-18');
      expect(promiseWords('2027-01-22', '2027-01-20')).toBe('Promised Jan 22');
      expect(promiseWords('2027-01-18', '2027-01-20')).toBe('Promised Jan 18, not paid');
   });

   it('links to WhatsApp and Facebook only when there is something to open', () => {
      expect(whatsappLink('+63 917 000 0011')).toBe('https://wa.me/639170000011');
      expect(whatsappLink('12')).toBeNull();
      expect(facebookLink('Ana Made-Up', 'javascript:alert(1)')).toBe('https://www.facebook.com/search/people/?q=Ana%20Made-Up');
      expect(facebookLink(null, null)).toBeNull();
   });
});

describe('sending', () => {
   it('saves a message that went out, with the loan and the person', async () => {
      mocks.nudge.mockResolvedValue({ borrowerEmailSent: true, borrowerTelegramSent: false });
      expect(await sendContact(row, 'nudge')).toEqual({ channels: ['email'], saved: true });
      expect(mocks.connect).not.toHaveBeenCalled();
      expect(mocks.log).toHaveBeenCalledWith({
         action: 'repayment_nudge_sent',
         target_table: 'loans',
         target_id: 'loan-1',
         target_user_id: 'user-1',
         metadata: { channels: ['email'] }
      });
   });

   it('saves nothing when nothing went out', async () => {
      mocks.connect.mockResolvedValue({ borrowerEmailSent: false, borrowerTelegramSent: false });
      expect(await sendContact(row, 'checkIn')).toEqual({ channels: [], saved: true });
      expect(mocks.log).not.toHaveBeenCalled();
   });

   it('does not call a sent message failed when only the note of it failed', async () => {
      mocks.nudge.mockResolvedValue({ borrowerEmailSent: true, borrowerTelegramSent: true });
      mocks.log.mockRejectedValue(new Error('down'));
      expect(await sendContact(row, 'nudge')).toEqual({ channels: ['email', 'Telegram'], saved: false });
   });
});

describe('talked to them', () => {
   it('also marks the call list when the loan is on it', async () => {
      await saveTalk(row, { outcome: 'will_pay', promisedOn: '2027-01-22', note: ' after payday ' }, call);
      expect(mocks.mark).toHaveBeenCalledWith('loan-1', 'reached', '2027-01-22', ' after payday ');
      expect(mocks.log.mock.calls[0][0].metadata).toEqual({
         outcome: 'will_pay',
         promised_on: '2027-01-22',
         note: 'after payday',
         call_list: true
      });
   });

   it('leaves the call list alone when it cannot take it', async () => {
      await saveTalk(row, { outcome: 'cant_pay', promisedOn: null, note: '' }, call);
      await saveTalk(row, { outcome: 'wrong_number', promisedOn: null, note: '' }, { ...call, phone: null });
      await saveTalk(row, { outcome: 'no_answer', promisedOn: null, note: '' }, undefined);
      expect(mocks.mark).not.toHaveBeenCalled();
      expect(mocks.log).toHaveBeenCalledTimes(3);
   });

   it('says a loan is paid, and stops when the call list refuses', async () => {
      mocks.mark.mockResolvedValueOnce('closed');
      expect(await saveTalk(row, { outcome: 'no_answer', promisedOn: null, note: '' }, call)).toBe('closed');
      // What they said is kept all the same.
      expect(mocks.log).toHaveBeenCalledTimes(1);
      mocks.log.mockClear();
      mocks.mark.mockResolvedValueOnce('error');
      await expect(saveTalk(row, { outcome: 'no_answer', promisedOn: null, note: '' }, call)).rejects.toThrow('call list');
      await expect(saveTalk(row, { outcome: 'will_pay', promisedOn: null, note: '' }, undefined)).rejects.toThrow('Pick the day');
      expect(mocks.log).not.toHaveBeenCalled();
   });

   it('counts a call once when only our own note failed and it is saved again', async () => {
      const talk = { outcome: 'no_answer', promisedOn: null, note: 'rang out' } as const;
      mocks.log.mockRejectedValueOnce(new Error('down'));
      await expect(saveTalk(row, talk, call)).rejects.toThrow('Saved on the call list');
      expect(await saveTalk(row, talk, call)).toBe('saved');
      expect(mocks.mark).toHaveBeenCalledTimes(1);
      expect(mocks.log.mock.calls[1][0].metadata.call_list).toBe(true);
   });
});

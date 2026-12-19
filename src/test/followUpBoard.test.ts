import { describe, expect, it } from 'vitest';

import {
   FOLLOW_UP_SAMPLE,
   followUpMessage,
   type FollowUpRow,
   fundedAgo,
   leftInAll,
   NOT_ALLOWED,
   parseFollowUpBoard,
   rowFact,
   whatsAppLink
} from '@/lib/followUpBoard';

const row: FollowUpRow = {
   key: 'abc',
   first_name: 'Testa',
   full_name: 'Testa Sampleton',
   username: 'testa',
   facebook_name: null,
   facebook_url: null,
   whatsapp: '639170000001',
   whatsapp_verified: true,
   owed: 22,
   total_left: 22,
   loans: 1,
   due_date: '2026-12-17',
   days_late: 3,
   days_left: 2,
   funded_date: '2026-12-19',
   amount: 20
};

describe('parseFollowUpBoard', () => {
   it('returns not allowed for bad input', () => {
      for (const bad of [null, undefined, 'x', 42, [], [{ allowed: true }], {}]) {
         expect(parseFollowUpBoard(bad)).toEqual(NOT_ALLOWED);
      }
   });

   it('returns not allowed (and no lists) for allowed:false even if lists are sent', () => {
      expect(parseFollowUpBoard({ allowed: false, overdue: [row] })).toEqual(NOT_ALLOWED);
      expect(parseFollowUpBoard({ allowed: 'true', overdue: [row] })).toEqual(NOT_ALLOWED);
   });

   it('fills missing fields and lists with safe defaults', () => {
      const b = parseFollowUpBoard({ allowed: true, overdue: [{}, null, 'junk', { first_name: '  ', whatsapp: '12 34' }] });
      expect(b.allowed).toBe(true);
      expect(b.due_soon).toEqual([]);
      expect(b.new_funded).toEqual([]);
      expect(b.done).toBeNull();
      expect(b.overdue).toHaveLength(2);
      const [a, c] = b.overdue;
      expect(a.first_name).toBe('Friend');
      expect(a.key).toBeTruthy();
      expect(a.key).not.toBe(c.key);
      expect(a.whatsapp).toBeNull();
      expect(c.whatsapp).toBeNull();
      expect(a.owed).toBe(0);
      expect(a.loans).toBe(1);
      expect(a.days_late).toBe(1);
      expect(a.due_date).toBe('');
   });

   it('reads a full board, cleaning numbers and links', () => {
      const b = parseFollowUpBoard({
         allowed: true,
         overdue: [{ ...row, whatsapp: '+63 917 000 0001', owed: '22.00', facebook_url: 'javascript:alert(1)' }],
         due_soon: [{ ...row, key: 'k2', facebook_url: 'https://www.facebook.com/example' }],
         new_funded: [{ ...row, key: 'k3', amount: '20.00', due_date: 'not a date' }],
         done: { this_month: { on_time: 5, late: '2' }, last_month: { on_time: 8, late: 1 } }
      });
      expect(b.overdue[0].whatsapp).toBe('639170000001');
      expect(b.overdue[0].owed).toBe(22);
      expect(b.overdue[0].facebook_url).toBeNull();
      expect(b.due_soon[0].facebook_url).toBe('https://www.facebook.com/example');
      expect(b.new_funded[0].amount).toBe(20);
      expect(b.new_funded[0].due_date).toBe('');
      expect(b.done).toEqual({ this_month: { on_time: 5, late: 2 }, last_month: { on_time: 8, late: 1 } });
   });

   it('drops a half-sent done block', () => {
      expect(parseFollowUpBoard({ allowed: true, done: { this_month: { on_time: 1, late: 0 } } }).done).toBeNull();
   });
});

describe('whatsAppLink', () => {
   it('builds a wa.me link with the overdue message', () => {
      const link = whatsAppLink(row, 'overdue');
      expect(link).toMatch(/^https:\/\/wa\.me\/639170000001\?text=/);
      const text = decodeURIComponent(link!.split('?text=')[1]);
      expect(text).toBe(
         'Hi Testa, this is the Moodeng team. Your payment of $22.00 was due on Dec 17. Can you pay today? You can pay at moodeng.app'
      );
   });

   it('uses the due-soon and new messages', () => {
      expect(followUpMessage(row, 'soon')).toBe(
         'Hi Testa, this is the Moodeng team. A reminder: your payment of $22.00 is due on Dec 17. You can pay at moodeng.app'
      );
      expect(followUpMessage(row, 'new')).toBe(
         'Hi Testa, this is the Moodeng team. Your loan is ready in your Moodeng wallet. Do you need help to cash it out?'
      );
   });

   it('encodes names safely and returns null without a number', () => {
      const link = whatsAppLink({ ...row, first_name: 'Ana & Jo?' }, 'new')!;
      expect(link).not.toContain('&');
      expect(decodeURIComponent(link.split('?text=')[1])).toContain('Hi Ana & Jo?,');
      expect(whatsAppLink({ ...row, whatsapp: null }, 'overdue')).toBeNull();
      expect(whatsAppLink({ ...row, whatsapp: '1234' }, 'overdue')).toBeNull();
   });

   it('never mentions a limit or a raise', () => {
      for (const kind of ['overdue', 'soon', 'new'] as const) {
         expect(followUpMessage(row, kind)).not.toMatch(/limit|raise|increase/i);
      }
   });
});

describe('rowFact', () => {
   it('says the main fact in plain words', () => {
      expect(rowFact(row, 'overdue')).toBe('3 days late · $22.00');
      expect(rowFact({ ...row, days_late: 1 }, 'overdue')).toBe('1 day late · $22.00');
      expect(rowFact({ ...row, due_date: '2026-12-22' }, 'soon')).toBe('Due in 2 days (Dec 22) · $22.00');
      expect(rowFact({ ...row, days_left: 0 }, 'soon')).toMatch(/^Due today/);
      expect(rowFact(row, 'new')).toMatch(/^Funded .* · \$20\.00, not cashed out yet$/);
   });

   it('counts funded days', () => {
      const now = new Date(2026, 11, 20, 15, 0);
      expect(fundedAgo('2026-12-20', now)).toBe('today');
      expect(fundedAgo('2026-12-19', now)).toBe('1 day ago');
      expect(fundedAgo('2026-12-17', now)).toBe('3 days ago');
   });

   it('sample board has made-up people only, with unique keys', () => {
      const all = [...FOLLOW_UP_SAMPLE.overdue, ...FOLLOW_UP_SAMPLE.due_soon, ...FOLLOW_UP_SAMPLE.new_funded];
      expect(new Set(all.map((r) => r.key)).size).toBe(all.length);
      expect(all.every((r) => !r.whatsapp || r.whatsapp.startsWith('6391700000'))).toBe(true);
   });
});

describe('leftInAll', () => {
   it('shows the whole balance only when the payment due is one part of it', () => {
      const board = parseFollowUpBoard({
         allowed: true,
         due_soon: [
            {
               key: 'a',
               first_name: 'Two',
               whatsapp: '639170000009',
               whatsapp_verified: true,
               owed: 40,
               total_left: 84,
               due_date: '2026-12-26',
               days_left: 6
            },
            { key: 'b', first_name: 'One', owed: 17, total_left: 17, due_date: '2026-12-22', days_left: 2 },
            { key: 'c', first_name: 'Old', owed: 17, due_date: '2026-12-22', days_left: 2 }
         ]
      });
      expect(leftInAll(board.due_soon[0])).toBe('$84.00 left in all');
      expect(leftInAll(board.due_soon[1])).toBeNull();
      // A server that sends no total_left: the whole balance is taken as what is due.
      expect(board.due_soon[2].total_left).toBe(17);
      expect(leftInAll(board.due_soon[2])).toBeNull();
      expect(followUpMessage(board.due_soon[0], 'soon')).toContain('your payment of $40.00 is due on Dec 26');
   });
});

describe('a number nobody confirmed', () => {
   it('gets a message that says nothing about a loan or money', () => {
      const unconfirmed: FollowUpRow = { ...row, whatsapp_verified: false };
      for (const kind of ['overdue', 'soon', 'new'] as const) {
         const text = followUpMessage(unconfirmed, kind);
         expect(text).toBe('Hi Testa, this is the Moodeng team. Can we talk about your Moodeng account?');
         expect(text).not.toMatch(/\$|loan|pay|due/i);
      }
      // The parser only trusts an explicit true from the server.
      const board = parseFollowUpBoard({ allowed: true, overdue: [{ key: 'a', first_name: 'A', whatsapp: '639170000001' }] });
      expect(board.overdue[0].whatsapp_verified).toBe(false);
   });
});

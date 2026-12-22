import { describe, expect, it } from 'vitest';

import {
   addDays,
   applyLocalContact,
   applyLocalResult,
   applyLocalSignature,
   callLines,
   callLink,
   cardSection,
   contactLine,
   contractBlocks,
   doneCountsLine,
   extendChoices,
   extendDetails,
   FOLLOW_UP_SAMPLE,
   followUpMessage,
   followUpMessages,
   type FollowUpPayMonth,
   type FollowUpRow,
   fundedAgo,
   isEveningCallTime,
   leftInAll,
   mahjidLabel,
   manilaDay,
   markWrongNumber,
   NOT_ALLOWED,
   numberIsSafe,
   parseFollowUpBoard,
   parseFollowUpContract,
   payLines,
   prettyPhone,
   rowFact,
   rowParts,
   signedWhen,
   signErrorKind,
   signNameProblem,
   splitRows,
   summaryLines,
   tidyName,
   todayCounts,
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
   amount: 20,
   phone: '639170000001',
   last_contact_at: null,
   last_channel: null,
   last_result: null,
   last_promise_date: null,
   last_contact_id: null,
   contacts: 0,
   tries: 0,
   contacted_today: false,
   loans_repaid: 0,
   loans_repaid_late: 0,
   borrowed_date: '',
   borrowed_amount: 0,
   paid_so_far: 0,
   extensions: 0,
   my_last_note: null,
   my_last_note_at: null,
   wrong_number: false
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
      expect(b.done).toEqual({
         this_month: { on_time: 5, late: 2, contacted_on_time: 0, contacted_late: 0 },
         last_month: { on_time: 8, late: 1, contacted_on_time: 0, contacted_late: 0 }
      });
   });

   it('team_note: trimmed text, anything else null', () => {
      const b = parseFollowUpBoard({
         allowed: true,
         overdue: [
            { key: 'a', team_note: '  Refuses to pay.  ' },
            { key: 'b', team_note: '   ' },
            { key: 'c', team_note: 42 },
            { key: 'd' }
         ]
      });
      expect(b.overdue.map((r) => r.team_note)).toEqual(['Refuses to pay.', null, null, null]);
   });

   it('mahjid: every card says yes or no; an older server says nothing', () => {
      const rows = { overdue: [{ key: 'a' }, { key: 'b' }], due_soon: [{ key: 'c' }], new_funded: [{ key: 'd' }] };
      const b = parseFollowUpBoard({ allowed: true, ...rows, mahjid: ['a', 'd'] });
      expect([...b.overdue, ...b.due_soon, ...b.new_funded].map((r) => mahjidLabel(r.by_mahjid))).toEqual([
         'Referred by Mahjid',
         'Not from Mahjid',
         'Not from Mahjid',
         'Referred by Mahjid'
      ]);
      expect(mahjidLabel(parseFollowUpBoard({ allowed: true, ...rows }).overdue[0].by_mahjid)).toBeNull();
      expect(mahjidLabel(parseFollowUpBoard({ allowed: true, ...rows, mahjid: null }).overdue[0].by_mahjid)).toBeNull();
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
      expect(text).toBe('Hi Testa, this is the Moodeng team. Your payment of $22.00 was due on Dec 17. Can you pay today at moodeng.app?');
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

describe('rowParts', () => {
   it('overdue, soon and new: the amount, a short "when" for the pill, a small line', () => {
      expect(rowParts(row, 'overdue')).toEqual({ amount: '$22.00', when: '3 days late', sub: 'Was due Dec 17' });
      expect(rowParts({ ...row, days_late: 1 }, 'overdue').when).toBe('1 day late');
      expect(rowParts(row, 'soon')).toEqual({ amount: '$22.00', when: 'Due in 2 days', sub: 'Due Dec 17' });
      expect(rowParts({ ...row, days_left: 1 }, 'soon').when).toBe('Due tomorrow');
      expect(rowParts({ ...row, days_left: 0 }, 'soon').when).toBe('Due today');
      const fresh = rowParts(row, 'new');
      expect(fresh.amount).toBe('$20.00');
      expect(fresh.when).toMatch(/^Funded /);
      expect(fresh.sub).toBe('Not cashed out yet');
      expect(rowParts({ ...row, due_date: '' }, 'overdue').sub).toBeNull();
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

// 2026-12-20 12:00 in Manila (04:00 UTC).
const NOW = new Date('2026-12-20T04:00:00Z');
const contacted = (r: Partial<FollowUpRow>): FollowUpRow => ({
   ...row,
   last_contact_at: '2026-12-20T02:00:00Z',
   last_channel: 'call',
   last_contact_id: 7,
   contacts: 1,
   tries: 1,
   contacted_today: true,
   ...r
});

const payMonth = (m: Partial<FollowUpPayMonth>): FollowUpPayMonth => ({
   fixed: 40,
   per_loan_rate: 0.75,
   loans: 12,
   per_loan_total: 9,
   on_time_pct: 96,
   on_time_target: 95,
   bonus_rate: 15,
   bonus_on_track: true,
   bonus_counted: true,
   bonus: 15,
   backlog_pct: 10,
   backlog_recovered: 120,
   backlog_total: 12,
   total: 76,
   cap: 100,
   payable: 76,
   ...m
});

describe('parser: contacts, log, pay, viewing', () => {
   it('reads contact fields, the log and pay', () => {
      const b = parseFollowUpBoard({
         allowed: true,
         viewing: 'hana',
         overdue: [
            {
               ...row,
               phone: '+63 917 000 0001',
               last_contact_at: '2026-12-20T02:00:00+00:00',
               last_channel: 'call',
               last_result: 'will_pay',
               last_promise_date: '2026-12-24',
               last_contact_id: 12,
               contacts: '3',
               tries: 2,
               contacted_today: true
            }
         ],
         due_soon: [{ ...row, key: 'k2', last_channel: 'pigeon', last_result: 'maybe', last_contact_id: 'x', contacted_today: 'yes' }],
         log: [
            {
               id: 5,
               name: 'Ana',
               channel: 'whatsapp',
               list: 'soon',
               result: 'no_answer',
               note: ' hi ',
               created_at: '2026-12-19T10:00:00Z',
               repaid_after: true
            },
            { id: 'bad', channel: 'call', created_at: '2026-12-19T10:00:00Z' },
            { id: 6, channel: 'call', created_at: 'never' }
         ],
         pay: { enabled: true, this_month: { ...payMonth({}), on_time_pct: null, total: '76.004' }, last_month: payMonth({}) }
      });
      expect(b.viewing).toBe('hana');
      const o = b.overdue[0];
      expect(o.phone).toBe('639170000001');
      expect(o.last_channel).toBe('call');
      expect(o.last_result).toBe('will_pay');
      expect(o.last_promise_date).toBe('2026-12-24');
      expect(o.last_contact_id).toBe(12);
      expect(o.contacts).toBe(3);
      expect(o.tries).toBe(2);
      expect(o.contacted_today).toBe(true);
      const d = b.due_soon[0];
      expect([d.last_channel, d.last_result, d.last_contact_id, d.contacted_today]).toEqual([null, null, null, false]);
      expect(b.log).toEqual([
         {
            id: 5,
            name: 'Ana',
            channel: 'whatsapp',
            list: 'soon',
            result: 'no_answer',
            promise_date: null,
            note: 'hi',
            created_at: '2026-12-19T10:00:00Z',
            repaid_after: true
         }
      ]);
      expect(b.pay?.enabled).toBe(true);
      expect(b.pay?.this_month.on_time_pct).toBeNull();
      expect(b.pay?.this_month.total).toBe(76);
      expect(b.pay?.last_month.on_time_pct).toBe(96);
   });

   it('missing parts are safe', () => {
      const b = parseFollowUpBoard({ allowed: true, overdue: [{ key: 'a', first_name: 'A' }], pay: { enabled: true, this_month: {} } });
      expect(b.log).toEqual([]);
      expect(b.pay).toBeNull();
      expect(b.viewing).toBeNull();
      expect(b.overdue[0]).toMatchObject({ phone: null, last_contact_at: null, contacts: 0, tries: 0, contacted_today: false });
   });
});

describe('callLink', () => {
   it('dials +digits, or nothing without a number', () => {
      expect(callLink(row)).toBe('tel:+639170000001');
      expect(callLink({ phone: null, whatsapp: '63 917 000 0002' })).toBe('tel:+639170000002');
      expect(callLink({ phone: null, whatsapp: null })).toBeNull();
      expect(callLink({ phone: '1234', whatsapp: null })).toBeNull();
   });
});

describe('contactLine', () => {
   it('is empty when she never contacted them', () => {
      expect(contactLine(row, NOW)).toBeNull();
   });

   it('one try: how and when, then the result', () => {
      expect(contactLine(contacted({ last_result: 'will_pay', last_promise_date: '2026-12-24' }), NOW)?.text).toBe(
         'Called today · Will pay Dec 24'
      );
      expect(
         contactLine(
            contacted({
               last_channel: 'whatsapp',
               last_contact_at: '2026-12-18T02:00:00Z',
               last_result: 'no_answer',
               contacted_today: false
            }),
            NOW
         )?.text
      ).toBe('Messaged 2 days ago · No answer');
      // "Log a contact" may be a message sent another way: Contacted, not Called.
      expect(contactLine(contacted({ last_channel: 'logged' }), NOW)?.text).toBe('Contacted today');
   });

   it('no result yet: asks for it', () => {
      const l = contactLine(contacted({ last_contact_at: '2026-12-19T02:00:00Z', contacted_today: false }), NOW);
      expect(l).toEqual({ text: 'Called yesterday', warn: false, needsResult: true, canAddResult: true, hint: null });
      // After 7 days the server no longer takes a result: no "Add what happened".
      expect(contactLine(contacted({ last_contact_at: '2026-12-12T02:00:00Z', contacted_today: false }), NOW)?.canAddResult).toBe(false);
      expect(contactLine(contacted({ last_result: 'talked' }), NOW)?.needsResult).toBe(false);
   });

   it('counts tries from the second day', () => {
      expect(
         contactLine(
            contacted({ tries: 2, last_result: 'no_answer', last_contact_at: '2026-12-19T02:00:00Z', contacted_today: false }),
            NOW
         )?.text
      ).toBe('Tried 2 times · last: no answer (yesterday)');
      // The month in a promise day keeps its capital letter.
      expect(
         contactLine(
            contacted({
               tries: 2,
               last_result: 'will_pay',
               last_promise_date: '2026-12-24',
               last_contact_at: '2026-12-19T02:00:00Z',
               contacted_today: false
            }),
            NOW
         )?.text
      ).toBe('Tried 2 times · last: will pay Dec 24 (yesterday)');
   });

   it('3+ days of no answer: a hint, with Facebook only when there is one', () => {
      // The server counts the days with no answer; her tries (messages too) do not decide.
      const base = contacted({ tries: 5, last_result: 'no_answer', stuck_days: 3 });
      expect(contactLine(base, NOW)?.hint).toBe('No answer on 3 days.');
      expect(contactLine({ ...base, facebook_name: 'Testa S' }, NOW)?.hint).toBe('No answer on 3 days. Try a Facebook message.');
      expect(contactLine({ ...base, stuck_days: 0 }, NOW)?.hint).toBeNull();
      expect(contactLine({ ...base, last_result: 'talked' }, NOW)?.hint).toBeNull();
   });

   it('a promise day that passed', () => {
      const l = contactLine(contacted({ last_result: 'will_pay', last_promise_date: '2026-12-19', contacted_today: false }), NOW);
      expect(l).toEqual({ text: 'Said Dec 19, not paid yet', warn: true, needsResult: false, canAddResult: false, hint: null });
   });

   it('a wrong number: tell the team, and the message never names the loan', () => {
      const r = contacted({ last_result: 'wrong_number' });
      expect(contactLine(r, NOW)?.text).toBe('Wrong number: tell the team');
      expect(followUpMessage(r, 'overdue')).toBe('Hi Testa, this is the Moodeng team. Can we talk about your Moodeng account?');
   });
});

describe('card order', () => {
   it('not contacted today first, then waiting on a pay day, then done today; order kept', () => {
      const a = { ...row, key: 'a' };
      const b = contacted({ key: 'b' });
      const c = contacted({ key: 'c', last_result: 'will_pay', last_promise_date: '2026-12-20' });
      const d = { ...row, key: 'd' };
      const e = contacted({ key: 'e', contacted_today: false, last_result: 'will_pay', last_promise_date: '2026-12-25' });
      const f = contacted({ key: 'f', contacted_today: false, last_result: 'will_pay', last_promise_date: '2026-12-19' });
      const g = contacted({ key: 'g', last_result: 'no_answer' });
      const s = splitRows([a, b, c, d, e, f, g], NOW);
      expect(s.top.map((r) => r.key)).toEqual(['a', 'd']);
      expect(s.broken.map((r) => r.key)).toEqual(['f']);
      expect(s.waiting.map((r) => r.key)).toEqual(['c', 'e']);
      expect(s.done_today.map((r) => r.key)).toEqual(['b', 'g']);
      expect(cardSection(c, NOW)).toBe('waiting');
   });

   it('nobody could reach them: with the team, unless contacted today', () => {
      const off = { contacted_today: false, last_result: 'no_answer' as const };
      expect(cardSection(contacted({ ...off, stuck_days: 3 }), NOW)).toBe('team');
      expect(cardSection(contacted({ ...off, wrong_number: true }), NOW)).toBe('team');
      expect(cardSection(contacted({ stuck_days: 3, last_result: 'no_answer' }), NOW)).toBe('done_today');
      expect(cardSection(contacted(off), NOW)).toBe('top');
   });

   it('"Call again this evening": missed today, until 8 PM Manila, and gone after the second call', () => {
      const missed: FollowUpRow = {
         ...row,
         contacted_today: true,
         call_again: true,
         last_result: 'no_answer',
         last_promise_date: null,
         wrong_number: false
      };
      const at = (manila: string) => new Date(`2026-12-22T${manila}:00+08:00`);
      expect(cardSection(missed, at('10:30'))).toBe('evening');
      expect(cardSection(missed, at('17:30'))).toBe('evening');
      expect(cardSection(missed, at('20:00'))).toBe('done_today');
      expect(cardSection({ ...missed, call_again: false }, at('17:30'))).toBe('done_today');
      expect(cardSection({ ...missed, wrong_number: true }, at('17:30'))).toBe('done_today');
      expect(splitRows([missed], at('17:30')).evening).toHaveLength(1);
      expect([at('16:59'), at('17:00'), at('19:59'), at('20:00')].map((d) => isEveningCallTime(d))).toEqual([false, true, true, false]);
   });

   it('the server marks who to call again by row key', () => {
      const b = parseFollowUpBoard({ allowed: true, call_again: ['b'], overdue: [{ key: 'a' }, { key: 'b' }], due_soon: [{ key: 'b' }] });
      expect(b.overdue.map((r) => r.call_again === true)).toEqual([false, true]);
      expect(b.due_soon[0].call_again).toBe(true);
      expect(parseFollowUpBoard({ allowed: true, overdue: [{ key: 'a' }] }).overdue[0].call_again).toBeUndefined();
   });

   it('Manila days', () => {
      expect(manilaDay(new Date('2026-12-20T16:30:00Z'))).toBe('2026-12-21');
      expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
   });
});

describe('payLines', () => {
   it('this month, bonus on track, under the cap', () => {
      expect(payLines(payMonth({}))).toEqual({
         headline: 'This month so far: $76.00 of $100.00',
         lines: [
            'Fixed: $40.00',
            'Repaid after your contact: 12 × $0.75 = $9.00',
            'On-time bonus $15.00: on track (96%), added when the month ends',
            'Old overdue loans: 10% of $120.00 = $12.00'
         ]
      });
   });

   it('bonus missed, and no loans due yet', () => {
      expect(payLines(payMonth({ on_time_pct: 90.5, bonus_on_track: false, bonus: 0 })).lines[2]).toBe(
         'On-time bonus $15.00: not yet (90.5%, needs 95%)'
      );
      expect(payLines(payMonth({ on_time_pct: null, bonus_on_track: false, bonus: 0 })).lines[2]).toBe(
         'On-time bonus $15.00: no loans due yet'
      );
      expect(payLines(payMonth({ on_time_pct: 90.5, bonus_on_track: false }), true).lines[2]).toBe(
         'On-time bonus $15.00: missed (90.5%, needed 95%)'
      );
   });

   it('the cap bites', () => {
      const p = payLines(payMonth({ backlog_recovered: 650, backlog_total: 65, total: 129, payable: 100 }));
      expect(p.headline).toBe('This month so far: $100.00 of $100.00');
      expect(p.lines.at(-1)).toBe('Capped at $100.00');
   });

   it('last month, no cap, only the parts that are on', () => {
      const p = payLines(
         payMonth({ cap: 0, per_loan_rate: 0, per_loan_total: 0, bonus_rate: 0, backlog_pct: 0, total: 40, payable: 40 }),
         true
      );
      expect(p).toEqual({ headline: 'Last month: $40.00', lines: ['Fixed: $40.00'] });
   });

   it('all zero: no lines, and the counts line instead', () => {
      expect(payLines(payMonth({ fixed: 0, per_loan_rate: 0, bonus_rate: 0, backlog_pct: 0, cap: 0, total: 0, payable: 0 })).lines).toEqual(
         []
      );
      expect(doneCountsLine({ on_time: 14, late: 3, contacted_on_time: 10, contacted_late: 2 })).toBe(
         'Repaid after your contact this month: 12 (10 on time, 2 late)'
      );
   });
});

describe('sample mode', () => {
   it('has the states the reviewer needs, all made up', () => {
      const rows = [...FOLLOW_UP_SAMPLE.overdue, ...FOLLOW_UP_SAMPLE.due_soon, ...FOLLOW_UP_SAMPLE.new_funded];
      const now = new Date();
      expect(rows.some((r) => r.tries >= 3 && r.last_result === 'no_answer')).toBe(true);
      expect(rows.some((r) => cardSection(r, now) === 'done_today')).toBe(true);
      expect(rows.some((r) => cardSection(r, now) === 'waiting')).toBe(true);
      expect(rows.some((r) => contactLine(r, now)?.text.startsWith('Said '))).toBe(true);
      expect(rows.some((r) => r.last_result === 'wrong_number')).toBe(true);
      expect(FOLLOW_UP_SAMPLE.pay?.enabled).toBe(true);
      expect(FOLLOW_UP_SAMPLE.log.length).toBeGreaterThan(0);
   });

   it('a tap and a save change only the local board', () => {
      const after = applyLocalContact(FOLLOW_UP_SAMPLE, 's-o3', 'call', 'overdue', 501, NOW);
      const nemo = after.overdue.find((r) => r.key === 's-o3')!;
      expect(nemo).toMatchObject({ last_contact_id: 501, last_channel: 'call', tries: 1, contacted_today: true, last_result: null });
      expect(after.log[0]).toMatchObject({ id: 501, name: 'Nemo Nocontact', list: 'overdue' });
      const saved = applyLocalResult(after, 501, 'will_pay', '2026-12-24', ' soon ');
      expect(saved.overdue.find((r) => r.key === 's-o3')).toMatchObject({ last_result: 'will_pay', last_promise_date: '2026-12-24' });
      expect(saved.log[0]).toMatchObject({ result: 'will_pay', note: 'soon' });
      // A second tap the same day is the same try.
      expect(applyLocalContact(saved, 's-o3', 'whatsapp', 'overdue', 502, NOW).overdue.find((r) => r.key === 's-o3')!.tries).toBe(1);
      expect(FOLLOW_UP_SAMPLE.overdue.find((r) => r.key === 's-o3')!.last_contact_id).toBeNull();
   });
});

describe('followUpMessages', () => {
   const texts = (r: FollowUpRow, kind: 'overdue' | 'soon' | 'new') => followUpMessages(r, kind).map((m) => [m.label, m.text]);

   it('overdue: three ready messages, the first one is what WhatsApp sends', () => {
      expect(texts(row, 'overdue')).toEqual([
         ['Reminder', 'Hi Testa, this is the Moodeng team. Your payment of $22.00 was due on Dec 17. Can you pay today at moodeng.app?'],
         [
            'Ask what day',
            'Hi Testa, this is the Moodeng team. Your payment of $22.00 is late. Is everything okay? Tell me what day you can pay and I will note it.'
         ],
         [
            'Taglish',
            'Hi Testa, Moodeng team po ito. Due na po yung $22.00 ninyo noong Dec 17. Kailan po kayo makakabayad? Pwede po magbayad sa moodeng.app. Salamat po!'
         ]
      ]);
      expect(followUpMessage(row, 'overdue')).toBe(followUpMessages(row, 'overdue')[0].text);
   });

   it('soon: reminder kept as before, offer help says when', () => {
      const soon = { ...row, due_date: '2026-12-22', days_left: 2 };
      expect(texts(soon, 'soon')).toEqual([
         [
            'Reminder',
            'Hi Testa, this is the Moodeng team. A reminder: your payment of $22.00 is due on Dec 22. You can pay at moodeng.app'
         ],
         ['Offer help', 'Hi Testa, this is the Moodeng team. Your payment of $22.00 is due in 2 days. Do you need help with how to pay?'],
         [
            'Taglish',
            'Hi Testa, Moodeng team po ito. Paalala lang po: due po yung $22.00 ninyo sa Dec 22. Pwede po magbayad sa moodeng.app. Salamat po!'
         ]
      ]);
      expect(followUpMessages({ ...soon, days_left: 0 }, 'soon')[1].text).toContain('is due today.');
      expect(followUpMessages({ ...soon, days_left: 1 }, 'soon')[1].text).toContain('is due tomorrow.');
   });

   it('new: welcome kept as before', () => {
      expect(texts(row, 'new')).toEqual([
         ['Welcome', 'Hi Testa, this is the Moodeng team. Your loan is ready in your Moodeng wallet. Do you need help to cash it out?'],
         ['Offer help', 'Hi Testa, this is the Moodeng team. Your loan is in your Moodeng wallet. Do you need help to cash out?'],
         [
            'Taglish',
            'Hi Testa, Moodeng team po ito. Nasa Moodeng wallet na po yung loan ninyo. Kailangan niyo po ba ng tulong mag-cash out?'
         ]
      ]);
   });

   it('a number not confirmed, or found wrong: only the neutral hello, no amount, day, loan or payment', () => {
      const cases: FollowUpRow[] = [
         { ...row, whatsapp_verified: false },
         { ...row, last_result: 'wrong_number', last_contact_at: '2026-12-19T02:00:00Z' }
      ];
      for (const r of cases) {
         for (const kind of ['overdue', 'soon', 'new'] as const) {
            const all = followUpMessages(r, kind);
            expect(all).toEqual([
               { id: 'hello', label: 'Hello', text: 'Hi Testa, this is the Moodeng team. Can we talk about your Moodeng account?' }
            ]);
            for (const m of all) {
               expect(m.text).not.toContain('22.00');
               expect(m.text).not.toContain('Dec 17');
               expect(m.text).not.toMatch(/\$|loan|pay|due/i);
            }
            expect(callLines(r, kind)).toBeNull();
         }
      }
   });

   it('never mentions a limit or a raise', () => {
      for (const kind of ['overdue', 'soon', 'new'] as const) {
         for (const m of followUpMessages(row, kind)) expect(m.text).not.toMatch(/limit|raise|increase/i);
      }
   });
});

describe('a wrong number stays wrong', () => {
   // She marked the number wrong, then logged another contact: her latest result is empty again.
   const later: FollowUpRow = { ...row, wrong_number: true, last_result: null, last_contact_at: '2026-12-20T01:00:00Z', contacts: 2 };

   it('only the neutral hello, no call lines, after a later contact', () => {
      expect(numberIsSafe(later)).toBe(false);
      for (const kind of ['overdue', 'soon', 'new'] as const) {
         const all = followUpMessages(later, kind);
         expect(all.map((m) => m.id)).toEqual(['hello']);
         expect(all[0].text).not.toMatch(/\$|due|pay|loan/i);
         expect(callLines(later, kind)).toBeNull();
      }
      expect(followUpMessage(later, 'overdue')).not.toContain('$');
   });

   it('the card keeps saying "Wrong number: tell the team"', () => {
      expect(contactLine(later, new Date('2026-12-20T02:00:00Z'))?.text).toBe('Wrong number: tell the team');
   });

   it('the parser reads the mark; missing means not marked', () => {
      const b = parseFollowUpBoard({
         allowed: true,
         overdue: [
            { key: 'a', first_name: 'A', wrong_number: true },
            { key: 'b', first_name: 'B' }
         ]
      });
      expect(b.overdue.map((r) => r.wrong_number)).toEqual([true, false]);
   });

   it('saving "Wrong number" marks the card at once (sample and live)', () => {
      const withContact = applyLocalContact(FOLLOW_UP_SAMPLE, FOLLOW_UP_SAMPLE.overdue[1].key, 'call', 'overdue', 777);
      const saved = applyLocalResult(withContact, 777, 'wrong_number', null, null);
      expect(saved.overdue.find((r) => r.key === FOLLOW_UP_SAMPLE.overdue[1].key)?.wrong_number).toBe(true);
      const live = markWrongNumber(FOLLOW_UP_SAMPLE, FOLLOW_UP_SAMPLE.due_soon[0].key);
      const marked = live.due_soon[0];
      expect(marked.wrong_number).toBe(true);
      expect(followUpMessages(marked, 'soon').map((m) => m.id)).toEqual(['hello']);
      expect(live.overdue.every((r, i) => r === FOLLOW_UP_SAMPLE.overdue[i])).toBe(true);
   });
});

describe('callLines', () => {
   it('what to say on a call, per tab', () => {
      expect(callLines(row, 'overdue')).toEqual([
         'Hi, am I talking to Testa? This is the Moodeng team.',
         'Your payment of $22.00 was due on Dec 17.',
         'What day can you pay?'
      ]);
      expect(callLines({ ...row, days_left: 1 }, 'soon')).toEqual([
         'Hi, am I talking to Testa? This is the Moodeng team.',
         'Your payment of $22.00 is due tomorrow.',
         'What day can you pay?'
      ]);
      expect(callLines(row, 'new')).toEqual([
         'Hi, am I talking to Testa? This is the Moodeng team.',
         'Your loan is in your Moodeng wallet. Do you need help to cash out?'
      ]);
   });
});

describe('summaryLines', () => {
   it('a first loan', () => {
      expect(summaryLines(row, 'overdue')).toEqual(['First loan']);
   });

   it('repaid loans before: singular, plural, late', () => {
      expect(summaryLines({ ...row, loans_repaid: 1 }, 'overdue')).toEqual(['Repaid 1 loan before']);
      expect(summaryLines({ ...row, loans_repaid: 3, loans_repaid_late: 1 }, 'overdue')).toEqual(['Repaid 3 loans before, 1 late']);
   });

   it('borrowed, paid so far, due day moved (borrowed skipped on New)', () => {
      const r = { ...row, loans_repaid: 2, borrowed_date: '2026-12-05', borrowed_amount: 15, paid_so_far: 5, extensions: 1 };
      expect(summaryLines(r, 'overdue')).toEqual([
         'Repaid 2 loans before · Borrowed $15.00 on Dec 5 · Paid $5.00 so far · Due day moved once'
      ]);
      expect(summaryLines({ ...r, extensions: 2 }, 'soon')[0]).toContain('Due day moved 2 times');
      expect(summaryLines(r, 'new')[0]).not.toContain('Borrowed');
   });

   it('her note on a second line, cut at 120 characters', () => {
      const r = { ...row, my_last_note: 'Pay day is Friday', my_last_note_at: '2026-12-19T02:00:00Z' };
      expect(summaryLines(r, 'overdue')).toEqual(['First loan', 'Your note (Dec 19): Pay day is Friday']);
      const long = summaryLines({ ...r, my_last_note: 'x'.repeat(200) }, 'overdue')[1];
      expect(long).toBe(`Your note (Dec 19): ${'x'.repeat(120)}…`);
   });

   it('several open loans at once: no "First loan" and no single "Borrowed" amount', () => {
      const two = { ...row, loans: 2, borrowed_date: '2026-11-20', borrowed_amount: 10, paid_so_far: 5 };
      expect(summaryLines(two, 'overdue')).toEqual(['Paid $5.00 so far']);
      expect(summaryLines({ ...two, loans_repaid: 2 }, 'overdue')).toEqual(['Repaid 2 loans before · Paid $5.00 so far']);
      // Nothing to say: no empty line.
      expect(summaryLines({ ...two, paid_so_far: 0 }, 'overdue')).toEqual([]);
   });

   it('a long note is cut by whole characters, never through an emoji', () => {
      const note = `${'x'.repeat(119)}😀😀`;
      const line = summaryLines({ ...row, my_last_note: note, my_last_note_at: null }, 'overdue')[1];
      expect(line).toBe(`Your note: ${'x'.repeat(119)}😀…`);
   });

   it('the parser reads the summary fields', () => {
      const b = parseFollowUpBoard({
         allowed: true,
         overdue: [
            {
               key: 'a',
               first_name: 'A',
               loans_repaid: 3,
               loans_repaid_late: 1,
               borrowed_date: '2026-12-05',
               borrowed_amount: '15',
               paid_so_far: 5,
               extensions: 1,
               my_last_note: ' Pay day ',
               my_last_note_at: '2026-12-19T02:00:00Z'
            },
            { key: 'b', first_name: 'B' }
         ]
      });
      expect(b.overdue[0]).toMatchObject({
         loans_repaid: 3,
         loans_repaid_late: 1,
         borrowed_date: '2026-12-05',
         borrowed_amount: 15,
         paid_so_far: 5,
         extensions: 1,
         my_last_note: 'Pay day',
         my_last_note_at: '2026-12-19T02:00:00Z'
      });
      expect(b.overdue[1]).toMatchObject({ loans_repaid: 0, borrowed_date: '', paid_so_far: 0, extensions: 0, my_last_note: null });
   });
});

describe('prettyPhone', () => {
   it('groups a Philippine number, else +digits', () => {
      expect(prettyPhone('639170000011')).toBe('+63 917 000 0011');
      expect(prettyPhone('6281234567890')).toBe('+6281234567890');
      expect(prettyPhone('12345678')).toBe('+12345678');
   });
});

describe('contract', () => {
   const unsigned = {
      enabled: true,
      signed: false,
      version: 2,
      title: 'Agreement',
      body: '# Part A\n\nHello.',
      sha256: 'abc',
      company_signer: 'Sam Sample, Director'
   };

   it('no contract: off, junk or no text gives none, and the board is as before', () => {
      for (const bad of [
         null,
         undefined,
         'x',
         [],
         {},
         { enabled: false },
         { enabled: true, version: 1, body: '  ' },
         { enabled: true, body: 'x' }
      ]) {
         expect(parseFollowUpContract(bad)).toBeNull();
      }
      const b = parseFollowUpBoard({ allowed: true, contract: { enabled: false } });
      expect(b.contract).toBeNull();
      expect(b.contract_needed).toBe(false);
      expect(parseFollowUpBoard({ allowed: true }).contract_needed).toBe(false);
   });

   it('a waiting contract: needed, with the hash to sign', () => {
      const b = parseFollowUpBoard({ allowed: true, contract_needed: true, contract: unsigned });
      expect(b.contract_needed).toBe(true);
      expect(b.contract).toEqual({ ...unsigned, enabled: undefined, signed_name: null, signed_at: null });
      expect(b.overdue).toEqual([]);
   });

   it('needed stays needed when the server said so, even if the text did not parse or the flag is missing', () => {
      expect(parseFollowUpBoard({ allowed: true, contract_needed: true, contract: null }).contract_needed).toBe(true);
      expect(parseFollowUpBoard({ allowed: true, contract: unsigned }).contract_needed).toBe(true);
   });

   it('signed needs the name and the time; otherwise it still asks', () => {
      const signed = parseFollowUpContract({ ...unsigned, signed: true, signed_name: ' Hana Helper ', signed_at: '2026-12-20T10:24:00Z' })!;
      expect(signed.signed).toBe(true);
      expect(signed.signed_name).toBe('Hana Helper');
      expect(
         parseFollowUpBoard({
            allowed: true,
            contract: { ...unsigned, signed: true, signed_name: 'Hana Helper', signed_at: '2026-12-20T10:24:00Z' }
         }).contract_needed
      ).toBe(false);
      for (const half of [
         { signed: true },
         { signed: true, signed_name: 'Hana Helper' },
         { signed: true, signed_at: '2026-12-20T10:24:00Z' },
         { signed: 'true', signed_name: 'Hana Helper', signed_at: '2026-12-20T10:24:00Z' }
      ]) {
         expect(parseFollowUpContract({ ...unsigned, ...half })!.signed).toBe(false);
      }
   });

   it('an admin viewing a helper who has not signed is not asked to sign', () => {
      const b = parseFollowUpBoard({ allowed: true, viewing: 'hana', contract: unsigned });
      expect(b.contract_needed).toBe(false);
      expect(b.contract!.signed).toBe(false);
   });

   it('the name rule matches the server', () => {
      for (const ok of ['Hana Helper', "Ma. Niña O'Brien-Peñaflor Jr.", '  Hana   Maria  de la Cruz-Helper ', 'Li Na']) {
         expect(signNameProblem(ok)).toBeNull();
      }
      for (const bad of [
         '',
         '   ',
         'Hana',
         'H H',
         'a b c',
         'Hana 123',
         'Hana <b>',
         '-Hana Helper',
         'Hana Helper-',
         'Hana_Helper Cruz',
         'Hana Helper!',
         'Dr. J. P.',
         '.. --',
         'Hana Helper '.repeat(8)
      ]) {
         expect(signNameProblem(bad)).not.toBeNull();
      }
      expect(tidyName('  Hana   Maria  Helper ')).toBe('Hana Maria Helper');
   });

   it('reads the text into parts, sections, paragraphs and lists, and never as HTML', () => {
      expect(
         contractBlocks(
            'Intro line one\nstill the intro.\n\n# Part A\n## 1. Pay\n- one\n- two\n\n- three\nAfter <b>bold</b>\r\n\r\n#NotATitle'
         )
      ).toEqual([
         { kind: 'text', text: 'Intro line one still the intro.' },
         { kind: 'part', text: 'Part A' },
         { kind: 'section', text: '1. Pay' },
         { kind: 'list', items: ['one', 'two', 'three'] },
         { kind: 'text', text: 'After <b>bold</b>' },
         { kind: 'text', text: '#NotATitle' }
      ]);
      expect(contractBlocks('')).toEqual([]);
   });

   it('signing errors and the signed time (Philippine time)', () => {
      expect(signErrorKind({ code: 'P0002' })).toBe('changed');
      expect(signErrorKind({ code: '22023' })).toBe('name');
      expect(signErrorKind(new Error('offline'))).toBe('other');
      expect(signedWhen('2026-12-20T10:24:00Z')).toBe('20 Dec 2026, 6:24 PM');
      expect(signedWhen('2026-12-20T17:05:00Z')).toBe('21 Dec 2026, 1:05 AM');
      expect(signedWhen('junk')).toBe('');
   });

   it('sample: signing marks the contract signed with the tidied name', () => {
      const waiting = {
         ...FOLLOW_UP_SAMPLE,
         contract_needed: true,
         contract: { ...FOLLOW_UP_SAMPLE.contract!, signed: false, signed_name: null, signed_at: null }
      };
      const after = applyLocalSignature(waiting, ' Hana   Helper ', new Date('2026-12-20T10:24:00Z'));
      expect(after.contract_needed).toBe(false);
      expect(after.contract).toMatchObject({ signed: true, signed_name: 'Hana Helper', signed_at: '2026-12-20T10:24:00.000Z' });
      expect(applyLocalSignature({ ...FOLLOW_UP_SAMPLE, contract: null }, 'Hana Helper').contract).toBeNull();
   });
});

describe('paid extension on a card', () => {
   const raw = (over: Record<string, unknown> = {}, offer: Record<string, unknown> = {}) =>
      parseFollowUpBoard({
         allowed: true,
         due_soon: [
            {
               key: 'k',
               first_name: 'Sol',
               whatsapp: '639170000001',
               whatsapp_verified: true,
               owed: 16.5,
               due_date: '2026-12-24',
               days_left: 2,
               ...over
            }
         ],
         extend: {
            k: {
               due_on: '2026-12-24',
               week: { days: 7, fee: 1, new_due_on: '2026-12-31', owed_after: 17.5 },
               month: { days: 30, fee: 3, new_due_on: '2027-01-23', owed_after: 19.5 },
               ...offer
            }
         }
      }).due_soon[0];

   it('says what each choice costs, on the card, in the message and on a call', () => {
      const r = raw();
      expect(extendChoices(r)).toBe('1 week for $1 or 1 month for $3');
      expect(extendDetails(r)).toEqual(['1 week: +$1, pays $17.50 by Dec 31', '1 month: +$3, pays $19.50 by Jan 23']);
      expect(followUpMessages(r, 'soon').at(-1)?.text).toBe(
         'Hi Sol, this is the Moodeng team. If you can\'t pay by Dec 24, you can extend: 1 week for $1 or 1 month for $3. Open moodeng.app, find "Can\'t pay on time?" and tap "Extend my due date". Please do it by Dec 24.'
      );
      expect(callLines(r, 'soon')?.at(-1)).toBe("If they can't pay on time: You can extend in the app, 1 week for $1 or 1 month for $3.");
      // The main button still sends the plain reminder.
      expect(followUpMessage(r, 'soon')).not.toContain('extend');
   });

   it('only the week when the month is not offered', () => {
      expect(extendChoices(raw({}, { month: null }))).toBe('1 week for $1');
   });

   it('nothing when it would not match the card, or nothing is offered', () => {
      expect(extendChoices(raw({ loans: 2 }))).toBeNull();
      expect(extendChoices(raw({ due_date: '2026-12-25' }))).toBeNull();
      expect(extendChoices(raw({}, { week: null, month: null }))).toBeNull();
      expect(extendChoices(raw({}, { week: { fee: 'x' }, month: null }))).toBeNull();
      expect(followUpMessages(raw({ loans: 2 }), 'soon')).toHaveLength(3);
   });

   it('never told to a number that may not be theirs', () => {
      const r = raw({ whatsapp_verified: false });
      expect(followUpMessages(r, 'soon').map((m) => m.id)).toEqual(['hello']);
      expect(callLines(r, 'soon')).toBeNull();
   });
});

describe('todayCounts', () => {
   it('Soon: only people due within 3 days are left today; other lists count everyone', () => {
      const rows = [0, 3, 4, 9].map((d) => ({ ...row, key: `d${d}`, days_left: d }));
      expect(todayCounts(rows, 'soon', NOW)).toEqual({ left: 2, done: 0 });
      expect(todayCounts(rows, 'overdue', NOW)).toEqual({ left: 4, done: 0 });
   });
});

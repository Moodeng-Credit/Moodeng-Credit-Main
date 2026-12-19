import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
   CANT_PAY_LINE,
   callTodayText,
   chatReply,
   daysBetween,
   handleReminderAnswerTap,
   isNightShift,
   loadReminderAnswerPeople,
   ordinalDay,
   parseDoneCallback,
   postReminderAnswerCard,
   REMINDER_TAP_TITLES,
   reminderAnswerCard,
   type ReminderAnswerFacts,
   reminderAnswersMode,
   reminderAnswersOnFor,
   sendFromHour,
   tapAnswer
} from './reminderAnswers.ts';
import { sendPulseWhatsAppInbound, whatsappKind } from './whatsappContactLog.ts';
import { buildLoanNotificationEmail } from './loanNotifications.ts';
import { withCantPayLine } from './borrowerNotificationDelivery.ts';

const ID = '11111111-2222-3333-4444-555555555555';
// Made-up person.
const facts = (patch: Partial<ReminderAnswerFacts> = {}): ReminderAnswerFacts => ({
   id: ID,
   user_id: '99999999-2222-3333-4444-555555555555',
   loan_id: '88888888-2222-3333-4444-555555555555',
   answer: 'more_days',
   days: 5,
   reason: 'pay_late',
   source: 'app',
   name: 'Ana R.',
   owed: 60,
   due_on: '2026-12-22',
   today: '2026-12-20',
   awake: 'day',
   phone: '+639170000011',
   repaid_before: 1,
   ...patch
});

Deno.test('switch: anything unexpected is off; test = test accounts only', () => {
   assertEquals(reminderAnswersMode(' ON '), 'on');
   assertEquals(reminderAnswersMode('test'), 'test');
   assertEquals(reminderAnswersMode('true'), 'off');
   assertEquals(reminderAnswersMode(null), 'off');
   assert(reminderAnswersOnFor('on', false));
   assert(reminderAnswersOnFor('test', true));
   assert(!reminderAnswersOnFor('test', false));
   assert(!reminderAnswersOnFor('off', true));
});

Deno.test('taps: Messenger limits, exact words only', () => {
   for (const t of REMINDER_TAP_TITLES) assert(t.length <= 20, t);
   assertEquals(tapAnswer('I’ll pay on time'), 'will_pay');
   assertEquals(tapAnswer("i'll pay ON time "), 'will_pay');
   assertEquals(tapAnswer('I need more days'), 'more_days');
   assertEquals(tapAnswer('call me'), 'call');
   assertEquals(tapAnswer('please call me tomorrow'), null);
   assertEquals(tapAnswer(''), null);
});

Deno.test('chat replies: one line', () => {
   assertEquals(chatReply('will_pay', '2026-12-30', 0), 'Thanks. See you on the 30th.');
   assertEquals(chatReply('will_pay', '2026-12-22', 0), 'Thanks. See you on the 22nd.');
   assertEquals(chatReply('will_pay', '2026-12-11', 0), 'Thanks. See you on the 11th.');
   assertEquals(chatReply('will_pay', '2026-12-18', 2), 'Thanks. Pay here when you can: moodeng.app/repay');
   assertEquals(chatReply('more_days', null, 0), 'We got it. We answer today.');
   assertEquals(chatReply('call', null, 3), 'We call you today.');
   assertEquals(ordinalDay(1), '1st');
   assertEquals(ordinalDay(23), '23rd');
   assertEquals(ordinalDay(13), '13th');
});

Deno.test('team card: facts first, no surname, Done + admin link', () => {
   const card = reminderAnswerCard(facts());
   assertEquals(
      card.text,
      '🙋 Ana R. needs 5 more days · pay is late\n$60.00 · due Tue 22 Dec · in 2 days\nRepaid before: 1 loan · asked in the app\nThe due date has not moved.'
   );
   const [[done], [admin]] = card.keyboard;
   assert('callback_data' in done && done.callback_data.length <= 64);
   assertEquals(parseDoneCallback('callback_data' in done ? done.callback_data : ''), ID);
   assert('url' in admin && admin.url.includes('user=99999999'));
});

Deno.test('team card: a call, late, night shift, from Messenger', () => {
   const card = reminderAnswerCard(facts({ answer: 'call', days: null, reason: null, awake: 'night', due_on: '2026-12-17', source: 'messenger', repaid_before: 0 }));
   assertEquals(card.text, '📞 Ana R. wants a call · night shift · +639170000011\n$60.00 · due Thu 17 Dec · 3 days late\nRepaid before: 0 loans · tapped in Messenger');
   assertEquals(reminderAnswerCard(facts({ answer: 'call', phone: null })).text.split('\n')[0], '📞 Ana R. wants a call · no number on file');
   assertEquals(daysBetween('2026-12-20', '2026-12-20'), 0);
   assertEquals(parseDoneCallback('bk:' + ID), null);
});

Deno.test('team card post: to kyc_alert_chat_id; will_pay gets none; dry run only returns text', async () => {
   const sent: Array<[string, string]> = [];
   const svc = (answer: string, chat: string | null) => ({
      rpc: () => Promise.resolve({ data: facts({ answer: answer as ReminderAnswerFacts['answer'] }), error: null }),
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: chat ? { value: chat } : null }) }) }) })
   });
   const send = (chatId: string, text: string) => {
      sent.push([chatId, text]);
      return Promise.resolve();
   };
   assertEquals((await postReminderAnswerCard(svc('more_days', '-100'), ID, send)).ok, true);
   assertEquals(sent[0][0], '-100');
   assertEquals((await postReminderAnswerCard(svc('will_pay', '-100'), ID, send)).skipped, 'will_pay gets no card');
   assertEquals((await postReminderAnswerCard(svc('call', null), ID, send)).skipped, 'kyc_alert_chat_id is not set');
   assert((await postReminderAnswerCard(svc('call', '-100'), ID, send, true)).text?.startsWith('📞'));
   assertEquals((await postReminderAnswerCard(svc('call', '-100'), 'nope', send)).skipped, 'bad id');
   assertEquals(sent.length, 1);
});

Deno.test('chat tap: recorded and answered; off or no loan in the window falls through', async () => {
   const replies: string[] = [];
   const svc = (data: unknown) => ({ rpc: () => Promise.resolve({ data, error: null }) });
   const reply = (l: string) => {
      replies.push(l);
      return Promise.resolve();
   };
   assert(await handleReminderAnswerTap(svc({ status: 'saved', due_on: '2026-12-30', late_days: 0 }), 'u', 'I’ll pay on time', reply));
   assert(await handleReminderAnswerTap(svc({ status: 'already' }), 'u', 'I need more days', reply));
   assert(!(await handleReminderAnswerTap(svc({ status: 'off' }), 'u', 'Call me', reply)));
   assert(!(await handleReminderAnswerTap(svc({ status: 'closed' }), 'u', 'Call me', reply)));
   assert(!(await handleReminderAnswerTap(svc({ status: 'saved' }), 'u', 'hello', reply)));
   assert(!(await handleReminderAnswerTap({ rpc: () => Promise.resolve({ data: null, error: { message: 'x' } }) }, 'u', 'Call me', reply)));
   assertEquals(replies, ['Thanks. See you on the 30th.', 'We got it. We answer today.']);
});

Deno.test('night shift: only with the switch on, from 17:00', () => {
   assert(isNightShift({ awake: 'night' }, true));
   assert(!isNightShift({ awake: 'night' }, false));
   assert(!isNightShift({ awake: 'day' }, true));
   assert(!isNightShift(null, true));
   assertEquals(sendFromHour(7, false), 7);
   assertEquals(sendFromHour(7, true), 17);
});

Deno.test('who gets the answers: switch off reads nothing else; Indonesia never', async () => {
   const calls: string[] = [];
   const svc = (value: string) => ({
      from: (table: string) => {
         calls.push(table);
         return table === 'telegram_bot_settings'
            ? { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { value } }) }) }) }
            : {
                 select: () => ({
                    in: () =>
                       Promise.resolve({
                          data: [
                             { id: 'a', is_test: false, market: 'PH', reach: { awake: 'night' } },
                             { id: 'b', is_test: true, market: 'PH', reach: null },
                             { id: 'c', is_test: false, market: 'ID', reach: { awake: 'night' } }
                          ],
                          error: null
                       })
                 })
              };
      }
   });
   assertEquals((await loadReminderAnswerPeople(svc('off'), ['a'])).size, 0);
   assertEquals(calls, ['telegram_bot_settings']);
   const on = await loadReminderAnswerPeople(svc('on'), ['a', 'b', 'c']);
   assertEquals(on.get('a'), { on: true, night: true });
   assertEquals(on.get('b'), { on: true, night: false });
   assertEquals(on.has('c'), false);
   const test = await loadReminderAnswerPeople(svc('test'), ['a', 'b']);
   assertEquals([...test.keys()], ['b']);
   assertEquals((await loadReminderAnswerPeople({ from: () => { throw new Error('down'); } }, ['a'])).size, 0);
});

Deno.test('call list text', () => {
   assertEquals(callTodayText([]), null);
   assertEquals(
      callTodayText([
         { loan_id: 'l', user_id: 'u', name: 'Ben', owed: 30, days_late: 5, phone: '+639170000055', night: false },
         { loan_id: 'm', user_id: 'v', name: 'Cara S.', owed: '12.5', days_late: 1, phone: null, night: true }
      ]),
      '📞 Call today — 2 late, silent 3+ days\n• Ben · $30.00 · 5 days late · +639170000055\n• Cara S. · $12.50 · 1 day late · no number · night shift'
   );
});

Deno.test('closing line: email and push only when on; off is unchanged', () => {
   const recipient = { username: 'ana', email: 'ana@example.test' } as Parameters<typeof buildLoanNotificationEmail>[2];
   const aggregate = { count: 1, totalAmount: 60, dueLabel: 'today', nextDueDate: '2026-12-20T00:00:00Z' } as Parameters<typeof buildLoanNotificationEmail>[3];
   const off = buildLoanNotificationEmail('due_today', null, recipient, aggregate);
   const before = buildLoanNotificationEmail('due_today', null, recipient, aggregate, {});
   const on = buildLoanNotificationEmail('due_today', null, recipient, aggregate, { cantPayLine: true });
   assertEquals(off, before);
   assert(!off.text.includes('Can’t pay on time?'));
   assert(on.text.includes(CANT_PAY_LINE));
   assert(on.html.includes('moodeng.app/repay</a>'));
   const push = { type: 'due_today', title: 'Due today', body: 'Pay $60', url: 'https://moodeng.app/repay' } as Parameters<typeof withCantPayLine>[0];
   assertEquals(withCantPayLine(push, false), push);
   assertEquals(withCantPayLine(push, true).body, `Pay $60\n${CANT_PAY_LINE}`);
   assertEquals(withCantPayLine(push, true, 'fil').body, 'Pay $60\nHindi makakabayad sa oras? Sabihin sa amin: moodeng.app/repay');
});

Deno.test('WhatsApp: kinds, and SendPulse WhatsApp events (never the text)', () => {
   assertEquals(whatsappKind('text'), 'text');
   assertEquals(whatsappKind('button'), 'text');
   assertEquals(whatsappKind('image'), 'image');
   assertEquals(whatsappKind('voice'), 'audio');
   assertEquals(whatsappKind('sticker'), 'other');
   const rows = sendPulseWhatsAppInbound([
      { service: 'whatsapp', title: 'incoming_message', contact: { id: 'c1', phone: '639170000001' }, date: 1766200000000, info: { message: { channel_data: { message: { type: 'image' } } } } },
      { service: 'whatsapp', title: 'outgoing_message', contact: { id: 'c1' } },
      { service: 'messenger', title: 'incoming_message', contact: { id: 'm1' } },
      { service: 'whatsapp', title: 'incoming_message', contact: {} }
   ]);
   assertEquals(rows.length, 1);
   assertEquals(rows[0].contactId, 'c1');
   assertEquals(rows[0].kind, 'image');
   assertEquals(rows[0].at.getTime(), 1766200000000);
   assert(!('text' in rows[0]));
});

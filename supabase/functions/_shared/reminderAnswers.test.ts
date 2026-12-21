import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
   forgetReminderAnswerCard,
   CANT_PAY_LINE,
   callTodayText,
   clearSettingCache,
   chatReply,
   daysBetween,
   handleReminderAnswerTap,
   loadCallToday,
   isNightShift,
   loadReminderAnswerPeople,
   ordinalDay,
   parseDoneCallback,
   postReminderAnswerCard,
   readSettingCached,
   REMINDER_TAP_TITLES,
   reminderAnswerCard,
   type ReminderAnswerFacts,
   reminderAnswersMode,
   reminderAnswersOnFor,
   sendFromHour,
   SETTING_CACHE_MS,
   TAP_LIMIT_REPLY,
   tapAnswer
} from './reminderAnswers.ts';
import { logWhatsAppContact, sendPulseWhatsAppInbound, whatsappKind } from './whatsappContactLog.ts';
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

Deno.test('team card: a Messenger "I need more days" tap has no number of days', () => {
   const card = reminderAnswerCard(facts({ days: null, reason: null, source: 'messenger' }));
   assertEquals(card.text.split('\n')[0], "🙋 Ana R. needs more days (didn't say how many)");
   assert(!card.text.includes('more more'));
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

// A fake service client: telegram_bot_settings rows from `settings`, every rpc logged and answered with `data`.
const fakeSvc = (settings: Record<string, string | null>, data: unknown = null, rpcError: unknown = null) => {
   const rpcs: string[] = [];
   const reads: string[] = [];
   return {
      rpcs,
      reads,
      rpc: (name: string) => {
         rpcs.push(name);
         return Promise.resolve({ data, error: rpcError });
      },
      from: (table: string) => ({
         select: () => ({
            eq: (_col: string, key: string) => ({
               maybeSingle: () => {
                  reads.push(`${table}:${key}`);
                  return Promise.resolve({ data: key in settings && settings[key] != null ? { value: settings[key] } : null, error: null });
               }
            })
         })
      })
   };
};

Deno.test('chat tap: saved/already answer; limit says nothing was saved; off, closed, error fall through silently', async () => {
   const replies: string[] = [];
   const reply = (l: string) => {
      replies.push(l);
      return Promise.resolve();
   };
   const on = (data: unknown) => {
      clearSettingCache();
      return fakeSvc({ reminder_answers: 'on' }, data);
   };
   assert(await handleReminderAnswerTap(on({ status: 'saved', due_on: '2026-12-30', late_days: 0 }), 'u', 'I’ll pay on time', reply));
   assert(await handleReminderAnswerTap(on({ status: 'already' }), 'u', 'I need more days', reply));
   assert(await handleReminderAnswerTap(on({ status: 'limit' }), 'u', 'Call me', reply));
   assert(!(await handleReminderAnswerTap(on({ status: 'off' }), 'u', 'Call me', reply)));
   assert(!(await handleReminderAnswerTap(on({ status: 'closed' }), 'u', 'Call me', reply)));
   assert(!(await handleReminderAnswerTap(on({}), 'u', 'Call me', reply)));
   assert(!(await handleReminderAnswerTap(on({ status: 'saved' }), 'u', 'hello', reply)));
   clearSettingCache();
   assert(!(await handleReminderAnswerTap(fakeSvc({ reminder_answers: 'on' }, null, { message: 'x' }), 'u', 'Call me', reply)));
   assertEquals(replies, ['Thanks. See you on the 30th.', 'We got it. We answer today.', TAP_LIMIT_REPLY]);
   assertEquals(TAP_LIMIT_REPLY, 'We got your earlier message. Need us now? moodeng.app/repay');
});

Deno.test('"Call me" in the chat: "We call you today.", or "We’ll message you today." when the number is marked wrong', async () => {
   const svc = (callQueue: string | null, wrong: unknown) => {
      clearSettingCache();
      const rpcs: string[] = [];
      return {
         rpcs,
         rpc: (name: string) => {
            rpcs.push(name);
            return Promise.resolve({ data: name === 'call_number_wrong' ? wrong : { status: 'saved' }, error: null });
         },
         from: () => ({
            select: () => ({
               eq: (_c: string, key: string) => ({
                  maybeSingle: () =>
                     Promise.resolve({ data: key === 'reminder_answers' ? { value: 'on' } : key === 'call_queue' && callQueue ? { value: callQueue } : null, error: null })
               })
            })
         })
      };
   };
   const replies: string[] = [];
   const reply = (l: string) => Promise.resolve(replies.push(l));
   const off = svc(null, true);
   assert(await handleReminderAnswerTap(off, 'u', 'Call me', reply));
   assertEquals(off.rpcs, ['answer_reminder_from_chat']);
   const right = svc('on', false);
   assert(await handleReminderAnswerTap(right, 'u', 'Call me', reply));
   const wrong = svc('on', true);
   assert(await handleReminderAnswerTap(wrong, 'u', 'Call me', reply));
   assertEquals(wrong.rpcs, ['answer_reminder_from_chat', 'call_number_wrong']);
   // other taps never ask
   const days = svc('on', true);
   assert(await handleReminderAnswerTap(days, 'u', 'I need more days', reply));
   assertEquals(days.rpcs, ['answer_reminder_from_chat']);
   assertEquals(replies, ['We call you today.', 'We call you today.', 'We’ll message you today.', 'We got it. We answer today.']);
   assertEquals(chatReply('call', null, 0, true), 'We’ll message you today.');
});

Deno.test('switch off, missing or unreadable: a tap makes no RPC and gets no reply', async () => {
   for (const settings of [{}, { reminder_answers: 'off' }, { reminder_answers: 'garbage' }]) {
      clearSettingCache();
      const svc = fakeSvc(settings, { status: 'saved' });
      let replied = false;
      assert(!(await handleReminderAnswerTap(svc, 'u', 'Call me', () => Promise.resolve((replied = true)))));
      assertEquals(svc.rpcs, []);
      assertEquals(replied, false);
   }
   clearSettingCache();
   const broken = { rpc: () => Promise.resolve({ data: { status: 'saved' }, error: null }), from: () => { throw new Error('down'); } };
   assert(!(await handleReminderAnswerTap(broken, 'u', 'Call me', () => Promise.resolve())));
});

Deno.test('switch off: the morning call list makes no RPC; on: it reads the list', async () => {
   clearSettingCache();
   const off = fakeSvc({}, []);
   assertEquals(await loadCallToday(off), []);
   assertEquals(off.rpcs, []);
   clearSettingCache();
   const on = fakeSvc({ reminder_answers: 'test' }, [{ loan_id: 'l', user_id: 'u', name: 'Ben', owed: 30, days_late: 5, phone: null, night: false }]);
   assertEquals((await loadCallToday(on)).length, 1);
   assertEquals(on.rpcs, ['call_today_list']);
   clearSettingCache();
   assertEquals(await loadCallToday(fakeSvc({ reminder_answers: 'on' }, null, { message: 'function does not exist' })), []);
});

Deno.test('WhatsApp log: no RPC unless whatsapp_reply_log = on; the setting is read once a minute', async () => {
   clearSettingCache();
   const off = fakeSvc({}, true);
   for (let n = 0; n < 3; n++) assertEquals(await logWhatsAppContact(off, { contactId: 'c', direction: 'in', kind: 'text' }), false);
   assertEquals(off.rpcs, []);
   assertEquals(off.reads, ['telegram_bot_settings:whatsapp_reply_log']);
   clearSettingCache();
   const on = fakeSvc({ whatsapp_reply_log: 'on' }, true);
   assertEquals(await logWhatsAppContact(on, { phone: '639170000001', direction: 'out', kind: 'template' }), true);
   assertEquals(on.rpcs, ['log_whatsapp_contact']);
   clearSettingCache();
   const t0 = 1_000_000;
   const svc = fakeSvc({ whatsapp_reply_log: 'on' });
   await readSettingCached(svc, 'whatsapp_reply_log', t0);
   await readSettingCached(svc, 'whatsapp_reply_log', t0 + SETTING_CACHE_MS - 1);
   await readSettingCached(svc, 'whatsapp_reply_log', t0 + SETTING_CACHE_MS);
   assertEquals(svc.reads.length, 2);
   clearSettingCache();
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
      '📞 Call today — 2 late, no reply on Messenger, email or chat for 3+ days (WhatsApp replies not checked)\n• Ben · $30.00 · 5 days late · +639170000055\n• Cara S. · $12.50 · 1 day late · no number · night shift'
   );
   const ben = { loan_id: 'l', user_id: 'u', name: 'Ben', owed: 30, days_late: 5, phone: null, night: false };
   assertEquals(
      callTodayText([{ ...ben, whatsapp_checked: true }])?.split('\n')[0],
      '📞 Call today — 1 late, no reply on Messenger, WhatsApp, email or chat for 3+ days'
   );
   // One row whose WhatsApp could not be seen = the header never claims WhatsApp.
   assert(callTodayText([{ ...ben, whatsapp_checked: true }, { ...ben, whatsapp_checked: false }])?.split('\n')[0].endsWith('(WhatsApp replies not checked)'));
});

// The email with the switch off is pinned against the base branch in reminderEmailsUnchanged.test.ts.
Deno.test('closing line on push: only when on, in their language', () => {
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

Deno.test('M7 an "I need more days" card is remembered (to be stamped later) only while moves are on', async () => {
   const inserted: Array<Record<string, unknown>> = [];
   const svc = (answer: string, moveOn: boolean | undefined) => ({
      rpc: () => Promise.resolve({ data: facts({ answer: answer as ReminderAnswerFacts['answer'], move_on: moveOn }), error: null }),
      from: (table: string) =>
         table === 'admin_message_refs'
            ? {
                 insert: (row: Record<string, unknown>) => {
                    inserted.push(row);
                    return Promise.resolve({ error: null });
                 }
              }
            : { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { value: '-100' } }) }) }) }
   });
   const send = () => Promise.resolve({ message_id: 42, chat: { id: -100 } });
   await postReminderAnswerCard(svc('more_days', true), ID, send);
   assertEquals(inserted.length, 1);
   assertEquals([inserted[0].kind, inserted[0].ref_id, inserted[0].chat_id, inserted[0].message_id], ['reminder_answer', ID, '-100', '42']);
   assert(String(inserted[0].original_text).startsWith('🙋 Ana R. needs 5 more days'));
   assert(!String(inserted[0].original_text).includes('has not moved'));
   await postReminderAnswerCard(svc('more_days', undefined), ID, send);
   await postReminderAnswerCard(svc('more_days', false), ID, send);
   await postReminderAnswerCard(svc('call', true), ID, send);
   await postReminderAnswerCard(svc('more_days', true), ID, send, true);
   assertEquals(inserted.length, 1);
});

Deno.test('V5 ✅ Done forgets the remembered card (kind reminder_answer, that answer only); never throws', async () => {
   const calls: unknown[][] = [];
   const chain = {
      delete: () => {
         calls.push(['delete']);
         return chain;
      },
      eq: (k: string, v: string) => {
         calls.push(['eq', k, v]);
         return calls.filter((c) => c[0] === 'eq').length === 2 ? Promise.resolve({ error: null }) : chain;
      }
   };
   const svc = { from: (t: string) => (calls.push(['from', t]), chain) };
   await forgetReminderAnswerCard(svc, 'a1');
   assertEquals(calls, [['from', 'admin_message_refs'], ['delete'], ['eq', 'kind', 'reminder_answer'], ['eq', 'ref_id', 'a1']]);
   await forgetReminderAnswerCard({ from: () => { throw new Error('down'); } }, 'a1');
   const src = await Deno.readTextFile(new URL('./reminderAnswers.ts', import.meta.url));
   const done = src.slice(src.indexOf('export const handleReminderAnswerDone'));
   assert(done.indexOf('forgetReminderAnswerCard(svc, id)') > done.indexOf("svc.rpc('reminder_answer_done'"), 'Done forgets the card after saving');
});

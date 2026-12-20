import { assert, assertEquals } from 'jsr:@std/assert@1';
import { type DueMoveFacts, dueMovedLine, MOVED_THEMSELVES_STAMP, postDueMovedLine } from './dueMove.ts';
import { renderDecidedCard } from './adminCards.ts';
import { clearSettingCache, handleReminderAnswerTap, MOVE_IN_APP_REPLY } from './reminderAnswers.ts';

// Made-up person and dates.
const ID = '00000000-0000-4000-8000-000000000001';
const facts = (over: Partial<DueMoveFacts> = {}): DueMoveFacts => ({
   id: ID,
   user_id: '00000000-0000-4000-8000-000000000002',
   loan_id: '00000000-0000-4000-8000-000000000003',
   name: 'Ana R.',
   from: '2026-12-22',
   to: '2026-12-27',
   days: 5,
   reason: 'pay_late',
   move_no: 1,
   max_moves: 2,
   credit_line: false,
   chain_due_on: null,
   ...over
});

Deno.test('team line: one line, facts only', () => {
   assertEquals(dueMovedLine(facts()), '📅 Ana R. moved the due date: Tue 22 → Sun 27 Dec (+5) · pay is late · move 1 of 2');
});

Deno.test('team line: across a month, other reasons, last move', () => {
   assertEquals(
      dueMovedLine(facts({ from: '2026-12-29', to: '2027-01-05', days: 7, reason: 'lost_job', move_no: 2 })),
      '📅 Ana R. moved the due date: Tue 29 Dec → Tue 5 Jan (+7) · lost their job · move 2 of 2'
   );
   assertEquals(dueMovedLine(facts({ reason: 'emergency' })).includes(' · emergency · '), true);
   assertEquals(dueMovedLine(facts({ reason: 'other' })).includes(' · something else · '), true);
   assertEquals(dueMovedLine(facts({ reason: null })), '📅 Ana R. moved the due date: Tue 22 → Sun 27 Dec (+5) · move 1 of 2');
   // A setting lowered after the move: never "move 2 of 1"
   assertEquals(dueMovedLine(facts({ move_no: 2, max_moves: 1 })).endsWith('move 2 of 2'), true);
});

Deno.test('team line: credit line loans say the chain still counts from the first date', () => {
   assertEquals(
      dueMovedLine(facts({ credit_line: true, chain_due_on: '2026-12-22' })),
      '📅 Ana R. moved the due date: Tue 22 → Sun 27 Dec (+5) · pay is late · move 1 of 2\nCredit line still counts from Tue 22 Dec.'
   );
   assertEquals(dueMovedLine(facts({ credit_line: false, chain_due_on: '2026-12-22' })).includes('Credit line'), false);
});

Deno.test('team line: posted to kyc_alert_chat_id with the person button; bad id, no move, no chat', async () => {
   const sent: Array<[string, string, unknown]> = [];
   const send = (chatId: string, text: string, keyboard: unknown) => {
      sent.push([chatId, text, keyboard]);
      return Promise.resolve();
   };
   const rpcs: string[] = [];
   const svc = (data: unknown, chat: string | null) => ({
      rpc: (name: string, args: unknown) => {
         rpcs.push(`${name}:${JSON.stringify(args)}`);
         return Promise.resolve({ data, error: null });
      },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: chat == null ? null : { value: chat } }) }) }) })
   });
   assertEquals(await postDueMovedLine(svc(facts(), '-100'), ID, send), { ok: true });
   assertEquals(sent[0][0], '-100');
   assert(sent[0][1].startsWith('📅 Ana R. moved the due date'));
   assertEquals(rpcs[0], `due_move_card:{"p_id":"${ID}"}`);
   assertEquals((await postDueMovedLine(svc(facts(), '-100'), ID, send, true)).text?.startsWith('📅'), true);
   assertEquals((await postDueMovedLine(svc(null, '-100'), ID, send)).skipped, 'no such move');
   assertEquals((await postDueMovedLine(svc(facts(), null), ID, send)).skipped, 'kyc_alert_chat_id is not set');
   assertEquals((await postDueMovedLine(svc(facts(), '-100'), 'nope', send)).skipped, 'bad id');
   assertEquals(sent.length, 1);
});

Deno.test('chat tap "I need more days": a loan they can move gets the app link; otherwise the old line', async () => {
   const replies: string[] = [];
   const reply = (l: string) => {
      replies.push(l);
      return Promise.resolve();
   };
   const svc = (data: unknown) => {
      clearSettingCache();
      return {
         rpc: () => Promise.resolve({ data, error: null }),
         from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { value: 'on' }, error: null }) }) }) })
      };
   };
   assert(await handleReminderAnswerTap(svc({ status: 'saved', can_move: true }), 'u', 'I need more days', reply));
   assert(await handleReminderAnswerTap(svc({ status: 'already', can_move: true }), 'u', 'I need more days', reply));
   assert(await handleReminderAnswerTap(svc({ status: 'saved' }), 'u', 'I need more days', reply));
   // can_move only changes "I need more days"
   assert(await handleReminderAnswerTap(svc({ status: 'saved', due_on: '2026-12-30', late_days: 0, can_move: true }), 'u', 'I’ll pay on time', reply));
   assertEquals(replies, [MOVE_IN_APP_REPLY, MOVE_IN_APP_REPLY, 'We got it. We answer today.', 'Thanks. See you on the 30th.']);
   assertEquals(MOVE_IN_APP_REPLY, 'Pick your new date here: moodeng.app/repay');
});

Deno.test('M2e team line: "also moved the last loan" only when true', () => {
   assertEquals(
      dueMovedLine(facts({ moved_last_loan: true })),
      '📅 Ana R. moved the due date: Tue 22 → Sun 27 Dec (+5) · pay is late · move 1 of 2 · also moved the last loan'
   );
   assertEquals(dueMovedLine(facts({ moved_last_loan: false })).includes('last loan'), false);
});

Deno.test('M7 the "needs more days" cards this move closed are stamped "moved it themselves"; none = no query', async () => {
   const claimed: string[] = [];
   const svc = (closed: string[] | null) => ({
      rpc: () => Promise.resolve({ data: facts({ closed_answers: closed }), error: null }),
      from: (table: string) => {
         if (table === 'telegram_bot_settings') {
            return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { value: '-100' } }) }) }) };
         }
         // admin_message_refs: the remembered cards for one answer, claimed (deleted) and returned to be edited
         const q: Record<string, string> = {};
         const chain = {
            delete: () => chain,
            eq: (k: string, v: string) => {
               q[k] = v;
               return chain;
            },
            select: () => {
               claimed.push(`${table} ${q.kind} ${q.ref_id}`);
               return Promise.resolve({ data: [], error: null });
            }
         };
         return chain;
      }
   });
   const send = () => Promise.resolve();
   const a1 = '00000000-0000-4000-8000-0000000000a1';
   const a2 = '00000000-0000-4000-8000-0000000000a2';
   assertEquals(await postDueMovedLine(svc([a1, a2]), ID, send), { ok: true });
   assertEquals(claimed, [`admin_message_refs reminder_answer ${a1}`, `admin_message_refs reminder_answer ${a2}`]);
   claimed.length = 0;
   await postDueMovedLine(svc([]), ID, send);
   await postDueMovedLine(svc(null), ID, send);
   await postDueMovedLine(svc([a1]), ID, send, true);
   assertEquals(claimed, []);
});

Deno.test('M7 the stamped card reads right: the MOVED header, the request, "Moved by the borrower"', () => {
   const remembered = '🙋 Ana R. needs 5 more days · pay is late\n$60.00 · due Tue 22 Dec · in 2 days\nRepaid before: 1 loan · asked in the app';
   const at = new Date('2026-12-20T09:00:00Z');
   assertEquals(
      renderDecidedCard(remembered, { ...MOVED_THEMSELVES_STAMP, at }),
      `📅 MOVED — the borrower moved the due date themselves\n\n${remembered}\n\nMoved by the borrower · Dec 20, 4:00 PM Bangkok`
   );
});

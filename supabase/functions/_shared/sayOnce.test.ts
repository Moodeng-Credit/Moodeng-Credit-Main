import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { handleLoanTimingMessage, type TimingDeps, type TimingIntent } from './messengerLoanTiming.ts';
import { sayOnce, unsay } from './sayOnce.ts';

/** messenger_say_once as the database does it, on a clock the test moves. */
const withSaid = (rows: Record<string, Array<Record<string, unknown>>>, clock: { at: number }, rpcs: Record<string, unknown> = {}) => {
   const base = fakeSvc(rows, rpcs);
   const said = new Map<string, number>();
   return {
      ...base,
      said,
      rpc: (fn: string, args?: unknown) => {
         if (fn !== 'messenger_say_once') return base.rpc(fn, args);
         const a = args as { p_contact: string; p_key: string; p_minutes: number };
         const k = `${a.p_contact} ${a.p_key}`;
         const last = said.get(k);
         const yes = last === undefined || last <= clock.at - a.p_minutes * 60_000;
         if (yes) said.set(k, clock.at);
         return Promise.resolve({ data: yes, error: null });
      },
      from: (t: string) => {
         if (t !== 'messenger_said') return base.from(t);
         const eqs: string[] = [];
         const b = { delete: () => b, eq: (_: string, v: string) => (eqs.push(v), b), then: (ok: (v: unknown) => void) => (said.delete(eqs.join(' ')), ok({ error: null })) };
         return b;
      }
   };
};

const NOW = Date.now();
const DAY = 86_400_000;
const chat = (o: { intent: TimingIntent; team?: boolean; sendOk?: boolean }) => {
   const clock = { at: NOW };
   const calls: string[] = [];
   const svc = withSaid(
      {
         users: [{ id: 'u1', username: 'ana', display_name: 'Ana', preferred_locale: 'en', loan_access_status: 'approved' }],
         messenger_contacts: [],
         telegram_bot_settings: [],
         loan_timing_flags: [],
         loans: [
            {
               id: 'l1', borrower_user_id: 'u1', refunded_at: null, created_at: new Date(NOW - 2 * DAY).toISOString(), funded_at: new Date(NOW - 2 * DAY).toISOString(),
               due_date: new Date(NOW + 28 * DAY).toISOString(), due_timezone: 'Asia/Manila', total_repayment_amount: 23, repaid_amount: 0, repayment_status: 'Unpaid', loan_status: 'Lent', repaid_at: null
            }
         ]
      },
      clock,
      { limit_ceiling_for: { ceiling: 35, group: 'g2', old_rule: 'step' } }
   );
   const state = { ...o };
   const deps = {
      classify: () => Promise.resolve(state.intent),
      teamStepIn: () => Promise.resolve(Boolean(state.team)),
      send: () => (calls.push('answer'), Promise.resolve(state.sendOk === false ? { ok: false, reason: 'send_failed' } : { ok: true })),
      link: () => Promise.resolve(null),
      adminChat: () => Promise.resolve('team'),
      telegram: (_: string, t: string) => (calls.push(t.includes('stayed quiet') ? 'flag, quiet' : 'flag'), Promise.resolve({ ok: true }))
   } as unknown as TimingDeps;
   const ask = async (minutesLater = 0) => {
      clock.at += minutesLater * 60_000;
      assertEquals(await handleLoanTimingMessage(svc, 'u1', 'c1', 'How much can I borrow after I pay my loan?', deps), false);
   };
   return { ask, calls, state, svc };
};

Deno.test('loan questions: the same answer once, not on every message', async () => {
   const c = chat({ intent: 'limit' });
   await c.ask();
   for (const m of [10, 4, 3, 600]) await c.ask(m);
   assertEquals(c.calls, ['answer']);
   await c.ask(24 * 60);
   assertEquals(c.calls, ['answer', 'answer']);
});

Deno.test('loan questions: another question still gets its own answer', async () => {
   const c = chat({ intent: 'limit' });
   await c.ask();
   c.state.intent = 'how';
   await c.ask(5);
   await c.ask(5);
   assertEquals(c.calls, ['answer', 'answer']);
});

Deno.test('loan questions: quiet while the team is in the chat, and nothing is used up', async () => {
   for (const intent of ['limit', 'how', 'term'] as const) {
      const c = chat({ intent, team: true });
      await c.ask();
      assertEquals([c.calls, c.svc.said.size], [[], 0]);
      c.state.team = false;
      await c.ask(180);
      assertEquals(c.calls, ['answer']);
   }
});

Deno.test('loan questions: the team is flagged every time, also when the bot stays quiet', async () => {
   const team = chat({ intent: 'early', team: true });
   await team.ask();
   await team.ask(5);
   assertEquals(team.calls, ['flag, quiet', 'flag, quiet']);
   const c = chat({ intent: 'early' });
   await c.ask();
   await c.ask(5);
   assertEquals(c.calls, ['answer', 'flag', 'flag, quiet']);
   assertEquals(c.svc.rows.loan_timing_flags.length, 2);
});

Deno.test('loan questions: "again" is flagged once the loan is repaid, though they got the answer before', async () => {
   const c = chat({ intent: 'again' });
   await c.ask();
   assertEquals([c.calls, c.svc.rows.loan_timing_flags.length], [['answer'], 0]);
   Object.assign(c.svc.rows.loans[0], { repayment_status: 'Paid', repaid_amount: 23, repaid_at: new Date(NOW - 60_000).toISOString() });
   await c.ask(120);
   assertEquals([c.calls, c.svc.rows.loan_timing_flags.length], [['answer', 'flag, quiet'], 1]);
});

Deno.test('loan questions: the check is down = no answer, the flag still goes out', async () => {
   const c = chat({ intent: 'early' });
   const rpc = c.svc.rpc;
   c.svc.rpc = (fn: string, args?: unknown) => (fn === 'messenger_say_once' ? Promise.reject(new Error('down')) : rpc(fn, args));
   await c.ask();
   assertEquals(c.calls, ['flag, quiet']);
});

Deno.test('loan questions: a send that failed is not counted as said', async () => {
   for (const intent of ['limit', 'how'] as const) {
      const c = chat({ intent, sendOk: false });
      await c.ask();
      c.state.sendOk = true;
      await c.ask(5);
      assertEquals(c.calls, ['answer', 'answer']);
   }
});

Deno.test('sayOnce: one of two at the same moment; an error = quiet; unsay opens it again', async () => {
   const svc = withSaid({}, { at: NOW });
   assertEquals((await Promise.all([sayOnce(svc, 'c', 'k', 60), sayOnce(svc, 'c', 'k', 60)])).sort(), [false, true]);
   assert(await sayOnce(svc, 'other', 'k', 60));
   await unsay(svc, 'c', 'k');
   assert(await sayOnce(svc, 'c', 'k', 60));
   assertEquals(await sayOnce({ rpc: () => Promise.resolve({ data: null, error: { message: 'down' } }) }, 'c', 'k', 60), false);
   assertEquals(await sayOnce({ rpc: () => Promise.reject(new Error('down')) }, 'c', 'k', 60), false);
});

Deno.test('the first reply and the text reminder ask go through sayOnce right before they are sent', async () => {
   const src = async (f: string) => (await Deno.readTextFile(new URL(f, import.meta.url))).replace(/\s+/g, ' ');
   assert((await src('./messengerSupport.ts')).includes("'first_reply', HOUR_MIN))) return; const sent = await sendMessengerMessage(input.contactId, { ...reply, answers: true })"));
   assert((await src('./callBooking.ts')).includes("'text_reminder_ask', DAY_MIN))) { const asked = await sendTextReminderAsk(booked)"));
});

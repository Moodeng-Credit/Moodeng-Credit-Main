// Approved to borrow (or closed) while the pre-screening itself was never decided: nothing automatic asks, reminds or
// declines any more, and a chat we cannot read never ends the questions for good (2026-12-25). Made-up people.
import { assertEquals } from 'jsr:@std/assert@1';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { autoAskIfWeak, evaluateFollowup, handlePreScreeningAnswer, preScreeningSweep } from './preScreeningAsk.ts';
import { isSettled, notSettled } from './settledAccount.ts';

const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const PS = '00000000-0000-0000-0000-0000000000a1';
const row = (over: Record<string, unknown> = {}) => ({
   id: PS,
   name: 'Ana Test',
   status: 'graded',
   user_id: 'u1',
   score: 60,
   questions: [],
   answers: [],
   asks: null,
   grade: { score: 60, flags: [] },
   income_files: [],
   team_decision: null,
   team_card: { chat: 1, msg: 5 },
   graded_at: ago(400),
   created_at: ago(500),
   followup_sent_at: ago(380),
   followup_card: { chat: 1, msg: 5 },
   followup_questions: [{ team: 't', en: 'When is your payday?', local: null }],
   followup_answers: [],
   followup_nudged_at: null,
   team_reminded_at: null,
   auto_check: null,
   medical: null,
   ...over
});
const world = (user: Record<string, unknown>, ps: Record<string, unknown> = {}) => {
   const base = fakeSvc(
      { pre_screenings: [row(ps)], users: [{ id: 'u1', messenger_psid: null, market: 'PH', loan_access_status: 'none', blocked_for_good_at: null, ...user }], telegram_bot_settings: [], messenger_contact_events: [] },
      { gemini_api_key: 'test-key' }
   );
   // The real queries also use lt / or; the stand-in lets them through.
   return {
      ...base,
      from: (t: string) => {
         const b = base.from(t) as Record<string, unknown>;
         b.lt = () => b;
         b.or = () => b;
         return b;
      }
   };
};
type World = ReturnType<typeof world>;
const stoppedOf = (w: World) => (w.rows.pre_screenings[0].asks as { _loop?: { stopped?: string } } | null)?._loop?.stopped ?? null;
/** Any call out (our AI, Telegram, Messenger) is counted. */
const quietly = async <T>(run: () => Promise<T>) => {
   const real = globalThis.fetch;
   let calls = 0;
   globalThis.fetch = (() => (calls++, Promise.resolve(new Response('{"ok":true,"result":{"message_id":1}}')))) as typeof fetch;
   try {
      return { got: await run(), calls };
   } finally {
      globalThis.fetch = real;
   }
};
const SETTLED: Array<Record<string, unknown>> = [{ loan_access_status: 'approved' }, { loan_access_status: 'rejected' }, { blocked_for_good_at: ago(60) }];

Deno.test('settled = approved to borrow, turned down or blocked for good', async () => {
   for (const u of SETTLED) assertEquals(await isSettled(world(u) as never, 'u1'), true);
   for (const u of [{}, { loan_access_status: 'pending' }]) assertEquals(await isSettled(world(u) as never, 'u1'), false);
   assertEquals(await isSettled(world({}) as never, null), false);
   assertEquals((await notSettled(world(SETTLED[0]) as never, [{ user_id: 'u1' }, { user_id: null }, { user_id: 'other' }])).map((r) => r.user_id), [null, 'other']);
});

Deno.test('approved to borrow with the questions still open: the next round never goes out', async () => {
   for (const u of SETTLED) {
      const w = world(u);
      const { got, calls } = await quietly(() => evaluateFollowup(w as never, PS, { closing: true, now: NOW }));
      assertEquals([got.done, calls, stoppedOf(w), w.rows.pre_screenings[0].team_decision], ['settled', 0, 'already approved to borrow, or closed', null]);
   }
});

Deno.test('the first round is not sent either, and what they write goes to normal support', async () => {
   const w = world(SETTLED[0], { followup_sent_at: null, followup_card: null });
   const { calls } = await quietly(() => autoAskIfWeak(w as never, PS, { chat: 1, msg: 5 }, { force: 'test' }));
   assertEquals([calls, w.writes.length], [0, 0]);
   const open = world(SETTLED[0]);
   const answer = await quietly(() => handlePreScreeningAnswer(open as never, 'u1', 'contact-1', 'Every 15th'));
   assertEquals([answer.got, answer.calls], [false, 0]);
});

Deno.test('the sweep leaves them out: no reminder to them, none to the team', async () => {
   const names = async (u: Record<string, unknown>) => {
      const out = await preScreeningSweep(world(u, { followup_sent_at: ago(7 * 60), graded_at: ago(8 * 60) }) as never, { dry: true, now: Date.parse('2026-12-25T05:00:00Z') });
      return [out.nudged, out.reminded, out.listed, out.loop].flat().length;
   };
   assertEquals(await names(SETTLED[0]), 0);
});

Deno.test('the chat cannot be read: nothing is sent and the questions are not stopped for good', async () => {
   // Neither Meta nor the old log can be asked, whatever other test files left in the environment.
   const names = ['SENDPULSE_API_KEY', 'SENDPULSE_API_ID', 'SENDPULSE_API_SECRET', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
   const before = names.map((n) => [n, Deno.env.get(n)] as const);
   for (const n of names) Deno.env.delete(n);
   try {
      const w = world({ messenger_psid: 'contact-1' });
      const { got, calls } = await quietly(() => evaluateFollowup(w as never, PS, { closing: true, now: NOW }));
      assertEquals([got.done, calls, stoppedOf(w)], ['team_unknown', 0, null]);
   } finally {
      for (const [n, v] of before) if (v !== undefined) Deno.env.set(n, v);
   }
});

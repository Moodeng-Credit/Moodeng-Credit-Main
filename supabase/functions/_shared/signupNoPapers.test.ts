// deno test --no-lock -A --no-check --node-modules-dir=none supabase/functions/_shared/signupNoPapers.test.ts
// New sign-ups who sent no papers: what is sent, what is saved, when the turn-down runs. The database decides who is
// due (supabase/tests/signup_no_papers.test.sql); here the sweep's answer is given. Made-up people only.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { firstNameFor, type NoPapersItem, reminderText, runSignupNoPapers, type Senders } from './signupNoPapers.ts';

const item = (over: Partial<NoPapersItem> = {}): NoPapersItem => ({
   user_id: 'u1',
   step: 'day2',
   step_id: 's1',
   deadline: null,
   deadline_en: null,
   deadline_fil: null,
   name: 'Maria Santos',
   username: 'maria_s',
   locale: 'en',
   messenger_psid: 'm1',
   whatsapp_contact_id: null,
   whatsapp_number: null,
   whatsapp_verified_at: null,
   ...over
});

type Call = { way: string; to: unknown; text?: string };
type Opts = {
   voidFails?: boolean;
   fail?: string[];
   reject?: Record<string, string>;
   // Turn-downs an earlier run flipped and never told.
   leftover?: string[];
   // People whose WhatsApp is verified (the closing message goes there too).
   waVerified?: string[];
   // Channels the existing reject reaches.
   rejectWays?: string[];
   // Claimed long ago and never told (a run died while telling).
   stuck?: Array<{ user_id: string; username: string | null }>;
};
const setup = (sweep: Record<string, unknown>, opts: Opts = {}) => {
   const calls: Call[] = [];
   const rpcCalls: Array<{ fn: string; args: unknown }> = [];
   const svc = fakeSvc({ signup_no_papers_steps: [{ id: 's1' }, { id: 's2' }] });
   const flipped = new Set<string>(opts.leftover ?? []);
   const untold = (userId: string) => ({
      step_id: `r-${userId}`,
      user_id: userId,
      username: userId,
      name: 'Maria Santos',
      whatsapp_contact_id: opts.waVerified?.includes(userId) ? `wa-${userId}` : null,
      whatsapp_number: null,
      whatsapp_verified_at: opts.waVerified?.includes(userId) ? '2026-12-01T00:00:00Z' : null
   });
   svc.rpc = (fn: string, args?: unknown) => {
      rpcCalls.push({ fn, args });
      if (fn === 'signup_no_papers_void')
         return Promise.resolve(opts.voidFails ? { data: null, error: { message: 'boom' } } : { data: 2, error: null });
      if (fn === 'signup_no_papers_sweep') return Promise.resolve({ data: sweep, error: null });
      const user = (args as { p_user?: string | null })?.p_user ?? null;
      if (fn === 'signup_no_papers_claim_untold') {
         const ids = user ? (flipped.has(user) ? [user] : []) : [...flipped];
         for (const id of ids) flipped.delete(id);
         return Promise.resolve({ data: ids.map(untold), error: null });
      }
      if (fn === 'signup_no_papers_stuck_telling') return Promise.resolve({ data: opts.stuck ?? [], error: null });
      if (fn === 'signup_no_papers_told') {
         calls.push({
            way: 'told',
            to: (args as { p_step: string }).p_step,
            text: ((args as { p_ways: string[] }).p_ways ?? []).join('+')
         });
         return Promise.resolve({ data: true, error: null });
      }
      const verdict = (user && opts.reject?.[user]) ?? 'not_yet';
      if (verdict === 'rejected' && user) flipped.add(user);
      return Promise.resolve({ data: verdict, error: null });
   };
   const fail = new Set(opts.fail ?? []);
   const out: Senders = {
      messenger: ((to: string, content: { text: string }) => {
         calls.push({ way: 'Messenger', to, text: content.text });
         return Promise.resolve(fail.has('Messenger') ? { ok: false, reason: 'send_failed' } : { ok: true });
      }) as unknown as Senders['messenger'],
      push: ((_svc: unknown, to: string, build: (l: string) => { body: string }) => {
         calls.push({ way: 'push', to, text: build('en').body });
         return Promise.resolve({ sent: fail.has('push') ? 0 : 1 });
      }) as unknown as Senders['push'],
      whatsapp: ((to: unknown, t: { params: string[] }) => {
         calls.push({ way: 'WhatsApp', to, text: t.params[1] });
         return Promise.resolve({ ok: !fail.has('WhatsApp') });
      }) as unknown as Senders['whatsapp'],
      telegram: ((to: string, text: string) => {
         calls.push({ way: 'team', to, text });
         return Promise.resolve({ ok: true });
      }) as unknown as Senders['telegram'],
      adminChat: (() => Promise.resolve('-100')) as unknown as Senders['adminChat'],
      reject: ((_svc: unknown, userId: string, by: string, o: { strikeReason?: string; flipped?: boolean }) => {
         calls.push({ way: 'reject', to: userId, text: `${by}|${o.strikeReason}|${o.flipped}` });
         return Promise.resolve({
            ok: true,
            summary: `🚫 Rejected automatically @${userId} — by ${by}`,
            ways: opts.rejectWays ?? ['push']
         });
      }) as unknown as Senders['reject']
   };
   return { svc, out, calls, rpcCalls };
};

Deno.test('the words: day 2 with their first name; day 5 with the date SQL wrote; Filipino marked for a check', () => {
   assertEquals(reminderText(item()), 'Hi Maria! One thing left: your last 30 days of GCash or bank history. Screenshots are fine.');
   assertEquals(
      reminderText(item({ step: 'day5', deadline_en: 'Saturday, December 19' })),
      "Hi Maria! We still need your GCash or bank history. Please send it by Saturday, December 19 or we'll close your application."
   );
   assertStringIncludes(reminderText(item({ step: 'day5', locale: 'fil', deadline_fil: 'Sabado, Disyembre 19' })), 'Sabado, Disyembre 19');
   assertEquals(reminderText(item({ name: '🦛🦛' })).startsWith('Hi! '), true);
   assertEquals(firstNameFor('  Ana  Cruz'), 'Ana');
   assertEquals(firstNameFor('x'), null);
});

Deno.test('switch off: nothing is sent, nothing is written, the turn-down never runs', async () => {
   const { svc, out, calls, rpcCalls } = setup({ on: false, items: [], rejects: [] });
   const res = await runSignupNoPapers(svc, {}, out);
   assertEquals(res, { ok: true, on: false, night: false, paused: false, restarted: 2, sent: 0, rejected: 0 });
   assertEquals(calls, []);
   assertEquals(svc.writes, []);
   assertEquals(
      rpcCalls.map((c) => c.fn),
      ['signup_no_papers_claim_untold', 'signup_no_papers_stuck_telling', 'signup_no_papers_void', 'signup_no_papers_sweep']
   );
});

Deno.test('night: nothing is sent (the sweep says night and claims nothing)', async () => {
   const { svc, out, calls } = setup({ on: true, night: true, items: [item()], rejects: ['u9'] });
   const res = await runSignupNoPapers(svc, {}, out);
   assertEquals((res as { night: boolean }).night, true);
   assertEquals(calls, []);
   assertEquals(svc.writes, []);
});

Deno.test('dry run: who would get what and the words; sends nothing, writes nothing, never turns anyone down', async () => {
   const { svc, out, calls, rpcCalls } = setup(
      {
         on: true,
         items: [item({ step_id: null }), item({ user_id: 'u2', step: 'day5', step_id: null, deadline_en: 'Saturday, December 19' })],
         rejects: ['u9']
      },
      { reject: { u9: 'rejected' } }
   );
   const res = (await runSignupNoPapers(svc, { dry: true }, out)) as { would: Array<{ text: string }>; would_reject: string[] };
   // A dry run does not even claim leftovers.
   assertEquals(rpcCalls, [{ fn: 'signup_no_papers_sweep', args: { p_dry: true } }]);
   assertEquals(res.would.length, 2);
   assertStringIncludes(res.would[1].text, 'Saturday, December 19');
   assertEquals(res.would_reject, ['u9']);
   assertEquals(calls, []);
   assertEquals(svc.writes, []);
});

Deno.test('a reminder: every channel they have; saved as sent with the channels that took it', async () => {
   const { svc, out, calls } = setup({
      on: true,
      items: [item({ whatsapp_contact_id: 'wa1' })],
      rejects: []
   });
   const res = (await runSignupNoPapers(svc, {}, out)) as { sent: number };
   assertEquals(res.sent, 1);
   assertEquals(
      calls.filter((c) => c.way !== 'team').map((c) => c.way),
      ['Messenger', 'push', 'WhatsApp']
   );
   assertStringIncludes(calls[0].text ?? '', '/continue?via=no_papers');
   assert(!(calls[2].text ?? '').includes('\n'), 'WhatsApp {{2}} is one line');
   // Saved after every channel that took it (a run that dies half-way has saved it), then the result.
   const saves = svc.writes
      .filter((x) => x.table === 'signup_no_papers_steps')
      .map((x) => x.values as { ways?: string[]; sent_at?: string | null; result?: string });
   assertEquals(
      saves.map((x) => x.result ?? x.ways),
      [['Messenger'], ['Messenger', 'push'], ['Messenger', 'push', 'WhatsApp'], 'sent']
   );
   assert(
      saves.slice(0, 3).every((x) => x.sent_at),
      'sent_at set with the first channel'
   );
   assertStringIncludes(calls.find((c) => c.way === 'team')?.text ?? '', '@maria_s — day 2 reminder: Messenger + push + WhatsApp');
});

Deno.test('day 5 failed on every channel: saved as NOT sent (no sent_at), so the database never turns them down for it', async () => {
   const { svc, out, calls } = setup(
      { on: true, items: [item({ step: 'day5', deadline_en: 'Saturday, December 19' })], rejects: [] },
      { fail: ['Messenger', 'push', 'WhatsApp'] }
   );
   await runSignupNoPapers(svc, {}, out);
   const w = svc.writes.find((x) => x.table === 'signup_no_papers_steps');
   assertEquals(w?.values, { ways: [], sent_at: null, result: 'unreached' });
   assertStringIncludes(calls.find((c) => c.way === 'team')?.text ?? '', '⚠️ could not reach them');
});

Deno.test('a reminder another run already claimed (no step id) is never sent', async () => {
   const { svc, out, calls } = setup({ on: true, items: [item({ step_id: null })], rejects: [] });
   await runSignupNoPapers(svc, {}, out);
   assertEquals(calls, []);
});

Deno.test('turn-down: only when the database itself rejected them in its own check; then the existing reject tells them', async () => {
   const { svc, out, calls, rpcCalls } = setup(
      { on: true, items: [], rejects: ['u7', 'u8', 'u9'] },
      // u7: an upload landed between the sweep and the turn-down; u8: the day 5 reminder never went out; u9: due.
      { reject: { u7: 'sent_papers', u8: 'day5_not_delivered', u9: 'rejected' } }
   );
   const res = (await runSignupNoPapers(svc, {}, out)) as { rejected: number };
   assertEquals(res.rejected, 1);
   assertEquals(
      rpcCalls.filter((c) => c.fn === 'signup_no_papers_reject').map((c) => (c.args as { p_user: string }).p_user),
      ['u7', 'u8', 'u9']
   );
   assertEquals(
      calls.filter((c) => c.way === 'reject'),
      [{ way: 'reject', to: 'u9', text: 'auto: no papers sent in 7 days|no_papers|true' }]
   );
   const team = calls.find((c) => c.way === 'team')?.text ?? '';
   assertStringIncludes(team, 'No papers sent in 7 days');
   assert(!team.includes('u7') && !team.includes('u8'));
});

Deno.test('at most 10 turn-downs a run, even if the sweep listed more', async () => {
   const ids = Array.from({ length: 14 }, (_, i) => `u${i}`);
   const { svc, out, rpcCalls } = setup(
      { on: true, items: [], rejects: ids },
      { reject: Object.fromEntries(ids.map((id) => [id, 'rejected'])) }
   );
   const res = (await runSignupNoPapers(svc, {}, out)) as { rejected: number };
   assertEquals(res.rejected, 10);
   assertEquals(rpcCalls.filter((c) => c.fn === 'signup_no_papers_reject').length, 10);
});

Deno.test('a failed sweep: nothing happens', async () => {
   const { svc, out, calls } = setup({});
   svc.rpc = () => Promise.resolve({ data: null, error: { message: 'boom' } } as never);
   const res = await runSignupNoPapers(svc, {}, out);
   assertEquals(res, { ok: false, error: 'boom', rejected: 0 });
   assertEquals(calls, []);
});

Deno.test(
   'the real reject: the borrower gets the spec sentence, no button, before or after a call, never swapped for the pre-ID text',
   async () => {
      const { rejectedMessageFor } = await import('./loanAccess.ts');
      for (const preCall of [true, false]) {
         const r = rejectedMessageFor(preCall, 'no_papers');
         assertEquals(r.kind, 'rejected_no_papers');
         assertEquals(r.message.body, "We closed your application because we didn't get your papers. Thank you for your time.");
         assertEquals(r.preKycSwap, false);
      }
      const src = await Deno.readTextFile(new URL('./loanAccess.ts', import.meta.url));
      assertStringIncludes(src, "kind === 'rejected_no_papers'"); // in notifyBorrower's no-button list
   }
);

Deno.test('the real reject in flipped mode: tells nobody unless the database set THIS reason itself', async () => {
   const { rejectUser } = await import('./loanAccess.ts');
   for (const user of [
      { id: 'u1', loan_access_status: 'pending', loan_access_reject_reason: null },
      { id: 'u1', loan_access_status: 'rejected', loan_access_reject_reason: 'missed_calls' }
   ]) {
      const svc = fakeSvc({ users: [user], loan_access_requests: [] });
      const res = await rejectUser(svc as never, 'u1', 'auto', { strikeReason: 'no_papers', flipped: true });
      assertEquals(res.ok, false);
      assertEquals(svc.writes, []);
      assertEquals(
         svc.reads.some((r) => r.includes('loan_access_requests')),
         false
      );
   }
});

Deno.test('a turn-down an earlier run never told: told first, once, and the team hears before any reminder', async () => {
   const { svc, out, calls, rpcCalls } = setup({ on: true, items: [item()], rejects: [] }, { leftover: ['u5'] });
   await runSignupNoPapers(svc, {}, out);
   assertEquals(rpcCalls[0].fn, 'signup_no_papers_claim_untold');
   assertEquals(
      calls.filter((c) => c.way === 'reject').map((c) => c.to),
      ['u5']
   );
   assertEquals(
      calls.find((c) => c.way === 'told'),
      { way: 'told', to: 'r-u5', text: 'push' }
   );
   const order = calls.map((c) => c.way);
   assert(order.indexOf('team') < order.indexOf('Messenger'), 'turn-down line before the reminder goes out');
   assertStringIncludes(calls.find((c) => c.way === 'team')?.text ?? '', 'Told: push');
   // A second run finds nothing left.
   const again = setup({ on: true, items: [], rejects: [] });
   await runSignupNoPapers(again.svc, {}, again.out);
   assertEquals(
      again.calls.filter((c) => c.way === 'reject'),
      []
   );
});

Deno.test('the closing message also goes by WhatsApp when verified; channels saved', async () => {
   const { svc, out, calls } = setup(
      { on: true, items: [], rejects: ['u1'] },
      { reject: { u1: 'rejected' }, waVerified: ['u1'], rejectWays: [] }
   );
   await runSignupNoPapers(svc, {}, out);
   const wa = calls.find((c) => c.way === 'WhatsApp');
   assertEquals(wa?.text, "We closed your application because we didn't get your papers. Thank you for your time.");
   assertEquals(
      calls.find((c) => c.way === 'told'),
      { way: 'told', to: 'r-u1', text: 'WhatsApp' }
   );
});

Deno.test('the closing message reached nobody: saved with no channels and the team sees the warning', async () => {
   const { svc, out, calls } = setup({ on: true, items: [], rejects: ['u1'] }, { reject: { u1: 'rejected' }, rejectWays: [] });
   await runSignupNoPapers(svc, {}, out);
   assertEquals(
      calls.filter((c) => c.way === 'WhatsApp'),
      []
   );
   assertEquals(
      calls.find((c) => c.way === 'told'),
      { way: 'told', to: 'r-u1', text: '' }
   );
   assertStringIncludes(calls.find((c) => c.way === 'team')?.text ?? '', '⚠️ could not reach them');
});

Deno.test('a turn-down the reject helper fails on: still saved as told (no channels), never retried, team warned', async () => {
   const { svc, out, calls } = setup({ on: true, items: [], rejects: ['u1'] }, { reject: { u1: 'rejected' } });
   out.reject = (() => Promise.reject(new Error('boom'))) as unknown as Senders['reject'];
   await runSignupNoPapers(svc, {}, out);
   assertEquals(
      calls.find((c) => c.way === 'told'),
      { way: 'told', to: 'r-u1', text: '' }
   );
   assertStringIncludes(calls.find((c) => c.way === 'team')?.text ?? '', '⚠️ could not reach them');
});

Deno.test('warned on WhatsApp at all: one line for the team, nobody turned down', async () => {
   const { svc, out, calls } = setup({ on: true, items: [], rejects: [], check_whatsapp: [{ user_id: 'u3', username: 'jun_r' }] });
   await runSignupNoPapers(svc, {}, out);
   assertEquals(
      calls.filter((c) => c.way === 'reject'),
      []
   );
   assertStringIncludes(
      calls.find((c) => c.way === 'team')?.text ?? '',
      '@jun_r — warned on WhatsApp (maybe elsewhere too): please check WhatsApp, then decide'
   );
});

Deno.test('reminded twice: one team line, nothing sent to them, nobody turned down', async () => {
   const { svc, out, calls } = setup({ on: true, items: [], rejects: [], reminded_twice: [{ user_id: 'u4', username: 'ana_m' }] });
   const res = (await runSignupNoPapers(svc, {}, out)) as { reminded_twice: number; sent: number };
   assertEquals(
      calls.filter((c) => c.way !== 'team'),
      []
   );
   assertStringIncludes(calls.find((c) => c.way === 'team')?.text ?? '', '@ana_m — reminded twice, no papers: your call');
   assertEquals([res.reminded_twice, res.sent], [1, 0]);
});

Deno.test('reopened between the turn-down and the message: nothing is sent to them, saved with no channels', async () => {
   const { svc, out, calls } = setup({ on: true, items: [], rejects: ['u1'] }, { reject: { u1: 'rejected' }, waVerified: ['u1'] });
   out.reject = (() => Promise.resolve({ ok: false, summary: 'Not rejected: nothing to tell them.' })) as unknown as Senders['reject'];
   await runSignupNoPapers(svc, {}, out);
   assertEquals(
      calls.filter((c) => c.way === 'WhatsApp'),
      []
   );
   assertEquals(
      calls.find((c) => c.way === 'told'),
      { way: 'told', to: 'r-u1', text: '' }
   );
   assertStringIncludes(calls.find((c) => c.way === 'team')?.text ?? '', 'no longer turned down');
});

Deno.test('a run that died while telling: the team is asked to check them; nothing is sent again', async () => {
   const { svc, out, calls } = setup({ on: true, items: [], rejects: [] }, { stuck: [{ user_id: 'u4', username: 'lito_b' }] });
   await runSignupNoPapers(svc, {}, out);
   assertEquals(
      calls.filter((c) => c.way === 'reject' || c.way === 'WhatsApp'),
      []
   );
   assertStringIncludes(
      calls.find((c) => c.way === 'team')?.text ?? '',
      '@lito_b was turned down for missing papers but may not have been told'
   );
});

Deno.test('the run dies after Messenger took it: that is already saved, so it is never sent again', async () => {
   const { svc, out } = setup({ on: true, items: [item()], rejects: [] });
   let atPush: unknown = null;
   const row = () => (svc.rows.signup_no_papers_steps as Array<Record<string, unknown>>)[0];
   const dying = {
      ...out,
      push: (() => {
         atPush = { ways: row().ways, sent: Boolean(row().sent_at), result: row().result ?? null };
         return Promise.resolve({ sent: 0 });
      }) as unknown as Senders['push']
   };
   await runSignupNoPapers(svc, {}, dying);
   assertEquals(atPush, { ways: ['Messenger'], sent: true, result: null });
});

Deno.test('the void step failed: no sweep, nothing sent, nobody turned down', async () => {
   const { svc, out, calls, rpcCalls } = setup(
      { on: true, items: [item()], rejects: ['u9'] },
      { voidFails: true, reject: { u9: 'rejected' } }
   );
   const res = (await runSignupNoPapers(svc, {}, out)) as { ok: boolean };
   assertEquals([res.ok, calls.length, rpcCalls.some((c) => c.fn === 'signup_no_papers_sweep')], [false, 0, false]);
});

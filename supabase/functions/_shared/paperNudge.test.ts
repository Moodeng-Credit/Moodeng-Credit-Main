// deno test --no-check -A supabase/functions/_shared/paperNudge.test.ts
// Reminders for papers nobody else reminds about. Made-up people only; nothing here sends.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type NudgeItem, nudgeText, paperLines, runPaperNudge } from './paperNudge.ts';
import type { Senders } from './proofGuard.ts';

const item = (over: Partial<NudgeItem> = {}): NudgeItem => ({
   id: 'n1',
   user_id: 'u1',
   kind: 'link',
   proof_id: 'p1',
   token: 'tok123',
   step: 1,
   papers: [{ label: 'GCash or Maya history' }, { label: 'Proof of address.' }],
   asked_at: '2030-03-01T00:00:00Z',
   opened: true,
   until: '2030-03-15T00:00:00Z',
   ...over
});

type Sent = { to: string; text: string; url?: string; button?: string };
const setup = (items: NudgeItem[], opts: { fail?: string[]; person?: Record<string, unknown>; on?: boolean } = {}) => {
   const sent: Sent[] = [];
   const updates: Array<{ table: string; values: unknown; id: unknown }> = [];
   const rpcs: Array<[string, unknown]> = [];
   const person = { id: 'u1', email: 'ana@example.com', email_unsubscribed_at: null, chat_id: null, messenger_psid: 'm1', notif_account_activity: true, ...opts.person };
   // deno-lint-ignore no-explicit-any
   const svc: any = {
      rpc: (fn: string, args: unknown) => (rpcs.push([fn, args]), Promise.resolve({ data: { on: opts.on !== false, items }, error: null })),
      from: (table: string) => ({
         select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: person }) }) }),
         update: (values: unknown) => ({ eq: (_c: string, id: unknown) => (updates.push({ table, values, id }), Promise.resolve({ error: null })) })
      })
   };
   const no = (n: string) => (opts.fail ?? []).includes(n);
   const out = {
      push: (_s: unknown, _u: unknown, build: (l: string) => { body: string; url: string }) => {
         if (!no('push')) sent.push({ to: 'push', text: build('en').body, url: build('en').url });
         return Promise.resolve({ sent: no('push') ? 0 : 1 });
      },
      messenger: (_id: unknown, c: { text: string; card: { button: { title: string; url: string } } }) => {
         if (!no('messenger')) sent.push({ to: 'messenger', text: c.text, url: c.card.button.url, button: c.card.button.title });
         return Promise.resolve(no('messenger') ? { ok: false, reason: 'outside_window' } : { ok: true });
      },
      email: (_to: string, _s: string, text: string) => (no('email') ? Promise.reject(new Error('down')) : (sent.push({ to: 'email', text }), Promise.resolve({}))),
      telegram: (_chat: string, text: string) => (sent.push({ to: 'telegram', text }), Promise.resolve({})),
      discord: () => Promise.resolve({})
   } as unknown as Senders;
   return { svc, out, sent, updates, rpcs };
};

Deno.test('a link: every paper is named, the button goes to their own page', () => {
   const t = nudgeText(item())!;
   assertStringIncludes(t.body, 'We asked you for:\n• GCash or Maya history\n• Proof of address\n');
   assertEquals(t.url, 'https://moodeng.app/proof/tok123');
   assertEquals(t.button, 'Send my info');
   assertEquals(t.title, 'We are still waiting for this 📎');
   assertEquals(nudgeText(item({ opened: false }))!.title, 'We need a few things from you 📎');
   assertEquals(nudgeText(item({ opened: false, papers: [{ label: 'Where your pay arrives' }] }))!.title, 'We need one thing from you 📎');
});

Deno.test('a loan form left at the papers step: says it is saved, says why a paper did not count', () => {
   const t = nudgeText(item({ kind: 'draft', token: null, proof_id: null, until: null, papers: [{ label: 'Payslips for the whole month', code: 'wrong_paper' }, { label: 'Your electric bill' }] }))!;
   assertEquals(t.title, 'Your request is not sent yet 📎');
   assertStringIncludes(t.body, 'It is saved.');
   assertStringIncludes(t.body, '• Payslips for the whole month (what you sent was a different paper)\n• Your electric bill');
   assertEquals(t.url, 'https://moodeng.app/request-board?continue=1');
   assertEquals(t.button, 'Finish my request');
});

Deno.test('words: no promise of a loan, no "could not read", nothing about limits, no blanks', () => {
   const all = [
      nudgeText(item()),
      nudgeText(item({ step: 3 })),
      nudgeText(item({ kind: 'draft', token: null, step: 2, papers: [{ label: 'Your electric bill', code: 'unreadable' }] })),
      nudgeText(item({ kind: 'draft', token: null, step: 3, papers: [{ label: 'One month of GCash or bank history', code: 'no_money' }] }))
   ];
   const text = JSON.stringify(all);
   assert(!/approved|you will get|limit|could not read|couldn.t read|removed|rejected|null|undefined/i.test(text), text);
   // a money or odd-print reason is never put in a message
   assert(!/no_money|\(\)/.test(text));
});

Deno.test('the third one says it is the last, and until when their page is open (Manila date)', () => {
   const t = nudgeText(item({ step: 3, until: '2030-03-15T00:00:00Z' }))!;
   assertStringIncludes(t.body, 'This is our last reminder. Your page stays open until Mar 15.');
   assert(!nudgeText(item({ step: 2 }))!.body.includes('last reminder'));
});

Deno.test('more than four things: four lines and a count; nothing to name = no message', () => {
   const many = ['A', 'B', 'C', 'D', 'E', 'F'].map((label) => ({ label }));
   assertEquals(paperLines(many), ['• A', '• B', '• C', '• D', '• and 2 more']);
   assertEquals(nudgeText(item({ papers: [] })), null);
   assertEquals(nudgeText(item({ papers: [{ label: '  ' }] })), null);
   assertEquals(nudgeText(item({ token: null })), null);
});

Deno.test('dry: asks the database for a dry look, sends nothing, writes nothing', async () => {
   const { svc, out, sent, updates, rpcs } = setup([item({ id: null })], { on: false });
   const r = await runPaperNudge(svc, {}, out);
   assertEquals(rpcs, [['paper_nudge_sweep', { p_dry: true }]]);
   assertEquals(sent.length + updates.length, 0);
   assertEquals(r.dry, true);
   assertEquals(r.would?.[0].text?.url, 'https://moodeng.app/proof/tok123');
});

Deno.test('dry: names who is due but cannot be reached, so that a person can write to them', async () => {
   const { svc, out, sent, updates } = setup([], { on: false });
   const papers = [{ label: 'GCash or Maya history' }];
   svc.rpc = () => Promise.resolve({ data: { on: false, items: [], unreachable: [{ user_id: 'u9', kind: 'link', step: 1, papers, asked_at: '2030-03-01T00:00:00Z', opened: true }] }, error: null });
   const r = await runPaperNudge(svc, {}, out);
   assertEquals(r.would, []);
   assertEquals(r.unreachable, [{ kind: 'link', step: 1, user: 'u9', asked_at: '2030-03-01T00:00:00Z', opened: true, papers: ['• GCash or Maya history'] }]);
   assertEquals(sent.length + updates.length, 0);
});

Deno.test('first reminder: only the first way that takes it', async () => {
   const { svc, out, sent, updates } = setup([item()]);
   const r = await runPaperNudge(svc, { dry: false }, out);
   assertEquals(sent.map((s) => s.to), ['push']);
   assertEquals(updates, [{ table: 'paper_nudges', values: { ways: ['push'] }, id: 'n1' }]);
   assertEquals(r.done?.[0].ways, ['push']);
});

Deno.test('first reminder: no push and Messenger closed → email', async () => {
   const { svc, out, sent, updates } = setup([item()], { fail: ['push', 'messenger'] });
   await runPaperNudge(svc, { dry: false }, out);
   assertEquals(sent.map((s) => s.to), ['email']);
   assertStringIncludes(sent[0].text, 'Send my info: https://moodeng.app/proof/tok123');
   assertEquals(updates[0].values, { ways: ['email'] });
});

Deno.test('second reminder: every way they have', async () => {
   const { svc, out, sent } = setup([item({ step: 2 })], { person: { chat_id: 42 } });
   await runPaperNudge(svc, { dry: false }, out);
   assertEquals(sent.map((s) => s.to), ['push', 'messenger', 'telegram', 'email']);
   assertEquals(sent[1].button, 'Send my info');
});

Deno.test('no email for an unsubscribed or placeholder address; nobody reached is written down as empty', async () => {
   const a = setup([item()], { fail: ['push', 'messenger'], person: { email_unsubscribed_at: '2030-01-01T00:00:00Z' } });
   await runPaperNudge(a.svc, { dry: false }, a.out);
   assertEquals(a.sent.length, 0);
   assertEquals(a.updates[0].values, { ways: [] });
   const b = setup([item()], { fail: ['push'], person: { messenger_psid: null, email: 'not-an-email' } });
   await runPaperNudge(b.svc, { dry: false }, b.out);
   assertEquals(b.sent.length, 0);
   const c = setup([item()], { fail: ['push'], person: { messenger_psid: null, email: 'phone_0000@moodeng.app' } });
   await runPaperNudge(c.svc, { dry: false }, c.out);
   assertEquals(c.sent.length, 0);
});

Deno.test('Telegram only when they have a chat and did not turn account messages off', async () => {
   const off = setup([item({ step: 2 })], { person: { chat_id: 42, notif_account_activity: false } });
   await runPaperNudge(off.svc, { dry: false }, off.out);
   assert(!off.sent.some((s) => s.to === 'telegram'));
});

Deno.test('a failed way never stops the others, and the database error comes back', async () => {
   const { svc, out, sent } = setup([item({ step: 2 })], { fail: ['email'] });
   const r = await runPaperNudge(svc, { dry: false }, out);
   assertEquals(sent.map((s) => s.to), ['push', 'messenger']);
   assertEquals(r.ok, true);
   // deno-lint-ignore no-explicit-any
   const broken: any = { rpc: () => Promise.resolve({ data: null, error: { message: 'boom' } }) };
   assertEquals(await runPaperNudge(broken, { dry: false }, out), { ok: false, error: 'boom' });
});

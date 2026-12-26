// The run around betWhose.ts: what is loaded, what is saved, and that nobody is written to. Everybody here is made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { withChoices } from './betTalk.ts';
import { readWhose, runBetWhose, type WhoseDeps, whoseNow, withEarlier } from './betWhoseRun.ts';

const NOW = Date.parse('2026-12-20T04:00:00Z');
const bets = (holder: string | null = null) => ({
   id: 'd1',
   type: 'gcash',
   holder,
   rows: Array.from({ length: 6 }, (_, i) => ({
      date: '2026-12-10',
      amount: -50,
      balance: 1000 - 50 * (i + 1),
      description: 'Payment to Play Zone',
      source_text: `2026-12-10 01:0${i} AM Payment to Play Zone`
   }))
});
type Call = { fn: string; args: Record<string, unknown> };
const world = (over: Record<string, unknown> = {}) => {
   const calls: Call[] = [];
   const wrote: string[] = [];
   const loaded = {
      on: true,
      merchants: ['Play Zone'],
      contact: 'c1',
      name: 'Hippo Moo Sample',
      news_at: '2026-12-20T03:00:00Z',
      before: null,
      docs: [bets()],
      ...over
   };
   const query = (table: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'not', 'gt', 'order', 'limit']) q[m] = () => q;
      for (const m of ['insert', 'update', 'upsert', 'delete']) q[m] = () => (wrote.push(`${table}.${m}`), q);
      q.maybeSingle = () => Promise.resolve({ data: null, error: null });
      q.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done);
      return q;
   };
   const svc = {
      from: query,
      rpc: (fn: string, args: Record<string, unknown>) => {
         calls.push({ fn, args });
         const data = fn === 'bet_whose_load' ? loaded : fn === 'bet_whose_due' ? [{ user_id: 'u1', news_at: loaded.news_at }] : null;
         return Promise.resolve({ data, error: null });
      }
   };
   return { svc, calls, wrote, saved: () => calls.filter((c) => c.fn === 'bet_whose_save') };
};
const chat = [
   { at: '2026-12-19T01:00:00Z', fromPerson: false, text: 'Who made the betting payments?' },
   { at: '2026-12-19T01:05:00Z', fromPerson: true, text: 'My brother plays on this account' }
];
const deps = (over: Partial<WhoseDeps> = {}) => {
   const asked: string[] = [];
   const d: WhoseDeps = {
      read: () => Promise.resolve(chat as never),
      ai: (_f, _s, user) => {
         asked.push(user);
         return Promise.resolve({
            says: 'family',
            said: [{ line: 2, words: 'My brother plays on this account' }],
            money: 'own_play',
            pro: ['row'],
            con: [],
            clash: [],
            next: 'partner_account'
         });
      },
      ...over
   };
   return { d, asked };
};

Deno.test('a read is saved with one line for the team note, and nothing else is written', async () => {
   const w = world();
   const { d } = deps();
   const r = await readWhose(w.svc, 'u1', { now: NOW }, d);
   assertEquals(r.whose?.result, 'family');
   assertEquals(w.saved().length, 1);
   const { p_user, p_note, p_read_to } = w.saved()[0].args;
   assertEquals([p_user, p_read_to], ['u1', '2026-12-20T03:00:00Z']);
   assertStringIncludes(String(p_note), 'Whose betting');
   assertEquals(w.wrote, []);
});

Deno.test('dry saves nothing, off does nothing', async () => {
   const w = world({ on: false });
   const { d, asked } = deps();
   assertEquals(await readWhose(w.svc, 'u1', { now: NOW }, d), { off: true });
   assertEquals(asked.length, 0);
   const dry = await readWhose(w.svc, 'u1', { now: NOW, dry: true }, d);
   assertEquals([dry.whose?.result, w.saved().length], ['family', 0]);
   assertEquals(await runBetWhose(w.svc, { dry: true }, d), { ok: false, reason: 'dry needs ids' });
});

Deno.test('the same facts and words are not read twice', async () => {
   const first = world();
   const a = deps();
   await readWhose(first.svc, 'u1', { now: NOW }, a.d);
   const { p_whose, p_seen } = first.saved()[0].args;
   const again = world({ before: { whose: p_whose, seen: p_seen } });
   const b = deps();
   const r = await readWhose(again.svc, 'u1', { now: NOW }, b.d);
   assertEquals([r.same, b.asked.length, again.saved().length, again.saved()[0].args.p_note], [true, 0, 1, null]);
   // A new word from them: read again.
   const c = deps({
      read: () => Promise.resolve([...chat, { at: '2026-12-19T02:00:00Z', fromPerson: true, text: 'Sorry, it was me' }] as never)
   });
   await readWhose(again.svc, 'u1', { now: NOW }, c.d);
   assertEquals(c.asked.length, 1);
});

Deno.test('betting in a history of somebody else is not on this account', async () => {
   const w = world({ docs: [bets('Zed Other Person')] });
   const { d } = deps();
   assertEquals((await readWhose(w.svc, 'u1', { now: NOW }, d)).facts?.bets.n, 0);
});

Deno.test('no betting line and not a word: the AI is not asked', async () => {
   const w = world({ docs: [] });
   const { d, asked } = deps({ read: () => Promise.resolve([]) });
   assertEquals([(await readWhose(w.svc, 'u1', { now: NOW }, d)).whose, asked.length], [null, 0]);
   assertEquals(w.saved()[0].args.p_whose, null);
});

Deno.test('a chat or an AI that does not answer is tried later, and never saved as an answer', async () => {
   for (const over of [
      { read: () => Promise.resolve(null) },
      { ai: () => Promise.reject(new Error('down')) },
      { ai: () => Promise.resolve({}) }
   ] as Array<Partial<WhoseDeps>>) {
      const w = world();
      const r = await runBetWhose(w.svc, {}, deps(over).d);
      assertEquals([r.ok, w.saved().length], [true, 0]);
      assertEquals(w.calls.at(-1), { fn: 'bet_whose_failed', args: { p_user: 'u1', p_news: '2026-12-20T03:00:00Z' } });
      // In a post it is simply left out.
      assertEquals(await whoseNow(w.svc, 'u1', {}, deps(over).d), []);
   }
});

Deno.test('a post does not wait for a slow answer', async () => {
   const { d } = deps({ ai: () => new Promise((done) => setTimeout(() => done({}), 200)) });
   assertEquals(await whoseNow(world().svc, 'u1', { ms: 20 }, d), []);
   await new Promise((done) => setTimeout(done, 250));
   const lines = await whoseNow(world().svc, 'u1', {}, deps().d);
   assertStringIncludes(lines[0], 'their partner or family');
   assert(!lines.join(' ').includes('You decide'));
});

Deno.test('what they told us before stays when the chat has moved on', () => {
   const said = [{ words: 'I load accounts', where: 'Messenger', at: '2026-11-01T01:00:00Z' }];
   const line = { n: 1, who: 'them' as const, where: 'Messenger', at: '2026-12-01T01:00:00Z', text: 'hello' };
   assertEquals(
      withEarlier([line], { said } as never).map((l) => [l.n, l.text]),
      [
         [1, 'I load accounts'],
         [2, 'hello']
      ]
   );
   assertEquals(withEarlier([{ ...line, text: 'Yes I load  accounts there' }], { said } as never).length, 1);
});

Deno.test('a number they answered with is shown with the choice it stands for, and only then', () => {
   const line = (n: number, who: 'us' | 'them', text: string, where = 'Messenger') => ({ n, who, where, at: '2026-12-10T01:00:00Z', text });
   const ask = 'Who made these payments?\n\n1. I did\n2. Somebody else used my account';
   const last = (...t: Array<ReturnType<typeof line>>) => withChoices(t).at(-1)!.text;
   assertEquals(last(line(1, 'us', ask), line(2, 'them', ' 2 ')), '2 (Somebody else used my account)');
   assertEquals(last(line(1, 'us', ask), line(2, 'them', '3')), '3');
   assertEquals(last(line(1, 'us', ask), line(2, 'them', '2 of them')), '2 of them');
   // Our question came from another place, or something else was said last.
   assertEquals(last(line(1, 'us', ask, 'their page'), line(2, 'them', '2')), '2');
   assertEquals(last(line(1, 'us', ask), line(2, 'us', 'How many people live with you?'), line(3, 'them', '2')), '2');
   // A list of questions is not a list of choices.
   assertEquals(last(line(1, 'us', '1. Who did you pay?\n2. How many times?'), line(2, 'them', '2')), '2');
});

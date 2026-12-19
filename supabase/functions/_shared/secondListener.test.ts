import { assertEquals, assertRejects } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { compareHeard, moneyIn } from './heardCompare.ts';
import { listen, ListenerDown, listenDue, type ListenDeps, type ListenRow, MAX_TRIES, onSince, secondListen, secondListenRun } from './secondListener.ts';

// Everyone and everything here is made up.
const NOW = Date.parse('2026-12-20T06:00:00.000Z');
const SAID = 'Hi my name is Test Person, I work as a cashier at Sample Grocery in Quezon City and I earn 18,500 per month, paid every fifteenth.';
const row = (over: Partial<ListenRow> = {}): ListenRow => ({
   id: '00000000-0000-4000-8000-000000000001',
   name: 'Test Person',
   status: 'graded',
   graded_at: '2026-12-20T05:00:00.000Z',
   files_removed_at: null,
   answers: [
      { q: 'intro', video: 'tok/a.mp4', audio: 'tok/a.wav' },
      { q: 'job', text: 'Cashier' },
      { q: 'freetime', text: 'I watch movies' }
   ],
   grade: { graded_by: 'gemini-3.8-flash', answers: [{ q: 'intro', transcript: SAID }, { q: 'job', transcript: 'Cashier' }] },
   second_listen: null,
   ...over
});
const deps = (hear: () => Promise<string>, log: string[] = []): ListenDeps => ({
   now: () => NOW,
   sound: (p) => (log.push(p), Promise.resolve(new Uint8Array([1]))),
   hear
});

Deno.test('money: amounts only, never an age, a date or a year', () => {
   assertEquals(moneyIn('I am 28 years old, since May 25, 2026, I earn 33,850 per month'), [33850]);
   assertEquals(moneyIn('may sahod na 5, 900 pesos'), [5900]);
   assertEquals(moneyIn('₱20k a month and 450 daily'), [20000, 450]);
   assertEquals(moneyIn('twenty-eight thousand five hundred a month'), [28500]);
   assertEquals(moneyIn('28 thousand'), [28000]);
   assertEquals(moneyIn('paid every ten and twenty-five, I live at 120 Sample Street'), []);
   assertEquals(moneyIn('I earn 2000 weekly since 2024'), [2000]);
   assertEquals(moneyIn(null), []);
});

Deno.test('the same answer spelled a little differently is the same', () => {
   const r = compareHeard({ first: SAID, second: 'Hi, my name is Tess Pearson. I work as a casher at Sample Grocery in Quezon City, and I earn eighteen thousand five hundred per month. Paid every fifteenth.', name: 'Test Person' });
   assertEquals([r.result, r.why, r.pay.second], ['same', [], [18500]]);
});

Deno.test('another amount is different, a hair apart is not; typed pay settles it', () => {
   const at = (n: string) => compareHeard({ first: SAID, second: SAID.replace('18,500', n), typed: ['Cashier', '₱18,500 a month'] });
   assertEquals([at('18,600').result, at('13,500').why, at('13,500').typed_fits], ['same', ['pay'], 'first']);
   // Only one heard an amount.
   assertEquals(compareHeard({ first: SAID, second: SAID.replace('I earn 18,500 per month, ', '') }).why, ['pay']);
   // Two amounts said, one dropped by one AI: not a disagreement.
   assertEquals(compareHeard({ first: `${SAID} Basic is 16,000 pesos.`, second: SAID }).why, []);
   // Said per week, typed per month.
   const week = 'I fix motorcycles at Sample Garage in Cebu and my salary is';
   assertEquals(compareHeard({ first: `${week} 5,000 weekly`, second: `${week} 9,000 weekly`, typed: ['21,500 a month'] }).typed_fits, 'first');
});

Deno.test('another story is different; what they typed says which one', () => {
   const r = compareHeard({ first: SAID, second: 'I am living abroad with family, taking care of elderly people every weekend and holidays, 18,500 pesos', typed: ['Cashier'] });
   assertEquals([r.result, r.why, r.typed_fits], ['different', ['words'], 'first']);
});

Deno.test('one heard nothing: different when there was enough to hear, else no say', () => {
   assertEquals(compareHeard({ first: SAID, second: null }).why, ['words']);
   assertEquals(compareHeard({ first: null, second: SAID }).result, 'different');
   assertEquals(compareHeard({ first: 'My name is Test Person', second: 'My name is Tess', name: 'Test Person' }).result, 'cant_say');
   assertEquals(compareHeard({ first: null, second: null }).result, 'cant_say');
});

Deno.test('who is due: graded by Gemini, a video with its sound file, not heard yet', () => {
   assertEquals(listenDue(row()), true);
   assertEquals(listenDue(row({ grade: { graded_by: 'deepseek', answers: [{ q: 'intro', transcript: SAID }] } })), false);
   assertEquals(listenDue(row({ files_removed_at: '2026-12-20T05:30:00.000Z' })), false);
   // No sound file: never the video instead.
   assertEquals(listenDue(row({ answers: [{ q: 'intro', video: 'tok/a.mp4', audio: null }] })), false);
   // They typed over it: the typed words count.
   assertEquals(listenDue(row({ answers: [{ q: 'intro', video: 'tok/a.mp4', audio: 'tok/a.wav', text: 'typed' }] })), false);
});

Deno.test('a new grade compares again without listening again; a refused file stops after its tries', async () => {
   const log: string[] = [];
   const d = deps(() => Promise.resolve(SAID), log);
   const first = await secondListen(d, row());
   assertEquals([first.answers[0].result, first.answers[0].heard, log], ['same', SAID, ['tok/a.wav']]);
   const heard = row({ second_listen: first });
   assertEquals(listenDue(heard), false);
   const again = { ...heard, graded_at: '2026-12-20T05:45:00.000Z' };
   assertEquals(listenDue(again), true);
   assertEquals([(await secondListen(d, again)).graded_at, log.length], ['2026-12-20T05:45:00.000Z', 1]);

   const bad = deps(() => Promise.reject(new Error('400 bad file')));
   let r = row();
   for (let i = 0; i < MAX_TRIES; i++) {
      assertEquals(listenDue(r), true);
      r = { ...r, second_listen: await secondListen(bad, r) };
   }
   assertEquals([listenDue(r), r.second_listen!.answers, r.second_listen!.error], [false, [], '400 bad file']);
});

Deno.test('listen: sends only sound; no credit, a wrong key or no answer is their side, a refused file is the file', async () => {
   const sent: string[] = [];
   const reply = (status: number, body: unknown) => ((_u: string, i: RequestInit) => (sent.push(String(i.body)), Promise.resolve(new Response(JSON.stringify(body), { status })))) as unknown as typeof fetch;
   assertEquals(await listen('k', new Uint8Array([1, 2]), reply(200, { output: { text: ' hello ' } })), 'hello');
   assertEquals(await listen('k', new Uint8Array([1]), reply(200, { output: { sentence: { text: 'hey' } } })), 'hey');
   assertEquals(await listen('k', new Uint8Array([1]), reply(200, { output: {} })), '');
   assertEquals(sent[0].includes('data:audio/wav;base64,') && !sent[0].includes('video'), true);
   for (const [status, why] of [[403, 'AllocationQuota.FreeTierOnly'], [401, 'no'], [429, 'busy'], [500, 'oops'], [400, 'Invalid API-key'], [400, 'Arrearage']] as const)
      await assertRejects(() => listen('k', new Uint8Array([1]), reply(status, { message: why })), ListenerDown);
   const refused = await listen('k', new Uint8Array([1]), reply(400, { message: 'UNSUPPORTED_FORMAT' })).catch((e) => e);
   assertEquals([refused instanceof Error, refused instanceof ListenerDown], [true, false]);
   await assertRejects(() => listen('k', new Uint8Array([1]), (() => Promise.reject(new Error('timeout'))) as unknown as typeof fetch), ListenerDown);
});

/** Just enough database: one settings row, the rows, and what was saved. */
const world = (setting: string | null, rows: ListenRow[]) => {
   const saved: Array<Record<string, unknown>> = [];
   const from: string[] = [];
   const chain = (result: unknown) => {
      const c: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok) };
      for (const k of ['select', 'eq', 'order', 'limit', 'maybeSingle']) c[k] = () => c;
      c.gte = (_f: string, v: string) => (from.push(v), c);
      c.update = (v: Record<string, unknown>) => (saved.push(v), c);
      return c;
   };
   const svc = { from: (t: string) => chain(t === 'telegram_bot_settings' ? { data: setting == null ? null : { value: setting } } : { data: rows, error: null }) } as unknown as SupabaseClient;
   return { svc, saved, from };
};

Deno.test('the run: off sends nothing; on writes only second_listen; their side down saves nothing', async () => {
   assertEquals([onSince('off'), onSince(null), onSince('2026-12-19T09:00:00Z')], [null, null, '2026-12-19T09:00:00Z']);
   let heard = 0;
   const ok = deps(() => (heard++, Promise.resolve(SAID)));
   const off = world('off', [row()]);
   assertEquals([(await secondListenRun(off.svc, { now: NOW, deps: ok })).on, heard], [false, 0]);

   const on = world('2026-12-19T09:00:00Z', [row()]);
   const r = await secondListenRun(on.svc, { now: NOW, deps: ok });
   // Nobody graded before it was switched on.
   assertEquals([r.done, r.different, on.saved.map((s) => Object.keys(s)), on.from], [1, 0, [['second_listen']], ['2026-12-19T09:00:00.000Z']]);

   const dry = world('2026-12-19T09:00:00Z', [row()]);
   assertEquals([(await secondListenRun(dry.svc, { now: NOW, deps: ok, dry: true })).due, dry.saved.length, heard], [1, 0, 1]);

   const down = world('2026-12-19T09:00:00Z', [row(), row()]);
   const d = await secondListenRun(down.svc, { now: NOW, deps: deps(() => Promise.reject(new ListenerDown('403 no credit'))) });
   assertEquals([d.down, d.done, d.failed, down.saved.length], ['403 no credit', 0, 0, 0]);
});

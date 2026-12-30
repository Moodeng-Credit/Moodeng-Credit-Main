// Invented people and amounts only. The database here really filters, so a wrong filter in the runner shows.
import { assert, assertEquals } from 'jsr:@std/assert@1';

import { sendMessage, WEB_PAY_CHECK } from './proofRequests.ts';
import { type Deps, webPayAskRun } from './webPayAskRun.ts';
import { webMaybeDetail, webRuns } from './webPays.ts';

const NOON = Date.parse('2026-12-20T04:00:00Z');
const ago = (days: number) => new Date(NOON - days * 86_400_000).toISOString();
const ID = 'person-a-long-id';
const rows = [100, 1200, 50, 300, 75].map((a, i) => ({
   date: '2026-12-17',
   amount: -a,
   description: 'Online Payment - Web Pay',
   source_text: `Online Payment - Web Pay 8:${10 + i} PM ${a}.00`
}));
const flag = { code: 'gambling_maybe', severity: 'orange', detail: webMaybeDetail(webRuns(rows)) };
// deno-lint-ignore no-explicit-any
type Any = any;
const doc = (o: Any = {}) => ({ user_id: ID, status: 'done', decision: null, created_at: ago(1), flags: [flag], transactions: rows, ...o });
const user = (o: Any = {}) => ({
   id: ID,
   is_test: false,
   market: 'PH',
   account_status: 'active',
   loan_access_status: null,
   blocked_for_good_at: null,
   ghosted_at: null,
   messenger_psid: 'chat-a',
   ...o
});
const link = (o: Any = {}) => ({ user_id: ID, status: 'reviewed', created_by: 'Emma', created_at: ago(2), expires_at: ago(-10), ...o });

type World = { stop?: string | null | 'error'; on?: string | null; now?: number; team?: boolean; rpc?: 'no' | 'error'; broken?: string; db?: Record<string, Any[]> };
const world = (w: World = {}) => {
   const db: Record<string, Any[]> = {
      telegram_bot_settings: w.on === null ? [] : [{ key: 'web_pay_ask', value: w.on ?? 'on' }],
      income_documents: [doc()],
      document_scans: [],
      users: [user()],
      bet_whose: [],
      proof_requests: [],
      loans: [],
      ...w.db
   };
   const read: string[] = [];
   const made: Array<{ p_user: string; p_items: Any[] }> = [];
   const team: string[] = [];
   const asked: Any[] = [];
   const from = (table: string) => {
      read.push(table);
      let got = db[table];
      const keep = (f: (r: Any) => boolean) => ((got = got.filter(f)), q);
      const result = () => (w.broken === table ? { data: null, error: { message: 'down' } } : { data: got, error: null });
      const q: Any = {
         select: () => q,
         order: () => q,
         limit: (n: number) => ((got = got.slice(0, n)), q),
         eq: (k: string, v: unknown) => keep((r) => r[k] === v),
         is: (k: string, v: unknown) => keep((r) => (r[k] ?? null) === v),
         gt: (k: string, v: string) => keep((r) => r[k] > v),
         in: (k: string, v: unknown[]) => keep((r) => v.includes(r[k])),
         not: (k: string) => keep((r) => r[k.split('->').pop()!] != null),
         contains: (k: string, v: string) => keep((r) => JSON.parse(v).every((x: Any) => (r[k] ?? []).some((f: Any) => f.code === x.code))),
         maybeSingle: () => Promise.resolve({ ...result(), data: result().data?.[0] ?? null }),
         then: (ok: Any, no: Any) => Promise.resolve(result()).then(ok, no)
      };
      return q;
   };
   const rpc = (name: string, args: Any) => {
      if (name === 'web_pay_ask_stop') {
         asked.push(args);
         return Promise.resolve(w.stop === 'error' ? { data: null, error: { message: 'down' } } : { data: w.stop ?? null, error: null });
      }
      assertEquals(name, 'start_web_pay_proof');
      if (w.rpc === 'error') return Promise.resolve({ data: null, error: { message: 'down' } });
      if (w.rpc === 'no') return Promise.resolve({ data: null, error: null });
      made.push(args);
      db.proof_requests.push(link({ user_id: args.p_user, status: 'open', created_by: 'Web Pay check', created_at: ago(0) }));
      return Promise.resolve({ data: `link-${made.length}`, error: null });
   };
   const out: Deps = {
      now: () => w.now ?? NOON,
      teamStepIn: (_s: Any, contact: string, since: string) => (team.push(`${contact} ${since}`), Promise.resolve(w.team ?? false))
   };
   return { db, read, made, team, asked, run: (o: { dry?: boolean } = {}) => webPayAskRun({ from, rpc }, o, out) };
};
const NOTHING = { ok: true, asked: 0, held: 0, waiting: 0, stopped: 0, failed: 0 };

Deno.test('one link, once', async () => {
   const w = world();
   assertEquals(await w.run(), { ...NOTHING, asked: 1 });
   assertEquals([w.made[0].p_user, w.made[0].p_items.length, w.made[0].p_items[0].id], [ID, 1, 'web_pay_pdf']);
   assertEquals(w.asked, [{ p_user: ID, p_from: '2026-12-17', p_to: '2026-12-17' }]);
   assert(!('list' in w.made[0].p_items[0]));
   assertEquals(w.team, [`chat-a ${new Date(NOON - 2 * 3_600_000).toISOString()}`]);
   assertEquals(await w.run(), NOTHING);
   assertEquals(w.made.length, 1);
});

Deno.test('off unless the switch says exactly on: one read, nothing else', async () => {
   for (const on of [null, 'off', 'ON', 'true', '']) {
      const w = world({ on });
      assertEquals(await w.run(), { off: true });
      assertEquals([w.read, w.made, w.team], [['telegram_bot_settings'], [], []]);
   }
});

Deno.test('8:00 to 21:00 in Manila', async () => {
   const at = async (utc: string) => (await world({ now: Date.parse(`2026-12-20T${utc}Z`) }).run()).night === true;
   assertEquals([await at('00:00:00'), await at('12:59:59')], [false, false]);
   assertEquals([await at('13:00:00'), await at('23:59:59')], [true, true]);
});

Deno.test('nobody is asked who should not be', async () => {
   const cases: Record<string, Record<string, Any[]>> = {
      'old paper': { income_documents: [doc({ created_at: ago(8) })] },
      'declined paper': { income_documents: [doc({ decision: 'declined' })] },
      'turned down': { users: [user({ loan_access_status: 'rejected' })] },
      'blocked for good': { users: [user({ blocked_for_good_at: ago(1) })] },
      'betting by name, 20 days ago': {
         income_documents: [doc(), doc({ created_at: ago(20), flags: [{ code: 'gambling', severity: 'red' }] })]
      },
      'already read for betting': { bet_whose: [{ user_id: ID }] },
      'asked 59 days ago': { proof_requests: [link({ created_by: 'Web Pay check', created_at: ago(59) })] }
   };
   for (const [name, db] of Object.entries(cases)) {
      const w = world({ db });
      assertEquals(await w.run(), NOTHING, name);
      assertEquals(w.made, [], name);
   }
});

Deno.test('a loan request or another link is waiting: left out, so nothing is held or removed because of us', async () => {
   const request = { borrower_user_id: ID, loan_status: 'Requested', funded_at: null, created_at: ago(1) };
   for (const db of [
      { loans: [request] },
      { proof_requests: [link({ status: 'open' })] },
      { proof_requests: [link({ status: 'submitted' })] }
   ]) {
      const w = world({ db });
      assertEquals(await w.run(), { ...NOTHING, waiting: 1 });
      assertEquals(w.made, []);
   }
   for (const db of [
      { loans: [{ ...request, funded_at: ago(1) }] },
      { loans: [{ ...request, created_at: ago(8) }] },
      { proof_requests: [link()] },
      { proof_requests: [link({ status: 'open', expires_at: ago(1) })] }
   ])
      assertEquals((await world({ db }).run()).asked, 1);
});

Deno.test('the team is in the chat: held; without Messenger nobody looks, the link goes by push', async () => {
   const w = world({ team: true });
   assertEquals(await w.run(), { ...NOTHING, held: 1 });
   assertEquals(w.made, []);
   const none = world({ team: true, db: { users: [user({ messenger_psid: null })] } });
   assertEquals([(await none.run()).asked, none.team], [1, []]);
});

Deno.test('the database says no, or fails', async () => {
   assertEquals(await world({ rpc: 'no' }).run(), NOTHING);
   assertEquals(await world({ rpc: 'error' }).run(), { ...NOTHING, failed: 1 });
});

const many = (n: number) => {
   const ids = Array.from({ length: n }, (_, i) => `person-${i}`);
   return { income_documents: ids.map((user_id) => doc({ user_id })), users: ids.map((id) => user({ id, messenger_psid: `chat-${id}` })) };
};
Deno.test('five a run, the rest next time', async () => {
   const w = world({ db: many(7) });
   assertEquals((await w.run()).asked, 5);
   assertEquals((await w.run()).asked, 2);
   assertEquals(new Set(w.made.map((m) => m.p_user)).size, 7);
});

Deno.test('the one list says no: not asked, counted, and the dry look says which', async () => {
   for (const stop of ['pdf', 'locked', 'asked_3', 'unread', 'team', 'night']) {
      const w = world({ stop });
      assertEquals(await w.run(), { ...NOTHING, stopped: 1 }, stop);
      assertEquals(w.made, []);
      const r = (await w.run({ dry: true })) as Any;
      if (stop === 'night') assertEquals([r.would.length, r.not], [1, []]);
      else assertEquals([r.would, r.not], [[], [{ user: 'person-a', run: { d: '2026-12-17', n: 5, php: 1725 }, stop }]]);
   }
   // Not known = not asked.
   const w = world({ stop: 'error' });
   assertEquals([await w.run(), w.made], [{ ...NOTHING, failed: 1 }, []]);
});

Deno.test('a week of small ones in a sign-up history: asked, with the days the PDF has to show', async () => {
   const scan = { user_id: ID, origin: 'intake_card', created_at: ago(1), web_pays: [{ d: '2026-12-14', to: '2026-12-17', n: 4, php: 40 }] };
   const w = world({ db: { income_documents: [], document_scans: [scan] } });
   assertEquals((await w.run()).asked, 1);
   assertEquals(w.made[0].p_items[0].run, { from: '2026-12-14', to: '2026-12-17' });
   const r = (await world({ db: { income_documents: [], document_scans: [scan] } }).run({ dry: true })) as Any;
   assertEquals(r.would[0].why, '3 or more within 7 days, seen on another read (sign-up, statement or link)');
});

Deno.test('dry: who, the item and the message, also when off and at night; nothing is made', async () => {
   const w = world({ on: null, now: Date.parse('2026-12-20T15:00:00Z') });
   const r = (await w.run({ dry: true })) as Any;
   assertEquals([r.switch, r.night, r.would.length], ['off', true, 1]);
   assertEquals([r.would[0].user, r.would[0].run], ['person-a', { d: '2026-12-17', n: 5, php: 1725 }]);
   assertEquals(r.would[0].why, '3 or more on one day, seen on a paper sent as proof');
   assertEquals(r.would[0].message, sendMessage([r.would[0].item], null, WEB_PAY_CHECK));
   assertEquals([w.made, w.db.proof_requests], [[], []]);
   assertEquals(((await world({ db: many(7) }).run({ dry: true })) as Any).would.length, 7);
});

Deno.test('something can not be read: nobody is asked, and it does not throw', async () => {
   for (const broken of ['telegram_bot_settings', 'income_documents', 'document_scans', 'users', 'bet_whose', 'proof_requests', 'loans']) {
      const w = world({ broken });
      assertEquals((await w.run()).ok, false, broken);
      assertEquals(w.made, [], broken);
   }
});

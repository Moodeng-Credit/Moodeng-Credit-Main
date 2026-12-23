// Someone in the same home as a person turned down for sending no papers (George 2026-12-15): on hold, told once, the
// team told once; never blocked for good. Made-up people only; nothing leaves this machine.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { listCallSlots } from './callBooking.ts';
import { fakeSvc } from './fakeSvc.test-helper.ts';
import { autoBlockLinked, countedRiskFacts, linkedRedFlag, linkedSweep, loadCountedLinks } from './linkedAccounts.ts';
import { releaseLinkedHolds } from './linkedHold.ts';
import { HOLD_TEXT, holdKindOf, holdTextOf, HOME_HOLD_TEXT, linkedHoldKind } from './linkedHoldGate.ts';
import { reopenLoanAccess } from './loanAccess.ts';

type Link = { user_id: string; username: string; status: string; via: string[]; bad: boolean; why: string };
const HOME = ['same home internet'];
const ana = (over: Partial<Link> = {}): Link => ({
   user_id: 'ana',
   username: 'ana_r',
   status: 'rejected',
   via: HOME,
   bad: true,
   why: 'rejected',
   ...over
});
const ben = { user_id: 'ben', username: 'ben_b', via: HOME, funded: 1, on_time: 0, late: 0, overdue: false };

/** Maria (new, same home) and Ana (turned down for `reason`). `settle` runs the 30-minute sweep twice. */
const world = (
   reason: string | null,
   o: {
      links?: Link[];
      holders?: unknown[];
      me?: Record<string, unknown>;
      other?: Record<string, unknown>;
      alerts?: Record<string, unknown>[];
      mode?: string;
   } = {}
) => {
   const person = (id: string, name: string, over: Record<string, unknown> = {}) => ({
      id,
      username: id === 'maria' ? 'maria_s' : 'ana_r',
      display_name: name,
      facebook_name: null,
      is_test: false,
      user_role: 'borrower',
      market: 'PH',
      loan_access_status: 'none',
      loan_access_reject_reason: null,
      ghosted_at: null,
      ghosted_by: null,
      chat_id: null,
      created_at: new Date().toISOString(),
      ...over
   });
   const base = fakeSvc({
      users: [
         person('maria', 'Maria Santos', { chat_id: '777', ...o.me }),
         person('ana', 'Ana Reyes', {
            created_at: '2026-01-01',
            loan_access_status: 'rejected',
            loan_access_reject_reason: reason,
            ...o.other
         })
      ],
      loans: [],
      linked_account_alerts: o.alerts ?? [],
      telegram_bot_settings: [
         { key: 'linked_new_hold', value: o.mode ?? 'hold' },
         { key: 'kyc_alert_chat_id', value: '-100' }
      ]
   });
   const links = { value: o.links ?? ([ana()] as Link[] | null) };
   const rpc = (fn: string, args?: unknown) =>
      fn === 'linked_accounts'
         ? Promise.resolve(
              (args as { p_user: string }).p_user !== 'maria'
                 ? { data: [], error: null }
                 : links.value
                   ? { data: links.value, error: null }
                   : { data: null, error: { message: 'down' } }
           )
         : Promise.resolve({ data: fn === 'linked_hold_links' ? (o.holders ?? []) : null, error: null });
   const svc = {
      ...base,
      rpc,
      from: (t: string) => {
         const b = base.from(t) as Record<string, (...a: unknown[]) => unknown>;
         b.or = () => b;
         b.like = () => b.eq('ghosted_by', 'nobody');
         b.lt = () => b;
         // The stand-in has no real upsert: one row per person, merged.
         b.upsert = (v: unknown) => {
            const row = v as Record<string, unknown>;
            const rows = (base.rows[t] ??= []);
            const had = rows.find((r) => r.user_id === row.user_id);
            if (had) Object.assign(had, row);
            else rows.push({ ...row });
            return Promise.resolve({ data: null, error: null });
         };
         return b;
      }
   };
   // deno-lint-ignore no-explicit-any
   return {
      svc: svc as any,
      rows: base.rows as Record<string, Record<string, unknown>[]>,
      links,
      alert: () => base.rows.linked_account_alerts.find((r) => r.user_id === 'maria'),
      maria: () => base.rows.users[0] as Record<string, unknown>
   };
};

/** Runs `fn` with Telegram caught: [chat, text] of everything sent. */
const caught = async (fn: () => Promise<unknown>): Promise<Array<[string, string]>> => {
   const sent: Array<[string, string]> = [];
   const real = globalThis.fetch;
   const env = { TELEGRAM_API_URL: Deno.env.get('TELEGRAM_API_URL'), TELEGRAM_BOT_TOKEN: Deno.env.get('TELEGRAM_BOT_TOKEN') };
   Deno.env.set('TELEGRAM_API_URL', 'http://127.0.0.1:9/telegram');
   Deno.env.set('TELEGRAM_BOT_TOKEN', 'test');
   globalThis.fetch = ((_u: string, init?: RequestInit) => {
      try {
         const b = JSON.parse(String(init?.body ?? '{}'));
         if (b.text) sent.push([String(b.chat_id), b.text + (b.reply_markup ? ' [button]' : '')]);
      } catch {
         // not a Telegram message
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 }));
   }) as typeof fetch;
   try {
      await fn();
   } finally {
      globalThis.fetch = real;
      for (const [k, v] of Object.entries(env)) v == null ? Deno.env.delete(k) : Deno.env.set(k, v);
   }
   return sent;
};
const to = (sent: Array<[string, string]>, chat: string) => sent.filter(([c]) => c === chat).map(([, t]) => t);

Deno.test('housemate of someone turned down for no papers: held, told once, the team told once, never blocked', async () => {
   const w = world('no_papers');
   const sent = await caught(async () => {
      await linkedSweep(w.svc);
      await linkedSweep(w.svc);
   });
   assert(w.alert()?.hold_at);
   assertEquals([w.maria().loan_access_status, w.maria().ghosted_at], ['none', null]);
   assertEquals(to(sent, '777'), [
      'Not yet 🦛\n\nWe start with one borrower per home, and someone in your home already applied. Our team will check and message you.'
   ]);
   const team = to(sent, '-100');
   assertEquals(team.length, 1);
   assertStringIncludes(team[0], '⏸️ On hold: @maria_s. Same home as @ana_r, who was turned down for sending no papers.');
   assertStringIncludes(team[0], 'same home internet');
   assertStringIncludes(team[0], 'They were told one borrower per home');
   assertStringIncludes(team[0], '/reopen @maria_s to let them continue, or reject');
});

Deno.test('while held: no call times on any channel, with the matching words', async () => {
   const w = world('no_papers');
   await caught(() => linkedSweep(w.svc));
   const r = await listCallSlots(w.svc, { id: 'maria', email: null } as never, 'Asia/Manila');
   assertEquals([r.body.error, r.body.hold], ['on_hold', 'home']);
   assertEquals(holdTextOf(r.body.hold), HOME_HOLD_TEXT);
   assert(!/ana|reject|turned down|repaid/i.test(HOME_HOLD_TEXT));
});

Deno.test('the hold stays while the link is there; a lookup that fails lets nobody go', async () => {
   const w = world('no_papers');
   await caught(() => linkedSweep(w.svc));
   const sent = await caught(async () => {
      await releaseLinkedHolds(w.svc);
      w.links.value = null;
      await releaseLinkedHolds(w.svc);
   });
   assertEquals([w.alert()?.hold_released_at ?? null, sent.length], [null, 0]);
});

Deno.test('/reopen lets them go for good: told they can book, never held or flagged again', async () => {
   const w = world('no_papers');
   await caught(() => linkedSweep(w.svc));
   const sent = await caught(async () => {
      assertEquals((await reopenLoanAccess(w.svc, 'maria', 'Emma')).ok, true);
      await linkedSweep(w.svc);
   });
   assertEquals(await linkedHoldKind(w.svc, 'maria'), null);
   assertEquals(to(sent, '777').length, 1);
   assertEquals(to(sent, '-100'), []);
   assertEquals([w.maria().loan_access_status, linkedRedFlag(await loadCountedLinks(w.svc, 'maria'))], ['none', null]);
});

Deno.test('both kinds of link: one hold, one message with the existing words, both in the team line', async () => {
   const w = world('no_papers', { holders: [ben] });
   const sent = await caught(() => linkedSweep(w.svc));
   assertEquals(to(sent, '777').length, 1);
   assertStringIncludes(to(sent, '777')[0], 'Once the first one has repaid on time');
   const team = to(sent, '-100');
   assertEquals(team.length, 1);
   assertStringIncludes(team[0], '@ben_b');
   assertStringIncludes(team[0], '@ana_r');
   assertEquals(await linkedHoldKind(w.svc, 'maria'), 'new');
});

Deno.test('the same person on a second account is still turned down, not held', async () => {
   // A person-level link; or the same home and the same name.
   for (const o of [
      { links: [ana({ via: ['same Facebook'] })] },
      { me: { display_name: 'Clara Santos Cruz' }, other: { display_name: 'Clara Cruz' } }
   ]) {
      const w = world('no_papers', o);
      const sent = await caught(() => linkedSweep(w.svc));
      assertEquals(
         [w.maria().loan_access_status, w.maria().loan_access_reject_reason, w.alert()?.hold_at ?? null],
         ['rejected', 'linked_account', null]
      );
      assert(!to(sent, '777').some((t) => t.includes('Not yet')));
   }
});

Deno.test('a really bad link still blocks first, even next to a no-papers one', async () => {
   const w = world('no_papers', { links: [ana(), ana({ user_id: 'carl', username: 'carl', why: 'loan overdue', status: 'approved' })] });
   assertEquals((await autoBlockLinked(w.svc, 'maria', { dry: true }))?.done, 'would_block');
   assertEquals(await autoBlockLinked(world('no_papers').svc, 'maria', { dry: true }), null);
});

Deno.test('gambling, no_income and team-rejected housemates: unchanged (no hold)', async () => {
   for (const reason of ['gambling', 'no_income']) {
      const w = world(reason);
      const sent = await caught(() => linkedSweep(w.svc));
      assertEquals([w.alert()?.hold_at ?? null, w.maria().loan_access_status, to(sent, '777')], [null, 'none', []]);
      // Still the team's ⚠️ and a red flag, as before.
      assertStringIncludes(to(sent, '-100')[0], '⚠️ New account @maria_s is linked to a bad account');
      assert(linkedRedFlag(await loadCountedLinks(w.svc, 'maria')));
   }
   assertEquals((await autoBlockLinked(world(null).svc, 'maria', { dry: true }))?.done, 'would_block');
});

Deno.test('no no-papers rejection around: the new-borrower hold says and does what it did', async () => {
   const w = world(null, { links: [], holders: [ben] });
   const sent = await caught(() => linkedSweep(w.svc));
   assertEquals(to(sent, '-100'), [
      [
         '⏸️ On hold: @maria_s — linked to someone who is still new:',
         '• @ben_b — same home internet (1 loan, 0 repaid on time)',
         `They were told "one borrower per home, we'll message you". Lifted on its own once that borrower has a strong record.`,
         'Let them go now: /reopen @maria_s'
      ].join('\n')
   ]);
   assertEquals(holdTextOf(await linkedHoldKind(w.svc, 'maria')), HOLD_TEXT);
   const none = world(null, { links: [] });
   assertEquals(await caught(() => linkedSweep(none.svc)), []);
});

Deno.test('the same skips as the new-borrower hold', async () => {
   const at = '2026-12-01T00:00:00Z';
   for (const o of [
      { me: { is_test: true } },
      { me: { user_role: 'lender' } },
      { me: { loan_access_status: 'approved' } },
      { mode: 'off' },
      { alerts: [{ user_id: 'maria', team_cleared_at: at }] },
      { alerts: [{ user_id: 'maria', hold_at: at, hold_released_at: at, hold_detail: [ben] }] }
   ]) {
      const w = world('no_papers', o);
      const before = w.alert()?.hold_at ?? null;
      const sent = await caught(() => linkedSweep(w.svc));
      assertEquals([w.alert()?.hold_at ?? null, to(sent, '777')], [before, []], JSON.stringify(o));
   }
});

Deno.test('a no-papers link is no red flag and no risk-check stop for a different person, but is for the same one', async () => {
   const w = world('no_papers');
   assertEquals(linkedRedFlag(await loadCountedLinks(w.svc, 'maria')), null);
   const facts = {
      linked_bad: [{ other: 'ana_r', via: HOME, why: 'rejected' }],
      shared_with: [{ user_id: 'ana', username: 'ana_r', status: 'rejected' }]
   };
   assertEquals(await countedRiskFacts(w.svc, 'maria', facts), {
      linked_bad: null,
      shared_with: [{ user_id: 'ana', username: 'ana_r', status: 'no papers sent' }]
   } as never);
   const same = world('no_papers', { links: [ana({ via: ['same wallet'] })] });
   assert(linkedRedFlag(await loadCountedLinks(same.svc, 'maria')));
   assertEquals(await countedRiskFacts(same.svc, 'maria', facts), facts);
});

// Ana is turned down on day 7 or later: Maria, at home, signed up 10 days ago and is no new account any more.
const olderHousemate = (
   o: NonNullable<Parameters<typeof world>[1]> & { step?: boolean; stepAt?: string } = {},
   reason: string | null = 'no_papers'
) => {
   const w = world(reason, { ...o, me: { created_at: new Date(Date.now() - 10 * 86_400_000).toISOString(), ...o.me } });
   const inner = w.svc.rpc;
   const status = o.me?.loan_access_status ?? 'none';
   w.svc.rpc = (fn: string, args?: unknown) =>
      fn === 'linked_accounts' && (args as { p_user: string }).p_user === 'ana'
         ? Promise.resolve({ data: [{ user_id: 'maria', username: 'maria_s', status, via: HOME, bad: false, why: '' }], error: null })
         : inner(fn, args);
   w.rows.signup_no_papers_steps =
      o.step === false ? [] : [{ user_id: 'ana', step: 'reject', claimed_at: o.stepAt ?? new Date().toISOString() }];
   return w;
};

Deno.test('a housemate who signed up long before the turn-down: held too, told once', async () => {
   const w = olderHousemate();
   const sent = await caught(async () => {
      await linkedSweep(w.svc);
      await linkedSweep(w.svc);
   });
   assert(w.alert()?.hold_at);
   assertEquals([to(sent, '777').length, to(sent, '-100').length], [1, 1]);
   assertStringIncludes(to(sent, '-100')[0], 'Same home as @ana_r, who was turned down for sending no papers.');
});

Deno.test('older housemate: a really bad link blocks and the same person is turned down, before any hold', async () => {
   const bad = olderHousemate({ links: [ana(), ana({ user_id: 'carl', username: 'carl', why: 'loan overdue', status: 'approved' })] });
   const r = (await linkedSweep(bad.svc, { dry: true })) as { blocked: unknown[]; held: unknown[] };
   assertEquals([r.blocked.length, r.held.length], [1, 0]);
   const same = olderHousemate({ links: [ana({ via: ['same Facebook'] })] });
   await caught(() => linkedSweep(same.svc));
   assertEquals([same.maria().loan_access_reject_reason, same.alert()?.hold_at ?? null], ['linked_account', null]);
});

Deno.test('older housemate: nothing without a recent no-papers turn-down, after a /reopen of Ana, or once approved', async () => {
   const cases = {
      'no turn-down': olderHousemate({ step: false }),
      'long ago': olderHousemate({ stepAt: '2026-11-01T00:00:00Z' }),
      gambling: olderHousemate({}, 'gambling'),
      reopened: olderHousemate({ other: { loan_access_status: 'none', loan_access_reject_reason: null } }),
      approved: olderHousemate({ me: { loan_access_status: 'approved' } })
   };
   for (const [name, w] of Object.entries(cases)) {
      assertEquals(await caught(() => linkedSweep(w.svc)), [], name);
      assertEquals(w.alert() ?? null, null, name);
   }
});

Deno.test('the no-papers links cannot be read: someone behind a new borrower is still held', async () => {
   const w = world(null, { holders: [ben] });
   w.links.value = null;
   const sent = await caught(() => linkedSweep(w.svc));
   assert(w.alert()?.hold_at);
   assertStringIncludes(to(sent, '777')[0], 'Once the first one has repaid on time');
});

Deno.test('which hold it is: only no-papers links = home; anything else = new', () => {
   assertEquals(
      [holdKindOf([{ no_papers: true }]), holdKindOf([{ no_papers: true }, {}]), holdKindOf(null), holdKindOf([])],
      ['home', 'new', 'new', 'new']
   );
});

Deno.test('warning only (the live setting): nobody is held or told, the team is warned once, call times stay open', async () => {
   for (const o of [{ holders: [ben], links: [] }, {}]) {
      const w = world('no_papers', { ...o, mode: 'observe' });
      const sent = await caught(async () => {
         await linkedSweep(w.svc);
         await linkedSweep(w.svc);
      });
      assertEquals([w.alert()?.hold_at ?? null, await linkedHoldKind(w.svc, 'maria'), to(sent, '777')], [null, null, []]);
      const team = to(sent, '-100');
      assertEquals(team.length, 1);
      assertStringIncludes(team[0], '⚠️ Same home: @maria_s');
      assertStringIncludes(team[0], 'Nothing was stopped');
   }
});

Deno.test('warning only: an old hold opens quietly, unless the other account is a bad one', async () => {
   const held = [{ user_id: 'maria', hold_at: '2026-12-01T00:00:00Z', hold_detail: [ben] }];
   const w = world(null, { mode: 'observe', links: [], holders: [ben], alerts: structuredClone(held) });
   const sent = await caught(() => releaseLinkedHolds(w.svc));
   assert(w.alert()?.hold_released_at);
   assertEquals([to(sent, '777').length, to(sent, '-100').length], [0, 1]);
   const bad = world(null, { mode: 'observe', links: [ana({ why: 'loan overdue' })], alerts: structuredClone(held) });
   await caught(() => releaseLinkedHolds(bad.svc));
   assertEquals(bad.alert()?.hold_released_at ?? null, null);
});

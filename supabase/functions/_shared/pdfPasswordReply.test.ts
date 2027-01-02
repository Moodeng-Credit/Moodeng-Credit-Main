// A locked PDF's password typed in Messenger must reach exactly one place: the in-memory try on the PDF
// (kyc-cross-check {pdf_password_try}). Everything else (database writes, Telegram, Discord/widget ticket, SendPulse,
// AI calls, console) is recorded here and searched for a canary password. Made-up people only.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

for (const [k, v] of Object.entries({
   SUPABASE_URL: 'https://stub.supabase.test',
   SUPABASE_SERVICE_ROLE_KEY: 'service-key',
   ADMIN_API_TOKEN: 'admin-token',
   TELEGRAM_API_TOKEN: 'tg-token',
   TEAM_TELEGRAM_CHAT_ID: '-100',
   SENDPULSE_API_KEY: 'sp-key',
   DEEPSEEK_API_KEY: 'ds-key',
   WEB_BASE_URL: 'https://widget.stub.test'
})) Deno.env.set(k, v);

const { gatePasswordReply, handleHiddenPasswordReply, PASSWORD_HIDDEN } = await import('./pdfPasswordReply.ts');
const { copyUnlockReply, tryPdfPassword } = await import('./lockedPdfAsk.ts');
const { parseSendPulseEvents } = await import('./sendpulseEvents.ts');

const CANARY = 'Zq7canary1990';
const USER = '00000000-0000-4000-8000-000000000001';
const PS = '00000000-0000-4000-8000-0000000000a1';
const PSID = 'psid-test-1';

// ── recorders ──────────────────────────────────────────────────────────────────────────────────────────────
type Rec = { kind: string; detail: string };
let seen: Rec[] = [];
const rec = (kind: string, detail: unknown) => seen.push({ kind, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) ?? '' });

type Fixture = (table: string, ops: Array<[string, unknown[]]>) => unknown;
const fakeSvc = (fixture: Fixture, files: Record<string, Uint8Array<ArrayBuffer>> = {}) => {
   const builder = (table: string) => {
      const ops: Array<[string, unknown[]]> = [];
      const result = () => {
         const write = ops.find(([m]) => ['insert', 'update', 'upsert', 'delete'].includes(m));
         if (write) rec(`db.${write[0]}:${table}`, write[1]);
         const data = fixture(table, ops);
         return { data: data ?? null, error: null, count: Array.isArray(data) ? data.length : 0 };
      };
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'neq', 'in', 'not', 'is', 'gte', 'gt', 'lt', 'lte', 'order', 'limit', 'contains', 'filter', 'or', 'insert', 'update', 'upsert', 'delete', 'range', 'match', 'ilike', 'like']) {
         b[m] = (...args: unknown[]) => {
            ops.push([m, args]);
            return b;
         };
      }
      b.maybeSingle = () => Promise.resolve(result()).then((r) => ({ ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data }));
      b.single = b.maybeSingle;
      b.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad);
      return b;
   };
   return {
      from: (table: string) => builder(table),
      rpc: (name: string, args: unknown) => {
         rec(`db.rpc:${name}`, args);
         return Promise.resolve({ data: null, error: null });
      },
      storage: {
         from: () => ({
            download: (path: string) => Promise.resolve(files[path] ? { data: new Blob([files[path]], { type: 'application/pdf' }), error: null } : { data: null, error: { message: 'missing' } })
         })
      }
   };
};

const realFetch = globalThis.fetch;
const stubFetch = () => {
   globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      rec(`fetch:${new URL(url).host}${new URL(url).pathname}`, `${url} ${typeof init?.body === 'string' ? init.body : ''}`);
      const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
      if (url.includes('api.telegram.org')) return json({ ok: true, result: { message_id: 77 } });
      if (url.includes('deepseek')) return json({ error: 'stubbed' }, 500);
      if (url.includes('/rest/v1/')) return json([]);
      return json({ ok: true, success: true, data: [] });
   }) as typeof fetch;
};
const consoleSpy = () => {
   const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
   for (const k of Object.keys(orig) as Array<keyof typeof orig>) console[k] = (...a: unknown[]) => rec(`console.${k}`, a.map((x) => (x instanceof Error ? x.message : String(x))).join(' '));
   return () => Object.assign(console, orig);
};
const run = async (fn: () => Promise<void>) => {
   seen = [];
   stubFetch();
   const restore = consoleSpy();
   try {
      await fn();
   } finally {
      restore();
      globalThis.fetch = realFetch;
   }
};
/** Where the canary went. */
const leaks = () => seen.filter((r) => r.detail.includes(CANARY));

// ── fixtures ───────────────────────────────────────────────────────────────────────────────────────────────
const askedAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const world = (opts: { askedHoursAgo?: number | null; incomeDocAsk?: boolean; unlocked?: boolean; rejected?: boolean } = {}): Fixture => (table, ops) => {
   const asked = opts.askedHoursAgo === undefined ? 1 : opts.askedHoursAgo;
   if (table === 'users') {
      const byPsid = ops.some(([m, a]) => m === 'eq' && a[0] === 'messenger_psid');
      return byPsid ? [{ id: USER, facebook_name: 'Test Borrower', video_call_starts_at: null }] : [{ id: USER, messenger_psid: PSID, preferred_locale: 'en', market: 'PH', username: 'test_b1', display_name: 'Test Borrower', email: 'b1@example.test', cs: 15 }];
   }
   if (table === 'pre_screenings') {
      if (asked === null) return [];
      return [
         {
            id: PS,
            name: 'Test Borrower',
            user_id: USER,
            team_decision: opts.rejected ? 'not_fit' : null,
            team_card: { chat: -100, msg: 5 },
            grade: { pdf_locked: true, pdf_unlock_asked_at: askedAgo(asked), ...(opts.unlocked ? { pdf_unlocked_at: askedAgo(0.5) } : {}) },
            income_files: [{ path: 'ps/statement.pdf', name: 'statement.pdf', mime: 'application/pdf' }]
         }
      ];
   }
   if (table === 'income_documents') return opts.incomeDocAsk ? [{ id: 'doc-1' }] : [];
   if (table === 'widget_conversations') return [{ id: 'conv-1', token: 'tok', status: 'open', last_message_at: null }];
   if (table === 'messenger_contacts') return [];
   if (table === 'telegram_bot_settings') return [{ key: 'kyc_alert_chat_id', value: '-100' }];
   return [];
};
const typedEvent = (text: string, extra: Record<string, unknown> = {}) =>
   parseSendPulseEvents({
      service: 'messenger',
      title: 'incoming_message',
      contact: { id: PSID, name: 'Test Borrower', last_message: text, variables: {} },
      info: { message: { channel_data: { message: { text } } } },
      date: Date.now(),
      ...extra
   })[0];

// ── the gate ──────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('gate: a password-looking reply during an open ask comes back hidden, the text only as `secret`', async () => {
   await run(async () => {
      const gate = await gatePasswordReply(fakeSvc(world()), typedEvent(CANARY));
      assertEquals(gate.secret, CANARY);
      assertEquals(gate.event.text, PASSWORD_HIDDEN);
      assert(!JSON.stringify(gate.event).includes(CANARY), 'the hidden event carries no trace of it');
      assertEquals(gate.ask?.prescreen?.tryIt, true);
   });
   assertEquals(leaks(), []);
});

Deno.test('gate: no ask open → unchanged; not password-shaped → unchanged (no lookup at all)', async () => {
   await run(async () => {
      const none = await gatePasswordReply(fakeSvc(world({ askedHoursAgo: null })), typedEvent(CANARY));
      assertEquals(none.secret, null);
      assertEquals(none.event.text, CANARY);
      const old = await gatePasswordReply(fakeSvc(world({ askedHoursAgo: 80 })), typedEvent(CANARY));
      assertEquals(old.secret, null);
      let looked = false;
      const plain = await gatePasswordReply(fakeSvc(() => ((looked = true), [])), typedEvent('SPIN'));
      assertEquals([plain.secret, plain.event.text, looked], [null, 'SPIN', false]);
   });
});

Deno.test('gate fails closed: a lookup that errors hides a password-shaped message (nothing tried), never stores it in clear', async () => {
   const erroring = (failOn: string) => {
      const base = fakeSvc(world({ askedHoursAgo: null }));
      return {
         ...base,
         from: (table: string) =>
            table === failOn
               ? new Proxy({}, { get: (_t, k) => (k === 'then' ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'boom' } }).then(ok) : () => erroring(failOn).from(table)) })
               : base.from(table)
      };
   };
   await run(async () => {
      for (const table of ['users', 'pre_screenings', 'income_documents']) {
         const gate = await gatePasswordReply(erroring(table), typedEvent(CANARY));
         assertEquals([gate.secret, gate.event.text, gate.ask?.unsure, gate.ask?.prescreen ?? null], [CANARY, PASSWORD_HIDDEN, true, null], table);
         await handleHiddenPasswordReply(fakeSvc(world({ askedHoursAgo: null })), { ...gate, secret: gate.secret!, ask: gate.ask! });
      }
      // a plain message is never held back by a failed lookup
      const plain = await gatePasswordReply(erroring('users'), typedEvent('When is my call?'));
      assertEquals(plain.event.text, 'When is my call?');
   });
   assertEquals(leaks(), []);
});

Deno.test('gate: a returned income document ("reply with the password") also opens the hide, with nothing to try', async () => {
   await run(async () => {
      const gate = await gatePasswordReply(fakeSvc(world({ askedHoursAgo: null, incomeDocAsk: true })), typedEvent(CANARY));
      assertEquals(gate.secret, CANARY);
      assertEquals(gate.ask?.prescreen, null);
      assertEquals(gate.ask?.incomeDoc, true);
   });
});

Deno.test('gate: nobody asked, but a PDF of theirs is still locked → hidden and tried on it (2026-12-15)', async () => {
   const base = world({ askedHoursAgo: null });
   const waiting: Fixture = (table, ops) =>
      table === 'locked_pdfs' ? [{ bucket: 'proof-requests', path: 'tok/wallet/h.pdf', user_id: USER, source: 'proof_request', source_id: null, asked_at: null, tries: 0 }] : base(table, ops);
   await run(async () => {
      const gate = await gatePasswordReply(fakeSvc(waiting), typedEvent(CANARY));
      assertEquals([gate.secret, gate.event.text, gate.ask?.waitingFor], [CANARY, PASSWORD_HIDDEN, USER]);
      await handleHiddenPasswordReply(fakeSvc(waiting), { ...gate, secret: gate.secret!, ask: gate.ask! });
   });
   const went = leaks();
   assertEquals(went.length, 1, JSON.stringify(went));
   assert(went[0].detail.includes('"pdf_password_user"') && went[0].detail.includes('kyc-cross-check'), went[0].detail);
});

Deno.test('gate: an attachment carrying the earlier password as its text (contact.last_message) is hidden, not tried', async () => {
   await run(async () => {
      const ev = parseSendPulseEvents({
         service: 'messenger',
         title: 'incoming_message',
         contact: { id: PSID, name: 'Test Borrower', last_message: CANARY, variables: {} },
         info: { message: { channel_data: { message: { attachments: [{ type: 'file', payload: { url: 'https://cdn.example.test/f.pdf' } }] } } } },
         date: Date.now()
      })[0];
      assertEquals(ev.text, CANARY);
      const gate = await gatePasswordReply(fakeSvc(world()), ev);
      assertEquals(gate.secret, null);
      assertEquals(gate.event.text, null);
      assertEquals(gate.event.fileUrls.length, 1, 'the file still goes to the usual intake');
      assert(!JSON.stringify(gate.event).includes(CANARY));
   });
});

// ── the whole hidden path, as sendpulse-events runs it ────────────────────────────────────────────────────
for (const [label, opts] of [
   ['pre-screening ask (tried on the PDF)', {}],
   ['pre-screening ask already unlocked (not tried)', { unlocked: true }],
   ['income document ask (nothing to try)', { askedHoursAgo: null, incomeDocAsk: true }],
   ['pre-screening ask after a ❌ (still tried)', { rejected: true }],
   ['pre-screening ask past 2 days (not tried, screenshots asked)', { askedHoursAgo: 60 }]
] as const) {
   Deno.test(`hidden reply, ${label}: the canary reaches only the try call`, async () => {
      await run(async () => {
         const svc = fakeSvc(world(opts));
         const gate = await gatePasswordReply(svc, typedEvent(`password ko po ay ${CANARY}`));
         assert(gate.secret && gate.ask, 'gated');
         await handleHiddenPasswordReply(svc, { ...gate, secret: gate.secret!, ask: gate.ask! });
      });
      const tries = seen.filter((r) => r.kind.endsWith('/functions/v1/kyc-cross-check'));
      const expectTry = !('unlocked' in opts) && !('incomeDocAsk' in opts) && !('askedHoursAgo' in opts);
      // A password we can't try → they're asked on Messenger to open the PDF and send screenshots (never after a ❌).
      const expectScreens = 'incomeDocAsk' in opts || ('askedHoursAgo' in opts && opts.askedHoursAgo === 60);
      const screens = seen.filter((r) => r.kind.startsWith('fetch:api.sendpulse.com') && r.detail.includes('screenshots of every page'));
      assertEquals(screens.length, expectScreens ? 1 : 0, 'screenshots ask');
      if (expectScreens) assert(seen.some((r) => r.kind === 'db.update:users' && r.detail.includes('messenger_photo_intake_until')), 'chat opened for screenshots');
      // An income document: the password box is on the website, so the message carries a button to /documents
      // and says the chat password is not used (it was never tried). A pre-screening ask keeps the plain text.
      const site = seen.filter((r) => r.kind.startsWith('fetch:api.sendpulse.com') && r.detail.includes('moodeng.app/documents'));
      assertEquals(site.length > 0, 'incomeDocAsk' in opts, 'button to the website');
      assertEquals(tries.length, expectTry ? 1 : 0);
      assertEquals(
         leaks().map((r) => r.kind),
         expectTry ? ['fetch:stub.supabase.test/functions/v1/kyc-cross-check'] : []
      );
      // It was logged and ticketed — as the placeholder.
      const logged = seen.find((r) => r.kind === 'db.insert:messenger_contact_events');
      assert(logged && logged.detail.includes('pdf_password') && logged.detail.includes(JSON.stringify(PASSWORD_HIDDEN).slice(1, -1)), 'logged hidden');
      const ticket = seen.find((r) => r.kind === 'fetch:widget.stub.test/api/message');
      assert(ticket && ticket.detail.includes(JSON.stringify(PASSWORD_HIDDEN).slice(1, -1)), 'ticketed hidden');
      assertEquals(seen.filter((r) => r.kind.startsWith('fetch:api.deepseek')).length, 0, 'no AI reply on a hidden message');
   });
}

// ── the try itself (kyc-cross-check) ──────────────────────────────────────────────────────────────────────
Deno.test('tryPdfPassword: the right password opens the PDF, and nothing stores, posts or logs it', async () => {
   const files = { 'ps/statement.pdf': makeStatementPdf(['GCASH TRANSACTION HISTORY', 'Received 5,000.00'], CANARY) };
   let out: unknown;
   const regrades: Array<{ id: string; quiet: boolean; passwords: Record<string, string> }> = [];
   await run(async () => {
      out = await tryPdfPassword(fakeSvc(world(), files) as never, PS, `ito po ${CANARY}`, async (_svc, id, opts) => void regrades.push({ id, ...opts }));
   });
   assertEquals((out as { done: string }).done, 'unlocked');
   assertEquals(leaks(), []);
   assert(seen.some((r) => r.kind === 'db.update:pre_screenings' && r.detail.includes('pdf_unlocked_at')));
   // The old card was graded without the PDF: graded again with the password (memory only), and a fresh card is promised.
   assertEquals(regrades, [{ id: PS, quiet: false, passwords: { 'statement.pdf': CANARY } }]);
   assert(seen.some((r) => r.kind.startsWith('fetch:api.telegram.org') && r.detail.includes('fresh card follows')));
});

Deno.test('tryPdfPassword: two PDFs with the same name, the password opens one → the other stays locked and is asked for', async () => {
   const base = world();
   const two: Fixture = (table, ops) => {
      const data = base(table, ops) as Array<Record<string, unknown>>;
      if (table !== 'pre_screenings') return data;
      const file = (n: number) => ({ path: `ps/${n}.pdf`, name: 'statement.pdf', mime: 'application/pdf' });
      return [{ ...data[0], income_files: [file(1), file(2)] }];
   };
   const files = { 'ps/1.pdf': makeStatementPdf(['GCASH TRANSACTION HISTORY'], CANARY), 'ps/2.pdf': makeStatementPdf(['GCASH TRANSACTION HISTORY'], 'theRealOne77') };
   const regrades: Array<Record<string, string>> = [];
   await run(async () => {
      await tryPdfPassword(fakeSvc(two, files) as never, PS, CANARY, async (_svc, _id, opts) => void regrades.push(opts.passwords));
   });
   assertEquals(leaks(), []);
   // Only the one it opened gets the password in the re-grade, and the grade says the other is still locked.
   assertEquals(regrades, [{ 'statement.pdf': CANARY }]);
   const saved = seen.filter((r) => r.kind === 'db.update:pre_screenings').at(-1)!.detail;
   assert(saved.includes('"pdf_locked":true') && saved.includes('"pdf_opened":["ps/1.pdf"]'), saved);
   const toThem = seen.filter((r) => r.kind.startsWith('fetch:api.sendpulse.com') && r.detail.includes('Another one is still locked'));
   assertEquals(toThem.length, 1);
   assert(seen.some((r) => r.kind === 'db.update:locked_pdfs' && r.detail.includes('asked_at')), 'the second file counts as asked for');
});

Deno.test('tryPdfPassword: a wrong password, and a text that is not password-shaped, leave no trace either', async () => {
   const files = { 'ps/statement.pdf': makeStatementPdf(['GCASH TRANSACTION HISTORY'], 'theRealOne77') };
   let wrong: unknown;
   let prose: unknown;
   await run(async () => {
      wrong = await tryPdfPassword(fakeSvc(world(), files) as never, PS, CANARY);
      prose = await tryPdfPassword(fakeSvc(world(), files) as never, PS, `I forgot my password`);
   });
   assertEquals((wrong as { done: string }).done, 'wrong_password');
   assertEquals((prose as { done: string }).done, 'not_a_password');
   assertEquals(leaks(), []);
   // the wrong password → asked on Messenger to open it and send screenshots, chat opened for them
   assertEquals(seen.filter((r) => r.kind.startsWith('fetch:api.sendpulse.com') && r.detail.includes('screenshots of every page')).length, 1);
   assert(seen.some((r) => r.kind === 'db.update:users' && r.detail.includes('messenger_photo_intake_until')));
});

Deno.test('tryPdfPassword after a ❌: still opens and reads the PDF, but never messages them', async () => {
   const right = { 'ps/statement.pdf': makeStatementPdf(['GCASH TRANSACTION HISTORY', 'Received 5,000.00'], CANARY) };
   const wrong = { 'ps/statement.pdf': makeStatementPdf(['GCASH TRANSACTION HISTORY'], 'theRealOne77') };
   let a: unknown;
   let b: unknown;
   const regrades: Array<{ quiet: boolean }> = [];
   const spy: Parameters<typeof tryPdfPassword>[3] = async (_svc, _id, opts) => void regrades.push({ quiet: opts.quiet });
   await run(async () => {
      a = await tryPdfPassword(fakeSvc(world({ rejected: true }), right) as never, PS, CANARY, spy);
      b = await tryPdfPassword(fakeSvc(world({ rejected: true }), wrong) as never, PS, CANARY, spy);
   });
   assertEquals([(a as { done: string }).done, (b as { done: string }).done], ['unlocked', 'wrong_password']);
   // Decided already: re-graded quietly (no new card), and only when it opened.
   assertEquals(regrades, [{ quiet: true }]);
   assertEquals(leaks(), []);
   // Where the team's own post goes is looked up in our database (teamPostMoves): that reaches nobody.
   const ours = /^fetch:(api\.telegram\.org|api\.deepseek|stub\.supabase\.test\/rest\/v1\/(team_post_moves|rpc\/team_post_plan)$)/;
   const toThem = seen.filter((r) => r.kind.startsWith('fetch:') && !ours.test(r.kind));
   assertEquals(toThem.map((r) => r.kind), [], 'no Messenger message to a rejected person');
   assert(seen.some((r) => r.kind.startsWith('fetch:api.telegram.org') && r.detail.includes('not messaged')));
});

Deno.test('copyUnlockReply quotes a plain reply under the card but never a password-shaped one', async () => {
   await run(async () => {
      await copyUnlockReply(fakeSvc(world()) as never, USER, CANARY);
      await copyUnlockReply(fakeSvc(world()) as never, USER, 'I do not know where to find it');
   });
   assertEquals(leaks(), []);
   const posts = seen.filter((r) => r.kind.startsWith('fetch:api.telegram.org'));
   assertEquals(posts.length, 1);
   assert(posts[0].detail.includes('I do not know where to find it'));
   assertEquals(seen.filter((r) => r.kind.endsWith('/functions/v1/kyc-cross-check')).length, 0, 'never tried');
});

// The cash-out to a bank, asked like the app asks it, against a made-up Stableyard and a made-up database.
// Every number, name and id here is made up. Nothing leaves this machine: fetch is replaced.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { openPayout, watchPayouts } from '../_shared/payoutWatch.ts';
import { forgetBanks, handleCashOut, handleCashOutTick, isCashOutAction, isCashOutTick } from './cashOut.ts';

type Row = Record<string, unknown>;

/** Just enough of the Supabase client: rows in memory, filtered by the calls the code makes. */
const fakeDb = (tables: Record<string, Row[]>) => {
   const from = (table: string) => {
      const rows = (tables[table] ??= []);
      const tests: Array<(r: Row) => boolean> = [];
      let patch: Row | null = null;
      let most = Infinity;
      const run = () => {
         const hit = rows.filter((r) => tests.every((t) => t(r))).slice(0, most);
         if (patch) hit.forEach((r) => Object.assign(r, patch));
         return hit.map((r) => ({ ...r }));
      };
      const q: Record<string, unknown> = {};
      Object.assign(q, {
         select: () => q,
         order: () => q,
         or: () => q,
         gte: () => q,
         limit: (n: number) => ((most = n), q),
         eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q),
         is: (k: string, v: unknown) => (tests.push((r) => (r[k] ?? null) === v), q),
         in: (k: string, v: unknown[]) => (tests.push((r) => v.includes(r[k])), q),
         ilike: (k: string, v: string) => (tests.push((r) => String(r[k] ?? '').toLowerCase() === v.toLowerCase()), q),
         not: (k: string) => (tests.push((r) => r[k] !== null && r[k] !== undefined), q),
         update: (v: Row) => ((patch = v), q),
         insert: (v: Row) => (
            rows.push({ id: rows.length + 1, created_at: new Date().toISOString(), ...v }),
            Promise.resolve({ error: null })
         ),
         maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
         then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(ok)
      });
      return q;
   };
   return { from, tables };
};

const USER = { id: 'user-1', email: 'made.up@example.test', phone: '639000000000', factors: [] };
const ACCOUNT = '001234567890';
const TX = `0x${'a'.repeat(64)}`;
const USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const BANK_LIST = {
   banks: [
      { code: 'B1', name: 'EXAMPLE BANK' },
      { code: 'W1', name: 'GCASH' }
   ]
};

const db = (over: Record<string, Row[]> = {}) =>
   fakeDb({
      telegram_bot_settings: [{ key: 'peso_cashout', value: 'on' }],
      users: [{ id: 'user-1', market: 'PH', wallet_address: `0x${'1'.repeat(40)}`, username: 'tester' }],
      stableyard_accounts: [{ user_id: 'user-1', account_id: 'acct_test', settlement_wallet: `0x${'1'.repeat(40)}` }],
      stableyard_qr_quotes: [],
      admin_users: [],
      ...over
   });

const priced = {
   payment: { id: 'payment_new', status: 'requires_action', funding: { required: { amount: '17.6' } } },
   nextAction: {
      type: 'transaction',
      depositInstructions: { address: `0x${'2'.repeat(40)}`, chainId: 8453, tokenAddress: USDC, decimals: 6, amount: '17.6' }
   }
};

/** Runs `fn` with a Stableyard (and a Telegram) that answer from `answers`, keyed "METHOD path". Everything asked is kept. */
const withStableyard = async (
   answers: Record<string, { status?: number; body: unknown }>,
   fn: (asked: Array<{ at: string; body: unknown }>) => Promise<void>
) => {
   const real = globalThis.fetch;
   const asked: Array<{ at: string; body: unknown }> = [];
   const env = { STABLEYARD_APP_ID: 'app', STABLEYARD_APP_SECRET: 'made-up', ADMIN_API_TOKEN: 'tick', TELEGRAM_BOT_TOKEN: 'made-up' };
   for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
   forgetBanks();
   globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      const at = url.host.includes('telegram') ? 'telegram' : `${init?.method ?? 'GET'} ${url.pathname}`;
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
      asked.push({ at, body });
      const found = at === 'telegram' ? { body: { ok: true, result: { message_id: 1 } } } : (answers[at] ?? { status: 503, body: {} });
      return Promise.resolve(new Response(JSON.stringify(found.body), { status: found.status ?? 200 }));
   }) as typeof fetch;
   try {
      await fn(asked);
   } finally {
      globalThis.fetch = real;
      for (const k of Object.keys(env)) Deno.env.delete(k);
   }
};

const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status });
const ask = async (admin: ReturnType<typeof db>, body: Row, user: typeof USER = USER) => {
   const res = await handleCashOut(admin, user, 'token', body, json);
   return { status: res.status, ...((await res.json()) as Row) } as Row;
};
const create = (over: Row = {}) => ({
   cashOut: 'bank_create',
   bankCode: 'B1',
   accountNumber: ACCOUNT,
   beneficiaryName: 'TEST PERSON',
   amount: '1000',
   requestKey: 'made-up-key-1',
   ...over
});
const LIST = { 'GET /v2/payments/external-bank/banks': { body: BANK_LIST } };
const OPEN_ER = { 'GET /v6/latest/USD': { body: { rates: { PHP: 58 }, time_last_update_unix: 1 } } };
const quote = (over: Row = {}): Row => ({
   id: 1,
   user_id: 'user-1',
   payment_id: 'payment_old',
   fiat_amount: 500,
   fiat_currency: 'PHP',
   merchant_name: 'Bank payout: EXAMPLE BANK ••7890',
   sent_tx_hash: TX,
   created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
   payout_state: null,
   payout_alerted: null,
   payout_reason: null,
   ...over
});

Deno.test('the one switch: on = everyone in the Philippines, off or no row = nobody but an admin', async () => {
   await withStableyard(LIST, async () => {
      const open = async (admin: ReturnType<typeof db>) => (await ask(admin, { cashOut: 'status' })).enabled;
      assertEquals(await open(db()), true);
      assertEquals(await open(db({ telegram_bot_settings: [{ key: 'peso_cashout', value: 'off' }] })), false);
      assertEquals(await open(db({ telegram_bot_settings: [] })), false);
      // The old switches and the old tester list mean nothing any more.
      assertEquals(
         await open(
            db({
               telegram_bot_settings: [
                  { key: 'bank_payout_public', value: 'on' },
                  { key: 'qr_cashout', value: 'on' }
               ],
               stableyard_qr_testers: [{ user_id: 'user-1' }]
            })
         ),
         false
      );
      assertEquals(await open(db({ users: [{ id: 'user-1', market: 'ID' }] })), false);
      const admin = { admin_users: [{ user_id: 'user-1', active: true, role: 'admin' }] };
      assertEquals(await open(db({ telegram_bot_settings: [], ...admin })), true);
   });
});

Deno.test('switched off: nothing starts, but money on its way is still followed', async () => {
   await withStableyard(
      {
         ...LIST,
         'GET /v2/payments/payment_old': { body: { payment: { status: 'accepted', offrampStatus: 'processing' }, nextAction: null } }
      },
      async () => {
         const off = db({ telegram_bot_settings: [], stableyard_qr_quotes: [quote()] });
         for (const cashOut of ['setup', 'bank_list', 'bank_create', 'qr_read', 'kyc_start'])
            assertEquals([cashOut, (await ask(off, { cashOut })).code], [cashOut, 'cash_out_off']);
         assertEquals((await ask(off, { cashOut: 'get', paymentId: 'payment_old' })).outcome, 'pending');
         assertEquals((await ask(off, { cashOut: 'sent', paymentId: 'payment_old', txHash: TX })).ok, true);
      }
   );
});

Deno.test('no bank list = paying out does not work now, so it is not offered', async () => {
   await withStableyard({}, async () => assertEquals((await ask(db(), { cashOut: 'status' })).enabled, false));
});

Deno.test('a price: the bank way, with the number as typed cleaned up, and only the last four kept', async () => {
   await withStableyard({ ...LIST, ...OPEN_ER, 'POST /v2/payments': { body: priced } }, async (asked) => {
      const admin = db();
      const got = await ask(admin, create({ accountNumber: '0012-3456 7890' }));
      assertEquals([got.status, got.ok, got.marketRate], [200, true, 58]);
      const sent = asked.find((a) => a.at === 'POST /v2/payments')?.body as { destination: Row };
      assertEquals(sent.destination, {
         type: 'external_bank',
         country: 'PH',
         bankCode: 'B1',
         accountNumber: ACCOUNT,
         beneficiaryName: 'TEST PERSON'
      });
      const row = admin.tables.stableyard_qr_quotes[0];
      assertEquals([row.payment_id, row.merchant_name], ['payment_new', 'Bank payout: EXAMPLE BANK ••7890']);
      assert(!JSON.stringify(row).includes(ACCOUNT));
   });
});

Deno.test('a wrong account number never reaches Stableyard', async () => {
   await withStableyard({ ...LIST, ...OPEN_ER, 'POST /v2/payments': { body: priced } }, async (asked) => {
      const code = async (over: Row, user = USER) => (await ask(db(), create(over), user)).code;
      assertEquals(await code({ accountNumber: '0900 000 0000' }), 'own_phone');
      // Their own phone stays a stop, whatever the app says about it.
      assertEquals(await code({ accountNumber: '09000000000', mobileConfirmed: true }), 'own_phone');
      assertEquals(await code({ accountNumber: '09000000001' }), 'looks_like_mobile');
      assertEquals(await code({ accountNumber: '09000000001', mobileConfirmed: 'yes' }), 'looks_like_mobile');
      assertEquals(await code({ accountNumber: '4111111111111111' }), 'card_number');
      assertEquals(await code({ accountNumber: '12345' }), 'bad_account');
      assertEquals(await code({ bankCode: 'W1' }), 'bad_bank');
      assertEquals(await code({ amount: '49' }), 'amount_too_low');
      assertEquals(await code({ amount: '25001' }), 'amount_too_high');
      assertEquals(
         asked.some((a) => a.at === 'POST /v2/payments'),
         false
      );
      // "It really is my account number".
      assertEquals((await ask(db(), create({ accountNumber: '09000000001', mobileConfirmed: true }))).ok, true);
   });
});

Deno.test('their WhatsApp number and the number they can be reached on count as their own too', async () => {
   await withStableyard(LIST, async () => {
      const users = [{ id: 'user-1', market: 'PH', whatsapp_number: '639000000002', reach: { phone: '+639000000003' } }];
      for (const accountNumber of ['09000000002', '09000000003'])
         assertEquals((await ask(db({ users }), create({ accountNumber, mobileConfirmed: true }))).code, 'own_phone');
   });
});

Deno.test('one at a time: refused while a sent payout is not over, with what the app needs to say so', async () => {
   const states: [Row, string | null][] = [
      [{ status: 'accepted', offrampStatus: 'processing' }, 'pending'],
      [{ status: 'accepted', offrampStatus: 'processing', operationalState: 'requires_intervention' }, 'on_hold'],
      [{ status: 'expired', offrampStatus: 'not_started' }, 'expired'],
      [{ status: 'succeeded', offrampStatus: 'succeeded' }, null],
      [{ status: 'succeeded', offrampStatus: 'refunded' }, null],
      [{ status: 'accepted', offrampStatus: 'failed' }, null]
   ];
   for (const [payment, outcome] of states) {
      const answers = {
         ...LIST,
         ...OPEN_ER,
         'POST /v2/payments': { body: priced },
         'GET /v2/payments/payment_old': { body: { payment, nextAction: null } }
      };
      await withStableyard(answers, async (asked) => {
         const got = await ask(db({ stableyard_qr_quotes: [quote()] }), create());
         const made = asked.some((a) => a.at === 'POST /v2/payments');
         if (outcome === null) return assertEquals([payment, got.ok, made], [payment, true, true]);
         assertEquals([payment, got.status, got.code, got.outcome, made], [payment, 409, 'payout_open', outcome, false]);
         const payout = got.payout as Row;
         assertEquals([payout.paymentId, payout.bank, payout.last4, payout.amount], ['payment_old', 'EXAMPLE BANK', '7890', 500]);
      });
   }
});

Deno.test('one at a time: a price nobody paid, and someone else’s payout, hold nobody back', async () => {
   await withStableyard({}, async (asked) => {
      assertEquals(await openPayout(db({ stableyard_qr_quotes: [quote({ sent_tx_hash: null })] }), 'user-1'), null);
      assertEquals(await openPayout(db({ stableyard_qr_quotes: [quote({ user_id: 'user-2' })] }), 'user-1'), null);
      // Over already in the table: not read again.
      assertEquals(await openPayout(db({ stableyard_qr_quotes: [quote({ payout_state: 'succeeded' })] }), 'user-1'), null);
      assertEquals(asked.length, 0);
      // Stableyard does not answer: a fresh one counts as open, one of four days ago no longer does.
      assertEquals((await openPayout(db({ stableyard_qr_quotes: [quote()] }), 'user-1'))?.outcome, 'pending');
      const old = new Date(Date.now() - 4 * 86_400_000).toISOString();
      assertEquals(await openPayout(db({ stableyard_qr_quotes: [quote({ created_at: old })] }), 'user-1'), null);
   });
});

Deno.test('a payout that failed: the reason is kept, shown to them, and in the team’s post, once', async () => {
   const payment = {
      status: 'accepted',
      offrampStatus: 'failed',
      failure: { code: 'payout_failed', message: 'Account 001234567890 not found' }
   };
   await withStableyard({ 'GET /v2/payments/payment_old': { body: { payment, nextAction: null } } }, async (asked) => {
      const admin = db({ stableyard_qr_quotes: [quote()] });
      const got = await ask(admin, { cashOut: 'get', paymentId: 'payment_old' });
      assertEquals([got.outcome, got.reason], ['failed', 'Account ••7890 not found']);
      const row = admin.tables.stableyard_qr_quotes[0];
      assertEquals([row.payout_state, row.payout_alerted, row.payout_reason], ['failed', 'failed', 'Account ••7890 not found']);
      await ask(admin, { cashOut: 'get', paymentId: 'payment_old' });
      const posts = asked.filter((a) => a.at === 'telegram' && String((a.body as Row)?.text ?? '').includes('Cash-out'));
      assertEquals(posts.length, 1);
      assertStringIncludes(String((posts[0].body as Row).text), 'Why: Account ••7890 not found');
   });
});

Deno.test('"refunded" written by hand stays, and lets them go on', async () => {
   const body = { payment: { status: 'expired', offrampStatus: 'not_started' }, nextAction: null };
   await withStableyard({ 'GET /v2/payments/payment_old': { body } }, async () => {
      const admin = db({ stableyard_qr_quotes: [quote({ payout_state: 'refunded' })] });
      assertEquals((await ask(admin, { cashOut: 'get', paymentId: 'payment_old' })).outcome, 'refunded');
      assertEquals(admin.tables.stableyard_qr_quotes[0].payout_state, 'refunded');
      assertEquals(await openPayout(admin, 'user-1'), null);
   });
});

Deno.test('only ever their own payment', async () => {
   await withStableyard({}, async (asked) => {
      const admin = db({ stableyard_qr_quotes: [quote({ user_id: 'user-2' })] });
      assertEquals((await ask(admin, { cashOut: 'get', paymentId: 'payment_old' })).code, 'not_yours');
      assertEquals((await ask(admin, { cashOut: 'sent', paymentId: 'payment_old', txHash: TX })).code, 'not_yours');
      assertEquals(asked.length, 0);
   });
});

Deno.test('another ID: said as such, with what they take, from wherever the reason is', async () => {
   const capabilities = {
      capabilities: [{ name: 'bank_payout', reverification: { reason: 'unsupported_document_type', acceptedDocumentTypes: ['passport'] } }]
   };
   const wanted = { reason: 'unsupported_document_type', accepted: ['passport'] };
   for (const answer of [
      { body: { payment: { id: 'payment_new', status: 'requires_action' }, nextAction: { type: 'reverify_identity' } } },
      { status: 409, body: { error: { code: 'conflict', message: 'no', details: { nextAction: { type: 'reverify_identity' } } } } }
   ]) {
      await withStableyard(
         { ...LIST, 'POST /v2/payments': answer, 'GET /v2/accounts/acct_test/capabilities': { body: capabilities } },
         async () => {
            const got = await ask(db(), create());
            assertEquals([got.code, got.idRefusal], ['reverify_identity', wanted]);
         }
      );
   }
});

Deno.test('a refusal: our words first, theirs under it, and nothing raw when they are down', async () => {
   await withStableyard(
      { ...LIST, 'POST /v2/payments': { status: 422, body: { error: { code: 'x', message: 'Beneficiary name mismatch' } } } },
      async () => {
         const got = await ask(db(), create());
         assertEquals(got.reason, 'Beneficiary name mismatch');
         assertStringIncludes(String(got.error), 'Check the account number and the name.');
      }
   );
   await withStableyard(
      { ...LIST, 'POST /v2/payments': { status: 503, body: { error: { code: 'x', message: 'upstream 503 at node 7' } } } },
      async () => {
         const got = await ask(db(), create());
         assertEquals([got.error, got.reason], ['Could not get a price right now. Try again in a minute.', null]);
      }
   );
});

Deno.test('qr_read: asks only to read the QR, and gives the account back', async () => {
   const answer = {
      payable: false,
      merchant: {},
      accountNumber: null,
      qrInfo: { bank: null, beneficiaryName: null },
      manualBankTransfer: { bankCode: 'B1', accountNumber: ACCOUNT, accountHolderName: 'TEST PERSON' }
   };
   await withStableyard({ ...LIST, 'POST /v2/payments/decode-qr': { body: answer } }, async (asked) => {
      const got = await ask(db(), { cashOut: 'qr_read', qrPayload: '000201-made-up' });
      assertEquals(got.account, {
         bankCode: 'B1',
         bankName: 'EXAMPLE BANK',
         accountNumber: ACCOUNT,
         accountName: 'TEST PERSON',
         inBankList: true
      });
      assertEquals(asked.find((a) => a.at.endsWith('decode-qr'))?.body, {
         sender: { accountId: 'acct_test' },
         country: 'PH',
         qrPayload: '000201-made-up'
      });
      assertEquals(
         asked.some((a) => a.at === 'POST /v2/payments'),
         false
      );
   });
});

Deno.test('qr_read: every failure is the same plain sentence', async () => {
   const plain = 'We could not read an account from this QR. Type it instead.';
   for (const answer of [
      { status: 400, body: { error: { code: 'bad_request', message: 'raw', details: { reasonCode: 'personal_qr_not_supported' } } } },
      { status: 502, body: { error: { code: 'x', message: 'raw' } } },
      { status: 503, body: 'down' },
      { body: { accountNumber: null, qrInfo: null } },
      { body: { manualBankTransfer: { bankCode: 'W1', accountNumber: '09000000001' } } }
   ]) {
      await withStableyard({ ...LIST, 'POST /v2/payments/decode-qr': answer }, async () => {
         const got = await ask(db(), { cashOut: 'qr_read', qrPayload: 'made-up' });
         assertEquals([got.code, got.error], ['qr_unreadable', plain]);
         assert(!JSON.stringify(got).includes('raw'));
      });
   }
});

Deno.test('the 5-minute job: closed without the team’s token, and it posts what went wrong', async () => {
   assertEquals(
      [isCashOutTick('payouts'), isCashOutTick('float'), isCashOutAction('get'), isCashOutAction('decode')],
      [true, false, true, false]
   );
   const payment = { status: 'accepted', offrampStatus: 'processing', operationalState: 'requires_intervention' };
   await withStableyard({ 'GET /v2/payments/payment_old': { body: { payment } } }, async (asked) => {
      const admin = db({ stableyard_qr_quotes: [quote()] });
      assertEquals((await handleCashOutTick(admin, 'wrong', json)).status, 401);
      assertEquals(asked.length, 0);
      const done = await (await handleCashOutTick(admin, 'tick', json)).json();
      assertEquals(done, { ok: true, checked: 1, unread: 0, alerts: ['on_hold:payment_old'] });
      assertEquals(((await watchPayouts(admin)) as { alerts: string[] }).alerts, []);
   });
});

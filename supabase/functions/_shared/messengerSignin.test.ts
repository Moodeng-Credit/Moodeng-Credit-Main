import { assert, assertEquals, assertMatch, assertNotEquals } from 'jsr:@std/assert@1';

import type { DirectContent } from './messengerDirect.ts';
import {
   isSigninToken,
   newSigninToken,
   type OpenLinkDeps,
   openSigninLink,
   phonePlaceholderEmail,
   runSigninInbound,
   type SendLinkDeps,
   sendSigninLink,
   signinCard,
   type SigninInboundDeps,
   signinLanguage,
   signinLinkUrl,
   signinTokenHash
} from './messengerSignin.ts';

const PAGE = '1148756028310286';
const PSID = '36409497456289244';
const OTHER_PSID = '28439723472354999';
const USER = '1b2c3d4e-0000-4000-8000-123456789abc';
const REQUEST = '9f8e7d6c-0000-4000-8000-abcdefabcdef';

const post = (events: unknown[], lane = 'messaging') => ({ object: 'page', entry: [{ id: PAGE, time: 1, [lane]: events }] });
const said = (text: string, mid = 'm_abc123def456', sender = PSID) => ({
   sender: { id: sender },
   recipient: { id: PAGE },
   timestamp: 1765700000000,
   message: { mid, text }
});

// ---- the link's secret

Deno.test('a new secret is 43 url-safe characters, its hash 64 hex, and no two are alike', async () => {
   const a = await newSigninToken();
   const b = await newSigninToken();
   assert(isSigninToken(a.token));
   assertMatch(a.hash, /^[0-9a-f]{64}$/);
   assertEquals(a.hash, await signinTokenHash(a.token));
   assertNotEquals(a.token, b.token);
   assertNotEquals(a.hash, b.hash);
});

Deno.test('what is not our secret is refused before anything is asked', () => {
   for (const bad of [null, undefined, '', 'abc', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}!`, 12345, { token: 'x' }])
      assertEquals(isSigninToken(bad), false);
});

Deno.test('the link opens the link page and carries only the secret', () => {
   assertEquals(signinLinkUrl('abc'), 'https://moodeng.app/auth/messenger?token=abc');
});

// ---- the message

Deno.test('the message is one card with one button, in English unless they chose Filipino', () => {
   assertEquals(signinLanguage('fil'), 'fil');
   assertEquals(signinLanguage('FIL'), 'fil');
   for (const other of ['en', 'id', null, undefined, '']) assertEquals(signinLanguage(other), 'en');
   const en = signinCard('en', 'https://moodeng.app/auth/messenger?token=t');
   assertEquals(en.text, undefined);
   assertEquals(en.card?.button, { title: 'Sign in', url: 'https://moodeng.app/auth/messenger?token=t' });
   assertMatch(en.card?.subtitle ?? '', /once.*10 minutes/);
   const fil = signinCard('fil', 'https://x');
   assertEquals(fil.card?.button.title, 'Mag-sign in');
   // Messenger cuts a card's title and subtitle at 80 characters and a button at 20.
   for (const c of [en, fil]) {
      assert((c.card?.title.length ?? 99) <= 80);
      assert((c.card?.subtitle?.length ?? 99) <= 80);
      assert((c.card?.button.title.length ?? 99) <= 20);
   }
});

// ---- sending the link

const sender = (opts: { claim?: boolean; sendOk?: boolean } = {}) => {
   const calls = {
      claim: [] as string[],
      sent: [] as Array<[string, DirectContent]>,
      report: [] as Array<[string, boolean, string | null]>
   };
   const deps: SendLinkDeps = {
      claim: (requestId, hash) => {
         calls.claim.push(`${requestId}:${hash.length}`);
         return Promise.resolve(opts.claim ?? true);
      },
      language: () => Promise.resolve('en'),
      send: (psid, content) => {
         calls.sent.push([psid, content]);
         return Promise.resolve(opts.sendOk === false ? { ok: false, reason: 'send_failed' } : { ok: true });
      },
      report: (requestId, ok, note) => {
         calls.report.push([requestId, ok, note]);
         return Promise.resolve();
      }
   };
   return { calls, deps };
};

Deno.test('the ask is taken before the message goes out, and the message carries the link', async () => {
   const { calls, deps } = sender();
   assertEquals(await sendSigninLink({ requestId: REQUEST, userId: USER, psid: PSID }, deps), 'sent');
   assertEquals(calls.claim, [`${REQUEST}:64`]);
   assertEquals(calls.sent.length, 1);
   assertEquals(calls.sent[0][0], PSID);
   assertMatch(calls.sent[0][1].card?.button.url ?? '', /^https:\/\/moodeng\.app\/auth\/messenger\?token=[A-Za-z0-9_-]{43}$/);
   assertEquals(calls.report, [[REQUEST, true, null]]);
});

Deno.test('an ask somebody else already took sends nothing', async () => {
   const { calls, deps } = sender({ claim: false });
   assertEquals(await sendSigninLink({ requestId: REQUEST, userId: USER, psid: PSID }, deps), 'taken');
   assertEquals(calls.sent, []);
   assertEquals(calls.report, []);
});

Deno.test('a message Meta refused is reported, so the link is dead and they can ask again', async () => {
   const { calls, deps } = sender({ sendOk: false });
   assertEquals(await sendSigninLink({ requestId: REQUEST, userId: USER, psid: PSID }, deps), 'send_failed');
   assertEquals(calls.report, [[REQUEST, false, 'send_failed']]);
});

// ---- their message arrives

const inbound = (opts: { waitingFor?: string[]; signature?: 'ok' | 'bad' | 'none'; readBack?: Record<string, string> }) => {
   const calls = { waiting: [] as string[], readBack: [] as string[], links: [] as string[] };
   const deps: SigninInboundDeps = {
      waiting: (psid) => {
         calls.waiting.push(psid);
         return Promise.resolve((opts.waitingFor ?? []).includes(psid) ? { requestId: REQUEST, userId: USER } : null);
      },
      signature: () => Promise.resolve(opts.signature ?? 'ok'),
      readMessage: (mid) => {
         calls.readBack.push(mid);
         const fromId = opts.readBack?.[mid];
         return Promise.resolve(fromId ? { fromId, fromName: 'A Person', text: 'hi' } : null);
      },
      sendLink: (who) => {
         calls.links.push(who.psid);
         return Promise.resolve('sent');
      }
   };
   return { calls, deps };
};

Deno.test('a message from a Messenger nobody is waiting on does nothing at all', async () => {
   const { calls, deps } = inbound({ waitingFor: [] });
   const outcome = await runSigninInbound(post([said('hi')]), deps);
   assertEquals(outcome, { messages: 0, sent: 0, notes: [] });
   assertEquals(calls.links, []);
   assertEquals(calls.readBack, []);
});

Deno.test('any message from the Messenger an ask waits on gets the link, whatever it says', async () => {
   for (const text of ['hi', 'Sign in', 'hello po', '👍']) {
      const { calls, deps } = inbound({ waitingFor: [PSID] });
      const outcome = await runSigninInbound(post([said(text)]), deps);
      assertEquals(outcome.sent, 1);
      assertEquals(calls.links, [PSID]);
   }
});

Deno.test('the link goes to the Messenger that wrote, never to another one in the same post', async () => {
   const { calls, deps } = inbound({ waitingFor: [PSID] });
   await runSigninInbound(post([said('hi', 'm_other00000001', OTHER_PSID), said('hi', 'm_mine000000001', PSID)]), deps);
   assertEquals(calls.links, [PSID]);
});

Deno.test('two messages in one post make one link', async () => {
   const { calls, deps } = inbound({ waitingFor: [PSID] });
   const outcome = await runSigninInbound(post([said('hi', 'm_first00000001'), said('hello?', 'm_second0000001')]), deps);
   assertEquals(calls.links, [PSID]);
   assertEquals(outcome.sent, 1);
});

Deno.test('a post with a wrong signature is not Meta: no link', async () => {
   const { calls, deps } = inbound({ waitingFor: [PSID], signature: 'bad' });
   const outcome = await runSigninInbound(post([said('hi')]), deps);
   assertEquals(calls.links, []);
   assertEquals(outcome.sent, 0);
   assertMatch(outcome.notes[0], /bad signature/);
});

Deno.test('without the app secret, Meta must confirm that this person sent the message', async () => {
   const yes = inbound({ waitingFor: [PSID], signature: 'none', readBack: { m_abc123def456: PSID } });
   await runSigninInbound(post([said('hi')]), yes.deps);
   assertEquals(yes.calls.links, [PSID]);

   const someoneElse = inbound({ waitingFor: [PSID], signature: 'none', readBack: { m_abc123def456: OTHER_PSID } });
   await runSigninInbound(post([said('hi')]), someoneElse.deps);
   assertEquals(someoneElse.calls.links, []);

   const unknown = inbound({ waitingFor: [PSID], signature: 'none' });
   await runSigninInbound(post([said('hi')]), unknown.deps);
   assertEquals(unknown.calls.links, []);
});

Deno.test("the Page's own messages, reads and other objects never ask anything", async () => {
   const { calls, deps } = inbound({ waitingFor: [PSID] });
   await runSigninInbound(
      post([
         { sender: { id: PSID }, message: { mid: 'm_echo000000001', text: 'hi', is_echo: true } },
         { sender: { id: PSID }, read: { watermark: 1 } }
      ]),
      deps
   );
   await runSigninInbound({ object: 'instagram', entry: [] }, deps);
   await runSigninInbound(null, deps);
   assertEquals(calls.waiting, []);
   assertEquals(calls.links, []);
});

// ---- the link is opened

type OpenWorld = {
   email?: string | null;
   open?: { ok: true } | { ok: false; reason: string };
   tokenFor?: string | null;
   madeNew?: boolean;
   exchangeFails?: boolean;
};
const opener = (w: OpenWorld = {}) => {
   const calls = {
      open: [] as string[],
      setEmail: [] as Array<[string, string]>,
      makeToken: [] as string[],
      removed: [] as string[],
      exchange: [] as string[],
      failed: [] as Array<[string, string]>
   };
   const deps: OpenLinkDeps = {
      open: (hash) => {
         calls.open.push(hash);
         const o = w.open ?? { ok: true };
         return Promise.resolve(o.ok ? { ok: true, requestId: REQUEST, userId: USER } : o);
      },
      accountEmail: () => Promise.resolve(w.email === undefined ? '' : w.email),
      setEmail: (userId, email) => {
         calls.setEmail.push([userId, email]);
         return Promise.resolve();
      },
      makeToken: (email) => {
         calls.makeToken.push(email);
         return Promise.resolve({
            userId: w.tokenFor === undefined ? USER : w.tokenFor,
            tokenHash: 'supabase-token-hash',
            madeNewAccount: w.madeNew ?? false
         });
      },
      removeAccount: (userId) => {
         calls.removed.push(userId);
         return Promise.resolve();
      },
      exchange: (hash) => {
         calls.exchange.push(hash);
         return w.exchangeFails
            ? Promise.reject(new Error('Email link is invalid or has expired'))
            : Promise.resolve({ access_token: 'access', refresh_token: 'refresh' });
      },
      failed: (requestId, note) => {
         calls.failed.push([requestId, note]);
         return Promise.resolve();
      }
   };
   return { calls, deps };
};

Deno.test('a phone-only account gets its placeholder address first, then is signed in', async () => {
   const { token, hash } = await newSigninToken();
   const { calls, deps } = opener({ email: '' });
   const result = await openSigninLink(token, deps);
   assertEquals(result, { ok: true, session: { access_token: 'access', refresh_token: 'refresh' } });
   assertEquals(calls.open, [hash]);
   assertEquals(calls.setEmail, [[USER, 'phone_1b2c3d4e000040008000123456789abc@moodeng.app']]);
   assertEquals(calls.makeToken, [phonePlaceholderEmail(USER)]);
   assertEquals(calls.exchange, ['supabase-token-hash']);
   assertEquals(calls.failed, []);
});

Deno.test('an account that already has an address keeps it', async () => {
   const { token } = await newSigninToken();
   const { calls, deps } = opener({ email: phonePlaceholderEmail(USER) });
   assertEquals((await openSigninLink(token, deps)).ok, true);
   assertEquals(calls.setEmail, []);
   assertEquals(calls.makeToken, [phonePlaceholderEmail(USER)]);
});

Deno.test('a used, expired or made-up link signs nobody in', async () => {
   const { token } = await newSigninToken();
   for (const reason of ['used', 'expired', 'unknown', 'off'] as const) {
      const { calls, deps } = opener({ open: { ok: false, reason } });
      assertEquals(await openSigninLink(token, deps), { ok: false, reason });
      assertEquals(calls.makeToken, []);
      assertEquals(calls.exchange, []);
   }
   const { calls, deps } = opener();
   assertEquals(await openSigninLink('not-a-token', deps), { ok: false, reason: 'unknown' });
   assertEquals(calls.open, []);
});

Deno.test('a one-time token for ANOTHER account is never used, and an account made by mistake is removed', async () => {
   const { token } = await newSigninToken();
   const stray = 'aaaaaaaa-0000-4000-8000-000000000001';
   const made = opener({ tokenFor: stray, madeNew: true });
   assertEquals(await openSigninLink(token, made.deps), { ok: false, reason: 'failed' });
   assertEquals(made.calls.removed, [stray]);
   assertEquals(made.calls.exchange, []);
   assertEquals(made.calls.failed.length, 1);

   // An existing other account under that address is never removed.
   const existing = opener({ tokenFor: stray, madeNew: false });
   assertEquals(await openSigninLink(token, existing.deps), { ok: false, reason: 'failed' });
   assertEquals(existing.calls.removed, []);
   assertEquals(existing.calls.exchange, []);
});

Deno.test('an account that is gone, or a sign-in Supabase refuses, fails and is written down', async () => {
   const { token } = await newSigninToken();
   const gone = opener({ email: null });
   assertEquals(await openSigninLink(token, gone.deps), { ok: false, reason: 'failed' });
   assertEquals(gone.calls.makeToken, []);
   assertEquals(gone.calls.failed.length, 1);

   const refused = opener({ exchangeFails: true });
   assertEquals(await openSigninLink(token, refused.deps), { ok: false, reason: 'failed' });
   assertEquals(refused.calls.failed[0][0], REQUEST);
});

Deno.test('the placeholder address is the one the app gives a phone account', () => {
   assertEquals(phonePlaceholderEmail(USER), 'phone_1b2c3d4e000040008000123456789abc@moodeng.app');
});

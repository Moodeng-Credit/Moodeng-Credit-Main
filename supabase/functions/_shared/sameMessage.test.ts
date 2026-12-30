import { assert, assertEquals, assertNotEquals } from 'jsr:@std/assert@1';

import type { DirectContent, DirectSendResult } from './messengerDirect.ts';
import { ownOnlyDeps, ownOnlySendWith, type OwnOnlyDeps } from './messengerOwnOnly.ts';
import { sendUtilityTemplate } from './metaMessenger.ts';
import { claimSame, hashOf, kindOf, releaseSame, type SameContent } from './sameMessage.ts';

// Made-up people and words. The rule itself is in the database: supabase/tests/messenger_no_repeat.sh.
const PSID = '36409497456289244';
const SECRET_WORDS = 'Your PRIVATE words';
const card = { title: 'Go on', button: { title: 'Open', url: 'https://example.test/a' } };

/** Everything printed while `run` runs. */
const printed = async (run: () => Promise<unknown>): Promise<string> => {
   const lines: string[] = [];
   const real = { log: console.log, warn: console.warn, error: console.error, info: console.info };
   for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...a: unknown[]) => void lines.push(a.map(String).join(' '));
   try {
      await run();
   } finally {
      Object.assign(console, real);
   }
   return lines.join('\n');
};

type Call = { fn: string; args: Record<string, unknown> };
/** A database that answers every claim with `answer` ('throw' and 'error' = it is not well). */
const fakeDb = (answer: string) => {
   const calls: Call[] = [];
   return {
      calls,
      names: () => calls.map((c) => c.fn).filter((fn) => fn.startsWith('messenger_same')),
      rpc: (fn: string, args: Record<string, unknown>) => {
         calls.push({ fn, args });
         if (fn === 'read_meta_secret') return Promise.resolve({ data: 'token', error: null });
         if (answer === 'throw') throw new Error(SECRET_WORDS);
         if (answer === 'error') return Promise.resolve({ data: null, error: { code: '57014', message: SECRET_WORDS } });
         return Promise.resolve({ data: fn === 'messenger_same_claim' ? answer : null, error: null });
      }
   };
};

Deno.test('the fingerprint: spaces do not matter; words, a title, a button and a link do', async () => {
   const base = await hashOf({ text: 'Hi Ana.  Please\n\nsend it. ', card });
   assertEquals(base, await hashOf({ text: ' Hi Ana. Please send it.', card: { ...card, title: ' Go  on ' } }));
   assertEquals(base.length, 64);
   for (const other of [
      { text: 'Hi Ben. Please send it.', card },
      { text: 'Hi Ana. Please send it.' },
      { text: 'Hi Ana. Please send it.', card: { ...card, title: 'Stop' } },
      { text: 'Hi Ana. Please send it.', card: { ...card, button: { ...card.button, title: 'Close' } } },
      { text: 'Hi Ana. Please send it.', card: { ...card, button: { ...card.button, url: 'https://example.test/b' } } },
      { text: 'Hi Ana. Please send it.', card: { ...card, moreButtons: [{ title: 'More', url: 'https://example.test/c' }] } }
   ])
      assertNotEquals(base, await hashOf(other));
   // What it means and who sent it are not part of the message.
   assertEquals(base, await hashOf({ text: 'Hi Ana. Please send it.', card, answers: true, label: 'x' }));
});

Deno.test('the fingerprint of a template: its name and its values', async () => {
   const base = await hashOf({ name: 'moodeng_repay_reminder', params: ['Ana', '$10', 'today'] });
   assertEquals(base, await hashOf({ name: 'moodeng_repay_reminder', params: [' Ana', '$10 ', 'today'] }));
   assertNotEquals(base, await hashOf({ name: 'moodeng_repay_reminder', params: ['Ana', '$10', 'tomorrow'] }));
   assertNotEquals(base, await hashOf({ name: 'moodeng_limit_up', params: ['Ana', '$10', 'today'] }));
   assertNotEquals(await hashOf({ name: 'x', params: ['a b', 'c'] }), await hashOf({ name: 'x', params: ['a', 'b c'] }));
});

Deno.test('what a repeat means: a person first, then an answer, then noise, else watched', () => {
   const kinds: Array<[SameContent, string]> = [
      [{ text: 'x' }, 'auto'],
      [{ text: 'x', sameIsNoise: true }, 'noise'],
      [{ text: 'x', answers: true, sameIsNoise: true }, 'answers'],
      [{ text: 'x', byTeam: true, answers: true }, 'team'],
      [{ text: 'x', humanAgent: true }, 'team'],
      [{ text: 'x', humanAgent: false, byTeam: false }, 'auto']
   ];
   for (const [content, kind] of kinds) assertEquals(kindOf(content), kind);
});

Deno.test('asked with the person, the fingerprint and the kind; only "same" holds a message back', async () => {
   for (const [flags, kind] of [[{}, 'auto'], [{ sameIsNoise: true }, 'noise'], [{ answers: true }, 'answers'], [{ byTeam: true }, 'team']] as const)
      for (const [answer, out] of [['send', 'send'], ['send_same', 'send'], ['same', 'same'], ['what', 'send'], ['error', 'send'], ['throw', 'send']] as const) {
         const db = fakeDb(answer);
         const content = { text: SECRET_WORDS, card, ...flags };
         const said = await printed(async () => assertEquals(await claimSame(db, PSID, content), out));
         assertEquals(db.calls, [{ fn: 'messenger_same_claim', args: { p_person: PSID, p_hash: await hashOf(content), p_kind: kind, p_label: null } }]);
         assertEquals([said.includes('PRIVATE'), said.includes(await hashOf(content)), said.includes(PSID)], [false, false, false]);
      }
});

Deno.test('the name of the sender goes along, whatever the kind; a template is named by itself', async () => {
   for (const flags of [{}, { answers: true }, { byTeam: true }, { sameIsNoise: true }]) {
      const db = fakeDb('send');
      await claimSame(db, PSID, { text: 'x', ...flags, label: 'some_sender' });
      assertEquals(db.calls[0].args.p_label, 'some_sender');
   }
   const db = fakeDb('send');
   await withMeta(200, () => sendUtilityTemplate(db, PSID, T));
   assertEquals(db.calls.find((c) => c.fn === 'messenger_same_claim')?.args.p_label, 'moodeng_limit_up');
});

Deno.test('call reminders and the ask for a password are never held back', async () => {
   const src = async (f: string) => (await Deno.readTextFile(new URL(f, import.meta.url))).replace(/\s+/g, ' ');
   const calls = await src('./videoCall.ts');
   for (const label of ['call_reminder', 'call_countdown', 'call_waiting']) assert(calls.includes(`answers: true, label: '${label}'`), label);
   assert((await src('./lockedPdfChat.ts')).includes("answers: true, label: 'pdf_password_ask'"));
});

Deno.test('the log line: who (4 characters), the kind, the sender, and if it went out', async () => {
   const line = (answer: string) => printed(() => claimSame(fakeDb(answer), PSID, { text: 'x', sameIsNoise: true, label: 'photo_thanks' }));
   assertEquals(await line('same'), '[same message] 3640… kind=noise from=photo_thanks held back');
   assertEquals(await line('send_same'), '[same message] 3640… kind=noise from=photo_thanks a repeat, sent');
   assertEquals(await line('send'), '');
});

Deno.test('a release that fails is no problem of the sender', async () => {
   for (const answer of ['error', 'throw']) {
      const said = await printed(() => releaseSame(fakeDb(answer), PSID, { text: SECRET_WORDS }));
      assert(said.includes('not released') && !said.includes('PRIVATE'));
   }
});

// ---- text and cards ----
const world = (db: ReturnType<typeof fakeDb>, sent: DirectSendResult = { ok: true }, over: { stoppedAt?: string; lastSeenAt?: string } = {}) => {
   const out: DirectContent[] = [];
   const real = ownOnlyDeps(db);
   const deps: OwnOnlyDeps = {
      ...real,
      mode: () => Promise.resolve('on'),
      contact: () =>
         Promise.resolve({ psid: PSID, accounts: 1, allTest: false, ghosted: false, name: null, lastSeenAt: new Date().toISOString(), stoppedAt: null, lastOutAt: null, teamTypedAt: null, ...over }),
      send: (_psid, content) => (out.push(content), Promise.resolve(sent))
   };
   return { deps, out };
};

Deno.test('text and card are one message: asked once, and held back as a whole with an answer no caller retries', async () => {
   const db = fakeDb('send');
   const w = world(db);
   assertEquals(await ownOnlySendWith(w.deps, 'contact-1', { text: 'x', card }), { ok: true });
   assertEquals([db.names(), w.out.length], [['messenger_same_claim'], 1]);
   const again = fakeDb('same');
   const held = world(again);
   await printed(async () => assertEquals(await ownOnlySendWith(held.deps, 'contact-1', { text: 'x', card }), { ok: true, skipped: 'said_already' }));
   assertEquals([again.names(), held.out.length], [['messenger_same_claim'], 0]);
});

Deno.test('stopped or outside the 24 hours: not asked, nothing is written down', async () => {
   for (const over of [{ stoppedAt: new Date(Date.now() + 1000).toISOString() }, { lastSeenAt: new Date(Date.now() - 30 * 3_600_000).toISOString() }]) {
      const db = fakeDb('send');
      await printed(async () => assertEquals((await ownOnlySendWith(world(db, { ok: true }, over).deps, 'contact-1', { text: 'x' }))?.ok, false));
      assertEquals(db.names(), []);
   }
});

Deno.test('released only when Facebook said no before anything went out', async () => {
   const cases: Array<[DirectSendResult, boolean]> = [
      [{ ok: false, reason: 'send_failed', sentParts: 0, refused: true }, true],
      [{ ok: false, reason: 'send_failed', refused: true }, true],
      [{ ok: false, reason: 'send_failed', sentParts: 1, refused: true }, false], // the text is there, the card is not
      [{ ok: false, reason: 'send_failed', sentParts: 0, refused: false }, false], // a timeout: it may be there
      [{ ok: false, reason: 'send_failed' }, false]
   ];
   for (const [sent, released] of cases) {
      const db = fakeDb('send');
      await printed(async () => assertEquals(await ownOnlySendWith(world(db, sent).deps, 'contact-1', { text: 'x', card }), { ok: false, reason: 'send_failed' }));
      assertEquals(db.names(), released ? ['messenger_same_claim', 'messenger_same_release'] : ['messenger_same_claim']);
   }
});

// ---- templates ----
/** Meta: `status` for the message itself, 0 = no answer. */
const withMeta = async (status: number, run: () => Promise<unknown>): Promise<number> => {
   const real = globalThis.fetch;
   let messages = 0;
   globalThis.fetch = ((url: string) => {
      if (!String(url).includes('/messages')) return Promise.resolve(new Response('{"data":[]}'));
      messages++;
      if (!status) return Promise.reject(new Error('timed out'));
      return Promise.resolve(new Response(JSON.stringify(status === 200 ? { message_id: 'm1' } : { error: { code: 100, message: 'no' } }), { status }));
   }) as typeof fetch;
   try {
      await printed(run);
   } finally {
      globalThis.fetch = real;
   }
   return messages;
};
const T = { name: 'moodeng_limit_up', params: ['Ana', '$10', '$15'] };

Deno.test('a template: sent, held back, refused (released) or no answer (kept)', async () => {
   for (const [answer, status, ok, sends, names] of [
      ['send', 200, true, 1, ['messenger_same_claim']],
      ['same', 200, true, 0, ['messenger_same_claim']],
      ['send', 400, false, 1, ['messenger_same_claim', 'messenger_same_release']],
      ['send', 0, false, 1, ['messenger_same_claim']],
      ['error', 200, true, 1, ['messenger_same_claim']]
   ] as const) {
      const db = fakeDb(answer);
      let result: Awaited<ReturnType<typeof sendUtilityTemplate>> | null = null;
      assertEquals(await withMeta(status, async () => (result = await sendUtilityTemplate(db, PSID, T))), sends);
      assertEquals([result!.ok, db.names()], [ok, [...names]]);
      assertEquals((result as { skipped?: string } | null)?.skipped, answer === 'same' ? 'said_already' : undefined);
   }
});

// The two repeats that are only noise, and nobody else: a third needs the owner's word, so this list is kept by hand.
Deno.test('only the photo thank-you, the photo "why" and the "can\'t pay on time" line are noise', async () => {
   const found: string[] = [];
   for await (const file of Deno.readDir(new URL('.', import.meta.url)))
      if (file.name.endsWith('.ts') && !file.name.endsWith('.test.ts') && file.name !== 'sameMessage.ts') {
         const times = (await Deno.readTextFile(new URL(file.name, import.meta.url))).split('sameIsNoise: true').length - 1;
         if (times) found.push(`${file.name} ${times}`);
      }
   assertEquals(found.sort(), ['borrowerNotificationDelivery.ts 1', 'incomeDocs.ts 2']);
});

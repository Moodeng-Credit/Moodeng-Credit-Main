import { assertEquals } from 'jsr:@std/assert@1';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { pageOutgoingFromGraph } from './metaConversation.ts';
import { META_PAGE_ID, readPageOutgoing } from './metaMessenger.ts';
import { pageOutgoingWith } from './pageTyped.ts';

// Made-up chat: the shape Meta gives with `tags`.
const PSID = '24000000000000001';
const msg = (at: string, from: string, ...tags: string[]) => ({ id: `m_${at}`, created_time: `2026-12-25T${at}+0000`, from: { id: from }, tags: { data: tags.map((name) => ({ name })) } });
const ms = (at: string) => Date.parse(`2026-12-25T${at}+0000`);
const CHAT = [
   msg('03:10:00', META_PAGE_ID, 'inbox', 'read', 'source:web'),
   msg('03:05:00', PSID, 'inbox', 'source:mobile'),
   msg('03:01:00', META_PAGE_ID, 'inbox', 'read', 'messenger', 'source:mobile'),
   msg('02:50:00', META_PAGE_ID, 'inbox', 'source:mobile')
];

Deno.test('typed by a person = what the Page sent from a phone; our own sends and theirs never count', () => {
   assertEquals(pageOutgoingFromGraph(CHAT, META_PAGE_ID), { typedAt: ms('03:01:00'), lastOutAt: ms('03:10:00') });
   assertEquals(pageOutgoingFromGraph([CHAT[0], CHAT[1]], META_PAGE_ID), { typedAt: null, lastOutAt: ms('03:10:00') });
   assertEquals(pageOutgoingFromGraph([CHAT[1]], META_PAGE_ID), { typedAt: null, lastOutAt: null });
   for (const none of [undefined, null, [], [{}], [{ created_time: 'soon', from: { id: META_PAGE_ID } }]])
      assertEquals(pageOutgoingFromGraph(none, META_PAGE_ID), { typedAt: null, lastOutAt: null });
});

Deno.test('Meta gives no source any more: we cannot tell, it is never "nobody typed"', () => {
   assertEquals(pageOutgoingFromGraph([msg('03:10:00', META_PAGE_ID, 'inbox'), { ...CHAT[2], tags: undefined }], META_PAGE_ID), { typedAt: undefined, lastOutAt: ms('03:10:00') });
});

const withMeta = async <T>(answers: Array<{ status: number; body: unknown }>, run: () => Promise<T>) => {
   const real = globalThis.fetch;
   const urls: string[] = [];
   globalThis.fetch = ((u: string | URL | Request) => {
      urls.push(String(u));
      const a = answers[Math.min(urls.length, answers.length) - 1];
      return Promise.resolve(new Response(JSON.stringify(a.body), { status: a.status }));
   }) as typeof fetch;
   try {
      return { got: await run(), urls };
   } finally {
      globalThis.fetch = real;
   }
};
const svc = (over: Record<string, unknown> = {}, read: string | null = 'on') =>
   fakeSvc({ telegram_bot_settings: read === null ? [] : [{ key: 'messenger_own_read', value: read }] }, { read_meta_secret: 'token', messenger_psid_for: PSID, ...over }) as never;

Deno.test('the chat is read once, and once more when Meta refuses; still refused = null, no chat = nothing sent', async () => {
   const chat = { status: 200, body: { data: [{ messages: { data: CHAT } }] } };
   const busy = { status: 400, body: { error: { code: 613, message: 'calls to this api have exceeded the rate limit' } } };
   const first = await withMeta([chat], () => readPageOutgoing(svc(), PSID, 40, 0));
   assertEquals([first.got, first.urls.length, first.urls[0].includes('tags')], [{ typedAt: ms('03:01:00'), lastOutAt: ms('03:10:00') }, 1, true]);
   const again = await withMeta([busy, chat], () => readPageOutgoing(svc(), PSID, 40, 0));
   assertEquals([again.got?.typedAt, again.urls.length], [ms('03:01:00'), 2]);
   assertEquals((await withMeta([busy], () => readPageOutgoing(svc(), PSID, 40, 0))).got, null);
   assertEquals((await withMeta([{ status: 200, body: { data: [] } }], () => readPageOutgoing(svc(), PSID, 40, 0))).got, { typedAt: null, lastOutAt: null });
   assertEquals((await withMeta([chat], () => readPageOutgoing(svc(), 'not-a-facebook-id', 40, 0))).urls, []);
});

Deno.test('one contact: the old log is asked only without a Facebook id or with the switch off; a failed read is never "nobody"', async () => {
   const seen = { typedAt: 5, lastOutAt: 9 };
   const ask = (s: unknown, answer: typeof seen | null = seen) => pageOutgoingWith({ svc: () => Promise.resolve(s as never), read: () => Promise.resolve(answer) }, 'contact-1', 40);
   assertEquals(await ask(svc()), seen);
   assertEquals(await ask(svc(), null), 'unreadable');
   assertEquals([await ask(null), await ask(svc({}, 'off')), await ask(svc({}, null)), await ask(svc({ messenger_psid_for: null }))], [null, null, null, null]);
   const down = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: 'down' } }) }) }) }), rpc: () => Promise.resolve({ data: PSID, error: null }) };
   assertEquals(await ask(down), 'unreadable');
});

// The team post about Claude's suggestion. Everyone here is made up; nothing is sent.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't' })) Deno.env.set(k, v);
import { claudeReadText, postClaudeReads } from './claudeReadsPost.ts';
import { memoryDb } from './paperTryDb.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const sign = (n: string) => ({ sign: `Sign ${n}`, proof: `proof ${n}` });
const read = { why: 'Pay lands twice a month. One loan app is paid. A third sentence.', questions: ['Who is Ana?', 'Where is December?', 'A third?'], good: [1, 2, 3].map((n) => sign(`good ${n}`)), bad: [1, 2, 3, 4].map((n) => sign(`bad ${n}`)), video: { heard: 'yes', note: 'said the same job as typed.' } };

Deno.test('ask: the fixed words, in this order', () => {
   assertEquals(
      claudeReadText('Test Person', 'ask', read),
      `🟡 Claude read the papers of Test Person: ask before lending
Pay lands twice a month. One loan app is paid.
Ask them:
1. Who is Ana?
2. Where is December?
What Claude saw:
• Sign bad 1: proof bad 1
• Sign bad 2: proof bad 2
• Sign bad 3: proof bad 3
• Sign good 1: proof good 1
• Sign good 2: proof good 2
🎥 Video: said the same job as typed.
Claude suggests, you decide. It can be wrong.`
   );
});

Deno.test('lend, reject, a video nobody could hear, and no video', () => {
   const lend = claudeReadText('Test Person', 'lend', { ...read, video: { heard: 'no', note: 'mumbled' } });
   assertEquals(lend.split('\n')[0], '🟢 Claude read the papers of Test Person: looks fine to lend');
   assertStringIncludes(lend, '🎥 Video: Claude could not hear it. Please listen to it.');
   assert(!/Ask them|mumbled/.test(lend));
   const reject = claudeReadText('Test Person', 'reject', { ...read, video: null });
   assertEquals(reject.split('\n')[0], '🔴 Claude read the papers of Test Person: Claude would say no');
   assert(!/Ask them|🎥/.test(reject));
   assertEquals(claudeReadText('', 'lend', {}), '🟢 Claude read the papers of somebody: looks fine to lend\nClaude suggests, you decide. It can be wrong.');
});

Deno.test('always under 900 characters, and the last line is always there', () => {
   const long = 'word '.repeat(120);
   const big = { sign: long, proof: long };
   const text = claudeReadText(long, 'ask', { why: long, questions: [long, long], good: [big, big], bad: [big, big, big], video: { heard: 'yes', note: long } });
   assert(text.length < 900, String(text.length));
   assert(text.endsWith('It can be wrong.') && text.includes('2. word'));
});

const U = '00000000-0000-4000-8000-00000000000a';
const P = '00000000-0000-4000-8000-00000000000b';
const now = Date.now();
const row = (n: number, more: Any = {}) => ({ id: `r${n}`, user_id: U, pre_screening_id: P, outcome: 'ask', read, posted_at: null, created_at: new Date(now - n * 60_000).toISOString(), ...more });
const db = (reads: Any[], settings: Any[] = [], card: Any = { chat: '-5', msg: 42 }) =>
   memoryDb({
      telegram_bot_settings: [{ key: 'prescreen_chat_id', value: '-1' }, ...settings], claude_reads: reads,
      users: [{ id: U, display_name: 'Account Name' }], pre_screenings: [{ id: P, user_id: U, name: 'Test Person', team_card: card, created_at: new Date(now).toISOString() }]
   }, {});
const run = async (m: Any, go: () => Promise<Any> = () => postClaudeReads(m.svc, { now })) => {
   const real = globalThis.fetch;
   const posts: Any[] = [];
   globalThis.fetch = ((url: Any, init: Any) => {
      if (String(url).includes('api.telegram.org')) posts.push(JSON.parse(String(init.body)));
      return Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }));
   }) as typeof fetch;
   try {
      return { out: await go(), posts };
   } finally {
      globalThis.fetch = real;
   }
};

Deno.test('each answer is posted once, under the sign-up card, with two buttons', async () => {
   const m = db([row(1), row(2, { posted_at: new Date(now).toISOString() }), row(3, { created_at: new Date(now - 2 * 86_400_000).toISOString() })]);
   assertEquals((await run(m, () => postClaudeReads(m.svc, { now, dry: true }))).out, { would_post: 1 });
   const { out, posts } = await run(m, () => Promise.all([postClaudeReads(m.svc, { now }), postClaudeReads(m.svc, { now })]));
   assertEquals([out.map((o: Any) => o.posted).sort(), posts.length], [[0, 1], 1]);
   assertEquals([posts[0].chat_id, posts[0].reply_to_message_id, posts[0].parse_mode], ['-5', 42, undefined]);
   assertEquals(posts[0].reply_markup.inline_keyboard.flat(), [{ text: 'Open this person', url: `https://moodeng.app/admin/user/${U}` }, { text: "Claude's answers", url: 'https://moodeng.app/admin/claude-reads' }]);
   assertEquals((await run(m)).posts.length, 0);
});

Deno.test('no card: the sign-up chat; switched off: nothing is taken; ten at a time', async () => {
   const none = await run(db([row(1)], [], null));
   assertEquals([none.posts[0].chat_id, none.posts[0].reply_to_message_id], ['-1', undefined]);
   const off = db([row(1)], [{ key: 'claude_reads_posts', value: 'off' }]);
   assertEquals([(await run(off)).out, off.tables.claude_reads[0].posted_at], [{ off: true }, null]);
   assertEquals((await run(db(Array.from({ length: 12 }, (_x, i) => row(i + 1))))).posts.length, 10);
});

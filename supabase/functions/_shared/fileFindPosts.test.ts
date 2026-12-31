import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { adminProfileUrl, OPEN_PROFILE_TEXT } from './adminProfile.ts';
import { CHECK_SAYS } from './fileCheckKinds.ts';
import { FILE_FIND_TITLE, type FileFind, fileFindCard, postFileFinds } from './fileFindPosts.ts';
import { toTelegram } from './teamCard.ts';

// Made-up people and files only.
const find = (over: Partial<FileFind> = {}): FileFind => ({
   etag: 'etag-1',
   user_id: 'user-1',
   bucket: 'income-docs',
   path: 'user-1/slip.png',
   sent_at: '2026-12-31T07:05:00Z',
   doc_type: 'payslip',
   lines: [{ kind: 'ai', state: 'bad', reason: 'The file itself says it was made with ChatGPT.' }],
   ...over
});
const LINA = { id: 'user-1', display_name: 'Lina Villar', username: 'lina_sample' };

Deno.test('the card: whose file, what was found, when it came, one button', () => {
   const card = fileFindCard(find(), LINA);
   assertEquals(card.url, adminProfileUrl('user-1'));
   assertEquals(card.buttons, [{ text: OPEN_PROFILE_TEXT, url: adminProfileUrl('user-1') }]);
   assertEquals(
      toTelegram(card),
      [
         '👀 A file to look at: Lina Villar',
         '👀 Look at this first\n• Made with AI. The file itself says it was made with ChatGPT.',
         'Paper: payslip\nSent: Dec 31, 2:05 PM'
      ].join('\n\n')
   );
});

Deno.test('the first line starts with the words the database rule looks for', async () => {
   const sql = await Deno.readTextFile(new URL('../../migrations/20261231170000_file_find_posts.sql', import.meta.url));
   assertStringIncludes(sql, `select 26, '^${FILE_FIND_TITLE}'`);
   assert(toTelegram(fileFindCard(find(), null)).startsWith(FILE_FIND_TITLE));
});

Deno.test('the name, else the @username, else "someone"', () => {
   const title = (p: Parameters<typeof fileFindCard>[1]) => fileFindCard(find(), p).title.slice(FILE_FIND_TITLE.length);
   assertEquals(title({ id: 'user-1', display_name: '  Lina\n Villar ', username: 'lina_sample' }), 'Lina Villar');
   assertEquals(title({ id: 'user-1', display_name: ' ', username: 'lina_sample' }), '@lina_sample');
   assertEquals(title({ id: 'user-1', display_name: null, username: null }), 'someone');
   assertEquals(title(null), 'someone');
   assert(title({ id: 'user-1', display_name: 'Lina '.repeat(40) }).length <= 60);
});

Deno.test('red when a line can’t be real, else "check"', () => {
   const look = { kind: 'ai' as const, state: 'look' as const, reason: 'The file has an AI stamp.' };
   assertEquals(fileFindCard(find({ lines: [look] }), LINA).tone, 'check');
   assertEquals(fileFindCard(find({ lines: [look, { kind: 'dates', state: 'bad', reason: 'It says June 31.' }] }), LINA).tone, 'bad');
});

Deno.test('the lines: the admin’s words, the reason after a full stop, in the order given', () => {
   const checks = (lines: FileFind['lines']) => fileFindCard(find({ lines }), LINA).checks;
   assertEquals(
      checks([
         { kind: 'dates', state: 'bad', reason: 'It says June 31.' },
         { kind: 'ai', state: 'look', reason: null }
      ]),
      [`${CHECK_SAYS.dates.bad}. It says June 31.`, CHECK_SAYS.ai.look]
   );
   const [long] = checks([{ kind: 'numbers', state: 'bad', reason: 'word '.repeat(80) }]);
   assert(long.length <= 320 && long.endsWith('…'));
});

Deno.test('a kind or answer we do not know is left out, never "undefined"', () => {
   const odd = [
      { kind: 'smell', state: 'bad', reason: 'x' },
      { kind: 'ai', state: 'maybe', reason: 'x' }
   ] as unknown as FileFind['lines'];
   assertEquals(fileFindCard(find({ lines: odd }), LINA).checks, ['Open the file and look.']);
   assertEquals(fileFindCard(find({ lines: [...odd, ...find().lines] }), LINA).checks.length, 1);
});

Deno.test('no paper type, or one we have no words for: no "Paper" line', () => {
   for (const doc_type of [null, 'gscore'])
      assertEquals(
         fileFindCard(find({ doc_type }), LINA).facts.map((f) => f.label),
         ['Sent']
      );
   assertEquals(fileFindCard(find({ doc_type: 'gcash_history' }), LINA).facts[0], { label: 'Paper', value: 'GCash history' });
});

type Fake = { finds?: FileFind[]; chat?: string | null; takeError?: string; chatError?: string; namesError?: string; failFor?: string };
const world = (w: Fake) => {
   const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
   const sent: Array<{ chat: unknown; text: string; options: unknown }> = [];
   const settings = w.chatError
      ? { data: null, error: { message: w.chatError } }
      : { data: w.chat === null ? null : { value: w.chat ?? '-100' }, error: null };
   const names = w.namesError
      ? { data: null, error: { message: w.namesError } }
      : { data: [LINA, { id: 'user-2', display_name: null, username: 'ben_sample' }], error: null };
   const svc = {
      rpc: (fn: string, args: Record<string, unknown>) => {
         calls.push({ fn, args });
         if (fn === 'take_file_finds')
            return Promise.resolve(w.takeError ? { data: null, error: { message: w.takeError } } : { data: w.finds ?? [], error: null });
         return Promise.resolve({ data: null, error: null });
      },
      from: (table: string) => ({
         select: () => ({
            in: () => Promise.resolve(table === 'users' ? names : { data: [], error: null }),
            eq: () => ({ maybeSingle: () => Promise.resolve(settings) })
         })
      })
   };
   const send = (chat: unknown, text: string, options: { aboutUserIds?: string[] } = {}) => {
      if (w.failFor && options.aboutUserIds?.includes(w.failFor)) return Promise.reject(new Error('chat not found'));
      sent.push({ chat, text, options });
      return Promise.resolve({ message_id: 1 });
   };
   const run = (dry?: boolean) => postFileFinds(svc as never, { dry, send: send as never });
   const untaken = () => calls.filter((c) => c.fn === 'untake_file_finds').map((c) => c.args.p_etags);
   return { run, calls, sent, untaken };
};
const TWO = [find(), find({ etag: 'etag-2', user_id: 'user-2', path: 'user-2/bill.png', doc_type: 'bill' })];

Deno.test('dry: only the texts, nothing marked and nothing sent', async () => {
   const w = world({ finds: TWO });
   const r = await w.run(true);
   assertEquals(w.calls, [{ fn: 'take_file_finds', args: { p_limit: 5, p_claim: false } }]);
   assertEquals(w.sent, []);
   assertEquals([r.ok, r.found, r.posted, r.failed], [true, 2, 0, 0]);
   assertEquals(
      r.posts?.map((t) => t.split('\n')[0]),
      ['👀 A file to look at: Lina Villar', '👀 A file to look at: @ben_sample']
   );
});

Deno.test('real: every file once, about its person, with the profile button', async () => {
   const w = world({ finds: TWO });
   assertEquals(await w.run(), { ok: true, found: 2, posted: 2, failed: 0 });
   assertEquals(w.calls, [{ fn: 'take_file_finds', args: { p_limit: 5, p_claim: true } }]);
   assertEquals(
      w.sent.map((s) => [s.chat, s.options]),
      ['user-1', 'user-2'].map((id) => [
         '-100',
         { inlineKeyboard: [[{ text: OPEN_PROFILE_TEXT, url: adminProfileUrl(id) }]], aboutUserIds: [id] }
      ])
   );
});

Deno.test('nothing new: nothing sent', async () => {
   const w = world({});
   assertEquals(await w.run(), { ok: true, found: 0, posted: 0, failed: 0 });
   assertEquals([w.sent.length, w.untaken().length], [0, 0]);
});

Deno.test('a post that did not go out is free again, only that one', async () => {
   const w = world({ finds: TWO, failFor: 'user-1' });
   assertEquals(await w.run(), { ok: false, found: 2, posted: 1, failed: 1 });
   assertEquals(w.untaken(), [['etag-1']]);
});

Deno.test('no chat, or a chat we could not read: nothing sent, all free again', async () => {
   for (const [fake, skipped] of [
      [{ chat: null }, 'kyc_alert_chat_id not set'],
      [{ chat: ' ' }, 'kyc_alert_chat_id not set'],
      [{ chatError: 'no answer' }, 'no answer']
   ] as Array<[Fake, string]>) {
      const w = world({ finds: TWO, ...fake });
      assertEquals(await w.run(), { ok: false, found: 2, posted: 0, failed: 0, skipped });
      assertEquals([w.sent.length, w.untaken()], [0, [['etag-1', 'etag-2']]]);
   }
});

Deno.test('names not read: the post still goes out', async () => {
   const w = world({ finds: [find()], namesError: 'no answer' });
   assertEquals((await w.run()).posted, 1);
   assertStringIncludes(w.sent[0].text, `${FILE_FIND_TITLE}someone`);
});

Deno.test('the files could not be taken: says so, never throws', async () => {
   for (const dry of [true, false]) {
      const w = world({ takeError: 'function does not exist' });
      assertEquals(await w.run(dry), { ok: false, found: 0, posted: 0, failed: 0, skipped: 'function does not exist' });
      assertEquals([w.sent.length, w.untaken().length], [0, 0]);
   }
});

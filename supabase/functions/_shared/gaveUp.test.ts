// A sign-up whose grade crashed at every try (gaveUp.ts, preScreenCatchUp.noScoreCards): no score, and the team still gets its card.
// Made-up people, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't', ADMIN_API_TOKEN: 'admin' })) Deno.env.set(k, v);
Deno.env.delete('DEEPSEEK_API_KEY');

import { CLAUDE_MODEL, type LineQuestion, type LineRow, type LineStore, setLineStore, SIGNUP_GRADE } from './claudeLine.ts';
import { gaveUpLine } from './gaveUp.ts';
import { GRADE_MAX_BYTES, tooBigLine } from './gradeSize.ts';
import { setMainAi } from './mainAi.ts';
import { memoryDb } from './paperTryDb.ts';
import { preScreenCard } from './preScreenCard.ts';
import { cardDue, type CatchUpRow, noScoreCards, outOfTries, preScreenCatchUp } from './preScreenCatchUp.ts';
import { gradePreScreening } from './preScreening.ts';
import { toTelegram } from './teamCard.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const MB = 1024 * 1024;
const LINE = 'The AI could not score this sign-up after 3 tries. No score. Watch the answers and open the files yourself.';
// So big that lighter photos (gradeSize.ts) do not fit either.
const LOAD = { bytes: 141 * MB, files: 7, limit: GRADE_MAX_BYTES };

// ── the same stand-ins as gradeSize.test.ts ────────────────────────────────────────────────────────────────────────
const ID = '00000000-0000-4000-8000-000000000001';
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const line = () => {
   const rows = new Map<string, LineRow & { q: LineQuestion }>();
   const store: LineStore = {
      on: () => Promise.resolve(true),
      find: (hash) => Promise.resolve(rows.get(hash) ?? null),
      add: (q) => {
         if (!rows.has(q.hash)) rows.set(q.hash, { status: 'waiting', answer: null, asked_at: new Date().toISOString(), q });
         return Promise.resolve();
      }
   };
   const answer = () => {
      for (const r of rows.values()) Object.assign(r, { status: 'answered', answer: answerTo(r.q) });
   };
   return { store, rows, answer };
};
const clip = { person_visible: true, one_person: true, live_person: true, reading: null, language: 'Taglish', light: 'good', place: 'indoors', moving: null, posture: 'sitting', sound: 'clear', serious: null, messy: null, note: '' };
const read = { readable: true, doc_type: 'payslip', holder_name: 'Test Person', currency: 'PHP', transactions: 2, monthly_in: 15000, monthly_income_usd: 260, warnings: [] };
const answerTo = (q: LineQuestion): unknown =>
   q.feature === SIGNUP_GRADE
      ? {
           answers: [{ q: 'intro', transcript: 'Hello po, I drive a tricycle', seen: clip, score: 8, note: 'Clear.' }, { q: 'job', score: 6, note: 'Short.' }, { q: 'work', score: 7, note: '', photo: null }],
           income: { score: 7, note: 'A month of pay.', read }, medical: null, flags: [], summary: 'Drives a tricycle.', repay_chance: 75, reasons: ['steady pay']
        }
      : q.feature.endsWith('_gambling')
        ? { lines: [{ text: 'Payment to Test Grocery', betting: false, name: null }] }
        : q.feature === 'sample_papers'
          ? { lines: [], addresses: [], company: null, paid: null, name: null, employee_no: null }
          : { wrong_words: [], names: [] };

/** A video, a job photo and five papers. */
const person = (over: Any = {}): Any => ({
   id: ID, token: 'tok', name: 'Test Person', user_id: null, status: 'sent', created_at: ago(40), sent_at: ago(30), graded_at: null, grade: null, score: null, grade_error: null,
   questions: [{ id: 'intro', text: 'Who are you?', kind: 'video', good: '' }, { id: 'job', text: 'Your job?', kind: 'text', good: '' }, { id: 'work', text: 'A photo at work', kind: 'photo', good: '' }],
   answers: [{ q: 'intro', video: 'tok/intro.webm' }, { q: 'job', text: 'I drive a tricycle' }, { q: 'work', photo: 'tok/work.jpg' }],
   income_files: [1, 2, 3, 4, 5].map((n) => ({ path: `tok/slip${n}.jpg`, name: `slip${n}.jpg`, mime: 'image/jpeg' })),
   team_decision: null, team_decided_at: null, team_card: null, intake_flow: false, intake_reads: null, ai_retries: 0, ai_retried_at: null, followup_sent_at: null, files_removed_at: null, late_tries: 0, late_tried_at: null, asks: null, ...over
});
/** `each` = the size of every photo in the listing, the video is 1 MB more; 'down' = the sizes cannot be listed. */
const world = (row: Any, each: number | 'down' = MB, key: string | null = 'switched-off', meanwhile?: (row: Any) => void) => {
   const m = memoryDb(
      {
         telegram_bot_settings: [{ key: 'prescreen_chat_id', value: '-1' }, { key: 'sample_papers', value: 'reject' }, { key: 'garbled_words', value: 'on' }, { key: 'signup_grader', value: 'claude' }],
         pre_screenings: [row].flat(), users: [], borrower_statements: [], locked_pdfs: []
      },
      {
         file: (p) => ({ bytes: new TextEncoder().encode(`made up ${p}`), mime: p.endsWith('.webm') ? 'video/webm;codecs=vp8,opus' : 'image/jpeg' }),
         // Asked for after the sign-up was read and before it is saved.
         rpc: { gemini_api_key: (_a: Any, t: Any) => (meanwhile?.(t.pre_screenings[0]), key) }
      }
   );
   const downloads: string[] = [];
   const inner = m.svc.storage.from;
   const names = ['intro.webm', 'work.jpg', 'slip1.jpg', 'slip2.jpg', 'slip3.jpg', 'slip4.jpg', 'slip5.jpg'];
   m.svc.storage.from = (b: string) => {
      const box = inner(b);
      return {
         ...box,
         download: (p: string) => (downloads.push(p), box.download(p)),
         list: (_folder: string, o: Any) =>
            Promise.resolve(
               each === 'down' && o?.limit === 1000
                  ? { data: null, error: { message: 'down' } }
                  : { data: names.map((name) => ({ name, created_at: ago(35), metadata: { size: each === 'down' ? 9 : name === 'intro.webm' ? each + MB : each, eTag: name } })), error: null }
            )
      };
   };
   return { ...m, downloads };
};
/** Runs it with no network. Back comes what was posted to the team and every address that was called. */
const net = async (l: ReturnType<typeof line>, go: () => Promise<unknown>) => {
   const real = globalThis.fetch;
   const posts: Any[] = [];
   const urls: string[] = [];
   const calls: Any[] = [];
   setLineStore(l.store);
   setMainAi({ gemini: true, key: 'switched-off' });
   globalThis.fetch = ((url: Any, init: Any) => {
      urls.push(String(url));
      if (String(url).endsWith('/kyc-cross-check')) calls.push({ body: JSON.parse(init.body), token: init.headers['X-Admin-Token'] });
      // Switched off: Google does not know the key.
      if (String(url).includes('googleapis.com')) return Promise.resolve(Response.json({ error: { code: 400, message: 'API key not valid' } }, { status: 400 }));
      if (!String(url).includes('api.telegram.org')) return Promise.resolve(Response.json([]));
      // The job photo under the card goes as a form.
      posts.push(typeof init.body === 'string' ? JSON.parse(init.body) : { photo: true });
      return Promise.resolve(Response.json({ ok: true, result: { message_id: 7, chat: { id: -1 } } }));
   }) as typeof fetch;
   try {
      return { out: (await go()) as Any, posts, urls, calls };
   } finally {
      globalThis.fetch = real;
      setLineStore(null);
      setMainAi(null);
   }
};
const grade = (m: Any, over: Any = {}) => gradePreScreening(m.svc, ID, 'd', over);
const DAY_MIN = 24 * 60;
/** Three crashes, the last one half an hour ago. */
const crashed = (over: Any = {}) => person({ ai_retries: 3, ai_retried_at: ago(30), ...over });
const graded = { status: 'graded', score: 70, verdict: 'good', graded_at: ago(20), grade: { overall: 70, answers: [] } };
const CARD = { chat: '-1', msg: 7 };
/** The cards among the posts: an ✅ the AI gives by itself is another post. */
const cardsOf = (posts: Any[]) => posts.filter((p) => JSON.stringify(p.reply_markup ?? null).includes(`ps:good:${ID}`));
const times = (text: string, part: string) => text.split(part).length - 1;

Deno.test('the line for the team', () => assertEquals(gaveUpLine({ tries: 3 }), LINE));

// ── the grade that only says there is none ─────────────────────────────────────────────────────────────────────────
Deno.test('out of tries: nothing is loaded, no AI is asked, saved as no score, and the team gets one card', async () => {
   const failedBefore = { status: 'failed', graded_at: ago(30), grade: { overall: null, answers: [] } };
   for (const over of [{}, failedBefore]) {
      for (const key of ['switched-off', 'a-real-key', null]) {
         const l = line();
         const m = world(crashed(over), MB, key);
         const { out, posts, urls } = await net(l, () => grade(m, { gaveUp: true }));
         const row = m.tables.pre_screenings[0];
         assertEquals([m.downloads, l.rows.size], [[], 0], String(key));
         // Only the team's chat and our own database.
         assert(urls.every((u) => /^https:\/\/(api\.telegram\.org|db\.test\/rest)\//.test(u)), urls.join(' '));
         assertEquals([row.status, row.score, row.verdict, row.grade.gave_up, row.grade_error], ['failed', null, null, { tries: 3 }, LINE]);
         assert(!('too_big' in row.grade));
         assertEquals(out, { ok: false, score: null, verdict: null, problems: [LINE], gave_up: { tries: 3 } });
         assertEquals(posts.length, 1);
         assertEquals([times(posts[0].text, LINE), posts[0].text.match(/^• /gm)?.length], [1, 1]);
         assert(posts[0].text.trimEnd().endsWith('No AI score'));
         assert(JSON.stringify(posts[0].reply_markup).includes(`ps:good:${ID}`));
         assertEquals([row.team_card, row.team_decision, row.followup_sent_at], [CARD, null, null]);
      }
   }
});

Deno.test('not out of tries, or together with another kind of run: nothing happens', async () => {
   const refused = { ok: false, error: 'not out of tries' };
   for (const [over, opts] of [
      [{ ai_retries: 2 }, {}],
      [{ team_card: CARD }, {}],
      [{ team_decision: 'good' }, {}],
      [graded, {}],
      // A score on a row that says "failed" stays too.
      [{ status: 'failed', grade: { overall: 70, answers: [] } }, {}],
      [{}, { tryGoals: true }],
      [{}, { mainOnly: true }],
      [{}, { late: { marks: [] } }],
      [{}, { tryGoals: true, dry: true }]
   ] as Any[]) {
      const l = line();
      const m = world(crashed(over));
      const before = structuredClone(m.tables.pre_screenings);
      const { out, posts, urls } = await net(l, () => grade(m, { gaveUp: true, ...opts }));
      assertEquals(out, refused, JSON.stringify([over, opts]));
      assertEquals([m.tables.pre_screenings, m.writes, m.downloads, l.rows.size, posts, urls], [before, [], [], 0, [], []]);
   }
   // Too big with a score: the older rule answers, and nothing happens either.
   const m = world(crashed(graded), 20 * MB);
   const before = structuredClone(m.tables.pre_screenings);
   const { out, urls } = await net(line(), () => grade(m, { gaveUp: true }));
   assertEquals([out.ok, m.tables.pre_screenings, m.writes, urls], [false, before, [], []]);
});

Deno.test('too big and out of tries: the card says too big, once', async () => {
   const m = world(crashed(), 20 * MB);
   const { out, posts } = await net(line(), () => grade(m, { gaveUp: true }));
   const g = m.tables.pre_screenings[0].grade;
   assertEquals([g.too_big, 'gave_up' in g, 'gave_up' in out, m.downloads, posts.length], [LOAD, false, false, [], 1]);
   assertEquals([times(posts[0].text, tooBigLine(LOAD)), times(posts[0].text, LINE)], [1, 0]);
});

Deno.test('dry: says what it would save, for any sign-up, and changes nothing', async () => {
   const past = { ...graded, team_card: CARD, team_decision: 'good', ai_retries: 0 };
   for (const [over, out_of_tries] of [[past, false], [{}, true]] as Any[]) {
      const l = line();
      const m = world(crashed(over));
      const before = structuredClone(m.tables.pre_screenings);
      const { out, posts, urls } = await net(l, () => grade(m, { gaveUp: true, dry: true }));
      assertEquals(out, { ok: true, dry: true, out_of_tries, would_save: { status: 'failed', score: null, grade_error: LINE }, card: { first_check: LINE, checks: 1, no_score_footer: true } });
      assertEquals([m.tables.pre_screenings, m.writes, m.downloads, l.rows.size, posts, urls], [before, [], [], 0, [], []]);
      assert(!JSON.stringify(out).includes('Test Person'));
   }
   const big = await net(line(), () => grade(world(crashed(), 20 * MB), { gaveUp: true, dry: true }));
   assertEquals([big.out.card.first_check, big.out.too_big], [tooBigLine(LOAD), LOAD]);
});

Deno.test('dry without gaveUp means nothing: graded as always', async () => {
   const l = line();
   const m = world(person());
   await net(l, () => grade(m));
   l.answer();
   assertEquals([(await net(l, () => grade(m, { dry: true }))).out.ok, m.tables.pre_screenings[0].score], [true, 70]);
});

Deno.test('graded, decided or posted in the meantime: that stays, and no card', async () => {
   for (const each of [MB, 20 * MB]) {
      for (const change of [{ status: 'graded', score: 70 }, { team_decision: 'not_fit' }, { team_card: { chat: '-1', msg: 5 } }]) {
         const m = world(crashed(), each, 'switched-off', (row) => Object.assign(row, change));
         const { out, posts } = await net(line(), () => grade(m, { gaveUp: true }));
         assertEquals([out.ok, out.changed, out.error, posts], [false, true, 'graded, decided or posted meanwhile', []]);
         assertEquals(m.tables.pre_screenings[0], crashedLike(m.tables.pre_screenings[0], change));
      }
   }
});
/** The made-up sign-up with only that change on it (its times are the ones it was made with). */
const crashedLike = (now: Any, change: Any) => ({ ...crashed(), created_at: now.created_at, sent_at: now.sent_at, ai_retried_at: now.ai_retried_at, ...change });

// ── the usual way ──────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('a sign-up with its tries left: waits, then gets its score, as always', async () => {
   const l = line();
   const m = world(person());
   const before = structuredClone(m.tables.pre_screenings[0]);
   const first = await net(l, () => grade(m));
   assertEquals([first.out.waits, first.posts.length, m.tables.pre_screenings[0]], [true, 0, before]);
   l.answer();
   const { out, posts } = await net(l, () => grade(m));
   const row = m.tables.pre_screenings[0];
   assertEquals([out.ok, row.status, row.score, row.grade.graded_by], [true, 'graded', 70, CLAUDE_MODEL]);
   assertEquals(['gave_up' in out, 'gave_up' in row.grade, cardsOf(posts).length], [false, false, 1]);
   assert(posts[0].text.includes('AI score 70/100') && !posts[0].text.includes('could not score'));
});

Deno.test('the last try itself ends without a score: saved, and the card says the same line', async () => {
   const l = line();
   const first = world(person({ ai_retries: 1 }));
   await net(l, () => grade(first));
   l.answer();
   for (const r of l.rows.values()) if (r.q.feature === SIGNUP_GRADE) Object.assign(r, { status: 'failed', answer: null });
   const before = structuredClone(first.tables.pre_screenings);
   const early = await net(l, () => grade(first));
   assertEquals([early.out.error, early.posts, first.tables.pre_screenings], ['waiting for Gemini', [], before]);

   const m = world(crashed());
   const { out, posts } = await net(l, () => grade(m));
   const row = m.tables.pre_screenings[0];
   assertEquals([out.ok, row.status, row.score, row.grade.gave_up], [false, 'failed', null, { tries: 3 }]);
   // The row keeps the technical reason.
   assert(row.grade_error.startsWith('gemini: ') && !row.grade_error.includes(LINE), row.grade_error);
   const cards = cardsOf(posts);
   assertEquals([cards.length, times(cards[0].text, LINE)], [1, 1]);
});

// ── the card ───────────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('the card: the line is the first check, once; with a score it is never there', () => {
   const card = (g: Any) => preScreenCard({ row: { ...person(), grade: g }, url: 'https://example.test/card', account: null, buttons: [] });
   const text = (g: Any) => toTelegram(card(g));
   const noScore = { overall: null, unheard: 2, answers: [], flags: ['🎥 something'], gambling: { count: 2, names: [{ name: 'OKBet', count: 2 }] } };
   const gave = text({ ...noScore, gave_up: { tries: 3 } });
   assertEquals([card({ ...noScore, gave_up: { tries: 3 } }).checks[0], times(gave, LINE)], [LINE, 1]);
   assert(gave.indexOf(LINE) < gave.indexOf('OKBet'), 'before the red ones');
   assertStringIncludes(gave, 'No AI score');
   assert(!/No AI score: watch|not heard/.test(gave));
   const other = text(noScore);
   assertStringIncludes(other, 'No AI score: watch the answers · 2 answers not heard');
   assertEquals(text({ ...noScore, gave_up: null }), other);
   const both = text({ ...noScore, gave_up: { tries: 3 }, too_big: LOAD });
   assertEquals([times(both, tooBigLine(LOAD)), times(both, LINE)], [1, 0]);
   const scored = { ...noScore, overall: 70 };
   assertEquals(text({ ...scored, gave_up: { tries: 3 } }), text(scored));
});

// ── who gets that card, and when ───────────────────────────────────────────────────────────────────────────────────
Deno.test('out of tries, and when its card is due', () => {
   const now = Date.now();
   const last = (minutes: number, over: Any = {}) => crashed({ ai_retried_at: ago(minutes), ...over }) as CatchUpRow;
   const failed = (minutes: number) => last(11, { status: 'failed', graded_at: ago(minutes) });
   const table: Array<[string, CatchUpRow, boolean, boolean]> = [
      ['11 minutes after the last try', last(11), true, true],
      ['9 minutes: it may still be running', last(9), true, false],
      ['2 tries', last(11, { ai_retries: 2 }), false, false],
      ['decided', last(11, { team_decision: 'good' }), false, false],
      ['has a card', last(11, { team_card: CARD }), false, false],
      ['graded', last(11, { status: 'graded', graded_at: ago(11) }), false, false],
      ['not sent', last(11, { status: 'open' }), false, false],
      ['saved as failed 11 minutes ago', failed(11), true, true],
      ['saved as failed 2 minutes ago: its card may be on its way', failed(2), true, false],
      ['8 days old', last(11, { created_at: ago(8 * DAY_MIN) }), true, false],
      ['5 tries: one card try left', last(11, { ai_retries: 5 }), true, true],
      ['6 tries: no card try left', last(11, { ai_retries: 6 }), true, false]
   ];
   for (const [what, row, out, due] of table) assertEquals([outOfTries(row), cardDue(row, now)], [out, due], what);
});

/** A list of sign-ups and who was asked for a card. */
const sweep = (rows: Any[]) => {
   const m = world(rows);
   const asked: string[] = [];
   const run = (now: number, over: Any = {}) => noScoreCards(m.svc, { now, ask: (id) => (asked.push(id), Promise.resolve()), ...over });
   return { m, asked, run, rows: m.tables.pre_screenings };
};
const MIN = 60_000;

Deno.test('one sign-up: claimed and asked once, again only while there is no card, three times at most', async () => {
   const now = Date.now();
   const s = sweep([crashed()]);
   assertEquals(await s.run(now, { dry: true }), { no_score: ['Test Person'] });
   assertEquals([s.asked, s.m.writes], [[], []]);
   assertEquals(await s.run(now), { no_score: ['Test Person'] });
   assertEquals([s.asked, s.rows[0].ai_retries, s.rows[0].ai_retried_at], [[ID], 4, new Date(now).toISOString()]);
   assertEquals(await s.run(now), { no_score: [] });
   await s.run(now + 15 * MIN);
   assertEquals([s.asked.length, s.rows[0].ai_retries], [2, 5]);
   await s.run(now + 30 * MIN);
   assertEquals([s.asked.length, s.rows[0].ai_retries], [3, 6]);
   assertEquals(await s.run(now + 45 * MIN), { no_score: [] });
   assertEquals(s.asked.length, 3);

   const posted = sweep([crashed()]);
   await posted.run(now);
   posted.rows[0].team_card = CARD;
   assertEquals([await posted.run(now + 15 * MIN), posted.asked.length], [{ no_score: [] }, 1]);
});

const five = () => Array.from({ length: 5 }, (_x, i) => crashed({ id: `00000000-0000-4000-8000-00000000020${i}`, name: `Test Person ${i}`, created_at: ago(200 - i) })).reverse();
Deno.test('three a run, the oldest first; two runs at the same moment ask for each one once', async () => {
   const now = Date.now();
   const s = sweep(five());
   assertEquals(await s.run(now), { no_score: ['Test Person 0', 'Test Person 1', 'Test Person 2'] });
   assertEquals(s.asked.map((id) => id.slice(-1)), ['0', '1', '2']);
   const two = sweep(five());
   const both = await Promise.all([two.run(now), two.run(now)]);
   assertEquals(two.asked.map((id) => id.slice(-1)).sort(), ['0', '1', '2']);
   assertEquals(both.flatMap((b) => b.no_score).length, 3);
});

Deno.test('a card call that fails stops nobody else, and a list that cannot be read is no crash', async () => {
   const s = sweep(five());
   const out = await s.run(Date.now(), { ask: (id: string) => (s.asked.push(id), Promise.reject(new Error('down'))) });
   assertEquals([out.no_score.length, s.asked.length], [3, 3]);
   const broken: Any = { from: () => { throw new Error('no database'); } };
   assertEquals(await noScoreCards(broken), { no_score: [], no_score_error: 'no database' });
});

Deno.test('the call it makes by itself, and a whole round: the sweep asks, the card is posted, never again', async () => {
   const m = world(crashed());
   const { calls } = await net(line(), () => noScoreCards(m.svc));
   assertEquals(calls, [{ body: { prescreen_gave_up: ID }, token: 'admin' }]);
   // It counts as a card try, and the card still goes out.
   const { posts } = await net(line(), () => grade(m, { gaveUp: true }));
   assertEquals([posts.length, m.tables.pre_screenings[0].team_card], [1, CARD]);
   assertEquals(await noScoreCards(m.svc, { now: Date.now() + 60 * MIN, ask: () => Promise.reject(new Error('asked again')) }), { no_score: [] });
});

Deno.test('the 30-minute sweep does it also while the AI is down, and a sign-up with its tries left goes its own way', async () => {
   const other = '00000000-0000-4000-8000-000000000002';
   for (const dry of [false, true]) {
      const m = world([crashed(), person({ id: other, name: 'Test Person Two' })]);
      const asked: string[] = [];
      const { out, calls } = await net(line(), () => preScreenCatchUp(m.svc, { dry, aiUp: () => Promise.resolve(false), giveUp: (id) => (asked.push(id), Promise.resolve()) }));
      assertEquals([out.no_score, asked], [['Test Person'], dry ? [] : [ID]]);
      assertEquals(calls.map((c: Any) => c.body), dry ? [] : [{ prescreen: other }]);
      assertEquals(m.tables.pre_screenings.map((r: Any) => r.ai_retries), dry ? [3, 0] : [4, 1]);
   }
});

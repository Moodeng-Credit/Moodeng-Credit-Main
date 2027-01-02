// A sign-up whose files are too big to load together (gradeSize.ts). A made-up person, made-up sizes, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't' })) Deno.env.set(k, v);
Deno.env.delete('DEEPSEEK_API_KEY');

import { CLAUDE_MODEL, type LineQuestion, type LineRow, type LineStore, setLineStore, SIGNUP_GRADE } from './claudeLine.ts';
import { GRADE_MAX_BYTES, gradeLoadOf, gradePaths, isTooBig, measureGradeLoad, tooBigLine } from './gradeSize.ts';
import { setMainAi } from './mainAi.ts';
import { memoryDb } from './paperTryDb.ts';
import { preScreenCard } from './preScreenCard.ts';
import { gradePreScreening } from './preScreening.ts';
import { toTelegram } from './teamCard.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const MB = 1024 * 1024;
const LINE = 'Files too big for the AI: 36 MB in 7 files (it can take 25 MB). No score. Open the files and decide yourself.';

// ── the pure parts ─────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('which files a grade loads: the answers first, then the papers, the GCash history last', () => {
   const questions = [{ id: 'photo', kind: 'photo' }, { id: 'coe', kind: 'doc' }, { id: 'clip', kind: 'video' }, { id: 'sound' }, { id: 'typed', kind: 'text' }, { id: 'none' }, { id: 'left', kind: 'photo' }];
   const answers = [
      { q: 'typed', text: 'I sell rice', video: 't/typed.webm', audio: 't/typed.wav' },
      { q: 'sound', text: ' ', audio: 't/sound.wav' },
      { q: 'clip', video: 't/clip.webm', audio: 't/clip.wav' },
      { q: 'coe', doc: 't/coe.pdf' },
      { q: 'photo', photo: 't/job.jpg', video: 't/not-this.webm' },
      { q: 'left', photo: null }
   ];
   const income_files = [{ path: 't/gcash.jpg', kind: 'gcash' }, { path: 't/bill.jpg', kind: 'bill' }, { path: 't/slip.jpg' }, { path: 't/month.jpg', kind: 'history' }, { path: 't/old.jpg', kind: '' }, { name: 'no path' }, { path: 7 }];
   assertEquals(gradePaths({ questions, answers, income_files }), ['t/job.jpg', 't/coe.pdf', 't/clip.webm', 't/sound.wav', 't/slip.jpg', 't/month.jpg', 't/old.jpg', 't/gcash.jpg']);
   for (const not of [null, undefined, {}, 'x']) assertEquals(gradePaths({ questions: [], answers: [], income_files: not }), []);
});

Deno.test('a file that is loaded twice counts twice', () => {
   const paths = gradePaths({ questions: [{ id: 'a', kind: 'photo' }], answers: [{ q: 'a', photo: 't/1.jpg' }], income_files: [{ path: 't/1.jpg' }] });
   assertEquals(paths, ['t/1.jpg', 't/1.jpg']);
   assertEquals(gradeLoadOf(paths, new Map([['t/1.jpg', 5]])), { bytes: 10, files: 2, limit: GRADE_MAX_BYTES });
});

Deno.test('the sum: a size nobody knows is 0, and the file is still counted', () => {
   assertEquals(gradeLoadOf(['a', 'b', 'c'], new Map([['a', 3], ['c', 4], ['other', 99]]), 50), { bytes: 7, files: 3, limit: 50 });
});

Deno.test('exactly the limit is fine, one byte more is not', () => {
   const load = (bytes: number) => ({ bytes, files: 2, limit: GRADE_MAX_BYTES });
   assertEquals([isTooBig(load(GRADE_MAX_BYTES)), isTooBig(load(GRADE_MAX_BYTES + 1)), isTooBig(null), isTooBig(undefined)], [false, true, false, false]);
   assertEquals(GRADE_MAX_BYTES, 25 * MB);
});

Deno.test('the line for the team', () => {
   assertEquals(tooBigLine({ bytes: 35.6 * MB, files: 7, limit: GRADE_MAX_BYTES }), LINE);
   assertStringIncludes(tooBigLine({ bytes: 30 * MB, files: 1, limit: GRADE_MAX_BYTES }), '30 MB in 1 file (it can take 25 MB)');
});

Deno.test('the sizes come from the listing of their folder; no listing = not measured', async () => {
   const asked: Any[] = [];
   const svc = (list: () => unknown): Any => ({ storage: { from: (b: string) => ({ list: (...a: Any[]) => (asked.push([b, ...a]), list()) }) } });
   const row = { token: 'tok', questions: [{ id: 'a' }], answers: [{ q: 'a', video: 'tok/a.webm' }], income_files: [{ path: 'tok/s.jpg' }, { path: 'tok/gone.jpg' }] };
   const files = [{ name: 'a.webm', metadata: { size: 10 } }, { name: 's.jpg', metadata: { size: 5 } }, { name: 'other.jpg', metadata: { size: 900 } }, { name: 'gone.jpg', metadata: null }];
   assertEquals(await measureGradeLoad(svc(() => Promise.resolve({ data: files, error: null })), 'box', row), { bytes: 15, files: 3, limit: GRADE_MAX_BYTES });
   assertEquals(asked, [['box', 'tok', { limit: 1000 }]]);
   assertEquals(await measureGradeLoad(svc(() => Promise.resolve({ data: null, error: { message: 'down' } })), 'box', row), null);
   assertEquals(await measureGradeLoad(svc(() => Promise.reject(new Error('down'))), 'box', row), null);
   assertEquals(await measureGradeLoad(svc(() => { throw new Error('down'); }), 'box', row), null);
   // No folder, or nothing to load: nothing to ask.
   asked.length = 0;
   const never = svc(() => { throw new Error('asked'); });
   assertEquals(await measureGradeLoad(never, 'box', { ...row, token: null }), { bytes: 0, files: 3, limit: GRADE_MAX_BYTES });
   assertEquals(await measureGradeLoad(never, 'box', { ...row, answers: [], income_files: null }), { bytes: 0, files: 0, limit: GRADE_MAX_BYTES });
   assertEquals(asked, []);
});

// ── the grade ──────────────────────────────────────────────────────────────────────────────────────────────────────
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
const world = (row: Any, each: number | 'down', key: string | null = 'switched-off') => {
   const m = memoryDb(
      {
         telegram_bot_settings: [{ key: 'prescreen_chat_id', value: '-1' }, { key: 'sample_papers', value: 'reject' }, { key: 'garbled_words', value: 'on' }, { key: 'signup_grader', value: 'claude' }],
         pre_screenings: [row], users: [], borrower_statements: [], locked_pdfs: []
      },
      {
         file: (p) => ({ bytes: new TextEncoder().encode(`made up ${p}`), mime: p.endsWith('.webm') ? 'video/webm;codecs=vp8,opus' : 'image/jpeg' }),
         rpc: { gemini_api_key: () => key }
      }
   );
   const downloads: string[] = [];
   const lighter: string[] = [];
   const inner = m.svc.storage.from;
   const names = ['intro.webm', 'work.jpg', 'slip1.jpg', 'slip2.jpg', 'slip3.jpg', 'slip4.jpg', 'slip5.jpg'];
   m.svc.storage.from = (b: string) => {
      const box = inner(b);
      return {
         ...box,
         download: (p: string, o?: Any) => (downloads.push(p), o?.transform && lighter.push(p), box.download(p)),
         list: (_folder: string, o: Any) =>
            Promise.resolve(
               each === 'down' && o?.limit === 1000
                  ? { data: null, error: { message: 'down' } }
                  : { data: names.map((name) => ({ name, created_at: ago(35), metadata: { size: each === 'down' ? 9 : name === 'intro.webm' ? each + MB : each, eTag: name } })), error: null }
            )
      };
   };
   return { ...m, downloads, lighter };
};
/** Runs it with no network. Back comes what was posted to the team and every address that was called. */
const net = async (l: ReturnType<typeof line>, go: () => Promise<unknown>) => {
   const real = globalThis.fetch;
   const posts: Any[] = [];
   const urls: string[] = [];
   setLineStore(l.store);
   setMainAi({ gemini: true, key: 'switched-off' });
   globalThis.fetch = ((url: Any, init: Any) => {
      urls.push(String(url));
      if (!String(url).includes('api.telegram.org')) return Promise.resolve(Response.json([]));
      // The job photo under the card goes as a form.
      posts.push(typeof init.body === 'string' ? JSON.parse(init.body) : { photo: true });
      return Promise.resolve(Response.json({ ok: true, result: { message_id: 7, chat: { id: -1 } } }));
   }) as typeof fetch;
   try {
      return { out: (await go()) as Any, posts, urls };
   } finally {
      globalThis.fetch = real;
      setLineStore(null);
      setMainAi(null);
   }
};
const grade = (m: Any, over: Any = {}) => gradePreScreening(m.svc, ID, 'd', over);
// So big that lighter photos do not fit either.
const HUGE = 20 * MB;
const LOAD = { bytes: 7 * HUGE + MB, files: 7, limit: GRADE_MAX_BYTES };
const HUGE_LINE = tooBigLine(LOAD);

Deno.test('too big and no score yet: nothing is downloaded, no AI is asked, and the team gets one card that says why', async () => {
   // The same with Gemini off, on and without a key, and it waits for no second try.
   for (const key of ['switched-off', 'a-real-key', null]) {
      const l = line();
      const m = world(person(), HUGE, key);
      const { out, posts, urls } = await net(l, () => grade(m));
      const row = m.tables.pre_screenings[0];
      assertEquals([m.downloads, l.rows.size], [[], 0], String(key));
      // Only the team's chat and our own database.
      assert(urls.every((u) => /^https:\/\/(api\.telegram\.org|db\.test\/rest)\//.test(u)), urls.join(' '));
      assertEquals([row.status, row.score, row.verdict, row.grade.too_big, row.grade_error], ['failed', null, null, LOAD, HUGE_LINE]);
      assertEquals(out, { ok: false, score: null, verdict: null, problems: [HUGE_LINE], too_big: LOAD });
      // One post, with the buttons to decide, and nothing decided or asked by itself.
      assertEquals(posts.length, 1);
      assertEquals(posts[0].text.split(HUGE_LINE).length, 2, 'the line is there once');
      // Nothing says a second time that the papers were not looked at, or that we look again: we do not. The mark that holds a yes stays.
      assertEquals(posts[0].text.match(/^• /gm)?.length, 1);
      assertEquals(row.grade.not_looked.files.length, 5);
      assert(posts[0].text.trimEnd().endsWith('No AI score'));
      assert(JSON.stringify(posts[0].reply_markup).includes(`ps:good:${ID}`));
      assertEquals([row.team_card, row.team_decision, row.followup_sent_at], [{ chat: '-1', msg: 7 }, null, null]);
   }
});

Deno.test('too big, and papers that came later are not called read', async () => {
   const l = line();
   const row = person();
   row.income_files[4].added_at = ago(10);
   const m = world(row, HUGE);
   await net(l, () => grade(m, { quiet: true }));
   assertEquals([m.downloads, m.tables.pre_screenings[0].grade.late_papers], [[], { files: [], scored: [] }]);
});

Deno.test('too big with a score, a try-out, a second read or papers sent later: nothing changes', async () => {
   const graded = { status: 'graded', score: 70, verdict: 'good', graded_at: ago(20), grade: { overall: 70, answers: [] } };
   for (const [over, opts] of [[graded, {}], [graded, { tryGoals: true }], [{}, { tryGoals: true }], [graded, { mainOnly: true, quiet: true }], [graded, { late: { marks: [] } }]]) {
      const l = line();
      const m = world(person(over), HUGE);
      const before = structuredClone(m.tables.pre_screenings);
      const { out, urls } = await net(l, () => grade(m, opts));
      assertEquals(out, { ok: false, error: 'files too big for the AI', too_big: LOAD, problems: [HUGE_LINE] });
      assertEquals([m.tables.pre_screenings, m.writes, m.downloads, l.rows.size, urls], [before, [], [], 0, []], JSON.stringify(opts));
   }
});

Deno.test('files that fit, or sizes nobody could list: graded as always', async () => {
   for (const each of [3 * MB, 'down'] as const) {
      const l = line();
      const m = world(person(), each);
      const before = structuredClone(m.tables.pre_screenings[0]);
      const first = await net(l, () => grade(m));
      assertEquals([first.out.waits, first.posts.length, m.tables.pre_screenings[0]], [true, 0, before], String(each));
      assert(m.downloads.includes('tok/intro.webm') && m.downloads.includes('tok/slip5.jpg'));
      l.answer();
      const { out, posts } = await net(l, () => grade(m));
      const row = m.tables.pre_screenings[0];
      assertEquals([out.ok, row.status, row.score, row.grade.graded_by], [true, 'graded', 70, CLAUDE_MODEL]);
      assertEquals(['too_big' in out, 'too_big' in row.grade], [false, false]);
      assert(posts[0].text.includes('AI score 70/100') && !posts[0].text.includes('too big'));
   }
});

Deno.test('too big as they are, but photos can be lighter: graded, and only the photos come as lighter copies', async () => {
   const l = line();
   const m = world(person(), 5 * MB);
   const first = await net(l, () => grade(m));
   assertEquals([first.out.waits, first.posts.length], [true, 0]);
   l.answer();
   const { out, posts } = await net(l, () => grade(m));
   const row = m.tables.pre_screenings[0];
   assertEquals([out.ok, row.status, row.score, 'too_big' in row.grade], [true, 'graded', 70, false]);
   assert(posts[0].text.includes('AI score 70/100') && !posts[0].text.includes('too big'));
   const lighter = new Set(m.lighter);
   assertEquals([...lighter].sort(), ['tok/slip1.jpg', 'tok/slip2.jpg', 'tok/slip3.jpg', 'tok/slip4.jpg', 'tok/slip5.jpg', 'tok/work.jpg']);
   assert(m.downloads.includes('tok/intro.webm'));
});

Deno.test('which photos may be lighter: big JPEGs only, and only when that is enough', () => {
   const sizes = new Map([['a.jpg', 20 * MB], ['b.JPEG', 8 * MB], ['c.png', 6 * MB], ['d.jpg', MB - 1], ['e.webm', 6 * MB], ['f.pdf', 20 * MB], ['g.jpg', 26 * MB]]);
   const light = (...p: string[]) => gradeLoadOf(p, sizes).light;
   assertEquals(light('a.jpg', 'b.JPEG', 'c.png', 'd.jpg', 'e.webm'), ['a.jpg', 'b.JPEG']);
   assertEquals([light('a.jpg'), light('f.pdf', 'e.webm'), light('a.jpg', 'f.pdf', 'c.png'), light('g.jpg')], [undefined, undefined, undefined, undefined]);
});

// ── the card ───────────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('the card: the reason is the first check and is said once; any other sign-up without a score reads as before', () => {
   const text = (grade: Any) => toTelegram(preScreenCard({ row: { ...person(), grade }, url: 'https://example.test/card', account: null, buttons: [] }));
   const noScore = { overall: null, unheard: 2, answers: [], flags: ['🎥 something'], gambling: { count: 2, names: [{ name: 'OKBet', count: 2 }] } };
   const big = text({ ...noScore, too_big: LOAD });
   assertEquals(big.split(HUGE_LINE).length, 2);
   assert(big.indexOf(HUGE_LINE) < big.indexOf('OKBet'), 'before the red ones');
   assertStringIncludes(big, 'No AI score');
   assert(!/watch the answers|not heard/.test(big));
   const other = text(noScore);
   assertStringIncludes(other, 'No AI score: watch the answers · 2 answers not heard');
   assert(!other.includes('too big'));
   assertEquals(text({ ...noScore, too_big: null }), other);
});

// Claude scores the sign-ups while Gemini is off (signupGrader.ts). A made-up person, made-up papers, a line kept in memory, no network.
import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

for (const [k, v] of Object.entries({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', TELEGRAM_API_TOKEN: 't' })) Deno.env.set(k, v);
Deno.env.delete('DEEPSEEK_API_KEY');

import { CLAUDE_MODEL, type LineQuestion, type LineRow, type LineStore, setLineStore, SIGNUP_GRADE } from './claudeLine.ts';
import { garbledLook, seenOnce } from './garbledWords.ts';
import { geminiIsOff } from './geminiModel.ts';
import { readLatePapers, startLatePapers } from './latePapersRead.ts';
import { setMainAi } from './mainAi.ts';
import { askAgain } from './notLooked.ts';
import { memoryDb } from './paperTryDb.ts';
import { preScreenCard } from './preScreenCard.ts';
import { type CatchUpRow, preScreenCatchUp, waitsForScore, WAKE_GAP_MS, wakeSignups } from './preScreenCatchUp.ts';
import { dryExtras, gradePreScreening, loadTeamExamples } from './preScreening.ts';
import { aiMadeEvidence, aiMadeForNo } from './preScreenLoop.ts';
import { scanForGambling } from './statementGambling.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const MIN = 60_000;
const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * MIN).toISOString();
const ID = '00000000-0000-4000-8000-000000000001';
const LEFT = 'intake-gcash-left.jpg';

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
   const answer = (give: (q: LineQuestion) => unknown, only: (q: LineQuestion) => boolean = () => true) => {
      for (const r of rows.values()) if (r.status === 'waiting' && only(r.q)) Object.assign(r, { status: 'answered', answer: give(r.q) });
   };
   const waiting = () => [...rows.values()].filter((r) => r.status === 'waiting').map((r) => r.q.feature).sort();
   return { store, rows, answer, waiting };
};

const clip = { person_visible: true, one_person: true, live_person: true, reading: null, language: 'Taglish', light: 'good', place: 'indoors', moving: null, posture: 'sitting', sound: 'clear', serious: null, messy: null, note: '' };
const read = { readable: true, doc_type: 'payslip', holder_name: 'Test Person', currency: 'PHP', transactions: 2, monthly_in: 15000, monthly_income_usd: 260, warnings: [] };
const score = (over: Any = {}) => ({
   answers: [{ q: 'intro', transcript: 'Hello po, I drive a tricycle', seen: clip, score: 8, note: 'Clear.' }, { q: 'job', score: 6, note: 'Short.' }],
   income: { score: 7, note: 'A month of pay.', read }, medical: null, flags: [], summary: 'Drives a tricycle.', repay_chance: 75, reasons: ['steady pay'], ...over
});
const answers = (over: Any = {}) => (q: LineQuestion): unknown =>
   q.feature === SIGNUP_GRADE
      ? score(over)
      : q.feature.endsWith('_gambling')
        ? { lines: [{ text: 'Payment to Test Grocery', betting: false, name: null }] }
        : q.feature === 'sample_papers'
          ? { lines: [], addresses: [], company: null, paid: null, name: null, employee_no: null }
          : { wrong_words: [], names: [] };

const person = (over: Any = {}): Any => ({
   id: ID, token: 'tok', name: 'Test Person', user_id: null, status: 'sent', created_at: ago(40), sent_at: ago(30), graded_at: null, grade: null, score: null, grade_error: null,
   questions: [{ id: 'intro', text: 'Who are you?', kind: 'video', good: '' }, { id: 'job', text: 'Your job?', kind: 'text', good: '' }],
   answers: [{ q: 'intro', video: 'tok/intro.webm' }, { q: 'job', text: 'I drive a tricycle' }],
   income_files: [{ path: 'tok/slip.jpg', name: 'slip.jpg', mime: 'image/jpeg' }],
   team_decision: null, team_decided_at: null, team_card: null, intake_flow: false, intake_reads: null, ai_retries: 0, ai_retried_at: null, followup_sent_at: null, files_removed_at: null, late_tries: 0, late_tried_at: null, asks: null, ...over
});
/** A past sign-up the team decided. */
const decided = (n: number, at: string, reason: string): Any =>
   person({ id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`, status: 'graded', team_decision: 'not_fit', team_decided_by: 'Team Person', team_decided_at: at, team_reason: reason, score: 40, grade: { answers: [] } });
const world = (people: Any[], o: { on?: boolean; key?: string; files?: Record<string, Uint8Array<ArrayBuffer>> } = {}) => {
   const m = memoryDb(
      {
         telegram_bot_settings: [
            { key: 'prescreen_chat_id', value: '-1' }, { key: 'kyc_alert_chat_id', value: '-2' }, { key: 'sample_papers', value: 'reject' }, { key: 'garbled_words', value: 'on' }, { key: 'goal_check', value: 'on' },
            ...(o.on === false ? [] : [{ key: 'signup_grader', value: 'claude' }])
         ],
         pre_screenings: people, users: [], borrower_statements: [], locked_pdfs: []
      },
      {
         file: (p) => ({ bytes: o.files?.[p] ?? new TextEncoder().encode(`made up ${p}`), mime: p.endsWith('.webm') ? 'video/webm;codecs=vp8,opus' : p.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg' }),
         rpc: { gemini_api_key: () => o.key ?? 'switched-off' }
      }
   );
   const inner = m.svc.storage.from;
   // One photo of a history that they sent and then left out.
   m.svc.storage.from = (b: string) => ({ ...inner(b), list: () => Promise.resolve({ data: [{ name: LEFT, created_at: ago(35), metadata: { size: 9, mimetype: 'image/jpeg', eTag: 'left' } }], error: null }) });
   return m;
};
/** Runs it with Google refusing the key, as it does while Gemini is off. Back comes what was posted and who was called. */
const net = async <T>(l: ReturnType<typeof line>, go: () => Promise<T>) => {
   const real = globalThis.fetch;
   const posts: Any[] = [];
   const urls: string[] = [];
   setLineStore(l.store);
   setMainAi({ gemini: true, key: 'switched-off' });
   globalThis.fetch = ((url: Any, init: Any) => {
      const u = String(url);
      urls.push(u);
      if (u.includes('api.telegram.org')) {
         posts.push(JSON.parse(String(init.body)));
         return Promise.resolve(Response.json({ ok: true, result: { message_id: 7, chat: { id: -1 } } }));
      }
      if (u.includes('generativelanguage')) return Promise.resolve(new Response('{"error":{"code":400,"message":"API key not valid"}}', { status: 400 }));
      return Promise.resolve(Response.json({}));
   }) as typeof fetch;
   try {
      return { out: (await go()) as Any, posts, urls };
   } finally {
      globalThis.fetch = real;
      setLineStore(null);
      setMainAi(null);
   }
};
const grade = (m: Any, over: Any = {}) => gradePreScreening(m.svc, ID, undefined, over);
const cards = (posts: Any[]) => posts.filter((p) => String(p.text).startsWith('🎥 Pre-screening'));

Deno.test('the off key: both spellings, and nothing else', () => {
   assertEquals(['switched-off', ' vertex switched-off ', 'vertex abc', 'abc', '', null].map(geminiIsOff), [true, true, false, false, false, false]);
});

Deno.test('first run: every question is in the line, nothing is saved or posted; second run: a score by Claude and one card', async () => {
   const l = line();
   const m = world([person()]);
   const before = structuredClone(m.tables.pre_screenings[0]);
   const began = Date.now();
   const first = await net(l, () => grade(m));
   assertEquals([first.out.ok, first.out.waits, first.posts.length], [false, true, 0]);
   assertEquals(m.tables.pre_screenings[0], before, 'the row stays as it was');
   assertEquals(l.waiting(), ['garbled_words', 'leftout_gambling', 'prescreen_gambling', 'prescreen_grade', 'sample_papers']);
   assert(Date.now() - began < 1_400, 'no waiting for a second try');
   const q = [...l.rows.values()].find((r) => r.q.feature === SIGNUP_GRADE)!.q;
   assertEquals(q.files.map((f) => f.name.split('.')[1]).sort(), ['jpg', 'webm']);

   // The same again while it waits: nothing new, no second question.
   await net(l, () => grade(m));
   assertEquals(l.rows.size, 5);

   l.answer(answers());
   const second = await net(l, () => grade(m));
   const row = m.tables.pre_screenings[0];
   assertEquals([second.out.ok, row.status, row.grade.graded_by, row.score], [true, 'graded', CLAUDE_MODEL, 70]);
   assertEquals(l.rows.size, 5, 'one batch answered all of it');
   assertEquals([row.grade.not_looked, row.grade.gambling.count, row.grade.gambling.error ?? null, row.grade.gambling.waits], [undefined, 0, null, undefined]);
   assertEquals(row.grade.left_out_photos.files, [{ path: `tok/${LEFT}`, ok: true }]);
   assertEquals(cards(second.posts).length, 1);
   assertStringIncludes(cards(second.posts)[0].text, 'Read by Claude: pictures from the video and written-down speech.');
   assert(!/their words only|could not see/.test(cards(second.posts)[0].text));
   assert(!second.posts.some((p) => /Gemini is failing/.test(p.text)));
});

Deno.test('the score is there and one check beside it is not: still no score', async () => {
   for (const late of ['leftout_gambling', 'prescreen_gambling', 'sample_papers', 'garbled_words']) {
      const l = line();
      const m = world([person()]);
      await net(l, () => grade(m));
      l.answer(answers(), (q) => q.feature !== late);
      const { out, posts } = await net(l, () => grade(m));
      assertEquals([out.waits, posts.length, m.tables.pre_screenings[0].status], [true, 0, 'sent'], late);
   }
});

Deno.test('the switch off, or Gemini on: nothing goes in the line', async () => {
   const l = line();
   const off = world([person()], { on: false });
   const { out, posts } = await net(l, () => grade(off));
   assertEquals([out.error, out.waits, posts.length, l.rows.size, off.tables.pre_screenings[0].status], ['waiting for Gemini', undefined, 0, 0, 'sent']);
   const on = world([person()], { key: 'a-real-key' });
   await net(l, () => grade(on));
   assertEquals(l.rows.size, 0);
   // Trying it out on a past sign-up needs no switch, and saves nothing.
   const tried = world([person({ status: 'graded', grade: { answers: [], overall: 50 }, team_decision: 'good' })], { on: false });
   const before = structuredClone(tried.tables.pre_screenings[0]);
   assertEquals((await net(l, () => grade(tried, { tryGoals: true }))).out.waits, true);
   l.answer(answers());
   const again = await net(l, () => grade(tried, { tryGoals: true }));
   assertEquals([again.out.ok, again.out.by_goals.score, again.posts.length, again.out.by, again.out.unheard, again.out.betting.saved], [true, 70, 0, CLAUDE_MODEL, 0, null]);
   assertEquals(tried.tables.pre_screenings[0], before);
});

const bet = (name: string, php: number): Any => ({ count: 2, names: [{ name, count: 2 }], lines: [], checked: { pdfs: 0, images: 1, lines: 9, skipped: 0 }, bet: { php, lines: 2 } });
const betLines = (q: LineQuestion): unknown =>
   q.feature === 'prescreen_gambling' ? { lines: [1, 2].map((n) => ({ text: 'Payment to BingoPlus', betting: true, name: 'BingoPlus', amount: 1500, dir: 'out', when: `2026-12-0${n} 10:00` })) } : answers()(q);

Deno.test('a dry run by Claude scans for betting itself: what it finds now counts, what is saved is only shown', async () => {
   const dry = async (saved: Any, give: (q: LineQuestion) => unknown) => {
      const l = line();
      const m = world([person({ status: 'graded', team_decision: 'good', grade: { answers: [], overall: 50, gambling: saved } })], { on: false });
      const before = structuredClone(m.tables.pre_screenings);
      const first = await net(l, () => grade(m, { tryGoals: true }));
      assertEquals([first.out.waits, l.waiting()], [true, ['garbled_words', 'prescreen_gambling', 'prescreen_grade', 'sample_papers']]);
      // The score alone is not enough: the scan is waited for.
      l.answer(give, (q) => q.feature !== 'prescreen_gambling');
      assertEquals((await net(l, () => grade(m, { tryGoals: true }))).out.waits, true);
      l.answer(give);
      const { out, posts } = await net(l, () => grade(m, { tryGoals: true }));
      assertEquals([out.ok, posts.length, m.tables.pre_screenings, m.writes.filter((w: Any) => w.table !== 'ai_usage')], [true, 0, before, []]);
      return out;
   };
   const found = await dry(null, betLines);
   assertEquals([found.by_goals.score, found.betting.saved, found.betting.now.count, found.betting.now.php, found.betting.now.names], [49, null, 2, 3000, ['BingoPlus']]);
   // Betting on the row that the scan does not find: shown, and it does not lower the score.
   const clean = await dry({ ...bet('OKBet', 5000), error: 'old' }, answers());
   assertEquals([clean.by_goals.score, clean.betting.saved, clean.betting.now.count, clean.betting.now.names], [70, { count: 2, php: 5000, names: ['OKBet'], checked: { pdfs: 0, images: 1, lines: 9, skipped: 0 }, error: 'old' }, 0, []]);
});

Deno.test('a real grade is as it was: the find on the row stays, and none of the dry parts come back', async () => {
   const l = line();
   // What an earlier grade found in a locked PDF that this one cannot open.
   const m = world([person({ grade: { answers: [], gambling: bet('OKBet', 5000) }, income_files: [] })]);
   await net(l, () => grade(m, { quiet: true }));
   l.answer(answers({ income: null }));
   const { out } = await net(l, () => grade(m, { quiet: true }));
   assertEquals(Object.keys(out).sort(), ['ok', 'problems', 'score', 'verdict']);
   assertEquals([m.tables.pre_screenings[0].grade.gambling.names[0].name, out.score], ['OKBet', 49]);
});

Deno.test('the extra parts of a dry run', () => {
   const answers = [{ q: 'a', video: 'v' }, { q: 'b', audio: 's' }, { q: 'c', text: 'typed', video: 'v' }, { q: 'd', text: 'typed' }, { q: 'e', video: 'v' }];
   assertEquals(dryExtras({ saved: undefined, now: null, merchants: [], answers, transcripts: { a: 'hello', b: null, c: null, e: ' ' }, by: undefined }), { betting: { saved: null, now: null }, unheard: 2, by: null });
});

Deno.test('the score question stays the same: what the team decides later does not change it, what it decided before is in it', async () => {
   const hashOf = (l: ReturnType<typeof line>) => [...l.rows.values()].filter((r) => r.q.feature === SIGNUP_GRADE).map((r) => r.q.hash);
   const l = line();
   const m = world([person(), decided(1, ago(60), 'Vague answers')]);
   await net(l, () => grade(m));
   m.tables.pre_screenings.push(decided(2, ago(5), 'Other'));
   await net(l, () => grade(m));
   assertEquals(hashOf(l).length, 1);
   assertStringIncludes(JSON.stringify([...l.rows.values()].find((r) => r.q.feature === SIGNUP_GRADE)!.q.turns), 'Vague answers');
   assertEquals((await loadTeamExamples(m.svc, ID)).map((e) => e.reason), ['Other', 'Vague answers'], 'without a time: the newest, as before');
   m.tables.pre_screenings.push(decided(3, ago(90), 'Paying other loans'));
   await net(l, () => grade(m));
   assertEquals(hashOf(l).length, 2, 'the test does see a change');
});

Deno.test('an answer nobody could hear does not lower the score', async () => {
   const l = line();
   const m = world([person()]);
   await net(l, () => grade(m));
   l.answer(answers({ answers: [{ q: 'intro', transcript: null, seen: { ...clip, sound: null, language: null }, score: null, note: 'Could not hear this answer' }, { q: 'job', score: 6, note: '' }] }));
   await net(l, () => grade(m));
   const g = m.tables.pre_screenings[0].grade;
   assertEquals([g.overall, g.unheard, g.answers[0].score, g.setting_cut], [65, 1, null, null]);
   assertStringIncludes(g.answers[0].note, 'Could not hear this answer');
});

Deno.test('a PDF with a password: its read waits first, next to the other checks, then the score question', async () => {
   Deno.env.set('DEEPSEEK_API_KEY', 'd');
   try {
      const l = line();
      const pdf = makeStatementPdf(['Transaction History', '2026-12-01 Payment to Test Grocery 80.00'], 'Zq7canary1990');
      const m = world([person({ income_files: [{ path: 'tok/h.pdf', name: 'h.pdf', mime: 'application/pdf' }, { path: 'tok/slip.jpg', name: 'slip.jpg', mime: 'image/jpeg' }] })], { files: { 'tok/h.pdf': pdf as Uint8Array<ArrayBuffer> } });
      const go = () => net(l, () => gradePreScreening(m.svc, ID, 'd', { passwords: { 'h.pdf': 'Zq7canary1990' } }));
      assertEquals((await go()).out.waits, true);
      assertEquals(l.waiting(), ['garbled_words', 'income_read', 'leftout_gambling', 'prescreen_gambling', 'sample_papers']);
      assert(!JSON.stringify([...l.rows.values()]).includes('Zq7canary1990'), 'the password is in no question');
      l.answer((q) => (q.feature === 'income_read' ? { readable: true, doc_type: 'gcash_history', holder_name: 'Test Person', currency: 'PHP', transactions: [], fields: [] } : answers()(q)));
      assertEquals((await go()).out.waits, true);
      assertEquals(l.waiting(), ['prescreen_grade']);
      l.answer(answers());
      assertEquals((await go()).out.ok, true);
   } finally {
      Deno.env.delete('DEEPSEEK_API_KEY');
   }
});

// ── one read is not two ────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('misprints: read once, never the red flag, and a person still looks', async () => {
   const l = line();
   const words = ['Unfiorm', 'Alowance', 'Deducton', 'Departmnt', 'Emploee', 'Overtme', 'Holidey', 'Salery'];
   const right = ['Uniform', 'Allowance', 'Deduction', 'Department', 'Employee', 'Overtime', 'Holiday', 'Salary'];
   const bad = { wrong_words: words.map((printed, i) => ({ printed, should_be: right[i] })), names: [] };
   const photo = [{ mime: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) }];
   const look = () => net(l, () => garbledLook(photo, () => Promise.resolve('switched-off'), true)).then((r) => r.out);
   assertEquals(await look(), { flag: null, open: [0], waits: true });
   l.answer(() => bad);
   const found = await look();
   assertEquals([found.flag.severity, found.once, found.open], ['orange', true, []]);
   assertEquals(seenOnce(null), null);

   const s = line();
   const m = world([person()]);
   await net(s, () => grade(m));
   s.answer((q) => (q.feature === 'garbled_words' ? bad : answers()(q)));
   await net(s, () => grade(m));
   assertStringIncludes(m.tables.pre_screenings[0].grade.garbled_print, 'Read only once: please look at the photo.');
   assertEquals(m.tables.pre_screenings[0].team_decision, null);
});

Deno.test('"made by AI" seen by one read turns nobody down; the red flag stays, and a name inside the file still counts', () => {
   const made = { answers: [], income: { read: { ai_made: true, warnings: [] } } };
   assert(aiMadeForNo({ ...made, graded_by: 'gemini-test' }));
   assertEquals(aiMadeForNo({ ...made, graded_by: CLAUDE_MODEL }), null);
   assert(aiMadeEvidence({ ...made, graded_by: CLAUDE_MODEL }));
   assertEquals(aiMadeForNo({ answers: [{ photo_check: { ai_made: true } }], graded_by: CLAUDE_MODEL }), null);
   assert(aiMadeForNo({ income: { read: { warnings: ['slip.jpg carries a TestTool tag'] } }, graded_by: CLAUDE_MODEL }));
});

Deno.test('waiting is no failure: asked once, no sleep, no second pass', async () => {
   let asked = 0;
   let slept = 0;
   const wait = () => (asked++, Promise.reject(new Error('gemini 529: waits for Claude: it is read at the next batch')));
   const t = { until: Date.now() + 90_000, sleep: () => (slept++, Promise.resolve()) };
   assertStringIncludes(await askAgain(wait, 1_000, t).then(() => 'no error', (e) => e.message), 'waits for Claude');
   assertEquals([asked, slept], [1, 0]);
   const l = line();
   let finds = 0;
   const find = l.store.find;
   l.store.find = (h) => (finds++, find(h));
   const files = [1, 2].map((n) => ({ name: `${n}.jpg`, mime: 'image/jpeg', bytes: new Uint8Array([n]) }));
   const scan = (on: boolean) => net(l, () => scanForGambling({ files, geminiKey: 'switched-off', merchants: [], ...(on ? { line: true } : {}) }));
   assertEquals([(await scan(true)).out.waits, finds, l.rows.size], [true, 2, 2]);
   // Everybody else who uses this reader: no line, as before.
   const other = await scan(false);
   assertEquals([other.out.waits, finds, other.urls.length], [undefined, 2, 4]);
});

// ── who wakes them ─────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('who waits for a score; after three crashes nobody does', () => {
   const r = (o: Any = {}) => waitsForScore(person(o) as CatchUpRow, NOW);
   assertEquals([r(), r({ ai_retries: 2 }), r({ ai_retried_at: ago(6) })], [true, true, true]);
   assertEquals([r({ ai_retries: 3 }), r({ sent_at: ago(3) }), r({ ai_retried_at: ago(4) }), r({ status: 'graded' }), r({ status: 'failed' }), r({ team_decision: 'good' }), r({ created_at: ago(8 * 24 * 60) })], [false, false, false, false, false, false, false]);
   assertEquals(waitsForScore(person({ ai_retried_at: ago(30) }) as CatchUpRow, NOW, 55 * MIN), false);
   assertEquals(WAKE_GAP_MS, 5 * MIN);
});

Deno.test('two wakes: the second one starts nothing, at the same moment or just after', async () => {
   const m = world([person()]);
   const asked: string[] = [];
   const wake = (o: Any = {}) => wakeSignups(m.svc, { now: NOW, ask: (id) => (asked.push(id), Promise.resolve({ waits: true })), ...o });
   assertEquals(await wake({ dry: true }), { signups: 1 });
   const both = await Promise.all([wake(), wake()]);
   assertEquals([both.map((b) => b.signups).sort(), asked], [[0, 1], [ID]]);
   await wake({ now: NOW + MIN });
   assertEquals([asked.length, m.tables.pre_screenings[0].ai_retries, m.tables.pre_screenings[0].status], [1, 0, 'sent']);
   await wake({ now: NOW + 6 * MIN });
   assertEquals(asked.length, 2);
   for (const not of [world([person()], { on: false }), world([person()], { key: 'a-real-key' }), world([person({ ai_retries: 3 })])])
      assertEquals(await wakeSignups(not.svc, { now: NOW, ask: (id) => (asked.push(id), Promise.resolve({})) }), { signups: 0 });
   assertEquals(asked.length, 2);
});

const many = (n: number) => Array.from({ length: n }, (_x, i) => person({ id: `00000000-0000-4000-8000-00000000020${i}`, created_at: ago(60 - i) }));
Deno.test('a wake grades one after the other, three at most; the rest keep their turn', async () => {
   const m = world(many(5));
   const log: string[] = [];
   const open: Array<(v: { waits: boolean }) => void> = [];
   const done = wakeSignups(m.svc, { now: NOW, ask: (id) => (log.push(id.slice(-1)), new Promise((r) => open.push(r))) });
   const settle = () => new Promise((r) => setTimeout(r, 5));
   for (let i = 0; i < 3; i++) {
      await settle();
      assertEquals(log, ['0', '1', '2'].slice(0, i + 1), 'the next one starts only when this one has answered');
      // Only what has started has used a try.
      assertEquals(m.tables.pre_screenings.map((r) => r.ai_retries), [0, 1, 2, 3, 4].map((n) => (n === i ? 1 : 0)));
      open[i]({ waits: true });
   }
   assertEquals(await done, { signups: 3 });
   assertEquals(log.length, 3);
   assertEquals(m.tables.pre_screenings.map((r) => r.ai_retried_at !== null), [true, true, true, false, false]);
   await wakeSignups(m.svc, { now: NOW + MIN, ask: (id) => (log.push(id.slice(-1)), Promise.resolve({ waits: true })) });
   assertEquals(log, ['0', '1', '2', '3', '4']);
});

Deno.test('a crash uses up a try and stops nobody else; waiting and a score do not', async () => {
   const m = world(many(3).map((r) => ({ ...r, ai_retries: 1 })));
   const real = globalThis.fetch;
   const asked: string[] = [];
   globalThis.fetch = ((url: Any, init: Any) => {
      assert(String(url).endsWith('/kyc-cross-check'));
      const id = JSON.parse(String(init.body)).prescreen;
      asked.push(id.slice(-1));
      if (asked.length === 1) return Promise.resolve(new Response('{"code":"WORKER_RESOURCE_LIMIT"}', { status: 546 }));
      if (asked.length === 2) return Promise.resolve(Response.json({ ok: false, waits: true }));
      m.tables.pre_screenings[2].status = 'graded';
      return Promise.resolve(Response.json({ ok: true, score: 70 }));
   }) as typeof fetch;
   try {
      await wakeSignups(m.svc, { now: NOW });
      assertEquals([asked, m.tables.pre_screenings.map((r) => r.ai_retries)], [['0', '1', '2'], [2, 1, 1]]);
      // No answer at all counts too; the third time is the last.
      globalThis.fetch = (() => (asked.push('x'), Promise.reject(new Error('timed out')))) as typeof fetch;
      m.tables.pre_screenings.splice(1);
      await wakeSignups(m.svc, { now: NOW + 6 * MIN });
      await wakeSignups(m.svc, { now: NOW + 12 * MIN });
      assertEquals([m.tables.pre_screenings[0].ai_retries, asked.length], [3, 4]);
   } finally {
      globalThis.fetch = real;
   }
});

Deno.test('the sweep asks for them too, also when nothing else is due and the AI is down', async () => {
   const l = line();
   const m = world([person({ sent_at: ago(7), created_at: ago(8) })]);
   const { out, urls } = await net(l, () => preScreenCatchUp(m.svc, { now: NOW, aiUp: () => Promise.resolve(false) }));
   assertEquals([out.regraded, urls.filter((u) => u.includes('/kyc-cross-check')).length], [[], 1]);
   assert(m.tables.pre_screenings[0].ai_retried_at);
});

// ── papers sent later ──────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('a late paper that waits: nothing posted, nothing saved, no try used up; then its score', async () => {
   const l = line();
   const first = { overall: 60, verdict: 'ok', summary: '', unheard: 0, graded_by: CLAUDE_MODEL, flags: [], gambling: null, income: null,
      answers: [{ q: 'intro', transcript: 'Hello po', score: 8, note: '', seen: clip }, { q: 'job', transcript: 'I drive a tricycle', score: 4, note: '' }] };
   const m = world([person({ status: 'graded', score: 60, verdict: 'ok', grade: first, sent_at: ago(300), created_at: ago(310), graded_at: ago(200), team_card: { chat: '-1', msg: 7 }, late_tries: 2, late_tried_at: ago(45),
      income_files: [{ path: 'tok/late.jpg', name: 'late.jpg', mime: 'image/jpeg', added_at: ago(60) }] })]);
   // The sweep starts it although our main AI does not answer.
   const sweep = await net(l, () => startLatePapers(m.svc, { now: NOW }));
   assertEquals([sweep.out, sweep.urls.filter((u) => u.includes('/kyc-cross-check')).length], [['Test Person'], 1]);

   const go = (now: number) => net(l, () => readLatePapers(m.svc, ID, { now }));
   const wait = await go(NOW);
   assertEquals([wait.out.waits, wait.out.saved, wait.posts.length], [true, undefined, 0]);
   const row = m.tables.pre_screenings[0];
   assertEquals([row.late_tries, row.grade, row.score], [2, first, 60]);
   assertEquals(l.waiting().filter((f) => f === 'late_gambling' || f === SIGNUP_GRADE), ['late_gambling', SIGNUP_GRADE]);
   assertEquals((await go(NOW + MIN)).out.error, 'nothing to do', 'not again within 20 minutes');

   l.answer(answers());
   const done = await go(NOW + 30 * MIN);
   assertEquals([done.out.ok, done.posts.length], [true, 1]);
   // (8 + 4 + 7) / 3: a score by Claude keeps its answers' points, as one by Gemini does.
   assertEquals([row.score, row.grade.graded_by, row.grade.answers[1].score], [63, CLAUDE_MODEL, 4]);
});

Deno.test('the card: a score by Claude is not "blind", one by the old backup is', () => {
   const card = (graded_by: string) => preScreenCard({ row: { name: 'Test Person', grade: { overall: 70, graded_by, flags: [] } }, url: 'https://x.test', account: null } as Any);
   assertEquals(card(CLAUDE_MODEL).facts.find((f) => f.label === 'Read by Claude')?.value, 'pictures from the video and written-down speech.');
   assertEquals([card('gemini-test').facts.some((f) => f.label === 'Read by Claude'), /words only/.test(card('deepseek').footer ?? ''), /words only/.test(card(CLAUDE_MODEL).footer ?? '')], [false, true, false]);
});

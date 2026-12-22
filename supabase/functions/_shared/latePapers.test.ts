import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { MAX_INLINE_BYTES } from './geminiPreScreen.ts';
import { GAMBLING_SEED } from './intakeInterviewSignals.ts';
import { keptAnswers, keptNotes, LATE_MAX_TRIES, type LatePapers, latePapersFlag, latePapersOf, latePostText, type LateRow, lateTries, lateWork, unreadPaperFlag, unscoredPapers, withLateFlag } from './latePapers.ts';
import { readLatePapers, startLatePapers } from './latePapersRead.ts';
import { aiNotesOf, preScreenCard } from './preScreenCard.ts';
import { gradePreScreening, type PreScreenGrade } from './preScreening.ts';
import { autoDeclineDue, gradeWarnings, listedGamblingNames, LOCKED_PDF_FLAG, plainRedFlags } from './preScreeningAsk.ts';
import { regradedText } from './videoRetry.ts';

// Everyone and everything here is made up.
Deno.env.set('TELEGRAM_BOT_TOKEN', 'test');
Deno.env.set('SUPABASE_URL', 'https://db.test');
const NOW = Date.parse('2026-12-17T06:00:00.000Z');
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const ID = '00000000-0000-4000-8000-000000000001';
const paper = (name: string, min: number | null, kind?: string) => ({ path: `tok/${name}`, name, mime: 'image/jpeg', ...(kind ? { kind } : {}), ...(min == null ? {} : { added_at: ago(min) }) });

const questions = [
   { id: 'intro', text: 'Who are you?', kind: 'video', good: '' },
   { id: 'job', text: 'Your work?', kind: 'text', good: '' },
   { id: 'health', text: 'Anyone sick?', kind: 'medical', good: '' }
];
const seen = { person_visible: true, one_person: true, live_person: true, reading: false, language: 'Taglish', light: 'good', place: 'indoors', moving: false, posture: 'sitting', sound: 'clear', serious: true, messy: false, note: 'At home' };
const read = (over: Record<string, unknown> = {}) => ({ readable: true, problem: null, doc_type: 'payslip', holder_name: 'Test Person', institution: null, currency: 'PHP', period_start: null, period_end: null, months_covered: 1, transactions: 1, monthly_in: 9000, monthly_income_usd: 155, net_pay: 9000, gross_pay: 9500, total_deductions: 500, employer: 'Test Shop', ai_made: false, warnings: [], ...over });
const firstGrade = {
   overall: 60,
   verdict: 'ok',
   summary: 'Sells at a shop.',
   unheard: 0,
   answers: [
      { q: 'intro', transcript: 'hello po', score: 8, note: 'clear', seen },
      { q: 'job', transcript: 'I sell shoes', score: 6, note: 'ok' },
      { q: 'health', transcript: 'none', score: null, note: '' }
   ],
   income: { files: 1, read: read({ months_covered: 0.5 }), score: 4, note: 'Half a month only.' },
   flags: ['He looks at somebody next to him while talking', 'income proof covers only a few days', 'only part of the month shown — ask for the whole month'],
   graded_by: 'gemini-test',
   medical: { has_problem: false, severity: 'none', consistent: true },
   gambling: { count: 2, names: [{ name: 'BingoPlus', count: 2 }], lines: [], checked: { pdfs: 0, images: 1, lines: 9, skipped: 0 } }
} as unknown as PreScreenGrade;
const person = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
   id: ID,
   token: 'tok',
   name: 'Test Person',
   user_id: null,
   status: 'graded',
   created_at: ago(300),
   sent_at: ago(290),
   graded_at: '2026-12-17T01:15:00.000+00:00',
   grade: structuredClone(firstGrade),
   grade_error: null,
   score: 60,
   verdict: 'ok',
   repay_chance: 60,
   questions,
   answers: [{ q: 'intro', video: 'tok/intro.mp4' }, { q: 'job', text: 'I sell shoes' }, { q: 'health', text: 'none', choice: 'none' }],
   asks: null,
   team_decision: null,
   team_card: { chat: 1, msg: 7 },
   followup_sent_at: null,
   files_removed_at: null,
   intake_flow: false,
   intake_reads: null,
   income_files: [paper('old.jpg', null), paper('new.jpg', 30)],
   ai_retries: 0,
   ai_retried_at: null,
   late_tries: 0,
   late_tried_at: null,
   ...over
});

/** One-table database: enough of the client for these reads. Every write to a table is remembered. */
type Files = Record<string, string | Uint8Array>;
const FILES: Files = { 'tok/intro.mp4': 'video', 'tok/old.jpg': 'Salary 4500.00', 'tok/new.jpg': 'Salary 9000.00' };
const dbWith = (row: Record<string, unknown>, files: Files = FILES) => {
   const writes: Array<{ table: string; values: Record<string, unknown> }> = [];
   const calls: string[] = [];
   const from = (table: string) => {
      const rows = table === 'pre_screenings' ? [row] : [];
      const tests: Array<(r: Record<string, unknown>) => boolean> = [];
      let values: Record<string, unknown> | null = null;
      const run = () => {
         const hit = rows.filter((r) => tests.every((t) => t(r)));
         if (values) {
            writes.push({ table, values });
            for (const r of hit) Object.assign(r, structuredClone(values));
         }
         return hit.map((r) => structuredClone(r));
      };
      const q: Record<string, unknown> = {
         select: () => q,
         update: (v: Record<string, unknown>) => ((values = v), q),
         insert: (v: Record<string, unknown>) => ((values = v), q),
         upsert: (v: Record<string, unknown>) => ((values = v), q),
         eq: (c: string, v: unknown) => (tests.push((r) => r[c] === v), q),
         neq: (c: string, v: unknown) => (tests.push((r) => r[c] !== v), q),
         is: (c: string, v: unknown) => (tests.push((r) => (r[c] ?? null) === v), q),
         not: (c: string) => (tests.push((r) => r[c] != null), q),
         in: () => q,
         gte: (c: string, v: string) => (tests.push((r) => Date.parse(String(r[c])) >= Date.parse(v)), q),
         lt: (c: string, v: string) => (tests.push((r) => Date.parse(String(r[c])) < Date.parse(v)), q),
         order: () => q,
         limit: () => q,
         maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
         then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(ok, no)
      };
      return q;
   };
   const svc = {
      from,
      rpc: (fn: string) => (calls.push(fn), Promise.resolve({ data: fn === 'gemini_api_key' ? 'key' : null, error: null })),
      storage: {
         from: () => ({
            list: () => Promise.resolve({ data: [], error: null }),
            remove: () => Promise.resolve({ error: null }),
            download: (path: string) => Promise.resolve(files[path] == null ? { data: null, error: { message: 'gone' } } : { data: new Blob([files[path] as BlobPart], { type: path.endsWith('.mp4') ? 'video/mp4' : path.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg' }), error: null })
         })
      }
   } as unknown as SupabaseClient;
   return { svc, writes, calls, row };
};

/** The grader's answer: the same videos judged far lower, and someone suddenly very ill. */
const judged = (over: Record<string, unknown> = {}) => ({
   answers: [
      { q: 'intro', transcript: 'other words', seen: { ...seen, posture: 'lying', light: 'dark' }, score: 1, note: 'bad' },
      { q: 'job', score: 1, note: 'bad' },
      { q: 'health', transcript: null, score: null, note: '' }
   ],
   income: { score: 9, note: 'A whole month of pay that fits.', read: read() },
   medical: { has_problem: true, severity: 'high', consistent: true, condition: 'dialysis' },
   flags: [],
   summary: 'Sells shoes, a whole month of pay shown.',
   repay_chance: 80,
   reasons: ['whole month of pay'],
   ...over
});
type World = { posts: string[]; urls: string[]; grades: Array<{ input: Record<string, unknown>; files: number }> };
/** Google and Telegram stubbed. A picture's text is what the line reader copies; `name|line` = it calls that line betting. */
const world = async <T>(run: () => Promise<T>, o: { grade?: () => unknown; status?: number; lines?: number; during?: () => void } = {}): Promise<{ out: T } & World> => {
   const real = globalThis.fetch;
   const w: World = { posts: [], urls: [], grades: [] };
   const reply = (x: unknown, status = 200) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(x) }] } }] }), { status });
   globalThis.fetch = ((url: unknown, init: RequestInit) => {
      const u = String(url);
      w.urls.push(u);
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (u.includes('api.telegram.org')) {
         w.posts.push(String(body.text));
         return Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: 9 } })));
      }
      if (!u.includes('generativelanguage')) return Promise.resolve(new Response('{}'));
      const parts = body.contents.flatMap((c: { parts: unknown[] }) => c.parts) as Array<{ text?: string; inlineData?: { data: string } }>;
      if (String(parts[0]?.text).includes('screenshot(s) of their history')) {
         const lines = parts
            .flatMap((p) => (p.inlineData ? atob(p.inlineData.data).split('\n') : []))
            .map((l) => (l.includes('|') ? { text: l.split('|')[1], betting: true, name: l.split('|')[0] } : { text: l, betting: false, name: null }));
         return Promise.resolve(reply({ lines }, o.lines ?? 200));
      }
      if (String(parts[0]?.text).startsWith('{"name"')) {
         o.during?.();
         w.grades.push({ input: JSON.parse(parts[0].text!), files: parts.filter((p) => p.text?.startsWith('Proof of income file')).length });
         return Promise.resolve(reply((o.grade ?? judged)(), o.status ?? 200));
      }
      return Promise.resolve(reply({ ok: true }));
   }) as typeof fetch;
   try {
      return { out: await run(), ...w };
   } finally {
      globalThis.fetch = real;
   }
};
const go = (svc: SupabaseClient, over = {}) => readLatePapers(svc, ID, { now: NOW, ...over });
const gradeOf = (row: Record<string, unknown>) => row.grade as PreScreenGrade & { late_papers?: LatePapers };

// ── the score ──────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('a late paper moves the score by what it shows, and by nothing else', async () => {
   const db = dbWith(person());
   const { out, posts, grades } = await world(() => go(db.svc));
   // (8 + 6 + 9) / 3: the answers keep their points although the AI now gives them 1, and 4 became 9 for the papers.
   assertEquals([out.ok, out.did, out.before, out.after], [true, 'score', 60, 77]);
   const g = gradeOf(db.row);
   assertEquals([db.row.score, g.overall, g.verdict, db.row.verdict, db.row.repay_chance], [77, 77, 'good', 'good', 80]);
   assertEquals(g.answers.map((a) => [a.q, a.score, a.transcript]), [['intro', 8, 'hello po'], ['job', 6, 'I sell shoes'], ['health', null, 'none']]);
   assertEquals([g.lying_down, g.setting_cut], [false, null]);
   assertEquals(g.income?.note, 'A whole month of pay that fits.');
   // Read with every paper, the old one too.
   assertEquals(grades.map((x) => x.files), [2, 2, 2]);
   assertEquals(g.late_papers, { files: [{ path: 'tok/new.jpg', ok: true }], scored: ['tok/new.jpg'] });
   // What was noted about the video stays; what was noted about the papers is replaced.
   assertEquals(g.flags.filter((f) => !f.startsWith('🎰')), ['He looks at somebody next to him while talking']);
   assertEquals(posts.length, 1);
   assertStringIncludes(posts[0], '60 → 77/100');
   assertStringIncludes(posts[0], 'Proof of income: 4/10 → 9/10. A whole month of pay that fits.');
   assertStringIncludes(posts[0], 'No gambling found on them.');
   assertStringIncludes(posts[0], 'Nothing was decided.');
});

Deno.test('the medical clock: not started again, and no new medical turn-down from this read', async () => {
   const db = dbWith(person());
   await world(() => go(db.svc));
   assertEquals([db.row.graded_at, db.row.status], ['2026-12-17T01:15:00.000+00:00', 'graded']);
   const g = gradeOf(db.row);
   assertEquals(g.medical?.severity, 'none');
   assertEquals((g.flags ?? []).some((f) => f.startsWith('🩺')), false);
   const due = { status: 'graded', user_id: 'u', graded_at: String(db.row.graded_at), medical: g.medical };
   assertEquals(autoDeclineDue(due, NOW + 86_400_000), false);
   // Saved as "high" on this old clock it would have been turned down at the next sweep.
   assertEquals(autoDeclineDue({ ...due, medical: judged().medical as never }, NOW), true);
   // Already high at the first grade: it stays, on the first clock, and the post says when.
   const high = { has_problem: true, severity: 'high', consistent: true };
   const sick = dbWith(person({ grade: { ...structuredClone(firstGrade), medical: high }, graded_at: ago(60) }));
   const { posts } = await world(() => go(sick.svc));
   assertEquals([gradeOf(sick.row).medical, sick.row.graded_at], [high as never, ago(60)]);
   assertStringIncludes(posts[0], 'turned down by itself at 14:00 unless you decide first');
});

Deno.test('it decides nothing: no decision, no message to them, no card, no other write', async () => {
   const db = dbWith(person({ income_files: [paper('old.jpg', null), paper('new.jpg', 30)] }), { ...FILES, 'tok/new.jpg': 'ArionPlay|Payment to ArionPlay 100.00' });
   const { posts, urls } = await world(() => go(db.svc));
   assertEquals(db.row.team_decision, null);
   const keys = new Set(db.writes.filter((w) => w.table === 'pre_screenings').flatMap((w) => Object.keys(w.values)));
   assertEquals([...keys].sort(), ['grade', 'grade_error', 'late_tried_at', 'late_tries', 'repay_chance', 'score', 'verdict']);
   assertEquals(db.writes.filter((w) => w.table !== 'pre_screenings' && w.table !== 'ai_usage'), []);
   assertEquals(posts.length, 1);
   assertEquals(urls.filter((u) => /sendpulse|facebook|functions\/v1/.test(u)), []);
});

// ── gambling ───────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('gambling on a late paper: the team is told, no automatic yes, and nothing that can turn them down reads it', async () => {
   const db = dbWith(person(), { ...FILES, 'tok/new.jpg': 'ArionPlay|Payment to ArionPlay 100.00\nSalary 9000.00' });
   const { posts } = await world(() => go(db.svc));
   const g = gradeOf(db.row);
   const flag = '🎰 Gambling on a paper they sent after applying: ArionPlay. Open it in their files and decide';
   assertEquals(g.late_papers?.files, [{ path: 'tok/new.jpg', ok: true, names: ['ArionPlay'] }]);
   assert(posts[0].includes(flag) && g.flags.includes(flag) && plainRedFlags(g as never).includes(flag));
   // The automatic turn-down reads grade.gambling: what was found at Send is still there, and nothing was added to it.
   assertEquals(g.gambling, firstGrade.gambling);
   assertEquals(listedGamblingNames(g.gambling, GAMBLING_SEED), ['BingoPlus']);
   // Never a question to the borrower, so it cannot lower a Messenger round either.
   assertEquals(gradeWarnings(g).some((f) => f.includes('after applying')), false);
   const card = preScreenCard({ row: { name: 'Test Person', grade: g }, url: 'https://x.test', account: null } as unknown as Parameters<typeof preScreenCard>[0]);
   assert(card.checks.includes(flag.slice(3)));
   assert(regradedText('Test', 60, { score: 70, grade: g as never }).includes(flag));
});

Deno.test('a full grade (the first one, or after a password) also keeps the late papers apart', async () => {
   const db = dbWith(person({ status: 'sent', grade: null, score: null, graded_at: null }), { ...FILES, 'tok/new.jpg': 'ArionPlay|Payment to ArionPlay 100.00' });
   await world(() => gradePreScreening(db.svc, ID, undefined, { quiet: true }));
   const g = gradeOf(db.row);
   assertEquals([db.row.status, g.gambling?.count, g.late_papers?.files[0].names, g.late_papers?.scored], ['graded', 0, ['ArionPlay'], ['tok/new.jpg']]);
   assertEquals(listedGamblingNames(g.gambling, GAMBLING_SEED), []);
   assert(db.row.graded_at != null);
   assertEquals(g.medical?.severity, 'high');
});

Deno.test('a grade done again keeps what the backup reader saw, in its own place: a line for the team, never a turn-down', async () => {
   const gambling_backup = { at: '2026-12-17T05:00:00.000Z', history: { ok: true, names: ['OKBet'], tries: 1 } };
   const first = { ...firstGrade, gambling: { count: 0, names: [], lines: [], checked: { pdfs: 0, images: 0, lines: 0, skipped: 0 }, error: '1 of 1 screenshot(s) not read: gemini 402' }, gambling_backup };
   // Google is back or still failing, a whole new grade or only the late papers: the same.
   for (const lines of [200, 500])
      for (const run of [(db: ReturnType<typeof dbWith>) => gradePreScreening(db.svc, ID, undefined, { quiet: true }), (db: ReturnType<typeof dbWith>) => go(db.svc)]) {
         const db = dbWith(person({ grade: first }));
         await world(() => run(db) as Promise<unknown>, { lines });
         const g = gradeOf(db.row) as ReturnType<typeof gradeOf> & { gambling_backup?: unknown };
         assertEquals(g.gambling_backup, gambling_backup);
         const line = '🎰 Our backup reader saw OKBet on their photos. Open the photos and look';
         assertEquals(g.flags.filter((f) => f === line).length, 1);
         assert(plainRedFlags(g as never).includes(line));
         assertEquals([listedGamblingNames(g.gambling, GAMBLING_SEED), db.row.team_decision], [[], null]);
      }
});

Deno.test('a paper that could not be read for gambling is never called clean', async () => {
   const db = dbWith(person());
   const { posts } = await world(() => go(db.svc), { lines: 500 });
   assertEquals(gradeOf(db.row).late_papers?.files, [{ path: 'tok/new.jpg', ok: false }]);
   assertStringIncludes(posts[0], 'couldn’t be checked for gambling');
   assertEquals(posts[0].includes('No gambling'), false);
});

// ── when it must not save ──────────────────────────────────────────────────────────────────────────────────────
Deno.test('decided, or graded by another run, while it was reading: nothing is written and nothing is posted', async () => {
   for (const change of [{ team_decision: 'good' }, { graded_at: '2026-12-17T05:59:00.000+00:00' }]) {
      const db = dbWith(person());
      const { out, posts } = await world(() => go(db.svc), { during: () => Object.assign(db.row, change) });
      assertEquals([out.ok, posts.length, db.row.score], [false, 0, 60]);
      assertEquals(gradeOf(db.row).late_papers, undefined);
   }
});

Deno.test('our AI fails: the score stays, a gambling find is still told, and after three tries the team is told to open it', async () => {
   const quiet = dbWith(person());
   const first = await world(() => go(quiet.svc), { status: 503 });
   assertEquals([first.out.ok, quiet.row.score, quiet.row.late_tries, first.posts.length], [false, 60, 1, 0]);
   assertEquals(gradeOf(quiet.row).late_papers, { files: [{ path: 'tok/new.jpg', ok: true }], scored: [] });
   assertEquals(gradeOf(quiet.row).income, firstGrade.income);

   const bet = dbWith(person(), { ...FILES, 'tok/new.jpg': 'ArionPlay|Payment to ArionPlay 100.00' });
   const told = await world(() => go(bet.svc), { status: 503 });
   assertEquals(told.posts.length, 1);
   assertStringIncludes(told.posts[0], 'ArionPlay');
   assertEquals([bet.row.score, bet.row.team_decision], [60, null]);
   // The next try does not say it a second time.
   bet.row.late_tried_at = ago(30 - 1);
   bet.row.late_tries = 1;
   assertEquals((await world(() => go(bet.svc), { status: 503 })).posts.length, 0);

   const last = dbWith(person({ late_tries: 2, late_tried_at: ago(25) }));
   const end = await world(() => go(last.svc), { status: 503 });
   assertEquals([last.row.late_tries, end.posts.length], [3, 1]);
   assertStringIncludes(end.posts[0], 'could not add it to the score, so 60/100 is without it. Open it in Admin.');
   assertEquals((await world(() => go(last.svc, { now: NOW + 3_600_000 }))).out.error, 'nothing to do');
});

Deno.test('a worse read never replaces a good one, and a read without points never counts as 0', async () => {
   for (const bad of [judged({ income: { score: 0, note: '', read: { readable: false, problem: 'blurry' } } }), judged({ income: { score: null, note: '', read: read() } })]) {
      const db = dbWith(person());
      const { out } = await world(() => go(db.svc), { grade: () => bad });
      assertEquals([out.ok, db.row.score, gradeOf(db.row).income?.score], [false, 60, 4]);
   }
});

Deno.test('too big to read together: the videos go as their words; papers that still do not fit are never called read', async () => {
   const big = dbWith(person(), { ...FILES, 'tok/intro.mp4': new Uint8Array(MAX_INLINE_BYTES) });
   const ok = await world(() => go(big.svc));
   assertEquals([ok.out.after, ok.grades[0].files], [77, 2]);
   const intro = (ok.grades[0].input.questions as Array<{ q: string; answer: string }>).find((q) => q.q === 'intro');
   assertEquals(intro?.answer, 'hello po');
   const tooBig = dbWith(person({ late_tries: 2, late_tried_at: ago(25) }), { ...FILES, 'tok/old.jpg': new Uint8Array(MAX_INLINE_BYTES - 5) });
   const no = await world(() => go(tooBig.svc));
   assertEquals([no.out.ok, tooBig.row.score], [false, 60]);
   assertStringIncludes(no.posts[0], '60/100 is without it');
});

Deno.test('a PDF with a password: the score is left alone and the team is told', async () => {
   const locked = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<</Encrypt 5 0 R/Root 1 0 R>>\n%%EOF';
   const db = dbWith(person({ income_files: [paper('old.jpg', null), { ...paper('new.pdf', 30), mime: 'application/pdf' }] }), { ...FILES, 'tok/new.pdf': locked });
   const { posts, grades } = await world(() => go(db.svc));
   assertEquals([db.row.score, grades.length, posts.length], [60, 0, 1]);
   assertStringIncludes(posts[0], 'One is a PDF with a password we could not open.');
   assertEquals(unscoredPapers(db.row.income_files, gradeOf(db.row)), []);
   // With an account it is remembered, so a password they type in the chat later opens it.
   const known = dbWith(person({ user_id: '00000000-0000-4000-8000-000000000002', income_files: db.row.income_files }), { ...FILES, 'tok/new.pdf': locked });
   await world(() => go(known.svc));
   assertEquals(known.writes.filter((w) => w.table === 'locked_pdfs').map((w) => [w.values.path, w.values.source]), [['tok/new.pdf', 'pre_screening']]);
   // Never an automatic yes over it, and they are asked for the password (here the marker of the ask).
   assertEquals((gradeOf(known.row) as { pdf_locked?: boolean }).pdf_locked, true);
   assert(plainRedFlags(gradeOf(known.row) as never).includes(LOCKED_PDF_FLAG));
   assert(known.writes.some((w) => (w.values.grade as { pdf_unlock_asked_at?: string } | undefined)?.pdf_unlock_asked_at), 'asked for the password');
});

Deno.test('one late paper opens and one is locked: the score counts the open one, no automatic yes, and the password is asked for', async () => {
   const locked = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<</Encrypt 5 0 R/Root 1 0 R>>\n%%EOF';
   const files = [paper('old.jpg', null), paper('new.jpg', 30), { ...paper('new.pdf', 30), mime: 'application/pdf' }];
   const db = dbWith(person({ user_id: '00000000-0000-4000-8000-000000000002', income_files: files }), { ...FILES, 'tok/new.pdf': locked });
   const { out, grades } = await world(() => go(db.svc));
   const g = gradeOf(db.row) as { pdf_locked?: boolean; pdf_unlock_asked_at?: string };
   // Three reads, as for any late paper; the locked file goes to none of them.
   assertEquals([out.ok, grades.map((x) => x.files), g.pdf_locked, !!g.pdf_unlock_asked_at], [true, [2, 2, 2], true, true]);
   assert(plainRedFlags(g as never).includes(LOCKED_PDF_FLAG));
});

Deno.test('questions are out on Messenger and the late paper is locked: held, and not asked for in the middle of them', async () => {
   const locked = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<</Encrypt 5 0 R/Root 1 0 R>>\n%%EOF';
   const db = dbWith(
      person({ user_id: '00000000-0000-4000-8000-000000000002', followup_sent_at: ago(60), followup_card: { chat: 1, msg: 8 }, income_files: [paper('old.jpg', null), { ...paper('new.pdf', 30), mime: 'application/pdf' }] }),
      { ...FILES, 'tok/new.pdf': locked }
   );
   await world(() => go(db.svc));
   const g = gradeOf(db.row) as { pdf_locked?: boolean; pdf_unlock_asked_at?: string };
   assertEquals([g.pdf_locked, g.pdf_unlock_asked_at], [true, undefined]);
   db.row.asks = { _loop: { stopped: '2 rounds' } };
   await world(() => go(db.svc, { now: NOW + 1_800_000 }));
   assert((gradeOf(db.row) as { pdf_unlock_asked_at?: string }).pdf_unlock_asked_at);
});

Deno.test('proof that looks made by an AI tool: no automatic yes, a person looks', () => {
   const g = structuredClone(firstGrade) as unknown as { income: { read: Record<string, unknown> }; gambling?: unknown };
   g.gambling = null;
   assertEquals(plainRedFlags(g as never).some((f) => f.includes('AI tool')), false);
   g.income.read.ai_made = true;
   assert(plainRedFlags(g as never).includes('proof of income looks made by an AI tool'));
});

Deno.test('questions are out on Messenger: only the gambling check, the score waits', async () => {
   const asking = { followup_sent_at: ago(60), followup_card: { chat: 1, msg: 8 } };
   const db = dbWith(person(asking), { ...FILES, 'tok/new.jpg': 'ArionPlay|Payment to ArionPlay 100.00' });
   const { out, posts, grades } = await world(() => go(db.svc));
   assertEquals([out.did, db.row.score, grades.length, gradeOf(db.row).income?.score], ['check', 60, 0, 4]);
   assertStringIncludes(posts[0], 'still answering questions on Messenger, so the score stays 60/100');
   assertStringIncludes(posts[0], 'ArionPlay');
   assertEquals(gradeOf(db.row).late_papers?.scored, []);
   // Not again while they are asked; once that is over the score follows.
   assertEquals((await world(() => go(db.svc, { now: NOW + 1_800_000 }))).out.error, 'nothing to do');
   db.row.asks = { _loop: { stopped: '2 rounds' } };
   assertEquals((await world(() => go(db.svc, { now: NOW + 1_800_000 }))).out.after, 77);
});

Deno.test('a paper that comes in while it is reading is read by the next run', async () => {
   const db = dbWith(person());
   await world(() => go(db.svc), { during: () => void (db.row.income_files = [paper('old.jpg', null), paper('new.jpg', 30), { ...paper('late.jpg', 0), added_at: new Date(NOW + 30_000).toISOString() }]) });
   assertEquals(unscoredPapers(db.row.income_files, gradeOf(db.row)).map((f) => f.name), ['late.jpg']);
   assert(unreadPaperFlag(db.row.income_files, gradeOf(db.row)));
   const later = { ...(db.row as unknown as LateRow) };
   assertEquals(lateWork(later, { asking: false, mainDue: false, now: NOW + 5 * 60_000 }), null);
   assertEquals(lateWork(later, { asking: false, mainDue: false, now: NOW + 21 * 60_000 }), 'score');
});

Deno.test('dry: works it out and changes nothing anywhere', async () => {
   const db = dbWith(person());
   const was = structuredClone(db.row);
   const { out, posts } = await world(() => go(db.svc, { dry: true }));
   assertEquals([out.after, posts.length], [77, 0]);
   assertEquals(db.row, was);
   assertEquals(db.writes.filter((w) => w.table !== 'ai_usage'), []);
   assertEquals(db.calls.filter((c) => c === 'intake_place'), []);
});

// ── who and when ───────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('who gets it: undecided, graded, with a card, ten minutes after their last paper', () => {
   const on = { asking: false, mainDue: false, now: NOW };
   const r = (over = {}) => person(over) as unknown as LateRow;
   assertEquals(lateWork(r(), on), 'score');
   for (const over of [
      { team_decision: 'good' },
      { team_decision: 'not_fit' },
      { team_card: null },
      { status: 'sent' },
      { status: 'failed' },
      { files_removed_at: ago(1) },
      { sent_at: ago(60 * 24 * 40) },
      { income_files: [paper('old.jpg', null)] },
      { income_files: null },
      { income_files: [paper('meralco.jpg', 30, 'bill')] },
      { income_files: [paper('a.jpg', 30), paper('b.jpg', 4)] },
      { late_tries: LATE_MAX_TRIES, late_tried_at: ago(25) },
      { late_tries: 1, late_tried_at: ago(5) }
   ])
      assertEquals(lateWork(r(over), on), null, JSON.stringify(over));
   assertEquals(lateWork(r(), { ...on, mainDue: true }), null);
   assertEquals(lateWork(r(), { ...on, asking: true }), 'check');
   // Another paper after three failed tries: it starts again.
   const again = r({ late_tries: 3, late_tried_at: ago(60), income_files: [paper('a.jpg', 90), paper('b.jpg', 30)] });
   assertEquals([lateTries(again), lateWork(again, on)], [0, 'score']);
});

Deno.test('the sweep starts one call per person, none when there is nothing, none when our AI is down', async () => {
   const some = await world(() => startLatePapers(dbWith(person()).svc, { now: NOW }));
   assertEquals([some.out, some.urls.filter((u) => u.includes('/kyc-cross-check')).length], [['Test Person'], 1]);
   const none = await world(() => startLatePapers(dbWith(person({ income_files: [paper('old.jpg', null)] })).svc, { now: NOW }));
   assertEquals([none.out, none.urls], [[], []]);
   const dry = await world(() => startLatePapers(dbWith(person()).svc, { now: NOW, dry: true }));
   assertEquals([dry.out, dry.urls], [['Test Person'], []]);
});

Deno.test('the pieces', () => {
   assertEquals(latePapersOf([paper('a', null), paper('b', 1), paper('c', 1, 'bill'), null]).map((f) => f.name), ['b']);
   assertEquals(keptAnswers({ ...firstGrade, graded_by: 'deepseek' } as never, questions), null);
   assertEquals(keptAnswers({ ...firstGrade, overall: null } as never, questions), null);
   assertEquals(keptAnswers(firstGrade as never, [...questions, { id: 'new' }]), null);
   assertEquals(keptNotes(['Looks at somebody next to him', '🎥 intro: reading', 'payslip says 9000'], ['He looks at somebody next to him often'], aiNotesOf), []);
   // What the new paper may have solved is never carried over: it would be asked of them again.
   for (const gap of ['only part of the month shown — ask for the whole month', 'only half-month pay shown — ask for the other half', 'covers only two days', 'Income proof not readable', 'no proof of income provided'])
      assertEquals(keptNotes([gap], [], aiNotesOf), [], gap);
   assertEquals(keptNotes(['pays other lending apps now', 'Purpose is vague'], [], aiNotesOf), ['pays other lending apps now', 'Purpose is vague']);
   const a: LatePapers = { files: [{ path: 'x', ok: false }], scored: [] };
   const b: LatePapers = { files: [{ path: 'x', ok: true }], scored: [] };
   assertEquals(withLateFlag([latePapersFlag(a)!, 'other'], a, b), ['other']);
   assertEquals(withLateFlag(['other'], null, a), [latePapersFlag(a)!, 'other']);
   const base = { name: 'Test', papers: 2, locked: 0, before: 60, declinesAt: null, late: null };
   assertStringIncludes(latePostText({ ...base, after: 60, income: null }), 'still 60/100. They sent 2 more papers after applying and our AI has read them now.');
   assertEquals(latePostText({ ...base, after: 60, income: null }).includes('gambling'), false);
});

import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import {
   betterHistory,
   GAMBLING_MAX_TRIES,
   type GamblingBits,
   gamblingRetryDue,
   type GamblingRetryRow,
   gamblingRetryText,
   gamblingTries,
   googleSaidNo,
   newFind,
   retryGamblingPhotos,
   startGamblingRetry,
   unreadPhotos,
   withGamblingFlags
} from './gamblingRetry.ts';
import { autoDeclineDue, plainRedFlags } from './preScreeningAsk.ts';
import type { StatementGambling } from './statementGambling.ts';

// Everyone and everything here is made up.
Deno.env.set('TELEGRAM_BOT_TOKEN', 'test');
Deno.env.set('SUPABASE_URL', 'https://db.test');
const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse('2026-12-17T06:00:00.000Z');
const ago = (min: number) => new Date(NOW - min * MIN).toISOString();
const ID = '00000000-0000-4000-8000-000000000001';
const UNREAD = '🎰 Gambling check couldn’t read every screenshot: look at the history yourself';

const failed = (over: Partial<StatementGambling> = {}): StatementGambling => ({ count: 0, names: [], lines: [], checked: { pdfs: 0, images: 0, lines: 0, skipped: 0 }, error: '1 of 1 screenshot(s) not read: Signal timed out.', ...over });
const clean = (over: Partial<StatementGambling> = {}): StatementGambling => ({ count: 0, names: [], lines: [], checked: { pdfs: 0, images: 1, lines: 9, skipped: 0 }, ...over });
const found = (over: Partial<StatementGambling> = {}): StatementGambling => ({ count: 2, names: [{ name: 'BingoPlus', count: 2 }], lines: ['Payment to BingoPlus'], checked: { pdfs: 0, images: 1, lines: 9, skipped: 0 }, ...over });
const grade = (over: Record<string, unknown> = {}) => ({
   overall: 85,
   summary: 'Sells at a shop.',
   answers: [{ q: 'intro', transcript: 'hello po', score: 8, note: 'clear' }],
   income: { score: 8, read: { readable: true, doc_type: 'gcash_history', transactions: 9 } },
   medical: { has_problem: false, severity: 'none', consistent: true },
   graded_by: 'gemini-test',
   gambling: failed(),
   flags: [UNREAD, 'a note about the video'],
   ...over
});
const person = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
   id: ID,
   token: 'tok',
   name: 'Test Person',
   user_id: null,
   status: 'graded',
   created_at: ago(3 * 24 * 60),
   sent_at: ago(3 * 24 * 60),
   graded_at: ago(60),
   grade: grade(),
   grade_error: null,
   score: 85,
   asks: null,
   team_decision: null,
   team_card: { chat: 1, msg: 7 },
   followup_sent_at: null,
   files_removed_at: null,
   income_files: [{ path: 'tok/a.jpg', name: 'a.jpg', mime: 'image/jpeg', kind: 'gcash' }],
   ai_retries: 0,
   ai_retried_at: null,
   late_tries: 0,
   late_tried_at: null,
   gambling_tries: 0,
   gambling_tried_at: null,
   ...over
});

type Files = Record<string, string>;
/** Two tables: enough of the client for these reads. Every write is remembered. */
const dbWith = (row: Record<string, unknown>, o: { files?: Files; user?: Record<string, unknown>; folder?: string[]; during?: () => void } = {}) => {
   const writes: Array<{ table: string; values: Record<string, unknown> }> = [];
   const files = o.files ?? { 'tok/a.jpg': 'Payment to Aling Nena' };
   const from = (table: string) => {
      const rows = table === 'pre_screenings' ? [row] : table === 'users' && o.user ? [o.user] : [];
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
         eq: (c: string, v: unknown) => (tests.push((r) => r[c] === v), q),
         is: (c: string, v: unknown) => (tests.push((r) => (r[c] ?? null) === v), q),
         not: (c: string) => (tests.push((r) => r[c] != null), q),
         in: (c: string, v: unknown[]) => (tests.push((r) => v.includes(r[c])), q),
         gte: (c: string, v: string) => (tests.push((r) => Date.parse(String(r[c])) >= Date.parse(v)), q),
         order: () => q,
         limit: () => q,
         maybeSingle: () => Promise.resolve({ data: run()[0] ?? null, error: null }),
         then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(ok, no)
      };
      return q;
   };
   const svc = {
      from,
      rpc: (fn: string) => Promise.resolve({ data: fn === 'gemini_api_key' ? 'key' : null, error: null }),
      storage: {
         from: () => ({
            list: () => Promise.resolve({ data: (o.folder ?? []).map((name) => ({ name, created_at: ago(90), metadata: { size: 5, eTag: name } })), error: null }),
            remove: () => Promise.resolve({ error: null }),
            download: (path: string) => {
               o.during?.();
               return Promise.resolve(files[path] == null ? { data: null, error: { message: 'gone' } } : { data: new Blob([files[path]], { type: 'image/jpeg' }), error: null });
            }
         })
      }
   } as unknown as SupabaseClient;
   return { svc, writes, row };
};

/** Google and Telegram stubbed. A picture's text is what the line reader copies. `read` / `ping` = Google's status. */
const world = async <T>(run: () => Promise<T>, o: { read?: number; ping?: number } = {}) => {
   const real = globalThis.fetch;
   const w = { posts: [] as string[], urls: [] as string[], bodies: [] as string[], reads: 0 };
   const reply = (x: unknown, status = 200) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(x) }] } }] }), { status });
   globalThis.fetch = ((url: unknown, init: RequestInit) => {
      const u = String(url);
      w.urls.push(u);
      w.bodies.push(String(init?.body ?? ''));
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (u.includes('api.telegram.org')) {
         w.posts.push(String(body.text));
         return Promise.resolve(new Response(JSON.stringify({ ok: true, result: { message_id: 9 } })));
      }
      if (!u.includes('generativelanguage')) return Promise.resolve(new Response('{}'));
      const parts = body.contents.flatMap((c: { parts: unknown[] }) => c.parts) as Array<{ text?: string; inlineData?: { data: string } }>;
      if (!String(parts[0]?.text).includes('screenshot(s) of their history')) return Promise.resolve(reply({ ok: true }, o.ping ?? 200));
      w.reads += 1;
      const lines = parts.flatMap((p) => (p.inlineData ? atob(p.inlineData.data).split('\n').filter(Boolean) : [])).map((text) => ({ text, betting: false, name: null }));
      return Promise.resolve(reply({ lines }, o.read ?? 200));
   }) as typeof fetch;
   try {
      return { out: await run(), ...w };
   } finally {
      globalThis.fetch = real;
   }
};
const go = (svc: SupabaseClient, over = {}) => retryGamblingPhotos(svc, ID, { now: NOW, ...over });
const gradeOf = (row: Record<string, unknown>) => row.grade as GamblingBits & Record<string, unknown>;
const SAFE = ['gambling_tries', 'gambling_tried_at', 'grade'];

// ── what it does ───────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('Google is back, the photo is clean: the line goes, one post, nothing else changes', async () => {
   const db = dbWith(person());
   const was = structuredClone(db.row);
   const { out, posts } = await world(() => go(db.svc));
   assertEquals([out.ok, out.saved, out.left], [true, true, false]);
   const g = gradeOf(db.row);
   assertEquals(g.gambling, { count: 0, names: [], lines: [], checked: { pdfs: 0, images: 1, lines: 1, skipped: 0 } });
   assertEquals(g.flags, ['a note about the video']);
   // Score, answers, medical and the 2-hour clock are the same; only the grade's gambling parts and the tries moved.
   const { gambling: _a, flags: _b, ...rest } = g;
   const { gambling: _c, flags: _d, ...before } = was.grade as Record<string, unknown>;
   assertEquals(rest, before);
   for (const k of Object.keys(was)) if (!SAFE.includes(k)) assertEquals(db.row[k], was[k], k);
   assertEquals(posts.length, 1);
   assertStringIncludes(posts[0], 'It has now: no gambling found.');
   assertStringIncludes(posts[0], 'nothing was decided');
});

Deno.test('gambling found: a red line and a post, nobody is turned down, and no automatic ✅ after it', async () => {
   const db = dbWith(person({ user_id: 'u1' }), { files: { 'tok/a.jpg': 'Payment to BingoPlus\nCash In via BingoPlus\nPayment to Aling Nena' }, user: { id: 'u1', loan_access_status: 'none', display_name: 'Test' } });
   const { posts, urls } = await world(() => go(db.svc));
   const g = gradeOf(db.row);
   assertEquals([g.gambling?.count, g.gambling?.names], [2, [{ name: 'BingoPlus', count: 2 }]]);
   assertEquals(g.flags, ['🎰 Gambling in their statement: BingoPlus ×2 (2 lines)', 'a note about the video']);
   assertEquals([db.row.team_decision, db.row.score, db.row.status], [null, 85, 'graded']);
   // Only the pre-screening was written, and only these columns: no account, no message to them.
   for (const w of db.writes.filter((x) => x.table !== 'ai_usage')) {
      assertEquals(w.table, 'pre_screenings');
      assert(Object.keys(w.values).every((k) => SAFE.includes(k)));
   }
   // Google and the team's Telegram only (the Telegram helper may look up the team's chats first).
   assertEquals(urls.filter((u) => !/generativelanguage|api\.telegram\.org|telegram_bot_settings\?select=/.test(u)), []);
   assertEquals(posts.length, 1);
   assertStringIncludes(posts[0], 'found some');
   assertStringIncludes(posts[0], 'BingoPlus ×2');
   assertStringIncludes(posts[0], 'Your call');
   // What acts on a saved grade later: the red flag stops a ✅, and the medical rule sees no change.
   assertEquals(plainRedFlags(g as never).some((f) => f.includes('BingoPlus')), true);
   assertEquals(autoDeclineDue({ status: 'graded', user_id: 'u1', graded_at: String(db.row.graded_at), medical: g.medical as never }, NOW + 24 * HOUR), false);
});

Deno.test('the photo is a payslip: the post says there was no history to check', async () => {
   const db = dbWith(person({ grade: grade({ income: { score: 3, read: { readable: true, doc_type: 'payslip', transactions: 1 } } }) }), { files: { 'tok/a.jpg': '' } });
   const { posts } = await world(() => go(db.svc));
   assertEquals(gradeOf(db.row).flags, ['a note about the video']);
   assertStringIncludes(posts[0], 'no money history on them');
   assertEquals(posts[0].includes('no gambling found'), false);
});

Deno.test('not one line read on a history, or on a paper the grade could not name: not a check, the line stays', async () => {
   for (const income of [{ read: { doc_type: 'gcash_history' } }, { read: { doc_type: 'other' } }, { read: { doc_type: null } }, null]) {
      const db = dbWith(person({ grade: grade({ income }) }), { files: { 'tok/a.jpg': '' } });
      const { out, posts } = await world(() => go(db.svc));
      assertEquals([out.left, posts.length, gradeOf(db.row).flags?.[0], db.row.gambling_tries], [true, 0, UNREAD, 1]);
   }
});

// ── when it does not work ──────────────────────────────────────────────────────────────────────────────────────
Deno.test('still failing: no post, the old result stays, a try is used; Google down: the try is given back', async () => {
   const db = dbWith(person());
   const was = structuredClone(db.row.grade);
   const one = await world(() => go(db.svc), { read: 400 });
   assertEquals([one.out.left, one.posts.length, db.row.gambling_tries, db.row.grade], [true, 0, 1, was]);
   assertStringIncludes(one.out.why ?? '', 'gemini 400');
   const down = dbWith(person({ gambling_tries: 2, gambling_tried_at: ago(10 * 60), graded_at: ago(20 * 60) }));
   const two = await world(() => go(down.svc), { read: 503, ping: 503 });
   assertEquals([two.posts.length, down.row.gambling_tries, down.row.gambling_tried_at], [0, 2, new Date(NOW).toISOString()]);
   // Busy for the photo but fine with the tiny test question (seen live 2026-12-17): still Google, not the photo.
   const busy = dbWith(person());
   const three = await world(() => go(busy.svc), { read: 503 });
   assertEquals([three.out.left, three.posts.length, busy.row.gambling_tries, busy.row.grade], [true, 0, 0, was]);
   assertStringIncludes(three.out.why ?? '', 'gemini 503');
   // Not one line on a history is the photo's fault, and says so.
   const empty = dbWith(person({ grade: grade({ income: { read: { doc_type: 'gcash_history' } } }) }), { files: { 'tok/a.jpg': '' } });
   assertEquals((await world(() => go(empty.svc, { dry: true }))).out.why, 'not one line read');
});

Deno.test('whose fault: Google (busy, no credit, broken) or the photo', () => {
   for (const w of ['1 of 1 screenshot(s) not read: gemini 503: {"error"', 'gemini 429: quota', 'gemini 402: no credit', 'gemini 500: ']) assertEquals(googleSaidNo(w), true, w);
   for (const w of [null, '1 of 1 screenshot(s) not read: Signal timed out.', 'gemini 400: bad image', 'not one line read', 'download failed']) assertEquals(googleSaidNo(w), false, String(w));
});

Deno.test('the last try: the team is told once, and it stops', async () => {
   const last = { gambling_tries: GAMBLING_MAX_TRIES - 1, gambling_tried_at: ago(17 * 60), graded_at: ago(40 * 60) };
   const db = dbWith(person(last));
   const { posts } = await world(() => go(db.svc), { read: 400 });
   assertEquals(posts.length, 1);
   assertStringIncludes(posts[0], 'still can’t read all their photos');
   assertStringIncludes(posts[0], 'Open them in Admin');
   assertEquals(gamblingRetryDue(db.row as unknown as GamblingRetryRow, { asking: false, now: NOW + 48 * HOUR }), false);
   // Not while Google itself is down.
   const down = dbWith(person(last));
   assertEquals((await world(() => go(down.svc), { read: 503, ping: 402 })).posts, []);
});

Deno.test('decided, graded again or read by the other check while it ran: nothing is saved or said', async () => {
   for (const change of [{ team_decision: 'good' }, { graded_at: ago(1) }, { late_tried_at: ago(1) }]) {
      const db = dbWith(person(), { during: () => void Object.assign(db.row, change) });
      const was = structuredClone(db.row.grade);
      const { out, posts } = await world(() => go(db.svc));
      assertEquals([out.ok, posts.length, db.row.grade], [false, 0, was], JSON.stringify(change));
   }
});

Deno.test('something else on the grade changed while it ran: that stays', async () => {
   const db = dbWith(person(), { during: () => void Object.assign(gradeOf(db.row), { pdf_unlock_asked_at: 'now' }) });
   await world(() => go(db.svc));
   assertEquals([gradeOf(db.row).pdf_unlock_asked_at, gradeOf(db.row).gambling?.error], ['now', undefined]);
});

Deno.test('two runs at once: one does it', async () => {
   const db = dbWith(person());
   const { out } = await world(() => Promise.all([go(db.svc), go(db.svc)]));
   assertEquals(out.map((r) => r.ok).sort(), [false, true]);
});

Deno.test('dry: says it and changes nothing; a closed account is left alone', async () => {
   const db = dbWith(person());
   const was = structuredClone(db.row);
   const { out, posts } = await world(() => go(db.svc, { dry: true }));
   assertEquals([db.row, posts.length, db.writes.filter((w) => w.table !== 'ai_usage')], [was, 0, []]);
   assertStringIncludes(out.text ?? '', 'no gambling found');
   const closed = dbWith(person({ user_id: 'u1' }), { user: { id: 'u1', loan_access_status: 'rejected' } });
   const no = await world(() => go(closed.svc));
   assertEquals([no.out.error, no.reads, closed.writes], ['account closed', 0, []]);
});

// ── photos left out, papers sent later ─────────────────────────────────────────────────────────────────────────
Deno.test('a left-out photo and a late paper are read too; what was read before is not read again', async () => {
   const left = { files: [{ path: 'tok/intake-gcash-1.jpg', ok: false }, { path: 'tok/intake-gcash-2.jpg', ok: true }], unread: 0 };
   const late = { files: [{ path: 'tok/late.jpg', ok: false }], scored: ['tok/late.jpg'] };
   const db = dbWith(
      person({
         grade: grade({ gambling: clean(), left_out_photos: left, late_papers: late, flags: ['a note about the video'] }),
         income_files: [{ path: 'tok/a.jpg', mime: 'image/jpeg', kind: 'gcash' }, { path: 'tok/late.jpg', name: 'late.jpg', mime: 'image/jpeg', added_at: ago(600) }]
      }),
      { files: { 'tok/a.jpg': 'x', 'tok/intake-gcash-1.jpg': 'Payment to Aling Nena', 'tok/intake-gcash-2.jpg': 'x', 'tok/late.jpg': 'Payment to GameZone' }, folder: ['intake-gcash-1.jpg', 'intake-gcash-2.jpg'] }
   );
   const { posts, reads } = await world(() => go(db.svc));
   const g = gradeOf(db.row);
   assertEquals(reads, 2);
   assertEquals(g.gambling, clean());
   assertEquals(g.left_out_photos?.files.map((f) => f.ok), [true, true]);
   assertEquals([g.late_papers?.files[0].ok, g.late_papers?.files[0].names?.length, g.late_papers?.scored], [true, 1, ['tok/late.jpg']]);
   assertEquals(g.flags?.length, 2);
   assertStringIncludes(g.flags![0], 'Gambling on a paper they sent after applying');
   assertStringIncludes(posts[0], 'found some');
});

Deno.test('their folder could not be opened before, and now it is empty: the line goes', async () => {
   const db = dbWith(person({ grade: grade({ gambling: clean(), left_out_photos: { files: [], unread: 0, no_list: true }, flags: ['🎰 Couldn’t check whether they left out a photo they sent during sign-up'] }) }));
   const { out } = await world(() => go(db.svc));
   assertEquals([out.ok, gradeOf(db.row).left_out_photos, gradeOf(db.row).flags], [true, null, []]);
});

// ── who and when ───────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('who gets it', () => {
   const due = (over: Record<string, unknown> = {}, o = {}) => gamblingRetryDue(person(over) as unknown as GamblingRetryRow, { asking: false, now: NOW, ...o });
   assertEquals(due(), true);
   // Counted from the grade, not from the day they sent it.
   assertEquals(due({ sent_at: ago(20 * 24 * 60), created_at: ago(20 * 24 * 60) }), true);
   for (const over of [
      { team_decision: 'good' },
      { team_decision: 'not_fit' },
      { team_card: null },
      { status: 'sent' },
      { files_removed_at: ago(1) },
      { graded_at: ago(5) },
      { graded_at: ago(8 * 24 * 60) },
      { grade: grade({ gambling: clean() }) },
      // Found anyway, or never readable: the team has its answer, trying again changes nothing.
      { grade: grade({ gambling: found({ error: '1 of 2 not read' }) }) },
      { grade: grade({ gambling: clean({ checked: { pdfs: 0, images: 0, lines: 0, skipped: 1 } }) }) },
      { grade: grade({ gambling: clean({ checked: { pdfs: 1, images: 0, lines: 0, skipped: 0, unread_scans: 1 } }) }) },
      { grade: null },
      // The main AI is going to grade all of it again.
      { grade: grade({ graded_by: 'deepseek' }), grade_error: 'gemini: gemini 402', ai_retried_at: ago(5) },
      // Papers sent after applying are about to be read.
      { income_files: [{ path: 'x', added_at: ago(3) }] },
      { late_tried_at: ago(5) }
   ])
      assertEquals(due(over), false, JSON.stringify(over).slice(0, 120));
   assertEquals(due({}, { asking: true }), false);
   // The main AI has had its three tries: then this one takes over.
   assertEquals(due({ grade: grade({ graded_by: 'deepseek' }), grade_error: 'gemini: gemini 402', ai_retries: 3 }), true);
});

Deno.test('longer and longer waits, about a day and a half in all; a new grade starts again', () => {
   let [t, tries, at] = [NOW, 0, null as string | null];
   const graded_at = ago(60);
   const started = t;
   const when: number[] = [];
   for (; t - started < 6 * 24 * HOUR; t += 30 * MIN) {
      if (!gamblingRetryDue(person({ graded_at, gambling_tries: tries, gambling_tried_at: at }) as unknown as GamblingRetryRow, { asking: false, now: t })) continue;
      tries += 1;
      at = new Date(t).toISOString();
      when.push((t - started) / HOUR);
   }
   assertEquals(when, [0, 1, 3, 7, 15, 31]);
   const used = { graded_at: ago(60), late_tried_at: null, gambling_tries: 6, gambling_tried_at: ago(30) };
   assertEquals([gamblingTries(used), gamblingTries({ ...used, graded_at: ago(10) }), gamblingTries({ ...used, late_tried_at: ago(10) })], [6, 0, 0]);
   // A try that did not count still waits for the next sweep.
   assertEquals(gamblingRetryDue(person({ gambling_tried_at: ago(5) }) as unknown as GamblingRetryRow, { asking: false, now: NOW }), false);
   assertEquals(gamblingRetryDue(person({ gambling_tried_at: ago(30) }) as unknown as GamblingRetryRow, { asking: false, now: NOW }), true);
});

Deno.test('the sweep: one call per person, none when Google is down, when nobody waits, or for a closed account', async () => {
   const calls = (w: { bodies: string[] }) => w.bodies.filter((b) => b.includes('prescreen_gambling_retry'));
   const some = await world(() => startGamblingRetry(dbWith(person()).svc, { now: NOW }));
   assertEquals([some.out, calls(some)], [['Test Person'], [JSON.stringify({ prescreen_gambling_retry: ID })]]);
   const down = await world(() => startGamblingRetry(dbWith(person()).svc, { now: NOW }), { ping: 503 });
   assertEquals([down.out, calls(down)], [['waiting for our AI: 1'], []]);
   const none = await world(() => startGamblingRetry(dbWith(person({ grade: grade({ gambling: clean() }) })).svc, { now: NOW }));
   assertEquals([none.out, none.urls], [[], []]);
   const closed = await world(() => startGamblingRetry(dbWith(person({ user_id: 'u1' }), { user: { id: 'u1', loan_access_status: 'rejected' } }).svc, { now: NOW }));
   assertEquals([closed.out, closed.urls], [[], []]);
   const dry = await world(() => startGamblingRetry(dbWith(person()).svc, { now: NOW, dry: true }));
   assertEquals([dry.out, dry.urls], [['Test Person'], []]);
   // Questions are out on Messenger: it waits.
   const asking = await world(() => startGamblingRetry(dbWith(person({ followup_sent_at: ago(60) })).svc, { now: NOW }));
   assertEquals([asking.out, asking.urls], [[], []]);
});

// ── the pieces ─────────────────────────────────────────────────────────────────────────────────────────────────
Deno.test('the pieces', () => {
   // A read that is no better never replaces the saved one; a find always does.
   assertEquals(betterHistory(failed(), null), null);
   assertEquals(betterHistory(failed(), failed()), null);
   assertEquals(betterHistory(failed(), found({ error: '1 of 2 not read' }))?.count, 2);
   // A PDF that opened with a password they typed is not "locked" because it cannot be opened now.
   const typed = betterHistory(failed({ checked: { pdfs: 1, images: 0, lines: 40, skipped: 0 } }), clean({ checked: { pdfs: 0, images: 1, lines: 9, skipped: 1 } }));
   assertEquals(typed?.checked, { pdfs: 1, images: 1, lines: 40, skipped: 0 });
   assertEquals(unreadPhotos({ left_out_photos: { files: [{ path: 'a', ok: false, locked: true }, { path: 'b', ok: false, names: ['GameZone'] }], unread: 3 } }), { history: false, leftOut: false, late: false });
   assertEquals(newFind({ gambling: failed() }, { gambling: found() }), true);
   assertEquals(newFind({ gambling: found() }, { gambling: found() }), false);
   // Other 🎰 lines (the free-time answers) are not ours to remove.
   assertEquals(withGamblingFlags({ gambling: failed(), flags: [UNREAD, '🎰 Plays casino games in their free time'] }, { gambling: clean() }), ['🎰 Plays casino games in their free time']);
   // Only the AI calls it betting: said, so nobody takes it for a name on the list.
   const ai = gamblingRetryText('Test', { gambling: failed() }, { gambling: found({ names: [{ name: 'LuckyX', count: 2 }], ai_names: ['LuckyX'] }) }, false);
   assertStringIncludes(ai ?? '', 'Not on our list, only our AI calls it betting: LuckyX');
   assertEquals(gamblingRetryText('Test', { gambling: failed() }, { gambling: failed() }, false), null);
});

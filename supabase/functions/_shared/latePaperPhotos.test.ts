// deno test --no-check -A supabase/functions/_shared/latePaperPhotos.test.ts
// Photos on proof of income and proof links nobody checked for betting are checked later, and that decides nothing.
// Made-up people only. Which papers: supabase/tests/late_photo_checks.sh.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import type { PhotoMark } from './photoGambling.ts';
import type { PhotoCheck } from './statementGambling.ts';

for (const [k, v] of Object.entries({
   SUPABASE_URL: 'https://stub.supabase.test',
   SUPABASE_SERVICE_ROLE_KEY: 'k',
   TELEGRAM_API_TOKEN: 't',
   TELEGRAM_BOT_TOKEN: 't',
   SENDPULSE_API_KEY: 'sp'
}))
   Deno.env.set(k, v);
const {
   findUntold,
   lateFinds,
   latePaperDeps,
   latePaperDue,
   latePaperOrder,
   latePapersNow,
   latePaperText,
   paperBucket,
   readLatePaper,
   startLatePaperPhotos,
   startOneLatePaper
} = await import('./latePaperPhotos.ts');
const { PER_CALL, RECHECK_MAX_TRIES } = await import('./statementPhotoRecheck.ts');
type LatePaper = import('./latePaperPhotos.ts').LatePaper;
type LatePaperDeps = import('./latePaperPhotos.ts').LatePaperDeps;

const U = '00000000-0000-4000-8000-000000000001';
const D = '00000000-0000-4000-8000-0000000000d1';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-25T05:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const pic = (n: number, gambling?: PhotoMark) => ({ path: `${U}/p${n}.jpg`, mime: 'image/jpeg', ...(gambling ? { gambling } : {}) });
const paper = (extra: Partial<LatePaper> = {}): LatePaper => {
   const p: LatePaper = {
      paper: 'income',
      paper_id: D,
      user_id: U,
      kind: 'gcash_history',
      sent_at: ago(16 * DAY),
      folder: U,
      photos: [pic(1), pic(2)],
      open: 0,
      known: [],
      found: null,
      skip: null,
      waiting: false,
      tries: 0,
      tried_at: null,
      told: false,
      told_names: [],
      ...extra
   };
   return { ...p, open: extra.open ?? p.photos.filter((f) => f.gambling?.ok !== true).length };
};
const clean: PhotoCheck = { files: 1, ok: true, lines: 6, listed: [], ai: [], error: null };
const failed = (error: string): PhotoCheck => ({ files: 1, ok: false, lines: 0, listed: [], ai: [], error });
const bets = (...names: string[]): PhotoCheck => ({ ...clean, listed: names.map((name) => ({ name, count: 2 })) });

type Log = {
   claims: number[];
   done: boolean[];
   saves: Array<Record<string, PhotoMark>>;
   told: boolean[];
   posts: string[];
   again: number;
   bets: unknown[];
   reads: string[];
   order: string[];
};
/** The table of the migration, in memory: claim, marks and "told" behave as late_photo_checks.test.sql shows they do. */
const fake = (
   start: LatePaper | null,
   read: (path: string) => PhotoCheck | null,
   o: { aiUp?: boolean; postFails?: boolean; missing?: boolean } = {}
) => {
   const log: Log = { claims: [], done: [], saves: [], told: [], posts: [], again: 0, bets: [], reads: [], order: [] };
   let p = start;
   let busy = false;
   let at = NOW;
   let toldBet = -500;
   const deps: LatePaperDeps = {
      now: () => at++,
      load: () => Promise.resolve(p && structuredClone(p)),
      claim: (seen, tries) => {
         if (!p || busy || p.tried_at !== seen.tried_at) return Promise.resolve(null);
         busy = true;
         log.claims.push(tries);
         p = { ...p, tries, tried_at: new Date(at++).toISOString() };
         return Promise.resolve(p.tried_at);
      },
      done: (_p, stamp, giveBack) => {
         log.done.push(giveBack);
         if (p?.tried_at === stamp) {
            busy = false;
            if (giveBack) p = { ...p, tries: p.tries - 1 };
         }
         return Promise.resolve();
      },
      save: (_p, marks) => {
         log.saves.push(marks);
         log.order.push('save');
         p = p && { ...p, photos: p.photos.map((f) => (f.gambling?.ok ? f : { ...f, gambling: marks[f.path!] ?? f.gambling })) };
         if (p) p.open = p.photos.filter((f) => f.gambling?.ok !== true).length;
         return Promise.resolve(Object.keys(marks).length);
      },
      bet: (_p, bet) => {
         log.bets.push([bet.php, bet.open]);
         return Promise.resolve();
      },
      told: (_p, told, names, bet) => {
         log.told.push(told);
         const had = p?.told_names ?? [];
         if (told && names.every((n) => had.includes(n)) && !(bet != null && bet >= toldBet + 500)) return Promise.resolve(false);
         toldBet = told ? Math.max(toldBet, bet ?? -500) : -500;
         if (p) p = { ...p, told, told_names: told ? [...had, ...names] : had.filter((n) => !names.includes(n)) };
         return Promise.resolve(true);
      },
      names: () => Promise.resolve(['Ana Reyes']),
      download: (_p, path) =>
         Promise.resolve(o.missing ? null : { mime: 'image/jpeg', bytes: new TextEncoder().encode(path) as Uint8Array<ArrayBuffer> }),
      read: (file) => {
         const path = new TextDecoder().decode(file.bytes);
         log.reads.push(path);
         log.order.push('read');
         return Promise.resolve(read(path));
      },
      aiUp: () => Promise.resolve(o.aiUp !== false),
      post: (text) => {
         log.posts.push(text);
         return Promise.resolve(!o.postFails);
      },
      again: () => {
         log.again += 1;
      }
   };
   return { deps, log, now: () => p, later: (ms: number) => (at += ms) };
};

Deno.test('when a paper is due: the waits of the statement check', () => {
   assert(latePaperDue(paper(), NOW));
   assert(!latePaperDue(paper({ sent_at: ago(10 * 60_000) }), NOW), 'sent a moment ago: its own check may still run');
   assert(!latePaperDue(paper({ sent_at: ago(61 * DAY) }), NOW), 'too old');
   assert(!latePaperDue(paper({ open: 0 }), NOW), 'our own check read them');
   for (const skip of ['account closed', 'turned down', 'sent back', 'not sent yet', 'sent again', 'our reader still has it']) {
      assert(!latePaperDue(paper({ skip }), NOW), skip);
      assert(!latePaperDue(paper({ skip }), NOW, { again: true }), `${skip}, asked by hand`);
   }
   for (const [tries, hours] of [
      [1, 2],
      [2, 8],
      [3, 24]
   ]) {
      const tried = (h: number) => paper({ tries, tried_at: ago(h * HOUR), photos: [pic(1, { ok: false })] });
      assert(!latePaperDue(tried(hours - 0.5), NOW), `try ${tries + 1} too early`);
      assert(latePaperDue(tried(hours), NOW), `try ${tries + 1}`);
   }
   assert(
      !latePaperDue(paper({ tries: RECHECK_MAX_TRIES, tried_at: ago(9 * DAY), photos: [pic(1, { ok: false })] }), NOW),
      'four tries used'
   );
   assert(!latePaperDue(paper({ tries: 0, tried_at: ago(5 * 60_000) }), NOW), 'given back a moment ago');
});

Deno.test('who goes first: an open request or form, fewest tries, then the newest', () => {
   const p = (paper_id: string, extra: Partial<LatePaper>) => paper({ paper_id, ...extra });
   const all = [
      p('old', { sent_at: ago(20 * DAY) }),
      p('tried', { sent_at: ago(2 * DAY), tries: 1, tried_at: ago(DAY) }),
      p('new', { sent_at: ago(3 * DAY) }),
      p('asks, tried', { sent_at: ago(40 * DAY), waiting: true, tries: 2, tried_at: ago(DAY) }),
      p('asks', { sent_at: ago(50 * DAY), waiting: true })
   ];
   assertEquals(
      [...all].sort(latePaperOrder).map((x) => x.paper_id),
      ['asks', 'asks, tried', 'new', 'old', 'tried']
   );
});

Deno.test('the post: what was found, what is still open, and that nothing was decided', () => {
   assertEquals(latePaperText('Ana Reyes', paper(), { listed: [], ai: [] }, 3), null, 'not read is no find, and no post');
   assertEquals(
      latePaperText('Ana Reyes', paper(), { listed: ['OKBet'], ai: ['Jili'] }, 1),
      '🎰 Late betting check: Ana Reyes\nTheir GCash history, sent as proof of income Dec 9. May be betting, please look. Found on our list: OKBet. Also our AI says it may be betting: Jili.\n1 photo could not be read yet: please open it too.\nNobody was turned down, held or messaged. Please look before you approve or fund.'
   );
   // Every name that will count as told is in the post.
   const many = latePaperText('Ana Reyes', paper(), { listed: [], ai: ['Game A', 'Game B', 'Game C', 'Game D'] }, 0) ?? '';
   assertEquals(many.includes('Game A, Game B, Game C, Game D'), true);
   const link = latePaperText(
      'Ben Cruz',
      { paper: 'link', kind: 'Maya history', sent_at: ago(16 * DAY) },
      { listed: [], ai: ['Jili'] },
      0
   )!;
   assert(
      link.includes(
         '\n“Maya history”, sent on their proof link Dec 9. May be betting, please look. Found our AI says it may be betting: Jili.\n'
      ),
      link
   );
   // What the paper already said is no news.
   assertEquals(
      lateFinds(['🎰 May be betting, not on our list: Perya Go. Please look.'], [{ ok: true, names: ['OKBet'], ai: ['perya go', 'Jili'] }]),
      { listed: ['OKBet'], ai: ['Jili'] }
   );
});

Deno.test('clean photos: marked read, nobody is told', async () => {
   const { deps, log, now } = fake(paper(), () => clean);
   const out = await readLatePaper(deps, D);
   assertEquals(
      { ok: out.ok, read: out.read, checked: out.checked, left: out.left, posted: out.posted, more: out.more },
      { ok: true, read: 2, checked: 2, left: 0, posted: false, more: false }
   );
   assertEquals([log.claims, log.done, log.posts, log.told, log.again], [[1], [false], [], [], 0]);
   assertEquals(now()?.open, 0);
});

Deno.test('a find: marks, one post, and nothing else', async () => {
   const { deps, log } = fake(paper(), (path) => (path.endsWith('p2.jpg') ? bets('OKBet') : clean));
   assertEquals((await readLatePaper(deps, D)).posted, true);
   assertEquals(log.posts.length, 1);
   assertEquals(
      log.saves.reduce((a, m) => ({ ...a, ...m }), {}),
      { [pic(1).path]: { ok: true }, [pic(2).path]: { ok: true, names: ['OKBet'] } }
   );
   // Asked again at once, or by a later sweep: nothing more to say.
   assertEquals((await readLatePaper(deps, D)).error, 'nothing to do');
   assertEquals(log.posts.length, 1);
});

Deno.test('a second find on the same paper is on its marks, not a second post', async () => {
   let up = false;
   const { deps, log, now, later } = fake(paper(), (path) =>
      path.endsWith('p1.jpg') ? bets('OKBet') : up ? bets('BingoPlus') : failed('timeout')
   );
   await readLatePaper(deps, D);
   assert(log.posts[0].includes('1 photo could not be read yet: please open it too.'));
   up = true;
   later(3 * HOUR);
   assertEquals((await readLatePaper(deps, D)).ok, true);
   assertEquals([log.posts.length, now()?.photos[1].gambling], [1, { ok: true, names: ['BingoPlus'] }]);
});

Deno.test('could not be read is never "no betting"', async () => {
   for (const [why, check, o] of [
      ['timeout', failed('timeout'), {}],
      ['no line on it', { ...clean, lines: 0 }, {}],
      ['not read', null, {}],
      ['file not found', clean, { missing: true }]
   ] as Array<[string, PhotoCheck | null, { missing?: boolean }]>) {
      const { deps, log, now } = fake(paper(), () => check, o);
      const out = await readLatePaper(deps, D);
      assertEquals([out.ok, out.checked, out.left, out.why], [false, 0, 2, why]);
      assertEquals([log.done, now()?.tries, now()?.open, log.posts.length], [[false], 1, 2, 0], why);
      assert(
         now()!.photos.every((f) => f.gambling?.ok === false),
         why
      );
   }
});

Deno.test('the backup reader: a name is for the team, the photo stays not read', async () => {
   const { deps, log, now } = fake(paper({ photos: [pic(1)] }), () => ({
      ...failed('gemini 500'),
      backup: { ok: true, names: ['OKBet'] }
   }));
   assertEquals((await readLatePaper(deps, D)).ok, false);
   assertEquals(now()?.photos[0].gambling, { ok: false, ai: ['OKBet'] });
   assert(log.posts[0].includes('our AI says it may be betting: OKBet'), 'never "on our list"');
   const none = fake(paper({ photos: [pic(1)] }), () => ({ ...failed('gemini 500'), backup: { ok: true, names: [] } }));
   assertEquals([(await readLatePaper(none.deps, D)).ok, none.now()?.open], [false, 1], 'it saw no name: still not read');
});

Deno.test('a try is given back only when our AI did not answer at all', async () => {
   const down = fake(paper(), () => failed('timeout'), { aiUp: false });
   await readLatePaper(down.deps, D);
   assertEquals([down.log.claims, down.log.done, down.now()?.tries, down.log.saves], [[1], [true], 0, []]);
   const refused = fake(paper(), () => failed('gemini 429: busy'));
   await readLatePaper(refused.deps, D);
   assertEquals([refused.log.done, refused.now()?.tries], [[false], 1]);
   const some = fake(paper(), (path) => (path.endsWith('p1.jpg') ? clean : failed('timeout')), { aiUp: false });
   await readLatePaper(some.deps, D);
   assertEquals([some.log.done, some.now()?.tries], [[false], 1], 'it read one: it answered');
});

Deno.test('photos that never read are tried four times and stop', async () => {
   const { deps, log, later } = fake(paper(), () => failed('gemini 500: INTERNAL'));
   for (let i = 0; i < 200; i++) {
      await readLatePaper(deps, D);
      later(HOUR / 2);
   }
   assertEquals(log.claims, [1, 2, 3, 4]);
   assertEquals(log.posts, []);
});

Deno.test('more photos than one call takes: the next call, the same try', async () => {
   const photos = Array.from({ length: PER_CALL * 2 + 3 }, (_, i) => pic(i + 1));
   const { deps, log, now } = fake(paper({ photos }), (path) =>
      path.endsWith('/p3.jpg') ? bets('OKBet') : path.endsWith('/p5.jpg') ? failed('timeout') : clean
   );
   const first = await readLatePaper(deps, D);
   assertEquals([first.read, first.more, log.again, log.posts.length], [PER_CALL, true, 1, 0], 'the post waits for the last call');
   await readLatePaper(deps, D, { again: true });
   const last = await readLatePaper(deps, D, { again: true });
   assertEquals([last.read, last.more, log.again, log.posts.length, now()?.open], [3, false, 2, 1, 1]);
   assertEquals([log.claims, now()?.tries], [[1, 1, 1], 1]);
   assertEquals(new Set(log.reads).size, photos.length, 'none is read twice in one try');
});

Deno.test('two runs at once: one reads, the other leaves', async () => {
   const { deps, log } = fake(paper(), () => clean);
   const got = await Promise.all([readLatePaper(deps, D), readLatePaper(deps, D), readLatePaper(deps, D, { again: true })]);
   assertEquals(got.map((g) => g.error ?? 'read').sort(), ['read', 'taken', 'taken']);
   assertEquals(log.reads.length, 2);
});

Deno.test('what was read is saved at once, so a run that is killed keeps it', async () => {
   const { deps, log } = fake(paper({ photos: [1, 2, 3, 4, 5, 6].map((n) => pic(n)) }), () => clean);
   await readLatePaper(deps, D);
   assertEquals(log.saves.length, 6);
   assert(log.order.indexOf('save') < log.order.lastIndexOf('read'), 'saved before the last photo is read');
});

Deno.test('a post that did not go out is sent by a later sweep, once', async () => {
   const start = paper({ photos: [pic(1, { ok: true, names: ['OKBet'] })], found: { names: ['OKBet'] }, tries: 1, tried_at: ago(HOUR) });
   assert(findUntold(start, NOW));
   assert(!findUntold({ ...start, told: true }, NOW), 'told already');
   assert(!findUntold({ ...start, tried_at: ago(60_000) }, NOW), 'the run may still be posting it');
   assert(!findUntold({ ...start, tried_at: ago(4 * DAY) }, NOW), 'not for ever');
   assert(!findUntold({ ...start, skip: 'account closed' }, NOW));
   const { deps, log } = fake(start, () => clean);
   assertEquals((await readLatePaper(deps, D)).posted, true);
   await readLatePaper(deps, D);
   assertEquals([log.posts.length, log.reads, log.claims], [1, [], []]);
   const refused = fake(paper(), () => bets('OKBet'), { postFails: true });
   assertEquals((await readLatePaper(refused.deps, D)).posted, false);
   assertEquals([refused.log.told, refused.now()?.told], [[true, false], false], 'put back for the next sweep');
});

Deno.test('dry: reads, says it, changes nothing', async () => {
   const { deps, log } = fake(paper({ skip: 'turned down' }), () => bets('OKBet'));
   const out = await readLatePaper(deps, D, { dry: true });
   assertEquals([out.ok, out.checked, out.text?.includes('OKBet')], [true, 2, true]);
   assertEquals([log.claims, log.saves, log.done, log.told, log.posts, log.again], [[], [], [], [], [], 0]);
});

Deno.test('left alone: closed, turned down, sent back, not sent; and by hand the real answer', async () => {
   for (const skip of ['account closed', 'turned down', 'sent back', 'not sent yet']) {
      const { deps, log } = fake(paper({ skip }), () => clean);
      assertEquals((await readLatePaper(deps, D)).error, skip);
      assertEquals(await startOneLatePaper(deps, D), { started: false, error: skip });
      assertEquals([log.reads, log.claims, log.again], [[], [], 0]);
   }
   assertEquals((await readLatePaper(fake(null, () => clean).deps, D)).error, 'not found, or nothing to do');
   const ok = fake(paper(), () => clean);
   assertEquals([await startOneLatePaper(ok.deps, D), ok.log.again], [{ started: true }, 1]);
});

Deno.test('a file is only opened in its own folder', () => {
   assertEquals(paperBucket({ paper: 'income', folder: U }, `${U}/a.jpg`), 'income-docs');
   assertEquals(paperBucket({ paper: 'link', folder: 'tok-1' }, 'tok-1/wallet/a.jpg'), 'proof-requests');
   assertEquals(paperBucket({ paper: 'income', folder: U }, 'someone-else/a.jpg'), null);
   assertEquals(paperBucket({ paper: 'link', folder: 'tok-1' }, 'tok-1/../tok-2/a.jpg'), null);
   assertEquals(paperBucket({ paper: 'link', folder: '' }, '/a.jpg'), null);
});

Deno.test('a find changes no decision: the real wiring only calls its own functions', async () => {
   const calls: string[] = [];
   const row = paper({ photos: [pic(1)] });
   // Everything the run asks of the database, by name. Any other table or function is a failure here.
   const svc = {
      rpc: (fn: string, args: Record<string, unknown> = {}) => {
         calls.push(fn);
         const data = {
            late_photo_papers: [row],
            late_photo_claim: '2026-12-25T05:00:00.123456+00:00',
            late_photo_marks: 1,
            late_photo_done: true,
            late_photo_told: true,
            gemini_api_key: null
         }[fn];
         if (data === undefined) throw new Error(`not allowed: ${fn}`);
         if (fn === 'late_photo_done') assertEquals(args.p_stamp, '2026-12-25T05:00:00.123456+00:00', 'the stamp goes back as it came');
         return Promise.resolve({ data, error: null });
      }
   };
   const deps = latePaperDeps(svc as never);
   await deps.load(D);
   const stamp = await deps.claim(row, 1);
   await deps.save(row, { [row.photos[0].path!]: { ok: true, names: ['OKBet'] } });
   await deps.done(row, stamp!, false);
   assertEquals(await deps.told(row, true), true);
   assertEquals([...new Set(calls)].sort(), [
      'late_photo_claim',
      'late_photo_done',
      'late_photo_marks',
      'late_photo_papers',
      'late_photo_told'
   ]);
   // The file itself names no table, and none of the functions that turn people down or write to a paper.
   const code = (await Deno.readTextFile(new URL('./latePaperPhotos.ts', import.meta.url))).replace(/^\s*(\/\/|\/?\*).*$/gm, '');
   for (const no of [
      /\.from\('(?!')[a-z_]+'\)/,
      /rejectForGambling|checkProofBets|incomeDocGambling|proofBets/,
      /\.(update|insert|upsert|delete)\(/,
      /messenger|sendpulse|webpush|sendPush/i
   ])
      assert(!no.test(code), String(no));
});

Deno.test('the sweep: three papers at most, untold finds first, nothing started when dry', async () => {
   const p = (n: number, extra: Partial<LatePaper> = {}) =>
      paper({ paper_id: `0000000${n}-0000-4000-8000-000000000000`, sent_at: ago(n * DAY), ...extra });
   const untold = p(9, { photos: [pic(1, { ok: true, names: ['OKBet'] })], found: { names: ['OKBet'] }, tries: 1, tried_at: ago(HOUR) });
   const all = [p(1), p(2), p(3), p(4, { waiting: true }), untold];
   const now = latePapersNow(all, NOW);
   assertEquals([now.tell.map((x) => x.paper_id[7]), now.read.map((x) => x.paper_id[7])], [['9'], ['4', '1', '2', '3']]);
   const realFetch = globalThis.fetch;
   const sent: string[] = [];
   globalThis.fetch = ((_u: unknown, init?: RequestInit) => {
      sent.push(String(init?.body));
      return Promise.resolve(new Response('{}'));
   }) as typeof fetch;
   try {
      // No key = our AI is not up: only the post that did not go out is started.
      const svc = { rpc: (fn: string) => Promise.resolve({ data: fn === 'late_photo_papers' ? all : null, error: null }) };
      assertEquals(await startLatePaperPhotos(svc as never, { now: NOW, dry: true }), [
         'waiting for our AI: 4',
         'income 00000009: 0 photo(s)'
      ]);
      assertEquals(sent, []);
      await startLatePaperPhotos(svc as never, { now: NOW });
      assertEquals(sent, [JSON.stringify({ late_paper_photos: untold.paper_id })]);
      const broken = { rpc: () => Promise.resolve({ data: null, error: { message: 'no such function' } }) };
      assertEquals(await startLatePaperPhotos(broken as never, { now: NOW }), [], 'the database update is not there yet: nothing happens');
   } finally {
      globalThis.fetch = realFetch;
   }
});

Deno.test('a call with a bad id is refused, never passed on to the rest of kyc-cross-check', async () => {
   const code = await Deno.readTextFile(new URL('../kyc-cross-check/index.ts', import.meta.url));
   const at = code.indexOf('if (body.late_paper_photos !== undefined) {');
   assert(at > 0 && at < code.indexOf("const dailyReport = body.report === 'daily'"));
   const block = code.slice(at, code.indexOf('\n   }\n', at));
   assert(block.includes("typeof id !== 'string' || (id !== 'run' && !UUID_RE.test(id))) return jsonResponse({ error: 'bad id' }, 400)"));
   assert(/return jsonResponse\(await readLatePaper\([^\n]+\n?$/.test(block.trimEnd()), 'every way out answers');
});

Deno.test('sent again after the post: only a new name is posted, the old one is not said twice', async () => {
   const old = pic(1, { ok: true, names: ['Lucky Reels'] });
   const again = { photos: [old, pic(2)], found: { names: ['Lucky Reels'] }, told_names: ['Lucky Reels'] };
   const same = fake(paper(again), () => clean);
   const r = await readLatePaper(same.deps, D);
   assertEquals([r.ok, r.posted, same.log.posts.length], [true, false, 0]);
   const fresh = fake(paper(again), () => bets('Spin Hall'));
   assertEquals((await readLatePaper(fresh.deps, D)).posted, true);
   assert(fresh.log.posts[0].includes('Spin Hall') && !fresh.log.posts[0].includes('Lucky Reels'));
   // Only a PDF came with it: nothing to read, nothing to say, no place in the sweep.
   const told = paper({ photos: [old], found: { names: ['Lucky Reels'] }, told_names: ['Lucky Reels'], told: true, tried_at: ago(HOUR) });
   assertEquals(latePapersNow([told], NOW), { read: [], tell: [] });
});

// ── the amount (2026-12-27) ──────────────────────────────────────────────────────────────────────────────────
const spent = (...rows: Array<[string, number | null, string]>): PhotoCheck => ({
   ...bets(...new Set(rows.map(([n]) => n))),
   hits: rows.map(([name, amount, when]) => ({ name, line: `Payment to ${name}`, from: 'ai_read' as const, amount, dir: 'out', when }))
});

Deno.test('much more on the photos than the paper says: one post with both amounts, also without a new name', async () => {
   const known = ['🎰 Gambling in the history: 8 lines (Lucky Reels 8). PHP 1,200 out.'];
   const { deps, log } = fake(paper({ counted: 1200, known }), (path) =>
      path.endsWith('p1.jpg') ? spent(['Lucky Reels', 1500, 'Dec 3, 2026 9:10 PM'], ['Lucky Reels', 700, 'Dec 4, 2026 8:00 AM']) : spent(['Lucky Reels', 700, 'Dec 4, 2026 8:00 AM'], ['Lucky Reels', 2000, 'Dec 5, 2026 1:00 PM'])
   );
   assertEquals((await readLatePaper(deps, D)).posted, true);
   // The row that is on both screenshots counts once.
   assertEquals([log.bets.at(-1), log.posts.length], [[4200, 0], 1]);
   assert(log.posts[0].includes('₱4,200 went to betting on these photos. Our first read said ₱1,200. Most of it: Lucky Reels.'), log.posts[0]);
   assert(log.posts[0].includes('Nobody was turned down, held or messaged.'), log.posts[0]);
   assertEquals((await readLatePaper(deps, D)).error, 'nothing to do');
   assertEquals(log.posts.length, 1);
});

Deno.test('about the same amount as the paper says is no news', async () => {
   const { deps, log } = fake(paper({ counted: 1200, known: ['Lucky Reels 8'] }), (path) => (path.endsWith('p1.jpg') ? spent(['Lucky Reels', 1500, 'Dec 3, 2026 9:10 PM']) : clean));
   await readLatePaper(deps, D);
   assertEquals([log.bets, log.posts], [[[1500, 0]], []]);
});

Deno.test('some photos still not read: "or more"', () => {
   const bet = { php: 4200, open: 0, names: ['Lucky Reels'] };
   assert(latePaperText('Ana Reyes', { ...paper(), counted: 1200 }, { listed: [], ai: [] }, 1, bet)!.includes('₱4,200 or more went to betting on these photos. Our first read said ₱1,200.'));
   assert(latePaperText('Ana Reyes', paper(), { listed: ['Spin Hall'], ai: [] }, 0, bet)!.includes('₱4,200 went to betting on these photos. Found on our list: Spin Hall.'));
});

Deno.test('dry says both amounts and saves nothing', async () => {
   const { deps, log } = fake(paper({ counted: 1200 }), () => spent(['Lucky Reels', 3000, 'Dec 3, 2026 9:10 PM']));
   const out = await readLatePaper(deps, D, { dry: true });
   assertEquals([out.bet?.php, out.counted, log.bets, log.saves, log.posts], [3000, 1200, [], [], []]);
});

// deno test --no-check -A supabase/functions/_shared/statementPhotoRecheck.test.ts
// History photos nobody checked for betting are checked later, and that late check decides nothing. Made-up people only.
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
   bucketOf, findText, markAfter, newFinds, openPhotos, PER_CALL, photosForRun, RECHECK_MAX_TRIES,
   recheckDue, recheckOrder, recheckStatementPhotos, startOneRecheck
} =
   await import('./statementPhotoRecheck.ts');
type RecheckDeps = import('./statementPhotoRecheck.ts').RecheckDeps;
type RecheckRow = import('./statementPhotoRecheck.ts').RecheckRow;
type RecheckFile = import('./statementPhotoRecheck.ts').RecheckFile;

const U = '00000000-0000-4000-8000-000000000001';
const S = '00000000-0000-4000-8000-0000000000a1';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-25T05:00:00Z');
const photo = (n: number, extra: Partial<RecheckFile> = {}): RecheckFile => ({
   path: `${U}/statement-a1-${n}.jpg`,
   mime: 'image/jpeg',
   problem: null,
   from: '2026-11-06',
   to: '2026-11-11',
   ...extra
});
const row = (extra: Partial<RecheckRow> = {}): RecheckRow => ({
   id: S,
   user_id: U,
   status: 'complete',
   source_app: 'tonik',
   files: [photo(1), photo(2)],
   bet_names: [],
   created_at: new Date(NOW - 11 * DAY).toISOString(),
   submitted_at: new Date(NOW - 11 * DAY + 3 * HOUR).toISOString(),
   photo_check_tries: 0,
   photo_check_at: null,
   ...extra
});
const clean: PhotoCheck = { files: 1, ok: true, lines: 6, listed: [], ai: [], error: null };
const failed = (error: string): PhotoCheck => ({ files: 1, ok: false, lines: 0, listed: [], ai: [], error });

Deno.test('which photos still need the check', () => {
   const files = [
      photo(1),
      photo(2, { gambling: { ok: true } }),
      photo(3, { gambling: { ok: false } }),
      photo(4, { problem: 'wrong_doc' }),
      photo(5, { problem: 'old' }),
      { path: `${U}/statement-a1-6.pdf`, mime: 'application/pdf', gambling: { ok: false } }
   ];
   // Read ones, files that are not part of the history and PDFs are left out; an old photo still counts.
   assertEquals(
      openPhotos(files).map((f) => f.path.slice(-5)),
      ['1.jpg', '3.jpg', '5.jpg']
   );
   assertEquals(openPhotos(null), []);
});

Deno.test('when a history is due', () => {
   assert(recheckDue(row(), NOW), 'never tried, sent days ago');
   assert(!recheckDue(row({ files: [photo(1, { gambling: { ok: true } })] }), NOW), 'all read');
   assert(!recheckDue(row({ created_at: new Date(NOW - 61 * DAY).toISOString() }), NOW), 'too old');
   // Never one that is not sent, however old: the next upload would copy a late find into bet_names.
   for (const age of [HOUR, 5 * HOUR, 24 * DAY]) {
      const notSent = row({ status: 'open', created_at: new Date(NOW - age).toISOString(), submitted_at: null });
      assert(!recheckDue(notSent, NOW), 'not sent yet');
      assert(!recheckDue(notSent, NOW, { again: true }), 'not sent yet, asked by hand');
   }
   assert(
      !recheckDue(row({ created_at: new Date(NOW - 5 * HOUR).toISOString(), submitted_at: new Date(NOW - 600_000).toISOString() }), NOW),
      'sent a moment ago'
   );
   assert(
      !recheckDue(row({ photo_check_tries: RECHECK_MAX_TRIES, photo_check_at: new Date(NOW - 9 * DAY).toISOString() }), NOW),
      'out of tries'
   );
   // After one try that read nothing: two hours.
   const tried = (minutes: number) => row({ photo_check_tries: 1, photo_check_at: new Date(NOW - minutes * 60_000).toISOString() });
   assert(!recheckDue(tried(60), NOW));
   assert(recheckDue(tried(120), NOW));
   // A try given back still waits for the run in flight to be over…
   assert(!recheckDue(row({ photo_check_at: new Date(NOW - 5 * 60_000).toISOString() }), NOW));
   // …unless that run itself asks for the next photos.
   assert(recheckDue(row({ photo_check_at: new Date(NOW - 5 * 60_000).toISOString() }), NOW, { again: true }));
});

Deno.test('a mark after a late read keeps what an earlier read found', () => {
   assertEquals(markAfter(null, clean, true), { ok: true });
   assertEquals(markAfter(undefined, null, true), { ok: false });
   assertEquals(markAfter({ ok: false, names: ['BingoPlus'] }, clean, true), { ok: true, names: ['BingoPlus'] });
   assertEquals(
      markAfter({ ok: false, ai: ['Lucky Spin'] }, { ...clean, listed: [{ name: 'OKBet', count: 2 }], ai: ['Lucky Spin'] }, true),
      { ok: true, names: ['OKBet'], ai: ['Lucky Spin'] }
   );
   // The amount reader saw dated rows, the betting read saw no line at all: it did not really read the photo.
   assertEquals(markAfter(null, { ...clean, lines: 0 }, true), { ok: false });
   assertEquals(markAfter(null, { ...clean, lines: 0 }, false), { ok: true });
});

Deno.test('only what is new is a find', () => {
   const r = row({ bet_names: ['BingoPlus'], files: [photo(1, { gambling: { ok: false, ai: ['Lucky Spin'] } }), photo(2)] });
   const marks: Record<string, PhotoMark> = {
      [photo(1).path!]: { ok: true, names: ['bingoplus'], ai: ['Lucky Spin'] },
      [photo(2).path!]: { ok: true, names: ['OKBet'], ai: ['Jili'] }
   };
   assertEquals(newFinds(r, marks), { listed: ['OKBet'], ai: ['Jili'] });
   assertEquals(findText('Ana Reyes', r, { listed: [], ai: [] }), null);
   const text = findText('Ana Reyes', r, { listed: ['OKBet'], ai: ['Jili'] })!;
   assert(
      text.startsWith(
         '🎰 Late betting check: Ana Reyes\nTonik history photos, sent Dec 14. Found on our list: OKBet. Also our AI says it may be betting: Jili.'
      ),
      text
   );
   assert(text.endsWith('Nobody was turned down, held or messaged. Please look before you approve or fund.'));
});

Deno.test('where a file is kept', () => {
   assertEquals(bucketOf(`${U}/statement-a1-1.jpg`, U), 'income-docs');
   assertEquals(bucketOf('tok_en-1/intake-gcash-9.png', U), 'pre-screenings');
   assertEquals(bucketOf(`${U}/../x/statement-1.jpg`, U), null);
   assertEquals(bucketOf('someone-else/statement-1.jpg', U), null);
});

type Log = { claims: number[]; given: number[]; saved: Array<Record<string, PhotoMark>>; posts: string[]; again: number; reads: string[] };
const fake = (
   r: RecheckRow | null,
   read: (path: string) => PhotoCheck | null,
   o: { aiUp?: boolean; closed?: boolean; taken?: boolean } = {}
) => {
   const log: Log = { claims: [], given: [], saved: [], posts: [], again: 0, reads: [] };
   let at = NOW;
   const byName = new Map<string, string>();
   const deps: RecheckDeps = {
      now: () => at++,
      load: () => Promise.resolve(r),
      claim: (_row, tries) => {
         log.claims.push(tries);
         return Promise.resolve(!o.taken);
      },
      giveBack: (_id, tries) => {
         log.given.push(tries);
         return Promise.resolve();
      },
      closed: () => Promise.resolve(Boolean(o.closed)),
      names: () => Promise.resolve(['Ana Reyes']),
      download: (path) => Promise.resolve({ mime: 'image/jpeg', bytes: new TextEncoder().encode(path) as Uint8Array<ArrayBuffer> }),
      read: (file) => {
         const path = new TextDecoder().decode(file.bytes);
         byName.set(file.name, path);
         log.reads.push(path);
         return Promise.resolve(read(path));
      },
      save: (_id, marks) => {
         log.saved.push(marks);
         return Promise.resolve(Object.keys(marks).length);
      },
      aiUp: () => Promise.resolve(o.aiUp !== false),
      post: (text) => {
         log.posts.push(text);
         return Promise.resolve(true);
      },
      again: () => {
         log.again += 1;
      }
   };
   return { deps, log };
};

Deno.test('clean photos: marked read, nobody is told, nothing else is written', async () => {
   const { deps, log } = fake(row(), () => clean);
   const out = await recheckStatementPhotos(deps, S);
   assertEquals(
      { ok: out.ok, read: out.read, checked: out.checked, left: out.left, more: out.more },
      { ok: true, read: 2, checked: 2, left: 0, more: false }
   );
   assertEquals(log.saved, [{ [photo(1).path!]: { ok: true }, [photo(2).path!]: { ok: true } }]);
   assertEquals(log.posts, []);
   assertEquals(log.again, 0);
   // The try is counted before the read and given back after a run that read something.
   assertEquals([log.claims, log.given], [[1], [0]]);
});

Deno.test('a listed name found late: on the mark and one post, never a turn-down', async () => {
   const { deps, log } = fake(row(), (path) => (path.endsWith('2.jpg') ? { ...clean, listed: [{ name: 'OKBet', count: 3 }] } : clean));
   const out = await recheckStatementPhotos(deps, S);
   assertEquals(out.ok, true);
   assertEquals(log.saved[0][photo(2).path!], { ok: true, names: ['OKBet'] });
   assertEquals(log.posts.length, 1);
   assert(log.posts[0].includes('Found on our list: OKBet.'));
   // Only marks are handed over: no bet_names, no status, no hold.
   assertEquals(
      Object.values(log.saved[0])
         .flatMap((m) => Object.keys(m))
         .filter((k) => !['ok', 'names', 'ai'].includes(k)),
      []
   );
});

Deno.test('photos that will not read use up a try; our AI being down does not', async () => {
   const bad = fake(row(), () => failed('timeout'));
   const out = await recheckStatementPhotos(bad.deps, S);
   assertEquals({ ok: out.ok, checked: out.checked, left: out.left, why: out.why }, { ok: false, checked: 0, left: 2, why: 'timeout' });
   assertEquals([bad.log.claims, bad.log.given, bad.log.again, bad.log.posts.length], [[1], [], 0, 0]);
   assertEquals(Object.values(bad.log.saved[0]), [{ ok: false }, { ok: false }]);

   const down = fake(row(), () => failed('timeout'), { aiUp: false });
   await recheckStatementPhotos(down.deps, S);
   assertEquals([down.log.claims, down.log.given], [[1], [0]]);
   const refused = fake(row(), () => failed('gemini 429: busy'));
   await recheckStatementPhotos(refused.deps, S);
   assertEquals(refused.log.given, [], 'one photo Google refuses while our AI answers is a used try, or it is read for 60 days');
});

Deno.test('photos that never read stop after four tries and do not hold the queue', async () => {
   // Three newer histories whose photo is always refused, one older one that reads fine; sweeps every half hour.
   const rows = [1, 2, 3, 4].map((n) =>
      row({ id: `h${n}`, files: [photo(n)], submitted_at: null, created_at: new Date(NOW - n * DAY).toISOString() })
   );
   const runs: Record<string, number> = {};
   for (let sweep = 0; sweep < 100; sweep++) {
      const now = NOW + sweep * (HOUR / 2);
      for (const r of rows.filter((x) => recheckDue(x, now)).sort(recheckOrder).slice(0, 3)) {
         runs[r.id] = (runs[r.id] ?? 0) + 1;
         const { deps } = fake(r, () => (r.id === 'h4' ? clean : failed('gemini 500: INTERNAL')));
         deps.now = () => now;
         deps.claim = (_r, tries, stamp) => {
            r.photo_check_tries = tries;
            r.photo_check_at = stamp;
            return Promise.resolve(true);
         };
         deps.giveBack = (_id, tries) => {
            r.photo_check_tries = tries;
            return Promise.resolve();
         };
         deps.save = (_id, marks) => {
            r.files = (r.files ?? []).map((f) => ({ ...f, gambling: marks[f.path ?? ''] ?? f.gambling }));
            return Promise.resolve(1);
         };
         await recheckStatementPhotos(deps, r.id);
      }
   }
   assertEquals(runs, { h1: RECHECK_MAX_TRIES, h2: RECHECK_MAX_TRIES, h3: RECHECK_MAX_TRIES, h4: 1 });
});

Deno.test('an outage does not keep a history at the front of the queue', () => {
   const waited = row({ id: 'waited' });
   const back = row({ id: 'back', photo_check_at: new Date(NOW - HOUR).toISOString() });
   assertEquals([back, waited].sort(recheckOrder).map((r) => r.id), ['waited', 'back']);
});

Deno.test('failed photos start at another place on every try, so each one gets a turn', () => {
   for (const n of [4, 8, 12, 30]) {
      const files = Array.from({ length: n }, (_, i) => photo(i, { gambling: { ok: false } }));
      const reach = n > PER_CALL ? PER_CALL : 3;
      const seen = new Set([0, 1, 2, 3].flatMap((used) => photosForRun(files, used).slice(0, reach).map((f) => f.path)));
      assertEquals(seen.size, n, `${n} photos`);
   }
   const mixed = [photo(0, { gambling: { ok: false } }), photo(1)];
   assertEquals(photosForRun(mixed, 2)[0].path, photo(1).path, 'never tried first');
});

Deno.test('started by hand: the real answer', async () => {
   assertEquals(await startOneRecheck(fake(null, () => clean).deps, S), { started: false, error: 'not found' });
   assertEquals(await startOneRecheck(fake(row(), () => clean, { closed: true }).deps, S), { started: false, error: 'account closed' });
   assertEquals(await startOneRecheck(fake(row({ status: 'open' }), () => clean).deps, S), { started: false, error: 'not due' });
   const ok = fake(row(), () => clean);
   assertEquals([await startOneRecheck(ok.deps, S), ok.log.again], [{ started: true }, 1]);
});

Deno.test('more photos than one run takes: the next run is started, the untried ones go first', async () => {
   const files = [photo(0, { gambling: { ok: false } }), ...Array.from({ length: PER_CALL + 2 }, (_, i) => photo(i + 1))];
   const { deps, log } = fake(row({ files }), () => clean);
   const out = await recheckStatementPhotos(deps, S);
   assertEquals({ read: out.read, left: out.left, more: out.more }, { read: PER_CALL, left: 3, more: true });
   assertEquals(log.again, 1);
   assert(!log.reads.includes(photo(0).path!), 'the one that failed before waits for the untried ones');
});

Deno.test('dry, closed, taken, not due, nothing to do', async () => {
   const dry = fake(row(), () => ({ ...clean, ai: ['Jili'] }));
   const said = await recheckStatementPhotos(dry.deps, S, { dry: true });
   assertEquals([said.ok, said.checked, Boolean(said.text)], [true, 2, true]);
   assertEquals([dry.log.claims, dry.log.saved, dry.log.posts, dry.log.given], [[], [], [], []]);

   const closed = fake(row(), () => clean, { closed: true });
   assertEquals((await recheckStatementPhotos(closed.deps, S)).error, 'account closed');
   assertEquals(closed.log.reads, []);
   const taken = fake(row(), () => clean, { taken: true });
   assertEquals((await recheckStatementPhotos(taken.deps, S)).error, 'taken');
   assertEquals(taken.log.reads, []);
   const early = fake(row({ photo_check_tries: 1, photo_check_at: new Date(NOW - 60_000).toISOString() }), () => clean);
   assertEquals((await recheckStatementPhotos(early.deps, S)).error, 'not due');
   assertEquals(
      (await recheckStatementPhotos(fake(row({ files: [photo(1, { gambling: { ok: true } })] }), () => clean).deps, S)).error,
      'nothing to do'
   );
   assertEquals((await recheckStatementPhotos(fake(null, () => clean).deps, S)).error, 'not found');
});

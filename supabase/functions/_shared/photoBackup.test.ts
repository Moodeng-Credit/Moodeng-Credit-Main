// deno test --no-check -A supabase/functions/_shared/photoBackup.test.ts
// The backup reader for the photos of a 30-day money history (2026-12-17): when Gemini can't read one, DeepSeek's text
// reader does, and what it finds is only for the team to look at. Through the real reader and the real connections
// (statementDeps), with made-up people, a stubbed Gemini and a stubbed DeepSeek. Proof of income: incomeDocPhotos.test.ts.
import { assert, assertEquals } from 'https://deno.land/std@0.208.0/assert/mod.ts';

import { photoBackup } from './gamblingBackupRead.ts';
import type { Extracted, IncomeProofRead } from './incomeDocs.ts';
import { bettingView } from './photoGambling.ts';
import { statementCardText, statementGamblingNames } from './statementCard.ts';
import { checkPhotosForGambling, photoMark } from './statementGambling.ts';
import { readStatementFiles, type StatementDeps, statementDeps } from './statementRead.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });
const shot = (name: string) => ({ name, mime: 'image/png', bytes: new TextEncoder().encode(`PNG ${name}`) as Uint8Array<ArrayBuffer> });
const BET = 'Payment to BingoPlus 500.00';
const CLEAN = 'Payment to Test Grocery 80.00';

/** `ocr`: the words DeepSeek copies off a photo (null = it can't). `gemini`: its lines, or null when it is out of credit. */
const stub = async <T>(
   o: { gemini?: (body: string) => string[] | null; ocr?: (name: string) => string | null; key?: string | null; waitMs?: number },
   fn: (seen: { gemini: number; ocr: string[]; most: number }) => Promise<T>
) => {
   const seen = { gemini: 0, ocr: [] as string[], most: 0 };
   let now = 0;
   const real = globalThis.fetch;
   if (o.key === null) Deno.env.delete('DEEPSEEK_API_KEY');
   else Deno.env.set('DEEPSEEK_API_KEY', 'test-key');
   globalThis.fetch = (async (u: Any, i: Any) => {
      const url = String(u?.url ?? u);
      if (url.includes('generativelanguage')) {
         seen.gemini += 1;
         const lines = o.gemini?.(String(i?.body ?? '')) ?? null;
         if (!lines) return new Response('{"error":{"code":402}}', { status: 402 });
         return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: lines.map((text) => ({ text, betting: false, name: null })) }) }] } }] }));
      }
      if (url.includes('/tools/ocr')) {
         const name = (i.body.get('file') as File).name;
         seen.ocr.push(name);
         seen.most = Math.max(seen.most, ++now);
         await new Promise((r) => setTimeout(r, o.waitMs ?? 2));
         now -= 1;
         const text = o.ocr ? o.ocr(name) : CLEAN;
         return text === null ? new Response('bad photo', { status: 400 }) : new Response(JSON.stringify({ page_count: 1, pages: [{ text, finish_reason: 'stop' }] }));
      }
      return new Response('{}');
   }) as typeof fetch;
   try {
      return { out: await fn(seen), seen };
   } finally {
      globalThis.fetch = real;
      Deno.env.delete('DEEPSEEK_API_KEY');
   }
};

/** Only what the checks here ask of the database: the Gemini key and the settings. */
const svcWith = (settings: Record<string, string> = {}): Any => {
   const from = () => {
      let key: string | null = null;
      const rows = Object.entries(settings).map(([k, value]) => ({ key: k, value }));
      const b: Any = new Proxy({}, {
         get: (_t, p: string) => {
            if (p === 'then') return (ok: Any, bad: Any) => Promise.resolve({ data: rows, error: null }).then(ok, bad);
            if (p === 'maybeSingle') return () => Promise.resolve({ data: rows.find((r) => r.key === key) ?? null, error: null });
            if (p === 'eq') return (_c: string, v: string) => ((key = v), b);
            return () => b;
         }
      });
      return b;
   };
   return { from, rpc: () => Promise.resolve({ data: 'test-key', error: null }) };
};
const OPTS = { geminiKey: 'k', merchants: ['BingoPlus', 'casino'], feature: 'test' };

// ── One upload's photos ──────────────────────────────────────────────────────────────────────────────────────────
test('Gemini read them all: the backup reader is never asked, and nothing changes', async () => {
   const { out, seen } = await stub({ gemini: () => [CLEAN] }, async () => {
      const files = [shot('a.png')];
      const c = await checkPhotosForGambling({ ...OPTS, files });
      return [c, await photoBackup(svcWith(), 'statement')(c, { files, merchants: OPTS.merchants })];
   });
   assertEquals([out[1], seen.ocr], [out[0], []]);
   assertEquals([out[1]?.ok, out[1]?.unread], [true, undefined]);
});

test('only the photos Gemini could not read go to it, and its find stays out of the names that turn people down', async () => {
   const files = ['a.png', 'b.png', 'c.png'].map(shot);
   // One photo a read: a and b are read, c is not, also when it is asked again.
   const c = btoa('PNG c.png');
   const { out, seen } = await stub({ gemini: (b) => (b.includes(c) ? null : [CLEAN]), ocr: () => BET }, async () =>
      photoBackup(svcWith(), 'statement')(await checkPhotosForGambling({ ...OPTS, files }), { files, merchants: OPTS.merchants })
   );
   assertEquals(seen.ocr, ['c.png']);
   assertEquals([out?.ok, out?.listed, out?.ai, out?.backup], [false, [], [], { ok: true, names: ['BingoPlus'] }]);
   assertEquals(photoMark(out!, 5), { ok: false, ai: ['BingoPlus'] });
});

test('it can’t read them either, or only some: never "read"; a name it did see is kept', async () => {
   const files = ['a.png', 'b.png'].map(shot);
   const read = async (ocr: (n: string) => string | null) =>
      (await stub({ ocr }, async () => photoBackup(svcWith(), 'income')(await checkPhotosForGambling({ ...OPTS, files }), { files, merchants: OPTS.merchants }))).out;
   assertEquals((await read(() => null))?.backup, { ok: false, names: [] });
   const half = await read((n) => (n === 'a.png' ? BET : null));
   assertEquals(half?.backup, { ok: false, names: ['BingoPlus'] });
   assertEquals(photoMark((await read(() => CLEAN))!, 5), { ok: false });
});

test('switch off, no key, or no time left: as before, nothing is asked', async () => {
   const files = [shot('a.png')];
   for (const o of [{ settings: { gambling_backup_reader: 'off' } }, { key: null }, { ms: 5_000 }] as Array<{ settings?: Record<string, string>; key?: null; ms?: number }>) {
      const { out, seen } = await stub({ key: o.key, ocr: () => BET }, async () =>
         photoBackup(svcWith(o.settings), 'statement', { ms: o.ms })(await checkPhotosForGambling({ ...OPTS, files }), { files, merchants: OPTS.merchants })
      );
      assertEquals([out?.ok, out?.backup, seen.ocr], [false, undefined, []]);
   }
});

// ── A whole money history ────────────────────────────────────────────────────────────────────────────────────────
const UID = '00000000-0000-4000-8000-000000000001';
const SID = '00000000-0000-4000-8000-000000000002';
const row = (d: number) => ({ date: `2026-11-${String(d).padStart(2, '0')}`, amount: 300, description: 'Received from Test Employer', balance: null });
const READ = { readable: true, doc_type: 'gcash_history', holder_name: 'Ana Cruz', institution: 'GCash', period_start: '2026-11-01', period_end: '2026-11-30' } as Any as IncomeProofRead;
const DOC = { ...READ, transactions: Array.from({ length: 30 }, (_, i) => row(i + 1)) } as Any as Extracted;

/** The real photo step inside a made-up statement: only the storage, the amount reader and the save are stand-ins. */
const statement = async (n: number, svc: Any) => {
   const saved: Any[] = [];
   const deps = {
      ...statementDeps(svc, 'key'),
      today: () => '2026-11-30',
      loadStatement: () => Promise.resolve({ id: SID, user_id: UID, status: 'open', context: 'loan_request', pre_screening_id: null, source_app: null, files: [] }),
      download: (_b: string, path: string) => Promise.resolve({ mime: 'image/png', bytes: shot(path).bytes }),
      read: () => Promise.resolve({ read: READ, doc: DOC }),
      account: () => Promise.resolve({ names: ['Ana Cruz'], phones: [] }),
      minDays: () => Promise.resolve(28),
      scansOn: () => Promise.resolve(false),
      loadDraft: () => Promise.resolve([]),
      saveDraft: () => Promise.resolve(),
      saveRead: (_id: string, files: Any, summary: Any) => Promise.resolve(Boolean(saved.push({ files, summary })))
   } as Any as StatementDeps;
   const reply = await readStatementFiles(deps, UID, { statement_id: SID, paths: Array.from({ length: n }, (_, i) => `${UID}/statement-${i}.png`) });
   return { reply, ...saved[0] };
};

test('6 photos, Gemini out of credit, a listed name on one: the team is told, nobody is turned down, the borrower hears nothing', async () => {
   const { out, seen } = await stub({ ocr: (name) => (name === 'file-3' ? BET : CLEAN) }, () => statement(6, svcWith({ gambling_merchants: '["BingoPlus"]' })));
   // One photo at a time, although the six files are read side by side.
   assertEquals([seen.ocr.length, seen.most], [6, 1]);
   assertEquals(out.files.map((f: Any) => f.gambling), [{ ok: false }, { ok: false }, { ok: false, ai: ['BingoPlus'] }, { ok: false }, { ok: false }, { ok: false }]);
   // The list the automatic turn-down reads is empty.
   assertEquals([out.summary.bet_names, out.summary.bet_total_php, out.summary.bet_hold], [[], 0, false]);
   assertEquals(statementGamblingNames({ bet_names: out.summary.bet_names, holder_match: true }), []);
   assert(out.reply.ok && out.reply.problem === null && out.reply.coverage.complete);
   assert(!/gambl|bingo|backup/i.test(JSON.stringify(out.reply)));
   // What the team sees on the card.
   const saved = { ...out.summary, status: 'complete', context: 'loan_request', files: out.files };
   assertEquals([bettingView(saved).names, bettingView(saved).maybe, bettingView(saved).unchecked], [[], ['BingoPlus'], 6]);
   const card = statementCardText(saved as Any, { who: 'Ana' });
   assert(/🎰 May be betting, please look: BingoPlus/.test(card), card);
   assert(/couldn’t be checked/.test(card) && !/✅ Betting|✅ Nothing to worry/.test(card), card);
});

test('6 photos, Gemini out of credit, no listed name: still "couldn’t be checked", never ₱0', async () => {
   const { out } = await stub({ ocr: () => CLEAN }, () => statement(6, svcWith()));
   assertEquals(new Set(out.files.map((f: Any) => JSON.stringify(f.gambling))), new Set(['{"ok":false}']));
   const card = statementCardText({ ...out.summary, status: 'complete', context: 'loan_request', files: out.files } as Any, { who: 'Ana' });
   assert(/couldn’t be checked/.test(card) && !/✅ Betting/.test(card), card);
});

test('Gemini sees the same listed name itself: the existing rule, and the backup reader is not asked', async () => {
   const { out, seen } = await stub({ gemini: () => [BET], ocr: () => BET }, () => statement(1, svcWith({ gambling_merchants: '["BingoPlus"]' })));
   assertEquals([out.summary.bet_names, seen.ocr], [['BingoPlus'], []]);
});

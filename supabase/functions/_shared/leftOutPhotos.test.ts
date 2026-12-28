import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { GAMBLING_SEED } from './intakeInterviewSignals.ts';
import { LEFT_OUT_MAX_FILES, type LeftOut, leftOutFlag, leftOutOf, leftOutWords, mergeLeftOut, type StoredFile } from './leftOutPhotos.ts';
import { checkLeftOutPhotos } from './leftOutRead.ts';
import { gradeWarnings, listedGamblingNames, plainRedFlags } from './preScreeningAsk.ts';
import { preScreenCard } from './preScreenCard.ts';
import { makeStatementPdf } from './statementPdf.test-helper.ts';
import { regradedText } from './videoRetry.ts';

// Everyone and everything here is made up.
const T = 'tok';
const stored = (name: string, at: number, over: Partial<NonNullable<StoredFile['metadata']>> = {}): StoredFile => ({
   name,
   created_at: `2026-12-10T05:0${at}:00.000Z`,
   metadata: { size: 100, mimetype: 'image/jpeg', eTag: `"${name}"`, ...over }
});
const names = (r: { read: StoredFile[] }) => r.read.map((f) => f.name);

Deno.test('left out = sent on a history or pay card, and in neither the final send nor the 30-day step', () => {
   const folder = [
      stored('intake-gcash-old.jpg', 1),
      stored('intake-gcash-sent.jpg', 2),
      stored('intake-gcash-step.jpg', 3),
      stored('intake-proof-old.png', 4),
      stored('intake-extra-help.jpg', 5),
      stored('intake-bill-meralco.jpg', 6),
      stored('intro.mp4', 7)
   ];
   const r = leftOutOf(folder, T, new Set([`${T}/intake-gcash-sent.jpg`, `${T}/intake-gcash-step.jpg`]));
   assertEquals(names(r), ['intake-extra-help.jpg', 'intake-proof-old.png', 'intake-gcash-old.jpg']);
   assertEquals(r.unread, 0);
});

Deno.test('the same picture sent twice is not a left-out one', () => {
   const same = { eTag: '"same"', size: 5 };
   const folder = [stored('intake-gcash-a.jpg', 1, same), stored('intake-gcash-b.jpg', 2, same), stored('intake-gcash-c.jpg', 3), stored('intake-gcash-d.jpg', 4, { eTag: '"intake-gcash-c.jpg"' })];
   assertEquals(names(leftOutOf(folder, T, new Set([`${T}/intake-gcash-b.jpg`]))), ['intake-gcash-d.jpg']);
});

Deno.test('the copy we save of a PDF we opened is not something they left out; the PDF itself is', () => {
   const folder = [stored('intake-gcash-a.pdf', 1), stored('intake-gcash-a.open.pdf', 2), stored('intake-proof-b.PDF', 3), stored('intake-proof-b.open.pdf', 4), stored('intake-gcash-c.open.pdf', 5)];
   assertEquals(names(leftOutOf(folder, T, new Set())), ['intake-gcash-c.open.pdf', 'intake-proof-b.PDF', 'intake-gcash-a.pdf']);
   assertEquals(names(leftOutOf(folder, T, new Set([`${T}/intake-gcash-a.pdf`, `${T}/intake-gcash-c.open.pdf`]))), ['intake-proof-b.PDF']);
});

Deno.test('too many or too big: the newest are read, the rest is counted as unread', () => {
   const many = Array.from({ length: LEFT_OUT_MAX_FILES + 3 }, (_, i) => ({ ...stored(`intake-gcash-${i}.jpg`, 0), created_at: new Date(1e12 + i * 1000).toISOString() }));
   const r = leftOutOf(many, T, new Set());
   assertEquals([r.read.length, r.unread, r.read[0].name], [LEFT_OUT_MAX_FILES, 3, `intake-gcash-${LEFT_OUT_MAX_FILES + 2}.jpg`]);
   const big = leftOutOf([stored('intake-gcash-a.jpg', 1), stored('intake-gcash-b.jpg', 2, { size: 50 * 1024 * 1024 })], T, new Set());
   assertEquals([names(big), big.unread], [['intake-gcash-a.jpg'], 1]);
});

// ── Reading them ───────────────────────────────────────────────────────────────────────────────────────────────
type Folder = Record<string, string | Uint8Array<ArrayBuffer> | null>;
/** Storage and the statements table stubbed. A file's text is what Gemini "copies" off it; null = the download fails. */
const svcWith = (folder: Folder, over: { stepFiles?: string[]; listError?: boolean; stepError?: boolean } = {}) =>
   ({
      storage: {
         from: (bucket: string) => ({
            list: (prefix: string) => {
               assertEquals([bucket, prefix], ['pre-screenings', T]);
               return Promise.resolve(over.listError ? { data: null, error: { message: 'down' } } : { data: Object.keys(folder).map((n, i) => stored(n, i)), error: null });
            },
            download: (path: string) => {
               const text = folder[path.slice(T.length + 1)];
               return Promise.resolve(text == null ? { data: null, error: { message: 'gone' } } : { data: new Blob([text], { type: path.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg' }), error: null });
            }
         })
      },
      from: (table: string) => ({
         select: () => ({
            eq: (col: string, id: string) => {
               assertEquals([table, col, id], ['borrower_statements', 'pre_screening_id', 'ps1']);
               return Promise.resolve(over.stepError ? { data: null, error: { message: 'down' } } : { data: [{ files: (over.stepFiles ?? []).map((path) => ({ path })) }], error: null });
            }
         })
      })
   }) as unknown as SupabaseClient;

/** Gemini stubbed: gives back the lines written in the picture it was sent. `name|line` = it calls that line betting. */
const withGemini = async <T>(run: () => Promise<T>, status = 200): Promise<{ out: T; reads: number }> => {
   const real = globalThis.fetch;
   let reads = 0;
   globalThis.fetch = ((_: unknown, init: RequestInit) => {
      reads++;
      const body = JSON.parse(String(init.body)) as { contents: Array<{ parts: Array<{ inlineData?: { data: string }; inline_data?: { data: string } }> }> };
      const data = body.contents.flatMap((c) => c.parts).map((p) => p.inlineData?.data ?? p.inline_data?.data).filter((d): d is string => !!d);
      const lines = data.flatMap((d) => atob(d).split('\n')).map((l) => {
         const [name, text] = l.includes('|') ? l.split('|') : [null, l];
         return { text, betting: !!name, name };
      });
      return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines }) }] } }] }), { status }));
   }) as typeof fetch;
   try {
      return { out: await run(), reads };
   } finally {
      globalThis.fetch = real;
   }
};
const check = (svc: SupabaseClient, over: Partial<Parameters<typeof checkLeftOutPhotos>[1]> = {}) =>
   checkLeftOutPhotos(svc, { id: 'ps1', token: T, sent: [], geminiKey: 'k', merchants: GAMBLING_SEED, ownNames: ['Test Person'], ...over });

Deno.test('a photo they swapped for a clean one is read, and the one they sent is not read again', async () => {
   const svc = svcWith({ 'intake-gcash-first.jpg': 'ArionPlay|Payment to ArionPlay 100.00\nPayment to Test Grocery 80.00', 'intake-gcash-clean.jpg': 'Payment to Test Grocery 80.00' });
   const { out, reads } = await withGemini(() => check(svc, { sent: [`${T}/intake-gcash-clean.jpg`] }));
   assertEquals(reads, 1);
   assertEquals(out, { files: [{ path: `${T}/intake-gcash-first.jpg`, ok: true, names: ['ArionPlay'] }], unread: 0 });
});

Deno.test('a name only the AI calls betting is kept apart; a clean photo says nothing', async () => {
   const svc = svcWith({ 'intake-gcash-a.jpg': 'Test Lucky Site|Payment to Test Lucky Site 20.00', 'intake-proof-b.jpg': 'Salary 9000.00' });
   const { out } = await withGemini(() => check(svc));
   assertEquals(
      [...(out?.files ?? [])].sort((a, b) => a.path.localeCompare(b.path)),
      [{ path: `${T}/intake-gcash-a.jpg`, ok: true, ai: ['Test Lucky Site'] }, { path: `${T}/intake-proof-b.jpg`, ok: true }]
   );
});

Deno.test('nothing left out = no read, nothing saved; 30-day step photos are already checked there', async () => {
   const { out, reads } = await withGemini(() => check(svcWith({ 'intake-gcash-s.jpg': 'ArionPlay|Payment to ArionPlay 1.00' }, { stepFiles: [`${T}/intake-gcash-s.jpg`] })));
   assertEquals([out, reads], [null, 0]);
   assertEquals(await check(svcWith({}), { token: null }), null);
});

Deno.test('a read that fails is "not checked", never clean: AI down, no key, file will not open, folder will not open', async () => {
   const one = { 'intake-gcash-a.jpg': 'Payment to Test Grocery 80.00' };
   const down = (await withGemini(() => check(svcWith(one)), 402)).out;
   const noKey = await check(svcWith(one), { geminiKey: null });
   const gone = await check(svcWith({ 'intake-gcash-a.jpg': null }));
   for (const r of [down, noKey, gone]) {
      assertEquals(r?.files, [{ path: `${T}/intake-gcash-a.jpg`, ok: false }]);
      assert(leftOutFlag(r)?.includes('couldn’t be checked for gambling'));
   }
   for (const over of [{ listError: true }, { stepError: true }]) {
      const r = await check(svcWith(one, over));
      assertEquals(r, { files: [], unread: 0, no_list: true });
      // Nobody knows whether there is a photo, so it does not say there is one.
      assertEquals(leftOutFlag(r), '🎰 Couldn’t check whether they left out a photo they sent during sign-up');
   }
});

Deno.test('a PDF with a password says nothing: they were asked for another copy then', async () => {
   const locked = '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<</Encrypt 5 0 R/Root 1 0 R>>\n%%EOF';
   const { out, reads } = await withGemini(() => check(svcWith({ 'intake-gcash-a.pdf': locked })));
   assertEquals([out, reads], [{ files: [{ path: `${T}/intake-gcash-a.pdf`, ok: false, locked: true }], unread: 0 }, 0]);
   assertEquals(leftOutFlag(out), null);
   // Opened since: read now, and what is in it counts.
   const copy = makeStatementPdf(['Transaction History of Test Person', '2026-12-01 Payment to Test Grocery 80.00', '2026-12-01 Payment to BingoPlus 2,000.00']);
   const later = await check(svcWith({ 'intake-gcash-a.pdf': locked, 'intake-gcash-a.open.pdf': copy }), { before: out });
   assertEquals(later, { files: [{ path: `${T}/intake-gcash-a.pdf`, ok: true, names: ['BingoPlus'] }], unread: 0 });
});

Deno.test('graded again: a file read in full is not paid for twice, a failed one is tried again, a find never disappears', async () => {
   const p = (n: string) => `${T}/${n}`;
   const before: LeftOut = { files: [{ path: p('intake-gcash-done.jpg'), ok: true, names: ['BingoPlus'] }, { path: p('intake-gcash-failed.jpg'), ok: false }, { path: p('intake-gcash-deleted.jpg'), ok: true, names: ['ArionPlay'] }], unread: 0 };
   const svc = svcWith({ 'intake-gcash-done.jpg': 'x', 'intake-gcash-failed.jpg': 'Payment to Test Grocery 80.00' });
   const { out, reads } = await withGemini(() => check(svc, { before }));
   assertEquals(reads, 1);
   assertEquals(new Map(out?.files.map((f) => [f.path, f])), new Map(before.files.map((f) => [f.path, { ...f, ok: true }])));
   // The folder cannot be opened now: what was known stays.
   assertEquals(await check(svcWith({}, { listError: true }), { before }), before);
   assertEquals(mergeLeftOut({ path: 'a', ok: false }, { path: 'a', ok: false, names: ['BingoPlus'], ai: ['X'] }), { path: 'a', ok: false, names: ['BingoPlus'], ai: ['X'] });
   assertEquals(mergeLeftOut({ path: 'a', ok: true, names: ['X'] }, { path: 'a', ok: false, ai: ['X'] }), { path: 'a', ok: true, names: ['X'] });
});

// ── What it does ───────────────────────────────────────────────────────────────────────────────────────────────
const found: LeftOut = { files: [{ path: 'a', ok: true, names: ['BingoPlus'] }, { path: 'b', ok: false }], unread: 0 };
const flag = '🎰 Gambling on a photo they sent during sign-up and then left out: BingoPlus. Open it in their files and decide';

Deno.test('the words: found, only the AI says so, not checked, nothing', () => {
   assertEquals(leftOutFlag(found), flag);
   assertEquals(leftOutWords({ files: [{ path: 'a', ok: true, ai: ['Test Lucky Site'] }], unread: 0 }), 'May be betting on a photo they sent during sign-up and then left out: Test Lucky Site. Open it in their files and look');
   assertEquals(leftOutWords({ files: [{ path: 'a', ok: false }], unread: 2 }), '3 photos they sent during sign-up and then left out couldn’t be checked for gambling');
   for (const x of [null, undefined, { files: [], unread: 0 }, { files: [{ path: 'a', ok: true }], unread: 0 }]) assertEquals(leftOutFlag(x), null);
});

Deno.test('it stops the automatic ✅, is never a question to the borrower, and never turns anyone down by itself', () => {
   const grade = { answers: [], flags: [flag, 'says ₱20,000, document shows ₱5,000'], left_out_photos: found };
   assert(plainRedFlags(grade as never).includes(flag));
   assertEquals(plainRedFlags({ answers: [] } as never).filter((f) => f.startsWith('🎰')), []);
   assertEquals(gradeWarnings(grade), ['says ₱20,000, document shows ₱5,000']);
   // The automatic turn-down reads grade.gambling only (gamblingNotFit): a left-out photo is not in it.
   assertEquals(listedGamblingNames((grade as { gambling?: null }).gambling, GAMBLING_SEED), []);
});

Deno.test('the team card and the "graded again" post say it', () => {
   const card = preScreenCard({
      row: { name: 'Ana Reyes', grade: { overall: 85, graded_by: 'gemini-x', flags: [flag], left_out_photos: found } },
      url: 'https://x.test',
      account: null
   } as unknown as Parameters<typeof preScreenCard>[0]);
   assertEquals(card.checks.filter((c) => /gambling/i.test(c)), [flag.slice(3)]);
   assertEquals(card.aiNotes ?? [], []);
   assert(regradedText('Ana', 60, { score: 85, grade: { answers: [], left_out_photos: found } }).includes(flag));
});

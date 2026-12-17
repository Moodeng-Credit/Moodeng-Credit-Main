// What the backup reader may and may never do. Pure: every grade here is made up.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   type BackupBits,
   backupCovers,
   type BackupMark,
   backupNames,
   backupParts,
   backupText,
   backupWords,
   mergeBackup
} from './gamblingBackup.ts';
import { photosIn, runBackup, textLines } from './gamblingBackupRead.ts';
import { GAMBLING_SEED } from './intakeInterviewSignals.ts';
import { preScreenCard, type PreScreenCardInput } from './preScreenCard.ts';
import { gradeWarnings, listedGamblingNames, plainRedFlags } from './preScreeningAsk.ts';
import { gamblingLines, type StatementGambling } from './statementGambling.ts';

const checked = { pdfs: 0, images: 0, lines: 0, skipped: 0 };
const unread: StatementGambling = { count: 0, names: [], lines: [], checked, error: '2 of 2 screenshot(s) not read: gemini 402' };
const clean: StatementGambling = { count: 0, names: [], lines: [], checked: { ...checked, images: 2, lines: 20 } };
const NOW = '2026-12-17T06:00:00.000Z';
const linesOf = (g: BackupBits) =>
   Object.values(gamblingLines(g as Parameters<typeof gamblingLines>[0])).filter((x): x is string => Boolean(x));

Deno.test(
   'whatever it saw, in every mix: the automatic ✅ is held while Gemini has not read it, and nobody can be turned down by it',
   () => {
      const marks: Array<BackupMark | undefined> = [
         undefined,
         { ok: false, tries: 1 },
         { ok: true, tries: 1 },
         { ok: false, names: ['BingoPlus'], tries: 1 },
         { ok: true, names: ['BingoPlus'], tries: 1 }
      ];
      for (const h of marks)
         for (const l of marks)
            for (const p of marks)
               for (const open of [1, 2, 3, 4, 5, 6, 7]) {
                  const g = {
                     gambling: open & 1 ? unread : clean,
                     left_out_photos: { files: [{ path: 'left', ok: !(open & 2) }], unread: 0 },
                     late_papers: { files: [{ path: 'late', ok: !(open & 4) }], scored: ['late'] },
                     gambling_backup: {
                        at: NOW,
                        ...(h ? { history: h } : {}),
                        files: { ...(l ? { left: l } : {}), ...(p ? { late: p } : {}) }
                     }
                  };
                  const said = JSON.stringify(g);
                  assert(linesOf(g).length > 0, said);
                  assert(
                     plainRedFlags(g as never).some((f) => f.startsWith('🎰')),
                     said
                  );
                  assertEquals(listedGamblingNames(g.gambling, GAMBLING_SEED), [], said);
                  // Only Gemini's own find may read as one: the admin scorecard gives that line a 0.
                  assertEquals(
                     linesOf(g).some((f) => /gambling in their statement/i.test(f)),
                     false,
                     said
                  );
                  // "Couldn’t" is said for as long as something is unread by both.
                  if (!backupCovers(g))
                     assert(
                        linesOf(g).some((f) => /couldn’t/.test(f)),
                        said
                     );
                  // Not a question to the borrower.
                  const flags = linesOf(g);
                  assertEquals(
                     gradeWarnings({ ...g, flags } as never).some((f) => /backup reader/.test(f)),
                     false,
                     said
                  );
               }
   }
);

Deno.test('no backup reader on the grade: every line is what it was', () => {
   assertEquals(linesOf({ gambling: unread }), ['🎰 Gambling check couldn’t read every screenshot: look at the history yourself']);
   assertEquals(linesOf({ gambling: clean }), []);
   assertEquals(linesOf({ gambling: { count: 2, names: [{ name: 'BingoPlus' }], error: null } as StatementGambling }), [
      '🎰 Gambling in their statement: BingoPlus (2 lines)'
   ]);
   assertEquals([linesOf({}), gamblingLines(null).history, backupWords(null), backupParts(null)], [[], null, null, []]);
});

Deno.test('what a scan or a locked PDF leaves open is still said after the photos were read', () => {
   const b = { at: NOW, history: { ok: true, tries: 1 } };
   const scan = linesOf({ gambling: { ...unread, checked: { ...checked, unread_scans: 1 } } as StatementGambling, gambling_backup: b });
   assertEquals(scan.length, 2);
   assertStringIncludes(scan[0], 'A scanned PDF couldn’t be fully checked');
   assertStringIncludes(
      linesOf({ gambling: { ...unread, checked: { ...checked, skipped: 1 } } as StatementGambling, gambling_backup: b })[0],
      'A locked PDF'
   );
   // Their folder could not be opened: nobody knows what is in it, so it is not "all read".
   assertEquals(backupCovers({ gambling: unread, left_out_photos: { files: [], unread: 0, no_list: true }, gambling_backup: b }), false);
});

Deno.test('what was found stays found; three tries; a find ends it', () => {
   const one = mergeBackup(null, { history: { ok: false, names: ['OKBet'] }, 'a.jpg': { ok: false, names: [] } }, NOW);
   assertEquals(one, { at: NOW, history: { ok: false, names: ['OKBet'], tries: 1 }, files: { 'a.jpg': { ok: false, tries: 1 } } });
   const two = mergeBackup(one, { history: { ok: true, names: [] }, 'a.jpg': { ok: false, names: [] } }, NOW);
   assertEquals([two.history, two.files], [{ ok: true, names: ['OKBet'], tries: 2 }, { 'a.jpg': { ok: false, tries: 2 } }]);
   const g = (b: BackupBits['gambling_backup']): BackupBits => ({
      gambling: unread,
      late_papers: { files: [{ path: 'a.jpg', ok: false }], scored: [] },
      gambling_backup: b
   });
   assertEquals(
      [backupParts(g(null)), backupParts(g(one)), backupParts(g(mergeBackup(two, { 'a.jpg': { ok: false, names: [] } }, NOW)))],
      [['history', 'a.jpg'], ['a.jpg'], []]
   );
   // Gemini knows it already (also as "only the AI calls it betting"): said once.
   assertEquals(backupNames({ ...g(one), late_papers: { files: [{ path: 'a.jpg', ok: true, ai: ['OK Bet'] }], scored: [] } }), []);
   // A read that found something first, then everything: no second post about it.
   assertEquals(backupText('Test', g(one), g(two)), null);
});

Deno.test('the team card: a find is something to look at, not a red line; read and nothing seen is not "not checked"', () => {
   const card = (grade: Record<string, unknown>) =>
      preScreenCard({
         row: { name: 'Test Person', grade: { overall: 80, graded_by: 'gemini-test', flags: linesOf(grade as BackupBits), ...grade } },
         url: 'https://example.test',
         buttons: []
      } as unknown as PreScreenCardInput);
   const found = card({ gambling: unread, gambling_backup: { at: NOW, history: { ok: true, names: ['BingoPlus'], tries: 1 } } });
   assertEquals([found.tone, found.checks?.[0]], ['check', 'Our backup reader saw BingoPlus on their photos. Open the photos and look']);
   const none = card({ gambling: unread, gambling_backup: { at: NOW, history: { ok: true, tries: 1 } } });
   assertStringIncludes(none.checks?.[0] ?? '', 'saw no name from our betting list');
   assertEquals(JSON.stringify(none.facts).includes('check for gambling'), false);
   assertStringIncludes(JSON.stringify(card({ gambling: unread }).facts), 'check for gambling');
   assertStringIncludes(
      JSON.stringify(card({ gambling: unread, gambling_backup: { at: NOW, history: { ok: false, tries: 3 } } }).facts),
      'check for gambling'
   );
});

const shot = (name: string) => ({ name, mime: 'image/jpeg', bytes: new TextEncoder().encode(name) as Uint8Array });
const reader = (ms: number, log: string[]) =>
   (async (_u: unknown, init: RequestInit) => {
      const f = (init.body as FormData).get('file') as File;
      log.push(f.name);
      await new Promise((ok, no) => {
         const t = setTimeout(ok, ms);
         init.signal?.addEventListener('abort', () => (clearTimeout(t), no(new Error('aborted'))));
      });
      return new Response(JSON.stringify({ page_count: 1, pages: [{ text: `Payment to ${f.name}`, finish_reason: 'stop' }] }));
   }) as unknown as typeof fetch;

Deno.test('out of time: what was not reached is not read, never clean, and a part that was not started uses up no try', async () => {
   const log: string[] = [];
   const o = { key: 'k', merchants: GAMBLING_SEED, ownNames: [], fetchImpl: reader(0, log), calls: { backoffMs: [0, 0] } };
   const none = await runBackup([{ part: 'history', load: () => Promise.resolve({ photos: [shot('a')], more: false }) }], {
      ...o,
      deadline: Date.now() + 5_000
   });
   assertEquals([none.parts, log], [{}, []]);
   // The time runs out between two photos (the second read would have under 10 s).
   const slow = await runBackup(
      [
         { part: 'history', load: () => Promise.resolve({ photos: [shot('BingoPlus'), shot('b')], more: false }) },
         { part: 'late.jpg', load: () => Promise.resolve({ photos: [shot('c')], more: false }) }
      ],
      { ...o, fetchImpl: reader(60, log), deadline: Date.now() + 12_040, calls: { minTryMs: 12_000 } }
   );
   assertEquals([slow.parts, log, slow.read, slow.photos], [{ history: { ok: false, names: ['BingoPlus'] } }, ['BingoPlus'], 1, 2]);
   // A file that will not download, one without a photo in it, and a scan with more pages than we read: not read.
   const bad = await runBackup(
      [
         { part: 'x', load: () => Promise.reject(new Error('download failed')) },
         { part: 'y', load: () => Promise.resolve({ photos: [], more: false }) },
         { part: 'z', load: () => Promise.resolve({ photos: [shot('p1')], more: true }) },
         { part: 'ok', load: () => Promise.resolve({ photos: [shot('p2')], more: false }) }
      ],
      { ...o, deadline: Date.now() + 60_000 }
   );
   assertEquals(
      Object.values(bad.parts).map((p) => p.ok),
      [false, false, false, true]
   );
   assertEquals(
      (await photosIn([shot('a.jpg'), { name: 'b.pdf', mime: 'application/pdf', bytes: new Uint8Array([1, 2]) }])).photos.map(
         (f) => f.name
      ),
      ['a.jpg']
   );
   assertEquals(textLines('PaidOKBet<br>next'), ['Paid OKBet', 'next']);
});

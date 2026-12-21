// Fake answers only: no reader is called, the key below is a made-up string, and every name is invented.
import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { textLines } from './gamblingBackupRead.ts';
import { gamblingBenchText, textBenchOne, textBenchScore } from './gamblingBenchText.ts';

const MERCHANTS = ['GameZone', 'BingoPlus', 'Casino'];
const shot = (name: string) => ({ name, mime: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]) });
const page =
   (text: string, finish = 'stop') =>
   () =>
      new Response(JSON.stringify({ page_count: 1, pages: [{ text, finish_reason: finish }] }));
const one = (gambling: boolean, files: ReturnType<typeof shot>[], answers: Array<() => Response>, ownNames: string[] = []) => {
   let i = 0;
   const fetchImpl = (() => Promise.resolve(answers[i++]())) as unknown as typeof fetch;
   return textBenchOne({ id: 'aaaaaaaa-1', gambling }, files, {
      key: 'ds-test',
      purpose: 'rich_layout_recognition',
      merchants: MERCHANTS,
      ownNames,
      fetchImpl,
      calls: { backoffMs: [0, 0] }
   });
};
const table = (n: number, last: string) =>
   `GCash\n\n<table>${Array.from({ length: n }, (_, i) => `<tr><td>2026-11-01 0${i % 10}:18 AM</td><td>Payment to Test Grocery</td><td>7472487163264</td><td>1,911.66</td></tr>`).join('')}<tr><td>2026-11-02</td><td>${last}</td><td>100.00</td></tr></table>`;

Deno.test('a table on one line becomes one line per row', () => {
   assertEquals(
      textLines(
         'GCash\n\n<table><tr><td>Nov 1</td><td>Payment to A &amp; B</td></tr><tr><td>Nov 2</td><td>GameZone</td></tr></table>\n| Nov 3 | 5.00 |'
      ),
      ['GCash', 'Nov 1 Payment to A & B', 'Nov 2 Game Zone', '| Nov 3 | 5.00 |']
   );
});

Deno.test('a betting name in the last row of a long table is found', async () => {
   const r = await one(true, [shot('a.jpg')], [page(table(60, 'Payment to GAMEZONE'))]);
   assertEquals([r.found, r.names, r.ok, r.read, r.files, r.usd, r.error], [1, ['GameZone ×1'], true, 1, 1, 0.000225, null]);
   assertStringIncludes(r.hits[0], 'GAMEZONE');
});

Deno.test('words run together are split, and the layout marks are dropped', async () => {
   assertEquals(textLines('table [[27,374,998,667]] Date\n2 Sep 202610:56 PM PurchasedOKBET -50.00'), [
      'Date',
      '2 Sep 202610:56 PM Purchased OKBET -50.00'
   ]);
   const r = await one(true, [shot('a.jpg')], [page('PurchasedGameZone 50.00')]);
   assertEquals([r.names, r.ok], [['GameZone ×1'], true]);
});

Deno.test('a broken read is tried once in the other mode', async () => {
   const ok = await one(false, [shot('a.jpg')], [page('- - -', 'length'), page('Payment to Test Grocery 80.00')]);
   assertEquals([ok.ok, ok.read, ok.again, ok.lines, ok.usd], [true, 1, 1, 1, 0.00045]);
   // Both broke, but the first one did show a betting line.
   const hit = await one(true, [shot('a.jpg')], [page('GameZone 80.00', 'length'), page('')]);
   assertEquals([hit.ok, hit.read, hit.found, hit.error], [true, 0, 1, 'the text was cut off, then no text came back']);
});

Deno.test('clean and read = ok; found on a clean person = a false alarm', async () => {
   assertEquals((await one(false, [shot('a.jpg')], [page(table(3, 'Payment to Test Pharmacy'))])).ok, true);
   assertEquals((await one(false, [shot('a.jpg')], [page('BingoPlus\n-100.00')])).ok, false);
   // Their own surname is not a casino.
   assertEquals((await one(false, [shot('a.jpg')], [page('LARA TEST CASINO')], ['Lara Test Casino'])).ok, true);
});

Deno.test('a photo that was not read, came back empty or was cut off is never "clean"', async () => {
   for (const bad of [() => new Response('no', { status: 400 }), page(''), page('Payment to Test Grocery', 'length')]) {
      const r = await one(false, [shot('a.jpg'), shot('b.jpg')], [page('Payment to Test Grocery 80.00'), bad, bad]);
      assertEquals([r.ok, r.files, r.read], [null, 2, 1]);
   }
   // Found in the photo that was read: that still counts.
   assertEquals((await one(true, [shot('a.jpg'), shot('b.jpg')], [page('GameZone 80.00'), page(''), page('')])).ok, true);
   assertEquals((await one(false, [], [])).ok, null);
});

Deno.test('a missed gambler comes back with what was read, long numbers cut', async () => {
   const r = await one(true, [shot('a.jpg')], [page('GameZ0ne 100.00\nRef 7472487163264')]);
   assertEquals([r.ok, r.seen], [false, ['Game Z0ne 100.00', 'Ref #']]);
   assertEquals((await one(false, [shot('a.jpg')], [page('GameZ0ne 100.00')])).seen, undefined);
});

Deno.test('the score leaves out people whose files were not read', () => {
   const r = (id: string, expected: boolean, found: number, ok: boolean | null) => ({ id, expected, found, ok });
   assertEquals(
      textBenchScore([
         r('aaaaaaaa-1', true, 3, true),
         r('bbbbbbbb-1', true, 0, false),
         r('cccccccc-1', false, 0, null),
         r('dddddddd-1', false, 2, false)
      ]),
      {
         caught: '1/2',
         false_alarms: '1/1',
         missed: ['bbbbbbbb'],
         wrongly_flagged: ['dddddddd'],
         not_read: ['cccccccc']
      }
   );
});

Deno.test('an unknown reader or no key: nothing is read', async () => {
   const svc = null as unknown as Parameters<typeof gamblingBenchText>[0];
   assertStringIncludes(((await gamblingBenchText(svc, 'ds-test', 'toString')) as { error: string }).error, 'reader must be');
   assertEquals(await gamblingBenchText(svc, undefined, 'deepseek_ocr'), { error: 'DeepSeek key not set on the server' });
});

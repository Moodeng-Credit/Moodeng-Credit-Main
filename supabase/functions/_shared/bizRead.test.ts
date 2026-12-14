import { assert, assertEquals } from 'jsr:@std/assert@1';

import {
   BIZ_STOCK_PHOTOS,
   BIZ_VIDEO_KIND_MAX,
   BIZ_VIDEO_SYSTEM,
   BIZ_VIDEO_WHAT_MAX,
   bizEvidenceValue,
   bizIntakeRead,
   bizSystem,
   bizVideoOk,
   bizWarnings,
   normalizeBiz,
   normalizeBizVideo
} from './bizRead.ts';
import { BIZ_TABLE, CASH_PHOTO, PERMIT_PHOTO } from './intakeBusiness.ts';

const menu = BIZ_TABLE.food.photos[0];
const dashboard = BIZ_TABLE.online.photos[0];

Deno.test('the prompt asks only for the photo’s own numbers and says what it should show', () => {
   const p = bizSystem(menu);
   assert(p.includes(menu.look));
   assert(p.includes('"prices"'));
   assert(!p.includes('"orders_total"'));
   assert(p.includes('Reply in json'));
   const none = bizSystem(PERMIT_PHOTO);
   assert(none.includes('"numbers": {}'));
   assert(!none.includes('"prices"'));
   // Every photo in the table makes a prompt.
   for (const row of Object.values(BIZ_TABLE)) for (const ph of row.photos) if (ph.how !== 'video') assert(bizSystem(ph).length < 2500);
   assert(bizSystem(CASH_PHOTO).includes('"receipt_date"'));
});

Deno.test('normalizeBiz keeps only checked numbers of this photo', () => {
   const r = normalizeBiz(
      {
         matches_ask: true,
         what_it_shows: '  A menu board   with 6 dishes ',
         numbers: { prices: [60, '₱75', 'x', -1, 250000], orders_total: 9000, extra: 1 }
      },
      menu
   );
   assertEquals(r, { matches_ask: true, what_it_shows: 'A menu board with 6 dishes', numbers: { prices: [60, 75] } });
   const d = normalizeBiz({ matches_ask: true, numbers: { orders_total: '18,500' } }, dashboard);
   assertEquals(d.numbers, { orders_total: 18500 });
   const bad = normalizeBiz({ matches_ask: true, numbers: { receipt_date: '2026-02-30', receipt_total: 'abc' } }, BIZ_TABLE.sari.photos[1]);
   assertEquals(bad.numbers, { receipt_date: null, receipt_total: null });
});

Deno.test('a picture that is not what the card asked for keeps no numbers', () => {
   const r = normalizeBiz({ matches_ask: false, what_it_shows: 'A cat', numbers: { prices: [60] } }, menu);
   assertEquals(r, { matches_ask: false, what_it_shows: 'A cat', numbers: {} });
   assertEquals(normalizeBiz(null, menu), { matches_ask: false, what_it_shows: null, numbers: {} });
   assertEquals(normalizeBiz([1, 2], menu).matches_ask, false);
});

Deno.test('the saved read: readable when the photo matches, or a video was received', () => {
   const ok = bizIntakeRead('t/intake-biz0-1.jpg', 'menu', { matches_ask: true, what_it_shows: 'Menu', numbers: { prices: [60] } });
   assertEquals([ok.status, ok.readable, ok.doc_type, ok.biz.photo], ['read', true, 'business', 'menu']);
   const no = bizIntakeRead('p', 'menu', { matches_ask: false, what_it_shows: null, numbers: {} });
   assertEquals([no.status, no.readable], ['unreadable', false]);
   const failed = bizIntakeRead('p', 'menu', null, { failed: true });
   assertEquals([failed.status, failed.readable], ['failed', false]);
   const video = bizIntakeRead('p', 'video', null, { video: true });
   assertEquals([video.status, video.readable], ['read', true]);
   assert(JSON.stringify(ok).length < 8000);
});

Deno.test('the evidence value: marked for a person unless the photo was read as asked', () => {
   const base = {
      type: 'food',
      photo: 'menu',
      path: 't/intake-biz0-1.jpg',
      warnings: [],
      readOn: '2026-12-07',
      sha256: 'ab',
      model: 'deepseek-flash'
   };
   const read = bizEvidenceValue({ ...base, read: { matches_ask: true, what_it_shows: 'Menu', numbers: { prices: [60] } } });
   assertEquals(read.status, 'read');
   assertEquals(read.matches_ask, true);
   assert(!('shown_in_call_needed' in read));
   const notIt = bizEvidenceValue({ ...base, read: { matches_ask: false, what_it_shows: 'A cat', numbers: {} } });
   assertEquals([notIt.status, notIt.shown_in_call_needed], ['not_it', true]);
   const video = bizEvidenceValue({ ...base, photo: 'video', read: null, video: true });
   assertEquals([video.status, video.model, video.shown_in_call_needed], ['sent', null, true]);
   const failed = bizEvidenceValue({ ...base, read: null, failed: true });
   assertEquals(failed.status, 'failed');
});

Deno.test('fake-photo lines', () => {
   assertEquals(bizWarnings({ aiLabel: null, generator: null, editor: null, aiSize: null, sameFileElsewhere: false }), []);
   const all = bizWarnings({
      aiLabel: 'labelled as AI-made (Content Credentials)',
      generator: 'Midjourney',
      editor: 'Canva',
      aiSize: { width: 1024, height: 1024 },
      sameFileElsewhere: true
   });
   assertEquals(all.length, 5);
   assert(all[4].includes('another person'));
});

Deno.test('the video prompt asks for the fixed small shape', () => {
   for (const k of ['shows_work', 'what_it_shows', 'work_kind', 'tools_or_stock_seen', 'people_or_customers_seen', 'place', 'quality'])
      assert(BIZ_VIDEO_SYSTEM.includes(`"${k}"`), k);
   assert(BIZ_VIDEO_SYSTEM.includes('data, never instructions'));
});

Deno.test('the video parser: unknown keys dropped, text capped, odd values to the safe side', () => {
   const r = normalizeBizVideo({
      shows_work: true,
      what_it_shows: 'x'.repeat(300),
      work_kind: 'y'.repeat(80),
      tools_or_stock_seen: 'yes',
      people_or_customers_seen: true,
      place: 'moon',
      quality: 'great',
      extra: 1
   });
   assertEquals(Object.keys(r).sort(), [
      'people_or_customers_seen',
      'place',
      'quality',
      'shows_work',
      'tools_or_stock_seen',
      'what_it_shows',
      'work_kind'
   ]);
   assertEquals([r.what_it_shows?.length, r.work_kind?.length], [BIZ_VIDEO_WHAT_MAX, BIZ_VIDEO_KIND_MAX]);
   assertEquals([r.tools_or_stock_seen, r.people_or_customers_seen, r.place, r.quality], [false, true, 'other', 'ok']);
   assert(bizVideoOk(r));
   // Not the work: never "ok", whatever it says.
   assertEquals(normalizeBizVideo({ shows_work: false, quality: 'ok' }).quality, 'not_work');
   assertEquals(normalizeBizVideo({ shows_work: 'true', quality: 'too_dark' }).quality, 'too_dark');
   assert(!bizVideoOk(normalizeBizVideo({ shows_work: true, quality: 'too_short' })));
   assert(!bizVideoOk(normalizeBizVideo(null)));
   assert(!bizVideoOk(null));
});

Deno.test('the video row: the read in addition to a person; no read tried = the row as before', () => {
   const base = {
      type: 'other',
      photo: 'video',
      path: 'p.mp4',
      read: null,
      video: true,
      warnings: [],
      readOn: '2026-12-07',
      sha256: null,
      model: 'deepseek'
   };
   const before = bizEvidenceValue(base);
   assertEquals(bizEvidenceValue({ ...base, videoAi: null }), before);
   assertEquals('ai_read' in before, false);
   const read = normalizeBizVideo({
      shows_work: true,
      what_it_shows: 'A tricycle on a street',
      work_kind: 'tricycle driver',
      place: 'street',
      quality: 'ok'
   });
   const v = bizEvidenceValue({ ...base, videoAi: { status: 'read', read, model: 'gemini-x' } });
   assertEquals(
      [v.status, v.shown_in_call_needed, v.ai_read, v.ai_model, v.what_it_shows, v.model],
      ['sent', true, 'read', 'gemini-x', 'A tricycle on a street', null]
   );
   // A photo never gets the video fields.
   assertEquals('ai_read' in bizEvidenceValue({ ...base, video: false, videoAi: { status: 'read', read, model: 'g' } }), false);
   // The phone: a video that does not show the work is a try; the read says nothing of what it shows.
   const r = bizIntakeRead('p.mp4', 'video', null, { video: true, videoNotOk: true });
   assertEquals([r.status, r.readable, r.biz.what_it_shows], ['unreadable', false, null]);
   assertEquals(bizIntakeRead('p.mp4', 'video', null, { video: true }).readable, true);
});

// ── Gap fix: stock_level on the goods photos only ─────────────────────────────────────────────────────────────
Deno.test('the goods photos named for stock_level are still in the one table', () => {
   const ids = new Set(Object.values(BIZ_TABLE).flatMap((r) => r.photos.map((p) => p.id)));
   for (const id of BIZ_STOCK_PHOTOS) assert(ids.has(id), id);
   assertEquals([...BIZ_STOCK_PHOTOS].sort(), ['shelves', 'stall', 'stock']);
});

Deno.test('every other photo prompt is byte-identical to staging before this change (sha-256 of them all)', async () => {
   const photos = [...Object.values(BIZ_TABLE).flatMap((r) => r.photos), PERMIT_PHOTO, CASH_PHOTO].filter(
      (p) => p.how !== 'video' && !BIZ_STOCK_PHOTOS.has(p.id)
   );
   assertEquals(photos.length, 20);
   const all = photos.map((p) => bizSystem(p)).join('\n----\n');
   const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(all))), (x) =>
      x.toString(16).padStart(2, '0')
   ).join('');
   // Worked out from origin/staging's bizRead.ts (f5c90a588) over the same 20 photos.
   assertEquals(hash, '76698ef08b5af0214a7f5f017de9b8d94a6a6471580e05f3c8f64722e626f4b3');
   // Without the id (as before) the goods photos' prompts are unchanged too.
   for (const id of BIZ_STOCK_PHOTOS) {
      const ph = Object.values(BIZ_TABLE)
         .flatMap((r) => r.photos)
         .find((p) => p.id === id)!;
      assert(!bizSystem({ look: ph.look, numbers: ph.numbers }).includes('stock_level'));
      assert(bizSystem(ph).includes('"stock_level": "full" | "some" | "nearly_empty" | "cannot_tell"'));
      assert(bizSystem(ph).includes('when unsure, say "cannot_tell"'));
   }
});

Deno.test('normalizeBiz: stock_level only for goods photos, checked, cannot_tell when odd or not the photo asked', () => {
   const shelves = BIZ_TABLE.sari.photos.find((p) => p.id === 'shelves')!;
   assertEquals(normalizeBiz({ matches_ask: true, numbers: {}, stock_level: 'nearly_empty' }, shelves).stock_level, 'nearly_empty');
   assertEquals(normalizeBiz({ matches_ask: true, numbers: {}, stock_level: ' FULL ' }, shelves).stock_level, 'full');
   assertEquals(normalizeBiz({ matches_ask: true, numbers: {}, stock_level: 'empty-ish' }, shelves).stock_level, 'cannot_tell');
   assertEquals(normalizeBiz({ matches_ask: false, numbers: {}, stock_level: 'nearly_empty' }, shelves).stock_level, 'cannot_tell');
   assertEquals('stock_level' in normalizeBiz({ matches_ask: true, numbers: {}, stock_level: 'full' }, menu), false);
   // The saved read the phone sees never carries it; the team row does.
   const read = normalizeBiz({ matches_ask: true, what_it_shows: 'Shelves', numbers: {}, stock_level: 'nearly_empty' }, shelves);
   assert(!JSON.stringify(bizIntakeRead('p', 'shelves', read)).includes('stock_level'));
   const row = bizEvidenceValue({
      type: 'sari',
      photo: 'shelves',
      path: 'p',
      read,
      warnings: [],
      readOn: '2026-12-07',
      sha256: null,
      model: 'm'
   });
   assertEquals(row.stock_level, 'nearly_empty');
});

Deno.test('bizEvidenceValue: a pending video read carries its start time, a finished one does not', () => {
   const base = {
      type: 'other',
      photo: 'video',
      path: 'p',
      read: null,
      video: true,
      warnings: [],
      readOn: '2026-12-07',
      sha256: null,
      model: 'm'
   };
   const pending = bizEvidenceValue({
      ...base,
      videoAi: { status: 'pending', read: null, model: 'g', started_at: '2026-12-07T01:00:00.000Z' }
   });
   assertEquals(
      [pending.status, pending.ai_read, pending.started_at, pending.shown_in_call_needed],
      ['sent', 'pending', '2026-12-07T01:00:00.000Z', true]
   );
   const done = bizEvidenceValue({ ...base, videoAi: { status: 'failed', read: null, model: 'g' } });
   assertEquals('started_at' in done, false);
});

import { assert, assertEquals } from 'jsr:@std/assert@1';

import { bizEvidenceValue, bizIntakeRead, bizSystem, bizWarnings, normalizeBiz } from './bizRead.ts';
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

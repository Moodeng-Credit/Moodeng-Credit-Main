import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { appOf, isLockedPdf, NOT_LOOKED, lookAtPicture, readLook } from './pictureLook.ts';

const TODAY = '2026-12-31';

Deno.test('a page of a history: its kind, app and days', () => {
   assertEquals(readLook({ kind: 'money_history', app: 'MariBank Philippines', oldest: '2026-12-07', newest: '2026-12-09' }, TODAY), {
      kind: 'money_history',
      app: 'maribank',
      from: '2026-12-07',
      to: '2026-12-09'
   });
});

Deno.test('days the wrong way round are turned, one day alone is both', () => {
   assertEquals(readLook({ kind: 'money_history', app: 'GCash', oldest: '2026-12-09', newest: '2026-12-07' }, TODAY)?.from, '2026-12-07');
   const one = readLook({ kind: 'money_history', app: null, oldest: null, newest: '2026-12-07' }, TODAY);
   assertEquals([one?.from, one?.to], ['2026-12-07', '2026-12-07']);
});

Deno.test('a day in the future, or that does not exist, is no day', () => {
   const look = readLook({ kind: 'money_history', app: 'BPI', oldest: '2026-11-31', newest: '2027-01-02' }, TODAY);
   assertEquals([look?.from, look?.to], [null, null]);
});

Deno.test('only a list has days', () => {
   assertEquals(readLook({ kind: 'payslip', app: 'Sprout', oldest: '2026-12-01', newest: '2026-12-15' }, TODAY), { kind: 'payslip', app: 'other', from: null, to: null });
});

Deno.test('an answer that is not one of our kinds is no answer', () => {
   assertEquals(readLook({ kind: 'selfie' }, TODAY), null);
   assertEquals(readLook([], TODAY), null);
   assertEquals(readLook('money_history', TODAY), null);
});

Deno.test('app names', () => {
   assertEquals(['PayMaya', 'SeaBank', 'Land Bank', 'Security Bank Online', 'Wise', '', 'unknown', null, 'GCash / BPI'].map(appOf), [
      'maya', 'maribank', 'landbank', 'securitybank', 'other', null, null, null, 'other'
   ]);
});

Deno.test('a locked PDF, or no key: not sorted, and nobody is asked', async () => {
   const locked = new TextEncoder().encode('%PDF-1.7\n...\ntrailer << /Encrypt 5 0 R >>');
   assertEquals(isLockedPdf(locked), true);
   assertEquals(isLockedPdf(new TextEncoder().encode('%PDF-1.7\n...\ntrailer << /Root 5 0 R >>')), false);
   assertEquals(await lookAtPicture('key', { mime: 'application/pdf', bytes: locked }), NOT_LOOKED);
   assertEquals(await lookAtPicture(null, { mime: 'image/png', bytes: new Uint8Array(3) }), NOT_LOOKED);
});

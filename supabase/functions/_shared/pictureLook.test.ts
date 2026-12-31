import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { appOf, daysOnThem, daysWords, isLockedPdf, NOT_LOOKED, lookAtPicture, type PictureLook, readLook } from './pictureLook.ts';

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

const page = (from: string | null, to = from, app: string | null = 'maribank'): PictureLook => ({ kind: 'money_history', app, from, to });
Deno.test('the days on many pictures, in any order', () => {
   const looks = [page('2026-12-09', '2026-12-16'), page('2026-12-01', '2026-12-05'), page('2026-12-05', '2026-12-07', null)];
   assertEquals(daysOnThem(looks), { app: 'maribank', days: [{ from: '2026-12-01', to: '2026-12-16' }] });
   assertEquals(daysOnThem([page('2026-12-01'), page('2026-12-20')])?.days.length, 2);
});
Deno.test('nothing is said about days when they are not one history', () => {
   assertEquals(daysOnThem([page('2026-12-01'), page('2026-12-02', '2026-12-02', 'gcash')]), null);
   assertEquals(daysOnThem([page('2026-12-01'), { ...NOT_LOOKED, kind: 'payslip' }]), null);
   assertEquals(daysOnThem([page(null)]), null);
   assertEquals(daysOnThem([]), null);
});
Deno.test('dates are said in full, with the year', () => {
   assertEquals(daysWords([{ from: '2026-12-01', to: '2026-12-16' }], 'en'), 'December 1 to December 16, 2026');
   assertEquals(daysWords([{ from: '2026-12-20', to: '2027-01-02' }, { from: '2027-01-15', to: '2027-01-15' }], 'en'), 'December 20, 2026 to January 2, 2027 and January 15, 2027');
   assertEquals(daysWords([{ from: '2026-12-01', to: '2026-12-16' }], 'fil'), 'December 1 hanggang December 16, 2026');
   assertEquals(daysWords([{ from: '2026-12-01', to: '2026-12-16' }], 'id'), '1 Desember sampai 16 Desember 2026');
});

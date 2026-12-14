import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   bangkokDay,
   buildRescheduleCallback,
   daysView,
   dayView,
   parseRescheduleCallback,
   pickerSlots,
   startKey
} from './callReschedule.ts';

const USER = '8dd3bb85-e8f8-4f21-aedc-016ba68bc35b';
const call = {
   id: USER,
   username: 'jijitoting',
   display_name: 'Jiji',
   email: null,
   video_call_starts_at: '2026-10-17T09:00:00.000Z',
   video_call_timezone: 'Asia/Manila',
   video_call_booking_uid: 'abc',
   video_call_host: 'emma'
};

Deno.test('callbacks round-trip and fit in 64 bytes', () => {
   const start = '2026-10-18T09:15:00.000Z';
   for (const data of [
      buildRescheduleCallback('open', USER),
      buildRescheduleCallback('day', USER, bangkokDay(start)),
      buildRescheduleCallback('slot', USER, startKey(start)),
      buildRescheduleCallback('yes', USER, startKey(start))
   ]) {
      assert(new TextEncoder().encode(data).length <= 64, data);
      assertEquals(parseRescheduleCallback(data)?.userId, USER);
   }
   assertEquals(parseRescheduleCallback(buildRescheduleCallback('yes', USER, startKey(start)))?.arg, startKey(start));
   assertEquals(parseRescheduleCallback('vc:a:' + USER), null);
});

Deno.test('days group by Bangkok date; a day lists its times', () => {
   // 23:30 UTC on the 17th is 06:30 on the 18th in Bangkok.
   const slots = ['2026-10-17T10:00:00.000Z', '2026-10-17T23:30:00.000Z', '2026-10-18T09:15:00.000Z'];
   const days = daysView(call, slots);
   assertEquals(days.keyboard.length, 2); // one row of two days + Close
   assertEquals(
      days.keyboard[0].map((b) => b.text),
      ['Sat, Oct 17 · 1', 'Sun, Oct 18 · 2']
   );
   const sunday = dayView(call, slots, '20261018');
   assertEquals(
      sunday.keyboard[0].map((b) => b.text),
      ['6:30 AM', '4:15 PM']
   );
   assert(daysView(call, []).text.includes('No open times'));
});

Deno.test('picker: every 15 min 10:00–21:45 Bangkok, today + 2 days, minus taken and current', () => {
   // 2026-10-16 21:37 Bangkok: nothing left today (last start 21:45 is inside the 30-min lead).
   const now = Date.parse('2026-10-16T21:37:00+07:00');
   const current = '2026-10-17T10:30:00+07:00';
   const taken = [Date.parse('2026-10-17T15:00:00+07:00')];
   const slots = pickerSlots(now, current, taken);
   const days = [...new Set(slots.map(bangkokDay))];
   assertEquals(days, ['20261017', '20261018']);
   const sat = slots.filter((s) => bangkokDay(s) === '20261017');
   assertEquals(sat.length, 48 - 2); // 48 starts, minus their current 10:30 and the taken 15:00
   assertEquals(sat[0], new Date('2026-10-17T10:00:00+07:00').toISOString());
   assertEquals(sat.at(-1), new Date('2026-10-17T21:45:00+07:00').toISOString());
   assert(!sat.includes(new Date(current).toISOString()));
   assert(!sat.includes(new Date('2026-10-17T15:00:00+07:00').toISOString()));
});

Deno.test('Cal.com 🔄 Change time link is signed per borrower', async () => {
   Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || 'test-key');
   const { changeTimeLinkButton, changeTimeToken, isValidChangeTimeToken } = await import('./callReschedule.ts');
   const other = '0b7f9d1e-1111-4a2b-9c3d-222233334444';
   const token = await changeTimeToken(USER);
   assert(await isValidChangeTimeToken(USER, token));
   assert(!(await isValidChangeTimeToken(other, token)));
   assert(!(await isValidChangeTimeToken(USER, token.slice(1))));
   const button = await changeTimeLinkButton(USER);
   assertEquals(button.text, '🔄 Change time');
   assert(button.url.includes(`/functions/v1/calcom-webhook?move=${USER}&t=${token}`), button.url);
});

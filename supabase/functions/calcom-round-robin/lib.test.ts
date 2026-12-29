import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   DAILY_CALL_CAP,
   dropFullHostDays,
   hostDayIsFull,
   blockedDays,
   bangkokDay,
   bookingCooldownUntil,
   calendlyToCalSchedule,
   clusterSlots,
   dayIsFull,
   dropBusySlots,
   dropMorningAfterLateNight,
   HOST_DAY_END,
   hostsFreeAt,
   pinnedHostAway,
   isGoodCallTime,
   mergeSlots,
   orderHostsToTry,
   preferHost,
   preferSoonSlots,
   recheckRange,
   teamGuests,
   zoomFallbackWarning,
   isZoomJoinUrl,
   zoomPaused,
   ZOOM_PAUSE_MS
} from './lib.ts';

Deno.test('mergeSlots unions hosts, de-dupes by instant, and sorts', () => {
   const george = ['2026-09-22T19:00:00.000+07:00', '2026-09-22T20:00:00.000+07:00'];
   const emma = ['2026-09-22T12:00:00.000Z', '2026-09-22T19:30:00.000+07:00']; // 12:00Z == 19:00+07 (dupe)
   assertEquals(mergeSlots([george, emma]), [
      '2026-09-22T19:00:00.000+07:00',
      '2026-09-22T19:30:00.000+07:00',
      '2026-09-22T20:00:00.000+07:00'
   ]);
});

Deno.test('hostsFreeAt matches by instant, not string formatting', () => {
   const perHost = {
      george: ['2026-09-22T19:00:00.000+07:00'],
      emma: ['2026-09-22T12:00:00.000Z'] // same instant as george's 19:00+07
   };
   assertEquals(hostsFreeAt('2026-09-22T12:00:00.000Z', perHost).sort(), ['emma', 'george']);
   assertEquals(hostsFreeAt('2026-09-22T20:00:00.000+07:00', perHost), []);
});

Deno.test('orderHostsToTry is deterministic, returns all free hosts, preferred first', () => {
   const a = orderHostsToTry(['george', 'emma'], 'user-1:slot');
   const b = orderHostsToTry(['george', 'emma'], 'user-1:slot');
   assertEquals(a, b); // stable for same seed
   assertEquals([...a].sort(), ['emma', 'george']); // both present as fallbacks
   assertEquals(orderHostsToTry(['emma'], 'x'), ['emma']);
   assertEquals(orderHostsToTry([], 'x'), []);
});

Deno.test('different seeds can prefer different hosts (spreads load)', () => {
   const seen = new Set<string>();
   for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) seen.add(orderHostsToTry(['george', 'emma'], seed)[0]);
   assertEquals(seen.size, 2); // both hosts get picked first across borrowers
});

Deno.test('preferSoonSlots offers only the next 23 hours when there are enough', () => {
   const now = Date.parse('2026-09-23T02:00:00Z');
   const slots = [
      '2026-09-23T04:00:00Z',
      '2026-09-23T09:00:00Z',
      '2026-09-24T00:30:00Z', // 22.5h away, still in
      '2026-09-24T01:30:00Z', // 23.5h away — dropped
      '2026-09-24T09:00:00Z', // dropped
      '2026-09-26T13:00:00Z' // dropped
   ];
   assertEquals(preferSoonSlots(slots, now), [slots[0], slots[1], slots[2]]);
});

Deno.test('preferSoonSlots widens to 48 hours when the next 23 are too thin', () => {
   const now = Date.parse('2026-09-23T02:00:00Z');
   const slots = ['2026-09-23T04:00:00Z', '2026-09-24T06:00:00Z', '2026-09-24T09:00:00Z', '2026-09-26T04:00:00Z'];
   assertEquals(preferSoonSlots(slots, now), [slots[0], slots[1], slots[2]]);
});

Deno.test('preferSoonSlots falls back to every slot when the next two days are too thin', () => {
   const now = Date.parse('2026-09-24T02:00:00Z');
   const slots = ['2026-09-24T04:00:00Z', '2026-09-26T04:00:00Z', '2026-09-27T04:00:00Z'];
   assertEquals(preferSoonSlots(slots, now), slots);
});

Deno.test('recheckRange covers a Manila 7 AM slot that falls on the previous UTC day', () => {
   // 07:00 +08:00 on Oct 2 = 23:00 UTC on Oct 1. Cal.com reads the bounds in Manila time, so the
   // range must reach past Oct 2 00:00 Manila — Oct 1..Oct 3 does.
   assertEquals(recheckRange('2026-10-01T23:00:00.000Z'), { from: '2026-09-30', to: '2026-10-03' });
});

Deno.test('two strikes: a second no-show blocks booking for 7 days after the latest', () => {
   const now = Date.parse('2026-09-25T00:00:00Z');
   assertEquals(bookingCooldownUntil(['2026-09-20T00:00:00Z'], now), null);
   assertEquals(bookingCooldownUntil(['2026-09-10T00:00:00Z', '2026-09-22T00:00:00Z'], now), '2026-09-29T00:00:00.000Z');
   assertEquals(bookingCooldownUntil(['2026-09-01T00:00:00Z', '2026-09-10T00:00:00Z'], now), null);
   assertEquals(bookingCooldownUntil([null, '2026-09-22T00:00:00Z'], now), null);
});

Deno.test('one missed call logged in both tables is one strike, not two', () => {
   const now = Date.parse('2026-10-28T08:00:00Z');
   assertEquals(bookingCooldownUntil(['2026-10-28T06:06:37.257Z', '2026-10-28T06:06:37.851Z'], now), null);
   // ...but a second missed call (logged twice too) still pauses booking.
   assertEquals(
      bookingCooldownUntil(['2026-10-20T06:00:00.1Z', '2026-10-20T06:00:00.7Z', '2026-10-28T06:06:37.2Z', '2026-10-28T06:06:37.8Z'], now),
      '2026-11-04T06:06:37.200Z'
   );
});

Deno.test('teamGuests invites every other cofounder, never the host or the borrower', () => {
   const emails = { george: 'George@example.com', emma: 'emma@example.com' };
   assertEquals(teamGuests('emma', emails, 'borrower@example.com'), ['george@example.com']);
   assertEquals(teamGuests('george', emails, 'borrower@example.com'), ['emma@example.com']);
   assertEquals(teamGuests('emma', emails, 'GEORGE@example.com'), []); // borrower is a cofounder testing
   assertEquals(teamGuests('emma', { george: null, emma: 'emma@example.com' }, 'b@example.com'), []); // /me failed
   assertEquals(teamGuests('emma', { george: 'emma@example.com', emma: 'emma@example.com' }, 'b@example.com'), []); // shared login
});

Deno.test('calendlyToCalSchedule groups weekly hours and keeps only upcoming one-off days', () => {
   const rules = [
      { type: 'wday', wday: 'sunday', intervals: [{ from: '20:00', to: '23:00' }] },
      { type: 'wday', wday: 'monday', intervals: [{ from: '11:00', to: '15:00' }, { from: '20:00', to: '23:00' }] },
      { type: 'wday', wday: 'friday', intervals: [{ from: '11:00', to: '15:00' }, { from: '21:30', to: '24:00' }] },
      { type: 'date', date: '2026-10-01', intervals: [] },
      { type: 'date', date: '2026-11-02', intervals: [] },
      { type: 'date', date: '2026-11-03', intervals: [{ from: '12:00', to: '13:00' }] }
   ];
   assertEquals(calendlyToCalSchedule(rules, 'Asia/Bangkok', '2026-10-27'), {
      timeZone: 'Asia/Bangkok',
      availability: [
         { days: ['Monday', 'Friday'], startTime: '11:00', endTime: '15:00' },
         { days: ['Sunday', 'Monday'], startTime: '20:00', endTime: '23:00' },
         { days: ['Friday'], startTime: '21:30', endTime: '23:00' }
      ],
      overrides: [
         { date: '2026-11-02', startTime: '00:00', endTime: '00:00' },
         { date: '2026-11-03', startTime: '12:00', endTime: '13:00' }
      ]
   });
});

Deno.test("calendlyToCalSchedule: Emma's day ends at 19:00, evenings in her Calendly are left out", () => {
   const s = calendlyToCalSchedule(
      [
         { type: 'wday', wday: 'monday', intervals: [{ from: '11:00', to: '15:00' }, { from: '20:00', to: '23:00' }] },
         { type: 'wday', wday: 'wednesday', intervals: [{ from: '17:00', to: '23:00' }] },
         { type: 'wday', wday: 'friday', intervals: [{ from: '11:00', to: '19:00' }, { from: '21:00', to: '24:00' }] },
         { type: 'date', date: '2027-01-12', intervals: [{ from: '20:00', to: '23:00' }] },
         { type: 'date', date: '2027-01-13', intervals: [{ from: '12:00', to: '00:00' }] }
      ],
      'Asia/Bangkok',
      '2027-01-05',
      HOST_DAY_END.emma
   );
   assertEquals(s.availability, [
      { days: ['Monday'], startTime: '11:00', endTime: '15:00' },
      { days: ['Friday'], startTime: '11:00', endTime: '19:00' },
      { days: ['Wednesday'], startTime: '17:00', endTime: '19:00' }
   ]);
   assertEquals(s.overrides, [
      { date: '2027-01-12', startTime: '00:00', endTime: '00:00' },
      { date: '2027-01-13', startTime: '12:00', endTime: '19:00' }
   ]);
});

Deno.test('dropBusySlots removes any call that would overlap a busy block', () => {
   const slots = ['2026-10-27T10:45:00+07:00', '2026-10-27T11:00:00+07:00', '2026-10-27T11:45:00+07:00', '2026-10-27T12:00:00+07:00'];
   const busy = [{ start: '2026-10-27T04:00:00Z', end: '2026-10-27T05:00:00Z' }]; // 11:00–12:00 Bangkok
   assertEquals(dropBusySlots(slots, busy, 15), ['2026-10-27T10:45:00+07:00', '2026-10-27T12:00:00+07:00']);
});

Deno.test('bangkokDay counts days in Bangkok time, not UTC', () => {
   assertEquals(bangkokDay('2026-10-28T16:59:00Z'), '2026-10-28'); // 23:59 Bangkok
   assertEquals(bangkokDay('2026-10-28T17:00:00Z'), '2026-10-29'); // 00:00 Bangkok next day
});

// Free times every 15 min, 10:00–17:45 Bangkok on Oct 29.
const dayOfSlots = (day = '2026-10-29', from = 10, to = 18) => {
   const out: string[] = [];
   for (let h = from; h < to; h += 1) for (const m of ['00', '15', '30', '45']) out.push(`${day}T${String(h).padStart(2, '0')}:${m}:00+07:00`);
   return out;
};

Deno.test('a day with 20 calls is full: no times offered, and booking it is refused', () => {
   const booked = ['08:00', '08:15', '08:30', '08:45', '09:00', '09:15', '09:30', '09:45', '10:00', '10:15', '10:30', '10:45', '11:00', '11:15', '11:30', '11:45', '12:00', '12:15', '12:30', '12:45'].map((t) => `2026-10-29T${t}:00+07:00`);
   const next = dayOfSlots('2026-10-30');
   const out = clusterSlots([...dayOfSlots(), ...next], booked);
   assertEquals(out.slots, next);
   assertEquals(dayIsFull('2026-10-29T15:00:00+07:00', booked), true);
   assertEquals(dayIsFull('2026-10-29T15:00:00+07:00', booked.slice(1)), false);
   // 06:00 Bangkok on Oct 30 is 23:00 UTC on Oct 29 — still a different Bangkok day, so not full.
   assertEquals(dayIsFull('2026-10-29T23:00:00Z', booked), false);
});

Deno.test('a day with a call still offers every free time; the ones next to it are recommended', () => {
   // Cal.com no longer lists 14:00 — that's the booked call.
   const free = dayOfSlots().filter((s) => s !== '2026-10-29T14:00:00+07:00');
   const out = clusterSlots(free, ['2026-10-29T14:00:00+07:00']);
   assertEquals(out.slots, free);
   assertEquals(out.recommended, [
      '2026-10-29T13:15:00+07:00',
      '2026-10-29T13:30:00+07:00',
      '2026-10-29T13:45:00+07:00',
      '2026-10-29T14:15:00+07:00',
      '2026-10-29T14:30:00+07:00',
      '2026-10-29T14:45:00+07:00'
   ]);
});

Deno.test('the booked calls themselves are never returned, only the free times Cal.com gave', () => {
   const free = dayOfSlots().filter((s) => s !== '2026-10-29T14:00:00+07:00');
   const out = clusterSlots(free, ['2026-10-29T14:00:00+07:00']);
   assertEquals(out.slots.includes('2026-10-29T14:00:00+07:00'), false);
   assertEquals(out.recommended.includes('2026-10-29T14:00:00+07:00'), false);
});

Deno.test('no free time near the day\'s calls: all offered, the closest few recommended', () => {
   const evening = ['2026-10-29T20:00:00+07:00', '2026-10-29T20:15:00+07:00', '2026-10-29T21:00:00+07:00', '2026-10-29T22:00:00+07:00'];
   const out = clusterSlots(evening, ['2026-10-29T10:00:00+07:00']);
   assertEquals(out.slots, evening);
   assertEquals(out.recommended, evening.slice(0, 3));
});

Deno.test("a day with no calls yet: Emma's times are recommended, unless every time is hers", () => {
   const all = dayOfSlots('2026-10-29', 10, 12);
   const emma = all.slice(0, 4);
   assertEquals(clusterSlots(all, [], emma), { slots: all, recommended: emma });
   assertEquals(clusterSlots(all, [], all), { slots: all, recommended: [] });
});

Deno.test('preferHost puts Emma first whenever she is free', () => {
   assertEquals(preferHost(['george', 'emma']), ['emma', 'george']);
   assertEquals(preferHost(['emma', 'george']), ['emma', 'george']);
   assertEquals(preferHost(['george']), ['george']);
});

Deno.test('calendlyToCalSchedule: no calls after 11 PM or before 11 AM, whatever Calendly says', () => {
   const s = calendlyToCalSchedule(
      [
         { type: 'wday', wday: 'sunday', intervals: [{ from: '00:00', to: '02:00' }, { from: '16:00', to: '00:00' }] },
         { type: 'wday', wday: 'monday', intervals: [{ from: '06:00', to: '12:00' }, { from: '23:00', to: '23:59' }] },
         { type: 'date', date: '2026-11-15', intervals: [{ from: '00:30', to: '01:30' }] },
         { type: 'date', date: '2026-11-16', intervals: [{ from: '22:00', to: '24:00' }] }
      ],
      'Asia/Bangkok',
      '2026-10-29'
   );
   assertEquals(s.availability, [
      { days: ['Monday'], startTime: '11:00', endTime: '12:00' },
      { days: ['Sunday'], startTime: '16:00', endTime: '23:00' }
   ]);
   assertEquals(s.overrides, [
      { date: '2026-11-15', startTime: '00:00', endTime: '00:00' },
      { date: '2026-11-16', startTime: '22:00', endTime: '23:00' }
   ]);
});

Deno.test('zoomFallbackWarning: only for a Cal Video link', () => {
   assertEquals(zoomFallbackWarning('https://app.cal.com/video/8VWGe7EkEMWqiDL7AEkxGY', 'emma').includes("Emma's account"), true);
   assertEquals(zoomFallbackWarning('https://us06web.zoom.us/j/123', 'emma'), '');
   assertEquals(zoomFallbackWarning(null, 'emma'), '');
});

Deno.test('isZoomJoinUrl: Zoom links only', () => {
   assertEquals(isZoomJoinUrl('https://us06web.zoom.us/j/123?pwd=x'), true);
   assertEquals(isZoomJoinUrl('https://zoom.us/j/123'), true);
   assertEquals(isZoomJoinUrl('https://app.cal.com/video/8VWGe7EkEMWqiDL7AEkxGY'), false);
   assertEquals(isZoomJoinUrl('https://evil.com/zoom.us/j/1'), false);
   assertEquals(isZoomJoinUrl(null), false);
});

Deno.test('zoomPaused: holds for ZOOM_PAUSE_MS after the failure', () => {
   const now = Date.parse('2026-11-14T12:00:00Z');
   assertEquals(zoomPaused('2026-11-14T11:00:00Z', now), true);
   assertEquals(zoomPaused(new Date(now - ZOOM_PAUSE_MS - 1).toISOString(), now), false);
   assertEquals(zoomPaused(null, now), false);
   assertEquals(zoomPaused('', now), false);
});

Deno.test('isGoodCallTime: weekday evenings and weekend days, in the borrower\'s zone', () => {
   // Tue Nov 3 2026, Manila (UTC+8)
   assertEquals(isGoodCallTime('2026-11-03T10:00:00+08:00', 'Asia/Manila'), false);
   assertEquals(isGoodCallTime('2026-11-03T17:00:00+08:00', 'Asia/Manila'), true);
   assertEquals(isGoodCallTime('2026-11-03T21:45:00+08:00', 'Asia/Manila'), true);
   assertEquals(isGoodCallTime('2026-11-03T22:00:00+08:00', 'Asia/Manila'), false);
   // Sat Nov 7: from 10 AM
   assertEquals(isGoodCallTime('2026-11-07T09:45:00+08:00', 'Asia/Manila'), false);
   assertEquals(isGoodCallTime('2026-11-07T11:00:00+08:00', 'Asia/Manila'), true);
   // Same instant, Bangkok clock (6 PM Manila = 5 PM Bangkok): both evening
   assertEquals(isGoodCallTime('2026-11-03T10:00:00Z', 'Asia/Bangkok'), true);
   // Unknown zone falls back to Manila
   assertEquals(isGoodCallTime('2026-11-03T18:00:00+08:00', 'Not/AZone'), true);
});

Deno.test('dropMorningAfterLateNight: booking between 10 PM and 6 AM hides times before the coming noon', () => {
   const slots = ['2026-11-04T10:00:00+08:00', '2026-11-04T11:45:00+08:00', '2026-11-04T12:00:00+08:00', '2026-11-04T19:00:00+08:00'];
   // 2:30 AM Wed, Manila
   assertEquals(dropMorningAfterLateNight(slots, Date.parse('2026-11-04T02:30:00+08:00'), 'Asia/Manila'), slots.slice(2));
   // 11 PM Tue, Manila
   assertEquals(dropMorningAfterLateNight(slots, Date.parse('2026-11-03T23:10:00+08:00'), 'Asia/Manila'), slots.slice(2));
   // 8 AM: untouched
   assertEquals(dropMorningAfterLateNight(slots, Date.parse('2026-11-04T08:00:00+08:00'), 'Asia/Manila'), slots);
});

Deno.test('clusterSlots with isGood: an empty day recommends only its good times', () => {
   const day = ['2026-11-03T10:00:00+07:00', '2026-11-03T18:00:00+07:00', '2026-11-03T23:00:00+07:00'];
   const out = clusterSlots(day, [], day, (s) => isGoodCallTime(s, 'Asia/Bangkok'));
   assertEquals(out.slots, day);
   assertEquals(out.recommended, ['2026-11-03T18:00:00+07:00']);
});

Deno.test("clusterSlots with isGood: Emma's good times first, else anyone's", () => {
   const day = ['2026-11-03T10:00:00+07:00', '2026-11-03T18:00:00+07:00', '2026-11-03T20:00:00+07:00', '2026-11-03T23:00:00+07:00'];
   const good = (s: string) => isGoodCallTime(s, 'Asia/Bangkok');
   assertEquals(clusterSlots(day, [], [day[2], day[3]], good).recommended, [day[2]]);
   // Emma only free at 11 PM that day: George's good times are starred instead.
   assertEquals(clusterSlots(day, [], [day[3]], good).recommended, [day[1], day[2]]);
});

Deno.test('blockedDays: only whole days in the host timezone', () => {
   const blocks = [{ host: 'emma', from: '2026-11-20T17:00:00Z', to: '2026-11-23T17:00:00Z' }, { host: 'george', from: '2026-11-22T04:45:00Z', to: '2026-11-23T06:00:00Z' }];
   assertEquals(blockedDays(blocks, 'emma', 'Asia/Bangkok'), ['2026-11-21', '2026-11-22', '2026-11-23']);
   assertEquals(blockedDays(blocks, 'george', 'Asia/Bangkok'), []);
});

Deno.test('pinnedHostAway: away most of the next 48h → unpin; a short block keeps the pin', () => {
   const now = Date.parse('2026-11-20T14:48:00Z'); // Fri 21:48 BKK
   const satToMon = [{ start: '2026-11-20T17:00:00Z', end: '2026-11-23T17:00:00Z' }];
   assertEquals(pinnedHostAway(satToMon, now), true);
   assertEquals(pinnedHostAway([{ start: '2026-11-21T07:00:00Z', end: '2026-11-21T09:00:00Z' }], now), false);
   // Monday 20:00 BKK: only 4h of the block left → Emma pinned again (she's open Tuesday).
   assertEquals(pinnedHostAway(satToMon, Date.parse('2026-11-23T13:00:00Z')), false);
   // Overlapping blocks aren't double-counted.
   const twice = [{ start: '2026-11-21T00:00:00Z', end: '2026-11-21T10:00:00Z' }, { start: '2026-11-21T00:00:00Z', end: '2026-11-21T10:00:00Z' }];
   assertEquals(pinnedHostAway(twice, now), false);
   assertEquals(pinnedHostAway([], now), false);
});

Deno.test('pinnedHostAway: away for most of the next 24h (the times we offer) → unpin', () => {
   const emmaOff = [{ start: '2026-11-20T17:00:00Z', end: '2026-11-23T17:00:00Z' }];
   // 00:00 BKK Monday: back in 24h — under 24h of the next 48h, but all of the next 24h.
   assertEquals(pinnedHostAway(emmaOff, Date.parse('2026-11-22T17:00:00Z')), true);
   // 12:00 BKK Monday: 12h of the next 24h still away.
   assertEquals(pinnedHostAway(emmaOff, Date.parse('2026-11-23T05:00:00Z')), true);
   // 14:00 BKK Monday: 10h left — her Tuesday times are inside the next 23h, keep the pin.
   assertEquals(pinnedHostAway(emmaOff, Date.parse('2026-11-23T07:00:00Z')), false);
});

Deno.test('Emma full at 10 drops her times that day; George (10) still takes calls', () => {
   const at = (t: string) => `2026-12-01T${t}:00+07:00`;
   const emma10 = Array.from({ length: 10 }, (_, i) => ({ start: at(`1${i % 10}:00`), host: 'emma' }));
   const slots = [at('20:00'), '2026-12-02T20:00:00+07:00'];
   assertEquals(hostDayIsFull('emma', at('20:00'), emma10), true);
   assertEquals(hostDayIsFull('emma', at('20:00'), emma10.slice(1)), false);
   assertEquals(dropFullHostDays('emma', slots, emma10), ['2026-12-02T20:00:00+07:00']);
   assertEquals(dropFullHostDays('george', slots, emma10), slots);
   const george10 = Array.from({ length: 10 }, (_, i) => ({ start: at(`21:${String(i * 5).padStart(2, "0")}`), host: "george" }));
   assertEquals(hostDayIsFull('george', at('22:00'), george10), true);
   assertEquals(DAILY_CALL_CAP, 20);
});

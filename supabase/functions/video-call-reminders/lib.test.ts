import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   buildCallConfirmTemplate,
   callRung,
   countdownTitle,
   gameInvite,
   minutesLeft,
   RUNG,
   shouldReleaseSlot,
   skipsConfirmAsk,
   skipsDayBeforeReminder,
   spinModeOn,
   targetRung
} from './lib.ts';

const H = 60 * 60 * 1000;
const start = Date.parse('2026-09-25T08:00:00Z');

Deno.test('a call booked for later today skips the day-before nudge (the confirmation covers it)', () => {
   assertEquals(skipsDayBeforeReminder(new Date(start - 5 * H).toISOString(), start), true);
});

Deno.test('a call booked two days ahead still gets the day-before nudge', () => {
   assertEquals(skipsDayBeforeReminder(new Date(start - 48 * H).toISOString(), start), false);
});

Deno.test('an unknown booking time never suppresses a reminder', () => {
   assertEquals(skipsDayBeforeReminder(null, start), false);
   assertEquals(skipsDayBeforeReminder('garbage', start), false);
});

Deno.test('the ladder: each window maps to its rung', () => {
   assertEquals(targetRung(30 * 60), RUNG.NONE);
   assertEquals(targetRung(20 * 60), RUNG.DAY);
   assertEquals(targetRung(120), RUNG.DAY);
   assertEquals(targetRung(65), RUNG.CONFIRM);
   assertEquals(targetRung(45), RUNG.CONFIRM);
   assertEquals(targetRung(30), RUNG.RELEASE);
   assertEquals(targetRung(16), RUNG.RELEASE);
   assertEquals(targetRung(15), RUNG.SOON);
   assertEquals(targetRung(10), RUNG.SOON);
   assertEquals(targetRung(6), RUNG.SOON);
   assertEquals(targetRung(4), RUNG.STARTING);
   assertEquals(targetRung(-2), RUNG.STARTING);
   assertEquals(targetRung(-5), RUNG.WAITING);
   assertEquals(targetRung(-25), RUNG.PROMPT);
   assertEquals(targetRung(-61), RUNG.AUTO_NO_SHOW);
});

Deno.test('no confirm ask when they booked inside the last 75 minutes before the call', () => {
   assertEquals(skipsConfirmAsk(new Date(start - 0.5 * H).toISOString(), start), true);
   assertEquals(skipsConfirmAsk(new Date(start - 2 * H).toISOString(), start), false);
});

Deno.test('a slot is released only if unconfirmed AND the ask verifiably reached them', () => {
   const base = { video_call_confirmed_at: null, video_call_keep_spot_asked_at: '2026-09-25T06:00:00Z', video_call_booking_uid: 'uid1' };
   assertEquals(shouldReleaseSlot(base), true);
   assertEquals(shouldReleaseSlot({ ...base, video_call_confirmed_at: '2026-09-25T06:10:00Z' }), false);
   assertEquals(shouldReleaseSlot({ ...base, video_call_keep_spot_asked_at: null }), false);
   assertEquals(shouldReleaseSlot({ ...base, video_call_booking_uid: null }), false);
});

Deno.test('WhatsApp confirm template: name, time and the confirm token as the button suffix', () => {
   const t = buildCallConfirmTemplate('Maria', 'Thu, Oct 30, 7:00 PM (Manila time)', 'abc123');
   assertEquals(t.name, 'moodeng_call_confirm');
   assertEquals(
      t.components[0].parameters.map((p) => p.text),
      ['Maria', 'Thu, Oct 30, 7:00 PM (Manila time)']
   );
   assertEquals(t.components[1], { type: 'button', sub_type: 'url', index: 0, parameters: [{ type: 'text', text: 'abc123' }] });
   assertEquals(buildCallConfirmTemplate('  ', 'x', 't').components[0].parameters[0].text, 'there');
});

Deno.test('countdown: the real minutes left, singular for 1, "starting now" at 0', () => {
   assertEquals(minutesLeft(29.6), 30);
   assertEquals(minutesLeft(14.2), 14);
   assertEquals(minutesLeft(-2), 0);
   assertEquals(countdownTitle(30), 'Your Moodeng call starts in 30 minutes ⏰');
   assertEquals(countdownTitle(1), 'Your Moodeng call starts in 1 minute ⏰');
   assertEquals(countdownTitle(0), 'Your Moodeng call is starting now 👋');
});

Deno.test('game invite: mentions the Moo-Spin only while Moo-Spin is on for borrowers', () => {
   assertEquals(gameInvite('https://moodeng.app/chomp', false).text, '🦈 Bored waiting? Play Shark Chomp: https://moodeng.app/chomp');
   assertEquals(gameInvite('u', true).text.includes('Moo-Spin'), true);
   assertEquals(spinModeOn('{"mode":"on","pot":{}}'), true);
   assertEquals(spinModeOn('{"mode":"team"}'), false);
   assertEquals(spinModeOn('not json'), false);
   assertEquals(spinModeOn(null), false);
});

Deno.test('a call booked days ahead gets its day-before reminder early, 22h after booking', () => {
   const now = Date.parse('2026-11-30T12:00:00Z');
   const min = (h: number) => h * 60;
   // Booked 23h ago, call 33h away: past 22h since booking → day-before reminder now.
   assertEquals(callRung(min(33), new Date(now - 23 * H).toISOString(), now), RUNG.DAY);
   // Booked 10h ago, call 33h away: not yet.
   assertEquals(callRung(min(33), new Date(now - 10 * H).toISOString(), now), RUNG.NONE);
   // Unknown booking time: only the usual 24h-before rung.
   assertEquals(callRung(min(33), null, now), RUNG.NONE);
   assertEquals(callRung(min(20), null, now), RUNG.DAY);
   // Closer rungs still win.
   assertEquals(callRung(30, new Date(now - 30 * H).toISOString(), now), targetRung(30));
});

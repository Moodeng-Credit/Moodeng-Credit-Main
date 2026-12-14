import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { callLessonLine, callLessonText, callLessonUrl } from './callLesson.ts';
import { bookedMessengerText, formatCallTime, reminderMessengerText } from './videoCall.ts';

// "3 things to know before your call" (switch call_lesson). With no lesson line (switch off, not due, any error)
// the booked and day-before messages are byte for byte what origin/staging sent: the templates below are
// origin/staging's, copied as they were.

const CONFIRM_NOTICE =
   "⚠️ 1 hour before, we'll message you here with a ✅ I'll be there button. Tap it to confirm you'll have your ID and video on, or the call is cancelled.\n📅 Tap Add to calendar below so your phone reminds you too.";
const REPLY_OK_NOTICE = "📩 The day before, we'll remind you here. Reply OK to it, so Messenger lets us send your ✅ button.";

type U = {
   messenger_psid: string | null;
   video_call_starts_at: string;
   video_call_timezone?: string | null;
   video_call_join_url?: string | null;
};
const stagingBooked = (u: U, offerQuestions = false) => {
   const when = formatCallTime(u.video_call_starts_at, u.video_call_timezone);
   const withWhom = 'George or Emma from Moodeng';
   const link = u.video_call_join_url ? `Join on Zoom: ${u.video_call_join_url}` : 'The Zoom link is in your email.';
   const far = Date.parse(u.video_call_starts_at) - Date.now() > 23 * 60 * 60 * 1000;
   return (
      `📅 You're booked! 15-min video call with ${withWhom}\n🗓️ ${when}\n${link}\n\n` +
      "Bring 🪪 your original ID or passport and 📷 camera on. That's it!\n\n" +
      `${CONFIRM_NOTICE}\n${far ? `${REPLY_OK_NOTICE}\n` : ''}\n` +
      (offerQuestions ? '💬 Help Emma get ready: type QUESTIONS for a few quick ones (2 min).\n\n' : '') +
      'After the call, add Emma on Facebook so we can fund you: https://www.facebook.com/emmamoodengcredit'
   );
};
const stagingReminder = (u: U, stage: 1 | 2) => {
   const when = formatCallTime(u.video_call_starts_at, u.video_call_timezone);
   return stage === 2
      ? `⏰ Starting soon: ${when}\n${u.video_call_join_url ? `Join: ${u.video_call_join_url}` : 'The Zoom link is in your email.'}\n🪪 Have your ID ready and 📷 video on.`
      : `👋 Reminder: your call is ${when} on Zoom.\n👉 Reply OK to keep your spot.\n⏩ Want it sooner? Tap 🔄 Change time below, there may be a time today.\n⏰ Then 1 hour before, tap ✅ here.`;
};

const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
const later = new Date(Date.now() + 40 * 3600_000).toISOString();
const USERS: U[] = [
   {
      messenger_psid: 'psid-1',
      video_call_starts_at: soon,
      video_call_timezone: 'Asia/Manila',
      video_call_join_url: 'https://zoom.example/j/1'
   },
   { messenger_psid: 'psid-2', video_call_starts_at: later, video_call_timezone: null, video_call_join_url: null }
];

Deno.test('switch off (no line): the booked message is exactly origin/staging', () => {
   for (const u of USERS) {
      assertEquals(bookedMessengerText(u), stagingBooked(u));
      assertEquals(bookedMessengerText(u, true), stagingBooked(u, true));
      assertEquals(bookedMessengerText(u, true, undefined), stagingBooked(u, true));
   }
});

Deno.test('switch off (no line): the day-before and hour-before reminders are exactly origin/staging', () => {
   for (const u of USERS) {
      assertEquals(reminderMessengerText(u, 1), stagingReminder(u, 1));
      assertEquals(reminderMessengerText(u, 2), stagingReminder(u, 2));
      // the hour-before reminder never carries the line
      assertEquals(reminderMessengerText(u, 2, 'X'), stagingReminder(u, 2));
   }
});

Deno.test('with the line: it sits before the "add Emma" line, and at the end of the day-before reminder', () => {
   const line = callLessonText('https://moodeng.app/before-your-call?from=msg');
   const booked = bookedMessengerText(USERS[0], true, line);
   assert(booked.includes(`(2 min).\n\n${line}\n\nAfter the call, add Emma`));
   assertEquals(booked.replace(`${line}\n\n`, ''), stagingBooked(USERS[0], true));
   const day = reminderMessengerText(USERS[1], 1, line);
   assertEquals(day, `${stagingReminder(USERS[1], 1)}\n${line}`);
   assert(!/wallet/i.test(line));
});

Deno.test('callLessonLine: only a true answer from call_lesson_due_for gives a line', async () => {
   const svc = (answer: unknown) => ({
      calls: [] as unknown[],
      rpc(fn: string, args: unknown) {
         this.calls.push([fn, args]);
         if (answer === 'throw') throw new Error('boom');
         return Promise.resolve(answer as { data: unknown; error: unknown });
      }
   });
   const on = svc({ data: true, error: null });
   assertEquals(await callLessonLine(on, 'user-1'), callLessonText(callLessonUrl()));
   assertEquals(on.calls, [['call_lesson_due_for', { p_user: 'user-1' }]]);
   assertEquals(await callLessonLine(svc({ data: false, error: null }), 'user-1'), undefined);
   assertEquals(await callLessonLine(svc({ data: null, error: { code: 'PGRST202' } }), 'user-1'), undefined);
   assertEquals(await callLessonLine(svc('throw'), 'user-1'), undefined);
   const none = svc({ data: true, error: null });
   assertEquals(await callLessonLine(none, null), undefined);
   assertEquals(none.calls.length, 0);
   assert(callLessonUrl().endsWith('/before-your-call?from=msg'));
});

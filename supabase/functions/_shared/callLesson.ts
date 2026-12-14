// "3 things to know before your call" (switch telegram_bot_settings.call_lesson, migration 20261201223000): the
// line the booked-call and day-before Messenger messages carry while the switch is on for that person and they have
// not played the lesson to the end. Switch off, not due, an error, or the function missing = undefined, and the
// message is exactly what it was.

// deno-lint-ignore no-explicit-any
type Svc = any;

const site = () =>
   (Deno.env.get('VITE_SITE_URL') ?? Deno.env.get('MOODENG_APP_URL') ?? Deno.env.get('SITE_URL') ?? 'https://moodeng.app').replace(
      /\/$/,
      ''
   );

export const callLessonUrl = () => `${site()}/before-your-call?from=msg`;

/** The message line itself (English, like the rest of these messages). */
export const callLessonText = (url: string) => `📚 Before your call: 3 things to know, 2 minutes: ${url}`;

export const callLessonLine = async (svc: Svc, userId: string | null | undefined): Promise<string | undefined> => {
   if (!userId) return undefined;
   try {
      const { data, error } = await svc.rpc('call_lesson_due_for', { p_user: userId });
      if (error || data !== true) return undefined;
      return callLessonText(callLessonUrl());
   } catch {
      return undefined;
   }
};

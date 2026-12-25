import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "3 things to know before your call" (switch telegram_bot_settings.call_lesson, migration 20261201223000):
// the static lesson in public/lessons/before-your-call.html, shown once per person right before they book their
// call (ConnectBeforeKyc), on its own page (/before-your-call, linked from the call messages) and as a tile in
// "While you wait". Server: public.call_lesson_context() / public.call_lesson_mark(). Any error, a missing
// function, or the switch off = {on:false}: the app is then exactly what it was.

export const CALL_LESSON_SRC = '/lessons/before-your-call.html';
export const CALL_LESSON_PATH = '/before-your-call';
/** postMessage source the lesson page uses for its events (see LessonsPreviewPage). */
export const LESSONS_SOURCE = 'moodeng-lessons';
export const LESSONS_HOST = 'moodeng-lessons-host';

/** grows: can this person's limit grow at all (false = "When to pay" teaches on time vs late only). */
export type CallLessonState = { on: false } | { on: true; done: boolean; skipped: boolean; shown: boolean; grows: boolean };
export type CallLessonResult = 'shown' | 'done' | 'skipped';

const OFF: CallLessonState = { on: false };

export const parseCallLesson = (data: unknown): CallLessonState => {
   if (!data || typeof data !== 'object' || Array.isArray(data)) return OFF;
   const v = data as Record<string, unknown>;
   if (v.on !== true) return OFF;
   return { on: true, done: v.done === true, skipped: v.skipped === true, shown: v.shown === true, grows: v.grows !== false };
};

export const fetchCallLesson = async (): Promise<CallLessonState> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('call_lesson_context' as never);
      if (error) return OFF;
      return parseCallLesson(data);
   } catch {
      return OFF;
   }
};

// This browser's memory of the step, so a failed save never brings the step back on this phone.
const seenKey = (userId: string) => `md_call_lesson_${userId}`;
export const readSeenHere = (userId: string): CallLessonResult | null => {
   try {
      const v = window.localStorage.getItem(seenKey(userId));
      return v === 'done' || v === 'skipped' || v === 'shown' ? v : null;
   } catch {
      return null;
   }
};
const writeSeenHere = (userId: string, result: CallLessonResult) => {
   try {
      // 'done' always wins; 'shown' never overwrites a skip or a finish.
      const was = readSeenHere(userId);
      if (result === 'shown' && was) return;
      if (result === 'skipped' && was === 'done') return;
      window.localStorage.setItem(seenKey(userId), result);
   } catch {
      // private mode: the server row still holds it
   }
};

export const markCallLesson = async (userId: string | null | undefined, result: CallLessonResult): Promise<boolean> => {
   if (userId) writeSeenHere(userId, result);
   if (!userId) return false;
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('call_lesson_mark' as never, { p_result: result } as never);
      return !error && Boolean(data && typeof data === 'object' && (data as { ok?: unknown }).ok === true);
   } catch {
      return false;
   }
};

/**
 * Show the step before the booking? Only with the switch on, never after a finish or a skip (server or this
 * browser). A person who saw it open and left without either still gets it next time.
 */
export const callLessonDue = (state: CallLessonState | undefined, userId: string | null | undefined): boolean => {
   if (!state || !state.on || !userId) return false;
   if (state.done || state.skipped) return false;
   const here = readSeenHere(userId);
   return here !== 'done' && here !== 'skipped';
};

/** The languages the lesson page has besides English, by site language ('tl' is the page's code for Taglish). */
export type CallLessonLang = 'en' | 'tl' | 'id' | 'th' | 'vi';
const LESSON_LANGS: Record<string, CallLessonLang | undefined> = { fil: 'tl', id: 'id', th: 'th', vi: 'vi' };
/** Site language → lesson language; one the lesson doesn't have gets English. */
export const callLessonLang = (locale: string | null | undefined): CallLessonLang => LESSON_LANGS[locale ?? ''] ?? 'en';

/**
 * The lesson page's own URL with the app's language. v=h hides the page's preview-only version switch; g=0 = their
 * limit does not grow ("When to pay" teaches on time vs late only).
 */
export const callLessonSrc = (opts: { lang?: CallLessonLang; grows?: boolean } = {}) => {
   const q = new URLSearchParams();
   q.set('v', 'h');
   if (opts.grows === false) q.set('g', '0');
   if (opts.lang && opts.lang !== 'en') q.set('l', opts.lang);
   return `${CALL_LESSON_SRC}?${q.toString()}`;
};

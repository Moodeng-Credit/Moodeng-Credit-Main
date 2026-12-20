// The words and small rules of "reminders people can answer" (_shared/reminderAnswers.ts), with no imports, so the
// borrower notice senders (borrowerNotificationDelivery.ts, loan-due / loan-overdue-notifications) can use them without
// pulling in the team-card code.

export const REMINDER_ANSWERS_KEY = 'reminder_answers';
export type ReminderAnswersMode = 'off' | 'test' | 'on';
export type ReminderAnswer = 'will_pay' | 'more_days' | 'call';

export const WHATSAPP_REPLY_LOG_KEY = 'whatsapp_reply_log';

/**
 * One telegram_bot_settings value, read at most once a minute per function instance (module cache), so a live path
 * with the switch off costs one small settings read and no RPC. Missing row, error or throw = null (= off).
 */
export const SETTING_CACHE_MS = 60_000;
const settingCache = new Map<string, { value: string | null; at: number }>();
// deno-lint-ignore no-explicit-any
export const readSettingCached = async (svc: any, key: string, now = Date.now()): Promise<string | null> => {
   const hit = settingCache.get(key);
   if (hit && now - hit.at < SETTING_CACHE_MS) return hit.value;
   let value: string | null = null;
   try {
      const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', key).maybeSingle();
      value = error ? null : ((data as { value?: string | null } | null)?.value ?? null);
   } catch {
      value = null;
   }
   settingCache.set(key, { value, at: now });
   return value;
};
/** Tests only. */
export const clearSettingCache = (): void => settingCache.clear();

/** The setting's value as a mode: anything unexpected or missing = off. Pure. */
export const reminderAnswersMode = (value: unknown): ReminderAnswersMode => {
   const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
   return v === 'on' || v === 'test' ? v : 'off';
};

/** On for this person? 'test' = test accounts only. Pure. */
export const reminderAnswersOnFor = (mode: ReminderAnswersMode, isTest: boolean | null | undefined): boolean =>
   mode === 'on' || (mode === 'test' && isTest === true);

/** The closing line on every notice whose text we write (email, push, an in-window Messenger message). */
export const CANT_PAY_LINE = 'Can’t pay on time? Tell us: moodeng.app/repay';
// FIL: NEEDS A NATIVE SPEAKER CHECK
export const CANT_PAY_LINE_FIL = 'Hindi makakabayad sa oras? Sabihin sa amin: moodeng.app/repay';
/** The closing line in the reader's language: push is the only reminder we send in Filipino (email and Messenger are English). */
export const cantPayLine = (locale: string | null | undefined): string => (locale === 'fil' ? CANT_PAY_LINE_FIL : CANT_PAY_LINE);

/** The three taps under the Messenger reminder (≤ 20 chars each: Messenger's limit). The tap comes back as its title. */
export const REMINDER_TAPS: Record<ReminderAnswer, string> = {
   will_pay: 'I’ll pay on time',
   more_days: 'I need more days',
   call: 'Call me'
};
export const REMINDER_TAP_TITLES = [REMINDER_TAPS.will_pay, REMINDER_TAPS.more_days, REMINDER_TAPS.call];

const norm = (s: string) => s.trim().toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');

/** A tap (or the same words typed exactly) → the answer; anything else → null. Pure. */
export const tapAnswer = (text: string | null | undefined): ReminderAnswer | null => {
   if (!text) return null;
   const t = norm(text);
   for (const [answer, title] of Object.entries(REMINDER_TAPS) as Array<[ReminderAnswer, string]>) if (norm(title) === t) return answer;
   return null;
};

/** "1st", "22nd", "30th". Pure. */
export const ordinalDay = (day: number): string => {
   const tens = day % 100;
   const suffix = tens >= 11 && tens <= 13 ? 'th' : day % 10 === 1 ? 'st' : day % 10 === 2 ? 'nd' : day % 10 === 3 ? 'rd' : 'th';
   return `${day}${suffix}`;
};

/**
 * The one-line reply in the chat. dueOn = 'YYYY-MM-DD'. numberWrong: a caller marked their number wrong ("Call today"
 * page), so "Call me" is answered by a message, never "We call you today.". Pure.
 */
export const chatReply = (answer: ReminderAnswer, dueOn: string | null, lateDays: number, numberWrong = false): string => {
   if (answer === 'more_days') return 'We got it. We answer today.';
   if (answer === 'call') return numberWrong ? 'We’ll message you today.' : 'We call you today.';
   const day = dueOn ? Number(dueOn.slice(8, 10)) : NaN;
   if (lateDays > 0 || !Number.isFinite(day)) return 'Thanks. Pay here when you can: moodeng.app/repay';
   return `Thanks. See you on the ${ordinalDay(day)}.`;
};

/**
 * "I need more days" when the loan can be moved by the borrower (switch move_due_date, answer_reminder_from_chat's
 * can_move): one line and the link. The date is never moved from the chat.
 */
export const MOVE_IN_APP_REPLY = 'Pick your new date here: moodeng.app/repay';

/** From 17:00 their local time, a night-shift person's due / overdue notice may go out. */
export const NIGHT_SHIFT_FROM_HOUR = 17;

/** users.reach.awake === 'night', and the switch is on for them. Pure. */
export const isNightShift = (reach: unknown, on: boolean): boolean =>
   on && Boolean(reach) && typeof reach === 'object' && (reach as { awake?: unknown }).awake === 'night';

/** The local hour from which reminders may go: the normal quiet-hours end, or 17:00 for night shift. Pure. */
export const sendFromHour = (quietHoursEnd: number, nightShift: boolean): number => (nightShift ? NIGHT_SHIFT_FROM_HOUR : quietHoursEnd);

/**
 * For the due / overdue senders: who has the switch on (and is not Indonesia), and who works nights. Only read when
 * the switch is not off; any failure = an empty map, so every reminder goes out exactly as before. Reads users.reach
 * in its own query, so the senders' main query never depends on that column existing.
 */
// deno-lint-ignore no-explicit-any
export const loadReminderAnswerPeople = async (svc: any, userIds: string[]): Promise<Map<string, { on: boolean; night: boolean }>> => {
   const people = new Map<string, { on: boolean; night: boolean }>();
   if (!userIds.length) return people;
   try {
      const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', REMINDER_ANSWERS_KEY).maybeSingle();
      const mode = reminderAnswersMode((setting as { value?: string } | null)?.value);
      if (mode === 'off') return people;
      const { data, error } = await svc.from('users').select('id, is_test, market, reach').in('id', userIds);
      if (error) return people;
      for (const u of (data ?? []) as Array<{ id: string; is_test: boolean | null; market: string | null; reach: unknown }>) {
         const on = reminderAnswersOnFor(mode, u.is_test) && u.market !== 'ID';
         if (on) people.set(u.id, { on, night: isNightShift(u.reach, on) });
      }
   } catch {
      people.clear();
   }
   return people;
};

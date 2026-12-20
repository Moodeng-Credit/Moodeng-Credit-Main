// "Call today" page (switch telegram_bot_settings.call_queue = off | on, default off; migration
// 20261220140000_call_queue.sql). The functions only touch it in two places:
//   - the morning team list (loan-weekly-digest team_due): while on, the long "📞 Call today" list becomes one line with
//     the count and the page link (count unreadable: the line without a count; never the old list, which has no 7-day
//     pause while the page is on);
//   - the 15:00 Manila nudge (loan-due-notifications, hourly): "📞 {n} calls not made today", once a day (the database
//     records the day only after the post went out). A run with a referenceDate (by hand, dry run) only counts.
// Off or missing: one cached setting read, no RPC, nothing posted. The switch is read the same cached way as
// reminder_answers and whatsapp_reply_log.
import { readSettingCached } from './reminderAnswerWords.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const CALL_QUEUE_KEY = 'call_queue';
export const CALL_PAGE_URL = 'https://moodeng.app/admin/call-today';
/** The nudge is asked for from 15:00 to 17:59 Manila; the first call of the day decides (call_queue_nudge). */
export const NUDGE_FROM_HOUR = 15;
export const NUDGE_UNTIL_HOUR = 18;

/** Anything but 'on' (missing, unreadable, 'off', typos) = off. Pure. */
export const callQueueOnValue = (value: unknown): boolean => typeof value === 'string' && value.trim().toLowerCase() === 'on';

export const callQueueOn = async (svc: Svc, now = Date.now()): Promise<boolean> =>
   callQueueOnValue(await readSettingCached(svc, CALL_QUEUE_KEY, now));

/** The morning line while the page is on; null when nobody is on it (no message, as before). Pure. */
export const callQueueLine = (n: number): string | null =>
   n > 0 ? `📞 Call today: ${n} ${n === 1 ? 'person' : 'people'} to call. Open the call page: ${CALL_PAGE_URL}` : null;

/** The morning line when the count could not be read: still the page, never the old list. */
export const CALL_QUEUE_FALLBACK_LINE = `📞 Call today: open the page: ${CALL_PAGE_URL}`;

/**
 * What the morning team list posts about calls. Off: the old "📞 Call today" list (oldList), as before. On: one line,
 * with the count when it could be read, else the fallback line; never the old list, nothing marked as listed. Pure.
 */
export const callQueueMorning = (on: boolean, count: number | null): { line: string | null; oldList: boolean } =>
   !on ? { line: null, oldList: true } : { line: count == null ? CALL_QUEUE_FALLBACK_LINE : callQueueLine(count), oldList: false };

/** The hour in Manila, 0–23. Pure. */
export const manilaHour = (at: Date): number =>
   Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', hourCycle: 'h23' }).format(at));

/** Rows on the page now, for the morning line; null when off or unreadable (then the fallback line goes). */
export const loadCallQueueCount = async (svc: Svc): Promise<number | null> => {
   try {
      const { data, error } = await svc.rpc('call_queue_count');
      if (error) {
         console.error('call_queue_count failed', error.message);
         return null;
      }
      return typeof data === 'number' ? data : null;
   } catch (err) {
      console.error('call_queue_count threw', err instanceof Error ? err.message : err);
      return null;
   }
};

/**
 * A "Call me" tap in the chat: is their number marked wrong? Switch off = one cached setting read, no RPC, false. Any
 * failure = false (the usual reply). Never throws.
 */
export const callNumberWrong = async (svc: Svc, userId: string): Promise<boolean> => {
   if (!(await callQueueOn(svc))) return false;
   try {
      const { data, error } = await svc.rpc('call_number_wrong', { p_user: userId });
      return !error && data === true;
   } catch {
      return false;
   }
};

/**
 * 15:00–17:59 Manila with the switch on: ask the database for the nudge (it posts the line itself, once a day, only when
 * rows that can be called now are left). Outside those hours nothing is read at all. dry (a run with a referenceDate):
 * the database only counts, records no day and posts nothing. Returns the rows it counted, or null.
 */
export const maybeCallNudge = async (svc: Svc, at: Date, dry = false): Promise<number | null> => {
   const hour = manilaHour(at);
   if (hour < NUDGE_FROM_HOUR || hour >= NUDGE_UNTIL_HOUR) return null;
   if (!(await callQueueOn(svc, at.getTime()))) return null;
   try {
      const { data, error } = await svc.rpc('call_queue_nudge', { p_at: at.toISOString(), p_dry: dry });
      if (error) {
         console.error('call_queue_nudge failed', error.message);
         return null;
      }
      return typeof data === 'number' ? data : null;
   } catch (err) {
      console.error('call_queue_nudge threw', err instanceof Error ? err.message : err);
      return null;
   }
};

// "Can't pay on time?" (George 2026-12-20: people ghost us because a reminder only offers "pay now"). One small card
// under the Repay button and on the dashboard's loan card when a loan is due within 3 days or late, with two answers:
// "I need more days" (how many, why) and "Call me". The team hears it at once; the due date does NOT move by itself.
// Switch telegram_bot_settings.reminder_answers = off | test | on (default off). Server: reminder_answer_state() /
// answer_reminder() (migration 20261220130000_reminder_answers.sql), which checks everything again.
import type { LocaleCode } from '@/i18n/translations';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const ANSWER_DAYS = [2, 5, 7] as const;
export type AnswerDays = (typeof ANSWER_DAYS)[number];
export const ANSWER_REASONS = ['pay_late', 'emergency', 'lost_job', 'other'] as const;
export type AnswerReason = (typeof ANSWER_REASONS)[number];
export type AppAnswer = 'more_days' | 'call';

export type OpenAnswer = { loan_id: string; answer: AppAnswer; days: number | null; reason: AnswerReason | null; created_at: string };
/**
 * anyDay: test mode (reminder_answers = 'test') on a test account: the card shows on any open loan, whatever its due day.
 * numberWrong: a caller marked their number wrong ("Call today" page): "Call me" is answered with a message, not a call.
 */
export type ReminderAnswerState = { on: boolean; phone: string | null; open: OpenAnswer[]; anyDay?: boolean; numberWrong?: boolean };
export const ANSWERS_OFF: ReminderAnswerState = { on: false, phone: null, open: [] };

/** What answer_reminder said: saved / the same was already open / 3 today already / not this loan now / switch off. */
export type AnswerStatus = 'saved' | 'already' | 'limit' | 'closed' | 'off' | 'error';

/** Shown when the loan is due within 3 days or already late (daysToDue: 0 = today, negative = late). Pure. */
export const inAnswerWindow = (daysToDue: number | null | undefined): boolean => typeof daysToDue === 'number' && Number.isFinite(daysToDue) && daysToDue <= 3;

/**
 * Whole days from today (in the loan's zone) to its due day. A due date is stored as midnight UTC of the due day, so
 * the day is read from its UTC date (as the server's loan_next_due_on does for Manila). Pure.
 */
export const daysToDueDay = (dueDateIso: string | null | undefined, now: Date, timeZone = 'Asia/Manila'): number | null => {
   if (!dueDateIso) return null;
   const due = new Date(dueDateIso);
   if (Number.isNaN(due.getTime())) return null;
   const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
   return Math.round((Date.parse(`${due.toISOString().slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
};

/** The open answers for this loan, newest kind first ('more_days' wins over 'call' when both are open). Pure. */
export const openFor = (state: ReminderAnswerState, loanId: string): OpenAnswer | null => {
   const mine = state.open.filter((a) => a.loan_id === loanId);
   return mine.find((a) => a.answer === 'more_days') ?? mine.find((a) => a.answer === 'call') ?? null;
};

/** Pure: a server reply as a state; anything odd = off. */
export const answerStateFrom = (v: unknown): ReminderAnswerState => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
   if (!o || o.on !== true) return ANSWERS_OFF;
   const open = Array.isArray(o.open)
      ? (o.open as Array<Record<string, unknown>>).flatMap((a): OpenAnswer[] =>
           a && typeof a.loan_id === 'string' && (a.answer === 'more_days' || a.answer === 'call')
              ? [
                   {
                      loan_id: a.loan_id,
                      answer: a.answer,
                      days: typeof a.days === 'number' ? a.days : null,
                      reason: (ANSWER_REASONS as readonly unknown[]).includes(a.reason) ? (a.reason as AnswerReason) : null,
                      created_at: typeof a.created_at === 'string' ? a.created_at : ''
                   }
                ]
              : []
        )
      : [];
   const phone = typeof o.phone === 'string' && /^\+[0-9]{8,15}$/.test(o.phone) ? o.phone : null;
   return {
      on: true,
      phone,
      open,
      ...(o.any_day === true ? { anyDay: true } : {}),
      ...(o.number_wrong === true ? { numberWrong: true } : {})
   };
};

/**
 * Signed in: is the card on for me, the number "Call me" confirms, what I already asked. Any failure = off, silently:
 * before the migration is applied the function does not exist yet, and that must hide the card with no console noise
 * and no toast.
 */
export async function loadReminderAnswerState(): Promise<ReminderAnswerState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('reminder_answer_state' as never);
      return error ? ANSWERS_OFF : answerStateFrom(data);
   } catch {
      return ANSWERS_OFF;
   }
}

/** Never throws. */
export async function answerReminder(loanId: string, answer: AppAnswer, days?: AnswerDays, reason?: AnswerReason): Promise<AnswerStatus> {
   if (answer === 'more_days' && (!days || !reason)) return 'error';
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'answer_reminder' as never,
         { p_loan: loanId, p_answer: answer, p_days: days ?? null, p_reason: reason ?? null } as never
      );
      if (error) return 'error';
      return data === 'saved' || data === 'already' || data === 'limit' || data === 'closed' || data === 'off' ? data : 'error';
   } catch {
      return 'error';
   }
}

// ---- Words: English + Filipino. A few words, sentence case. Never promises an extension. ----

type Copy = {
   title: string;
   moreDays: string;
   callMe: string;
   howMany: string;
   days: (n: number) => string;
   why: string;
   reasons: Record<AnswerReason, string>;
   send: string;
   sentDays: string;
   callThis: string;
   yesCall: string;
   sentCall: string;
   /** Their number is marked wrong: "Call me" is answered by a message. */
   sentMessage: string;
   askedDays: (n: number | null) => string;
   askedCall: string;
   askedMessage: string;
   noNumber: string;
   limit: string;
   error: string;
   close: string;
};

export const ANSWER_COPY: Record<'en' | 'fil', Copy> = {
   en: {
      title: 'Can’t pay on time?',
      moreDays: 'I need more days',
      callMe: 'Call me',
      howMany: 'How many days?',
      days: (n) => `${n} days`,
      why: 'Why?',
      reasons: { pay_late: 'Pay is late', emergency: 'Emergency', lost_job: 'Lost my job', other: 'Something else' },
      send: 'Send',
      sentDays: 'We got it. We answer today.',
      callThis: 'Call this number?',
      yesCall: 'Yes, call me',
      sentCall: 'We call you today.',
      sentMessage: 'We’ll message you today.',
      askedDays: (n) => (n ? `You asked for ${n} more days. We answer today.` : 'You asked for more days. We answer today.'),
      askedCall: 'You asked for a call. We call you today.',
      askedMessage: 'You asked for a call. We’ll message you today.',
      noNumber: 'We don’t have your number yet. Message us on Messenger.',
      limit: 'We got your messages today. We answer soon.',
      error: 'Couldn’t send. Try again.',
      close: 'Close'
   },
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: {
      title: 'Hindi makakabayad sa oras?',
      moreDays: 'Kailangan ko ng ilang araw pa',
      callMe: 'Tawagan ako',
      howMany: 'Ilang araw pa?',
      days: (n) => `${n} araw`,
      why: 'Bakit?',
      reasons: { pay_late: 'Late ang sahod', emergency: 'Emergency', lost_job: 'Nawalan ng trabaho', other: 'Iba pa' },
      send: 'Ipadala',
      sentDays: 'Natanggap namin. Sasagot kami ngayong araw.',
      callThis: 'Tawagan ka sa numerong ito?',
      yesCall: 'Oo, tawagan ako',
      sentCall: 'Tatawagan ka namin ngayong araw.',
      // FIL: NEEDS A NATIVE SPEAKER CHECK
      sentMessage: 'Imemensahe ka namin ngayong araw.',
      askedDays: (n) => (n ? `Humingi ka ng ${n} araw pa. Sasagot kami ngayong araw.` : 'Humingi ka ng dagdag na araw. Sasagot kami ngayong araw.'),
      askedCall: 'Humingi ka ng tawag. Tatawagan ka namin ngayong araw.',
      // FIL: NEEDS A NATIVE SPEAKER CHECK
      askedMessage: 'Humingi ka ng tawag. Imemensahe ka namin ngayong araw.',
      noNumber: 'Wala pa kaming numero mo. Mag-message sa amin sa Messenger.',
      limit: 'Natanggap namin ang mga mensahe mo ngayon. Sasagot kami agad.',
      error: 'Hindi naipadala. Subukan ulit.',
      close: 'Isara'
   }
};

/** The card's language: Filipino for 'fil', English for everyone else. Pure. */
export const answerLang = (locale: LocaleCode | string | null | undefined): keyof typeof ANSWER_COPY => (locale === 'fil' ? 'fil' : 'en');

// ---- Dev preview ----

export type CantPaySheet = 'days' | 'call' | 'sent_days' | 'sent_call' | 'limit';
/** Dev preview only: a fixed state and an open sheet, no calls. */
export type CantPayPreview = { state: ReminderAnswerState; sheet?: CantPaySheet | null; days?: AnswerDays; reason?: AnswerReason };

const PREVIEW_SHEETS = ['days', 'call', 'sent_days', 'sent_call', 'limit'] as const;

/**
 * Dev preview (/repay-preview): ?cantpay=off|card|days|call|sent_days|sent_call|asked_days|asked_call|limit (off = the page as today),
 * &wrong=1 = their number is marked wrong. A made-up number; nothing is sent. Pure.
 */
export const cantPayPreviewFrom = (search: string, loanId: string): CantPayPreview => {
   const v = new URLSearchParams(search).get('cantpay') ?? 'card';
   const open =
      v === 'asked_days' || v === 'sent_days'
         ? [{ loan_id: loanId, answer: 'more_days' as const, days: 5, reason: 'pay_late' as const, created_at: '2026-12-20T03:00:00Z' }]
         : v === 'asked_call' || v === 'sent_call'
           ? [{ loan_id: loanId, answer: 'call' as const, days: null, reason: null, created_at: '2026-12-20T03:00:00Z' }]
           : [];
   const sheet = (PREVIEW_SHEETS as readonly string[]).includes(v) ? (v as CantPaySheet) : null;
   return {
      state:
         v === 'off'
            ? ANSWERS_OFF
            : { on: true, phone: '+639170000000', open, ...(new URLSearchParams(search).get('wrong') === '1' ? { numberWrong: true } : {}) },
      sheet,
      ...(v === 'days' ? { days: 5 as const, reason: 'pay_late' as const } : {})
   };
};

/** Dev builds only: ?cantpay=… on any page (the dashboard preview) shows the card from cantPayPreviewFrom. Else undefined. */
export const devCantPayPreview = (loanId: string, search = typeof window === 'undefined' ? '' : window.location.search): CantPayPreview | undefined =>
   import.meta.env.DEV && new URLSearchParams(search).has('cantpay') ? cantPayPreviewFrom(search, loanId) : undefined;

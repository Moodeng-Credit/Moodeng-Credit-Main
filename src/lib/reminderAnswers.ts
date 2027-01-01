// "Can't pay on time?" (George 2026-12-20: people ghost us because a reminder only offers "pay now"). One small card
// under the Repay button and on the dashboard's loan card when a loan is due within 3 days or late, with two answers:
// "I need more days" (how many, why) and "Call me". The team hears it at once; the due date does NOT move by itself.
// Switch telegram_bot_settings.reminder_answers = off | test | on (default off). Server: reminder_answer_state() /
// answer_reminder() (migration 20261220130000_reminder_answers.sql), which checks everything again.
// "Move my due date" (switch move_due_date, migration 20261220210000_move_due_date.sql): when the server offers it for
// this loan (state.moves), the first link moves the date at once instead of asking the team (move_my_due_date()).
// "Paid extension" (switch paid_extension, migration 20261221220000_paid_extension.sql): when the server offers it
// (state.paid), the same sheet has two more choices, "1 week · $1" and "1 month · $3". Weeks or the month, never both,
// and never past 30 days from the first due day: the server decides; a kind it does not offer is not shown.
// Then they read a contract and sign it with their full name (migration 20261231100000_extension_contract.sql): the
// signature and the new date are saved together (sign_my_extension), never one without the other. A late loan is only
// offered when the team opened it for that person (offer.opened).
import { currentDateLocale } from '@/utils/dateFormatters';

import type { LocaleCode } from '@/i18n/translations';
import { EXTENSION_CONTRACT_SAMPLE } from '@/lib/extensionContractSample';
import type { DealLang } from '@/lib/firstLoanDeal';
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
export type ReminderAnswerState = {
   on: boolean;
   phone: string | null;
   open: OpenAnswer[];
   anyDay?: boolean;
   numberWrong?: boolean;
   /** Switch move_due_date: the loans they can move now, by loan id. Absent while off. */
   moves?: Record<string, MoveOffer>;
   /** Switch paid_extension: the loans they can extend for a fee now (a week and / or the month), by loan id. Absent while off. */
   paid?: Record<string, PaidOffer>;
};
/** One loan they can move now (app_private.due_move_offer). Dates are 'YYYY-MM-DD'. */
export type MoveOffer = { dueOn: string; from: string; to: string; left: number; owed: number; payday: string | null };
export const PAID_KINDS = ['week', 'month'] as const;
export type PaidKind = (typeof PAID_KINDS)[number];
/** One paid choice: days added, the fee (whole dollars), the new due day, what they pay then. */
export type PaidChoice = { days: number; fee: number; newDueOn: string; owedAfter: number };
/** One loan they can extend for a fee now (app_private.paid_extension_offer): at least one kind. Dates 'YYYY-MM-DD'; USD. */
export type PaidOffer = {
   dueOn: string;
   week: PaidChoice | null;
   month: PaidChoice | null;
   /** A late loan the team opened for this person: the card's main button. */
   opened?: boolean;
};

/**
 * The fee rule, mirrored from app_private.paid_extension_fee: greatest(min, round(amount * pct / 100)), whole dollars,
 * half away from zero (Postgres round() on numeric). Week 5% (min $1), month 15% (min $3). Pure.
 */
export const paidFee = (amount: number, pct: number, minFee: number): number => {
   const x = (amount * pct) / 100;
   const r = Math.sign(x) * Math.round(Math.abs(x) + 1e-9);
   return Math.max(minFee, r);
};
export const ANSWERS_OFF: ReminderAnswerState = { on: false, phone: null, open: [] };

/** What answer_reminder said: saved / the same was already open / 3 today already / not this loan now / switch off. */
export type AnswerStatus = 'saved' | 'already' | 'limit' | 'closed' | 'off' | 'error';

/** Shown when the loan is due within 3 days or already late (daysToDue: 0 = today, negative = late). Pure. */
export const inAnswerWindow = (daysToDue: number | null | undefined): boolean =>
   typeof daysToDue === 'number' && Number.isFinite(daysToDue) && daysToDue <= 3;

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
   const moves = movesFrom(o.moves);
   const paid = paidFrom(o.paid);
   return {
      on: true,
      phone,
      open,
      ...(o.any_day === true ? { anyDay: true } : {}),
      ...(o.number_wrong === true ? { numberWrong: true } : {}),
      ...(moves ? { moves } : {}),
      ...(paid ? { paid } : {})
   };
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: unknown): v is string => typeof v === 'string' && ISO_DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** Pure: the server's moves object; anything odd is left out. Undefined when there is none. */
export const movesFrom = (v: unknown): Record<string, MoveOffer> | undefined => {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
   const out: Record<string, MoveOffer> = {};
   for (const [loanId, raw] of Object.entries(v as Record<string, unknown>)) {
      const m = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
      if (!m || !isDay(m.due_on) || !isDay(m.from) || !isDay(m.to) || m.from > m.to || typeof m.left !== 'number' || m.left < 1) continue;
      const owed = Number(m.owed);
      out[loanId] = {
         dueOn: m.due_on,
         from: m.from,
         to: m.to,
         left: m.left,
         owed: Number.isFinite(owed) ? owed : 0,
         // Only a payday among the chips shown (the first MOVE_DAY_CHIPS days): never pre-pick a day they can't see.
         payday: isDay(m.payday) && moveDays({ from: m.from, to: m.to }).includes(m.payday) ? m.payday : null
      };
   }
   return out;
};

/** Pure: the server's paid object; anything odd is left out (a kind, or a loan with no usable kind). Undefined when none. */
export const paidFrom = (v: unknown): Record<string, PaidOffer> | undefined => {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
   const out: Record<string, PaidOffer> = {};
   for (const [loanId, raw] of Object.entries(v as Record<string, unknown>)) {
      const m = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
      if (!m || !isDay(m.due_on)) continue;
      const dueOn = m.due_on;
      const choice = (c: unknown): PaidChoice | null => {
         const k = c && typeof c === 'object' ? (c as Record<string, unknown>) : null;
         if (!k || !isDay(k.new_due_on) || k.new_due_on <= dueOn) return null;
         const days = Number(k.days);
         const fee = Number(k.fee);
         const owedAfter = Number(k.owed_after);
         if (!Number.isInteger(days) || days < 1 || !Number.isFinite(fee) || fee < 0 || !Number.isFinite(owedAfter)) return null;
         return { days, fee, newDueOn: k.new_due_on, owedAfter };
      };
      const week = choice(m.week);
      const month = choice(m.month);
      if (week || month) out[loanId] = { dueOn, week, month, ...(m.opened === true ? { opened: true } : {}) };
   }
   return out;
};

/** At most this many day chips: when the settings allow more days, only the first 7 are offered. */
export const MOVE_DAY_CHIPS = 7;

/** Every day they can pick, 'YYYY-MM-DD', from..to (the first MOVE_DAY_CHIPS). Pure. */
export const moveDays = (offer: Pick<MoveOffer, 'from' | 'to'>): string[] => {
   const days: string[] = [];
   for (
      let t = Date.parse(`${offer.from}T00:00:00Z`), end = Date.parse(`${offer.to}T00:00:00Z`);
      t <= end && days.length < MOVE_DAY_CHIPS;
      t += 86_400_000
   )
      days.push(new Date(t).toISOString().slice(0, 10));
   return days;
};

export type MoveStatus =
   | 'moved'
   | 'extended'
   | 'already'
   | 'changed'
   | 'off'
   | 'closed'
   | 'late'
   | 'used_up'
   | 'too_far'
   | 'too_early'
   | 'error';
/** fee: a paid extension's result (the done screen says "Extended" and names the fee). */
export type MoveResult = { status: MoveStatus; dueOn?: string; movesLeft?: number; owed?: number; fee?: number };

/** The due date the reward windows use (the halfway day, the "pay from" chip): src/lib/rewardDueDate.ts. */
export { loanRewardDueDate as rewardDueDate } from '@/lib/rewardDueDate';

/**
 * Moves the due date (move_my_due_date: the server checks every rule again). `seenDue` is the due day the sheet showed
 * (the offer's due_on): when the loan's due day is no longer that one, the server moves nothing and answers 'already'
 * (their own move: a second tap, another phone) or 'changed' (the team moved it), with the day it is now. Never throws.
 */
export async function moveDueDate(loanId: string, day: string, reason: AnswerReason, seenDue: string): Promise<MoveResult> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'move_my_due_date' as never,
         { p_loan: loanId, p_new_due: day, p_reason: reason, p_seen_due: seenDue } as never
      );
      if (error) return { status: 'error' };
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      const known = ['moved', 'already', 'changed', 'off', 'closed', 'late', 'used_up', 'too_far', 'too_early'] as const;
      const status = (known as readonly unknown[]).includes(o.status) ? (o.status as MoveStatus) : 'error';
      return {
         status,
         ...(isDay(o.due_on) ? { dueOn: o.due_on } : {}),
         ...(typeof o.moves_left === 'number' ? { movesLeft: o.moves_left } : {}),
         ...(o.owed != null && Number.isFinite(Number(o.owed)) ? { owed: Number(o.owed) } : {})
      };
   } catch {
      return { status: 'error' };
   }
}

const PAID_ANSWERS = ['extended', 'already', 'changed', 'off', 'closed', 'late', 'used_up', 'too_early'] as const;
const paidStatus = (v: unknown): MoveStatus => ((PAID_ANSWERS as readonly unknown[]).includes(v) ? (v as MoveStatus) : 'error');
const numberIn = (v: unknown) => (v != null && Number.isFinite(Number(v)) ? Number(v) : undefined);

/** The contract for one paid choice, in both languages, with the numbers its words name. */
export type ExtensionContract = { text: Record<DealLang, string>; dueOn: string; fee: number; owed: number };

/** The words they are about to sign (my_extension_contract), or why there are none now. Never throws. */
export async function loadExtensionContract(
   loanId: string,
   kind: PaidKind
): Promise<{ contract: ExtensionContract } | { status: MoveStatus }> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'my_extension_contract' as never,
         { p_loan: loanId, p_kind: kind } as never
      );
      if (error) return { status: 'error' };
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      if (o.status !== 'ok') return { status: paidStatus(o.status) };
      const fee = numberIn(o.fee);
      const owed = numberIn(o.owed);
      if (typeof o.en !== 'string' || !o.en || typeof o.fil !== 'string' || !o.fil || !isDay(o.due_on) || fee == null || owed == null)
         return { status: 'error' };
      return { contract: { text: { en: o.en, fil: o.fil }, dueOn: o.due_on, fee, owed } };
   } catch {
      return { status: 'error' };
   }
}

/**
 * Signs the contract and extends (sign_my_extension: one step, the server checks every rule again). What the contract
 * said goes along: when any of it is no longer true nothing happens and the answer is 'already' (their own paid
 * extension: a second tap) or 'changed', with the values now. 'name' = not a first and last name, or not the one on
 * their ID. `fee` is set on 'extended' and 'already'. Never throws.
 */
export async function signExtension(
   loanId: string,
   kind: PaidKind,
   seen: Pick<ExtensionContract, 'dueOn' | 'fee' | 'owed'>,
   reason: AnswerReason,
   name: string,
   lang: DealLang
): Promise<MoveResult | { status: 'name' }> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'sign_my_extension' as never,
         {
            p_loan: loanId,
            p_kind: kind,
            p_seen_due: seen.dueOn,
            p_seen_fee: seen.fee,
            p_seen_owed: seen.owed,
            p_reason: reason,
            p_name: name,
            p_lang: lang
         } as never
      );
      if (error) return { status: 'error' };
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      if (o.status === 'name') return { status: 'name' };
      const status = paidStatus(o.status);
      const done = status === 'extended' || status === 'already';
      const fee = done ? numberIn(o.fee) : undefined;
      const owed = done ? numberIn(o.owed) : undefined;
      return {
         status,
         ...(isDay(o.due_on) ? { dueOn: o.due_on } : {}),
         ...(owed != null ? { owed } : {}),
         ...(fee != null ? { fee } : {})
      };
   } catch {
      return { status: 'error' };
   }
}

/** '23 Jan' (en) / the same in Filipino: the paid extension's day, no weekday. Pure. */
export const paidDayLabel = (iso: string, lang: 'en' | 'fil'): string =>
   new Date(`${iso}T00:00:00Z`).toLocaleDateString(lang === 'fil' ? 'fil-PH' : 'en-GB', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short'
   });

/** 'en' covers every language but Filipino here: a date can't be a key of the page translation, so it follows the page. */
const pageDateLocale = (): string => {
   const locale = currentDateLocale();
   return locale === 'en-US' ? 'en-GB' : locale;
};

/** 'Sat 26 Dec' (en) / the same in Filipino, or in the page's language. */
export const moveDayLabel = (iso: string, lang: 'en' | 'fil', parts: 'full' | 'weekday' | 'day' = 'full'): string =>
   new Date(`${iso}T00:00:00Z`).toLocaleDateString(lang === 'fil' ? 'fil-PH' : pageDateLocale(), {
      timeZone: 'UTC',
      ...(parts !== 'day' ? { weekday: 'short' } : {}),
      ...(parts !== 'weekday' ? { day: 'numeric' } : {}),
      ...(parts === 'full' ? { month: 'short' } : {})
   });

// "Move to" + the day, in the languages the page translation words: it can't match a text with a weekday and a date in it.
const MOVE_TO: Partial<Record<LocaleCode, (day: string) => string>> = {
   id: (day) => `Pindahkan ke ${day}`,
   th: (day) => `เลื่อนไป ${day}`,
   vi: (day) => `Dời sang ${day}`
};
/** The move button: 'Move to Sat 26 Dec', whole in the app's language. */
export const moveToLabel = (iso: string, locale: LocaleCode): string => {
   const lang = answerLang(locale);
   return (MOVE_TO[locale] ?? ANSWER_COPY[lang].moveTo)(moveDayLabel(iso, lang));
};

/** '$60' / '$60.50'. Pure. */
export const moveUsd = (v: number): string => `$${Number.isInteger(v) ? v : v.toFixed(2)}`;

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
   /** "Move my due date" (switch move_due_date). Never says how limits work. */
   moveMine: string;
   whenPay: string;
   /** Under "When can you pay?": a move costs nothing. */
   noFee: string;
   payday: string;
   moveTo: (day: string) => string;
   moved: string;
   /** The server moved nothing: it was already moved (a second tap, another phone). Shown with the day it is now. */
   alreadyMoved: string;
   /** The server moved nothing: the team changed the date meanwhile. Shown with the new day. */
   dueChanged: string;
   payBy: (amount: string) => string;
   movesLeft: (n: number) => string;
   ok: string;
   moveRefused: string;
   /** "Paid extension" (switch paid_extension). */
   needLonger: string;
   paidWeek: (fee: string) => string;
   paidMonth: (fee: string) => string;
   /** Opens the contract: nothing is extended until it is signed. */
   readSign: string;
   paidLine: (fee: string, owed: string, day: string) => string;
   extended: string;
   includesFee: (fee: string) => string;
   extendDue: string;
   /** The card's heading on a late loan the team opened: they are past "on time". */
   moreTime: string;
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
      close: 'Close',
      moveMine: 'Move my due date',
      whenPay: 'When can you pay?',
      noFee: 'No extra fee.',
      payday: 'payday',
      moveTo: (d) => `Move to ${d}`,
      moved: 'Moved',
      alreadyMoved: 'Already moved',
      dueChanged: 'Your due date changed',
      payBy: (a) => `Pay ${a} by`,
      movesLeft: (n) => (n === 1 ? 'You can move it 1 more time.' : `You can move it ${n} more times.`),
      ok: 'OK',
      moveRefused: 'This date can’t be moved now.',
      needLonger: 'Need longer?',
      paidWeek: (f) => `1 week · ${f}`,
      paidMonth: (f) => `1 month · ${f}`,
      readSign: 'Read and sign',
      paidLine: (f, o, d) => `Extension fee ${f}. You pay ${o} by ${d}.`,
      extended: 'Extended',
      includesFee: (f) => `Includes a ${f} extension fee.`,
      extendDue: 'Extend my due date',
      moreTime: 'Need more time?'
   },
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: {
      title: 'Hindi makakabayad on time?',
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
      sentMessage: 'Magme-message kami sa iyo ngayong araw.',
      askedDays: (n) =>
         n ? `Humingi ka ng ${n} araw pa. Sasagot kami ngayong araw.` : 'Humingi ka ng dagdag na araw. Sasagot kami ngayong araw.',
      askedCall: 'Nag-request ka ng tawag. Tatawagan ka namin ngayong araw.',
      // FIL: NEEDS A NATIVE SPEAKER CHECK
      askedMessage: 'Nag-request ka ng tawag. Magme-message kami sa iyo ngayong araw.',
      noNumber: 'Wala pa kaming numero mo. Mag-message sa amin sa Messenger.',
      limit: 'Natanggap namin ang mga mensahe mo ngayon. Sasagot kami agad.',
      error: 'Hindi na-send. Subukan ulit.',
      close: 'Isara',
      // FIL: NEEDS A NATIVE SPEAKER CHECK (move_due_date words, 2026-12-20)
      moveMine: 'Ilipat ang due date ko',
      whenPay: 'Kailan ka makakabayad?',
      noFee: 'Walang dagdag na bayad.', // FIL: NEEDS A NATIVE SPEAKER CHECK
      payday: 'sahod',
      moveTo: (d) => `Ilipat sa ${d}`,
      moved: 'Nailipat na',
      alreadyMoved: 'Nailipat mo na ito', // FIL: NEEDS A NATIVE SPEAKER CHECK
      dueChanged: 'Nagbago ang due date mo', // FIL: NEEDS A NATIVE SPEAKER CHECK
      payBy: (a) => `Bayaran ang ${a} hanggang`,
      movesLeft: (n) => `Puwede mo pa itong ilipat nang ${n} beses.`,
      ok: 'OK',
      moveRefused: 'Hindi na mailipat ang petsang ito ngayon.',
      // FIL: NEEDS A NATIVE SPEAKER CHECK (paid_extension words, 2026-12-21)
      needLonger: 'Kailangan ng mas matagal?',
      paidWeek: (f) => `1 linggo · ${f}`,
      paidMonth: (f) => `1 buwan · ${f}`,
      readSign: 'Basahin at pumirma',
      paidLine: (f, o, d) => `Extension fee ${f}. Babayaran mo ang ${o} hanggang ${d}.`,
      extended: 'Na-extend na',
      includesFee: (f) => `Kasama ang ${f} na extension fee.`,
      extendDue: 'I-extend ang due date ko',
      moreTime: 'Kailangan mo pa ng oras?'
   }
};

/** The card's language: Filipino for 'fil', English for everyone else. Pure. */
export const answerLang = (locale: LocaleCode | string | null | undefined): keyof typeof ANSWER_COPY => (locale === 'fil' ? 'fil' : 'en');

// ---- Dev preview ----

export type CantPaySheet = 'days' | 'call' | 'sent_days' | 'sent_call' | 'limit' | 'move' | 'moved';
/** Dev preview only: a fixed state and an open sheet, no calls. */
export type CantPayPreview = {
   state: ReminderAnswerState;
   sheet?: CantPaySheet | null;
   days?: AnswerDays;
   reason?: AnswerReason;
   /** The "Moved" screen: what move_my_due_date answered (or sign_my_extension: "Extended"). */
   moved?: MoveResult;
   /** The sheet opens with this paid choice picked. */
   pickPaid?: PaidKind;
   /** The contract is open over the sheet. */
   contract?: ExtensionContract;
};

const PREVIEW_SHEETS = ['days', 'call', 'sent_days', 'sent_call', 'limit', 'move', 'moved'] as const;
/** Preview names that open one of the sheets above for the paid extension. */
const PREVIEW_PAID_SHEETS: Record<string, CantPaySheet> = { extend: 'move', sign: 'move', extended: 'moved' };

/** Dev preview: a made-up loan of $121 due Tue 22 Dec 2026 that can move to 23..29 Dec, payday Sat 26 Dec. */
export const PREVIEW_MOVE: MoveOffer = {
   dueOn: '2026-12-22',
   from: '2026-12-23',
   to: '2026-12-29',
   left: 2,
   owed: 121,
   payday: '2026-12-26'
};

/** Dev preview: the same loan ($110 borrowed, $121 to pay): a week for $6 (pay $127 by 29 Dec) or a month for $17. */
export const PREVIEW_PAID: PaidOffer = {
   dueOn: '2026-12-22',
   week: { days: 7, fee: 6, newDueOn: '2026-12-29', owedAfter: 127 },
   month: { days: 30, fee: 17, newDueOn: '2027-01-21', owedAfter: 138 }
};

/** Dev preview: the contract of that week. */
export const PREVIEW_CONTRACT: ExtensionContract = { text: EXTENSION_CONTRACT_SAMPLE, dueOn: '2026-12-22', fee: 6, owed: 127 };

/**
 * Dev preview (/repay-preview): ?cantpay=off|card|days|call|sent_days|sent_call|asked_days|asked_call|limit|move|moved
 * (off = the page as today), &wrong=1 = their number is marked wrong, &move=1 = the loan can be moved (move and moved
 * imply it; &left=0 = the last move). Paid extension: &paid=1 = also offered (move&paid=1 = the sheet with the paid
 * choices); paid = the card with the paid choices only (no free move); extend = that card's sheet, the week picked;
 * sign = its contract; extended = the "Extended" screen (the week). &opened=1 = a late loan the team opened (the week only). A made-up number and loan; nothing is sent. Pure.
 */
export const cantPayPreviewFrom = (search: string, loanId: string): CantPayPreview => {
   const v = new URLSearchParams(search).get('cantpay') ?? 'card';
   const open =
      v === 'asked_days' || v === 'sent_days'
         ? [{ loan_id: loanId, answer: 'more_days' as const, days: 5, reason: 'pay_late' as const, created_at: '2026-12-20T03:00:00Z' }]
         : v === 'asked_call' || v === 'sent_call'
           ? [{ loan_id: loanId, answer: 'call' as const, days: null, reason: null, created_at: '2026-12-20T03:00:00Z' }]
           : [];
   const q = new URLSearchParams(search);
   const sheet = (PREVIEW_SHEETS as readonly string[]).includes(v) ? (v as CantPaySheet) : (PREVIEW_PAID_SHEETS[v] ?? null);
   const paidOnly = v === 'paid' || v === 'extend' || v === 'sign' || v === 'extended';
   const paidOffer: PaidOffer = q.get('opened') === '1' ? { ...PREVIEW_PAID, month: null, opened: true } : PREVIEW_PAID;
   const canMove = !paidOnly && (q.get('move') === '1' || v === 'move' || v === 'moved');
   const canPay = paidOnly || q.get('paid') === '1';
   const left = q.get('left') === '0' ? 0 : 1;
   return {
      state:
         v === 'off'
            ? ANSWERS_OFF
            : {
                 on: true,
                 phone: '+639170000000',
                 open,
                 ...(q.get('wrong') === '1' ? { numberWrong: true } : {}),
                 ...(canMove ? { moves: { [loanId]: PREVIEW_MOVE } } : {}),
                 ...(canPay ? { paid: { [loanId]: paidOffer } } : {})
              },
      sheet,
      ...(v === 'days' ? { days: 5 as const, reason: 'pay_late' as const } : {}),
      ...(v === 'move' || v === 'extend' || v === 'sign' ? { reason: 'pay_late' as const } : {}),
      ...(v === 'extend' || v === 'sign' ? { pickPaid: 'week' as const } : {}),
      ...(v === 'sign' ? { contract: PREVIEW_CONTRACT } : {}),
      ...(v === 'extended' ? { moved: { status: 'extended' as const, dueOn: '2026-12-29', owed: 127, fee: 6 } } : {}),
      ...(v === 'moved'
         ? { moved: { status: 'moved' as const, dueOn: PREVIEW_MOVE.payday ?? PREVIEW_MOVE.to, movesLeft: left, owed: PREVIEW_MOVE.owed } }
         : {})
   };
};

/** Dev builds only: ?cantpay=… on any page (the dashboard preview) shows the card from cantPayPreviewFrom. Else undefined. */
export const devCantPayPreview = (
   loanId: string,
   search = typeof window === 'undefined' ? '' : window.location.search
): CantPayPreview | undefined =>
   import.meta.env.DEV && new URLSearchParams(search).has('cantpay') ? cantPayPreviewFrom(search, loanId) : undefined;

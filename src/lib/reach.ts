// "How do we reach you?" — one card asked once over the loan request form (switch reach_card = off | test | on, default
// off; George 2026-12-20, borrowers ghost us): their mobile number, confirmed by an SMS code when it can be; the line
// they check most (Messenger / WhatsApp / a phone call) and when they are awake; then "our deal". Our SMS sender can only
// send sign-in codes, and only to Globe + DITO: it can't text reminders, so the phone is a line for CALLS, and a Smart /
// TNT / Sun number gets no code at all (saved as typed, network 'smart'). It only asks and saves: reminders are not sent on the
// chosen line yet. Server: reach_state() / save_reach() / admin_user_reach() (migration 20261220110000). The server
// checks the same shape, and decides itself whether the number is confirmed or on another account.
import type { LocaleCode } from '@/i18n/translations';
import { areSmsCodesOn, checkPhPhone } from '@/lib/phoneAuth';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export const REACH_PREFER = ['messenger', 'whatsapp', 'call'] as const;
export type ReachPrefer = (typeof REACH_PREFER)[number];
export const REACH_AWAKE = ['day', 'night'] as const;
export type ReachAwake = (typeof REACH_AWAKE)[number];

/**
 * "Our deal": the four rows the borrower agrees to, in every language the card carries. George changes the wording
 * here and only here. Same order in every language: payday message, answer in a day, tell us early, silence = a call.
 * The 4th row ("we call you") shows only while someone makes the calls (switch call_queue; reach_state().call_promise):
 * see dealLines.
 */
export const REACH_DEAL: Record<'en' | 'fil' | 'id' | 'th' | 'vi', readonly [string, string, string, string]> = {
   en: [
      'We message you 2 days before payday',
      'You answer within 1 day',
      'Can’t pay on time? Tell us before the date',
      '3 days of silence: we call you'
   ],
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: [
      'Magme-message kami 2 araw bago ang sahod mo',
      'Sasagot ka sa loob ng 1 araw',
      'Hindi makakabayad on time? Sabihan mo kami bago ang due date',
      '3 araw na walang sagot: tatawagan ka namin'
   ],
   id: [
      'Kami kirim pesan 2 hari sebelum gajian',
      'Kamu balas dalam 1 hari',
      'Tidak bisa bayar tepat waktu? Kabari kami sebelum tanggalnya',
      '3 hari tanpa kabar: kami akan telepon kamu'
   ],
   th: [
      'เราจะส่งข้อความหาคุณ 2 วันก่อนเงินเดือนออก',
      'คุณตอบกลับภายใน 1 วัน',
      'จ่ายไม่ทัน? บอกเราก่อนถึงวันครบกำหนด',
      'เงียบ 3 วัน: เราจะโทรหาคุณ'
   ],
   vi: [
      'Chúng tôi nhắn bạn 2 ngày trước ngày lương',
      'Bạn trả lời trong vòng 1 ngày',
      'Không trả đúng hạn được? Báo chúng tôi trước ngày đó',
      'Im lặng 3 ngày: chúng tôi sẽ gọi bạn'
   ]
};

/** What the app sends to save_reach. The server sets deal_at and decides phone_verified / phone_taken for itself. */
export type ReachAnswer = {
   prefer: ReachPrefer;
   awake: ReachAwake;
   /** +639XXXXXXXXX, or null. */
   phone: string | null;
   /** They typed the code we texted (or it is their confirmed sign-in phone). Checked again by the server. */
   phone_verified: boolean;
   /** Supabase said the number is already on another account. */
   phone_taken: boolean;
   /** 'smart' = a Smart / TNT / Sun number by its prefix: no code was sent (UniSMS can't reach it). Else null. */
   network: 'smart' | null;
   /** The deal showed its 4th line ("we call you"). Stored as sent (true/false); answers saved before it have none and
    * were shown all 4 lines. */
   call_promise?: boolean;
};
/** The saved answer, as the team reads it. */
export type Reach = ReachAnswer & { deal_at: string };

export type ReachState = {
   show: boolean;
   /** Confirmed lines: Messenger, WhatsApp. */
   messenger: boolean;
   whatsapp: boolean;
   /** Their confirmed sign-in phone (+63…), or null. */
   phone: string | null;
   /** The deal's 4th row ("3 days of silence: we call you") may show: the "Call today" page is on (call_queue). */
   callPromise?: boolean;
   /** A caller marked their number wrong (and the card is on): the "Add a new number" row (NewNumberRow). */
   numberWrong?: boolean;
   /** Their numbers marked wrong (+63…): never saved again as their number. */
   wrongPhones?: string[];
};
const HIDDEN: ReachState = { show: false, messenger: false, whatsapp: false, phone: null, callPromise: false };

/** The deal rows to show: three, or four while someone makes the calls. Pure. */
export const dealLines = (lang: keyof typeof REACH_DEAL, callPromise: boolean | undefined): readonly string[] =>
   callPromise === true ? REACH_DEAL[lang] : REACH_DEAL[lang].slice(0, 3);

/** The lines they can pick as "the one I check most": only the ones that exist for them. Pure. */
export const reachLines = (s: Pick<ReachState, 'messenger' | 'whatsapp'>, hasPhone: boolean): ReachPrefer[] =>
   REACH_PREFER.filter((l) => (l === 'messenger' ? s.messenger : l === 'whatsapp' ? s.whatsapp : hasPhone));

/** Pure: the answer makes sense (the same checks as save_reach on the server, minus the lines it looks up). */
export const validReach = (r: Partial<ReachAnswer> | null | undefined): r is ReachAnswer => {
   if (!r || !(REACH_PREFER as readonly unknown[]).includes(r.prefer) || !(REACH_AWAKE as readonly unknown[]).includes(r.awake))
      return false;
   if (typeof r.phone_verified !== 'boolean' || typeof r.phone_taken !== 'boolean') return false;
   if (r.network !== null && r.network !== 'smart') return false;
   if (r.network === 'smart' && r.phone == null) return false;
   if (r.phone != null) {
      const c = checkPhPhone(r.phone);
      if (c.kind !== 'ok' || c.e164 !== r.phone) return false;
   }
   return r.prefer !== 'call' || r.phone != null;
};

/** Pure: a saved answer as the team's pages read it; null when it is missing or not one. */
export const reachFrom = (v: unknown): Reach | null => {
   const raw = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<Reach>) : null;
   const o = raw ? { ...raw, network: raw.network ?? null } : null;
   const dealAt = o?.deal_at;
   return o && typeof dealAt === 'string' && validReach(o) ? { ...o, deal_at: dealAt } : null;
};

/**
 * Pure: only a number to call, saved from "Add a new number" by someone who never answered the card (no line, no
 * awake time, no deal date). Null otherwise.
 */
export const reachNumberFrom = (v: unknown): Pick<ReachAnswer, 'phone' | 'phone_verified' | 'phone_taken' | 'network'> | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<Reach>) : null;
   if (!o || typeof o.phone !== 'string' || 'prefer' in o) return null;
   const c = checkPhPhone(o.phone);
   if (c.kind !== 'ok' || c.e164 !== o.phone) return null;
   return {
      phone: o.phone,
      phone_verified: o.phone_verified === true,
      phone_taken: o.phone_taken === true,
      network: o.network === 'smart' ? 'smart' : null
   };
};

/** Signed in: should the card show, and which lines are confirmed? Any failure (offline, older server) = no. */
export async function reachState(): Promise<ReachState> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('reach_state' as never);
      if (error) return HIDDEN;
      const o = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
      const phone = typeof o.phone === 'string' ? checkPhPhone(o.phone) : null;
      const wrongPhones = (Array.isArray(o.wrong_phones) ? o.wrong_phones : [])
         .map((x) => (typeof x === 'string' ? checkPhPhone(x) : null))
         .flatMap((c) => (c?.kind === 'ok' ? [c.e164] : []));
      return {
         show: o.show === true,
         messenger: o.messenger === true,
         whatsapp: o.whatsapp === true,
         phone: phone?.kind === 'ok' ? phone.e164 : null,
         callPromise: o.call_promise === true,
         numberWrong: o.number_wrong === true,
         ...(wrongPhones.length > 0 ? { wrongPhones } : {})
      };
   } catch {
      return HIDDEN;
   }
}

/** The reply, or null when the line has gone quiet for this long: nobody waits on a spinner. */
const within = <T>(call: PromiseLike<T>, ms: number): Promise<T | null> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
   });
   return Promise.race([Promise.resolve(call), late]).finally(() => clearTimeout(timer));
};
type Reply = { data: unknown; error: unknown };

/** Never throws: false when it didn't save, or took too long to say so. */
export async function saveReach(answer: ReachAnswer): Promise<boolean> {
   if (!validReach(answer)) return false;
   try {
      const reply = await within<Reply>(getSupabaseBrowserClient().rpc('save_reach' as never, { p: answer } as never), 15_000);
      return reply != null && !reply.error && reply.data === true;
   } catch {
      return false;
   }
}

/** A new number only (a caller marked theirs wrong): the server keeps their line, when they are awake and the deal date. */
export type ReachNumber = Pick<ReachAnswer, 'phone_verified' | 'phone_taken' | 'network'> & { phone: string };

/** Never throws: false when it didn't save. */
export async function saveReachNumber(answer: ReachNumber): Promise<boolean> {
   const c = checkPhPhone(answer.phone);
   if (c.kind !== 'ok' || c.e164 !== answer.phone) return false;
   try {
      const reply = await within<Reply>(
         getSupabaseBrowserClient().rpc('save_reach' as never, { p: { number_only: true, ...answer } } as never),
         15_000
      );
      return reply != null && !reply.error && reply.data === true;
   } catch {
      return false;
   }
}

export type CodeSend = { ok: true } | { ok: false; taken: boolean; message: string };

/**
 * Puts the number on their account and texts a code: the same way as Account settings' "Add a phone number" (Supabase
 * phone change, sent by the UniSMS hook). Never throws.
 */
export async function sendReachCode(e164: string): Promise<CodeSend> {
   // No text codes (phoneAuth.ts, SMS_CODES_ON): the card goes on with the number as typed.
   if (!areSmsCodesOn()) return { ok: false, taken: false, message: '' };
   try {
      const reply = await within<{ error: unknown }>(getSupabaseBrowserClient().auth.updateUser({ phone: e164 }), 20_000);
      if (!reply) return { ok: false, taken: false, message: '' };
      const error = reply.error as { code?: string; message?: string } | null;
      if (!error) return { ok: true };
      const taken = error.code === 'phone_exists' || /already (been )?registered|already exists/i.test(error.message ?? '');
      return { ok: false, taken, message: taken ? '' : (error.message ?? '') };
   } catch {
      return { ok: false, taken: false, message: '' };
   }
}

/** The code they typed. Never throws: false when it did not work. */
export async function confirmReachCode(e164: string, token: string): Promise<boolean> {
   try {
      const reply = await within<{ error: unknown }>(
         getSupabaseBrowserClient().auth.verifyOtp({ phone: e164, token, type: 'phone_change' }),
         20_000
      );
      return reply != null && !reply.error;
   } catch {
      return false;
   }
}

// ---- The team's "Reach" block (admin_user_reach) ----

export type ReachAdmin = {
   on: boolean;
   reach: unknown;
   reach_at: string | null;
   messenger_verified_at: string | null;
   messenger_last_seen: string | null;
   whatsapp_verified_at: string | null;
   /** When they last wrote on WhatsApp (whatsapp_contact_events, switch whatsapp_reply_log); missing on older servers. */
   whatsapp_last_in?: string | null;
   /** When a caller on the "Call today" page marked their number wrong (migration 20261220200000); null = not wrong. */
   phone_wrong_at?: string | null;
   sign_in_phone: boolean;
};
export type ReachTone = 'good' | 'warn' | 'bad' | 'default';
export type ReachLine = { label: string; text: string; tone: ReachTone };

const LINE_NAME: Record<ReachPrefer, string> = { messenger: 'Messenger', whatsapp: 'WhatsApp', call: 'Phone call' };
const DAY_MS = 86_400_000;
/** "20 Dec", in Manila. Pure. */
export const manilaDay = (iso: string): string =>
   new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Manila' });

/**
 * The block's lines, words first (a colour never stands alone). Messenger: Meta lets an automatic message through only
 * within 24 h of their last message, so older than that = "can't send". Pure.
 */
export function reachTeamView(a: ReachAdmin, now: number): { checks: string | null; lines: ReachLine[]; deal: string } {
   const r = reachFrom(a.reach);
   // The number to call: the card's answer, or a number given alone (a caller marked theirs wrong; card not answered).
   const n = r ?? reachNumberFrom(a.reach);
   const lines: ReachLine[] = [];
   if (!a.messenger_verified_at) lines.push({ label: 'Messenger', text: 'not connected', tone: 'default' });
   else if (!a.messenger_last_seen) lines.push({ label: 'Messenger', text: 'never wrote · can’t send', tone: 'warn' });
   else {
      const ago = now - new Date(a.messenger_last_seen).getTime();
      const days = Math.max(0, Math.floor(ago / DAY_MS));
      const when = days === 0 ? 'last wrote today' : `last wrote ${days} day${days === 1 ? '' : 's'} ago`;
      lines.push(
         ago < DAY_MS
            ? { label: 'Messenger', text: `${when} · can send`, tone: 'good' }
            : { label: 'Messenger', text: `${when} · can’t send`, tone: 'warn' }
      );
   }
   // "confirmed · last wrote 9 days ago" once their WhatsApp messages are logged (migration 20261220130000).
   const waWrote = a.whatsapp_last_in ? Math.max(0, Math.floor((now - new Date(a.whatsapp_last_in).getTime()) / DAY_MS)) : null;
   const waWhen = waWrote == null ? '' : ` · last wrote ${waWrote === 0 ? 'today' : `${waWrote} day${waWrote === 1 ? '' : 's'} ago`}`;
   lines.push(
      a.whatsapp_verified_at
         ? { label: 'WhatsApp', text: `confirmed${waWhen}`, tone: waWrote != null && waWrote >= 3 ? 'warn' : 'good' }
         : { label: 'WhatsApp', text: `not confirmed${waWhen}`, tone: 'default' }
   );
   // Our SMS sender sends sign-in codes only: the phone is for calls, never for reminder texts.
   const callOnly = ' · call only, we can’t text reminders';
   lines.push(
      a.phone_wrong_at
         ? { label: 'Phone', text: `number is wrong (marked ${manilaDay(a.phone_wrong_at)}) · ask for a new one on Messenger`, tone: 'bad' }
         : n?.phone_taken
           ? { label: 'Phone', text: `on another account${callOnly}`, tone: 'bad' }
           : n?.phone && n.phone_verified
             ? { label: 'Phone', text: `number confirmed by code${callOnly}`, tone: 'good' }
             : n?.phone && n.network === 'smart'
               ? { label: 'Phone', text: `typed only (Smart)${callOnly}`, tone: 'warn' }
               : n?.phone
                 ? { label: 'Phone', text: `typed only${callOnly}`, tone: 'warn' }
                 : a.sign_in_phone
                   ? { label: 'Phone', text: `sign-in phone confirmed${callOnly}`, tone: 'good' }
                   : { label: 'Phone', text: 'none', tone: 'default' }
   );
   return {
      checks: r ? `Checks most: ${LINE_NAME[r.prefer]} · ${r.awake === 'night' ? 'night shift' : 'daytime'}` : null,
      lines,
      deal: r ? `Deal agreed: ${manilaDay(r.deal_at)}` : 'Not asked yet'
   };
}

/** The block's data (admins only). Null on any failure. */
export async function loadReachAdmin(userId: string): Promise<ReachAdmin | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('admin_user_reach' as never, { p_user: userId } as never);
      return !error && data && typeof data === 'object' ? (data as ReachAdmin) : null;
   } catch {
      return null;
   }
}

/** The card's copy language: the five the sibling cards carry, English for the rest. Pure. */
export const reachLang = (locale: LocaleCode | string | null | undefined): keyof typeof REACH_DEAL =>
   locale === 'fil' || locale === 'id' || locale === 'th' || locale === 'vi' ? locale : 'en';

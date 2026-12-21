// "Help Moodeng say yes" send sheet (switch evidence_dashboard): the electric bill and GScore cards, which an approved
// borrower sends straight from the dashboard. One photo goes to their own folder in the private income-docs bucket,
// then check-loan-input kind evidence_card_read (supabase/functions/_shared/evidenceCardRead.ts) reads it with the same
// reader sign-up uses and the SERVER writes what it read to the team's record. The phone only hears {ok, readable,
// reason}: never a number, an amount or a flag.
//
// Up to 3 tries in one go: each try that can't be read shows one kind line; after the third, the bill offers
// "Not now" (7 days) and the GScore offers the sign-up's own fallback, "Show it to us in your call".
import { EVIDENCE, UI } from '@/app/screen/intake/copy';
import type { HelpLanguage, HelpText } from '@/lib/evidence/helpCards';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// 'rent' (switch rent_how): the optional rent receipt or agreement (src/components/aboutYou/RentHow.tsx), the same way.
export type SendCard = 'bill' | 'gscore' | 'rent';
export const SEND_CARDS: readonly SendCard[] = ['bill', 'gscore', 'rent'];
export const SEND_BUCKET = 'income-docs';
export const SEND_MAX_TRIES = 3;
export const SEND_MAX_BYTES = 10 * 1024 * 1024;
/** What the file picker offers: pictures (and a PDF bill). */
export const SEND_ACCEPT: Record<SendCard, string> = {
   bill: 'image/jpeg,image/png,image/webp,application/pdf',
   gscore: 'image/jpeg,image/png,image/webp',
   rent: 'image/jpeg,image/png,image/webp,application/pdf'
};
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

/** <user id>/evidence/<card>-<id>.<ext>: their own folder (the bucket only takes uploads there). Pure. */
export const sendPath = (userId: string, card: SendCard, mime: string, id: string) =>
   `${userId}/evidence/${card}-${id.replace(/[^A-Za-z0-9-]/g, '').slice(0, 64) || 'file'}.${EXT[mime] ?? 'jpg'}`;

export type SendReason =
   | 'read'
   | 'unreadable'
   | 'not_bill'
   | 'not_gscore'
   | 'not_rent'
   | 'failed'
   | 'call'
   | 'limit'
   | 'off'
   | 'bad_path'
   | 'bad_request'
   | 'too_soon'
   | 'signed_out'
   | 'bad_card';
export type SendReply = { ok: boolean; readable: boolean; reason: SendReason };
const REASONS: readonly SendReason[] = [
   'read',
   'unreadable',
   'not_bill',
   'not_gscore',
   'not_rent',
   'failed',
   'call',
   'limit',
   'off',
   'bad_path',
   'bad_request',
   'too_soon',
   'signed_out',
   'bad_card'
];
export const SEND_FAILED: SendReply = Object.freeze({ ok: false, readable: false, reason: 'failed' }) as SendReply;

/** The server's answer → a reply. Anything unexpected = failed (our side, not a bad photo). Pure. */
export function parseSendReply(raw: unknown): SendReply {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return SEND_FAILED;
   const r = raw as Record<string, unknown>;
   const reason = (REASONS as readonly string[]).includes(r.reason as string) ? (r.reason as SendReason) : 'failed';
   return { ok: r.ok === true, readable: r.ok === true && r.readable === true && reason === 'read', reason };
}

const t = (en: string, fil: string): HelpText => ({ en, fil });

export const SEND_COPY = {
   /** Under the bill's title, what to send (the approved mock v4, card 21). */
   billHint: t(
      'The newest one. Whole page.',
      'Ang pinakabago. Buong page.' // FIL: native check
   ),
   /** Under the GScore's title, the how-to (the approved mock v4, card 4). */
   gscoreSteps: [
      t('Open GCash', 'Buksan ang GCash'), // FIL: native check
      t('Tap Borrow', 'I-tap ang Borrow'), // FIL: native check
      t('Tap GScore', 'I-tap ang GScore'), // FIL: native check
      t('Screenshot the page', 'I-screenshot ang page') // FIL: native check
   ] as readonly HelpText[],
   /** One kind line after a try that could not be read. */
   retry: {
      bill: t(
         'I can’t read it. Try again with the whole page in the photo.',
         'Hindi ko ito mabasa. Subukan ulit, kita dapat ang buong page sa photo.' // FIL: native check
      ),
      gscore: t(
         'I can’t read it. Try again with the whole GScore page in the screenshot.',
         'Hindi ko ito mabasa. Subukan ulit, kita dapat ang buong GScore page sa screenshot.' // FIL: native check
      ),
      rent: t(
         'I can’t read it. Try again with the whole page in the photo.',
         'Hindi ko ito mabasa. Subukan ulit, kita dapat ang buong page sa photo.' // FIL: native check
      )
   } satisfies Record<SendCard, HelpText>,
   /** We have the file but our reader was down: never a bad photo, never a try used up. */
   kept: t('Sent. Our team will check it.', 'Na-send na. Titingnan ito ng team namin.'), // FIL: native check
   /** It never got to us (no signal, or it took too long): not a try either. */
   notSent: t('It didn’t send. Try again.', 'Hindi naipadala. Subukan ulit.'), // FIL: native check
   /** Over the server's limit for today (6 reads per card). */
   limit: t(
      'That’s all the tries for today. Try again tomorrow.',
      'Tapos na ang mga subok para ngayong araw. Subukan ulit bukas.' // FIL: native check
   ),
   // The sign-up's own words (src/app/screen/intake/copy.ts), so the two never drift apart.
   callLine: EVIDENCE.callLine,
   inTheCall: EVIDENCE.inTheCall,
   sending: UI.uploading,
   reading: UI.checking
} as const;

export type SendStage = 'ready' | 'busy' | 'retry' | 'stuck' | 'limit' | 'kept';

export type SendView = {
   stage: SendStage;
   /** The kind line, or null. */
   line: string | null;
   /** The purple button's job. */
   action: 'pick' | 'not_now' | 'call' | 'close' | null;
};

/**
 * What the sheet shows after `tries` tries that could not be read (and the last reply). Pure.
 * - ready: no try yet → pick a file.
 * - retry: 1–2 tries that could not be read → the kind line, pick again.
 * - stuck: 3 tries → bill: "Not now"; GScore: "Show it to us in your call" + "Okay, in the call".
 * - limit: the server's daily limit → a line and Close.
 * - kept: our reader broke, the file waits for the team → a line and Close.
 */
export function sendView(card: SendCard, tries: number, last: SendReply | null, lang: HelpLanguage, busy = false): SendView {
   if (busy) return { stage: 'busy', line: null, action: null };
   if (last?.reason === 'limit') return { stage: 'limit', line: SEND_COPY.limit[lang], action: 'close' };
   if (last && isOurFailure(last)) {
      return last.ok
         ? { stage: 'kept', line: SEND_COPY.kept[lang], action: 'close' }
         : { stage: 'retry', line: SEND_COPY.notSent[lang], action: 'pick' };
   }
   if (tries >= SEND_MAX_TRIES) {
      return card === 'gscore'
         ? { stage: 'stuck', line: SEND_COPY.callLine[lang], action: 'call' }
         : { stage: 'stuck', line: SEND_COPY.retry[card][lang], action: 'not_now' };
   }
   if (tries > 0) return { stage: 'retry', line: SEND_COPY.retry[card][lang], action: 'pick' };
   return { stage: 'ready', line: null, action: 'pick' };
}

/** It broke on our side or on the way: ok = the server has the file and the team looks at it, else it never arrived. Pure. */
export const isOurFailure = (r: SendReply): boolean => !r.readable && r.reason === 'failed';
/** A reply that counts as a try that could not be read (not the daily limit, not our own failure). Pure. */
export const isFailedTry = (r: SendReply): boolean => !r.readable && r.reason !== 'limit' && !isOurFailure(r);

// ── the calls (only ever made from the sheet, which exists only with the switch on) ─────────────────────────────
/** Upload one file to their own folder. Null when it could not be uploaded. */
// A prescription or hospital bill (purpose 'medical') is named bill-med-<id>: the papers rule tells it apart from an
// electricity bill by the name (app_private.paper_states, 20261215250000), so neither stands in for the other.
// The loan form's "Your electric bill" row is bill-elec-<id> the same way (20261217220000).
export type SendPurpose = 'medical' | 'electric';
const NAMED: Record<SendPurpose, string> = { medical: 'med-', electric: 'elec-' };
export async function uploadSendFile(card: SendCard, file: File, opts: { purpose?: SendPurpose } = {}): Promise<string | null> {
   try {
      if (file.size > SEND_MAX_BYTES) return null;
      const supabase = getSupabaseBrowserClient();
      const { data } = await supabase.auth.getUser();
      const userId = data.user?.id;
      if (!userId) return null;
      const id = crypto.randomUUID();
      const path = sendPath(userId, card, file.type, card === 'bill' && opts.purpose ? `${NAMED[opts.purpose]}${id}` : id);
      const { error } = await supabase.storage.from(SEND_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
      return error ? null : path;
   } catch {
      return null;
   }
}

/** The server's read of the file just sent. Waits at most 40 s. Never throws. */
export const READ_TIMEOUT_MS = 40_000;
export async function readSendFile(card: SendCard, path: string, opts: { purpose?: SendPurpose } = {}): Promise<SendReply> {
   try {
      // purpose 'medical' (the loan form's prescription or hospital bill): read with the medical words, not the bill rule.
      const body = { kind: 'evidence_card_read', card, path, ...(opts.purpose ? { purpose: opts.purpose } : {}) };
      const call = getSupabaseBrowserClient().functions.invoke('check-loan-input', { body });
      const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), READ_TIMEOUT_MS));
      const result = (await Promise.race([call, timeout])) as { data?: unknown; error?: unknown } | null;
      if (!result || result.error) return SEND_FAILED;
      return parseSendReply(result.data);
   } catch {
      return SEND_FAILED;
   }
}

/** "Okay, in the call" (GScore, after 3 tries): the server notes it for the call. Never throws. */
export async function sendGscoreCall(): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('check-loan-input', {
         body: { kind: 'evidence_card_read', card: 'gscore', call: true }
      });
      return !error && parseSendReply(data).ok;
   } catch {
      return false;
   }
}

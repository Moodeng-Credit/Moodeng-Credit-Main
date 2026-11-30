// Proof of income sent as a password-locked PDF (George, 2026-11-30: "when there's something password protected
// they need to tell us something to unlock it or unlock it themselves, give them a link to an unlocking website
// and then tell them to resend it in the Messenger chat").
//
// Right after the pre-screening card is posted (or when the person signs up, if they did it before), they get one
// Messenger message: reply with the password, or unlock it on iLovePDF and send the unlocked file here. For the
// next few days a PDF or photo they send in the chat becomes a proof-of-income document with the usual checks
// (messengerPhotoIntake.ts: users.messenger_photo_intake_until), and whatever they type in the 2 days after the
// ask is copied under the pre-screening card so the team sees a password next to the case.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { readPdfInfo } from './incomeDocs.ts';
import { type Lang, langOf } from './messengerIncomeDocReply.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import { MESSENGER_CHAT_URL } from './whatsappFirst.ts';

export const UNLOCK_PDF_URL = 'https://www.ilovepdf.com/unlock_pdf';
const DAY = 86_400_000;
/** How long a PDF / photo they send in the chat is taken as their proof. */
const INTAKE_DAYS = 3;
/** How long what they type is copied under the card (a password, "I don't know it"…). */
export const REPLY_WINDOW_MS = 2 * DAY;

/** A PDF (by type, name or its first bytes) that needs a password to open. Pure. */
export const isLockedPdf = (f: { name?: string | null; mime?: string | null; bytes: Uint8Array }) => {
   const head = String.fromCharCode(...f.bytes.subarray(0, 5));
   const pdf = f.mime === 'application/pdf' || /\.pdf$/i.test(f.name ?? '') || head === '%PDF-';
   return pdf && readPdfInfo(f.bytes).encrypted;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'there';

/** The Messenger message, in their language. Pure. */
export const lockedPdfText = (name: string, lang: Lang) => {
   const first = firstName(name);
   if (lang === 'fil')
      return [
         `Hi ${first}! 🔒 Naka-lock ng password ang PDF na pinadala mo bilang proof of income, kaya hindi namin ito mabuksan.`,
         '',
         'Dalawang paraan para maayos:',
         `1️⃣ I-reply dito ang password ng PDF, o`,
         `2️⃣ I-unlock ito nang libre dito: ${UNLOCK_PDF_URL} (buksan sa Chrome), tapos ipadala ang na-unlock na PDF dito sa chat na ito 📎`,
         '',
         'Puwede rin ang screenshots ng history mo. Salamat! 🦛'
      ].join('\n');
   if (lang === 'id')
      return [
         `Hai ${first}! 🔒 PDF bukti penghasilan yang kamu kirim dikunci dengan kata sandi, jadi tidak bisa kami buka.`,
         '',
         'Dua cara mudah:',
         `1️⃣ Balas di sini dengan kata sandi PDF-nya, atau`,
         `2️⃣ Buka kuncinya gratis di ${UNLOCK_PDF_URL} (buka di Chrome), lalu kirim PDF yang sudah dibuka ke chat ini 📎`,
         '',
         'Screenshot riwayat transaksimu juga boleh. Terima kasih! 🦛'
      ].join('\n');
   return [
      `Hi ${first}! 🔒 The PDF you sent as proof of income is locked with a password, so we can’t open it.`,
      '',
      'Two easy ways to fix it:',
      `1️⃣ Reply here with the PDF’s password, or`,
      `2️⃣ Unlock it for free at ${UNLOCK_PDF_URL} (open it in Chrome), then send the unlocked PDF here in this chat 📎`,
      '',
      'Screenshots of your history work too. Thank you! 🦛'
   ].join('\n');
};

type Card = { chat?: number | string; msg?: number } | null;
type PsRow = { id: string; name: string; user_id: string | null; team_decision?: string | null; team_card?: Card; grade?: { pdf_locked?: boolean; pdf_unlock_asked_at?: string | null } | null };

/**
 * Once per pre-screening whose proof is a locked PDF: the Messenger ask (+ push), their chat opened for the
 * resend, and a line under the team card saying what happened. Never throws.
 */
export async function askToUnlockPdf(svc: SupabaseClient, id: string): Promise<void> {
   try {
      const { data } = await svc.from('pre_screenings').select('id, name, user_id, team_decision, team_card, grade').eq('id', id).maybeSingle();
      const row = data as PsRow | null;
      if (!row?.user_id || !row.grade?.pdf_locked || row.grade.pdf_unlock_asked_at || row.team_decision === 'not_fit') return;
      const card = row.team_card;
      const note = (text: string) =>
         card?.chat && card.msg ? sendTelegramMessage(card.chat, text, { replyToMessageId: card.msg }).catch(() => undefined) : Promise.resolve(undefined);

      const { data: user } = await svc.from('users').select('messenger_psid, preferred_locale, market').eq('id', row.user_id).maybeSingle();
      const u = user as { messenger_psid: string | null; preferred_locale: string | null; market: string | null } | null;
      const text = lockedPdfText(row.name, langOf(u?.preferred_locale, u?.market));
      // Marked first, so a second grade running at the same time doesn't send it twice.
      const asked = new Date().toISOString();
      const { data: claimed } = await svc
         .from('pre_screenings')
         .update({ grade: { ...row.grade, pdf_unlock_asked_at: asked } })
         .eq('id', row.id)
         .is('grade->>pdf_unlock_asked_at', null)
         .select('id');
      if (!claimed?.length) return;

      const sent = await sendMessengerMessage(u?.messenger_psid, { text }).catch(() => ({ ok: false, reason: 'error' }));
      if (!sent.ok) {
         await note(`🔒 Their proof of income is a password-locked PDF. Couldn’t message them on Messenger (${(sent as { reason?: string }).reason ?? 'failed'}) — send it yourself:\n\n${text}`);
         return;
      }
      await svc
         .from('users')
         .update({ messenger_photo_intake_until: new Date(Date.now() + INTAKE_DAYS * DAY).toISOString() })
         .eq('id', row.user_id);
      const push = await sendPushToUser(svc, row.user_id, () => ({
         type: 'loan_access_decision',
         title: 'Your PDF is locked 🔒',
         body: 'Open Messenger: send us the password or the unlocked file.',
         url: MESSENGER_CHAT_URL,
         tag: 'prescreen-pdf-locked'
      })).catch(() => null);
      const pushed = Boolean(push && (push as { sent?: number }).sent);
      await note(
         `🔒 Proof of income is a password-locked PDF — asked them on Messenger${pushed ? ' (+ push)' : ''} to reply with the password or unlock it (iLovePDF) and send it again in the chat. A file they send there is checked automatically; anything they type in the next 2 days shows up here.`
      );
   } catch (err) {
      console.error('locked pdf ask failed', err instanceof Error ? err.message : err);
   }
}

/** They were asked for the password / unlocked file in the last 2 days and nobody said no yet. Pure. */
export const awaitingUnlock = (row: Pick<PsRow, 'team_decision' | 'grade'> | null, now: number) => {
   const at = row?.grade?.pdf_unlock_asked_at ? Date.parse(row.grade.pdf_unlock_asked_at) : NaN;
   return !!row && row.team_decision !== 'not_fit' && Number.isFinite(at) && now - at < REPLY_WINDOW_MS;
};

/**
 * sendpulse-events: what they type after the 🔒 ask (likely the password) is copied under the pre-screening
 * card. Doesn't swallow the message — the usual handling (support ticket…) still runs. Never throws.
 */
export async function copyUnlockReply(svc: SupabaseClient, userId: string, text: string): Promise<void> {
   try {
      const { data } = await svc
         .from('pre_screenings')
         .select('id, name, team_decision, team_card, grade')
         .eq('user_id', userId)
         .not('grade->>pdf_unlock_asked_at', 'is', null)
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      const row = data as PsRow | null;
      if (!awaitingUnlock(row, Date.now())) return;
      const card = row!.team_card;
      if (!card?.chat || !card.msg) return;
      await sendTelegramMessage(card.chat, `🔒 ${row!.name} replied after the locked-PDF ask (maybe the password):\n“${text.slice(0, 500)}”`, {
         replyToMessageId: card.msg
      });
   } catch (err) {
      console.error('locked pdf reply copy failed', err instanceof Error ? err.message : err);
   }
}

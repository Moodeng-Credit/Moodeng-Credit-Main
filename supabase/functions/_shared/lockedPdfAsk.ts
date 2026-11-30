// Proof of income sent as a password-locked PDF (George, 2026-11-30: "when there's something password protected
// they need to tell us something to unlock it or unlock it themselves, give them a link to an unlocking website
// and then tell them to resend it in the Messenger chat").
//
// Right after the pre-screening card is posted (or when the person signs up, if they did it before), they get one
// Messenger message: reply with the password, or unlock it on iLovePDF and send the unlocked file here. For the
// next few days a PDF or photo they send in the chat becomes a proof-of-income document with the usual checks
// (messengerPhotoIntake.ts: users.messenger_photo_intake_until). A reply that looks like the password is hidden
// before anything stores it (pdfPasswordReply.ts: only "🔒 password sent (hidden)" is saved or forwarded) and tried
// on the PDF once, in memory; their other replies in the 2 days after the ask are copied under the card.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { openLockedPdf, readIncomeProof, readPdfInfo } from './incomeDocs.ts';
import { type Lang, langOf } from './messengerIncomeDocReply.ts';
import { looksLikePasswordReply } from './pdfPasswordShape.ts';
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
type PsGrade = {
   pdf_locked?: boolean;
   pdf_unlock_asked_at?: string | null;
   pdf_unlocked_at?: string | null;
   income?: { files: number; read: unknown; score: number | null; note: string } | null;
};
type PsRow = { id: string; name: string; user_id: string | null; team_decision?: string | null; team_card?: Card; grade?: PsGrade | null };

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
         `🔒 Proof of income is a password-locked PDF — asked them on Messenger${pushed ? ' (+ push)' : ''} to reply with the password or unlock it (iLovePDF) and send it again in the chat. A file they send there is checked automatically. A password they type is tried on the PDF and never shown or kept; their other replies in the next 2 days show up here.`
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
 * What they typed, as password guesses: the whole reply, the part after "password:" / "pw", and each word
 * (trimmed of quotes and end punctuation). At most 8, longest message first. Pure.
 */
export const passwordGuesses = (text: string): string[] => {
   const t = text.trim();
   const strip = (w: string) => w.replace(/^["'“”‘’`(]+|["'“”‘’`).,!?]+$/g, '');
   const after = t.match(/(?:password|pass|pw|pwd)\s*(?:is|ay|nya|:|-)?\s*(\S+)/i)?.[1];
   const out = [t, after ? strip(after) : '', ...t.split(/\s+/).map(strip), ...t.split(/\s+/)].filter((w) => w.length >= 3 && w.length <= 64);
   return [...new Set(out)].slice(0, 8);
};

/** One word that looks like a password (letters + digits, or an 8-digit birthdate): worth telling them if it didn't work. An amount ("15000") or a mobile number isn't. Pure. */
export const looksLikePassword = (text: string) => {
   const t = text.trim();
   // A PH mobile number is their answer to "want a text reminder?", not a password.
   if (/^(\+?63|0)9\d{9}$/.test(t.replace(/[\s-]/g, ''))) return false;
   if (/\s/.test(t) || t.length < 4 || t.length > 40) return false;
   return (/\p{L}/u.test(t) && /\d/.test(t)) || /^\d{8}$/.test(t);
};

const WORKED: Record<Lang, (first: string) => string> = {
   en: (f) => `Thank you ${f}! 🔓 That password worked, we can read your PDF now.`,
   fil: (f) => `Salamat ${f}! 🔓 Gumana ang password, nabasa na namin ang PDF mo.`,
   id: (f) => `Terima kasih ${f}! 🔓 Passwordnya berhasil, PDF-mu sudah bisa kami baca.`
};
const DIDNT_WORK: Record<Lang, string> = {
   en: `Sorry, that password didn’t open the PDF 🙏 Please check it and send it again, or unlock it at ${UNLOCK_PDF_URL} and send the file here. Screenshots work too.`,
   fil: `Pasensya, hindi nabuksan ng password na iyan ang PDF 🙏 Pakicheck at i-send ulit, o i-unlock sa ${UNLOCK_PDF_URL} at i-send dito ang file. Puwede rin ang screenshots.`,
   id: `Maaf, password itu tidak bisa membuka PDF-nya 🙏 Coba cek dan kirim lagi, atau buka kuncinya di ${UNLOCK_PDF_URL} lalu kirim filenya di sini. Screenshot juga bisa.`
};

/**
 * sendpulse-events: a reply after the 🔒 ask that does NOT look like the password ("I don't know it", "where do I
 * find it?") is copied under the pre-screening card. A password-looking reply never gets here: pdfPasswordReply.ts
 * hides it before anything stores it and is the only path that tries a text on the PDF. Doesn't swallow the
 * message — the usual handling (support ticket…) still runs. Never throws.
 */
export async function copyUnlockReply(svc: SupabaseClient, userId: string, text: string): Promise<void> {
   try {
      // Belt and braces: never quote anything password-shaped, even if a caller skipped the gate.
      if (looksLikePasswordReply(text)) return;
      const { data } = await svc
         .from('pre_screenings')
         .select('id, name, team_decision, team_card, grade')
         .eq('user_id', userId)
         .not('grade->>pdf_unlock_asked_at', 'is', null)
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      const row = data as PsRow | null;
      if (!awaitingUnlock(row, Date.now()) || row!.grade?.pdf_unlocked_at) return;
      const card = row!.team_card;
      if (card?.chat && card.msg) {
         await sendTelegramMessage(card.chat, `🔒 ${row!.name} replied after the locked-PDF ask (not a password):\n“${text.slice(0, 500)}”`, {
            replyToMessageId: card.msg
         }).catch(() => undefined);
      }
   } catch (err) {
      console.error('locked pdf reply copy failed', err instanceof Error ? err.message : err);
   }
}

/**
 * kyc-cross-check {"pdf_password_try": id, "text": …} (sent only by pdfPasswordReply.handleHiddenPasswordReply):
 * tries what they typed on each locked PDF of that pre-screening. If one opens: reads the income proof with the
 * password, saves it on the grade (pdf_locked off, pdf_unlocked_at), posts the read under the card and tells them
 * it worked. A one-word reply that looks like a password and opens nothing: tells them it didn't work. The
 * password is never saved, logged, returned, posted or put in an AI prompt: it only opens the file in memory.
 */
export async function tryPdfPassword(svc: SupabaseClient, id: string, text: string) {
   // Only a text the gate hid may be tried (so a text that opens the file was never stored anywhere).
   if (!looksLikePasswordReply(text)) return { done: 'not_a_password' };
   const { data } = await svc.from('pre_screenings').select('id, name, user_id, team_decision, team_card, grade, income_files').eq('id', id).maybeSingle();
   const row = data as (PsRow & { income_files: Array<{ path: string; name: string; mime: string }> | null }) | null;
   if (!row?.user_id || !awaitingUnlock(row, Date.now()) || row.grade?.pdf_unlocked_at) return { done: 'skip' };
   const files = await Promise.all(
      (row.income_files ?? []).map(async (f) => {
         const d = await svc.storage.from('pre-screenings').download(f.path);
         if (d.error || !d.data) return null;
         return { name: f.name || f.path.split('/').pop() || 'file', mime: f.mime || d.data.type || 'application/pdf', bytes: new Uint8Array(await d.data.arrayBuffer()) };
      })
   );
   const got = files.filter((f): f is NonNullable<typeof f> => !!f);
   const locked = got.filter((f) => isLockedPdf(f));
   if (!locked.length) return { done: 'no_locked_file' };
   const guesses = passwordGuesses(text);
   const opened: Array<{ name: string; password: string }> = [];
   for (const f of locked) {
      const pw = await openLockedPdf(f.bytes, guesses);
      if (pw) opened.push({ name: f.name, password: pw });
   }
   const { data: user } = await svc.from('users').select('messenger_psid, preferred_locale, market').eq('id', row.user_id).maybeSingle();
   const u = user as { messenger_psid: string | null; preferred_locale: string | null; market: string | null } | null;
   const lang = langOf(u?.preferred_locale, u?.market);
   const card = row.team_card;
   const note = (t: string) =>
      card?.chat && card.msg ? sendTelegramMessage(card.chat, t, { replyToMessageId: card.msg }).catch(() => undefined) : Promise.resolve(undefined);

   if (!opened.length) {
      if (looksLikePassword(text)) {
         await sendMessengerMessage(u?.messenger_psid, { text: DIDNT_WORK[lang] }).catch(() => undefined);
         await note('🔒 What they sent didn’t open the PDF — told them on Messenger to check it.');
      }
      return { done: 'wrong_password' };
   }

   // Claim it first: two replies close together mustn't both read and message.
   const at = new Date().toISOString();
   const { data: claimed } = await svc
      .from('pre_screenings')
      .update({ grade: { ...row.grade, pdf_unlocked_at: at } })
      .eq('id', row.id)
      .is('grade->>pdf_unlocked_at', null)
      .select('id');
   if (!claimed?.length) return { done: 'skip' };

   const pwOf = new Map(opened.map((o) => [o.name, o.password]));
   const read = await readIncomeProof(
      Deno.env.get('DEEPSEEK_API_KEY') ?? '',
      got.map((f) => (pwOf.has(f.name) ? { ...f, password: pwOf.get(f.name) } : f))
   ).catch((err) => {
      console.error('locked pdf: read after unlock failed', err instanceof Error ? err.message : err);
      return null;
   });
   const stillLocked = locked.length > opened.length;
   const income = row.grade?.income ?? { files: got.length, read: null, score: null, note: '' };
   await svc
      .from('pre_screenings')
      .update({
         grade: {
            ...row.grade,
            pdf_unlocked_at: at,
            pdf_locked: stillLocked,
            ...(read ? { income: { ...income, read, note: 'Opened with the password they sent on Messenger.' } } : {})
         }
      })
      .eq('id', row.id);
   await sendMessengerMessage(u?.messenger_psid, { text: WORKED[lang](firstName(row.name)) }).catch(() => undefined);
   const what = read?.readable
      ? [
           read.doc_type?.replace(/_/g, ' '),
           read.holder_name,
           read.institution,
           read.monthly_income_usd != null ? `~$${Math.round(read.monthly_income_usd)}/month` : null,
           read.months_covered != null ? `${read.months_covered} mo` : null
        ]
           .filter(Boolean)
           .join(' · ')
      : `couldn’t read it${read?.problem ? ` (${read.problem})` : ''}`;
   const warn = read?.warnings?.length ? `\n⚠️ ${read.warnings.join('; ')}` : '';
   await note(`🔓 Their password opened the PDF${stillLocked ? ' (another file is still locked)' : ''}. 📄 ${what}${warn}`);
   return { done: 'unlocked', readable: !!read?.readable };
}

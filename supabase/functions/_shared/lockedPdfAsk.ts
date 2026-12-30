// Proof of income sent as a password-locked PDF (George, 2026-11-30: "when there's something password protected
// they need to tell us something to unlock it or unlock it themselves, give them a link to an unlocking website
// and then tell them to resend it in the Messenger chat").
//
// Right after the pre-screening card is posted (or when the person signs up, if they did it before), they get one
// Messenger message: reply with the password (George, 2026-12-01: "ask for a password, use it, if it doesn't work,
// ask them to open it up and send screenshots"), or if they don't know it, open it and send screenshots. For the
// next few days a PDF or photo they send in the chat becomes a proof-of-income document with the usual checks
// (messengerPhotoIntake.ts: users.messenger_photo_intake_until). A reply that looks like the password is hidden
// before anything stores it (pdfPasswordReply.ts: only "🔒 password sent (hidden)" is saved or forwarded) and tried
// on the PDF once, in memory — even if the team already said ❌ (the read still lands under the card; a rejected
// person is never messaged). A password that opens nothing → they're asked to open the PDF themselves and send
// screenshots of every page in the chat (askForScreenshots). Their other replies in the 2 days after the ask are
// copied under the card.
//
// Since 2026-12-16 the screenshots go through their website link (sendLink.ts), not the chat; `url` null = old words.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { openLockedPdf, readIncomeProof, readPdfInfo } from './incomeDocs.ts';
import { photoReaderFor } from './photoReader.ts';
import { refuseUnreadFor } from './unreadPhotos.ts';
import { loadIncomeDefinitions } from './incomeDefinitions.ts';
import { asOpened } from './lockedPdfs.ts';
import { type LatePapers, latePapersOf } from './latePapers.ts';
import { type Lang, langOf } from './messengerIncomeDocReply.ts';
import { looksLikePasswordReply } from './pdfPasswordShape.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { sendLinkFor } from './sendLink.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import { MESSENGER_CHAT_URL } from './whatsappFirst.ts';

const DAY = 86_400_000;
/** How long a PDF / photo they send in the chat is taken as their proof. */
export const INTAKE_DAYS = 3;
/** How long what they type is copied under the card (a password, "I don't know it"…). */
export const REPLY_WINDOW_MS = 2 * DAY;

/** A PDF (by type, name or its first bytes) that needs a password to open. Pure. */
export const isLockedPdf = (f: { name?: string | null; mime?: string | null; bytes: Uint8Array }) => {
   const head = String.fromCharCode(...f.bytes.subarray(0, 5));
   const pdf = f.mime === 'application/pdf' || /\.pdf$/i.test(f.name ?? '') || head === '%PDF-';
   return pdf && readPdfInfo(f.bytes).encrypted;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || 'there';

/** "Screenshot every page and add them here 👉 link", or in the chat when there is no link. Pure. */
export const pagesHere = (lang: Lang, url: string | null, inChat: string) =>
   !url
      ? inChat
      : {
           en: `Open the PDF on your phone, screenshot every page and add them here 📸 👉 ${url}`,
           // FIL: native check
           fil: `Buksan ang PDF sa phone mo, i-screenshot ang bawat page at i-add dito 📸 👉 ${url}`,
           // ID: native check
           id: `Buka PDF-nya di HP-mu, screenshot setiap halaman lalu tambahkan di sini 📸 👉 ${url}`
        }[lang];

/** Why it is safe to send the password. Only what is true: the opened copy of the file stays with the team, so no word on deleting. Pure. */
export const PASSWORD_SAFE: Record<Lang, string> = {
   en: 'It is only the file’s own password, never your PIN or bank login. We only use it to open this file. We never share it outside our team. 🤝',
   // FIL: native check
   fil: 'Password lang ito ng file, hindi ang PIN o bank login mo. Gagamitin lang namin ito para buksan ang file. Hindi namin ito ibibigay sa kahit sino sa labas ng team namin. 🤝',
   // ID: native check
   id: 'Ini hanya kata sandi file-nya, bukan PIN atau login bank kamu. Hanya kami pakai untuk membuka file ini. Tidak pernah kami bagikan ke luar tim kami. 🤝'
};
/** Where to find it: GCash's own rule, the same words as on /documents. Not for Indonesia. */
const GCASH_HINT: Record<Lang, string[]> = {
   en: ['From GCash? It is your surname in small letters + the last 4 digits of your number. Example: delacruz1234'],
   // FIL: native check
   fil: ['Galing sa GCash? Apelyido mo sa maliliit na letra + huling 4 na numero ng number mo. Halimbawa: delacruz1234'],
   id: []
};

/** The Messenger message, in their language. Pure. */
export const lockedPdfText = (name: string, lang: Lang, url: string | null = null) => {
   const first = firstName(name);
   if (lang === 'fil')
      return [
         `Hi ${first}! 🔒 Naka-lock ng password ang PDF na pinadala mo bilang proof of income, kaya hindi namin ito mabuksan.`,
         '',
         `1️⃣ I-reply dito ang password ng PDF 🔑`,
         ...GCASH_HINT.fil,
         `2️⃣ Hindi mo alam ang password? ${pagesHere(lang, url, 'Buksan ang PDF sa phone mo at i-send dito sa chat na ito ang screenshots ng bawat page 📸')}`,
         '',
         PASSWORD_SAFE.fil,
         '',
         'Salamat! 🦛'
      ].join('\n');
   if (lang === 'id')
      return [
         `Hai ${first}! 🔒 PDF bukti penghasilan yang kamu kirim dikunci dengan kata sandi, jadi tidak bisa kami buka.`,
         '',
         `1️⃣ Balas di sini dengan kata sandi PDF-nya 🔑`,
         `2️⃣ Tidak tahu kata sandinya? ${pagesHere(lang, url, 'Buka PDF-nya di HP-mu lalu kirim screenshot setiap halaman ke chat ini 📸')}`,
         '',
         PASSWORD_SAFE.id,
         '',
         'Terima kasih! 🦛'
      ].join('\n');
   return [
      `Hi ${first}! 🔒 The PDF you sent as proof of income is locked with a password, so we can’t open it.`,
      '',
      `1️⃣ Reply here with the PDF’s password 🔑`,
      ...GCASH_HINT.en,
      `2️⃣ Don’t know the password? ${pagesHere('en', url, 'Open the PDF on your phone and send us screenshots of every page here in this chat 📸')}`,
      '',
      PASSWORD_SAFE.en,
      '',
      'Thank you! 🦛'
   ].join('\n');
};

/** Their password opened one PDF and another is still locked. Pure. */
export const ONE_STILL_LOCKED: Record<Lang, (first: string) => string> = {
   en: (f) => `Thank you, ${f}! That password opened one PDF ✅ Another one is still locked 🔒 Reply here with its password 🔑 ${PASSWORD_SAFE.en}`,
   // FIL: native check
   fil: (f) => `Salamat, ${f}! Nabuksan ng password ang isang PDF ✅ May isa pang naka-lock 🔒 I-reply dito ang password nito 🔑 ${PASSWORD_SAFE.fil}`,
   // ID: native check
   id: (f) => `Terima kasih, ${f}! Kata sandinya membuka satu PDF ✅ Satu lagi masih terkunci 🔒 Balas di sini dengan kata sandinya 🔑 ${PASSWORD_SAFE.id}`
};

/**
 * Every file under its own name. Passwords are matched to files by name, so two files called "statement.pdf" would
 * otherwise count as opened when only one was. Pure.
 */
export const withOwnNames = <T extends { path: string; name?: string | null }>(files: readonly T[]): Array<T & { name: string }> => {
   const used = new Set<string>();
   return files.map((f) => {
      const name = f.name || f.path.split('/').pop() || 'file';
      const dot = name.lastIndexOf('.');
      const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
      let own = name;
      for (let n = 2; used.has(own); n++) own = `${stem} (${n})${ext}`;
      used.add(own);
      return { ...f, name: own };
   });
};

/** The one reminder, when the PDF is still locked and nothing came. Pure. */
export const lockedPdfReminder = (name: string, lang: Lang, url: string | null = null) => {
   const first = firstName(name);
   return {
      en: [
         `Hi ${first}! 🔒 Your PDF is still locked, so we can’t finish checking your proof of income.`,
         '',
         'Reply here with its password 🔑',
         ...GCASH_HINT.en,
         '',
         PASSWORD_SAFE.en,
         '',
         `Don’t know it? ${pagesHere('en', url, 'Open the PDF on your phone and send us screenshots of every page here in this chat 📸')}`
      ],
      // FIL: native check
      fil: [
         `Hi ${first}! 🔒 Naka-lock pa rin ang PDF mo, kaya hindi pa namin matapos ang pag-check sa proof of income mo.`,
         '',
         'I-reply dito ang password nito 🔑',
         ...GCASH_HINT.fil,
         '',
         PASSWORD_SAFE.fil,
         '',
         `Hindi mo alam? ${pagesHere('fil', url, 'Buksan ang PDF sa phone mo at i-send dito sa chat na ito ang screenshots ng bawat page 📸')}`
      ],
      // ID: native check
      id: [
         `Hai ${first}! 🔒 PDF-mu masih terkunci, jadi kami belum bisa selesai memeriksa bukti penghasilanmu.`,
         '',
         'Balas di sini dengan kata sandinya 🔑',
         '',
         PASSWORD_SAFE.id,
         '',
         `Tidak tahu? ${pagesHere('id', url, 'Buka PDF-nya di HP-mu lalu kirim screenshot setiap halaman ke chat ini 📸')}`
      ]
   }[lang].join('\n');
};

/** A password that didn't open the PDF (or one we couldn't use): open it yourself and send screenshots. Pure. */
export const SCREENSHOTS_TEXT: Record<Lang, string> = {
   en: 'Sorry, we couldn’t open your PDF with that password 🙏 Please open the PDF on your phone and send us screenshots of every page here in this chat 📸',
   fil: 'Pasensya, hindi namin nabuksan ang PDF mo gamit ang password na iyan 🙏 Pakibuksan ang PDF sa phone mo at i-send dito sa chat na ito ang screenshots ng bawat page 📸',
   id: 'Maaf, PDF-mu tidak bisa kami buka dengan kata sandi itu 🙏 Tolong buka PDF-nya di HP-mu lalu kirim screenshot setiap halaman ke chat ini 📸'
};

/** The same with their website link. Pure. */
export const screenshotsText = (lang: Lang, url: string | null) =>
   !url
      ? SCREENSHOTS_TEXT[lang]
      : `${{ en: 'Sorry, we couldn’t open your PDF with that password 🙏', fil: 'Pasensya, hindi namin nabuksan ang PDF mo gamit ang password na iyan 🙏', id: 'Maaf, PDF-mu tidak bisa kami buka dengan kata sandi itu 🙏' }[lang]} ${pagesHere(lang, url, '')}`;

/**
 * A password typed in chat for an income document (incomeDocPassword.ts: its password box is on /documents): we
 * never tried it, so say where to type it, or send screenshots here. Pure.
 */
export const TYPE_ON_SITE_TEXT: Record<Lang, string> = {
   en: 'For your safety, we don’t use passwords sent in chat 🙏 Tap below and type your PDF’s password on the Moodeng website 🔑 Don’t know it? Open the PDF on your phone and send us screenshots of every page here in this chat 📸',
   fil: 'Para sa safety mo, hindi namin ginagamit ang password na pinadala sa chat 🙏 I-tap sa baba at i-type ang password ng PDF mo sa Moodeng website 🔑 Hindi mo alam? Buksan ang PDF sa phone mo at i-send dito sa chat na ito ang screenshots ng bawat page 📸',
   id: 'Demi keamananmu, kata sandi yang dikirim lewat chat tidak kami pakai 🙏 Ketuk di bawah dan ketik kata sandi PDF-mu di situs Moodeng 🔑 Tidak tahu? Buka PDF-nya di HP-mu lalu kirim screenshot setiap halaman ke chat ini 📸'
};
/** The same with their website link for the screenshots. Pure. */
export const typeOnSiteText = (lang: Lang, url: string | null) => {
   if (!url) return TYPE_ON_SITE_TEXT[lang];
   const unknown = { en: 'Don’t know it?', fil: 'Hindi mo alam?', id: 'Tidak tahu?' }[lang];
   return `${TYPE_ON_SITE_TEXT[lang].split(unknown)[0]}${unknown} ${pagesHere(lang, url, '')}`;
};
const TYPE_ON_SITE_CARD: Record<Lang, { title: string; button: string }> = {
   en: { title: 'Type the PDF’s password here 👇', button: 'Type the password' },
   fil: { title: 'Dito i-type ang password ng PDF 👇', button: 'I-type ang password' },
   id: { title: 'Ketik kata sandi PDF di sini 👇', button: 'Ketik kata sandi' }
};
const DOCUMENTS_URL = 'https://moodeng.app/documents';

/**
 * Asks them on Messenger to open the locked PDF themselves and add screenshots on their website link, and keeps their
 * chat open so any they send there instead are still read as proof of income (messengerPhotoIntake.ts). `where: 'site'` = an income
 * document: its password is typed on /documents (a button), screenshots as the other way. True if the message
 * went out. Never throws.
 */
export async function askForScreenshots(
   svc: SupabaseClient,
   userIds: string[],
   psid: string | null | undefined,
   lang: Lang,
   where: 'chat' | 'site' = 'chat'
): Promise<boolean> {
   try {
      const url = await sendLinkFor(svc, userIds[0]);
      const message =
         where === 'site'
            ? { text: typeOnSiteText(lang, url), card: { title: TYPE_ON_SITE_CARD[lang].title, button: { title: TYPE_ON_SITE_CARD[lang].button, url: DOCUMENTS_URL } } }
            : { text: screenshotsText(lang, url) };
      const sent = await sendMessengerMessage(psid, { ...message, answers: true }).catch(() => ({ ok: false }));
      if (!sent.ok) return false;
      if (userIds.length) {
         await svc
            .from('users')
            .update({ messenger_photo_intake_until: new Date(Date.now() + INTAKE_DAYS * DAY).toISOString() })
            .in('id', userIds);
      }
      return true;
   } catch (err) {
      console.error('locked pdf: screenshots ask failed', err instanceof Error ? err.message : err);
      return false;
   }
}

type Card = { chat?: number | string; msg?: number } | null;
type PsGrade = {
   pdf_locked?: boolean;
   pdf_unlock_asked_at?: string | null;
   pdf_unlock_reminded_at?: string | null;
   pdf_unlocked_at?: string | null;
   /** The files a typed password has opened (paths, never the password). */
   pdf_opened?: string[] | null;
   late_papers?: LatePapers | null;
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
      const text = lockedPdfText(row.name, langOf(u?.preferred_locale, u?.market), await sendLinkFor(svc, row.user_id));
      // Marked first, so a second grade running at the same time doesn't send it twice.
      const asked = new Date().toISOString();
      const { data: claimed } = await svc
         .from('pre_screenings')
         .update({ grade: { ...row.grade, pdf_unlock_asked_at: asked } })
         .eq('id', row.id)
         .is('grade->>pdf_unlock_asked_at', null)
         .select('id');
      if (!claimed?.length) return;

      const sent = await sendMessengerMessage(u?.messenger_psid, { text, label: 'locked_pdf_ask' }).catch(() => ({ ok: false, reason: 'error' }));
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
         body: 'Open Messenger to see how to fix it.',
         url: MESSENGER_CHAT_URL,
         tag: 'prescreen-pdf-locked'
      })).catch(() => null);
      const pushed = Boolean(push && (push as { sent?: number }).sent);
      await note(
         `🔒 Proof of income is a password-locked PDF — asked them on Messenger${pushed ? ' (+ push)' : ''} to reply with the password, or open it and send screenshots. A password they type is tried on the PDF and never shown or kept; if it doesn't open it, they're asked for screenshots. Screenshots or files they send there are checked automatically; their other replies in the next 2 days show up here.`
      );
   } catch (err) {
      console.error('locked pdf ask failed', err instanceof Error ? err.message : err);
   }
}

const HOUR = 3_600_000;
/** No password this long after the ask: one reminder. Before 23 hours, while Messenger still lets us write to them. */
export const REMIND_AFTER_MS = 4 * HOUR;
export const REMIND_BEFORE_MS = 23 * HOUR;

type RemindRow = PsRow & { status?: string | null; graded_at?: string | null; income_files?: unknown };
/** Still locked, asked a while ago, nobody decided, not reminded, and no other paper came since. Pure. */
export const lockedPdfReminderDue = (row: RemindRow, now: number): boolean => {
   const g = row.grade;
   const at = Date.parse(g?.pdf_unlock_asked_at ?? '');
   if (!row.user_id || row.team_decision || !g?.pdf_locked || g.pdf_unlocked_at || g.pdf_unlock_reminded_at || !Number.isFinite(at)) return false;
   if (now - at < REMIND_AFTER_MS || now - at >= REMIND_BEFORE_MS) return false;
   // Another locked PDF is no answer: they may have sent the same file again.
   const alsoLocked = new Set((g.late_papers?.files ?? []).filter((f) => f.locked).map((f) => f.path));
   return !latePapersOf(row.income_files).some((f) => Date.parse(f.added_at ?? '') > at && !alsoLocked.has(f.path));
};

/**
 * The sweep (preScreeningAsk.preScreeningSweep, daytime only): one reminder to each person whose PDF is still locked,
 * and one line under their card. Returns who. Dry = says who, sends and saves nothing. Never throws.
 */
export async function remindLockedPdfs(svc: SupabaseClient, opts: { dry?: boolean; now?: number } = {}): Promise<string[]> {
   const now = opts.now ?? Date.now();
   const out: string[] = [];
   try {
      const { data, error } = await svc
         .from('pre_screenings')
         .select('id, name, user_id, team_decision, team_card, grade, status, graded_at, income_files')
         .is('team_decision', null)
         .eq('status', 'graded')
         .eq('grade->>pdf_locked', 'true')
         .gte('grade->>pdf_unlock_asked_at', new Date(now - REMIND_BEFORE_MS).toISOString())
         .limit(20);
      if (error) throw new Error(error.message);
      for (const row of ((data ?? []) as RemindRow[]).filter((r) => lockedPdfReminderDue(r, now))) {
         // A paper sent on the website or in the chat since the ask: they are on it, no reminder.
         const { data: docs, error: docsError } = await svc
            .from('income_documents')
            .select('id')
            .eq('user_id', row.user_id!)
            .gte('created_at', row.grade!.pdf_unlock_asked_at!)
            .limit(1);
         if (docsError || docs?.length) continue;
         // Opened since, or before the grade that called it locked: there is nothing left to ask them for.
         const { data: pdfs, error: pdfsError } = await svc.from('locked_pdfs').select('open_path').eq('user_id', row.user_id!).eq('bucket', 'pre-screenings');
         if (pdfsError || (pdfs?.length && pdfs.every((p: { open_path: string | null }) => p.open_path))) continue;
         if (opts.dry) {
            out.push(row.name);
            continue;
         }
         // Marked first and only on the grade we read: never twice, and never over a password that opened it meanwhile.
         const { data: claimed } = await svc
            .from('pre_screenings')
            .update({ grade: { ...row.grade, pdf_unlock_reminded_at: new Date(now).toISOString() } })
            .eq('id', row.id)
            .eq('status', 'graded')
            .eq('graded_at', row.graded_at ?? '')
            .is('team_decision', null)
            .is('grade->>pdf_unlocked_at', null)
            .is('grade->>pdf_unlock_reminded_at', null)
            .select('id');
         if (!claimed?.length) continue;
         const { data: user } = await svc.from('users').select('messenger_psid, preferred_locale, market').eq('id', row.user_id!).maybeSingle();
         const u = user as { messenger_psid: string | null; preferred_locale: string | null; market: string | null } | null;
         const text = lockedPdfReminder(row.name, langOf(u?.preferred_locale, u?.market), await sendLinkFor(svc, row.user_id!));
         const sent = await sendMessengerMessage(u?.messenger_psid, { text, label: 'locked_pdf_reminder' }).catch(() => ({ ok: false, reason: 'error' }));
         if (sent.ok) out.push(row.name);
         const card = row.team_card;
         if (card?.chat && card.msg) {
            await sendTelegramMessage(
               card.chat,
               sent.ok
                  ? '🔒 Their PDF is still locked, so we reminded them on Messenger. Not approved until someone can read it.'
                  : `🔒 Their PDF is still locked, and the Messenger reminder didn’t go through (${(sent as { reason?: string }).reason ?? 'failed'}). Send it yourself:\n\n${text}`,
               { replyToMessageId: card.msg }
            ).catch(() => undefined);
         }
      }
   } catch (err) {
      console.error('locked pdf reminder failed', err instanceof Error ? err.message : err);
   }
   return out;
}

/** A password they send in the 2 days after the ask is tried on the PDF, even after a ❌. Pure. */
export const passwordTriable = (row: Pick<PsRow, 'grade'> | null, now: number) => {
   const at = row?.grade?.pdf_unlock_asked_at ? Date.parse(row.grade.pdf_unlock_asked_at) : NaN;
   return !!row && Number.isFinite(at) && now - at < REPLY_WINDOW_MS;
};

/** They were asked for the password / screenshots in the last 2 days and nobody said no yet. Pure. */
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

export const WORKED: Record<Lang, (first: string) => string> = {
   en: (f) => `Thank you ${f}! 🔓 That password worked, we can read your PDF now.`,
   fil: (f) => `Salamat ${f}! 🔓 Gumana ang password, nabasa na namin ang PDF mo.`,
   id: (f) => `Terima kasih ${f}! 🔓 Passwordnya berhasil, PDF-mu sudah bisa kami baca.`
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
export type Regrade = (svc: SupabaseClient, id: string, opts: { quiet: boolean; passwords: Record<string, string> }) => Promise<unknown>;
const gradeAgain: Regrade = (svc, id, opts) =>
   import('./preScreening.ts').then(({ gradePreScreening }) => gradePreScreening(svc, id, Deno.env.get('DEEPSEEK_API_KEY'), opts));

export async function tryPdfPassword(svc: SupabaseClient, id: string, text: string, regradeWith: Regrade = gradeAgain) {
   // Only a text the gate hid may be tried (so a text that opens the file was never stored anywhere).
   if (!looksLikePasswordReply(text)) return { done: 'not_a_password' };
   const { data } = await svc.from('pre_screenings').select('id, name, user_id, team_decision, team_card, grade, income_files').eq('id', id).maybeSingle();
   const row = data as (PsRow & { income_files: Array<{ path: string; name: string; mime: string }> | null }) | null;
   if (!row?.user_id || !passwordTriable(row, Date.now()) || row.grade?.pdf_unlocked_at) return { done: 'skip' };
   // ❌ already: still read the PDF for the team, but never message them (rejected is final).
   const rejected = row.team_decision === 'not_fit';
   const files = await Promise.all(
      withOwnNames(row.income_files ?? []).map(async (f) => {
         const d = await svc.storage.from('pre-screenings').download(f.path);
         if (d.error || !d.data) return null;
         // One that was opened before is read from its copy: only what is really still locked needs this password.
         return await asOpened(svc, 'pre-screenings', f.path, { path: f.path, name: f.name, mime: f.mime || d.data.type || 'application/pdf', bytes: new Uint8Array(await d.data.arrayBuffer()) });
      })
   );
   const got = files.filter((f): f is NonNullable<typeof f> => !!f);
   const locked = got.filter((f) => isLockedPdf(f));
   if (!locked.length) return { done: 'no_locked_file' };
   const guesses = passwordGuesses(text);
   const opened: Array<{ path: string; name: string; password: string }> = [];
   for (const f of locked) {
      const pw = await openLockedPdf(f.bytes, guesses);
      if (pw) opened.push({ path: f.path, name: f.name, password: pw });
   }
   // The income_definitions setting (incomeDefinitions.ts), read next to the account; only the read below uses it.
   const definitions = loadIncomeDefinitions(svc);
   const { data: user } = await svc.from('users').select('messenger_psid, preferred_locale, market').eq('id', row.user_id).maybeSingle();
   const u = user as { messenger_psid: string | null; preferred_locale: string | null; market: string | null } | null;
   const lang = langOf(u?.preferred_locale, u?.market);
   const card = row.team_card;
   const note = (t: string) =>
      card?.chat && card.msg ? sendTelegramMessage(card.chat, t, { replyToMessageId: card.msg }).catch(() => undefined) : Promise.resolve(undefined);

   if (!opened.length) {
      if (rejected) await note('🔒 What they sent didn’t open the PDF (they’re ❌, not messaged).');
      else {
         const asked = await askForScreenshots(svc, [row.user_id], u?.messenger_psid, lang);
         await note(
            asked
               ? '🔒 What they sent didn’t open the PDF — asked them on Messenger to open it and send screenshots of every page.'
               : `🔒 What they sent didn’t open the PDF, and Messenger didn’t go through — ask them yourself:\n\n${screenshotsText(lang, await sendLinkFor(svc, row.user_id))}`
         );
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
      got.map((f) => (pwOf.has(f.name) ? { ...f, password: pwOf.get(f.name) } : f)),
      { ...((await definitions) ? { definitions: true } : {}), ...(await photoReaderFor(svc)), ...(await refuseUnreadFor(svc)) }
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
            pdf_opened: opened.map((o) => o.path),
            ...(read ? { income: { ...income, read, note: 'Opened with the password they sent on Messenger.' } } : {})
         }
      })
      .eq('id', row.id);
   if (!rejected) {
      const text = (stillLocked ? ONE_STILL_LOCKED : WORKED)[lang](firstName(row.name));
      const told = await sendMessengerMessage(u?.messenger_psid, { text, answers: true }).catch(() => ({ ok: false }));
      // The other file was asked for just now: a password for it that does not work gets an answer (lockedPdfChat.ts).
      if (stillLocked && told.ok) {
         const paths = locked.filter((f) => !pwOf.has(f.name)).map((f) => f.path);
         await svc.from('locked_pdfs').update({ asked_at: at }).eq('bucket', 'pre-screenings').in('path', paths).is('opened_at', null);
      }
   }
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
   // Nobody decided yet: a fresh card follows (score, summary and ⚠️ lines all redone with the opened PDF).
   const recard = !row.team_decision;
   await note(
      `🔓 Their password opened the PDF${stillLocked ? ' (another file is still locked)' : ''}${rejected ? ' (they’re ❌, not messaged)' : ''}. 📄 ${what}${warn}${recard ? '\n🔄 Re-grading with it — a fresh card follows.' : ''}`
   );
   // The old card was graded without the PDF ("unreadable", "no proof of income"): grade again with the password,
   // in memory only (the grade keeps pdf_unlocked_at, so no second ask). Decided already → quietly, no new card.
   const regrade = regradeWith(svc, row.id, { quiet: !recard, passwords: Object.fromEntries(pwOf) }).catch((err) =>
      console.error('locked pdf: re-grade failed', err instanceof Error ? err.message : err)
   );
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(regrade);
   else await regrade;
   return { done: 'unlocked', readable: !!read?.readable };
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

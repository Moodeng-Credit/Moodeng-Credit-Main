// A locked PDF's password on Messenger, both ways (lockedPdfs.ts does the opening):
//   askPdfPassword   a file nothing opens: one message, once per file. A proof link has its own box for it, so that message
//                    sends them to their page and never asks for a password in the chat (George, 2026-12-27: somebody got
//                    "reply here with the password" and "don't send the password in chat" 4 minutes apart). A pre-screening
//                    file has no page with a box yet, so there the chat is still the place.
//   tryChatPassword  kyc-cross-check {"pdf_password_user": id, "text"}: what they typed, asked or not, is tried on every
//                    file of theirs that waits. Opened → the copy without a password is saved, the file is read, the
//                    team and the borrower are told. Nothing opens → screenshots, only if we had asked.
// The text is used once, in memory: never stored, logged, posted or returned.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { incomeDocPasswordDeps } from './incomeDocPassword.ts';
import { askForScreenshots, INTAKE_DAYS, PASSWORD_SAFE, pagesHere, WORKED } from './lockedPdfAsk.ts';
import { type LockedRow, type PdfBucket, waitingPdfs } from './lockedPdfRows.ts';
import { tryOnWaiting } from './lockedPdfs.ts';
import { type Lang, langOf } from './messengerIncomeDocReply.ts';
import { looksLikePasswordReply } from './pdfPasswordShape.ts';
import { HOUR_MIN, sayOnce, unsay } from './sayOnce.ts';
import { sendLinkFor } from './sendLink.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

const DAY = 86_400_000;
/** After our ask, a password that opens nothing gets an answer for this long. */
const ASKED_WINDOW_MS = 3 * DAY;

const ASK_TEXT: Record<Lang, (first: string, url: string | null) => string> = {
   en: (f, url) =>
      `Hi ${f}! 🔒 A PDF you sent us has a password. Reply here with the password 🔑 and we’ll open it. ${PASSWORD_SAFE.en}\n\nDon’t know it? ${pagesHere('en', url, 'Open the PDF on your phone and send screenshots of every page here 📸')}`,
   fil: (f, url) =>
      `Hi ${f}! 🔒 May password ang PDF na pinadala mo. I-reply dito ang password 🔑 at kami na ang magbubukas. ${PASSWORD_SAFE.fil}\n\nHindi mo alam? ${pagesHere('fil', url, 'Buksan ang PDF sa phone mo at i-send dito ang screenshots ng bawat page 📸')}`,
   id: (f, url) =>
      `Hai ${f}! 🔒 PDF yang kamu kirim pakai kata sandi. Balas di sini dengan kata sandinya 🔑 dan kami yang buka. ${PASSWORD_SAFE.id}\n\nTidak tahu? ${pagesHere('id', url, 'Buka PDF-nya di HP-mu lalu kirim screenshot setiap halaman ke sini 📸')}`
};

/** A proof-link file: the box on their own page takes it (LockedPdfBox: the GCash number, the password or screenshots). */
const PAGE_TEXT: Record<Lang, (first: string, url: string) => string> = {
   en: (f, url) =>
      `Hi ${f}! 🔒 The PDF you sent is locked, so we can’t open it yet. Open your page and help us open it there 👉 ${url}\n\nNot working? Add screenshots of every page there 📸 Please don’t send a password in this chat.`,
   // FIL: native check
   fil: (f, url) =>
      `Hi ${f}! 🔒 Naka-lock ang PDF na pinadala mo, kaya hindi pa namin ito mabuksan. Buksan ang page mo at doon mo kami tulungang buksan ito 👉 ${url}\n\nAyaw gumana? Doon mo i-add ang screenshots ng bawat page 📸 Huwag mag-send ng password dito sa chat.`,
   // ID: native check
   id: (f, url) =>
      `Hai ${f}! 🔒 PDF yang kamu kirim terkunci, jadi belum bisa kami buka. Buka halamanmu dan bantu kami membukanya di sana 👉 ${url}\n\nTidak berhasil? Tambahkan screenshot setiap halaman di sana 📸 Jangan kirim kata sandi di chat ini.`
};
/** One message an hour covers every locked file they sent through a link: the page asks for each. */
const PAGE_ASK_KEY = 'locked_link_pdf';

type Person = {
   username: string | null;
   display_name: string | null;
   messenger_psid: string | null;
   preferred_locale: string | null;
   market: string | null;
   loan_access_status: string | null;
};
const person = async (svc: SupabaseClient, userId: string): Promise<Person | null> => {
   const { data } = await svc
      .from('users')
      .select('username, display_name, messenger_psid, preferred_locale, market, loan_access_status')
      .eq('id', userId)
      .maybeSingle();
   return data as Person | null;
};
const nameOf = (u: Person | null) => u?.display_name?.trim() || (u?.username ? `@${u.username}` : 'Someone');
const firstOf = (u: Person | null) => u?.display_name?.trim().split(/\s+/)[0] || 'there';

/** Their own page for this link, or null (not found: the chat words are used). */
const proofPage = async (svc: SupabaseClient, requestId: string): Promise<string | null> => {
   const { data } = await svc.from('proof_requests').select('token').eq('id', requestId).maybeSingle();
   const token = (data as { token?: string | null } | null)?.token;
   return token ? `https://moodeng.app/proof/${token}` : null;
};

/** Ask once per file. Returns what happened, for the team's line. Never throws. */
export async function askPdfPassword(svc: SupabaseClient, userId: string, bucket: PdfBucket, paths: string[]): Promise<string> {
   const byHand = 'Ask them for the password or screenshots.';
   try {
      const u = await person(svc, userId);
      if (!u || u.loan_access_status === 'rejected') return '';
      if (!u.messenger_psid) return byHand;
      const { data: claimed } = await svc
         .from('locked_pdfs')
         .update({ asked_at: new Date().toISOString() })
         .eq('bucket', bucket)
         .in('path', paths)
         .is('asked_at', null)
         .is('opened_at', null)
         .select('path, source_id');
      if (!claimed?.length) return 'We already asked them for the password.';
      const lang = langOf(u.preferred_locale, u.market);
      const mine = claimed as Array<{ path: string; source_id: string | null }>;
      const request = bucket === 'proof-requests' ? mine[0].source_id : null;
      const page = request ? await proofPage(svc, request) : null;
      /** Not told after all: the next read may ask about these (never touches a file asked about earlier). */
      const notAsked = () =>
         svc
            .from('locked_pdfs')
            .update({ asked_at: null })
            .eq('bucket', bucket)
            .in('path', mine.map((r) => r.path));
      if (page && !(await sayOnce(svc, u.messenger_psid, PAGE_ASK_KEY, HOUR_MIN))) {
         await notAsked();
         return 'We already asked in the last hour to open their locked files on their page. It takes this one too.';
      }
      const text = page ? PAGE_TEXT[lang](firstOf(u), page) : ASK_TEXT[lang](firstOf(u), await sendLinkFor(svc, userId));
      const sent = await sendMessengerMessage(u.messenger_psid, { text, answers: true, label: 'pdf_password_ask' });
      if (!sent.ok) {
         await notAsked();
         if (page) await unsay(svc, u.messenger_psid, PAGE_ASK_KEY);
         return byHand;
      }
      // Screenshots they still send in the chat count as their proof (messengerPhotoIntake.ts).
      await svc.from('users').update({ messenger_photo_intake_until: new Date(Date.now() + INTAKE_DAYS * DAY).toISOString() }).eq('id', userId);
      return page
         ? 'We asked them on Messenger to open it on their page (password or screenshots).'
         : 'We asked them for the password on Messenger. The AI types it in when they reply.';
   } catch (err) {
      console.error('pdf password ask failed', err instanceof Error ? err.name : 'error');
      return byHand;
   }
}

const WHAT: Record<LockedRow['source'], string> = {
   statement: 'money history',
   income_doc: 'proof of income',
   pre_screening: 'pre-screening proof',
   proof_request: 'proof link file'
};
/** "money history, proof link file": which of their files. Pure. */
export const whatFiles = (rows: Array<Pick<LockedRow, 'source'>>) => [...new Set(rows.map((r) => WHAT[r.source]))].join(', ');

export type ChatTryDeps = { reread: (proofRequestId: string) => Promise<void> };

/** Never throws out of a file: one that fails leaves the others. `quiet`: another ask already answers them. */
export async function tryChatPassword(svc: SupabaseClient, userId: string, text: string, deps: ChatTryDeps, quiet = false) {
   if (!looksLikePasswordReply(text)) return { done: 'not_a_password' };
   const rows = await waitingPdfs(svc, [userId]);
   if (!rows?.length) return { done: 'nothing_waiting' };
   const opened = await tryOnWaiting(svc, rows, text);
   const u = await person(svc, userId);
   const lang = langOf(u?.preferred_locale, u?.market);
   const mayMessage = !quiet && !!u?.messenger_psid && u.loan_access_status !== 'rejected';
   const tellTeam = async (line: string) => {
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
      const chat = (data as { value?: string } | null)?.value;
      if (chat) {
         await sendTelegramMessage(chat, line, { inlineKeyboard: [[{ text: '👀 Open their page', url: `https://moodeng.app/admin/user/${userId}` }]] }).catch(() => undefined);
      }
   };
   if (!opened.length) {
      // An income document waits because its own message asked for the password.
      const asked = rows.some((r) => r.source === 'income_doc' || (r.asked_at && Date.now() - Date.parse(r.asked_at) < ASKED_WINDOW_MS));
      const told = asked && mayMessage ? await askForScreenshots(svc, [userId], u!.messenger_psid, lang) : false;
      if (!quiet) await tellTeam(`🔒 ${nameOf(u)} sent a password in the chat. It did not open their ${whatFiles(rows)}.${told ? ' We asked them for screenshots.' : ''}`);
      return { done: 'wrong_password' };
   }
   if (mayMessage) await sendMessengerMessage(u!.messenger_psid, { text: WORKED[lang](firstOf(u)), answers: true }).catch(() => undefined);
   // `quiet`: the pre-screening card already says so for its own file.
   const news = opened.map((o) => o.row).filter((r) => !quiet || r.source !== 'pre_screening');
   if (news.length) await tellTeam(`🔓 ${nameOf(u)}'s password worked. The AI opened their ${whatFiles(news)}. You can open it without a password now.`);
   const ids = (source: LockedRow['source']) => [...new Set(opened.filter((o) => o.row.source === source && o.row.source_id).map((o) => o.row.source_id!))];
   for (const id of ids('proof_request')) await deps.reread(id).catch((err) => console.error('pdf password: proof not read again', err instanceof Error ? err.name : 'error'));
   const docs = incomeDocPasswordDeps(svc, Deno.env.get('DEEPSEEK_API_KEY'));
   for (const id of ids('income_doc')) {
      // Only a document still waiting for its password is read again (reopen says no to any other).
      if (await docs.reopen(id).catch(() => false)) docs.read(id, opened.find((o) => o.row.source_id === id)!.password);
   }
   return { done: 'opened', files: opened.length };
}

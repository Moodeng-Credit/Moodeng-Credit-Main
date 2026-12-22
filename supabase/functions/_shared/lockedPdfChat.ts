// A locked PDF's password on Messenger, both ways (lockedPdfs.ts does the opening):
//   askPdfPassword   a proof-link file nothing opens: one message asking for the password (or screenshots), once per file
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
         .select('path');
      if (!claimed?.length) return 'We already asked them for the password.';
      const sent = await sendMessengerMessage(u.messenger_psid, { text: ASK_TEXT[langOf(u.preferred_locale, u.market)](firstOf(u), await sendLinkFor(svc, userId)) });
      if (!sent.ok) {
         await svc.from('locked_pdfs').update({ asked_at: null }).eq('bucket', bucket).in('path', paths);
         return byHand;
      }
      // Screenshots they still send in the chat count as their proof (messengerPhotoIntake.ts).
      await svc.from('users').update({ messenger_photo_intake_until: new Date(Date.now() + INTAKE_DAYS * DAY).toISOString() }).eq('id', userId);
      return 'We asked them for the password on Messenger. The AI types it in when they reply.';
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
   if (mayMessage) await sendMessengerMessage(u!.messenger_psid, { text: WORKED[lang](firstOf(u)) }).catch(() => undefined);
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

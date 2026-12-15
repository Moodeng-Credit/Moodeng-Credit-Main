import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type FollowupFile, readCallFollowupAnswers, WORRY_ICON } from './callFollowups.ts';
import { postDiscord } from './discord.ts';
import { copyGeminiGraded, DOCUMENT_SCANS_KEY, keepDocumentScan, loadAccountHolderName, scansFromRows } from './documentScans.ts';
import { readIncomeDoc } from './incomeDocs.ts';
import { askPdfPassword } from './lockedPdfChat.ts';
import { isLocked, openedPdf } from './lockedPdfs.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// Proof requests (see the proof_requests migration): the team asks a new applicant to back up what
// they said on the call, with one link (moodeng.app/proof/<token>). Nothing here decides — this only
//   send   tells the applicant on push / Messenger / Telegram (whichever they have) with the link
//   ping   tells the team (Telegram KYC chat + Discord #kyc) when they've sent it, with a summary; for a
//          call follow-up (call sheet Done, see callFollowups.ts) the AI's read of what they sent follows
// Both ride on kyc-cross-check: {"proof_request_send": id} and {"proof_request": id}.

const ADMIN_URL = 'https://moodeng.app/admin/proof-requests';
export const proofLink = (token: string) => `https://moodeng.app/proof/${token}`;

type Item = { id: string; kind: 'proof' | 'question'; label: string; hint?: string | null };
type Answer = { text?: string; missing?: boolean };
type FileRow = { item: string };

/** What the applicant is told when the link goes out (first time or "Ask again"). Pure. */
export const sendMessage = (items: Item[], askAgainNote: string | null) => {
   const proofs = items.filter((i) => i.kind === 'proof').length;
   const questions = items.length - proofs;
   const what = [
      proofs ? `${proofs} ${proofs === 1 ? 'document' : 'documents'}` : '',
      questions ? `${questions} ${questions === 1 ? 'question' : 'questions'}` : ''
   ]
      .filter(Boolean)
      .join(' and ');
   return askAgainNote
      ? { title: 'We need a bit more from you', body: `${askAgainNote} Tap below to add it — it only takes a minute.` }
      : {
           title: 'One more step for your loan 📎',
           body: `Thanks for the call! Please send ${what} to back up what you told us. It takes about 2 minutes, no sign-in needed.`
        };
};

/** The team's summary of a send, one line per item. Pure. */
export const summaryLines = (items: Item[], answers: Record<string, Answer>, files: FileRow[]) =>
   items.map((item) => {
      const a = answers[item.id] ?? {};
      if (item.kind === 'question') return `❓ ${item.label}\n   “${(a.text ?? '').slice(0, 200)}”`;
      const n = files.filter((f) => f.item === item.id).length;
      if (a.missing) return `⚠️ ${item.label} — can’t send: “${(a.text ?? '').slice(0, 200)}”`;
      return `📎 ${item.label} — ${n} ${n === 1 ? 'file' : 'files'}${a.text ? ` · “${a.text.slice(0, 120)}”` : ''}`;
   });

const personOf = (user: { username?: string | null; display_name?: string | null } | null, id: string) =>
   user?.display_name?.trim() || (user?.username ? `@${user.username}` : id.slice(0, 8));

/** Send the link to the applicant on every channel they have. */
export const sendProofRequest = async (supabase: SupabaseClient, id: string) => {
   const { data: row } = await supabase
      .from('proof_requests')
      .select('id, token, user_id, items, status, review, review_note')
      .eq('id', id)
      .maybeSingle();
   if (!row || row.status !== 'open') return { ok: false, error: 'not open' };
   const { data: user } = await supabase
      .from('users')
      .select('id, chat_id, notif_account_activity, messenger_psid')
      .eq('id', row.user_id)
      .maybeSingle();
   const msg = sendMessage(row.items as Item[], row.review === 'ask_again' ? row.review_note : null);
   const url = proofLink(row.token);
   const button = 'Send my proof';
   const sent: string[] = [];

   try {
      await sendPushToUser(
         supabase,
         row.user_id,
         () => ({ type: 'proof_request', title: msg.title, body: msg.body, url, tag: `proof-${row.id}` }),
         {
            urgency: 'high'
         }
      );
      sent.push('push');
   } catch (err) {
      console.error('proof request push failed', err);
   }
   const messenger = await sendMessengerMessage(user?.messenger_psid, {
      text: `${msg.title}\n${msg.body}`,
      card: { title: msg.title, button: { title: button, url } }
   });
   if (messenger.ok) sent.push('Messenger');
   if (user?.chat_id && user.notif_account_activity !== false) {
      try {
         await sendTelegramMessage(user.chat_id, `${msg.title}\n\n${msg.body}`, { inlineKeyboard: [[{ text: button, url }]] });
         sent.push('Telegram');
      } catch (err) {
         console.error('proof request telegram failed', err);
      }
   }
   await supabase.from('proof_requests').update({ sent_at: new Date().toISOString(), sent_via: sent }).eq('id', id);
   return { ok: true, sent, messenger: messenger.ok ? 'sent' : messenger.reason };
};

/** Tell the team a send came in. */
export const pingProofRequest = async (supabase: SupabaseClient, id: string) => {
   const { data: row } = await supabase
      .from('proof_requests')
      .select('id, user_id, items, answers, files, submit_count, created_by')
      .eq('id', id)
      .maybeSingle();
   if (!row) return { ok: false, error: 'not found' };
   const [{ data: user }, { data: settingRows }] = await Promise.all([
      supabase.from('users').select('username, display_name').eq('id', row.user_id).maybeSingle(),
      // The team chat and document_scans (documentScans.ts), in one query.
      supabase.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', DOCUMENT_SCANS_KEY])
   ]);
   const chat = ((settingRows ?? []) as Array<{ key: string; value: string }>).find((r) => r.key === 'kyc_alert_chat_id') ?? null;
   const scans = scansFromRows(settingRows);
   const who = personOf(user, row.user_id);
   const lines = summaryLines(row.items as Item[], (row.answers ?? {}) as Record<string, Answer>, (row.files ?? []) as FileRow[]);
   const head = `📎 Proof sent by ${who}${row.submit_count > 1 ? ` (again, #${row.submit_count})` : ''}${row.created_by ? ` · asked by ${row.created_by}` : ''}`;
   const text = [head, ...lines].join('\n');
   if (chat?.value) {
      await sendTelegramMessage(chat.value, text.slice(0, 3900), { inlineKeyboard: [[{ text: '👀 Review', url: ADMIN_URL }]] }).catch(
         (err) => console.error('proof request ping failed', err)
      );
   }
   await postDiscord(
      { embeds: [{ title: `📎 Proof sent — ${who}`, description: `${lines.join('\n').slice(0, 3800)}\n${ADMIN_URL}`, color: 0x6b55f7 }] },
      { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
   ).catch(() => undefined);

   // Any proof link (the call sheet's fixed asks or one written by hand: work ID, permit, wallet, address…):
   // the AI reads the files + answers and posts what it saw under the ping. Runs after we answer, so
   // pg_net's 30s wait never cuts it off.
   const work = postFollowupRead(supabase, row, who, chat?.value ?? null, scans);
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work);
   else await work;
   return { ok: true };
};

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

/**
 * document_scans on: Gemini gives back only its few lines, so the files of each asked item (a statement, the
 * payslips, a bill…) get one extra DeepSeek read whose only use is the copy (copyGeminiGraded: background, every
 * error swallowed, the team's read never waits for it). One read per item, so a statement and a work ID are not
 * merged into one document. Returns the started reads (tests only).
 */
export const copyProofFiles = (
   supabase: SupabaseClient,
   row: { id: string; user_id: string },
   files: FollowupFile[],
   read: typeof readIncomeDoc = readIncomeDoc
): Array<Promise<void> | null> => {
   const byItem = new Map<string, FollowupFile[]>();
   for (const f of files) byItem.set(f.item, [...(byItem.get(f.item) ?? []), f]);
   let holder: Promise<string | null> | null = null;
   return [...byItem.values()].map((group) =>
      copyGeminiGraded({ scans: true, apiKey: Deno.env.get('DEEPSEEK_API_KEY'), files: group.map(({ name, mime, bytes }) => ({ name, mime, bytes })) }, read, (doc) => {
         holder ??= loadAccountHolderName(supabase, row.user_id);
         keepDocumentScan(supabase, {
            userId: row.user_id,
            preScreeningId: null,
            origin: 'proof_request',
            slot: row.id,
            paths: group.map((f) => f.path),
            doc,
            holderName: holder,
            bytes: group.map((f) => f.bytes)
         });
      })
   );
};

/** A locked PDF of this request just opened: read everything they sent again, now with it. */
export const rereadProof = async (supabase: SupabaseClient, id: string) => {
   const [{ data: row }, { data: settingRows }] = await Promise.all([
      supabase.from('proof_requests').select('id, user_id, items, answers, files').eq('id', id).maybeSingle(),
      supabase.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', DOCUMENT_SCANS_KEY])
   ]);
   if (!row) return;
   const { data: user } = await supabase.from('users').select('username, display_name').eq('id', row.user_id).maybeSingle();
   const chat = ((settingRows ?? []) as Array<{ key: string; value: string }>).find((r) => r.key === 'kyc_alert_chat_id')?.value ?? null;
   await postFollowupRead(supabase, row, personOf(user, row.user_id), chat, scansFromRows(settingRows));
};

const postFollowupRead = async (
   supabase: SupabaseClient,
   row: { id: string; user_id: string; items: unknown; answers: unknown; files: unknown },
   who: string,
   chatId: string | null,
   scans = false
) => {
   try {
      const read = await readCallFollowupAnswers(
         supabase,
         {
            user_id: row.user_id,
            items: row.items as Item[],
            answers: (row.answers ?? {}) as Record<string, Answer>,
            files: (row.files ?? []) as Array<FileRow & { path: string }>
         },
         // document_scans on: the files Gemini reads also get a copy (off = no hook, the read as before).
         {
            ...(scans ? { downloaded: (files: FollowupFile[]) => copyProofFiles(supabase, row, files) } : {}),
            openLocked: async (path, bytes) =>
               isLocked(bytes)
                  ? await openedPdf(supabase, { bucket: 'proof-requests', path, userId: row.user_id, source: 'proof_request', sourceId: row.id, bytes })
                  : bytes,
            stillLocked: async (files) =>
               `🔒 Locked with a password: ${files.map((f) => f.name).join(', ')}. ${await askPdfPassword(supabase, row.user_id, 'proof-requests', files.map((f) => f.path))}`
         }
      );
      if (!read) {
         // Never leave the team waiting for a read that isn't coming.
         if (chatId) {
            await sendTelegramMessage(chatId, `⚠️ The AI couldn't read ${who}'s proof — please read it by hand.`, {
               inlineKeyboard: [[{ text: '👀 Review', url: ADMIN_URL }]]
            }).catch(() => undefined);
         }
         return;
      }
      await supabase.from('proof_requests').update({ ai_read: { ...read, at: new Date().toISOString() } }).eq('id', row.id);
      const text = [`${WORRY_ICON[read.worry]} AI read of ${who}'s proof (not a decision)`, ...read.lines.map((l) => `• ${l}`)].join('\n');
      if (chatId) {
         await sendTelegramMessage(chatId, text.slice(0, 3900), { inlineKeyboard: [[{ text: '👀 Review', url: ADMIN_URL }]] }).catch((err) =>
            console.error('proof AI read ping failed', err)
         );
      }
      await postDiscord(
         { embeds: [{ title: `${WORRY_ICON[read.worry]} AI read — ${who}`, description: `${read.lines.join('\n').slice(0, 3800)}\n${ADMIN_URL}`, color: 0x6b55f7 }] },
         { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
      ).catch(() => undefined);
   } catch (err) {
      console.error('proof AI read failed', err instanceof Error ? err.message : err);
   }
};

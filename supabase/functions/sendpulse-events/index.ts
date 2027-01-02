import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { adminUserUrl, OPEN_IN_ADMIN_TEXT, sendAdminCard } from '../_shared/adminCards.ts';
import { postDiscord } from '../_shared/discord.ts';
import { PAGE_INBOX_URL } from '../_shared/loanAccess.ts';
import { decideAutoMatch, MATCH_WINDOW_MS, type OpenAttempt } from '../_shared/messengerAutoMatch.ts';
import { handleInterviewMessage, handleInterviewVideo } from '../_shared/intakeInterviewWire.ts'; // HOOK: income interview
import { handleCashoutCheckinMessenger } from '../_shared/cashoutCheckinRun.ts';
import { handleCashOutMessage } from '../_shared/messengerCashOutHelp.ts';
import { handleCheckInReply } from '../_shared/repayCheckIn.ts';
import { handleBookingMessage, handleKeepSpotReply, handleMoveAsk, handleReminderNumber } from '../_shared/messengerBookingBot.ts';
import { handleReminderChannelReply } from '../_shared/callReminderChannel.ts';
import { logMessengerContact, rememberMessengerContact, saveFacebookName } from '../_shared/messengerContactLog.ts';
import { handleIncomeDocMessage } from '../_shared/messengerIncomeDocReply.ts';
import { download as downloadMessengerPhoto, handleProofKeyword, intakeExpectedPhotos, intakeMessengerPhotos, photoIntakeReason, readUnaskedPhotos } from '../_shared/messengerPhotoIntake.ts';
import { isHelpScreen, photoLabels } from '../_shared/messengerScreenHelp.ts';
import { handlePreScreeningAnswer, handlePreScreeningPhotos } from '../_shared/preScreeningAsk.ts';
import { copyUnlockReply } from '../_shared/lockedPdfAsk.ts';
import { gatePasswordReply, handleHiddenPasswordReply } from '../_shared/pdfPasswordReply.ts';
import { handleRewardMessage } from '../_shared/messengerRewardReply.ts';
import { handleReminderAnswerTap } from '../_shared/reminderAnswers.ts';
import { logWhatsAppContact, sendPulseWhatsAppInbound } from '../_shared/whatsappContactLog.ts';
import { handleSpinMessage } from '../_shared/messengerSpinReply.ts';
import { connectedText } from '../_shared/messengerStatusFollowUp.ts';
import { isSupportMessage, openMessengerTicket, relayAgentReply } from '../_shared/messengerSupport.ts';
import { handleLoanTimingMessage } from '../_shared/messengerLoanTiming.ts';
import { buildMatchSuggestionCard, messengerStuckKeyboard } from '../_shared/messengerStuckAlert.ts';
import { decideTimingMatch, TIMING_WINDOW_MS, type TimingAttempt } from '../_shared/messengerTimingMatch.ts';
import {
   getMessengerContact,
   MESSENGER_PAGE_ID,
   messengerDisplayName,
   SENDPULSE_BOT_ID,
   sendMessengerMessage,
   TIKTOK_BOT_ID
} from '../_shared/sendpulse.ts';
import { archiveEventAttachments } from '../_shared/messengerAttachmentArchive.ts';
import { metaWebhookChallenge, readMetaSecret, readPageMessage, readPageProfileName, summarizeMetaWebhook } from '../_shared/metaMessenger.ts';
import { handleMetaInbound, metaLinkDeps } from '../_shared/metaLink.ts';
import { isMetaPsid, verifyMetaSignature } from '../_shared/metaInbound.ts';
import { botAppIdsFrom, runMetaEchoes } from '../_shared/metaEchoes.ts';
import { currentNoSendPulseMode, type NoSendPulseMode, ownOnlyCovers } from '../_shared/messengerOwnOnly.ts';
import { type ReadSaveResult, runMetaReads } from '../_shared/metaReads.ts';
import { parseSendPulseEvents, type SendPulseEvent } from '../_shared/sendpulseEvents.ts';
import { type OwnInboundMode, readOwnInboundMode, runOwnInbound, sendPulseMayHandle } from '../_shared/metaInboundRun.ts';
import { runSigninInbound, signinInboundDeps } from '../_shared/messengerSignin.ts';
import { handleSigninAsk } from '../_shared/messengerSigninAsk.ts';
import { metaTaps, quickReplyAction, runOwnMenu } from '../_shared/metaMenu.ts';
import { answerMenuTap, ownMenuAnswers, readOwnMenuMode } from '../_shared/metaMenuRun.ts';
import { handleStillInterested } from '../_shared/stillInterestedCall.ts';
import { sendTelegramMessage } from '../_shared/telegram.ts';
import { openTikTokTicket } from '../_shared/tiktokSupport.ts';

// SendPulse bot webhooks → a second chance to confirm Facebook when the m.me code got lost.
//
// Set up in SendPulse → the Moodeng Credit bot → Bot settings → Webhooks, events "Bot subscription"
// and "Incoming message", URL:
//   https://<project>.supabase.co/functions/v1/sendpulse-events?secret=<SENDPULSE_EVENTS_SECRET>
// SendPulse can't send a Supabase JWT or custom headers here, so verify_jwt is off in config.toml and
// the secret in the URL is the gate. It's its own secret, not SENDPULSE_VERIFY_SECRET: request URLs
// land in Supabase's logs, and this one must not also unlock sendpulse-messenger-verify. Read from the
// SENDPULSE_EVENTS_SECRET function secret, or else from telegram_bot_settings key
// 'sendpulse_events_secret' (service-role only), so it can be set or rotated without a redeploy.
// Fail-closed: no secret configured → nothing is accepted.
//
// For each subscribe / message FROM a person:
//   0. Log it to messenger_contact_events (and fill in a known borrower's missing Facebook name), and
//      remember the person in messenger_contacts with their Facebook name — registered or not.
//      Anything they write that isn't part of the Facebook step becomes a support ticket in Discord,
//      with an automatic reply (_shared/messengerSupport.ts).
// ?relay=1 (from the widget_messages trigger, header x-relay-secret): a team reply from Discord →
// send it to the person on Messenger.
//   1. It carries an MDNG code (typed in any form, or the mdng_code their link set) → hand it to
//      sendpulse-messenger-verify, exactly as the SendPulse flows do. Catches typed codes the
//      keyword trigger missed ("mdng 7e22be"). Idempotent with the flows: whichever lands first wins.
//   2. No code, and exactly one borrower tapped "Open Messenger" on Android in the last minute →
//      connect them by timing (_shared/messengerTimingMatch.ts): Android Messenger won't take our code.
//   3. Otherwise compare the Facebook name (read back from SendPulse's API, never trusted from the
//      payload) with borrowers who tapped "Verify via Messenger" in the last 30 minutes
//      (_shared/messengerAutoMatch.ts). One strong match → confirm through the same endpoint and tell
//      the person in Messenger; anything less certain → an "Is this them?" card for the team.
// The TikTok bot (@moodeng.credit) posts to the same URL: its messages only become support tickets
// (_shared/tiktokSupport.ts). No Facebook step, codes or matching there.
// Always answers 200 so SendPulse doesn't retry; failures are logged.

const ENV_EVENTS_SECRET = Deno.env.get('SENDPULSE_EVENTS_SECRET')?.trim() ?? '';
// Sent on to sendpulse-messenger-verify, like the SendPulse flows do.
const VERIFY_SECRET = Deno.env.get('SENDPULSE_VERIFY_SECRET') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const MAX_EVENTS = 20;
const MAX_SUGGESTIONS = 3;

const json = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// deno-lint-ignore no-explicit-any
type Svc = any;

type VerifyResult = { ok?: boolean; already?: boolean; error?: string; how?: string | null };

// Same endpoint and secret the SendPulse flows use, so every confirmation follows one set of rules
// (live code, borrowers only, contact id lookup, the team's "Facebook connected" card).
const confirmCode = async (code: string, contactId: string, name: string | null): Promise<VerifyResult> => {
   try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/sendpulse-messenger-verify`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'x-sendpulse-secret': VERIFY_SECRET },
         // quiet: the SendPulse flow handling the same message already tells them if it didn't work.
         body: JSON.stringify({ code, contact_id: contactId, name, quiet: true })
      });
      return ((await res.json().catch(() => null)) as VerifyResult | null) ?? { ok: false, error: `http_${res.status}` };
   } catch (err) {
      console.error('sendpulse-events: confirm call failed', err instanceof Error ? err.message : err);
      return { ok: false, error: 'network' };
   }
};

// A code that reached our own Meta app (not SendPulse): same endpoint, told who Facebook says they are.
// quiet (the default): a code that does not work gets no reply from us, because SendPulse's flow sees the same
// message and answers. Not quiet: we tell them ourselves (see confirmOwnCode).
const confirmCodeViaMeta = async (code: string, metaPsid: string, name: string | null, quiet = true): Promise<VerifyResult> => {
   try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/sendpulse-messenger-verify`, {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'x-sendpulse-secret': VERIFY_SECRET },
         body: JSON.stringify({ code, via: 'meta', meta_psid: metaPsid, name, quiet })
      });
      return ((await res.json().catch(() => null)) as VerifyResult | null) ?? { ok: false, error: `http_${res.status}` };
   } catch (err) {
      console.error('sendpulse-events: meta confirm call failed', err instanceof Error ? err.message : err);
      return { ok: false, error: 'network' };
   }
};

// Is this code ours to answer (switch messenger_no_sendpulse)? 'on': every code. 'test': only one that belongs to a
// test account, since SendPulse's flow still answers everyone else. 'off': none.
const codeIsOurs = async (svc: Svc, code: string): Promise<boolean> => {
   const mode = await currentNoSendPulseMode();
   if (mode !== 'test') return mode === 'on';
   const { data: rows } = await svc.from('contact_verification_codes').select('user_id').eq('code', code).eq('channel', 'messenger').limit(1);
   const userId = (rows as Array<{ user_id: string }> | null)?.[0]?.user_id;
   if (!userId) return false;
   const { data: owner } = await svc.from('users').select('is_test').eq('id', userId).maybeSingle();
   return (owner as { is_test?: boolean | null } | null)?.is_test === true;
};

// Messenger with no SendPulse (switch messenger_no_sendpulse, _shared/messengerOwnOnly.ts): nobody else tells a
// person "that code didn't work", so our own confirm call does. 'test': only for a code that belongs to a test
// account, since SendPulse's flow still answers everyone else. One post reaches two of our handlers (the link
// handler, then the bot route): only the first of them answers out loud. Remembered for half a minute only,
// so the same wrong code typed again later is answered again.
const answeredAloud = new Map<string, number>();
const ALOUD_ONCE_MS = 30_000;
const confirmOwnCode = async (svc: Svc, code: string, metaPsid: string, name: string | null): Promise<VerifyResult> => {
   const key = `${metaPsid}:${code}`;
   const aloud = Date.now() - (answeredAloud.get(key) ?? 0) > ALOUD_ONCE_MS && (await codeIsOurs(svc, code));
   if (aloud) {
      if (answeredAloud.size > 500) answeredAloud.clear();
      answeredAloud.set(key, Date.now());
   }
   return confirmCodeViaMeta(code, metaPsid, name, !aloud);
};

// A chat we only know by its Facebook id is confirmed as our own app; any other through SendPulse's contact id.
const confirmFor = (code: string, contactId: string, name: string | null): Promise<VerifyResult> =>
   isMetaPsid(contactId) ? confirmCodeViaMeta(code, contactId, name) : confirmCode(code, contactId, name);

const kycChat = async (svc: Svc) => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   return (data as { value?: string } | null)?.value ?? null;
};

type Borrower = {
   id: string;
   username: string | null;
   display_name: string | null;
   email: string | null;
   user_role: string | null;
   account_status: string | null;
   messenger_verified_at: string | null;
   is_test?: boolean | null;
};
// What the matching needs from an event: when it happened, and the name Meta gave with it (our own route only).
type MatchEvent = { at: number; contactName?: string | null };
// testOnly: the switch messenger_no_sendpulse is on 'test', so only test accounts may be connected this way.
type MatchOpts = { viaMeta?: boolean; testOnly?: boolean };
type Kyc = { user_id: string; full_name: string | null; first_name: string | null; last_name: string | null; session_status: string | null };
type OpenCode = { id: string; code: string; user_id: string; created_at: string; suggested_contact_id: string | null };

// Android: the borrower tapped "Open Messenger" (stamping chat_opened_at) and this chat opened within
// the minute. Returns true when it connected someone.
const matchByTiming = async (svc: Svc, event: MatchEvent, contactId: string, facebookName: string | null, opts: MatchOpts = {}): Promise<boolean> => {
   const since = new Date(event.at - TIMING_WINDOW_MS - 60 * 1000).toISOString();
   const { data: rows } = await svc
      .from('contact_verification_codes')
      .select('code, user_id, chat_opened_at, expires_at')
      .eq('channel', 'messenger')
      .is('verified_at', null)
      .gt('chat_opened_at', since);
   const live = ((rows ?? []) as Array<TimingAttempt & { expires_at: string }>).filter((r) => Date.parse(r.expires_at) > Date.now());
   if (!live.length) return false;

   // Only borrowers who can still be connected (same rules as name matching).
   const { data: users } = await svc
      .from('users')
      .select('id, username, display_name, email, user_role, account_status, messenger_verified_at, is_test')
      .in('id', [...new Set(live.map((r) => r.user_id))]);
   const eligible = new Map(
      ((users ?? []) as Borrower[])
         .filter((u) => !u.messenger_verified_at && u.user_role !== 'lender' && (!u.account_status || u.account_status === 'active'))
         .filter((u) => !opts.testOnly || u.is_test === true)
         .map((u) => [u.id, u])
   );
   const decision = decideTimingMatch(
      event.at,
      live.filter((r) => eligible.has(r.user_id))
   );
   if (decision.kind === 'ambiguous') {
      console.log(`sendpulse-events: timing match skipped, ${decision.userIds.length} borrowers tapped in the same minute`);
      return false;
   }
   if (decision.kind !== 'auto') return false;

   const borrower = eligible.get(decision.attempt.user_id)!;
   const result = await confirmFor(decision.attempt.code, contactId, facebookName);
   if (!result.ok || result.already) {
      if (!result.ok) console.error('sendpulse-events: timing confirm refused', decision.attempt.code, result.error);
      return Boolean(result.already);
   }
   const seconds = Math.max(0, Math.round((event.at - Date.parse(decision.attempt.chat_opened_at)) / 1000));
   const who = `${borrower.display_name || borrower.username || 'borrower'}${borrower.username ? ` (@${borrower.username})` : ''}`;
   const note =
      `⏱️ Matched by timing: Facebook "${facebookName ?? 'unknown name'}" opened our chat ${seconds}s after ${who} tapped ` +
      `Open Messenger (Android, no code). If the name doesn't fit, ask tech to reset their Facebook link.`;
   const chat = await kycChat(svc);
   if (chat) await sendTelegramMessage(chat, note).catch((err: unknown) => console.error('sendpulse-events: telegram note failed', err));
   await postDiscord({ content: note }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
   await sendMessengerMessage(contactId, { text: connectedText(result.how), answers: true });
   return true;
};

const matchByName = async (svc: Svc, event: MatchEvent, contactId: string, opts: MatchOpts = {}) => {
   // Already someone's Messenger line → a known borrower chatting, not a lost confirmation.
   const { data: known } = await svc.from('users').select('id').eq('messenger_psid', contactId).limit(1);
   if (known?.length) return;

   // The name comes from SendPulse's API, so a forged webhook can't pick whose name to match. On our own route
   // (a chat known only by its Facebook id) it is the name Meta gave with the message it vouched for, or the
   // one Meta's profile lookup returns.
   const contact = await getMessengerContact(contactId);
   const facebookName =
      messengerDisplayName(contact) ??
      (opts.viaMeta && isMetaPsid(contactId) ? event.contactName?.trim() || (await readPageProfileName(svc, contactId).catch(() => null)) : null);

   if (await matchByTiming(svc, event, contactId, facebookName, opts)) return;
   if (!facebookName) return;

   const since = new Date(event.at - MATCH_WINDOW_MS - 5 * 60 * 1000).toISOString();
   const { data: codes } = await svc
      .from('contact_verification_codes')
      .select('id, code, user_id, created_at, suggested_contact_id')
      .eq('channel', 'messenger')
      .is('verified_at', null)
      .gt('created_at', since);
   if (!codes?.length) return;

   const ids = (codes as OpenCode[]).map((c) => c.user_id);
   const [{ data: users }, { data: kycs }] = await Promise.all([
      svc.from('users').select('id, username, display_name, email, user_role, account_status, messenger_verified_at, is_test').in('id', ids),
      svc.from('kyc_identities').select('user_id, full_name, first_name, last_name, session_status').in('user_id', ids)
   ]);
   const userById = new Map(((users ?? []) as Borrower[]).map((u) => [u.id, u]));
   const kycByUser = new Map<string, Kyc[]>();
   for (const k of (kycs ?? []) as Kyc[]) kycByUser.set(k.user_id, [...(kycByUser.get(k.user_id) ?? []), k]);

   const present = (names: Array<string | null | undefined>) => names.filter((n): n is string => Boolean(n && n.trim()));
   const isApproved = (k: Kyc) => k.session_status?.toLowerCase() === 'approved';
   const kycNames = (u: Borrower, approved: boolean) =>
      (kycByUser.get(u.id) ?? []).filter((k) => isApproved(k) === approved).flatMap((k) => [k.full_name, [k.first_name, k.last_name].filter(Boolean).join(' ')]);
   const idNames = (u: Borrower) => present(kycNames(u, true));
   // The name of an ID check that was not approved is no more certain than one they typed.
   const typedNames = (u: Borrower) => present([u.display_name, u.email, u.username, ...kycNames(u, false)]);

   const attempts: Array<OpenAttempt & { row: OpenCode; user: Borrower }> = [];
   for (const row of codes as OpenCode[]) {
      const user = userById.get(row.user_id);
      if (!user || user.messenger_verified_at || user.user_role === 'lender') continue;
      if (user.account_status && user.account_status !== 'active') continue;
      if (opts.testOnly && user.is_test !== true) continue;
      attempts.push({ code: row.code, user_id: row.user_id, created_at: row.created_at, names: typedNames(user), idNames: idNames(user), row, user });
   }

   const decision = decideAutoMatch(facebookName, event.at, attempts);
   if (decision.kind === 'none') return;

   const chat = await kycChat(svc);

   if (decision.kind === 'auto') {
      const attempt = attempts.find((a) => a.code === decision.attempt.code)!;
      const result = await confirmFor(attempt.code, contactId, facebookName);
      if (!result.ok || result.already) {
         if (!result.ok) console.error('sendpulse-events: auto-match confirm refused', attempt.code, result.error);
         return;
      }
      const note =
         `🤝 Matched by name: Facebook "${facebookName}" ↔ ${attempt.user.display_name || attempt.user.username || 'borrower'}` +
         `${attempt.user.username ? ` (@${attempt.user.username})` : ''}. Their code never reached the bot, but this chat opened ` +
         `right after they tapped Verify, and the names match. If it looks wrong, ask tech to reset their Facebook link.`;
      if (chat) await sendTelegramMessage(chat, note).catch((err: unknown) => console.error('sendpulse-events: telegram note failed', err));
      await postDiscord({ content: note }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
      await sendMessengerMessage(contactId, {
         text: "✅ Thanks! Your Facebook is now connected to Moodeng. Go back to the Moodeng app to continue — it's already updated.",
         answers: true
      });
      return;
   }

   // Not sure → park the candidate on the code (the ✅ button then saves this chat too) and ask the team.
   for (const suggested of decision.attempts.slice(0, MAX_SUGGESTIONS)) {
      const attempt = attempts.find((a) => a.code === suggested.code)!;
      if (attempt.row.suggested_contact_id === contactId) continue; // Already asked about this chat.
      await svc
         .from('contact_verification_codes')
         .update({ suggested_contact_id: contactId, suggested_contact_name: facebookName, suggested_at: new Date().toISOString() })
         .eq('id', attempt.row.id)
         .is('verified_at', null);
      const text = buildMatchSuggestionCard(attempt.user, present([attempt.user.display_name, ...(attempt.idNames ?? []), attempt.user.email, attempt.user.username]).slice(0, 3), facebookName, attempt, event.at);
      if (chat) {
         await sendAdminCard(svc, chat, {
            kind: 'messenger',
            refId: attempt.user.id,
            text,
            keyboard: messengerStuckKeyboard(attempt.user.id, PAGE_INBOX_URL, "✅ Yes, it's them", attempt.user.username)
         }).catch((err: unknown) => console.error('sendpulse-events: telegram card failed', err));
      }
      await postDiscord(
         { content: `${text}\n(Answer on the card in the Telegram KYC group.)\n${OPEN_IN_ADMIN_TEXT}: <${adminUserUrl(attempt.user.id, attempt.user.username)}>` },
         // Remembered: edited to MESSENGER VERIFIED once they're verified, from any path.
         { prefer: ['DISCORD_KYC_WEBHOOK_URL'], ref: { svc, kind: 'messenger', refId: attempt.user.id } }
      );
   }
};

// The whole message, nothing else: someone asking for no more messages.
const isStopWord = (text: string | null | undefined) => /^\s*\/?(stop|unsubscribe)\s*[.!]?\s*$/i.test(text ?? '');
const STOPPED_TEXT = 'Okay, no more messages from Moodeng here. Send us any message in this chat to turn them back on.';

const eventsSecret = async (svc: Svc) => {
   if (ENV_EVENTS_SECRET) return ENV_EVENTS_SECRET;
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'sendpulse_events_secret').maybeSingle();
   return ((data as { value?: string } | null)?.value ?? '').trim();
};

// One inbound event through every handler, in order. Both routes end here: what SendPulse forwards, and
// (switch messenger_own_inbound) what Meta sends our own app, wrapped in the same shape (metaInboundRun.ts).
async function handleInboundEvent(svc: Svc, raw: SendPulseEvent, opts: { viaMeta: boolean; inboundMode: OwnInboundMode; metaPsid?: string }): Promise<void> {
   // A locked PDF's password (while a password ask is open): from here on only "🔒 password sent (hidden)"
   // exists — logged, under the card, in the ticket. The typed text goes only to the one call that tries it on
   // the PDF (_shared/pdfPasswordReply.ts). Everything else comes back unchanged.
   let event = raw;
   try {
      if (!event.fromPerson || !event.contactId) return;
      if (event.channel === 'tiktok') {
         if (event.botId && event.botId !== TIKTOK_BOT_ID) {
            console.warn('sendpulse-events: skipped an event from another TikTok bot', event.botId);
            return;
         }
         if (isSupportMessage(event)) {
            await openTikTokTicket(svc, { contactId: event.contactId, text: event.text, hasAttachment: event.hasAttachment, at: event.at });
         }
         return;
      }
      // Our bot, by SendPulse bot id or by our Page id. Logged when skipped, so a SendPulse change in
      // how bots are identified shows up in the logs instead of silently switching this off.
      const ours = (!event.botId && !event.pageId) || event.botId === SENDPULSE_BOT_ID || event.pageId === MESSENGER_PAGE_ID;
      if (!ours) {
         console.warn('sendpulse-events: skipped an event from another bot', event.botId, event.pageId);
         return;
      }
      // One owner per message while it reaches us twice (SendPulse and our own Meta app, switch
      // messenger_own_inbound): a message our route already took is not handled again here.
      if (!opts.viaMeta) {
         const contact = event.contactId;
         const isTestAccount = async () => {
            const { data } = await svc.from('users').select('is_test').eq('messenger_psid', contact);
            const rows = (data ?? []) as { is_test: boolean | null }[];
            return rows.length > 0 && rows.every((r) => r.is_test === true);
         };
         if (!(await sendPulseMayHandle(svc, opts.inboundMode, event.mid, isTestAccount))) return;
      }
      const gate = await gatePasswordReply(svc, event);
      if (gate.secret !== null && gate.ask) {
         await handleHiddenPasswordReply(svc, { ...gate, secret: gate.secret, ask: gate.ask });
         return;
      }
      event = gate.event;
      if (!event.contactId) return;

      // Every time someone contacts us, whoever they turn out to be (messenger_contact_events).
      const known = await logMessengerContact(svc, event.contactId, /subscri/i.test(event.title) ? 'subscribe' : 'message', event.at, event.payload);
      if (known && !known.facebookName) {
         await saveFacebookName(svc, known.userId, messengerDisplayName(await getMessengerContact(event.contactId)));
      }
      // Keep a copy of every photo/file they send (George, 2026-12-02), whatever happens to the message next.
      // The AI names each photo there; the photo step below waits for its word (messengerScreenHelp.ts).
      const labels = photoLabels(event.imageUrls);
      const archiving = archiveEventAttachments(svc, event, known?.userId ?? null, labels.add).finally(labels.done);
      const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(archiving);
      else await archiving;
      const contactId = event.contactId;
      const remembered = await rememberMessengerContact(
         svc,
         contactId,
         /subscri/i.test(event.title) ? 'subscribe' : 'message',
         event.at,
         known?.userId ?? null,
         async () => messengerDisplayName(await getMessengerContact(contactId)) ?? event.contactName
      );
      // "/stop" (or "stop", "/unsubscribe"): no more Messenger messages until they next write to us. SendPulse
      // kept this flag; with the switch messenger_no_sendpulse covering this person it is ours
      // (messenger_contacts.stopped_at). Answered once, then the flag is set, so the answer itself still goes out.
      if (isStopWord(event.text) && !event.hasAttachment && (await ownOnlyCovers(contactId))) {
         await sendMessengerMessage(contactId, { text: STOPPED_TEXT, answers: true });
         const { error: stopError } = await svc.rpc('messenger_stop_set', { p_contact_id: contactId, p_reason: 'typed_stop' });
         if (stopError) console.error('sendpulse-events: stop flag not saved', stopError.message);
         return;
      }
      // The call-booking bot (who it answers: 'messenger_booking_bot', see bookingBotSwitch.ts): a message it
      // answers isn't also a support ticket. "menu" and ☰ / card-button taps belong to the SendPulse menu flow.
      const forMenu = event.isPostback || /^\s*menu\s*$/i.test(event.text ?? '');
      const typed = known?.userId && event.text && !forMenu && !event.hasAttachment && !event.typedCodes.length ? event.text : null;
      // The menu on our own app (switch messenger_own_menu), whichever route brought the message: a typed
      // "menu", or a tap on one of the menu's quick replies (it comes back as a message with the title as text).
      const menuAction = event.isPostback ? null : /^\s*menu\s*$/i.test(event.text ?? '') ? ('menu' as const) : event.isButtonTap ? quickReplyAction(event.text) : null;
      if (menuAction && (await ownMenuAnswers(svc, contactId))) {
         await answerMenuTap(svc, menuAction, contactId);
         return;
      }
      // A tap under "Are you still interested?" (_shared/stillInterestedCall.ts). First: only our own two buttons match.
      if (typed && (await handleStillInterested(svc, contactId, typed, 'tap'))) return;
      // A tap under the repay reminder: "I'll pay on time" / "I need more days" / "Call me" (switch reminder_answers;
      // _shared/reminderAnswers.ts). Recorded, answered in one line; the team card comes from the database. Off, or no
      // loan of theirs due within 3 days or late → it goes on below as before.
      if (typed && (await handleReminderAnswerTap(svc, known!.userId, typed, (line) => sendMessengerMessage(contactId, { text: line, answers: true })))) return;
      // "PROOF" (the "Open our Messenger chat" button when the photo picker won't open): ask for the photo here.
      // First: it's an exact keyword, and an earlier handler waiting for an answer mustn't take it.
      if (typed && (await handleProofKeyword(svc, known!.userId, contactId, typed))) return;
      // Their reply to the cash-out check-in ("Did your money arrive? 1/2/3", ~1h after a cash-out). Any
      // message counts as a reply (that's the responsiveness signal); only a clear 1/2/3 answer stops here,
      // before the funded message's "1–4" cash-out menu can read it.
      if (known?.userId && !forMenu && (await handleCashoutCheckinMessenger(svc, known.userId, contactId, typed ?? event.text ?? null, new Date(event.at).toISOString()))) return;
      // Just a mobile number from someone with a call booked: their answer to "want a text reminder?".
      // "REWARD": their repay streak and what paying on time earns (the day-before reminder asks for it).
      if (typed && (await handleRewardMessage(svc, known!.userId, contactId, typed))) return;
      // "SPIN" / "SPIN CODE": the team only gets the Moo-Spin button (retired for borrowers, spec 6s); a borrower's SPIN goes on.
      if (typed && (await handleSpinMessage(svc, known!.userId, contactId, typed))) return;
      // "1"/"2"/"3" (typed, or a quick-reply tap, which arrives as its title) to the repay check-in "Is
      // everything okay?" within 48h. Before the cash-out answers: an early repayer is often inside their
      // 3-day number window; a loan funded after the check-in hands the number back to cash-out.
      if (typed && (await handleCheckInReply(svc, known!.userId, contactId, typed))) return;
      // "1" / "2" / GCrypto / PDAX (or QR, Maya, an old menu's "3"): their answer to the funded message's "How will you cash out?".
      if (typed && (await handleCashOutMessage(svc, known!.userId, contactId, typed))) return;
      // HOOK income interview: their answer to the interview's Messenger follow-up (numbered quick replies or typed).
      if (typed && (await handleInterviewMessage(svc, known!.userId, contactId, typed))) return;
      // Their reply to the team's 💬 Ask more questions after pre-screening: posted under the Telegram card.
      if (typed && (await handlePreScreeningAnswer(svc, known!.userId, contactId, typed))) return;
      // After the 🔒 locked-PDF ask: a reply that isn't the password ("I don't know it") is copied under the card;
      // handling goes on. (A password-looking one was hidden and handled above.)
      if (typed) await copyUnlockReply(svc, known!.userId, typed);
      // "DOCS" (sent from /documents) and their answers to the AI's questions about their proof of income.
      if (typed && (await handleIncomeDocMessage(svc, known!.userId, contactId, typed))) return;
      if (typed && (await handleReminderNumber(svc, known!.userId, contactId, typed))) return;
      // "OK" to the day-before reminder's "Reply OK to keep your spot".
      if (typed && (await handleKeepSpotReply(svc, known!.userId, contactId, typed))) return;
      if (typed && (await handleBookingMessage(svc, known!.userId, contactId, typed))) return;
      // "Tomorrow can I?" from someone with a booked call on another day (even mid-chat with the team): a
      // 🔄 Change time card, once per booking. The message still reaches the support inbox.
      if (typed) await handleMoveAsk(svc, known!.userId, contactId, typed);
      // "ok here in messenger only" to the text-reminder ask: the AI reads it, we confirm Messenger reminders.
      if (typed && (await handleReminderChannelReply(svc, known!.userId, contactId, typed))) return;
      // A short yes or no by hand to the same question, when nothing above was waiting for it.
      if (typed && (await handleStillInterested(svc, contactId, typed, 'typed'))) return;
      // "When do I pay back?" / "how do I repay?" / "I want to repay now" / "can I borrow again?": term, pay in the
      // last week before the due date, no fast borrow-repay loops (flags possible limit-gaming to the team).
      // Answers, then still falls through to the ticket below.
      if (typed) await handleLoanTimingMessage(svc, known!.userId, contactId, typed);
      // HOOK income interview (3.10 addendum 2): a video sent here because the app could not record. Only when
      // their interview waits for one; an attachment with no usable link gets "tap the link and type instead".
      if (known?.userId && (event.videoUrls.length || (event.hasAttachment && !event.imageUrls.length)) && (await handleInterviewVideo(svc, known.userId, contactId, event.videoUrls))) return;
      // Photos from someone we're expecting proof of income from (couldn't upload in Messenger's browser):
      // straight into an income document + its checks (messengerPhotoIntake.ts), not a support ticket.
      // Photos while we wait for their follow-up answers: part of the answers (read with the text).
      if (known?.userId && event.imageUrls.length && (await handlePreScreeningPhotos(svc, known.userId, contactId, event.imageUrls, downloadMessengerPhoto))) return;
      if (known?.userId && event.imageUrls.length) {
         const expected = await photoIntakeReason(svc, known.userId).catch(() => null);
         // A GCash / GCrypto screen or an error from someone who needs help is not a paper: no "add your papers
         // here", it goes to the team below (George, 2026-12-23).
         const reason = expected && (await isHelpScreen(svc, { contactId, userId: known.userId, reason: expected, labels })) ? null : expected;
         const taken =
            reason &&
            (await intakeExpectedPhotos(svc, known.userId, contactId, event.imageUrls, reason, labels).catch((err) => {
               console.error('sendpulse-events: photo intake failed', err instanceof Error ? err.message : err);
               return false;
            }));
         if (taken) return;
         // Nobody asked for proof, but it may be (a borrower after a bigger limit, 2026-12-02): the AI reads it
         // quietly, and it still goes to the support ticket below as before.
         if (!reason && (await readUnaskedPhotos(svc, known.userId).catch(() => false))) {
            await intakeMessengerPhotos(svc, known.userId, contactId, event.imageUrls, 'unasked').catch((err) =>
               console.error('sendpulse-events: unasked photo read failed', err instanceof Error ? err.message : err)
            );
         }
      }
      // A file (PDF statement — e.g. the unlocked one after the 🔒 ask) from someone we expect proof from: same intake.
      if (known?.userId && event.fileUrls.length) {
         const reason = await photoIntakeReason(svc, known.userId).catch(() => null);
         const taken =
            reason &&
            // A PDF is never the screenshot of a chat: a statement or the payslip itself, read like any paper.
            (await intakeMessengerPhotos(svc, known.userId, contactId, event.fileUrls, reason === 'payslip_screenshot' ? 'docs' : reason).catch((err) => {
               console.error('sendpulse-events: file intake failed', err instanceof Error ? err.message : err);
               return false;
            }));
         if (taken) return;
         if (!reason && (await readUnaskedPhotos(svc, known.userId).catch(() => false))) {
            await intakeMessengerPhotos(svc, known.userId, contactId, event.fileUrls, 'unasked').catch((err) =>
               console.error('sendpulse-events: unasked file read failed', err instanceof Error ? err.message : err)
            );
         }
      }
      // "Hi, please send my sign-in link", and no link waits for this chat: they hear at once how they get in, and need no ticket.
      const toldHowToSignIn = !event.isPostback && !event.hasAttachment && (await handleSigninAsk(svc, contactId, known?.userId ?? null, opts.metaPsid ?? null, event.text));
      if (!toldHowToSignIn && isSupportMessage({ ...event, codes: event.typedCodes })) {
         await openMessengerTicket(svc, {
            contactId,
            facebookName: remembered.facebookName,
            userId: known?.userId ?? null,
            text: event.text,
            hasAttachment: event.hasAttachment,
            at: event.at
         });
      }

      // Our own route. The SendPulse route skipped this message, so a typed code must be confirmed from here
      // (as our app, with the PSID; Meta already vouched for the message). With messenger_own_app on,
      // metaLink.ts has confirmed it already and this is a harmless repeat ("already").
      if (opts.viaMeta) {
         if (opts.metaPsid) for (const code of event.typedCodes) await confirmOwnCode(svc, code, opts.metaPsid, event.contactName);
         if (!event.typedCodes.length) {
            // A chat SendPulse never named (only its Facebook id): SendPulse's own webhook does the matching for
            // it while SendPulse is there. With the switch messenger_no_sendpulse we do it here.
            const own: NoSendPulseMode = isMetaPsid(event.contactId) ? await currentNoSendPulseMode() : 'on';
            if (own !== 'off') await matchByName(svc, event, event.contactId, { viaMeta: true, testOnly: isMetaPsid(event.contactId) && own === 'test' });
         }
         return;
      }
      if (event.codes.length) {
         // Already linked: only a code they typed is worth confirming, not the one their link saved.
         for (const code of known?.userId ? event.typedCodes : event.codes) await confirmCode(code, event.contactId, event.contactName);
         return;
      }
      await matchByName(svc, event, event.contactId);
   } catch (err) {
      console.error('sendpulse-events: event failed', event.title, err instanceof Error ? err.message : err);
   }
}

// Our own route for one post from Meta (metaInboundRun.ts). Never throws.
async function runOwnRoute(svc: Svc, metaBody: unknown, rawBody: string, signatureHeader: string | null): Promise<void> {
   try {
      let inboundMode: OwnInboundMode = 'off';
      const outcome = await runOwnInbound(metaBody, {
         mode: async () => (inboundMode = await readOwnInboundMode(svc)),
         route: async (psid) => {
            const { data } = await svc.rpc('messenger_inbound_route', { p_psid: psid });
            const row = data as { contact_id?: string; user_id?: string | null; is_test?: boolean } | null;
            return row?.contact_id ? { contactId: row.contact_id, userId: row.user_id ?? null, isTest: row.is_test === true } : null;
         },
         seen: async (mid, psid, claim) => {
            const { data, error } = await svc.rpc('messenger_inbound_seen', { p_mid: mid, p_source: 'meta', p_claim: claim, p_psid: psid });
            if (error) throw new Error(error.message);
            return data === true;
         },
         signature: async () => {
            const secret = (await readMetaSecret(svc, 'META_APP_SECRET').catch(() => '')) ?? '';
            if (!secret) return 'none';
            return (await verifyMetaSignature(rawBody, signatureHeader, secret)) ? 'ok' : 'bad';
         },
         readMessage: (mid) => readPageMessage(svc, mid),
         handle: async (raw) => {
            const psid = String((raw as { info?: { message?: { channel_data?: { sender_id?: unknown } } } }).info?.message?.channel_data?.sender_id ?? '');
            for (const ev of parseSendPulseEvents(raw).slice(0, 1)) await handleInboundEvent(svc, ev, { viaMeta: true, inboundMode, metaPsid: /^\d{5,25}$/.test(psid) ? psid : undefined });
         },
         wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      });
      if (outcome.mode !== 'off' && (outcome.handled || outcome.notes.length)) {
         console.log(`[own-inbound] mode=${outcome.mode} messages=${outcome.messages} recorded=${outcome.recorded} handled=${outcome.handled} | ${outcome.notes.join(' | ')}`);
      }
   } catch (err) {
      console.error('[own-inbound] failed', err instanceof Error ? err.message : err);
   }
}

// A sign-in link for someone who asked for one on the sign-in screen and now writes to us (messengerSignin.ts;
// switch messenger_signin, off by default). Apart from the bot handlers: their "hi" is also a normal message. Never throws.
async function runSigninRoute(svc: Svc, metaBody: unknown, rawBody: string, signatureHeader: string | null): Promise<void> {
   try {
      const outcome = await runSigninInbound(metaBody, signinInboundDeps(svc, rawBody, signatureHeader));
      if (outcome.messages) console.log(`[messenger-signin] messages=${outcome.messages} sent=${outcome.sent} | ${outcome.notes.join(' | ')}`);
   } catch (err) {
      console.error('[messenger-signin] failed', err instanceof Error ? err.message : err);
   }
}

// The ☰ menu and Get Started on our own app (metaMenu.ts; switch messenger_own_menu, off by default). Never throws.
async function runOwnMenuRoute(svc: Svc, metaBody: unknown, rawBody: string, signatureHeader: string | null): Promise<void> {
   try {
      const outcome = await runOwnMenu(metaBody, {
         mode: () => readOwnMenuMode(svc),
         signature: async () => {
            const secret = (await readMetaSecret(svc, 'META_APP_SECRET').catch(() => '')) ?? '';
            if (!secret) return 'none';
            return (await verifyMetaSignature(rawBody, signatureHeader, secret)) ? 'ok' : 'bad';
         },
         route: async (psid) => {
            const { data } = await svc.rpc('messenger_inbound_route', { p_psid: psid });
            const row = data as { contact_id?: string; is_test?: boolean } | null;
            return row?.contact_id ? { contactId: row.contact_id, isTest: row.is_test === true } : null;
         },
         claim: async (id, psid) => {
            const { data, error } = await svc.rpc('messenger_inbound_seen', { p_mid: id, p_source: 'meta', p_claim: true, p_psid: psid });
            if (error) throw new Error(error.message);
            return data === true;
         },
         answer: (action, _tap, route) => answerMenuTap(svc, action, route.contactId)
      });
      if (outcome.mode !== 'off') console.log(`[own-menu] mode=${outcome.mode} taps=${outcome.taps} answered=${outcome.answered} | ${outcome.notes.join(' | ')}`);
   } catch (err) {
      console.error('[own-menu] failed', err instanceof Error ? err.message : err);
   }
}

// "They read it" (metaReads.ts): keeps the newest read mark per person we already know. Nothing arrives until the
// Page subscription includes message_reads. A read is never a message: no handler above sees it. Never throws.
async function runReadsRoute(svc: Svc, metaBody: unknown, rawBody: string, signatureHeader: string | null): Promise<void> {
   try {
      const outcome = await runMetaReads(metaBody, {
         signature: async () => {
            const secret = (await readMetaSecret(svc, 'META_APP_SECRET').catch(() => '')) ?? '';
            if (!secret) return 'none';
            return (await verifyMetaSignature(rawBody, signatureHeader, secret)) ? 'ok' : 'bad';
         },
         save: async (read) => {
            const { data, error } = await svc.rpc('messenger_read_seen', {
               p_psid: read.psid,
               p_watermark: new Date(read.watermark).toISOString(),
               p_event_at: new Date(read.at).toISOString()
            });
            if (error) throw new Error(error.message);
            return data === 'saved' || data === 'unchanged' ? (data as ReadSaveResult) : 'unknown';
         }
      });
      if (outcome.reads) {
         console.log(
            `[meta-reads] reads=${outcome.reads} signature=${outcome.signature} saved=${outcome.saved} unchanged=${outcome.unchanged} unknown=${outcome.unknown}${outcome.notes.length ? ` | ${outcome.notes.join(' | ')}` : ''}`
         );
      }
   } catch (err) {
      console.error('[meta-reads] failed', err instanceof Error ? err.message : err);
   }
}

// A tap (☰ menu, Get Started, a card's button) or our link opened in a chat: not a message, but the person was
// here. With the switch messenger_no_sendpulse covering them it moves our own "last seen" forward (Meta's
// 24-hour rule counts from it; SendPulse kept this before), and for someone not linked yet it is the moment
// Android's "Open Messenger" tap is matched by timing (SendPulse's "subscribe" event did that). Only for a
// post that carries Meta's signature. Switch off: nothing here runs. Never throws.
async function runTapsRoute(svc: Svc, metaBody: unknown, rawBody: string, signatureHeader: string | null): Promise<void> {
   try {
      const taps = metaTaps(metaBody);
      if (!taps.length) return;
      const mode = await currentNoSendPulseMode();
      if (mode === 'off') return;
      const secret = (await readMetaSecret(svc, 'META_APP_SECRET').catch(() => '')) ?? '';
      if (!secret || !(await verifyMetaSignature(rawBody, signatureHeader, secret))) {
         console.log(`[own-taps] taps=${taps.length} ${secret ? 'signature mismatch' : 'no app secret'}: ignored`);
         return;
      }
      let touched = 0;
      for (const tap of taps) {
         const { data } = await svc.rpc('messenger_inbound_route', { p_psid: tap.psid });
         const row = data as { contact_id?: string; user_id?: string | null; is_test?: boolean } | null;
         if (!row?.contact_id) continue;
         // 'test': a linked test account, or (for the matching below) someone not linked to anyone yet.
         if (mode === 'test' && row.user_id && row.is_test !== true) continue;
         if (row.user_id) {
            const { error } = await svc.rpc('messenger_contact_touch', { p_contact_id: row.contact_id, p_at: new Date(tap.at).toISOString() });
            if (error) console.error('[own-taps] touch failed', error.message);
            else touched++;
         } else if (!tap.hasCode) {
            if (mode === 'on') await svc.rpc('messenger_contact_touch', { p_contact_id: row.contact_id, p_at: new Date(tap.at).toISOString() });
            await matchByName(svc, { at: tap.at }, row.contact_id, { viaMeta: true, testOnly: mode === 'test' });
         }
      }
      console.log(`[own-taps] mode=${mode} taps=${taps.length} touched=${touched}`);
   } catch (err) {
      console.error('[own-taps] failed', err instanceof Error ? err.message : err);
   }
}

// "The Page sent them something" (metaEchoes.ts): when we last sent to a person, and when someone on the team
// last typed to them, and which papers they asked for by hand (never the text). Nothing arrives until the Page subscription includes message_echoes. Never throws.
async function runEchoesRoute(svc: Svc, metaBody: unknown, rawBody: string, signatureHeader: string | null): Promise<void> {
   try {
      const outcome = await runMetaEchoes(metaBody, {
         signature: async () => {
            const secret = (await readMetaSecret(svc, 'META_APP_SECRET').catch(() => '')) ?? '';
            if (!secret) return 'none';
            return (await verifyMetaSignature(rawBody, signatureHeader, secret)) ? 'ok' : 'bad';
         },
         save: async (echo) => {
            const { data, error } = await svc.rpc('messenger_echo_seen', { p_psid: echo.psid, p_at: new Date(echo.at).toISOString(), p_typed: echo.typed });
            if (error) throw new Error(error.message);
            return data === 'saved' ? 'saved' : 'unknown';
         },
         noteAsk: async (ask) => {
            const { error } = await svc.rpc('typed_ask_note', { p_psid: ask.psid, p_at: new Date(ask.at).toISOString(), p_papers: ask.papers, p_mid: ask.mid });
            if (error) throw new Error('not saved');
         },
         botAppIds: async () => {
            const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_bot_app_ids').maybeSingle();
            return botAppIdsFrom((data as { value?: string } | null)?.value);
         }
      });
      if (outcome.echoes) {
         console.log(
            `[meta-echoes] echoes=${outcome.echoes} signature=${outcome.signature} saved=${outcome.saved} unknown=${outcome.unknown} typed=${outcome.typed} asks=${outcome.asks}` +
               `${outcome.otherApps.length ? ` other_apps=${outcome.otherApps.join(',')}` : ''}${outcome.notes.length ? ` | ${outcome.notes.join(' | ')}` : ''}`
         );
      }
   } catch (err) {
      console.error('[meta-echoes] failed', err instanceof Error ? err.message : err);
   }
}

serve(async (req) => {
   // Meta's own Messenger webhook for our app (Moodeng Messaging), so it can be a partner app in the
   // Page's conversation routing and send utility templates itself (_shared/metaMessenger.ts). SendPulse
   // still receives and answers every message; here we log a summary of Meta's events and, behind the
   // messenger_own_app switch (off by default), confirm Facebook for a code that reached our app.
   const reqUrl = new URL(req.url);
   if (reqUrl.searchParams.get('meta')) {
      if (!SUPABASE_URL || !SERVICE_KEY) return new Response('not configured', { status: 503 });
      if (req.method === 'GET') {
         const challenge = await metaWebhookChallenge(createClient(SUPABASE_URL, SERVICE_KEY), reqUrl);
         return challenge ? new Response(challenge, { status: 200 }) : new Response('forbidden', { status: 403 });
      }
      // Log what Meta sends our app (lane, kind, PSID prefix; never text), then, with the switch
      // messenger_own_app on, confirm a borrower whose MDNG code is in it (_shared/metaLink.ts). Always 200:
      // Meta retries anything else.
      const rawBody = await req.text();
      let metaBody: unknown = null;
      try {
         metaBody = JSON.parse(rawBody);
      } catch {
         // not JSON: nothing to log or act on
      }
      for (const line of summarizeMetaWebhook(metaBody)) console.log(`[meta-webhook] ${line}`);
      try {
         const metaSvc = createClient(SUPABASE_URL, SERVICE_KEY);
         const outcome = await handleMetaInbound(rawBody, req.headers.get('x-hub-signature-256'), metaLinkDeps(metaSvc, (code, psid, name) => confirmOwnCode(metaSvc, code, psid, name), (code) => codeIsOurs(metaSvc, code)));
         if (outcome.mode !== 'off' && (outcome.events || outcome.notes.length)) {
            console.log(`[meta-link] mode=${outcome.mode} signature=${outcome.signature} events=${outcome.events} linked=${outcome.linked} | ${outcome.notes.join(' | ')}`);
         }
      } catch (err) {
         console.error('[meta-link] failed', err instanceof Error ? err.message : err);
      }
      // The bot handlers on our own route (switch messenger_own_inbound, off by default). Meta is answered
      // first: handlers can run long, and one owner per message makes a retry from Meta harmless.
      const ownInbound = Promise.all([
         runOwnRoute(createClient(SUPABASE_URL, SERVICE_KEY), metaBody, rawBody, req.headers.get('x-hub-signature-256')),
         runOwnMenuRoute(createClient(SUPABASE_URL, SERVICE_KEY), metaBody, rawBody, req.headers.get('x-hub-signature-256')),
         runReadsRoute(createClient(SUPABASE_URL, SERVICE_KEY), metaBody, rawBody, req.headers.get('x-hub-signature-256')),
         runTapsRoute(createClient(SUPABASE_URL, SERVICE_KEY), metaBody, rawBody, req.headers.get('x-hub-signature-256')),
         runEchoesRoute(createClient(SUPABASE_URL, SERVICE_KEY), metaBody, rawBody, req.headers.get('x-hub-signature-256')),
         runSigninRoute(createClient(SUPABASE_URL, SERVICE_KEY), metaBody, rawBody, req.headers.get('x-hub-signature-256'))
      ]);
      const metaRt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      if (metaRt?.waitUntil) metaRt.waitUntil(ownInbound);
      else await ownInbound;
      return new Response('ok', { status: 200 });
   }
   if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
   if (!SUPABASE_URL || !SERVICE_KEY) return json({ ok: false, error: 'not_configured' }, 503);
   const svc = createClient(SUPABASE_URL, SERVICE_KEY);

   // A team reply from the Discord ticket, handed over by the widget_messages trigger.
   if (new URL(req.url).searchParams.get('relay')) {
      const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'sendpulse_events_secret').maybeSingle();
      const relaySecret = ((setting as { value?: string } | null)?.value ?? '').trim();
      if (!relaySecret || req.headers.get('x-relay-secret') !== relaySecret) return json({ ok: false, error: 'unauthorized' }, 401);
      const relayBody = (await req.json().catch(() => null)) as { message_id?: string } | null;
      if (!relayBody?.message_id) return json({ ok: false, error: 'no_message' }, 400);
      return json(await relayAgentReply(svc, relayBody.message_id));
   }

   const expected = await eventsSecret(svc);
   if (!expected) {
      console.error('sendpulse-events: no secret configured (SENDPULSE_EVENTS_SECRET or telegram_bot_settings.sendpulse_events_secret)');
      return json({ ok: false, error: 'not_configured' }, 503);
   }
   const presented = new URL(req.url).searchParams.get('secret') ?? req.headers.get('x-sendpulse-secret') ?? '';
   if (presented !== expected) return json({ ok: false, error: 'unauthorized' }, 401);

   const body = await req.json().catch(() => null);

   // The WhatsApp bot's messages (once its webhook points here): only WHEN they wrote is kept, never what
   // (whatsapp_contact_events, switch whatsapp_reply_log). Nothing else reads them: parseSendPulseEvents drops them.
   for (const wa of sendPulseWhatsAppInbound(body).slice(0, MAX_EVENTS)) {
      await logWhatsAppContact(svc, { contactId: wa.contactId, phone: wa.phone, direction: 'in', kind: wa.kind, at: wa.at });
   }

   const events = parseSendPulseEvents(body).slice(0, MAX_EVENTS);

   const inboundMode: OwnInboundMode = events.some((e) => e.channel === 'messenger' && e.fromPerson) ? await readOwnInboundMode(svc).catch(() => 'off' as const) : 'off';
   for (const raw of events) await handleInboundEvent(svc, raw, { viaMeta: false, inboundMode });

   return json({ ok: true, events: events.length });
});

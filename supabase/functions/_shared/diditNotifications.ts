import { adminUserUrl, openInAdminButton, personName, sendAdminCard, stampDecisionCards } from './adminCards.ts';
import { postDiscord } from './discord.ts';
import { classifyKycOutcome, diditConsoleButton, kycReviewKeyboard, kycTriesKeyboard, kycVerdictStamp } from './kycCards.ts';
import { sendEmail } from './email.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { buildVerificationDecisionPushPayload, type PushLocale } from './pushMessages.ts';
import { isPlaceholderEmail } from './placeholderEmail.ts';
import { kycTriesLeft } from './preKycGate.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendAsking } from './postedCard.ts';
import { sendTelegramMessage } from './telegram.ts';
import { type IdEvent, isIdTrackUser, loadIdStatus, sendIdTelegram } from './idTrack.ts';

// Didit outcome notifications, shared by didit-webhook (push) and check-didit-status
// (pull sync). Both paths can discover the same status change — a webhook can arrive
// late after the sync already told the user — so every send goes through
// claimDiditNotification first: an atomic compare-and-set on users.didit_notify_marker
// keyed "<session_id>:<outcome>". Whichever path claims the marker sends; the loser
// skips. A new outcome for the same session (review -> approved) is a new marker, so
// follow-up notifications still go out.

// deno-lint-ignore no-explicit-any
type AdminSupabase = any;

/**
 * Atomically claim the right to notify about this session outcome (a normalized status
 * key like 'approved', 'review', 'declined', 'abandoned', 'duplicate'). Returns true
 * when this caller won the claim (row updated), false when someone already claimed it.
 * Concurrent claims are safe: the second UPDATE waits on the row lock and re-evaluates
 * the WHERE against the committed marker, matching zero rows.
 */
export const claimDiditNotification = async (
   adminSupabase: AdminSupabase,
   userId: string,
   outcome: string,
   sessionId?: string
): Promise<boolean> => {
   const marker = `${sessionId ?? 'unknown'}:${outcome}`;
   try {
      const { data, error } = await adminSupabase
         .from('users')
         .update({ didit_notify_marker: marker })
         .eq('id', userId)
         .not('didit_notify_marker', 'is', null)
         .neq('didit_notify_marker', marker)
         .select('id');
      if (error) throw error;
      if (Array.isArray(data) && data.length > 0) return true;

      // Marker was NULL (never notified) — .neq() doesn't match NULL, so claim it here.
      const { data: nullClaim, error: nullError } = await adminSupabase
         .from('users')
         .update({ didit_notify_marker: marker })
         .eq('id', userId)
         .is('didit_notify_marker', null)
         .select('id');
      if (nullError) throw nullError;
      return Array.isArray(nullClaim) && nullClaim.length > 0;
   } catch (err) {
      console.error('[diditNotifications] Claim failed:', err instanceof Error ? err.message : err);
      // Fail open for the webhook-only world's behavior: better a rare duplicate
      // notification than a silently missing one.
      return true;
   }
};

/**
 * The team's ID check post, without computer ids: "🪪 ID check — ❌ Declined · Ana Test (@anatest)", then the reason.
 * The @username and a real email stay in the first line: teamFacebook.ts finds the person by them. A made-up address
 * (phone_…@moodeng.app) is left out. Pure.
 */
export const idCheckPost = (
   outcome: string,
   p: { email?: string | null; username?: string | null; display_name?: string | null } | null
): { title: string; reason: string | null } => {
   const [result, ...rest] = outcome.split(' — ');
   const reason = rest.join(' — ').trim();
   const name = p?.display_name?.trim() || null;
   const handle = p?.username?.trim().replace(/^@/, '') || null;
   const email = p?.email?.trim() || null;
   const who = [
      name && handle ? `${name} (@${handle})` : name || (handle ? `@${handle}` : null),
      email && !isPlaceholderEmail(email) ? email : null
   ].filter(Boolean);
   return {
      title: `🪪 ID check — ${[/duplicate/i.test(result) && reason ? `${result.trim()}, ${reason}` : result.trim(), ...(who.length ? who : ['no name saved'])].join(' · ')}`,
      // Only a decline carries a reason; the other outcomes' tails ("user is now verified") say nothing new.
      reason: reason && /declined/i.test(result) ? reason : null
   };
};

// Fire-and-forget Telegram alert so the team hears about KYC outcomes (especially
// manual reviews, which otherwise sit invisible until the user complains).
// Destination = telegram_bot_settings key 'kyc_alert_chat_id'; no-ops when unset.
// Never throws — an alert failure must not fail the caller.
export const notifyAdmins = async (
   adminSupabase: AdminSupabase,
   userId: string,
   outcome: string,
   sessionId?: string
) => {
   try {
      const { data: setting } = await adminSupabase
         .from('telegram_bot_settings')
         .select('value')
         .eq('key', 'kyc_alert_chat_id')
         .maybeSingle();
      const chatId = (setting as { value?: string } | null)?.value?.trim();

      const { data: profile } = await adminSupabase
         .from('users')
         .select('email, username, display_name')
         .eq('id', userId)
         .maybeSingle();
      const p = profile as { email?: string; username?: string; display_name?: string | null } | null;
      const { title, reason } = idCheckPost(outcome, p);

      // A decline uses one of their 3 KYC tries (kyc_declines, counted by the time this runs).
      // Out of tries → they're asked to message us; claim the "out of tries" alert so
      // create-didit-session doesn't repeat it.
      let triesLine = '';
      let outOfTries = false;
      if (/declined/i.test(outcome)) {
         const { data: left } = await adminSupabase.rpc('kyc_tries_left', { p_user_id: userId });
         if (typeof left === 'number') {
            if (left <= 0) {
               outOfTries = true;
               await adminSupabase
                  .from('kyc_declines')
                  .update({ cap_alerted_at: new Date().toISOString() })
                  .eq('user_id', userId)
                  .is('voided_at', null)
                  .is('cap_alerted_at', null);
               triesLine = `\n⚠️ Out of KYC tries — they're asked to message us. Talk to them, then /kycretry ${p?.username ? `@${p.username}` : userId}`;
            } else {
               triesLine = `\nKYC tries left: ${left} of 3`;
            }
         }
      }

      // Telegram (kyc_alert_chat_id) and Discord are independent best-effort channels: a missing
      // chat id or a failed Telegram send must not stop the Discord alert, and vice-versa.
      // A verdict resolves any open "in manual review" card for them (adminCards.ts).
      const verdictStamp = kycVerdictStamp(outcome, personName(p));
      if (verdictStamp) await stampDecisionCards(adminSupabase, 'kyc_review', userId, verdictStamp);

      if (chatId) {
         const text = `${title}${reason ? `\nReason: ${reason}` : ''}${triesLine}`;
         const links = [diditConsoleButton(sessionId), openInAdminButton(userId, p?.username)];
         // Manual review waits on the Didit verdict; out of tries waits on 🔁 / /kycretry — both are
         // remembered so they get stamped. Other outcomes are news, not a to-do.
         const kind = outOfTries ? 'kyc_tries' : classifyKycOutcome(outcome) === 'review' ? 'kyc_review' : null;
         await (kind
            ? sendAdminCard(adminSupabase, chatId, {
                 kind,
                 refId: userId,
                 aboutUserIds: [userId],
                 // The one card where a person opens Didit: it keeps the session id, to paste into the search there.
                 text:
                    kind === 'kyc_review'
                       ? `${text}\n\nLook at the ID in Didit, then tap ✅ Approve or ❌ Decline.${sessionId ? `\nDidit session: ${sessionId}` : ''}`
                       : text,
                 keyboard:
                    kind === 'kyc_tries' ? kycTriesKeyboard(userId, p?.username, sessionId) : kycReviewKeyboard(userId, p?.username, sessionId)
              })
            : /declined/i.test(outcome)
              ? // Asks for a look; closed when a later check is approved, or they are turned down (closePosts.ts).
                sendAsking(adminSupabase, { kind: 'id_declined', ref: userId, user: userId, name: personName(p) }, chatId, text, { inlineKeyboard: [links], aboutUserIds: [userId] })
              : sendTelegramMessage(chatId, text, { inlineKeyboard: [links], aboutUserIds: [userId] })
         ).catch((err: unknown) => console.error('[diditNotifications] Telegram admin alert failed:', err instanceof Error ? err.message : err));
      }

      const outcomeColor: Record<string, number> = {
         approved: 0x2ecc71,
         review: 0xf1c40f,
         declined: 0xe74c3c,
         abandoned: 0x95a5a6,
         duplicate: 0xe67e22
      };
      await postDiscord(
         {
            embeds: [
               {
                  title,
                  url: adminUserUrl(userId, p?.username),
                  color: outcomeColor[outcome.toLowerCase()] ?? 0x5865f2,
                  fields: [
                     ...(reason ? [{ name: 'Reason', value: reason, inline: false }] : []),
                     ...(triesLine ? [{ name: 'KYC tries', value: triesLine.trim(), inline: false }] : [])
                  ],
                  timestamp: new Date().toISOString()
               }
            ]
         },
         {
            prefer: ['DISCORD_KYC_WEBHOOK_URL'],
            // Manual review is remembered (kyc_review): the Didit verdict edits it to APPROVED / DECLINED.
            ...(classifyKycOutcome(outcome) === 'review' ? { ref: { svc: adminSupabase, kind: 'kyc_review', refId: userId } } : {})
         }
      );
   } catch (err) {
      console.error('[diditNotifications] Admin alert failed:', err instanceof Error ? err.message : err);
   }
};

// User-facing outcome notification (email + Telegram + Web Push + Facebook Messenger
// when connected), respecting the account-activity notification preference. This closes
// the "silent webhook" gap: a manual review finishing (or an abandoned session) otherwise
// produces no signal the user ever sees unless they happen to reopen the app. Push and
// Messenger are the two channels the manual-review card asks the borrower to connect, so
// the approval reaches them the moment it clears — the whole point of "tell her it was
// approved". Never throws.
export type UserNotifyOutcome = 'approved' | 'review' | 'declined' | 'abandoned';

export const USER_NOTIFY_COPY: Record<UserNotifyOutcome, { subject: string; body: (reason?: string) => string; cta: string }> = {
   approved: {
      subject: 'You’re verified on Moodeng! 🎉',
      // The ID check is the last step of sending a loan request, so point them at finishing it — the
      // link (/verify) takes a verified borrower straight to the loan form.
      body: () =>
         'Your ID check is complete. Tap below to send your loan request. If it already went out, you’ll see it on the Request Board.',
      cta: 'Send my loan request'
   },
   review: {
      subject: 'Your Moodeng verification is in manual review',
      body: () =>
         'Your documents need a quick human review — this usually takes a few hours and at most 1 business day. We’ll message you the moment it’s done. No action needed.',
      cta: 'Check status'
   },
   declined: {
      subject: 'Your Moodeng verification didn’t pass',
      body: (reason) =>
         `We couldn’t verify your identity this time.${reason ? ` Reason: ${reason}.` : ''} You can try again any time — or message our team and we’ll help you sort it out.`,
      cta: 'Try again'
   },
   abandoned: {
      subject: 'Finish your Moodeng verification',
      body: () =>
         'You were almost done! Your verification session was closed before all the steps were finished. It only takes about 3 minutes to complete — pick up where you left off.',
      cta: 'Finish verifying'
   }
};

// The decline that used their last try: another attempt is refused (create-didit-session →
// KYC_TRIES_USED) until an admin gives more with /kycretry, so "try again any time" was wrong.
const DECLINED_NO_TRIES_COPY = {
   subject: 'Your Moodeng verification didn’t pass',
   body: (reason?: string) =>
      `We couldn’t verify your identity this time.${reason ? ` Reason: ${reason}.` : ''} You’ve used all your tries, so please message our team and we’ll help you sort it out.`,
   cta: 'See next steps'
};

// Lenders verify too, but have no loan request to send.
const LENDER_APPROVED_COPY = {
   subject: 'You’re verified on Moodeng! 🎉',
   body: () => 'Your ID check is complete and your Moodeng account is fully unlocked.',
   cta: 'Open Moodeng'
};

// Indonesia track: the KYC result in Bahasa on Telegram (their one channel), with what's next.
const ID_KYC_EVENT: Record<UserNotifyOutcome, IdEvent> = {
   approved: 'kyc_approved',
   review: 'kyc_review',
   declined: 'kyc_declined',
   abandoned: 'kyc_abandoned'
};
const notifyIdKycOutcome = async (adminSupabase: AdminSupabase, userId: string, outcome: UserNotifyOutcome, reason?: string) => {
   const status = await loadIdStatus(adminSupabase, userId);
   const triesLeft = outcome === 'declined' ? await kycTriesLeft(adminSupabase, userId).catch(() => null) : null;
   await sendIdTelegram(adminSupabase, userId, ID_KYC_EVENT[outcome], { next: status?.next ?? null, reason: reason ?? null, triesLeft });
};

export const notifyUser = async (
   adminSupabase: AdminSupabase,
   userId: string,
   outcome: UserNotifyOutcome,
   reason?: string
) => {
   try {
      const { data } = await adminSupabase
         .from('users')
         .select('email, chat_id, messenger_psid, notif_account_activity, notif_push, user_role')
         .eq('id', userId)
         .maybeSingle();
      const user = data as {
         email?: string | null;
         chat_id?: string | number | null;
         messenger_psid?: string | null;
         notif_account_activity?: boolean | null;
         notif_push?: boolean | null;
         user_role?: string | null;
      } | null;
      if (!user) return;
      // Indonesia track: always told on Telegram (in Bahasa, instead of the English Telegram copy below).
      const idTrack = await isIdTrackUser(adminSupabase, userId);
      if (idTrack) await notifyIdKycOutcome(adminSupabase, userId, outcome, reason);
      if (user.notif_account_activity === false) return;

      const copy =
         outcome === 'approved' && user.user_role === 'lender'
            ? LENDER_APPROVED_COPY
            : outcome === 'declined' && (await kycTriesLeft(adminSupabase, userId)) <= 0
              ? DECLINED_NO_TRIES_COPY
              : USER_NOTIFY_COPY[outcome];
      const siteUrl = (Deno.env.get('VITE_SITE_URL') ?? Deno.env.get('MOODENG_APP_URL') ?? 'https://moodeng.app').replace(/\/$/, '');
      const verifyUrl = `${siteUrl}/verify`;
      const text = `${copy.body(reason)}\n\n${copy.cta}: ${verifyUrl}`;

      const email = user.email?.trim();
      if (email) {
         await sendEmail(email, copy.subject, text).catch((err: unknown) => {
            console.error('[diditNotifications] User email notification failed:', err instanceof Error ? err.message : err);
         });
      }
      if (user.chat_id && !idTrack) {
         await sendTelegramMessage(user.chat_id, `${copy.subject}\n\n${copy.body(reason)}`, {
            inlineKeyboard: [[{ text: copy.cta, url: verifyUrl }]]
         }).catch((err: unknown) => {
            console.error('[diditNotifications] User Telegram notification failed:', err instanceof Error ? err.message : err);
         });
      }

      // Web Push, per registered device in its own locale. Additive and best-effort:
      // sendPushToUser no-ops when VAPID is unset or the user has no device, and never
      // throws. Gated by the notif_push toggle on top of the account-activity check above.
      if (user.notif_push !== false) {
         await sendPushToUser(
            adminSupabase,
            userId,
            (locale: PushLocale) => buildVerificationDecisionPushPayload(outcome, locale, reason),
            { urgency: 'high' }
         ).catch((err: unknown) => {
            console.error('[diditNotifications] User push notification failed:', err instanceof Error ? err.message : err);
         });
      }

      // Facebook Messenger, for a borrower who connected it on the manual-review card.
      // SendPulse only delivers inside Messenger's 24h window, so this lands when the
      // review clears soon after they set it up (the common case) and silently no-ops
      // otherwise — email/push still carry it. Never throws.
      // The outcome is logged either way, so "did the bot tell her?" is one log search.
      if (user.messenger_psid) {
         const result = await sendMessengerMessage(user.messenger_psid, {
            text: `${copy.subject}\n\n${copy.body(reason)}`,
            card: { title: copy.subject, button: { title: copy.cta, url: verifyUrl } },
            // Their new try is on the website: Messenger does not see it.
            answers: true
         }).catch((err: unknown) => {
            console.error('[diditNotifications] User Messenger notification failed:', err instanceof Error ? err.message : err);
            return null;
         });
         console.log(
            `[diditNotifications] Messenger "${outcome}" for ${userId.slice(0, 8)} → ${
               result?.ok ? 'sent' : `not sent (${result ? result.reason : 'error'})`
            }`
         );
      } else {
         console.log(`[diditNotifications] Messenger "${outcome}" for ${userId.slice(0, 8)} → not sent (no Facebook connected)`);
      }
   } catch (err) {
      console.error('[diditNotifications] User notification failed:', err instanceof Error ? err.message : err);
   }
};

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { adminUserUrl, OPEN_IN_ADMIN_TEXT, sendAdminCard } from '../_shared/adminCards.ts';
import { runBettingGoal } from '../_shared/bettingGoalRun.ts';
import { runBetWhose } from '../_shared/betWhoseRun.ts';
import { runChatAnswers } from '../_shared/chatAnswers.ts';
import { runChatPromises } from '../_shared/chatPromises.ts';
import { postDiscord } from '../_shared/discord.ts';
import { sendEmail } from '../_shared/email.ts';
import { appButton, idLocaleOf, idStepUrl } from '../_shared/idTrack.ts';
import { isInternalRequest } from '../_shared/internalAuth.ts';
import { APPLY_URL, PAGE_INBOX_URL } from '../_shared/loanAccess.ts';
import { sendDuePosters } from '../_shared/messengerBorrowPoster.ts';
import {
   buildMessengerStuckAlert,
   buildStuckEmail,
   buildStuckTelegram,
   connectedTwin,
   EMAILED_CODE_TTL_MS,
   emailedLately,
   type EmailOutcome,
   isEmailable,
   LOOKBACK_MS,
   messengerStuckKeyboard,
   REALERT_AFTER_MS,
   refusedTwin,
   shouldAlertStuck,
   STUCK_AFTER_MS,
   type StuckBorrower,
   type StuckCode,
   type TwinAccount
} from '../_shared/messengerStuckAlert.ts';
import { loadOnboardingTimeline, signupLines, timelineLines } from '../_shared/onboardingTimeline.ts';
import { handleRemindersStuck, REMINDERS_CORS } from '../_shared/remindersStuckHandler.ts';
import { buildMessengerVerifyLink, MESSENGER_PAGE_URL, messengerLinkStyleFor } from '../_shared/sendpulse.ts';
import { sendTelegramMessage, type TelegramInlineKeyboard } from '../_shared/telegram.ts';

// Cron-driven (every 5 min): borrowers who tapped "Verify via Messenger" 10+ minutes ago and still
// aren't confirmed.
//   1. Their open code is kept alive for 24 h, so the code on their screen and in the email keeps working.
//   2. They get an email with a one-tap Messenger link, the code to send by hand, and a link back to
//      their application — the help an admin used to write by hand. Telegram sign-ups only have a
//      placeholder email (telegram_<id>@moodeng.app), so they get the same help from our Telegram bot.
//   3. The team gets a card in the KYC Telegram group (with a "Mark Facebook verified" button, handled
//      by telegram-webhook) and a line in Discord #kyc, saying whether the email went out.
// Timing and wording live in _shared/messengerStuckAlert.ts.
//
// start_contact_verification keeps at most one open code per borrower per channel, so each open
// code here is that borrower's latest attempt. users.messenger_stuck_alerted_at keeps it to one
// email + one ping per borrower per day.
//
// Also sends the "6 things" poster a few minutes after someone connects (_shared/messengerBorrowPoster.ts).
//
// Also serves "reminders couldn't turn on" (body `reminders: true`), from the onboarding app and a
// daily pg_cron health check: see _shared/remindersStuckHandler.ts. It lives here because the
// project is at Supabase's edge-function limit.
//
// Also keeps the answers borrowers give on Messenger to our questions as team notes (body `chat_answers: true`, its own
// pg_cron job 'chat-answers-5min'): _shared/chatAnswers.ts. `start: true` answers at once and works on; `dry: true` with
// contactIds + since saves nothing and gives back what it would save.
//
// Also asks applicants on Messenger until every betting question is answered (body `betting_goal: true`, its own pg_cron
// job 'betting-goal-5min'): _shared/bettingGoalRun.ts. Same `start` and `dry`; dry needs ids (pre-screenings, or users
// with `held: true`: the two questions for ₱1,000 or more of betting, shown for anybody).
//
// Also works out whose betting it is: their own, players' money, or somebody else's (body `bet_whose: true`, its own pg_cron
// job 'bet-whose-5min'): _shared/betWhoseRun.ts. Same `start` and `dry`; ids = users. For the team only, nobody is written to.
//
// Also keeps what people with a loan say about paying it back, "I will pay on Friday" (body `chat_promises: true`, its own
// pg_cron job 'chat-promises-5min'): _shared/chatPromises.ts. Same `start` and `dry`; dry needs contactIds + since. For the
// lists of who owes money; nobody is written to and no loan changes.
//
// verify_jwt stays on (no config.toml entry → project default), and the pg_cron job calls it with
// the service key, so only a valid project token reaches it.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const json = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

serve(async (req) => {
   // The browser preflights the app's reminders report; the cron job never sends OPTIONS.
   if (req.method === 'OPTIONS') return new Response('ok', { headers: REMINDERS_CORS });
   if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
   if (!SUPABASE_URL || !SERVICE_KEY) return json({ error: 'not_configured' }, 500);

   const svc = createClient(SUPABASE_URL, SERVICE_KEY);
   const body = await req.json().catch(() => ({}));
   if (body?.reminders === true) return handleRemindersStuck(req, body, svc);
   if (!(await isInternalRequest(svc, req))) return json({ error: 'unauthorized' }, 401);
   if (body?.chat_answers === true || body?.betting_goal === true || body?.bet_whose === true || body?.chat_promises === true) {
      const [name, work]: [string, Promise<Record<string, unknown>>] =
         body.betting_goal === true
            ? ['betting goal', runBettingGoal(svc, { dry: body.dry === true, held: body.held === true, ids: body.ids })]
            : body.bet_whose === true
              ? ['bet whose', runBetWhose(svc, { dry: body.dry === true, ids: body.ids })]
              : body.chat_promises === true
                ? ['chat promises', runChatPromises(svc, { dry: body.dry === true, contactIds: body.contactIds, since: body.since })]
                : ['chat answers', runChatAnswers(svc, { dry: body.dry === true, contactIds: body.contactIds, since: body.since })];
      if (body.start === true && typeof EdgeRuntime !== 'undefined') {
         EdgeRuntime.waitUntil(work.then((r) => console.log(`[${name}]`, JSON.stringify(r))));
         return json({ ok: true, started: true });
      }
      return json(await work);
   }
   const now = Date.now();
   const posters = await sendDuePosters(svc, now);

   const { data: codes, error: codesError } = await svc
      .from('contact_verification_codes')
      .select('code, user_id, created_at, suggested_contact_name')
      .eq('channel', 'messenger')
      .is('verified_at', null)
      .lt('created_at', new Date(now - STUCK_AFTER_MS).toISOString())
      .gt('created_at', new Date(now - LOOKBACK_MS).toISOString());
   if (codesError) {
      console.error('messenger-stuck-alerts: code lookup failed', codesError.message);
      return json({ error: 'lookup_failed' }, 500);
   }
   if (!codes?.length) return json({ ok: true, alerted: 0, posters });

   const { data: borrowers, error: usersError } = await svc
      .from('users')
      .select(
         'id, username, display_name, email, user_role, account_status, messenger_verified_at, messenger_stuck_alerted_at, chat_id, market, preferred_locale'
      )
      // Test accounts (users.is_test) are never "stuck".
      .eq('is_test', false)
      .in(
         'id',
         (codes as StuckCode[]).map((c) => c.user_id)
      );
   if (usersError) {
      console.error('messenger-stuck-alerts: user lookup failed', usersError.message);
      return json({ error: 'lookup_failed' }, 500);
   }
   const byId = new Map((borrowers as StuckBorrower[]).map((b) => [b.id, b]));

   const { data: chatRow } = await svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   const kycChatId = (chatRow as { value?: string } | null)?.value;

   let alerted = 0;
   for (const code of codes as StuckCode[]) {
      const borrower = byId.get(code.user_id);
      if (!borrower || !shouldAlertStuck(borrower, now)) continue;

      // Claim the alert before sending, so two overlapping runs can't both post it — and re-check
      // they're still unverified, so nobody who just got through is told they're stuck.
      const nowIso = new Date(now).toISOString();
      const { data: claimed } = await svc
         .from('users')
         .update({ messenger_stuck_alerted_at: nowIso })
         .eq('id', borrower.id)
         .is('messenger_verified_at', null)
         .or(`messenger_stuck_alerted_at.is.null,messenger_stuck_alerted_at.lt."${new Date(now - REALERT_AFTER_MS).toISOString()}"`)
         .select('id')
         .maybeSingle();
      if (!claimed) continue;

      // Keep the code alive for the email (and for the code still on their screen).
      const { error: extendError } = await svc
         .from('contact_verification_codes')
         .update({ expires_at: new Date(now + EMAILED_CODE_TTL_MS).toISOString() })
         .eq('code', code.code)
         .is('verified_at', null);
      if (extendError) console.error('messenger-stuck-alerts: extending code failed', extendError.message);

      // Same email as another account (one a guest sign-up)? Usually they signed in again and got a
      // second account. If the other one has Facebook connected, don't chase this one.
      const { data: twinRows, error: twinError } = await svc.rpc('same_email_accounts', { p_user_id: borrower.id });
      if (twinError) console.error('messenger-stuck-alerts: twin lookup failed', twinError.message);
      const twins = (twinRows ?? []) as TwinAccount[];
      // Or the bot refused their code because that Facebook is on another account: a second account too, with any email.
      const twin = connectedTwin(twins) ?? (await refusedTwin(svc, borrower.id)) ?? twins[0] ?? null;

      // Without a live code the link and code would fail — tell the team instead of sending them.
      let email: EmailOutcome = 'no_email';
      if (twin?.messenger_verified_at) {
         email = 'twin_skipped';
      } else if (isEmailable(borrower.email) && !extendError && (await emailedLately(svc, borrower.id, now))) {
         email = 'emailed_lately';
      } else if (isEmailable(borrower.email)) {
         email = 'failed';
         if (!extendError) {
            const { subject, text, html } = buildStuckEmail(borrower, code.code, {
               // Test accounts are never chased here, so the link changes only when the switch is fully on.
               messenger: buildMessengerVerifyLink(code.code, await messengerLinkStyleFor(false)),
               apply: APPLY_URL,
               page: MESSENGER_PAGE_URL
            });
            try {
               await sendEmail(borrower.email.trim(), subject, text, html);
               email = 'sent';
            } catch (err) {
               console.error('messenger-stuck-alerts: email failed', err instanceof Error ? err.message : err);
            }
         }
      } else if (borrower.chat_id) {
         email = 'telegram_failed';
         if (!extendError) {
            const isId = borrower.market === 'ID';
            const locale = isId ? idLocaleOf(borrower.preferred_locale) : 'en';
            const app = { text: locale === 'id' ? 'Buka Moodeng' : 'Open Moodeng', url: isId ? idStepUrl('facebook') : APPLY_URL };
            const keyboard: TelegramInlineKeyboard = [
               [{ text: locale === 'id' ? '💬 Buka chat Moodeng Credit' : '💬 Open the Moodeng Credit chat', url: MESSENGER_PAGE_URL }],
               // ID track: a login_url button, so Telegram's browser opens the app signed in.
               [isId ? appButton(app) : app]
            ];
            try {
               await sendTelegramMessage(borrower.chat_id, buildStuckTelegram(code.code, locale), { inlineKeyboard: keyboard });
               email = 'telegram_sent';
            } catch (err) {
               console.error('messenger-stuck-alerts: telegram nudge failed', err instanceof Error ? err.message : err);
            }
         }
      }

      // How they signed up and where in onboarding they got stuck.
      const onboarding = await loadOnboardingTimeline(svc, borrower.id);
      const text = [
         buildMessengerStuckAlert(borrower, code, now, email, twin),
         ...signupLines(onboarding),
         ...timelineLines(onboarding)
      ].join('\n');
      if (kycChatId) {
         await sendAdminCard(svc, kycChatId, {
            kind: 'messenger',
            refId: borrower.id,
            text,
            keyboard: messengerStuckKeyboard(borrower.id, PAGE_INBOX_URL, undefined, borrower.username)
         }).catch((err: unknown) =>
            console.error('messenger-stuck-alerts: telegram send failed', err instanceof Error ? err.message : err)
         );
      }
      await postDiscord(
         {
            content: `${text}\n(The button is on the card in the Telegram KYC group.)\n${OPEN_IN_ADMIN_TEXT}: <${adminUserUrl(borrower.id, borrower.username)}>`
         },
         // Remembered: edited to MESSENGER VERIFIED once they're verified, from any path.
         { prefer: ['DISCORD_KYC_WEBHOOK_URL'], ref: { svc, kind: 'messenger', refId: borrower.id } }
      );
      alerted += 1;
   }

   return json({ ok: true, alerted, posters });
});

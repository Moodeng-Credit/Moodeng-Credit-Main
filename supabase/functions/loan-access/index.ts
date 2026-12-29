import { runFeeDiscountTick } from '../_shared/feeDiscountHandler.ts';
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { personName, stampDecisionCards } from '../_shared/adminCards.ts';
import { postDiscord } from '../_shared/discord.ts';
import { isInternalRequest } from '../_shared/internalAuth.ts';
import { collectGateDigest, formatGateDigest } from '../_shared/gateDigest.ts';
import { runBookCallNudges } from '../_shared/bookCallNudge.ts';
import { runIntakeRemindLater } from '../_shared/intakeRemindLater.ts';
import { runPrescreenStartNudges } from '../_shared/prescreenStartNudge.ts';
import { runSignupEmailNudges } from '../_shared/signupEmailNudge.ts';
import { runSignupNoPapers } from '../_shared/signupNoPapers.ts';
import { runUnfinishedSignup } from '../_shared/unfinishedSignup.ts';
import { runPaceLevel2Alerts } from '../_shared/paceTeamAlert.ts';
import { runFeedReminders } from '../_shared/feedReminder.ts';
import { cancelUpcomingCall } from '../_shared/callCancel.ts';
import { cancelAndOfferRebook } from '../_shared/callRebook.ts';
import { approveUser, BORROWER_COLUMNS, decideRejectFollowUp, getAdminChatId, ghostUser, notifyAdminsOfRequest, notifyBorrower, PAGE_INBOX_URL, rejectUser, REQUEST_COLUMNS, shortId, SITE_URL, unghostUser, who } from '../_shared/loanAccess.ts';
import { callComesFirst, needsPreKycGate } from '../_shared/preKycGate.ts';
import { isIdStep, loadIdStatus, notifyIdNextStep, sendIdTelegram } from '../_shared/idTrack.ts';
import { sendTelegramMessage } from '../_shared/telegram.ts';
import { checkFacebookProfile } from '../_shared/facebookProfileCheck.ts';
import { getMessengerContact } from '../_shared/sendpulse.ts';
import { liveDbPingDeps, newDbPingMemory, runDbPing } from '../_shared/dbPing.ts';

// Connect → Approve → Apply (docs/HANDOFF_BORROWER_VERIFICATION.md §13).
//
//   action=submit  (borrower JWT)  — the "Let's connect" card. Requires a proven contact line
//                                   (Messenger, or WhatsApp once live), flips the borrower to
//                                   pending, records the reach-out, and pings admins on Telegram
//                                   + Discord. The live flow (telegram_bot_settings.loan_flow) sets
//                                   the kind: 'approval' → Approve/Reject buttons; 'call' → needs a
//                                   booked video call, decided by Showed up / No-show after it.
//                                   Referred borrowers are always 'call' requests — a setup call
//                                   with Emma (local exchange) — whichever gated flow is on.
//                                   In 'open' there's no gate, so submit is refused — except for
//                                   the pre-KYC gate (new, unverified borrowers meet the team before
//                                   KYC; _shared/preKycGate.ts), which is always a 'call' request.
//   action=expire  (hourly cron)   — pending requests older than 7 days go back to none, with a
//                                   nudge to reach out again. Idempotent and only touches rows
//                                   already past expires_at, so an extra call is harmless.
//   action=gate_digest (daily cron) — the admin check-in: calls waiting on a ✅ / ❌, and people who
//                                   connected Messenger but never booked. Sent at most once a day
//                                   (claimed in telegram_bot_settings), so an extra call is harmless.
//   action=book_nudge (hourly cron) — passed the pre-screening but no call booked: up to two
//                                   reminders (Messenger + push + text), 09:00–21:00 Manila
//                                   (_shared/bookCallNudge.ts). Claimed per reminder, so extra calls are harmless.
//                                   The same run posts the pace engine's first-time "level 2" team line
//                                   (_shared/paceTeamAlert.ts; pace_state.told_at, any hour, switch-independent).
//                                   The same run sends "Moodeng is hungry" (_shared/feedReminder.ts; switch
//                                   feed_reminder, default off).
//   action=start_nudge (hourly cron) — connected Facebook but never sent the pre-screening: up to two
//                                   reminders (Messenger + push + text + WhatsApp), 09:00–21:00 Manila
//                                   (_shared/prescreenStartNudge.ts). Claimed per reminder, like book_nudge.
//                                   The same run sends the income questions' "Remind me later" (30 days
//                                   after a Not yet; _shared/intakeRemindLater.ts).
//                                   And new sign-ups who sent no papers: day 2 / day 5 reminders, day 7 turn-down
//                                   (_shared/signupNoPapers.ts; switch signup_no_papers, default off).
//   {"signup_no_papers": true, "dry": true} (server only) — that rule alone: who would get what, sends nothing.
//   action=id_step (borrower JWT, Indonesia track) — the app finished a step it saves itself; the
//                                   bot says "✅ done — next: …" on Telegram (_shared/idTrack.ts).
//   action=cancel_rejected_calls (server only) — cancels calls still booked by rejected people.
//   action=ghost_user / unghost_user (server only) {user_id, by?} — /ghost and /unghost
//   action=reject_user (server only) {user_id, by?} — the same reject as Telegram's 🚫 / the call
//                                   sheet's 1 (rejectUser): decides their pending request, cancels the
//                                   call, messages them, stamps cards. For the team when no admin
//                                   session is at hand (George 2026-11-16).
//   action=referral_alert (DB trigger on redeem) — posts "🎟️ code X used by …" to the admin
//                                   Telegram + Discord. Deduped by referral_redemptions.alerted_at,
//                                   so it can only ever fire once per real redemption.
//   action=db_ping (public key, Mac launchd every 3 min) {state?, prev_timeout?} — times one tiny
//                                   database read; over 5 s or failed → "⚠️ Database is not answering"
//                                   to the team Telegram without touching the database (≤1 per 30 min),
//                                   then one "✅ answering again". Returns {ok, ms, alerted?, recovered?,
//                                   state} only — never data, never caller text (_shared/dbPing.ts).
//
// The decision itself happens in telegram-webhook (buttons or /approve /reject).
// verify_jwt stays on (project default): every caller needs a valid project token, and submit
// additionally resolves the borrower from that token — never from the body.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// db_ping's own memory: a second layer only (workers are short-lived; the Mac carries the signed state).
const dbPingMemory = newDbPingMemory();

const MAX_REASON = 500;
const MAX_NAME = 80;
const MAX_REFERRAL = 40;

const clip = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// Rejected people who still have a call booked (rejected before Reject cancelled calls itself, or a
// cancel that failed at the time): take those calls off Cal.com. Scheduler / server only.
// deno-lint-ignore no-explicit-any
const cancelRejectedCalls = async (req: Request, svc: any) => {
   if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
   const { data, error } = await svc
      .from('users')
      .select('id')
      .eq('loan_access_status', 'rejected')
      .not('video_call_booking_uid', 'is', null)
      .gt('video_call_starts_at', new Date().toISOString());
   if (error) throw new Error(error.message);
   const results: Array<{ user: string; cancelled: boolean; why: string | null }> = [];
   for (const row of (data ?? []) as Array<{ id: string }>) {
      const why = await cancelUpcomingCall(svc, row.id, 'the team (rejected)', { stamp: false });
      results.push({ user: shortId(row.id), cancelled: !why, why });
   }
   return json({ ok: true, results });
};

// deno-lint-ignore no-explicit-any
const submit = async (req: Request, svc: any, body: Record<string, unknown>) => {
   const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }
   });
   const { data: auth } = await authClient.auth.getUser();
   const userId = auth?.user?.id;
   if (!userId) return json({ ok: false, error: 'unauthorized' }, 401);

   const { data: borrower, error } = await svc
      .from('users')
      .select(`${BORROWER_COLUMNS}, user_role, account_status, redeemed_referral_code_id`)
      .eq('id', userId)
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (!borrower) return json({ ok: false, error: 'no_profile' }, 404);
   if (borrower.account_status && borrower.account_status !== 'active') return json({ ok: false, error: 'account_inactive' }, 403);
   if (borrower.user_role === 'lender') return json({ ok: false, error: 'not_borrower' }, 403);

   // Already through, or already waiting — report the state rather than erroring, so a double tap
   // or a stale screen just lands on the right card.
   if (borrower.loan_access_status === 'approved' || borrower.loan_access_status === 'pending') {
      return json({ ok: true, status: borrower.loan_access_status });
   }

   // Rejected is final: a new reach-out would flip them back to pending and onto the team's list
   // again. Only an admin's /reopen lets them ask again.
   if (borrower.loan_access_status === 'rejected') return json({ ok: false, error: 'rejected' }, 403);

   // Indonesia track: the call comes after every other onboarding step (id_onboarding_status), and
   // it's always a call request, whatever the loan flow.
   const idStatus = await loadIdStatus(svc, userId);
   const idTrack = idStatus?.market === 'ID';
   if (idTrack && idStatus?.readyForCall !== true) {
      return json({ ok: false, error: 'ID_ONBOARDING_INCOMPLETE', next: idStatus?.next ?? null }, 409);
   }

   // Pre-KYC gate: a new borrower meets the team before KYC, whatever the loan flow — always a call.
   const preKyc = await needsPreKycGate(svc, userId);
   const { data: flowData } = await svc.rpc('get_loan_flow');
   const flow = typeof flowData === 'string' ? flowData : 'open';
   // ID already checked, but the team said yes to a call only: that call is booked here too.
   const callFirst = !preKyc && (await callComesFirst(svc, userId));
   if (flow === 'open' && !preKyc && !callFirst && !idTrack) return json({ ok: false, error: 'gate_off' }, 409);
   // Referred → Emma's setup call, even in the approval flow.
   const isCallRequest = idTrack || preKyc || callFirst || flow === 'call' || Boolean(borrower.redeemed_referral_code_id);

   // Journey v2 (migration 20261117200000): proof of income + the 3 videos come before the call.
   if (!idTrack) {
      const { data: v2Blocking } = await svc.rpc('team_journey_v2_blocking', { p_user_id: userId });
      if (v2Blocking === true) return json({ ok: false, error: 'verify_first' }, 409);
   }

   // Pre-screening path (affiliate link, migration 20261118090000): the team's ✅ comes before the call.
   if (!idTrack) {
      const { data: prescreenBlocking } = await svc.rpc('team_prescreen_blocking', { p_user_id: userId });
      if (prescreenBlocking === true) return json({ ok: false, error: 'prescreen_first' }, 409);
   }

   // Call request: the reach-out IS the booked call, so there must be one coming up.
   if (isCallRequest && !(borrower.video_call_starts_at && Date.parse(borrower.video_call_starts_at) > Date.now())) {
      return json({ ok: false, error: 'call_not_booked' }, 400);
   }

   // The whole point of connecting: we must have a line we've proven works.
   const channel = borrower.messenger_verified_at ? 'messenger' : borrower.whatsapp_verified_at ? 'whatsapp' : null;
   if (!channel) return json({ ok: false, error: 'contact_not_verified' }, 400);

   // Passed the pre-screening: they already said what the loan is for there, so the booking link
   // can open straight on the calendar without a "your goal" page (pre-screened
   // people got stuck there before booking).
   let reason = clip(body.reason, MAX_REASON);
   if (reason.length < 3) reason = clip(await prescreenPurpose(svc, userId), MAX_REASON);
   if (reason.length < 3) return json({ ok: false, error: 'reason_required' }, 400);

   const { data: request, error: insertError } = await svc
      .from('loan_access_requests')
      .insert({
         user_id: userId,
         display_name: clip(body.displayName, MAX_NAME) || borrower.display_name || null,
         reason,
         referral_code: clip(body.referralCode, MAX_REFERRAL).toUpperCase() || null,
         channel,
         kind: isCallRequest ? 'call' : 'approval',
         // A call request stays open until a week after the call, not a week after booking.
         ...(isCallRequest && borrower.video_call_starts_at
            ? { expires_at: new Date(Date.parse(borrower.video_call_starts_at) + 7 * 86400000).toISOString() }
            : {})
      })
      .select(REQUEST_COLUMNS)
      .single();
   if (insertError) {
      // Unique open-request index: a concurrent submit already created it.
      if (insertError.code === '23505') return json({ ok: true, status: 'pending' });
      throw new Error(insertError.message);
   }

   const { error: statusError } = await svc.from('users').update({ loan_access_status: 'pending' }).eq('id', userId);
   if (statusError) throw new Error(statusError.message);

   await notifyAdminsOfRequest(svc, request, borrower);
   return json({ ok: true, status: 'pending' });
};

// Indonesia track: the app finished a step it saves itself (joined the track = 'telegram', About you,
// Facebook profile link, Walt address) → "✅ <step> selesai — langkah berikutnya: …" on Telegram. The
// status RPC decides whether the step really is done; a step that isn't just gets "what's next".
// deno-lint-ignore no-explicit-any
const idStep = async (req: Request, svc: any, body: Record<string, unknown>) => {
   const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }
   });
   const { data: auth } = await authClient.auth.getUser();
   const userId = auth?.user?.id;
   if (!userId) return json({ ok: false, error: 'unauthorized' }, 401);
   if (!isIdStep(body.step)) return json({ ok: false, error: 'bad_step' }, 400);
   // "Lanjut di Telegram": a step that doesn't work in this browser (camera, upload) — the bot sends a
   // signed-in button to that step, which opens in Telegram's own browser.
   if (body.continueInTelegram === true) {
      // At most one a minute per person (users.id_continue_sent_at, migration 20261107180000).
      const minuteAgo = new Date(Date.now() - 60_000).toISOString();
      const { data: claimed } = await svc
         .from('users')
         .update({ id_continue_sent_at: new Date().toISOString() })
         .eq('id', userId)
         .or(`id_continue_sent_at.is.null,id_continue_sent_at.lt.${minuteAgo}`)
         .select('id')
         .maybeSingle();
      if (!claimed) return json({ ok: false, error: 'too_soon' }, 429);
      const sent = await sendIdTelegram(svc, userId, 'continue_in_telegram', { next: body.step });
      return json({ ok: true, sent });
   }
   const sent = await notifyIdNextStep(svc, userId, body.step);
   return json({ ok: true, sent });
};

// deno-lint-ignore no-explicit-any
const expire = async (svc: any) => {
   const { data: stale, error } = await svc
      .from('loan_access_requests')
      .update({ status: 'expired', decided_at: new Date().toISOString(), decided_by: 'cron' })
      .eq('status', 'pending')
      .lt('expires_at', new Date().toISOString())
      .select('user_id');
   if (error) throw new Error(error.message);

   let nudged = 0;
   for (const row of (stale ?? []) as Array<{ user_id: string }>) {
      // Only reset users still pending — never downgrade someone an admin decided meanwhile.
      const { data: borrower } = await svc
         .from('users')
         .update({ loan_access_status: 'none' })
         .eq('id', row.user_id)
         .eq('loan_access_status', 'pending')
         .select(BORROWER_COLUMNS)
         .maybeSingle();
      if (!borrower) continue;
      await stampDecisionCards(
         svc,
         'loan_access',
         row.user_id,
         `⌛ EXPIRED — nobody decided in time; ${personName(borrower)} was asked if they still want to borrow`,
         { by: 'auto (request expired)' }
      );
      await notifyBorrower(svc, borrower, 'expired');
      nudged++;
   }
   return json({ ok: true, expired: stale?.length ?? 0, nudged });
};

// deno-lint-ignore no-explicit-any
const referralAlert = async (svc: any, body: Record<string, unknown>) => {
   const userId = typeof body.userId === 'string' ? body.userId : '';
   if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ ok: false, error: 'bad_user' }, 400);

   // Claim the alert: only a logged, not-yet-alerted redemption gets through.
   const { data: redemption, error } = await svc
      .from('referral_redemptions')
      .update({ alerted_at: new Date().toISOString() })
      .eq('user_id', userId)
      .is('alerted_at', null)
      .select('code, referral_code_id')
      .maybeSingle();
   if (error) throw new Error(error.message);
   if (!redemption) return json({ ok: true, alerted: false });

   const { data: borrower } = await svc.from('users').select('id, username, email, display_name').eq('id', userId).maybeSingle();
   const { count } = redemption.referral_code_id
      ? await svc.from('referral_redemptions').select('user_id', { count: 'exact', head: true }).eq('referral_code_id', redemption.referral_code_id)
      : { count: null };
   const text = [
      `🎟️ Referral code ${redemption.code ?? '?'} just used`,
      `By: ${borrower ? who(borrower) : userId}`,
      count ? `Times this code has been used: ${count}` : null,
      // New (not yet ID-verified) referred borrowers meet Emma on a setup call before KYC (pre-KYC
      // gate); verified ones still apply straight away in the open flow.
      'If they\'re new: setup call with Emma first, then ID verification and their loan.'
   ]
      .filter(Boolean)
      .join('\n');

   const chat = await getAdminChatId(svc);
   if (chat) {
      try {
         await sendTelegramMessage(chat, text);
      } catch (err) {
         console.error('loan-access: referral alert telegram failed', err instanceof Error ? err.message : err);
      }
   }
   await postDiscord({ content: text }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
   return json({ ok: true, alerted: true });
};

// deno-lint-ignore no-explicit-any
const gateDigest = async (req: Request, svc: any) => {
   // Scheduler only: the public anon key is a valid project JWT, so the gateway check isn't enough.
   if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);

   // Once a day (Manila date); the day is only marked done after a successful send, so a failed
   // run can simply be retried.
   const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
   const { data: last } = await svc.from('telegram_bot_settings').select('value').eq('key', 'gate_digest_date').maybeSingle();
   if (last?.value === today) return json({ ok: true, sent: false, reason: 'already_sent' });

   const { waiting, unbooked } = await collectGateDigest(svc);
   const text = formatGateDigest(waiting, unbooked);
   if (!text) return json({ ok: true, sent: false, reason: 'nothing_to_report' });
   const chat = await getAdminChatId(svc);
   if (!chat) return json({ ok: false, error: 'no_admin_chat' }, 500);
   // A list, not one decision — so links, not buttons: the panel and the inbox to act from.
   await sendTelegramMessage(chat, text, {
      inlineKeyboard: [
         [
            { text: '📞 Call approvals', url: `${SITE_URL}/admin/calls` },
            { text: '💬 Open Page inbox', url: PAGE_INBOX_URL }
         ]
      ]
   });
   const { error: markError } = await svc.from('telegram_bot_settings').upsert({ key: 'gate_digest_date', value: today }, { onConflict: 'key' });
   if (markError) console.error('loan-access: marking gate digest sent failed', markError.message);
   await postDiscord({ content: text }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] });
   return json({ ok: true, sent: true, waiting: waiting.length, unbooked: unbooked.length });
};

// Dry run of the Facebook profile check (facebookProfileCheck.ts) over people already connected:
// returns each one's flags and saves their picture hash (so the grey default is spotted from the
// start), but never rejects anyone. Server only. {user_ids?: string[], limit?: number}
// deno-lint-ignore no-explicit-any
const fbProfileProbe = async (req: Request, svc: any, body: Record<string, unknown>) => {
   if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
   const ids = Array.isArray(body.user_ids) ? (body.user_ids as unknown[]).map(String) : null;
   const limit = Math.min(Math.max(Number(body.limit) || 40, 1), 150);
   let query = svc.from('users').select('id, messenger_psid').not('messenger_psid', 'is', null);
   query = ids ? query.in('id', ids) : query.order('messenger_verified_at', { ascending: false, nullsFirst: false }).limit(limit);
   const { data: rows, error } = await query;
   if (error) return json({ ok: false, error: error.message }, 500);
   const results = [];
   for (const row of (rows ?? []) as Array<{ id: string; messenger_psid: string }>) {
      const contact = await getMessengerContact(row.messenger_psid);
      const check = await checkFacebookProfile(svc, row.id, contact);
      results.push({
         user_id: row.id,
         found: Boolean(contact),
         keys: Object.keys(contact?.channel_data ?? {}),
         photo_url_host: check.photoUrl ? new URL(check.photoUrl).host : null,
         photo_error: check.photoError,
         flags: check.flags,
         hash: check.photoHash?.slice(0, 16) ?? null,
         bytes: check.photoBytes,
         shared: check.sharedWith
      });
   }
   return json({ ok: true, results });
};

/** Their pre-screening answer to "What is this loan for?", or '' if they have none. */
// deno-lint-ignore no-explicit-any
const prescreenPurpose = async (svc: any, userId: string): Promise<string> => {
   const { data } = await svc
      .from('pre_screenings')
      .select('answers')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   const answers = ((data as { answers?: unknown } | null)?.answers ?? []) as Array<{ q?: string; text?: string }>;
   const purpose = Array.isArray(answers) ? answers.find((a) => a?.q === 'purpose')?.text : null;
   return typeof purpose === 'string' ? purpose.trim() : '';
};

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
   if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
   if (!SUPABASE_URL || !SERVICE_KEY) {
      console.error('loan-access: missing SUPABASE_URL / service key');
      return json({ error: 'not_configured' }, 500);
   }

   const svc = createClient(SUPABASE_URL, SERVICE_KEY);
   const body = ((await req.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;

   try {
      // First, before anything that reads the database: the outside-the-database alarm.
      if (body.action === 'db_ping') {
         const res = await runDbPing({ state: body.state, prev_timeout: body.prev_timeout }, liveDbPingDeps(svc, SERVICE_KEY), dbPingMemory);
         return json(res);
      }
      if (body.action === 'submit') return await submit(req, svc, body);
      if (body.action === 'expire') return await expire(svc);
      if (body.action === 'referral_alert') return await referralAlert(svc, body);
      if (body.action === 'gate_digest') return await gateDigest(req, svc);
      if (body.action === 'book_nudge') {
         if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
         // Three jobs ride on this hourly run. Each one is on its own: a failure in one never stops the others,
         // and never fails the reminders.
         const nudges = await runBookCallNudges(svc, Date.now(), { dry: body.dry === true });
         // The pace engine's first-time level-2 line to the team (_shared/paceTeamAlert.ts).
         let pace: unknown;
         try {
            pace = await runPaceLevel2Alerts(svc, { dry: body.dry === true });
         } catch (err) {
            pace = { ok: false, told: 0, error: err instanceof Error ? err.message : String(err) };
         }
         // Fee discount (spec 6k): retries waiting top-ups, repairs half-finished closes, tells lenders and
         // re-alerts the team once a day. Does nothing when nothing is waiting; skipped on a dry run.
         let feeDiscount: unknown = null;
         if (body.dry !== true) {
            try {
               feeDiscount = await runFeeDiscountTick(svc);
            } catch (err) {
               console.error('book_nudge: fee discount tick failed', err);
               feeDiscount = { ok: false, error: err instanceof Error ? err.message : String(err) };
            }
         }
         // PANDESAL ECONOMY HOOK (spec 6q): "Moodeng is hungry", once a day per person, switch feed_reminder (default
         // off; _shared/feedReminder.ts). On its own: it never breaks the jobs above.
         let feed: unknown;
         try {
            feed = await runFeedReminders(svc, { dry: body.dry === true });
         } catch (err) {
            console.error('book_nudge: feed reminders failed', err);
            feed = { ok: false, sent: 0, error: err instanceof Error ? err.message : String(err) };
         }
         return json({ ...nudges, pace, ...(feeDiscount ? { fee_discount: feeDiscount } : {}), feed });
      }
      if (body.action === 'start_nudge') {
         if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
         const started = await runPrescreenStartNudges(svc, Date.now(), { dry: body.dry === true });
         // Same hourly run: "Remind me later" from the income questions' Not yet screen, 30 days on
         // (_shared/intakeRemindLater.ts). On its own: it never breaks the reminders above.
         let intakeRemind: unknown;
         try {
            intakeRemind = await runIntakeRemindLater(svc, Date.now(), { dry: body.dry === true });
         } catch (err) {
            console.error('start_nudge: intake remind later failed', err);
            intakeRemind = { ok: false, error: err instanceof Error ? err.message : String(err) };
         }
         // Same hourly run: new sign-ups who sent no papers (_shared/signupNoPapers.ts). On its own as well.
         let noPapers: unknown;
         try {
            noPapers = await runSignupNoPapers(svc, { dry: body.dry === true });
         } catch (err) {
            console.error('start_nudge: signup no papers failed', err);
            noPapers = { ok: false, error: err instanceof Error ? err.message : String(err) };
         }
         // Same hourly run: an email to people who made an account and never connected Messenger
         // (_shared/signupEmailNudge.ts, switch signup_email_nudge, OFF unless 'on'). On its own as well.
         let emailNudge: unknown;
         try {
            emailNudge = await runSignupEmailNudges(svc, Date.now(), { dry: body.dry === true });
         } catch (err) {
            console.error('start_nudge: signup email nudge failed', err);
            emailNudge = { ok: false, error: err instanceof Error ? err.message : String(err) };
         }
         return json({ ...started, intake_remind: intakeRemind, no_papers: noPapers, email_nudge: emailNudge });
      }
      if (body.signup_no_papers === true) {
         if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
         return json(await runSignupNoPapers(svc, { dry: body.dry === true }));
      }
      // Stopped in the middle of sign-up after sending something (_shared/unfinishedSignup.ts, every 10 minutes).
      if (body.unfinished_signup === true) {
         if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
         return json(await runUnfinishedSignup(svc, { dry: body.dry === true }));
      }
      if (body.action === 'id_step') return await idStep(req, svc, body);
      if (body.action === 'cancel_rejected_calls') return await cancelRejectedCalls(req, svc);
      if (body.action === 'rebook_call') {
         // Cancel their booked call and send the booking link again (they picked the wrong time).
         // offer: false = cancel only, nothing sent to them.
         if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
         if (typeof body.user_id !== 'string') return json({ ok: false, error: 'user_id required' }, 400);
         const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 60) : 'team';
         return json(await cancelAndOfferRebook(svc, body.user_id, by, { offer: body.offer !== false }));
      }
      if (body.action === 'reject_user') {
         if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
         if (typeof body.user_id !== 'string') return json({ ok: false, error: 'user_id required' }, 400);
         const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 60) : 'team';
         return json(await rejectUser(svc, body.user_id, by));
      }
      if (body.action === 'ghost_user' || body.action === 'unghost_user') {
         // Same as /ghost and /unghost in the admin Telegram channels (quiet reject + Messenger bot off).
         if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
         if (typeof body.user_id !== 'string') return json({ ok: false, error: 'user_id required' }, 400);
         const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 60) : 'team';
         return json(body.action === 'ghost_user' ? await ghostUser(svc, body.user_id, by) : await unghostUser(svc, body.user_id, by));
      }
      if (body.action === 'approve_user') {
         // Rejected → same as the rejected card's "✅ Approve after all"; anyone else → the admin panel's
         // approve. Both stamp cards, send "You're approved" and post the Discord line.
         // Also counts as the intro call, like the admin panel's approve_user, so the loan form
         // doesn't ask them to book another call.
         if (!(await isInternalRequest(svc, req))) return json({ ok: false, error: 'unauthorized' }, 401);
         if (typeof body.user_id !== 'string') return json({ ok: false, error: 'user_id required' }, 400);
         const by = typeof body.by === 'string' && body.by.trim() ? body.by.trim().slice(0, 60) : 'team';
         const { data: status } = await svc.from('users').select('loan_access_status').eq('id', body.user_id).maybeSingle();
         // Never rejected (e.g. passed the pre-screen, no call yet): the admin panel's approve.
         if ((status as { loan_access_status?: string | null } | null)?.loan_access_status !== 'rejected') {
            // Server only, on George's word: he is the one who may say yes before we saw the account they spend from.
            return json(await approveUser(svc, body.user_id, by, { skipSpending: true }));
         }
         const result = await decideRejectFollowUp(svc, body.user_id, 'approve', by, new Date(), { skipSpending: true });
         if (result.ok) {
            await svc
               .from('users')
               .update({ video_call_outcome: 'attended', video_call_outcome_at: new Date().toISOString() })
               .eq('id', body.user_id)
               .is('video_call_outcome', null);
         }
         return json(result);
      }
      if (body.action === 'fb_profile_probe') return await fbProfileProbe(req, svc, body);
      return json({ error: 'unknown_action' }, 400);
   } catch (err) {
      console.error('loan-access failed:', err instanceof Error ? err.message : err);
      return json({ ok: false, error: 'internal_error' }, 500);
   }
});

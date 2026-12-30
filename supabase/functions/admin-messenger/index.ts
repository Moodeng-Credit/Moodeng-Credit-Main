import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { runAutoRepay, runAutoRepayProbe, setupAutoRepayKey } from '../_shared/autoRepayRun.ts';
import { runCashoutCheckins } from '../_shared/cashoutCheckinRun.ts';
import { loadDiditMedia } from '../_shared/diditMedia.ts';
import { postDiscord } from '../_shared/discord.ts';
import {
   limitEarnedMessengerText,
   limitEarnedWhatsAppLine,
   limitEarnedProofMessengerText,
   limitEarnedProofWhatsAppLine,
   limitUpFirstName,
   limitUpLang,
   limitUpMessengerText,
   limitUpNote,
   limitUpWhatsAppLine,
   proofNeedOf,
   sendLimitEarnedOnce,
   spinReadyMessengerText,
   spinReadyWhatsAppLine
} from '../_shared/limitUpMessage.ts';
import { saveFacebookName, syncMessengerHistory, syncMessengerHistoryFromMeta } from '../_shared/messengerContactLog.ts';
import { ownContact, ownReadMode } from '../_shared/metaConversation.ts';
import {
   cleanTemplateParam,
   findPsidByName,
   readMessengerProfile,
   readPageConversation,
   readSubscribedApps,
   sendPageText,
   sendUtilityTemplate,
   setMessengerProfile,
   subscribePageEvents
} from '../_shared/metaMessenger.ts';
import { messengerProfileBody } from '../_shared/metaMenu.ts';
import { PAGE_EVENT_FIELDS } from '../_shared/metaReads.ts';
import { isMetaPsid } from '../_shared/metaInbound.ts';
import { currentNoSendPulseMode } from '../_shared/messengerOwnOnly.ts';
import { waDirectAdmin } from '../_shared/metaWhatsApp.ts';
import { decidePsidFill, missingPsidUserIds, stopReasonFor } from '../_shared/psidFill.ts';
import { MFA_REQUIRED, needsAuthenticatorCode } from '../_shared/secondStep.ts';
import {
   createWhatsAppTemplate,
   findMessengerContactIdByCode,
   FOLLOW_UP_TEMPLATE,
   getMessengerContact,
   getSendPulseMessengerContact,
   isInsideMessagingWindow,
   isSendPulseConfigured,
   listAllWhatsAppTemplates,
   listWhatsAppChats,
   listWhatsAppMessages,
   listWhatsAppTemplates,
   markWhatsAppRead,
   MESSENGER_TEMPLATE_SHAPES,
   messengerDisplayName,
   type MessengerTemplateShape,
   normalizeWhatsAppPhone,
   lastPageInboxTypedAt,
   probeMessengerChat,
   probeMessengerRawMessages,
   probeMessengerTemplate,
   replyWhatsAppText,
   sendMessengerMessage,
   type SendPulseContact,
   sendWhatsAppTemplateTo
} from '../_shared/sendpulse.ts';
import { backfillAttachments, BUCKET as ARCHIVE_BUCKET, checkBackupSort } from '../_shared/messengerAttachmentArchive.ts';
import { runWalletArrivals } from '../_shared/walletArrivalRun.ts';
import { weekdayProblem } from '../_shared/weekdayCheck.ts';

// Admin → Borrower contacts, Messenger side (SendPulse API; the key never reaches the browser):
//   { action: 'profiles', userIds }  → each verified borrower's Facebook name + whether we're inside
//                                      Messenger's 24h window (i.e. whether "Message" can send now).
//   { action: 'send', userId, text } → sends the admin's message to that borrower on Messenger.
//   { action: 'limit_up', userId, from, to } → "your credit limit went up" on Messenger + WhatsApp
//                                      (from the DB trigger private.notify_limit_up).
//   { action: 'limit_up', claim: true, claimId, userId, amount, from, to } → "Your +$X is waiting. Tap to
//                                      claim." (spec 6p; from app_private.tell_limit_earned when a raise is
//                                      EARNED. Same switch. ONE channel: Messenger inside its 24-hour window,
//                                      else WhatsApp; ONCE per claimId (limit_claims.told_at). The link goes
//                                      to the dashboard. Nothing is sent on the claim itself.)
//   { action: 'spin_held', items: [{ spinId, userId, loanId, reason }] } → tells the TEAM (Discord), one message, that Limit
//                                      Spin is due but cannot open: growth is paused, or they are not approved
//                                      (from app_private.unlock_limit_spins_at via pg_net). Nothing is sent
//                                      to the borrower.
//   { action: 'sync_history', userIds? } → saves Facebook names + backfills messenger_contact_events
//                                      from SendPulse's chat log (_shared/messengerContactLog.ts).
//   { action: 'auto_repay_run', dry? } → pay open vault loans from a fresh Instant Wallet deposit (_shared/autoRepayRun.ts).
//   { action: 'auto_repay_setup' } → make the auto-pay session key once; returns its address.
//   { action: 'cashout_checkin_run', dry?, sinceHours? } → "Did your money arrive?" ~1h after each cash-out,
//                                      WhatsApp replies, 24h no-reply notes (_shared/cashoutCheckinRun.ts;
//                                      pg_cron 'cashout-checkin'). dry = who would get it, nothing sent/saved.
//   { action: 'wallet_arrival_run', dry? } → "Money arrived in your wallet, tap Repay" to borrowers who
//                                      still owe, when USDC lands in their Moodeng wallet (_shared/walletArrivalRun.ts;
//                                      pg_cron 'wallet-arrival'). dry = who would get it, nothing sent/saved.
//   { action: 'archive_backfill', days?, dry? } → save older Messenger photos/files (messenger_attachments).
//   { action: 'sort_check', ids } → TEST: what DeepSeek would call these saved photos (up to 10), nothing saved.
//   { action: 'messenger_files', userId } → one person's saved Messenger photos/files + 1-hour links.
//   { action: 'paper_marks', files: [{ bucket, path }], userId?, make?, wait? } → where the useful parts of a paper are
//                                      (saved ones; make = look at the first file now if nothing is saved).
//   { action: 'agent_picks', userId } → the casino payments an agent can be asked to prove, checked on the pictures.
//   { action: 'didit_media', userId } → their Didit sessions: method, document, scores + fresh photo links
//                                      (_shared/diditMedia.ts; rides here because of the edge function cap).
//   { action: 'msg_template_probe', userId, name, language?, params, shapes?, messages? } → TEST: tries to send an
//                                      approved Messenger utility template to that ONE borrower via the
//                                      public API, stopping at the first accepted shape; returns every answer.
// WhatsApp inbox (Admin → Support → WhatsApp), so the team can chat on the business number without the
// WhatsApp Business app:
//   { action: 'wa_chats' }                         → recent chats + which Moodeng user each one is.
//   { action: 'wa_messages', contactId, markRead?, size? } → one chat's messages (markRead when opened).
//   { action: 'wa_send', contactId, text }         → free-text reply (only inside Meta's 24h window).
//   { action: 'wa_people_search', query }           → Moodeng users by name / @username / email / phone.
//   { action: 'wa_templates' }                     → approved templates.
//   { action: 'wa_follow_up_status' | 'wa_follow_up_submit' } → the after-24h "write anything" template.
//   { action: 'wa_send_template', contactId | phone, name, language, params } → template to a chat or a new number.
//   { action: 'wa_direct_check' | 'wa_direct_setup' | 'wa_direct_test' } → WhatsApp without SendPulse: read the
//     account at Meta, connect our app to it, send one test message (_shared/metaWhatsApp.ts waDirectAdmin).
// Active admins only — re-checked here against admin_users, like the other admin-* functions — or
// X-Admin-Token for server-side calls (pg_net), like admin-send-email.

const corsHeaders = {
   'Access-Control-Allow-Origin': '*',
   'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-admin-token',
   'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (body: unknown, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const MAX_PROFILES = 200;
const MAX_TEXT = 2000;

// deno-lint-ignore no-explicit-any
type Svc = any;

// users.messenger_psid should hold the SendPulse contact id, but older verifications may have stored
// Facebook's numeric PSID (which SendPulse rejects). Fall back to looking the contact up by the
// one-time code the borrower verified with — the flow saved it on their SendPulse contact.
const resolveContact = async (
   svc: Svc,
   userId: string,
   storedId: string | null,
   ownFirst = false
): Promise<{ id: string; contact: SendPulseContact; via?: 'meta' } | null> => {
   // Asked to read through our own app (switch messenger_own_read, or one request's via: 'meta'): Meta's
   // own thread says who they are and when they last wrote. No thread or no PSID: SendPulse, as before.
   if (ownFirst) {
      const own = await ownRead(svc, userId, storedId);
      if (own) return own;
   }
   // A Facebook PSID on file (confirmed through our own app, SendPulse never saw them): there is no SendPulse
   // contact to read, so their thread is read from Meta. If that fails, last_activity_at is unknown: window
   // checks read "closed" and callers that can use a Meta template do; sendMessengerMessage sends to the PSID.
   if (isMetaPsid(storedId)) {
      return (ownFirst ? null : await ownRead(svc, userId, storedId)) ?? { id: storedId, contact: { id: storedId, status: 1, last_activity_at: null } };
   }
   if (storedId) {
      const contact = await getMessengerContact(storedId);
      if (contact) return { id: storedId, contact };
   }
   const { data: codes } = await svc
      .from('contact_verification_codes')
      .select('code')
      .eq('user_id', userId)
      .eq('channel', 'messenger')
      .not('verified_at', 'is', null)
      .order('verified_at', { ascending: false })
      .limit(1);
   const code = (codes as Array<{ code: string }> | null)?.[0]?.code;
   const contactId = code ? await findMessengerContactIdByCode(code) : null;
   if (!contactId) return null;
   const contact = await getMessengerContact(contactId);
   if (!contact) return null;
   // Heal the stored id so reminders and the next lookup go straight to the right contact.
   if (contactId !== storedId) await svc.from('users').update({ messenger_psid: contactId }).eq('id', userId);
   return { id: contactId, contact };
};

// The Facebook PSID we hold for an account: the id on file when it is one, else their link row (the
// backfill and every code confirmed through our own app), else the sender id in our event log.
const psidForUser = async (svc: Svc, userId: string, storedId: string | null): Promise<string | null> => {
   if (isMetaPsid(storedId)) return storedId;
   const { data } = await svc.from('messenger_meta_links').select('meta_psid').eq('user_id', userId).order('linked_at', { ascending: false }).limit(1);
   const linked = (data as Array<{ meta_psid: string | null }> | null)?.[0]?.meta_psid;
   if (isMetaPsid(linked)) return linked;
   return storedId ? metaPsidForContact(svc, storedId) : null;
};

// One person read from our own records instead of SendPulse. Their id stays the one on file (the SendPulse
// contact id when they have one), so sends and the event log keep using the same id.
//   - When they last wrote: messenger_contacts.last_seen_at, kept by every message that reaches us. Checked
//     2026-12-14 against SendPulse for 200 people: 195 within two minutes, 5 older (the cautious side), none newer.
//   - Ghosted (/ghost): reads as disabled, as their SendPulse contact does.
//   - Meta's own thread is only asked for someone we have no record of (one call each: Meta rate-limits a
//     page of 200 asked at once, error 613).
const ownRead = async (svc: Svc, userId: string, storedId: string | null): Promise<{ id: string; contact: SendPulseContact; via: 'meta' } | null> => {
   const psid = await psidForUser(svc, userId, storedId);
   if (!psid) return null;
   const id = storedId ?? psid;
   const [{ data: seen }, { data: user }] = await Promise.all([
      svc.from('messenger_contacts').select('last_seen_at, facebook_name').eq('contact_id', id).maybeSingle(),
      svc.from('users').select('facebook_name, ghosted_at').eq('id', userId).maybeSingle()
   ]);
   const row = seen as { last_seen_at: string | null; facebook_name: string | null } | null;
   const account = user as { facebook_name: string | null; ghosted_at: string | null } | null;
   if (row?.last_seen_at) {
      const name = account?.facebook_name?.trim() || row.facebook_name?.trim() || null;
      return {
         id,
         contact: { id, status: account?.ghosted_at ? 3 : 1, last_activity_at: row.last_seen_at, unsubscribed_at: null, channel_data: name ? { name } : undefined },
         via: 'meta'
      };
   }
   // The newest 50 messages are enough for the name and the 24h / 7-day windows.
   const convo = await readPageConversation(svc, psid, 50);
   if (!convo) return null;
   return { id, contact: { ...ownContact(id, convo), ...(account?.ghosted_at ? { status: 3 } : {}) }, via: 'meta' };
};

// Switch messenger_own_read ('on'), or this one request asking for it (via: 'meta', for testing one account).
const readsThroughOwnApp = async (svc: Svc, body: { via?: unknown }): Promise<boolean> => {
   if (body.via === 'meta') return true;
   if (body.via === 'sendpulse') return false;
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_own_read').maybeSingle();
   return ownReadMode((data as { value?: string } | null)?.value) === 'on';
};

// Facebook's Page-scoped id for a SendPulse contact: the latest sender_id in our event log (same rule
// as private.messenger_meta_psid). Null when we never logged a message from them.
const metaPsidForContact = async (svc: Svc, contactId: string): Promise<string | null> => {
   // Confirmed through our own app and never seen by SendPulse: the id on file is the PSID already.
   if (isMetaPsid(contactId)) return contactId;
   const { data } = await svc
      .from('messenger_contact_events')
      .select('payload')
      .eq('contact_id', contactId)
      .order('created_at', { ascending: false })
      .limit(50);
   for (const row of (data ?? []) as Array<{ payload: { info?: { message?: { channel_data?: { sender_id?: unknown } } } } | null }>) {
      const id = String(row.payload?.info?.message?.channel_data?.sender_id ?? '');
      if (/^\d{5,25}$/.test(id) && id !== '1148756028310286') return id;
   }
   return null;
};

serve(async (req) => {
   if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
   if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

   const t0 = Date.now();
   const svc = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');

   // Auth: server-side token (X-Admin-Token = ADMIN_API_TOKEN, fail-closed), or an active admin's session.
   const adminToken = (Deno.env.get('ADMIN_API_TOKEN') ?? '').trim();
   const presentedToken = (req.headers.get('X-Admin-Token') ?? '').trim();
   if (presentedToken) {
      if (!adminToken || presentedToken !== adminToken) return json({ error: 'unauthorized' }, 401);
   } else {
      const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
      if (!token) return json({ error: 'Missing authorization token' }, 401);
      const { data: userData, error: userError } = await svc.auth.getUser(token);
      const callerId = userData?.user?.id;
      if (userError || !callerId) return json({ error: 'Invalid session' }, 401);
      const { data: adminRow } = await svc
         .from('admin_users')
         .select('user_id')
         .eq('user_id', callerId)
         .eq('active', true)
         .in('role', ['owner', 'admin', 'support'])
         .maybeSingle();
      if (!adminRow) return json({ error: 'Forbidden: admin account required' }, 403);
      if (needsAuthenticatorCode(token, userData.user?.factors)) return json(MFA_REQUIRED, 403);
   }

   // Admin → Test lab → "Statement photo reader" (test only, nothing stored): the photos come as a form, not JSON.
   // Loaded only when called, so the rest of this function never loads the image code.
   if ((req.headers.get('Content-Type') ?? '').toLowerCase().startsWith('multipart/form-data')) {
      const { statementReaderTest } = await import('../_shared/statementPhotoRead.ts');
      const out = await statementReaderTest(req, svc, { adminToken: Deno.env.get('ADMIN_API_TOKEN'), deepseekKey: Deno.env.get('DEEPSEEK_API_KEY') });
      return json(out.body, out.status);
   }

   const body = await req.json().catch(() => ({}));

   // Admin → Users → one person's page: Didit photos + what they verified with (not SendPulse).
   if (body.action === 'didit_media') {
      if (typeof body.userId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.userId)) return json({ error: 'bad userId' }, 400);
      return json(await loadDiditMedia(svc, body.userId));
   }

   // Every photo/file people sent the Page, saved (messenger_attachments, _shared/messengerAttachmentArchive.ts).
   // archive_backfill: older messages from messenger_contact_events whose links still work; call again until left = 0.
   if (body.action === 'archive_backfill') {
      const days = Math.min(Math.max(Number(body.days) || 30, 1), 60);
      return json(await backfillAttachments(svc, { days, dry: body.dry === true }));
   }
   if (body.action === 'sort_check') {
      const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x: unknown): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 10);
      return json(await checkBackupSort(svc, ids));
   }
   // paper_marks: where the useful parts of a paper are, for the big view (_shared/paperMarks.ts). wait: false = answer now
   // and save when done, for a server-side call: the database sends its calls in turn, and a slow one holds up the rest.
   if (body.action === 'paper_marks') {
      const { paperMarks } = await import('../_shared/paperMarks.ts');
      const run = paperMarks(svc, body);
      const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      if (body.wait === false && rt?.waitUntil) {
         rt.waitUntil(run);
         return json({ started: true });
      }
      const out = await run;
      return json(out.body, out.status);
   }
   // agent_picks: which casino payments an agent can be asked to prove, read again on the pictures, twice
   // (_shared/agentSecondLook.ts). Writes and sends nothing. Up to about a minute.
   if (body.action === 'agent_picks') {
      if (typeof body.userId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.userId)) return json({ error: 'bad userId' }, 400);
      const { secondLook } = await import('../_shared/agentSecondLook.ts');
      try {
         return json(await secondLook(svc, body.userId));
      } catch (err) {
         console.error('agent picks:', err instanceof Error ? err.message : err);
         return json({ error: 'could not read their history' }, 502);
      }
   }
   // messenger_files: one person's saved Messenger photos/files with 1-hour links (Admin → their page).
   if (body.action === 'messenger_files') {
      if (typeof body.userId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.userId)) return json({ error: 'bad userId' }, 400);
      const { data, error } = await svc
         .from('messenger_attachments')
         .select('id, kind, path, mime, size, skipped, category, second_category, sent_at')
         .eq('user_id', body.userId)
         .order('sent_at', { ascending: false })
         .limit(200);
      if (error) return json({ error: error.message }, 500);
      const rows = (data ?? []) as Array<{ id: string; kind: string; path: string | null; mime: string | null; size: number | null; skipped: string | null; category: string | null; second_category: string | null; sent_at: string }>;
      const paths = rows.map((r) => r.path).filter((p): p is string => !!p);
      const { data: signed } = paths.length ? await svc.storage.from(ARCHIVE_BUCKET).createSignedUrls(paths, 3600) : { data: [] };
      const urlOf = new Map(((signed ?? []) as Array<{ path: string | null; signedUrl: string }>).map((x) => [x.path, x.signedUrl]));
      return json({ files: rows.map((r) => ({ ...r, url: r.path ? (urlOf.get(r.path) ?? null) : null })) });
   }

   // With the switch messenger_no_sendpulse on (or on test) Messenger does not need SendPulse's keys.
   if (!isSendPulseConfigured() && (await currentNoSendPulseMode()) === 'off') return json({ error: 'sendpulse_not_configured' }, 503);

   if (body.action === 'profiles') {
      const ids = (Array.isArray(body.userIds) ? body.userIds : []).filter((id: unknown) => typeof id === 'string').slice(0, MAX_PROFILES);
      if (!ids.length) return json({ profiles: [] });
      const { data: users } = await svc
         .from('users')
         .select('id, messenger_psid, messenger_verified_at, facebook_name')
         .in('id', ids)
         .not('messenger_verified_at', 'is', null);
      const ownFirst = await readsThroughOwnApp(svc, body);
      const profiles = await Promise.all(
         ((users ?? []) as Array<{ id: string; messenger_psid: string | null; facebook_name: string | null }>).map(async (u) => {
            const resolved = await resolveContact(svc, u.id, u.messenger_psid, ownFirst);
            const name = resolved ? messengerDisplayName(resolved.contact) : null;
            // Keep the stored name current (it can change on Facebook). Read from Meta's thread, the name only
            // fills an empty one: a wrong link row must never rename an account.
            if (resolved?.via !== 'meta' || !u.facebook_name?.trim()) await saveFacebookName(svc, u.id, name, u.facebook_name);
            return {
               userId: u.id,
               name: name ?? u.facebook_name,
               canMessageNow: resolved ? isInsideMessagingWindow(resolved.contact) : false,
               lastActivityAt: resolved?.contact.last_activity_at ?? null,
               found: Boolean(resolved),
               via: resolved?.via ?? 'sendpulse'
            };
         })
      );
      return json({ profiles });
   }

   if (body.action === 'sync_history') {
      // Backfill Facebook names + every message each borrower sent us, from SendPulse's chat log.
      // userIds omitted → every borrower with a Messenger contact. Safe to re-run: logged messages are skipped.
      // Verified without a stored contact id too: resolveContact finds them by their verification code.
      let query = svc
         .from('users')
         .select('id, messenger_psid, facebook_name')
         .or('messenger_psid.not.is.null,messenger_verified_at.not.is.null');
      if (Array.isArray(body.userIds) && body.userIds.length) {
         query = query.in('id', body.userIds.filter((id: unknown) => typeof id === 'string').slice(0, MAX_PROFILES));
      }
      const { data: users, error } = await query.limit(MAX_PROFILES);
      if (error) return json({ error: error.message }, 500);
      const results = [];
      // Through our own app (switch messenger_own_read, or via: 'meta'): the thread comes from Meta. dryRun
      // counts what would be added and writes nothing. Someone with no PSID on file goes the SendPulse way.
      const ownFirst = await readsThroughOwnApp(svc, body);
      for (const u of (users ?? []) as Array<{ id: string; messenger_psid: string | null; facebook_name: string | null }>) {
         const psid = ownFirst ? await psidForUser(svc, u.id, u.messenger_psid) : null;
         if (psid) {
            const own = await syncMessengerHistoryFromMeta(
               svc,
               u.id,
               u.messenger_psid ?? psid,
               psid,
               u.facebook_name,
               (id) => readPageConversation(svc, id),
               body.dryRun === true
            );
            if (own.found) {
               results.push(own);
               continue;
            }
         }
         if (body.dryRun === true) {
            results.push({ userId: u.id, found: false, facebookName: null, added: 0, inbound: 0, dryRun: true });
            continue;
         }
         const resolved = await resolveContact(svc, u.id, u.messenger_psid);
         results.push(
            resolved
               ? await syncMessengerHistory(svc, u.id, resolved.id, u.facebook_name)
               : { userId: u.id, found: false, facebookName: null, added: 0, inbound: 0 }
         );
      }
      return json({ results });
   }

   // Facebook's own id for confirmed people our own app can't find (_shared/psidFill.ts). Reads it off their
   // SendPulse contact (gone there: by exact name at Meta, slow, so few at a time), checks it against Meta's copy of the chat, and saves it only with confirm: true.
   // Body { userIds, confirm? }. Returns the checks, never the ids. An id already on file is only checked
   // (same: does SendPulse agree with it?), never changed. Sends nothing.
   // Body { missing: true, confirm? }: picks the people itself, everyone with Facebook confirmed and no
   // Facebook id held in a link row or as the id on file (up to 30 a call; `missingTotal` says how many there
   // are). Run it BEFORE SendPulse is removed: afterwards only the slow search by name at Meta is left.
   if (body.action === 'psid_fill') {
      let ids = (Array.isArray(body.userIds) ? body.userIds : []).filter((id: unknown) => typeof id === 'string').slice(0, 30);
      let missingTotal: number | undefined;
      if (body.missing === true) {
         const [{ data: linkedUsers, error: usersError }, { data: linkRows, error: linksError }] = await Promise.all([
            svc.from('users').select('id, messenger_psid').not('messenger_verified_at', 'is', null).not('messenger_psid', 'is', null).order('id').limit(10000),
            svc.from('messenger_meta_links').select('user_id').limit(10000)
         ]);
         if (usersError || linksError) return json({ ok: false, reason: (usersError ?? linksError)?.message ?? 'lookup_failed' }, 500);
         const all = missingPsidUserIds((linkedUsers ?? []) as Array<{ id: string; messenger_psid: string | null }>, ((linkRows ?? []) as Array<{ user_id: string }>).map((l) => l.user_id));
         missingTotal = all.length;
         ids = all.slice(0, 30);
         if (!ids.length) return json({ ok: true, dryRun: body.confirm !== true, missingTotal: 0, results: [] });
      }
      if (!ids.length) return json({ ok: false, reason: 'missing_fields' }, 400);
      const { data: users, error } = await svc.from('users').select('id, messenger_psid, facebook_name').in('id', ids).not('messenger_verified_at', 'is', null);
      if (error) return json({ ok: false, reason: error.message }, 500);
      const results = [];
      // One at a time: Meta refuses a burst of thread reads (error 613).
      for (const u of (users ?? []) as Array<{ id: string; messenger_psid: string | null; facebook_name: string | null }>) {
         if (!u.messenger_psid || isMetaPsid(u.messenger_psid)) {
            results.push({ userId: u.id, outcome: u.messenger_psid ? 'already_psid' : 'no_contact' });
            continue;
         }
         // SendPulse itself, never our own record standing in for it (getMessengerContact does that once the
         // switch messenger_no_sendpulse covers them): only SendPulse's contact carries an id we do not have.
         const contact = isSendPulseConfigured() ? await getSendPulseMessengerContact(u.messenger_psid) : null;
         const raw = String((contact as { channel_data?: { id?: unknown } } | null)?.channel_data?.id ?? '').trim();
         const known = await psidForUser(svc, u.id, u.messenger_psid);
         if (known) {
            results.push({ userId: u.id, outcome: 'already_known', contactRead: Boolean(contact), same: raw === known });
            continue;
         }
         // SendPulse no longer has the contact: the one chat at Meta with their exact name (40 pages of 100).
         const from = isMetaPsid(raw) ? 'contact' : 'name';
         const psid = isMetaPsid(raw) ? raw : !contact && u.facebook_name?.trim() ? await findPsidByName(svc, u.facebook_name, 40) : null;
         const [convo, { data: logged, error: loggedError }, { data: links, error: linksError }] = await Promise.all([
            psid ? readPageConversation(svc, psid, 500) : Promise.resolve(null),
            svc.from('messenger_contact_events').select('occurred_at').eq('contact_id', u.messenger_psid).eq('kind', 'message').order('occurred_at', { ascending: false }).limit(100),
            psid ? svc.from('messenger_meta_links').select('user_id').eq('meta_psid', psid).neq('user_id', u.id) : Promise.resolve({ data: [], error: null })
         ]);
         if (loggedError || linksError) {
            results.push({ userId: u.id, outcome: 'lookup_failed' });
            continue;
         }
         // The same Facebook on an account with this very contact is the same person and already allowed.
         const others = ((links ?? []) as Array<{ user_id: string }>).map((l) => l.user_id);
         const { data: holders, error: holdersError } = await svc
            .from('users')
            .select('id, messenger_psid')
            .or([`messenger_psid.eq.${psid ?? '0'}`, ...(others.length ? [`id.in.(${others.join(',')})`] : [])].join(','))
            .neq('id', u.id);
         const heldByOther = Boolean(holdersError) || ((holders ?? []) as Array<{ messenger_psid: string | null }>).some((h) => h.messenger_psid !== u.messenger_psid);
         const decision = decidePsidFill({
            psid,
            from,
            names: [u.facebook_name, messengerDisplayName(contact)],
            convo,
            loggedAt: ((logged ?? []) as Array<{ occurred_at: string }>).map((e) => e.occurred_at),
            heldByOther
         });
         let saved = false;
         if (decision.outcome === 'save' && body.confirm === true) {
            const { error: saveError } = await svc.from('messenger_meta_links').insert({ user_id: u.id, meta_psid: psid, source: 'sendpulse' });
            if (saveError) console.error('[admin-messenger] psid_fill save failed', saveError.message);
            saved = !saveError;
         }
         results.push({ userId: u.id, ...decision, from, contactRead: Boolean(contact), messagesAtMeta: convo?.messages.length ?? 0, saved });
      }
      return json({ ok: true, dryRun: body.confirm !== true, ...(missingTotal === undefined ? {} : { missingTotal }), results });
   }

   // Before SendPulse is removed: copy who it holds as unsubscribed or disabled into our own stop flag
   // (messenger_contacts.stopped_at), so those people stay unmessaged when sends no longer ask SendPulse.
   // Body { offset?, limit?, confirm? }. Goes through people with Facebook confirmed, `limit` at a time (40 by
   // default, 80 at most: one SendPulse read each); call again with `nextOffset` until it is null. Without
   // confirm: true nothing is written. Returns counts and account ids, never names. Sends nothing.
   if (body.action === 'stop_import') {
      if (!isSendPulseConfigured()) return json({ ok: false, reason: 'sendpulse_not_configured' }, 503);
      const offset = Math.max(0, Math.floor(Number(body.offset) || 0));
      const limit = Math.min(80, Math.max(1, Math.floor(Number(body.limit) || 40)));
      const { data: users, error } = await svc
         .from('users')
         .select('id, messenger_psid')
         .not('messenger_verified_at', 'is', null)
         .not('messenger_psid', 'is', null)
         .order('id')
         .range(offset, offset + limit - 1);
      if (error) return json({ ok: false, reason: error.message }, 500);
      const rows = (users ?? []) as Array<{ id: string; messenger_psid: string }>;
      const out = { checked: 0, notInSendPulse: 0, unsubscribed: [] as string[], disabled: [] as string[], saved: 0 };
      for (const u of rows) {
         // A Facebook id on file: SendPulse never had this person.
         if (isMetaPsid(u.messenger_psid)) continue;
         out.checked++;
         const contact = await getSendPulseMessengerContact(u.messenger_psid);
         if (!contact) {
            out.notInSendPulse++;
            continue;
         }
         const reason = stopReasonFor(contact.status);
         if (!reason) continue;
         (reason === 'sendpulse_unsubscribed' ? out.unsubscribed : out.disabled).push(u.id);
         if (body.confirm !== true) continue;
         const { error: stopError } = await svc.rpc('messenger_stop_set', { p_contact_id: u.messenger_psid, p_reason: reason });
         if (stopError) console.error('[admin-messenger] stop_import save failed', stopError.message);
         else out.saved++;
      }
      return json({ ok: true, dryRun: body.confirm !== true, offset, nextOffset: rows.length === limit ? offset + limit : null, ...out });
   }

   // Test only: one Messenger utility template straight through Meta (our app, not SendPulse) to one
   // Page-scoped id. Body { psid, name?, params[] }. See _shared/metaMessenger.ts.
   if (body.action === 'meta_utility_test') {
      const psid = typeof body.psid === 'string' ? body.psid.trim() : '';
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'moodeng_repay_reminder';
      const params = (Array.isArray(body.params) ? body.params : []).map((p: unknown) => String(p ?? '').slice(0, 200));
      if (!psid || !params.length) return json({ ok: false, reason: 'missing_fields' }, 400);
      const wrongDay = weekdayProblem(params);
      if (wrongDay) return json({ ok: false, reason: wrongDay });
      return json(await sendUtilityTemplate(svc, psid, { name, params, byTeam: true }));
   }

   // Test only: one plain text reply straight through Meta (our app) to one Page-scoped id, to prove we
   // can answer people without SendPulse. Works only inside 24h of their last message. Body { psid, text }.
   // Test only: does SendPulse's chat log show our own app's direct sends as "typed by the team" (an echo)?
   // The booking and income-proof bots go quiet for a borrower the team typed to. Body { userId }. Returns
   // times and field names only, never message text.
   if (body.action === 'typed_probe') {
      const userId = typeof body.userId === 'string' ? body.userId : '';
      const { data: user } = await svc.from('users').select('messenger_psid').eq('id', userId).maybeSingle();
      const contactId = (user as { messenger_psid: string | null } | null)?.messenger_psid;
      if (!contactId) return json({ ok: false, reason: 'no_contact' });
      const typed = await lastPageInboxTypedAt(contactId, 60);
      const { messages, complete } = await probeMessengerChat(contactId, 60);
      return json({ ok: true, lastTypedAt: typeof typed === 'number' ? new Date(typed).toISOString() : typed === undefined ? 'unreachable' : null, complete, messages });
   }

   // Moving the ☰ menu and Get Started to our own app (_shared/metaMenu.ts).
   //   menu_read       what the Page shows today and which events each connected app is sent. Changes nothing.
   //   menu_register   registers our Get Started button and ☰ menu on the Page, replacing SendPulse's. Only
   //                   with confirm: true; without it, returns what would be registered.
   //   menu_subscribe  sets the events Meta sends our app (button taps, link taps, read marks). Only with
   //                   confirm: true.
   if (body.action === 'menu_read') {
      const [profile, apps] = await Promise.all([readMessengerProfile(svc), readSubscribedApps(svc)]);
      return json({ ok: profile.ok && apps.ok, profile, apps });
   }
   if (body.action === 'menu_register') {
      // restore: put back exactly what menu_read returned earlier (to undo a registration). Only the two
      // fields this action ever writes are accepted.
      const given = body.restore && typeof body.restore === 'object' ? (body.restore as { get_started?: unknown; persistent_menu?: unknown }) : null;
      const profile = given ? { get_started: given.get_started, persistent_menu: given.persistent_menu } : messengerProfileBody();
      if (given && (!given.get_started || !Array.isArray(given.persistent_menu))) return json({ ok: false, reason: 'bad_restore' }, 400);
      if (body.confirm !== true) return json({ ok: true, dryRun: true, profile });
      return json({ ...(await setMessengerProfile(svc, profile)), profile });
   }
   if (body.action === 'menu_subscribe') {
      // Meta replaces the whole list: the four our app had on 2026-12-14, button taps and link taps, (added
      // 2026-12-20, metaReads.ts) message_reads, so we can see who read our last message, and message_echoes
      // (metaEchoes.ts): what the Page itself sends, which is how we know the team typed to someone once
      // SendPulse's chat log is gone. Run menu_read first and compare: anything Meta lists for our app that is
      // not here would be dropped.
      const fields = [...PAGE_EVENT_FIELDS];
      if (body.confirm !== true) return json({ ok: true, dryRun: true, fields });
      return json({ ...(await subscribePageEvents(svc, fields)), fields });
   }

   if (body.action === 'meta_text_test') {
      const psid = typeof body.psid === 'string' ? body.psid.trim() : '';
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!psid || !text) return json({ ok: false, reason: 'missing_fields' }, 400);
      return json(await sendPageText(svc, psid, text));
   }

   // Every 30 min from pg_cron (private.meta_reminders_tick): send the due Messenger repay reminders
   // through Meta. Claims via meta_reminder_claim (08:00–20:59 Manila, switch meta_reminders_enabled),
   // reports each row back; failures retry up to 3 times, then the 11:00 Telegram list takes them.
   if (body.action === 'meta_reminders_run') {
      const { data: rows, error } = await svc.rpc('meta_reminder_claim');
      if (error) return json({ ok: false, reason: error.message }, 500);
      const results = [];
      for (const r of (rows ?? []) as Array<{
         id: number;
         psid: string | null;
         first_name: string;
         facebook_name: string | null;
         amount_text: string;
         due_text: string;
         kind: string;
      }>) {
         const psid = r.psid ?? (r.facebook_name ? await findPsidByName(svc, r.facebook_name) : null);
         const sent = psid
            ? await sendUtilityTemplate(svc, psid, { name: 'moodeng_repay_reminder', params: [r.first_name, r.amount_text, r.due_text], answers: true })
            : ({ ok: false, reason: 'no Messenger id for this person (not in event log, name not unique)', steps: [] } as const);
         await svc.rpc('meta_reminder_report', {
            p_id: r.id,
            p_status: sent.ok ? 'sent' : 'failed',
            p_detail: sent.ok ? `Meta direct ${r.psid ? '' : '(name lookup) '}${sent.messageId ?? ''}` : `Meta direct: ${sent.reason}`
         });
         results.push({ id: r.id, kind: r.kind, ok: sent.ok, reason: sent.ok ? null : sent.reason });
      }
      console.log(`[meta-reminders] ${results.length} claimed, ${results.filter((x) => x.ok).length} sent`);
      return json({ ok: true, claimed: results.length, results });
   }

   if (body.action === 'msg_template_probe') {
      const userId = typeof body.userId === 'string' ? body.userId : '';
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const language = typeof body.language === 'string' && body.language.trim() ? body.language.trim() : 'en';
      const params = (Array.isArray(body.params) ? body.params : []).map((p: unknown) =>
         String(p ?? '')
            .trim()
            .slice(0, 300)
      );
      const shapes = (Array.isArray(body.shapes) ? body.shapes : MESSENGER_TEMPLATE_SHAPES).filter(
         (s: unknown): s is MessengerTemplateShape => (MESSENGER_TEMPLATE_SHAPES as readonly unknown[]).includes(s)
      );
      if (!userId || !name || !params.length || params.some((p: string) => !p) || !shapes.length)
         return json({ ok: false, reason: 'missing_fields' }, 400);
      const { data: user } = await svc.from('users').select('id, messenger_psid, messenger_verified_at').eq('id', userId).maybeSingle();
      if (!user?.messenger_verified_at) return json({ ok: false, reason: 'not_verified' });
      const resolved = await resolveContact(svc, user.id, user.messenger_psid);
      if (!resolved) return json({ ok: false, reason: 'contact_not_found' });
      const raw = Array.isArray(body.messages) ? (body.messages as unknown[]) : null;
      const result = raw
         ? await probeMessengerRawMessages(resolved.id, { name, language, params }, raw)
         : await probeMessengerTemplate(resolved.id, { name, language, params }, shapes);
      console.log('[admin-messenger] msg_template_probe', JSON.stringify(result).slice(0, 2000));
      return json({ ...result, inWindow: isInsideMessagingWindow(resolved.contact) });
   }

   // The unlock job (app_private.unlock_limit_spins_at, pg_net) found spins that are due but can't open: growth
   // is paused or the borrower isn't approved. It sends ONE call per run with every stuck spin whose alert is
   // not confirmed yet ({ items: [{ spinId, userId, loanId, reason }] }; the older single { userId, loanId,
   // reason } shape still works). One Discord message for all of them; only when Discord accepted it are the
   // spins confirmed (public.mark_spins_alerted), otherwise this answers 502 and the job tries again an hour
   // later. Team only; the borrower hears nothing. Admin: public.admin_held_spins().
   if (body.action === 'spin_held') {
      type Held = { spinId: string; userId: string; loanId: string; reason: 'paused' | 'not_approved' };
      const isId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);
      const raw: unknown[] = Array.isArray(body.items) ? (body.items as unknown[]) : [body];
      const items: Held[] = raw
         .map((entry) => (entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {}))
         .filter((entry) => isId(entry.userId) && (entry.reason === 'paused' || entry.reason === 'not_approved'))
         .slice(0, 200)
         .map((entry) => ({
            spinId: isId(entry.spinId) ? entry.spinId : '',
            userId: entry.userId as string,
            loanId: isId(entry.loanId) ? entry.loanId : '',
            reason: entry.reason as Held['reason']
         }));
      if (!items.length) return json({ ok: false, reason: 'bad_input' }, 400);
      const { data: users } = await svc
         .from('users')
         .select('id, username, is_test, loan_access_status')
         .in('id', [...new Set(items.map((item) => item.userId))]);
      const byId = new Map(
         ((users ?? []) as { id: string; username: string | null; is_test: boolean | null; loan_access_status: string | null }[]).map(
            (u) => [u.id, u]
         )
      );
      const line = (item: Held) => {
         const user = byId.get(item.userId);
         const who = user?.username ? `@${user.username}` : item.userId;
         const why =
            item.reason === 'paused'
               ? 'growth is paused for them. Unpause growth on their user page in admin and it opens by itself'
               : `they are not approved (${user?.loan_access_status ?? 'no status'}). It opens by itself if they are approved again`;
         return `${who}${user?.is_test ? ' (test)' : ''}: ${why}.${item.loanId ? ` Loan ${item.loanId}.` : ''}`;
      };
      const content =
         items.length === 1
            ? `🎡⏸️ A Limit Spin is due but cannot open. ${line(items[0])} Do not raise the limit by hand.`
            : `🎡⏸️ ${items.length} Limit Spins are due but cannot open. Do not raise any limit by hand.\n${items
                 .slice(0, 25)
                 .map((item) => `• ${line(item)}`)
                 .join('\n')}${items.length > 25 ? `\n… and ${items.length - 25} more (admin → held spins).` : ''}`;
      const posted = await postDiscord(
         { content: content.slice(0, 1900) },
         { prefer: ['DISCORD_REPAY_WEBHOOK_URL', 'DISCORD_BOOKINGS_WEBHOOK_URL'] }
      );
      if (!posted) return json({ ok: false, reason: 'discord_failed' }, 502);
      const spinIds = items.map((item) => item.spinId).filter(Boolean);
      if (spinIds.length) {
         const { error: markError } = await svc.rpc('mark_spins_alerted', { p_spins: spinIds });
         if (markError) console.error('[admin-messenger] mark_spins_alerted failed:', markError.message);
      }
      return json({ ok: true, alerted: items.length });
   }

   // DB trigger private.notify_limit_up (pg_net) when a borrower's limit goes up: tell them on Messenger
   // (free text, so only inside 24h) and WhatsApp (approved template moodeng_follow_up, works any time).
   // Switch limit_up_messages_enabled (telegram_bot_settings, 'true' = on). Posts the result to Discord.
   // Cash-out check-in (pg_cron 'cashout-checkin' every 10 min; switch cashout_checkin off|test|on).
   if (body.action === 'cashout_checkin_run') {
      return json(
         await runCashoutCheckins(svc, resolveContact, metaPsidForContact, {
            dry: body.dry === true,
            sinceHours: Number(body.sinceHours) || undefined
         })
      );
   }

   // Money arrived in an owing borrower's wallet → tell them to tap Repay (pg_cron 'wallet-arrival' every
   // 5 min; switch wallet_arrival_nudge off|test|on).
   if (body.action === 'wallet_arrival_run') {
      return json(await runWalletArrivals(svc, resolveContact, metaPsidForContact, { dry: body.dry === true }));
   }

   // Auto-pay (pg_cron 'auto-repay' every 10 min; switch auto_repay off|test|on; migration 20261202013000).
   if (body.action === 'auto_repay_run') {
      return json(await runAutoRepay(svc, resolveContact, metaPsidForContact, { dry: body.dry === true }));
   }
   // Makes the auto-pay session key once (DB vault); returns its public address only.
   if (body.action === 'auto_repay_setup') {
      return json(await setupAutoRepayKey(svc));
   }
   // No-money proof that our session key can send from a borrower's account (migration 20261202030000).
   if (body.action === 'auto_repay_probe') {
      const userId = typeof body.userId === 'string' ? body.userId : '';
      if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ ok: false, reason: 'bad_input' }, 400);
      return json(await runAutoRepayProbe(svc, userId));
   }

   if (body.action === 'limit_up') {
      const userId = typeof body.userId === 'string' ? body.userId : '';
      const from = Number(body.from);
      const to = Number(body.to);
      if (!/^[0-9a-f-]{36}$/i.test(userId) || !(to > from)) return json({ ok: false, reason: 'bad_input' }, 400);
      const { data: setting } = await svc
         .from('telegram_bot_settings')
         .select('value')
         .eq('key', 'limit_up_messages_enabled')
         .maybeSingle();
      if (setting?.value !== 'true') return json({ ok: false, reason: 'switched_off' });
      const { data: user } = await svc
         .from('users')
         .select(
            'id, username, display_name, facebook_name, preferred_locale, is_test, user_role, cs, messenger_psid, messenger_verified_at, whatsapp_contact_id, notif_whatsapp'
         )
         .eq('id', userId)
         .maybeSingle();
      if (!user) return json({ ok: false, reason: 'not_found' });
      if (user.user_role === 'lender') return json({ ok: false, reason: 'not_borrower' });
      const name = limitUpFirstName(user);
      const lang = limitUpLang(user.preferred_locale);
      // Spec 6p: the raise was EARNED and waits for their tap. The stored limit has not moved, so there is no
      // "limit changed" check; instead: still unclaimed? (a claim made in the meantime needs no message.)
      if (body.claim === true) {
         const amount = Number(body.amount);
         const claimId = typeof body.claimId === 'string' ? body.claimId : '';
         if (!(amount > 0) || !/^[0-9a-f-]{36}$/i.test(claimId)) return json({ ok: false, reason: 'bad_input' }, 400);
         const { data: claim } = await svc
            .from('limit_claims')
            .select('id, source, claimed_at, told_at')
            .eq('id', claimId)
            .eq('user_id', user.id)
            .maybeSingle();
         if (!claim) return json({ ok: false, reason: 'claim_not_found' });
         if (claim.claimed_at) return json({ ok: false, reason: 'already_claimed' });
         // A won spin: "your spin is ready" (the wheel shows the amount; the claim button comes after it).
         const fromSpin = claim.source === 'spin';
         // The raise waits for proof (raise_needs_proof): say what to send, never "Tap to claim". A failed read
         // = the words as before.
         const { data: proofRaw, error: proofError } = await svc.rpc('raise_proof_for_message', { p_user: user.id });
         if (proofError) console.warn('[admin-messenger] limit_up claim: proof not read:', proofError.message);
         const proofNeed = proofError ? null : proofNeedOf(proofRaw);
         const reservedAt = new Date().toISOString();
         // ONE channel (Messenger inside its 24-hour window, else WhatsApp) and ONCE per earned raise: the
         // claim row is reserved before anything is sent (sendLimitEarnedOnce, _shared/limitUpMessage.ts).
         // Their Messenger contact, looked up once for the window check and the send.
         let contact: Awaited<ReturnType<typeof resolveContact>> | undefined;
         const contactOf = async () =>
            contact === undefined ? (contact = await resolveContact(svc, user.id, user.messenger_psid)) : contact;
         let outcome: Awaited<ReturnType<typeof sendLimitEarnedOnce>>;
         try {
            outcome = await sendLimitEarnedOnce({
               reserve: async () => {
                  const { data: taken, error: takeError } = await svc
                     .from('limit_claims')
                     .update({ told_at: reservedAt })
                     .eq('id', claimId)
                     .eq('user_id', user.id)
                     .is('told_at', null)
                     .is('claimed_at', null)
                     .select('id');
                  if (takeError) throw new Error(`limit_claims reserve failed: ${takeError.message}`);
                  if (Array.isArray(taken) && taken.length) return 'reserved';
                  const { data: now } = await svc.from('limit_claims').select('claimed_at, told_at').eq('id', claimId).maybeSingle();
                  return !now ? 'not_found' : now.claimed_at ? 'already_claimed' : 'already_told';
               },
               release: async () => {
                  await svc.from('limit_claims').update({ told_at: null }).eq('id', claimId).eq('told_at', reservedAt);
               },
               sendMessenger: user.messenger_verified_at
                  ? async () => {
                       const resolved = await contactOf();
                       if (!resolved) return { ok: false, reason: 'contact not found' };
                       // Outside 24h there is no approved template for "waiting to claim" (moodeng_limit_up says the
                       // limit HAS been updated, which is not true yet): WhatsApp carries it then.
                       const sent = await sendMessengerMessage(resolved.id, {
                          text: fromSpin
                             ? spinReadyMessengerText(name, lang)
                             : proofNeed
                               ? limitEarnedProofMessengerText(name, lang, proofNeed, claim.source)
                               : limitEarnedMessengerText(name, lang, claim.source),
                          label: 'limit_claim'
                       });
                       return sent.ok ? { ok: true } : { ok: false, reason: sent.reason };
                    }
                  : null,
               // Our reading of Meta's 24-hour window (the same check Admin -> Message uses).
               messengerOpen: async () => {
                  const resolved = await contactOf();
                  return resolved ? isInsideMessagingWindow(resolved.contact) : false;
               },
               sendWhatsApp:
                  user.whatsapp_contact_id && user.notif_whatsapp !== false
                     ? async () => {
                          const sent = await sendWhatsAppTemplateTo(
                             { contactId: user.whatsapp_contact_id },
                             {
                                name: FOLLOW_UP_TEMPLATE.name,
                                language: FOLLOW_UP_TEMPLATE.language,
                                params: [
                                   cleanTemplateParam(name),
                                   cleanTemplateParam(
                                      fromSpin
                                         ? spinReadyWhatsAppLine(lang)
                                         : proofNeed
                                           ? limitEarnedProofWhatsAppLine(lang, proofNeed, claim.source)
                                           : limitEarnedWhatsAppLine(lang, claim.source)
                                   )
                                ]
                             }
                          );
                          return sent.ok ? { ok: true } : { ok: false, reason: sent.reason };
                       }
                     : null
            });
         } catch (err) {
            // The row could not be reserved: say nothing rather than risk telling them twice.
            console.error('[admin-messenger] limit_up claim: not sent:', err instanceof Error ? err.message : err);
            return json({ ok: false, reason: 'reserve_failed' }, 500);
         }
         // Told already (or claimed in the meantime): nothing is sent and nothing is posted a second time.
         if (outcome.reason === 'already_told' || outcome.reason === 'already_claimed' || outcome.reason === 'not_found') {
            return json({ ok: false, reason: outcome.reason === 'not_found' ? 'claim_not_found' : outcome.reason });
         }
         const { messenger, whatsapp } = outcome;
         const who = user.username ? `@${user.username}` : user.id;
         await postDiscord(
            {
               content: `🎁 Earned +$${amount}${fromSpin ? ' (spin)' : ''}, waiting ${proofNeed ? 'for proof' : 'to be claimed'}, for ${who}${user.is_test ? ' (test)' : ''}. Messenger: ${messenger} · WhatsApp: ${whatsapp}`
            },
            { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] }
         );
         return json({ ok: outcome.sent !== null, claim: true, sent: outcome.sent, messenger, whatsapp });
      }
      // Stale call (the limit moved again since the trigger fired): say nothing rather than a wrong number.
      if (Number(user.cs) !== to) return json({ ok: false, reason: 'limit_changed' });
      // A raise that is not a claim reads exactly as on staging (fix round 2026-11-30, gate closed = staging):
      // a Limit Spin that waited for day 3 just unlocked (app_private.unlock_limit_spins): "your spin is
      // ready", without the amount (the wheel shows it).
      const { data: readySpin } = await svc
         .from('limit_boost_spins')
         .select('id')
         .eq('user_id', user.id)
         .eq('waited', true)
         .is('seen_at', null)
         .gte('applied_at', new Date(Date.now() - 15 * 60_000).toISOString())
         .limit(1)
         .maybeSingle();
      // No amount before they have finished the spin or tapped Claim (owner, 2026-12-22): any spin that already moved
      // the limit and was not watched yet (also one applied right at repayment) reads as "your spin is ready", and the
      // template with the two amounts stays home for it and for a raise that waits for Claim. A failed read = it waits.
      const { data: unwatched, error: unwatchedError } = await svc
         .from('limit_boost_spins')
         .select('id')
         .eq('user_id', user.id)
         .is('seen_at', null)
         // The same 14 days in which the app still shows it (public.my_unseen_limit_spin).
         .gte('applied_at', new Date(Date.now() - 14 * 86_400_000).toISOString())
         .limit(1);
      const { data: waitingClaims, error: claimsError } = await svc
         .from('limit_claims')
         .select('id')
         .eq('user_id', user.id)
         .is('claimed_at', null)
         .limit(1);
      const spinReady = Boolean(readySpin) || Boolean(unwatched?.length);
      const note = limitUpNote({
         spinUnwatched: spinReady,
         raiseWaits: Boolean(unwatchedError) || Boolean(claimsError) || Boolean(waitingClaims?.length)
      });

      let messenger = 'no Messenger';
      if (user.messenger_verified_at) {
         const resolved = await resolveContact(svc, user.id, user.messenger_psid);
         if (!resolved) messenger = 'contact not found';
         else {
            const sent = await sendMessengerMessage(resolved.id, {
               text: note.words === 'spin' ? spinReadyMessengerText(name, lang) : limitUpMessengerText(name, from, to, lang),
               label: 'limit_up'
            });
            if (sent.ok) messenger = 'sent';
            else {
               // Outside 24h (or rejected): the approved utility template moodeng_limit_up, straight through
               // Meta ("Hi {{1}}, your Moodeng credit limit has been updated from {{2}} to {{3}}." + Open Moodeng).
               const psid =
                  (await metaPsidForContact(svc, resolved.id)) ??
                  (user.facebook_name ? await findPsidByName(svc, user.facebook_name) : null);
               // Never for a spin they have not watched or a raise that waits for Claim: it says both amounts.
               const viaMeta = psid && note.amountTemplate
                  ? await sendUtilityTemplate(svc, psid, { name: 'moodeng_limit_up', params: [name, `$${from}`, `$${to}`] })
                  : null;
               messenger = viaMeta?.ok
                  ? 'sent (template)'
                  : `not sent (${sent.reason === 'send_failed' ? 'outside 24h' : sent.reason}; template: ${viaMeta ? viaMeta.reason : note.amountTemplate ? 'no Messenger id' : 'held, the amount is not theirs to see yet'})`;
            }
         }
      }

      let whatsapp = 'no WhatsApp';
      if (user.whatsapp_contact_id && user.notif_whatsapp !== false) {
         const sent = await sendWhatsAppTemplateTo(
            { contactId: user.whatsapp_contact_id },
            {
               name: FOLLOW_UP_TEMPLATE.name,
               language: FOLLOW_UP_TEMPLATE.language,
               params: [
                  cleanTemplateParam(name),
                  cleanTemplateParam(note.words === 'spin' ? spinReadyWhatsAppLine(lang) : limitUpWhatsAppLine(from, to, lang))
               ]
            }
         );
         whatsapp = sent.ok ? 'sent' : `not sent (${sent.reason})`;
      }

      const who = user.username ? `@${user.username}` : user.id;
      await postDiscord(
         {
            content: `${readySpin ? '🎡 Spin unlocked (day 3)' : spinReady ? '🎡 Spin to watch' : '🎉 Limit up'} $${from} → $${to} for ${who}${user.is_test ? ' (test)' : ''}. Messenger: ${messenger} · WhatsApp: ${whatsapp}`
         },
         { prefer: ['DISCORD_BOOKINGS_WEBHOOK_URL'] }
      );
      return json({ ok: true, messenger, whatsapp });
   }

   if (body.action === 'send') {
      const userId = typeof body.userId === 'string' ? body.userId : '';
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, MAX_TEXT) : '';
      if (!userId || !text) return json({ ok: false, reason: 'missing_fields' }, 400);
      const wrongDay = weekdayProblem(text);
      if (wrongDay) return json({ ok: false, reason: wrongDay });
      const { data: user } = await svc
         .from('users')
         .select('id, user_role, messenger_psid, messenger_verified_at')
         .eq('id', userId)
         .maybeSingle();
      if (!user?.messenger_verified_at) return json({ ok: false, reason: 'not_verified' });
      if (user.user_role === 'lender') return json({ ok: false, reason: 'not_borrower' });
      const resolved = await resolveContact(svc, user.id, user.messenger_psid);
      if (!resolved) return json({ ok: false, reason: 'contact_not_found' });
      const result = await sendMessengerMessage(resolved.id, { text, humanAgent: true, byTeam: true });
      return json(result);
   }

   if (typeof body.action === 'string' && body.action.startsWith('wa_')) {
      const tAuth = Date.now() - t0;
      const result = await handleWhatsApp(svc, body);
      // Timing in the logs: where the inbox's wait goes (our auth check vs SendPulse).
      console.log(`[wa] ${body.action} auth=${tAuth}ms work=${Date.now() - t0 - tAuth}ms`);
      return json(result);
   }

   return json({ error: 'unknown_action' }, 400);
});

const WA_TEXT_MAX = 1024;

// Finish work after the response is sent (Supabase edge runtime), so the admin doesn't wait on it.
const runInBackground = (p: Promise<unknown>) => {
   const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
   if (rt?.waitUntil) rt.waitUntil(p.catch(() => undefined));
   else void p.catch(() => undefined);
};
const WINDOW_MS = 24 * 60 * 60 * 1000;

// deno-lint-ignore no-explicit-any
const handleWhatsApp = async (svc: Svc, body: any) => {
   const contactId = typeof body.contactId === 'string' ? body.contactId.trim() : '';

   const direct = await waDirectAdmin(svc, body);
   if (direct) return direct;

   if (body.action === 'wa_chats') {
      const res = await listWhatsAppChats(100);
      if (!res.ok) return res;
      // Who each chat is in Moodeng: by the WhatsApp contact they confirmed, else by phone number
      // (private.admin_person_card — name, KYC name, activity, loans).
      const { data: people, error } = await svc.rpc('admin_whatsapp_people', {
         p_contacts: res.data.map((c) => ({ contactId: c.contactId, phone: c.phone }))
      });
      if (error) console.error('[wa] admin_whatsapp_people failed', error.message);
      // deno-lint-ignore no-explicit-any
      const byContact = new Map(((people ?? []) as any[]).map((p) => [p.contactId as string, p]));
      const chats = res.data
         .map((c) => {
            const match = byContact.get(c.contactId);
            const card = match?.card ?? null;
            return {
               ...c,
               user: card ? { userId: card.userId, username: card.username, displayName: card.displayName } : null,
               person: card,
               matchedBy: match?.matchedBy ?? null
            };
         })
         .sort((a, b) => Date.parse(b.lastAt ?? '') - Date.parse(a.lastAt ?? '') || 0);
      return { ok: true, chats };
   }

   if (body.action === 'wa_messages') {
      if (!contactId) return { ok: false, reason: 'missing_contact' };
      // Smaller pages keep the SendPulse round trip short; the inbox polls this every few seconds.
      const size = Math.min(150, Math.max(20, Number(body.size) || 60));
      const res = await listWhatsAppMessages(contactId, size, body.debug === true);
      if (!res.ok) return res;
      // Only when a teammate actually opens the chat (not on every poll), and without making them wait.
      if (body.markRead === true) runInBackground(markWhatsAppRead(contactId));
      const lastInbound = [...res.data].reverse().find((m) => m.direction === 1)?.createdAt ?? null;
      const canFreeText = lastInbound ? Date.now() - Date.parse(lastInbound) < WINDOW_MS : false;
      return { ok: true, messages: res.data, lastInboundAt: lastInbound, canFreeText };
   }

   if (body.action === 'wa_send') {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!contactId || !text) return { ok: false, reason: 'missing_fields' };
      if (text.length > WA_TEXT_MAX) return { ok: false, reason: 'too_long' };
      const wrongDay = weekdayProblem(text);
      if (wrongDay) return { ok: false, reason: wrongDay };
      return await replyWhatsAppText(contactId, text);
   }

   if (body.action === 'wa_people_search') {
      const q = typeof body.query === 'string' ? body.query.trim().slice(0, 80) : '';
      if (q.length < 2) return { ok: true, people: [] };
      const { data, error } = await svc.rpc('admin_people_search', { p_query: q });
      if (error) return { ok: false, reason: 'search_failed', detail: error.message };
      return { ok: true, people: data ?? [] };
   }

   // The follow-up template the inbox uses after 24h: its review status, and submitting it if it's missing
   // or was rejected (re-submits the same text; edit FOLLOW_UP_TEMPLATE to change it).
   if (body.action === 'wa_follow_up_status' || body.action === 'wa_follow_up_submit') {
      const all = await listAllWhatsAppTemplates();
      if (!all.ok) return all;
      const found = all.data.find((t) => t.name === FOLLOW_UP_TEMPLATE.name && t.language === FOLLOW_UP_TEMPLATE.language) ?? null;
      if (body.action === 'wa_follow_up_submit' && (!found || found.status === 'REJECTED')) {
         const res = await createWhatsAppTemplate(FOLLOW_UP_TEMPLATE);
         if (!res.ok) return res;
         return { ok: true, status: 'PENDING', submitted: true, template: FOLLOW_UP_TEMPLATE.name };
      }
      return {
         ok: true,
         status: found?.status ?? 'MISSING',
         rejectedReason: found?.rejectedReason ?? null,
         template: FOLLOW_UP_TEMPLATE.name
      };
   }

   if (body.action === 'wa_templates') {
      const res = await listWhatsAppTemplates();
      return res.ok ? { ok: true, templates: res.data } : res;
   }

   if (body.action === 'wa_send_template') {
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const language = typeof body.language === 'string' && body.language.trim() ? body.language.trim() : 'en';
      const params = (Array.isArray(body.params) ? body.params : []).map((p: unknown) =>
         String(p ?? '')
            .trim()
            .slice(0, 300)
      );
      if (!name) return { ok: false, reason: 'missing_template' };
      if (params.some((p: string) => !p)) return { ok: false, reason: 'missing_params' };
      const wrongDay = weekdayProblem(params);
      if (wrongDay) return { ok: false, reason: wrongDay };
      if (contactId) return await sendWhatsAppTemplateTo({ contactId }, { name, language, params });
      const phone = normalizeWhatsAppPhone(body.phone);
      if (!phone) return { ok: false, reason: 'bad_phone' };
      return await sendWhatsAppTemplateTo({ phone }, { name, language, params });
   }

   return { ok: false, reason: 'unknown_action' };
};

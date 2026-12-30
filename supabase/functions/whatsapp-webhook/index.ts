import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { extractMessengerCodes } from '../_shared/messengerCodes.ts';
import {
   isWaStop,
   parseWaWebhook,
   saveWaMessage,
   saveWaStatus,
   sendWaText,
   WA_DIRECT_KEY,
   WA_STOP_TEXT,
   WA_TEST_PHONES_KEY,
   waContactIdForPhone,
   waCovers,
   waDirectMode,
   type WaInbound,
   waPerson,
   waReplyForVerify,
   waTestPhones
} from '../_shared/metaWhatsApp.ts';
import { readSettingCached } from '../_shared/reminderAnswerWords.ts';
import { logWhatsAppContact, whatsappKind } from '../_shared/whatsappContactLog.ts';

// Meta's webhook for our WhatsApp account (object "whatsapp_business_account"): what people write to the business
// number reaches us here straight from Meta, with no SendPulse in between. Switch telegram_bot_settings.whatsapp_direct
// (_shared/metaWhatsApp.ts has the whole story; guide docs/WHATSAPP_DIRECT.md).
//
//   off     every post is acknowledged and nothing is done (only the when-they-wrote log, as before).
//   shadow  every message is saved (whatsapp_messages). Nothing is answered: SendPulse's flows still do that.
//   test    saved, and acted on for test accounts and the phones in whatsapp_direct_test_phones.
//   on      saved and acted on for everyone.
//
// ACTED ON = the two things SendPulse's flows did:
//   a Moodeng code ("Verify my Moodeng account: MDNG-XXXXXX", pre-filled by the app's wa.me link) goes to
//     sendpulse-messenger-verify exactly as the flow posted it, so ONE piece of code confirms a number whichever
//     way the message came; then we write back what the flow wrote ("You're set!");
//   exactly "STOP" turns reminders off.
// Anything else is only saved: the team reads it in Admin -> WhatsApp, and the cash-out question finds its answer there.
//
// Two request shapes, same address (how Meta's webhooks always work):
//   GET   the one-time handshake when the address is saved at Meta: echo hub.challenge if hub.verify_token is ours.
//   POST  the events, signed with the app secret (X-Hub-Signature-256). Without a valid signature anyone could post a
//         "message" carrying their own code and any number, so an unsigned post is refused, and with no secret on
//         file every post is refused.
//
// Secrets: the app secret and the verify token of the app the account is subscribed to. Read from the edge secrets
// (WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN) or the DB vault (META_APP_SECRET, META_WEBHOOK_VERIFY_TOKEN: the same
// app, Moodeng Messaging, already serves Messenger with them). Either one matching is enough.
//
// 2026-12-31: Meta accepts Moodeng Messaging as a listener but hands it no real messages, because that app belongs to
// another company than the WhatsApp account. The listener is the account owner's own app now. Its secret is not on
// file, so its posts are trusted by a key of ours in the address (webhookKey below) instead of by the signature.

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const VERIFY_SECRET = Deno.env.get('SENDPULSE_VERIFY_SECRET') ?? '';

// deno-lint-ignore no-explicit-any
type Svc = any;

const text = (body: string, status = 200) => new Response(body, { status });
const ok = () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });

const vaultSecret = async (svc: Svc, name: string): Promise<string> => {
   const { data, error } = await svc.rpc('read_meta_secret', { secret_name: name });
   if (error) console.error(`whatsapp-webhook: could not read ${name}`, error.message);
   return typeof data === 'string' ? data.trim() : '';
};

// WHATSAPP_WEBHOOK_KEY (DB vault): a long random key of our own. An app whose secret is not on file is given this
// function's address with ?k=<key>, and the key as its verify token. Too short or missing = not accepted at all.
const webhookKey = async (svc: Svc): Promise<string> => {
   const key = await vaultSecret(svc, 'WHATSAPP_WEBHOOK_KEY');
   return key.length >= 32 ? key : '';
};

const sameText = (a: string, b: string): boolean => {
   if (a.length !== b.length) return false;
   let diff = 0;
   for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
   return diff === 0;
};

const signedWith = async (secret: string, rawBody: string, header: string | null): Promise<boolean> => {
   if (!secret || !header?.startsWith('sha256=')) return false;
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
   const expected = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
   return sameText(expected, header.slice('sha256='.length).toLowerCase());
};

const background = (work: Promise<unknown>) => {
   const safe = work.catch((err) => console.error('whatsapp-webhook: handling failed', err instanceof Error ? err.message : err));
   if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(safe);
   return safe;
};

// In test mode a code from a number that is on no account yet is ours when the code belongs to a test account.
const codesAreTest = async (svc: Svc, codes: string[]): Promise<boolean> => {
   if (!codes.length) return false;
   const { data } = await svc.from('contact_verification_codes').select('user_id').in('code', codes).eq('channel', 'whatsapp').limit(5);
   const ids = [...new Set(((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id))];
   if (!ids.length) return false;
   const { data: users } = await svc.from('users').select('is_test').in('id', ids);
   return (users ?? []).length > 0 && (users as Array<{ is_test: boolean | null }>).every((u) => u.is_test === true);
};

const act = async (svc: Svc, m: WaInbound, contactId: string) => {
   if (isWaStop(m.text)) {
      const { error } = await svc.from('users').update({ notif_whatsapp: false }).eq('whatsapp_number', m.phone);
      if (error) return console.error('whatsapp-webhook: opt-out failed', error.message);
      await sendWaText(svc, m.phone, WA_STOP_TEXT);
      return console.log('whatsapp-webhook: reminders off for one number');
   }
   if (!extractMessengerCodes(m.text).length) return;
   const res = await fetch(`${SUPABASE_URL}/functions/v1/sendpulse-messenger-verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sendpulse-secret': VERIFY_SECRET },
      body: JSON.stringify({ channel: 'whatsapp', message: m.text, contact_id: contactId, phone: m.phone })
   });
   const result = await res.json().catch(() => null);
   const reply = waReplyForVerify(result);
   console.log(`whatsapp-webhook: code → ${res.status} ${JSON.stringify(result)?.slice(0, 160)}${reply ? '' : ' (no reply of ours)'}`);
   if (reply) await sendWaText(svc, m.phone, reply);
};

serve(async (req) => {
   const url = new URL(req.url);
   if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error('whatsapp-webhook: missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
      return req.method === 'GET' ? text('Forbidden', 403) : ok();
   }
   const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

   if (req.method === 'GET') {
      const token = url.searchParams.get('hub.verify_token') ?? '';
      if (url.searchParams.get('hub.mode') !== 'subscribe' || !token) return text('Forbidden', 403);
      const ours = [Deno.env.get('WHATSAPP_VERIFY_TOKEN') ?? '', await vaultSecret(svc, 'META_WEBHOOK_VERIFY_TOKEN'), await webhookKey(svc)].filter(Boolean);
      return ours.some((t) => sameText(t, token)) ? text(url.searchParams.get('hub.challenge') ?? '') : text('Forbidden', 403);
   }
   if (req.method !== 'POST') return text('Method Not Allowed', 405);

   const rawBody = await req.text();
   const signature = req.headers.get('x-hub-signature-256');
   const secrets = [Deno.env.get('WHATSAPP_APP_SECRET') ?? '', await vaultSecret(svc, 'META_APP_SECRET')].filter(Boolean);
   let signed = false;
   for (const secret of secrets) signed = signed || (await signedWith(secret, rawBody, signature));
   // A second app of ours whose secret we do not hold: it posts to this address with our own key in it (?k=).
   const key = signed ? '' : await webhookKey(svc);
   const keyed = !!key && sameText(key, url.searchParams.get('k') ?? '');
   if (!signed && !keyed) return text('Forbidden', 403);

   let payload: unknown;
   try {
      payload = JSON.parse(rawBody);
   } catch {
      return ok();
   }
   const { inbound, echoes, statuses } = parseWaWebhook(payload);
   const mode = waDirectMode(await readSettingCached(svc, WA_DIRECT_KEY));

   // When they wrote, never what (whatsapp_contact_events; off unless whatsapp_reply_log = 'on'). As before, in every mode.
   for (const m of inbound) await logWhatsAppContact(svc, { phone: m.phone, direction: 'in', kind: whatsappKind(m.kind), at: m.at });
   if (mode === 'off') return ok();

   for (const e of echoes) {
      await saveWaMessage(svc, {
         wa_message_id: e.id,
         phone: e.phone,
         direction: 'out',
         kind: e.kind,
         body: e.text,
         sent_by: 'phone',
         status: 'sent',
         created_at: e.at.toISOString()
      });
   }
   for (const s of statuses) await saveWaStatus(svc, s);

   const testPhones = mode === 'test' ? waTestPhones(await readSettingCached(svc, WA_TEST_PHONES_KEY)) : [];
   for (const m of inbound) {
      const isNew = await saveWaMessage(svc, {
         wa_message_id: m.id,
         phone: m.phone,
         direction: 'in',
         kind: m.kind,
         body: m.text,
         profile_name: m.name,
         created_at: m.at.toISOString()
      });
      // Meta sends a message again when our answer was slow: the second copy is never acted on.
      if (!isNew || mode === 'shadow') continue;
      const person = await waPerson(svc, { phone: m.phone });
      const covered = waCovers(mode, person, testPhones) || (mode === 'test' && (await codesAreTest(svc, extractMessengerCodes(m.text))));
      if (!covered) continue;
      background(act(svc, m, person.contactId ?? waContactIdForPhone(m.phone)));
   }
   return ok();
});

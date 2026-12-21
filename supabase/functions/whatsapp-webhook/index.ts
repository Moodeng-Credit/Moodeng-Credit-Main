import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { logWhatsAppContact, whatsappKind } from '../_shared/whatsappContactLog.ts';
import { alertWhatsAppTaken, whatsappTakenBy } from '../_shared/whatsappOneAccount.ts';

// WhatsApp Cloud API webhook — the auto-confirm engine for the loan-application contacts step.
//
// Flow: the borrower taps a wa.me link pre-filled with "Verify my Moodeng account: MDNG-XXXXXX"
// (the code comes from public.start_whatsapp_verification()) and just hits send — no typing, no
// OTP round-trip. Meta delivers that message here. We pull the code out of the text, match it
// against contact_verification_codes, and if it's live (unexpired, unverified) we mark it
// verified and stamp users.whatsapp_number with the *sender's real wa_id* — never something the
// borrower typed, so there's no possibility of a typo'd or someone-else's number ending up on
// file. A short WhatsApp reply closes the loop for the borrower without them switching back to
// the app.
//
// Two request shapes, same endpoint (this is how Meta's Cloud API webhooks always work):
//   GET  — the one-time verification handshake Meta does when you click "Verify and save" on the
//          Callback URL field. Echo back hub.challenge iff hub.verify_token matches our secret.
//   POST — the actual event delivery. We only care about the `messages` field; everything else
//          (statuses, etc.) gets a 200 with no side effect so Meta doesn't retry it forever.

const VERIFY_TOKEN = Deno.env.get('WHATSAPP_VERIFY_TOKEN') ?? '';
// Meta signs every POST with the app secret (X-Hub-Signature-256). Without the check anyone could post
// a fake "message" carrying their own code and any number, and become WhatsApp-verified (security audit
// 2026-10-21). WhatsApp verification runs through SendPulse now, so with no secret set every POST is
// refused rather than trusted.
const APP_SECRET = Deno.env.get('WHATSAPP_APP_SECRET') ?? '';
const WHATSAPP_ACCESS_TOKEN = Deno.env.get('WHATSAPP_ACCESS_TOKEN') ?? '';
const WHATSAPP_PHONE_NUMBER_ID = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? '';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

// Matches the code shape start_whatsapp_verification() generates: MDNG-6 uppercase hex chars.
// Case-insensitive and tolerant of the borrower's phone autocapitalizing or a stray space, since
// this only has to match text WE pre-filled and THEY only tapped "send" on — but phones do things.
const CODE_PATTERN = /MDNG[-\s]?([A-Z0-9]{6})/i;

type WhatsAppMessage = {
   from: string; // sender's wa_id, E.164 digits without '+'
   text?: { body?: string };
   type?: string;
   timestamp?: string; // seconds
};

type WhatsAppWebhookPayload = {
   entry?: Array<{
      changes?: Array<{
         field?: string;
         value?: {
            messages?: WhatsAppMessage[];
         };
      }>;
   }>;
};

const textResponse = (body: string, status = 200) => new Response(body, { status });

const hasValidSignature = async (rawBody: string, header: string | null): Promise<boolean> => {
   if (!APP_SECRET || !header?.startsWith('sha256=')) return false;
   const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
   const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
   const expected = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
   const presented = header.slice('sha256='.length).toLowerCase();
   if (presented.length !== expected.length) return false;
   let diff = 0;
   for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ presented.charCodeAt(i);
   return diff === 0;
};

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Best-effort confirmation reply. Never throws into the caller — a failed reply shouldn't turn a
// successful verification into a 500 that makes Meta redeliver the whole webhook.
const sendConfirmationReply = async (toWaId: string) => {
   if (!WHATSAPP_ACCESS_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) return;
   try {
      await fetch(`https://graph.facebook.com/v21.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
         method: 'POST',
         headers: {
            Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
            'Content-Type': 'application/json'
         },
         body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: toWaId,
            type: 'text',
            text: {
               body:
                  "Hi, this is Moodeng Credit 👋 We're just confirming this WhatsApp number is yours. " +
                  "You're verified — we'll only message here if you ever need help, like withdrawing or extending a loan."
            }
         })
      });
   } catch (err) {
      console.error('whatsapp-webhook: confirmation reply failed', err);
   }
};

serve(async (req) => {
   const url = new URL(req.url);

   // --- Meta's webhook verification handshake (GET) -------------------------------------------
   if (req.method === 'GET') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge') ?? '';

      if (mode === 'subscribe' && VERIFY_TOKEN && token === VERIFY_TOKEN) {
         return textResponse(challenge, 200);
      }
      return textResponse('Forbidden', 403);
   }

   if (req.method !== 'POST') {
      return textResponse('Method Not Allowed', 405);
   }

   if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error('whatsapp-webhook: missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
      // Still 200 — a misconfigured env var is our problem, not something Meta should retry on.
      return jsonResponse({ ok: true });
   }

   const rawBody = await req.text();
   if (!(await hasValidSignature(rawBody, req.headers.get('x-hub-signature-256')))) {
      return textResponse('Forbidden', 403);
   }

   let payload: WhatsAppWebhookPayload;
   try {
      payload = JSON.parse(rawBody);
   } catch {
      return jsonResponse({ ok: true });
   }

   const messages =
      payload.entry?.flatMap((entry) => entry.changes?.flatMap((change) => change.value?.messages ?? []) ?? []) ?? [];

   if (messages.length === 0) {
      // Status updates (sent/delivered/read) and other non-message events land here — nothing to
      // do, acknowledge so Meta doesn't retry.
      return jsonResponse({ ok: true });
   }

   const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

   for (const message of messages) {
      // When they wrote, never what (whatsapp_contact_events; off unless whatsapp_reply_log = 'on'). Never fails the webhook.
      const sentAt = Number(message.timestamp);
      await logWhatsAppContact(supabase, {
         phone: message.from,
         direction: 'in',
         kind: whatsappKind(message.type),
         at: Number.isFinite(sentAt) && sentAt > 0 ? new Date(sentAt * 1000) : null
      });
      const body = message.text?.body ?? '';
      const match = body.match(CODE_PATTERN);
      if (!match) continue;

      const code = `MDNG-${match[1].toUpperCase()}`;
      const senderWaId = message.from;

      const { data: pending, error: lookupError } = await supabase
         .from('contact_verification_codes')
         .select('id, user_id, expires_at')
         .eq('code', code)
         .is('verified_at', null)
         .maybeSingle();

      if (lookupError) {
         console.error('whatsapp-webhook: lookup failed', lookupError);
         continue;
      }
      if (!pending) continue; // Unknown or already-consumed code — ignore, not an error.
      if (new Date(pending.expires_at).getTime() < Date.now()) continue; // Expired — borrower needs a fresh code.

      // One WhatsApp number = one account: a number already verified on another account isn't verified again.
      const owner = await whatsappTakenBy(supabase, String(pending.user_id), senderWaId);
      if (owner) {
         await alertWhatsAppTaken(supabase, String(pending.user_id), owner, senderWaId);
         continue;
      }

      const now = new Date().toISOString();

      const { error: markError } = await supabase
         .from('contact_verification_codes')
         .update({ verified_at: now, sender_wa_id: senderWaId })
         .eq('id', pending.id);
      if (markError) {
         console.error('whatsapp-webhook: mark verified failed', markError);
         continue;
      }

      const { error: userError } = await supabase
         .from('users')
         .update({ whatsapp_number: senderWaId, whatsapp_verified_at: now })
         .eq('id', pending.user_id);
      if (userError) {
         console.error('whatsapp-webhook: user update failed', userError);
      }

      await sendConfirmationReply(senderWaId);
   }

   return jsonResponse({ ok: true });
});

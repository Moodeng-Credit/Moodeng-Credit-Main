// Messenger messages sent straight to Meta from our own app (Moodeng Messaging), with the same content
// shape sendMessengerMessage takes for SendPulse: text, quick replies, one card, the HUMAN_AGENT tag.
//
// Used two ways by _shared/sendpulse.ts:
//   - the id on file is a Facebook PSID (someone confirmed through our app whom SendPulse never saw):
//     always sent here, there is no SendPulse contact to send to;
//   - SendPulse itself failed (not set up, sign-in refused, plan lapsed, its API erroring) and the switch
//     telegram_bot_settings.messenger_own_app is 'full': sent here instead, see directFallbackPsid.
// Meta's 24h rule is the same either way: outside it Meta refuses, and the caller's other channels run.
import { isMetaPsid, ownAppMode } from './metaInbound.ts';
import { sendPageMessage } from './metaMessenger.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type DirectCard = {
   title: string;
   subtitle?: string;
   imageUrl?: string;
   button: { title: string; url: string };
   moreButtons?: Array<{ title: string; url: string }>;
};
export type DirectContent = { text?: string; card?: DirectCard; quickReplies?: string[]; humanAgent?: boolean };

const TEXT_MAX = 2000;

/** The Graph `messages` bodies for one send: the text (with quick replies) first, then the card. Pure. */
export const directMessageBodies = (psid: string, content: DirectContent): Array<Record<string, unknown>> => {
   const head = content.humanAgent ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } : { messaging_type: 'RESPONSE' };
   const bodies: Array<Record<string, unknown>> = [];
   if (content.text) {
      const replies = (content.quickReplies ?? [])
         .slice(0, 13)
         .map((t) => ({ content_type: 'text', title: t.slice(0, 20), payload: t.slice(0, 20) }));
      bodies.push({
         recipient: { id: psid },
         ...head,
         message: { text: content.text.slice(0, TEXT_MAX), ...(replies.length ? { quick_replies: replies } : {}) }
      });
   }
   if (content.card) {
      const card = content.card;
      bodies.push({
         recipient: { id: psid },
         ...head,
         message: {
            attachment: {
               type: 'template',
               payload: {
                  template_type: 'generic',
                  ...(card.imageUrl ? { image_aspect_ratio: 'square' } : {}),
                  elements: [
                     {
                        title: card.title.slice(0, 80),
                        ...(card.imageUrl ? { image_url: card.imageUrl } : {}),
                        ...(card.subtitle ? { subtitle: card.subtitle.slice(0, 80) } : {}),
                        buttons: [card.button, ...(card.moreButtons ?? [])]
                           .slice(0, 3)
                           .map((b) => ({ type: 'web_url', title: b.title.slice(0, 20), url: b.url }))
                     }
                  ]
               }
            }
         }
      });
   }
   return bodies;
};

/** Sends to one PSID from our own app. Stops at the first part Meta refuses. Never throws. */
export const sendMessengerDirect = async (
   svc: Svc,
   psid: string,
   content: DirectContent
): Promise<{ ok: true } | { ok: false; reason: string }> => {
   if (!isMetaPsid(psid)) return { ok: false, reason: 'no_contact' };
   const bodies = directMessageBodies(psid, content);
   if (!bodies.length) return { ok: false, reason: 'nothing_to_send' };
   for (const [i, body] of bodies.entries()) {
      const sent = await sendPageMessage(svc, psid, body, i === 0 && content.text ? 'text' : 'card');
      if (!sent.ok) return { ok: false, reason: 'send_failed' };
   }
   return { ok: true };
};

// Our own record of Meta's 24h window (messenger_contacts.last_seen_at), an hour short like the SendPulse one.
const WINDOW_MS = 23 * 60 * 60 * 1000;

/** Pure: may a SendPulse failure be retried through our own app for this person? */
export const fallbackAllowed = (
   mode: unknown,
   who: { ghosted: boolean; lastSeenAt: string | null; psid: string | null },
   humanAgent: boolean,
   now = Date.now()
): boolean => {
   if (ownAppMode(mode) !== 'full' || who.ghosted || !isMetaPsid(who.psid)) return false;
   const last = Date.parse(who.lastSeenAt ?? '');
   if (Number.isNaN(last)) return false;
   return now - last < (humanAgent ? 7 * 24 * 60 * 60 * 1000 - 60 * 60 * 1000 : WINDOW_MS);
};

/**
 * The PSID to retry a failed SendPulse send on, or null. Our own database decides, since SendPulse can't be
 * asked: the switch is 'full', nobody on that contact is ghosted (the /ghost stop lives in SendPulse, so it
 * is checked here again), we know their PSID, and they wrote to us inside the window.
 */
export const directFallbackPsid = async (svc: Svc, contactId: string, humanAgent: boolean): Promise<string | null> => {
   try {
      const [{ data: setting }, { data: users }, { data: seen }, { data: psid }] = await Promise.all([
         svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_own_app').maybeSingle(),
         svc.from('users').select('ghosted_at').eq('messenger_psid', contactId).limit(5),
         svc.from('messenger_contacts').select('last_seen_at').eq('contact_id', contactId).maybeSingle(),
         svc.rpc('messenger_psid_for', { p_id: contactId })
      ]);
      const who = {
         ghosted: ((users ?? []) as Array<{ ghosted_at: string | null }>).some((u) => u.ghosted_at),
         lastSeenAt: (seen as { last_seen_at?: string } | null)?.last_seen_at ?? null,
         psid: typeof psid === 'string' ? psid : null
      };
      return fallbackAllowed((setting as { value?: string } | null)?.value, who, humanAgent) ? who.psid : null;
   } catch (err) {
      console.error('[meta] fallback lookup failed', err instanceof Error ? err.message : err);
      return null;
   }
};

/**
 * /ghost works by switching the person's SendPulse contact off, which a send from our own app never sees.
 * So before a send to a PSID on file, ask our own database. True also when the lookup fails (stay quiet).
 */
export const isGhostedPsid = async (svc: Svc, psid: string): Promise<boolean> => {
   const { data, error } = await svc.from('users').select('ghosted_at').eq('messenger_psid', psid).limit(5);
   if (error) {
      console.error('[meta] ghost lookup failed', error.message);
      return true;
   }
   return ((data ?? []) as Array<{ ghosted_at: string | null }>).some((u) => u.ghosted_at);
};

/** A service-role client from the function's own environment, for callers that have none to pass. */
export const envServiceClient = async (): Promise<Svc | null> => {
   const url = Deno.env.get('SUPABASE_URL') ?? '';
   const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
   if (!url || !key) return null;
   const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
   return createClient(url, key);
};

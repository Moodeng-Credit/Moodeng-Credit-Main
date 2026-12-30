// Messenger utility templates sent straight to Meta from our own app (Moodeng Messaging, 2672948996473335),
// not through SendPulse. SendPulse can only send templates from its dashboard, which needed a logged-in
// Mac (the relay). Tested 2026-11-25 in Graph API Explorer: our app may send `messaging_type: UTILITY`
// on the Moodeng Credit Page (app and Page are both in U-Bridge), and the only refusal was routing:
// "(#10) another app is controlling this thread". So each send takes control of that one conversation,
// sends, and gives control straight back to the app that had it (SendPulse), so the bot keeps working.
//
// Secrets live in the DB vault (edge secrets are at their cap), read via read_meta_secret():
//   META_PAGE_MESSAGING_TOKEN  Page token for the Moodeng Credit Page with pages_messaging + pages_utility_messaging
//   META_WEBHOOK_VERIFY_TOKEN  checked when Meta verifies our webhook (sendpulse-events?meta=1)
//   META_APP_SECRET            (optional) the app secret; when set, every webhook post must carry Meta's signature

import { graphNextPath, type PageConversation, pageMessagesFromGraph, type PageOutgoing, pageOutgoingFromGraph, participantName } from './metaConversation.ts';
import { claimSame, releaseSame, type SameFlags } from './sameMessage.ts';

export const META_PAGE_ID = '1148756028310286';
// Our own app (Moodeng Messaging). An echo of a message the Page sent carries the id of the app that sent it:
// this one for our own sends, another (Meta's Page inbox, Business Suite) when a person typed it.
export const META_APP_ID = '2672948996473335';
const GRAPH = 'https://graph.facebook.com/v21.0';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const readMetaSecret = async (
   svc: Svc,
   name: 'META_PAGE_MESSAGING_TOKEN' | 'META_WEBHOOK_VERIFY_TOKEN' | 'META_APP_SECRET'
): Promise<string> => {
   const { data, error } = await svc.rpc('read_meta_secret', { secret_name: name });
   if (error) console.error(`[meta] could not read ${name}`, error.message);
   return typeof data === 'string' ? data.trim() : '';
};

// Meta rejects template parameters containing '#', '%', '$' or emojis. "$20" → "20 USDC". Pure.
export const cleanTemplateParam = (value: unknown): string =>
   String(value ?? '')
      .replace(/\$\s*(\d[\d.,]*)/g, '$1 USDC')
      .replace(/[#%$]/g, '')
      .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();

/** The Graph body for one utility template send. Pure. */
export const utilityTemplateBody = (psid: string, t: { name: string; language: string; params: string[] }) => ({
   recipient: { id: psid },
   messaging_type: 'UTILITY',
   message: {
      template: {
         name: t.name,
         language: { code: t.language },
         components: [{ type: 'body', parameters: t.params.map((p) => ({ type: 'text', text: cleanTemplateParam(p) })) }]
      }
   }
});

const graph = async (token: string, method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs?: number) => {
   const url = `${GRAPH}/${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`;
   try {
      const res = await fetch(url, {
         method,
         headers: body ? { 'Content-Type': 'application/json' } : undefined,
         body: body ? JSON.stringify(body) : undefined,
         ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {})
      });
      const json = await res.json().catch(() => null);
      return { ok: res.ok && !json?.error, status: res.status, json };
   } catch (err) {
      return { ok: false, status: 0, json: { error: { message: err instanceof Error ? err.message : String(err) } } };
   }
};

const errText = (r: { status: number; json: unknown }) => {
   const e = (r.json as { error?: { message?: string; code?: number; error_subcode?: number } } | null)?.error;
   return e ? `${e.code ?? r.status}/${e.error_subcode ?? '-'}: ${e.message ?? ''}`.slice(0, 300) : `HTTP ${r.status}`;
};

// refused: Meta answered and said no (a 4xx with an error), so the message certainly did not go out. False for
// a timeout or a server error, where it may have: such a send must not be repeated through another route.
export type MetaSendResult = { ok: true; messageId: string | null; steps: string[]; skipped?: 'said_already' } | { ok: false; reason: string; steps: string[]; refused?: boolean };

/**
 * Sends one Graph `messages` body from our app on the Moodeng Credit Page. Takes control of the thread if
 * another app (SendPulse) holds it, and always tries to hand it back afterwards. Never throws.
 */
export const sendPageMessage = async (svc: Svc, psid: string, body: unknown, label: string): Promise<MetaSendResult> => {
   const steps: string[] = [];
   if (!/^\d{5,25}$/.test(psid)) return { ok: false, reason: 'bad_psid', steps };
   const token = await readMetaSecret(svc, 'META_PAGE_MESSAGING_TOKEN');
   if (!token) return { ok: false, reason: 'no_token', steps };

   const owner = await graph(token, 'GET', `${META_PAGE_ID}/thread_owner?recipient=${psid}`);
   const ownerAppId: string | null = owner.ok ? (owner.json?.data?.[0]?.thread_owner?.app_id ?? null) : null;
   steps.push(owner.ok ? `owner=${ownerAppId ?? 'none'}` : `owner? ${errText(owner)}`);

   let took = false;
   let sent = await graph(token, 'POST', `${META_PAGE_ID}/messages`, body);
   if (!sent.ok && (sent.json?.error?.code === 10 || sent.json?.error?.error_subcode === 2018300)) {
      // Another app (SendPulse) controls the conversation: take it for this one send.
      const take = await graph(token, 'POST', `${META_PAGE_ID}/take_thread_control`, {
         recipient: { id: psid },
         metadata: `moodeng ${label}`
      });
      steps.push(take.ok ? 'took control' : `take failed ${errText(take)}`);
      took = take.ok;
      if (took) sent = await graph(token, 'POST', `${META_PAGE_ID}/messages`, body);
   }
   steps.push(sent.ok ? 'sent' : `send failed ${errText(sent)}`);

   if (took && ownerAppId) {
      const back = await graph(token, 'POST', `${META_PAGE_ID}/pass_thread_control`, {
         recipient: { id: psid },
         target_app_id: ownerAppId,
         metadata: 'back to the bot'
      });
      steps.push(back.ok ? `passed back to ${ownerAppId}` : `pass back failed ${errText(back)}`);
   }
   console.log(`[meta] ${label} → ${psid.slice(0, 4)}…: ${steps.join(' | ')}`);
   if (sent.ok) return { ok: true, messageId: sent.json?.message_id ?? null, steps };
   return { ok: false, reason: errText(sent), steps, refused: sent.status >= 400 && sent.status < 500 && Boolean(sent.json?.error) };
};

/** Sends one approved Messenger utility template to a Page-scoped id (works outside the 24h window). */
export const sendUtilityTemplate = async (
   svc: Svc,
   psid: string,
   t: { name: string; language?: string; params: string[] } & SameFlags
): Promise<MetaSendResult> => {
   const said = { ...t, label: t.label ?? t.name };
   if ((await claimSame(svc, psid, said)) === 'same') return { ok: true, messageId: null, steps: ['they have it already'], skipped: 'said_already' };
   const sent = await sendPageMessage(svc, psid, utilityTemplateBody(psid, { name: t.name, language: t.language ?? 'en', params: t.params }), `utility ${t.name}`);
   if (!sent.ok && sent.refused === true) await releaseSame(svc, psid, said);
   return sent;
};

/** The Graph body for a plain reply inside the 24h window. Pure. */
export const textMessageBody = (psid: string, text: string) => ({
   recipient: { id: psid },
   messaging_type: 'RESPONSE',
   message: { text: text.slice(0, 2000) }
});

/** A plain text reply from our app (only inside 24h of the person's last message). */
export const sendPageText = (svc: Svc, psid: string, text: string) => sendPageMessage(svc, psid, textMessageBody(psid, text), 'text');

// ---------------------------------------------------------------------------------------------------
// The Page's Messenger Profile (Get Started button, ☰ menu, greeting) and which events our app is sent.
// Used by admin-messenger for the move off SendPulse (metaMenu.ts). Never throw.
type GraphAnswer = { ok: boolean; data: unknown; error: string | null };
const answer = (r: { ok: boolean; status: number; json: unknown }): GraphAnswer => ({ ok: r.ok, data: r.ok ? r.json : null, error: r.ok ? null : errText(r) });
const withToken = async (svc: Svc, run: (token: string) => Promise<{ ok: boolean; status: number; json: unknown }>): Promise<GraphAnswer> => {
   const token = await readMetaSecret(svc, 'META_PAGE_MESSAGING_TOKEN');
   return token ? answer(await run(token)) : { ok: false, data: null, error: 'no_token' };
};

/** What the Page shows today: Get Started, the ☰ menu and the greeting, whichever app registered them. */
export const readMessengerProfile = (svc: Svc) => withToken(svc, (t) => graph(t, 'GET', 'me/messenger_profile?fields=get_started,persistent_menu,greeting'));

/** Registers a Messenger Profile (replaces the Get Started button and the ☰ menu the Page shows). */
export const setMessengerProfile = (svc: Svc, profile: unknown) => withToken(svc, (t) => graph(t, 'POST', 'me/messenger_profile', profile));

/** The apps subscribed to the Page and the events each is sent. */
export const readSubscribedApps = (svc: Svc) => withToken(svc, (t) => graph(t, 'GET', `${META_PAGE_ID}/subscribed_apps?fields=id,name,subscribed_fields`));

/** Sets the events our own app is sent for the Page (the whole list: Meta replaces, it does not add). */
export const subscribePageEvents = (svc: Svc, fields: string[]) =>
   withToken(svc, (t) => graph(t, 'POST', `${META_PAGE_ID}/subscribed_apps?subscribed_fields=${encodeURIComponent(fields.join(','))}`));

/**
 * One message read back from the Graph API by the id a webhook post gave us: who Meta says sent it, their
 * Facebook name, and the text. This is how a typed code is trusted without the app secret: a forged post
 * can't make Meta return a message that was never sent. Null when Meta doesn't know the id. Never throws.
 */
export const readPageMessage = async (svc: Svc, mid: string): Promise<{ fromId: string | null; fromName: string | null; text: string | null } | null> => {
   if (!/^m_[A-Za-z0-9_\-]{8,400}$/.test(mid)) return null;
   const token = await readMetaSecret(svc, 'META_PAGE_MESSAGING_TOKEN');
   if (!token) return null;
   const r = await graph(token, 'GET', `${encodeURIComponent(mid)}?fields=id,message,from`);
   if (!r.ok) {
      console.error(`[meta] read-back failed: ${errText(r)}`);
      return null;
   }
   const from = r.json?.from as { id?: string; name?: string } | undefined;
   return {
      fromId: from?.id ? String(from.id) : null,
      fromName: from?.name?.trim() || null,
      text: typeof r.json?.message === 'string' ? r.json.message : null
   };
};

/**
 * Their Facebook name as Meta gives it for a Page-scoped id (User Profile API), for someone we hold no name
 * for: a new chatter our own app saw first. Null when Meta can't be asked or gives none. Never throws.
 */
export const readPageProfileName = async (svc: Svc, psid: string): Promise<string | null> => {
   if (!/^\d{5,25}$/.test(psid)) return null;
   const token = await readMetaSecret(svc, 'META_PAGE_MESSAGING_TOKEN');
   if (!token) return null;
   const r = await graph(token, 'GET', `${psid}?fields=name,first_name,last_name`);
   if (!r.ok) {
      console.error(`[meta] profile name read failed: ${errText(r)}`);
      return null;
   }
   return pageProfileName(r.json);
};

/** The name in a User Profile answer: `name`, else first + last. Pure. */
export const pageProfileName = (json: unknown): string | null => {
   const p = (json ?? {}) as { name?: unknown; first_name?: unknown; last_name?: unknown };
   const one = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
   return one(p.name) || [one(p.first_name), one(p.last_name)].filter(Boolean).join(' ') || null;
};

/**
 * One person's whole Messenger thread with the Page, read as our own app: their name and the messages,
 * newest first. Stops after `maxMessages` (complete: false then). Null when Meta can't be asked or has
 * no thread for this PSID. Never throws.
 */
export const readPageConversation = async (svc: Svc, psid: string, maxMessages = 2000): Promise<PageConversation | null> => {
   if (!/^\d{5,25}$/.test(psid)) return null;
   const token = await readMetaSecret(svc, 'META_PAGE_MESSAGING_TOKEN');
   if (!token) return null;
   const size = Math.max(1, Math.min(100, maxMessages));
   const first = await graph(
      token,
      'GET',
      `${META_PAGE_ID}/conversations?platform=messenger&user_id=${psid}&fields=participants,messages.limit(${size}){id,created_time,from,message,tags}`
   );
   if (!first.ok) {
      console.error(`[meta] conversation read failed: ${errText(first)}`);
      return null;
   }
   const convo = first.json?.data?.[0] as { participants?: { data?: unknown }; messages?: { data?: unknown; paging?: { next?: string } } } | undefined;
   if (!convo) return null;
   const name = participantName(convo.participants?.data, META_PAGE_ID);
   const messages = pageMessagesFromGraph(convo.messages?.data, META_PAGE_ID);
   let next = graphNextPath(convo.messages?.paging?.next);
   while (next && messages.length < maxMessages) {
      const r = await graph(token, 'GET', next);
      if (!r.ok) {
         console.error(`[meta] conversation page failed: ${errText(r)}`);
         return { name, messages, complete: false };
      }
      const batch = pageMessagesFromGraph(r.json?.data, META_PAGE_ID);
      messages.push(...batch);
      next = batch.length ? graphNextPath(r.json?.paging?.next) : null;
   }
   return { name, messages, complete: !next };
};

/**
 * When a person last typed to them by hand and when the Page last sent them anything, from the newest `size` messages of
 * the chat (pageOutgoingFromGraph). No chat at all = nothing sent. Null when Meta can't be asked, after one more try (it
 * refuses bursts of reads). Never throws.
 */
export const readPageOutgoing = async (svc: Svc, psid: string, size = 40, retryMs = 1200): Promise<PageOutgoing | null> => {
   if (!/^\d{5,25}$/.test(psid)) return null;
   const token = await readMetaSecret(svc, 'META_PAGE_MESSAGING_TOKEN');
   if (!token) return null;
   const path = `${META_PAGE_ID}/conversations?platform=messenger&user_id=${psid}&fields=messages.limit(${Math.max(1, Math.min(100, size))}){id,created_time,from,tags}`;
   let r = await graph(token, 'GET', path, undefined, 6000);
   if (!r.ok) {
      await new Promise((done) => setTimeout(done, retryMs));
      r = await graph(token, 'GET', path, undefined, 6000);
   }
   if (!r.ok) {
      console.error(`[meta] who typed last: read failed: ${errText(r)}`);
      return null;
   }
   return pageOutgoingFromGraph(r.json?.data?.[0]?.messages?.data, META_PAGE_ID);
};

/**
 * One short line per event in a Meta Page webhook POST, for the function log: where it came in
 * (messaging = we own the thread, standby = another app does), what kind, and a PSID prefix.
 * Never includes message text. Pure.
 */
export const summarizeMetaWebhook = (body: unknown): string[] => {
   const out: string[] = [];
   const b = body as { object?: string; entry?: Array<Record<string, unknown>> } | null;
   for (const entry of b?.entry ?? []) {
      for (const lane of ['messaging', 'standby'] as const) {
         for (const ev of (entry[lane] as Array<Record<string, unknown>> | undefined) ?? []) {
            const kind =
               (['message', 'postback', 'referral', 'optin', 'read', 'delivery', 'reaction', 'pass_thread_control', 'take_thread_control', 'request_thread_control'] as const).find(
                  (k) => ev[k] !== undefined
               ) ?? 'other';
            const msg = ev.message as { is_echo?: boolean; attachments?: unknown[]; app_id?: number } | undefined;
            const ref = (ev.referral ?? (ev.postback as { referral?: unknown } | undefined)?.referral) as { ref?: string } | undefined;
            const extra = [
               msg?.is_echo ? `echo${msg.app_id ? ` app=${msg.app_id}` : ''}` : '',
               msg?.attachments?.length ? `attachments=${msg.attachments.length}` : '',
               ref?.ref ? `ref=${String(ref.ref).split('__')[0].slice(0, 40)}` : ''
            ].filter(Boolean);
            const sender = String((ev.sender as { id?: string } | undefined)?.id ?? '');
            out.push([lane, kind, `from=${sender.slice(0, 4)}…`, ...extra].join(' '));
         }
      }
      if (!entry.messaging && !entry.standby) out.push(`other fields=${Object.keys(entry).filter((k) => k !== 'id' && k !== 'time').join(',')}`);
   }
   return out;
};

/**
 * PSID by Facebook name from the Page's Messenger conversations, for people our event log never saw
 * (borrowers from before Oct 2026). Only an exact, unique name match counts: two people with the
 * same name → null, never a guess. Reads up to `maxPages` pages of 100 conversations. Never throws.
 */
export const findPsidByName = async (svc: Svc, name: string, maxPages = 8): Promise<string | null> => {
   const want = name.trim().toLowerCase().replace(/\s+/g, ' ');
   if (!want) return null;
   const token = await readMetaSecret(svc, 'META_PAGE_MESSAGING_TOKEN');
   if (!token) return null;
   const found = new Set<string>();
   let path: string | null = `${META_PAGE_ID}/conversations?platform=messenger&fields=participants&limit=100`;
   for (let i = 0; i < maxPages && path; i++) {
      const r = await graph(token, 'GET', path);
      if (!r.ok) break;
      for (const conv of (r.json?.data ?? []) as Array<{ participants?: { data?: Array<{ id?: string; name?: string }> } }>) {
         for (const p of conv.participants?.data ?? []) {
            if (p.id && p.id !== META_PAGE_ID && (p.name ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === want) found.add(p.id);
         }
      }
      // graphNextPath, not a regex: Meta puts access_token first in paging.next, and cutting it by hand left a
      // broken path, so only the first 100 conversations were ever read.
      path = graphNextPath(r.json?.paging?.next);
   }
   return found.size === 1 ? [...found][0] : null;
};

/** Meta's webhook check (GET hub.mode=subscribe&hub.verify_token=…&hub.challenge=…). Null = not ours. */
export const metaWebhookChallenge = async (svc: Svc, url: URL): Promise<string | null> => {
   if (url.searchParams.get('hub.mode') !== 'subscribe') return null;
   const expected = await readMetaSecret(svc, 'META_WEBHOOK_VERIFY_TOKEN');
   if (!expected || url.searchParams.get('hub.verify_token') !== expected) return null;
   return url.searchParams.get('hub.challenge');
};

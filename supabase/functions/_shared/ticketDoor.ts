// The ticket door: where a message for a support ticket is saved (widget_conversations + widget_messages).
//
// Until 2027-01-01 this was a small program on Vercel (project "web", POST /api/message). It saved the message and
// copied it into a Discord thread for the team. Nobody read Discord: in two weeks 1,836 Messenger messages were copied
// there and 2 were answered there (the team answers in the Page inbox), 25 emails to support@ were seen by nobody, and
// 16 chats from the website box got no answer. So the Discord copy is gone. The saving is here, and what has no other
// way to the team (an email to support@, a chat from the website box) is posted to Telegram. Messenger and TikTok
// messages are announced by their own code (messengerSupport.ts, tiktokSupport.ts), as before.
//
// Callers reach the door over HTTP, as before: _shared/supportTickets.ts postToTicket() posts to
// `${WEB_BASE_URL}/api/message`, and the function setting WEB_BASE_URL points at the function that hosts this door
// (email-inbound). So no other function had to be uploaded again to leave Vercel.
//
// The check is the ticket's own token, as on Vercel: whoever knows a conversation's id and token may add to it.
import { pingTeam } from './supportTickets.ts';
import type { TelegramInlineKeyboard } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** A message is cut at this length, as the old door did. */
export const MESSAGE_MAX = 4000;
/** Flood guard: at most this many messages for one conversation in FLOOD_WINDOW_MS. */
export const FLOOD_MAX = 20;
export const FLOOD_WINDOW_MS = 30_000;

const MAILBOX_URL = 'https://privateemail.com/appsuite/';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DoorConversation = {
   id: string;
   channel: string | null;
   visitor_name: string | null;
   visitor_email: string | null;
   page_url: string | null;
};

const quote = (body: string, most: number) => `> ${body.trim().replace(/\n{3,}/g, '\n\n').slice(0, most)}`;

/**
 * What the team gets in Telegram for this message, or null when its own code announces it (Messenger, TikTok). Pure.
 * An email's body already starts with "📧 <subject>" (email-inbound).
 */
export const buildTicketPing = (conv: DoorConversation, body: string): { text: string; keyboard: TelegramInlineKeyboard } | null => {
   const name = conv.visitor_name?.trim() || null;
   const email = conv.visitor_email?.trim() || null;
   if (conv.channel === 'email') {
      const who = name && email ? `${name} <${email}>` : (email ?? name ?? 'someone');
      return {
         text: `📧 Email to support@ from ${who}\n${quote(body.replace(/^📧\s*/, ''), 900)}\nAnswer from the support@ mailbox.`,
         keyboard: [[{ text: '📬 Open the mailbox', url: MAILBOX_URL }]]
      };
   }
   if (conv.channel === null || conv.channel === 'chat') {
      const lines = [`💬 Website chat from ${name ?? email ?? 'a visitor'}`, quote(body, 800)];
      if (email) lines.push(`Their email: ${email}`);
      if (conv.page_url) lines.push(`Page: ${conv.page_url.slice(0, 200)}`);
      lines.push(email ? 'The chat box cannot be answered from here: write to them by email or on Messenger.' : 'The chat box cannot be answered from here, and they left no email.');
      return { text: lines.join('\n'), keyboard: [] };
   }
   return null;
};

export type DoorAnswer = { status: number; body: Record<string, unknown> };

/**
 * Saves one message on its ticket and tells the team when nothing else does. `input` is the posted JSON, unchecked.
 * Never throws: a database error is a 500 with its message.
 */
export const saveTicketMessage = async (svc: Svc, input: unknown, now: () => number = Date.now): Promise<DoorAnswer> => {
   const { conversation_id, token, body } = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
   const text = typeof body === 'string' ? body.trim() : '';
   if (!text) return { status: 400, body: { error: 'empty_message' } };
   if (typeof conversation_id !== 'string' || typeof token !== 'string' || !UUID_RE.test(conversation_id) || !UUID_RE.test(token)) {
      return { status: 403, body: { error: 'invalid_conversation' } };
   }

   const found = await svc
      .from('widget_conversations')
      .select('id, channel, visitor_name, visitor_email, page_url')
      .eq('id', conversation_id)
      .eq('token', token)
      .maybeSingle();
   if (found.error) return { status: 500, body: { error: found.error.message } };
   const conv = found.data as DoorConversation | null;
   if (!conv) return { status: 403, body: { error: 'invalid_conversation' } };

   const at = now();
   const recent = await svc
      .from('widget_messages')
      .select('id', { count: 'exact', head: true })
      .eq('conversation_id', conv.id)
      .gt('created_at', new Date(at - FLOOD_WINDOW_MS).toISOString());
   if ((recent.count ?? 0) >= FLOOD_MAX) return { status: 429, body: { error: 'rate_limited' } };

   const saved = await svc
      .from('widget_messages')
      .insert({ conversation_id: conv.id, sender: 'visitor', body: text.slice(0, MESSAGE_MAX) })
      .select('id, created_at')
      .single();
   if (saved.error) return { status: 500, body: { error: saved.error.message } };

   // A resolved ticket opens again with a new message. The message is saved already: a failure here is only logged.
   const opened = await svc.from('widget_conversations').update({ last_message_at: new Date(at).toISOString(), status: 'open' }).eq('id', conv.id);
   if (opened.error) console.error('[ticket door] conversation not updated:', opened.error.message);

   const ping = buildTicketPing(conv, text);
   if (ping) {
      // Its own group when one is set, else the group that gets the Messenger pings; pingTeam falls back to the admin chat.
      const own = await svc.from('telegram_bot_settings').select('value').eq('key', 'support_alert_chat_id').maybeSingle();
      const key = (own.data as { value?: string | null } | null)?.value?.trim() ? 'support_alert_chat_id' : 'messenger_alert_chat_id';
      await pingTeam(svc, ping.text, ping.keyboard.length ? ping.keyboard : undefined, key);
   }
   return { status: 200, body: saved.data as Record<string, unknown> };
};

/** True for the door's address: `<function>/api/message`. */
export const isTicketDoor = (url: string) => new URL(url).pathname.endsWith('/api/message');

/** The HTTP side. The caller has already let only POST through. */
export const ticketDoor = async (req: Request, svc: Svc): Promise<Response> => {
   const input = await req.json().catch(() => null);
   const answer = await saveTicketMessage(svc, input);
   return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'Content-Type': 'application/json' } });
};

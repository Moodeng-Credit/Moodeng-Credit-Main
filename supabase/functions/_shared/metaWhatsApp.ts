// WhatsApp straight through Meta's Cloud API from our own app, without SendPulse (switch
// telegram_bot_settings.whatsapp_direct, off by default; migration 20261230220000_whatsapp_direct.sql;
// guide docs/WHATSAPP_DIRECT.md). Messenger is not touched.
//
// Same number, same WhatsApp account at Meta, same approved templates. What changes is who talks to Meta:
// until now SendPulse did, and SendPulse stops every bot when more than 500 people were active in a month
// (2026-12-30: no WhatsApp confirm, no reminder). _shared/sendpulse.ts asks this file first in every
// WhatsApp helper, so the ~45 callers stay as they are.
//
//   'off'     nothing here runs.
//   'shadow'  the webhook writes down what arrives (whatsapp_messages). SendPulse still sends and answers.
//   'test'    a person whose accounts are ALL test accounts, and the phones in whatsapp_direct_test_phones.
//   'on'      everyone, and nothing in the WhatsApp code calls SendPulse.
//
// WHO A PERSON IS: SendPulse sends to its own contact id (users.whatsapp_contact_id), Meta to a phone number.
// We hold the number of every confirmed person (users.whatsapp_number). Someone who confirms while SendPulse is
// out gets the contact id 'wa:<digits>', the same form log_whatsapp_contact already uses. Such an id is ALWAYS
// sent through Meta, whatever the switch says: SendPulse never knew that person.
//
// THE 24-HOUR RULE is Meta's and has not changed: free text only within 24 hours of their last message
// (error 131047 otherwise), an approved template at any time.
//
// WHAT WE KEEP: Meta cannot read a chat back, so every message in and out is saved in whatsapp_messages. That
// is what Admin -> WhatsApp and the cash-out answers read once the switch is on. Chats from before stay on
// the business phone (the WhatsApp Business app keeps working next to this: "coexistence").
//
// Secrets (DB vault, read_meta_secret): META_WHATSAPP_TOKEN = a system user's token with
// whatsapp_business_messaging + whatsapp_business_management on the account. The webhook also uses
// META_APP_SECRET and META_WEBHOOK_VERIFY_TOKEN (whatsapp-webhook/index.ts).
import { readSettingCached } from './reminderAnswerWords.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
// deno-lint-ignore no-explicit-any
type Raw = any;

/** The WhatsApp account "Moodeng Credit" at Meta (an account id, not a secret). */
export const WHATSAPP_ACCOUNT_ID = '2271494046977198';
/** Our own Meta app (Moodeng Messaging), the one that already serves Messenger. Its webhook brings the messages. */
export const WA_APP_ID = '2672948996473335';
export const WA_DIRECT_KEY = 'whatsapp_direct';
export const WA_PHONE_ID_KEY = 'whatsapp_direct_phone_id';
export const WA_TEST_PHONES_KEY = 'whatsapp_direct_test_phones';
const GRAPH = 'https://graph.facebook.com/v21.0';

export type WaDirectMode = 'off' | 'shadow' | 'test' | 'on';

/** telegram_bot_settings.whatsapp_direct, as stored (plain or JSON-quoted). Anything unknown is off. Pure. */
export const waDirectMode = (value: unknown): WaDirectMode => {
   const v = String(value ?? '')
      .replace(/"/g, '')
      .trim()
      .toLowerCase();
   return v === 'shadow' || v === 'test' || v === 'on' ? v : 'off';
};

/** Digits only (E.164 without '+'), or null. Pure. */
export const waDigits = (raw: unknown): string | null => {
   const digits = String(raw ?? '').replace(/\D/g, '');
   return digits.length >= 8 && digits.length <= 15 ? digits : null;
};

/** The contact id of somebody SendPulse never knew. Pure. */
export const waContactIdForPhone = (phone: string): string => `wa:${phone}`;

/** The number inside one of our own contact ids, null for a SendPulse id. Pure. */
export const phoneFromContactId = (contactId: unknown): string | null => {
   const m = /^wa:(\d{8,15})$/.exec(String(contactId ?? '').trim());
   return m ? m[1] : null;
};

/** whatsapp_direct_test_phones: numbers separated by commas, semicolons or new lines. Pure. */
export const waTestPhones = (value: unknown): string[] =>
   String(value ?? '')
      .split(/[,;\n]+/)
      .map((p) => waDigits(p))
      .filter((p): p is string => !!p);

export type WaPerson = {
   phone: string | null;
   /** The id our tables hold for them: SendPulse's, or 'wa:<digits>'. Null when nobody has this number. */
   contactId: string | null;
   /** Accounts with this number or id on file, and whether every one of them is a test account. */
   accounts: number;
   allTest: boolean;
   /** True for a 'wa:' id: SendPulse cannot reach this person at all. */
   ours: boolean;
};

type UserRow = {
   is_test?: boolean | null;
   whatsapp_number?: string | null;
   whatsapp_contact_id?: string | null;
   whatsapp_verified_at?: string | null;
};

/** One person from the accounts that hold their id or number. Pure. */
export const waPersonFromRows = (target: { contactId?: string | null; phone?: string | null }, rows: UserRow[]): WaPerson => {
   const contactId = String(target.contactId ?? '').trim() || null;
   const own = phoneFromContactId(contactId);
   const newest = [...rows].sort((a, b) => String(b.whatsapp_verified_at ?? '').localeCompare(String(a.whatsapp_verified_at ?? '')));
   const phone = own ?? waDigits(target.phone) ?? newest.map((r) => waDigits(r.whatsapp_number)).find(Boolean) ?? null;
   return {
      phone,
      contactId: contactId ?? newest.map((r) => r.whatsapp_contact_id?.trim()).find(Boolean) ?? (phone ? waContactIdForPhone(phone) : null),
      accounts: rows.length,
      allTest: rows.length > 0 && rows.every((r) => r.is_test === true),
      ours: !!own
   };
};

/** Does the switch put this person on the direct path? Pure. */
export const waCovers = (mode: WaDirectMode, person: WaPerson, testPhones: string[] = []): boolean => {
   if (person.ours) return true;
   if (mode === 'on') return true;
   if (mode !== 'test') return false;
   return person.allTest || (!!person.phone && testPhones.includes(person.phone));
};

export const waPerson = async (svc: Svc, target: { contactId?: string | null; phone?: string | null }): Promise<WaPerson> => {
   const contactId = String(target.contactId ?? '').trim() || null;
   const phone = phoneFromContactId(contactId) ?? waDigits(target.phone);
   const rows: UserRow[] = [];
   try {
      const cols = 'id, is_test, whatsapp_number, whatsapp_contact_id, whatsapp_verified_at';
      if (contactId) {
         const { data } = await svc.from('users').select(cols).eq('whatsapp_contact_id', contactId).limit(20);
         rows.push(...((data ?? []) as UserRow[]));
      }
      if (phone && !rows.length) {
         const { data } = await svc.from('users').select(cols).eq('whatsapp_number', phone).limit(20);
         rows.push(...((data ?? []) as UserRow[]));
      }
   } catch (err) {
      console.error('[wa-direct] person lookup failed', err instanceof Error ? err.message : err);
   }
   return waPersonFromRows({ contactId, phone }, rows);
};

// ---- what goes to Meta ----

export type WaTemplate = {
   name: string;
   language: { code: string };
   components?: Array<{
      type: 'header' | 'body' | 'button';
      sub_type?: 'url';
      index?: number | string;
      parameters: Array<{ type: 'text'; text: string }>;
   }>;
};

/** Meta's body for one template. SendPulse wanted a button's index as a number, Meta wants a string. Pure. */
export const waTemplateBody = (phone: string, t: WaTemplate) => ({
   messaging_product: 'whatsapp',
   to: phone,
   type: 'template',
   template: {
      name: t.name,
      language: { code: t.language.code },
      ...(t.components?.length
         ? { components: t.components.map((c) => ({ ...c, ...(c.index === undefined ? {} : { index: String(c.index) }) })) }
         : {})
   }
});

/** Meta's body for free text (only delivered within 24 hours of their last message). Pure. */
export const waTextBody = (phone: string, text: string) => ({
   messaging_product: 'whatsapp',
   recipient_type: 'individual',
   to: phone,
   type: 'text',
   text: { body: text.slice(0, 4096), preview_url: true }
});

/** A template from the admin's simple form (name, language, body parameters). Pure. */
export const waSimpleTemplate = (t: { name: string; language: string; params: string[] }): WaTemplate => ({
   name: t.name,
   language: { code: t.language },
   ...(t.params.length
      ? { components: [{ type: 'body' as const, parameters: t.params.map((text) => ({ type: 'text' as const, text })) }] }
      : {})
});

/** What a sent template reads like in the chat list. Pure. */
export const waTemplateLine = (t: WaTemplate): string => {
   const params = (t.components ?? []).filter((c) => c.type === 'body').flatMap((c) => c.parameters.map((p) => p.text));
   return `📋 Template: ${t.name}${params.length ? ` · ${params.join(' | ')}` : ''}`.slice(0, 1000);
};

export type WaSend = { ok: true; messageId: string | null } | { ok: false; reason: string; detail?: string };

/** Meta's error as one short line, and whether it is the 24-hour rule. Pure. */
export const waError = (status: number, json: Raw): { reason: string; detail: string } => {
   const e = json?.error;
   const code = Number(e?.code ?? e?.error_data?.details?.code);
   const detail = e
      ? `${e.code ?? status}/${e.error_subcode ?? '-'}: ${e.error_data?.details ?? e.message ?? ''}`.slice(0, 300)
      : `HTTP ${status}`;
   return { reason: code === 131047 ? 'outside_window' : 'send_failed', detail };
};

let tokenCache: { value: string; at: number } | null = null;
const TOKEN_CACHE_MS = 5 * 60 * 1000;

const readToken = async (svc: Svc): Promise<string> => {
   if (tokenCache && Date.now() - tokenCache.at < TOKEN_CACHE_MS) return tokenCache.value;
   const { data, error } = await svc.rpc('read_meta_secret', { secret_name: 'META_WHATSAPP_TOKEN' });
   if (error) console.error('[wa-direct] could not read META_WHATSAPP_TOKEN', error.message);
   const value = typeof data === 'string' ? data.trim() : '';
   if (value) tokenCache = { value, at: Date.now() };
   return value;
};

const graph = async (token: string, method: 'GET' | 'POST', path: string, body?: unknown) => {
   try {
      const res = await fetch(`${GRAPH}/${path}`, {
         method,
         headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
         body: body ? JSON.stringify(body) : undefined,
         signal: AbortSignal.timeout(20_000)
      });
      const json = await res.json().catch(() => null);
      return { ok: res.ok && !json?.error, status: res.status, json };
   } catch (err) {
      return { ok: false, status: 0, json: { error: { message: err instanceof Error ? err.message : String(err) } } };
   }
};

export type WaMessageRow = {
   wa_message_id: string | null;
   phone: string;
   direction: 'in' | 'out';
   kind: string;
   body: string | null;
   profile_name?: string | null;
   sent_by?: 'app' | 'phone' | null;
   status?: string | null;
   created_at?: string;
};

/** Saves one message. True when it is new: Meta delivers some messages twice. Never throws. */
export const saveWaMessage = async (svc: Svc, row: WaMessageRow): Promise<boolean> => {
   try {
      const { data, error } = await svc
         .from('whatsapp_messages')
         .upsert(row, { onConflict: 'wa_message_id', ignoreDuplicates: true })
         .select('id');
      if (error) {
         console.error('[wa-direct] save message failed', error.message);
         return false;
      }
      return (data ?? []).length > 0;
   } catch (err) {
      console.error('[wa-direct] save message threw', err instanceof Error ? err.message : err);
      return false;
   }
};

const send = async (svc: Svc, phone: string | null, body: Raw, kind: string, line: string): Promise<WaSend> => {
   if (!phone) return { ok: false, reason: 'no_phone' };
   const token = await readToken(svc);
   if (!token) return { ok: false, reason: 'no_token' };
   const phoneId = ((await readSettingCached(svc, WA_PHONE_ID_KEY)) ?? '').trim();
   if (!/^\d{5,25}$/.test(phoneId)) return { ok: false, reason: 'no_phone_id' };
   const r = await graph(token, 'POST', `${phoneId}/messages`, body);
   if (!r.ok) {
      const e = waError(r.status, r.json);
      console.error(`[wa-direct] ${kind} not sent (${e.reason}) ${e.detail}`);
      return { ok: false, ...e };
   }
   const messageId = typeof r.json?.messages?.[0]?.id === 'string' ? r.json.messages[0].id : null;
   await saveWaMessage(svc, { wa_message_id: messageId, phone, direction: 'out', kind, body: line, sent_by: 'app', status: 'sent' });
   return { ok: true, messageId };
};

export const sendWaTemplate = (svc: Svc, phone: string | null, t: WaTemplate): Promise<WaSend> =>
   send(svc, phone, phone ? waTemplateBody(phone, t) : null, 'template', waTemplateLine(t));

export const sendWaText = (svc: Svc, phone: string | null, text: string): Promise<WaSend> =>
   send(svc, phone, phone ? waTextBody(phone, text) : null, 'text', text.slice(0, 4096));

// ---- what comes from Meta (whatsapp-webhook) ----

export type WaInbound = { id: string; phone: string; kind: string; text: string; name: string | null; at: Date };
export type WaEcho = { id: string; phone: string; kind: string; text: string; at: Date };
export type WaStatus = { id: string; status: string; detail: string | null };

const when = (seconds: unknown, now: number): Date => {
   const n = Number(seconds);
   return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date(now);
};

/** The readable text of one Cloud API message. Pure. */
export const waMessageText = (m: Raw): string => {
   const pick = (...values: unknown[]) => values.find((v) => typeof v === 'string' && v.trim()) as string | undefined;
   const text = pick(
      m?.text?.body,
      m?.button?.text,
      m?.interactive?.button_reply?.title,
      m?.interactive?.list_reply?.title,
      m?.image?.caption,
      m?.video?.caption,
      m?.document?.caption,
      m?.reaction?.emoji
   );
   if (text) return text;
   const type = String(m?.type ?? '');
   if (type === 'image') return '🖼️ Photo';
   if (type === 'video') return '🎬 Video';
   if (type === 'document') return `📎 ${pick(m?.document?.filename) ?? 'File'}`;
   if (type === 'audio' || type === 'voice') return '🎤 Voice message';
   if (type === 'sticker') return '🙂 Sticker';
   if (type === 'location') return '📍 Location';
   if (type === 'unsupported' || type === 'unknown')
      return '⚠️ A message WhatsApp can’t show here (e.g. a poll, view-once photo or call). Check WhatsApp on the phone.';
   return type ? `[${type}]` : '';
};

/**
 * One webhook post from Meta, object "whatsapp_business_account": messages people sent us, messages typed in the
 * WhatsApp Business app on the business phone (field smb_message_echoes), and delivery reports. Pure.
 */
export const parseWaWebhook = (payload: unknown, now = Date.now()): { inbound: WaInbound[]; echoes: WaEcho[]; statuses: WaStatus[] } => {
   const out = { inbound: [] as WaInbound[], echoes: [] as WaEcho[], statuses: [] as WaStatus[] };
   const entries = Array.isArray((payload as Raw)?.entry) ? (payload as Raw).entry : [];
   for (const entry of entries) {
      for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
         const v = change?.value ?? {};
         const names = new Map<string, string>();
         for (const c of Array.isArray(v.contacts) ? v.contacts : []) {
            const id = waDigits(c?.wa_id);
            const name = typeof c?.profile?.name === 'string' ? c.profile.name.trim() : '';
            if (id && name) names.set(id, name);
         }
         for (const m of Array.isArray(v.messages) ? v.messages : []) {
            const phone = waDigits(m?.from);
            if (!phone || typeof m?.id !== 'string') continue;
            out.inbound.push({
               id: m.id,
               phone,
               kind: String(m.type ?? 'text'),
               text: waMessageText(m),
               name: names.get(phone) ?? null,
               at: when(m.timestamp, now)
            });
         }
         for (const m of Array.isArray(v.message_echoes) ? v.message_echoes : []) {
            const phone = waDigits(m?.to);
            if (!phone || typeof m?.id !== 'string') continue;
            out.echoes.push({ id: m.id, phone, kind: String(m.type ?? 'text'), text: waMessageText(m), at: when(m.timestamp, now) });
         }
         for (const s of Array.isArray(v.statuses) ? v.statuses : []) {
            if (typeof s?.id !== 'string' || typeof s?.status !== 'string') continue;
            const err = Array.isArray(s.errors) ? s.errors[0] : null;
            out.statuses.push({
               id: s.id,
               status: s.status,
               detail: err ? `${err.code ?? ''}: ${err.title ?? err.message ?? ''}`.slice(0, 300) : null
            });
         }
      }
   }
   return out;
};

/** A delivery report only ever moves a message forward: a late "sent" never hides "read". Pure. */
export const waStatusRank = (status: string | null | undefined): number =>
   ({ sent: 1, delivered: 2, read: 3, failed: 4 })[String(status ?? '')] ?? 0;

export const saveWaStatus = async (svc: Svc, s: WaStatus): Promise<void> => {
   try {
      const { data } = await svc.from('whatsapp_messages').select('id, status').eq('wa_message_id', s.id).maybeSingle();
      if (!data || waStatusRank(s.status) <= waStatusRank((data as { status?: string | null }).status)) return;
      await svc
         .from('whatsapp_messages')
         .update({ status: s.status, status_detail: s.detail })
         .eq('id', (data as { id: number }).id);
   } catch (err) {
      console.error('[wa-direct] save status failed', err instanceof Error ? err.message : err);
   }
};

// ---- the answers _shared/sendpulse.ts hands on to its callers ----

type Call<T> = { ok: true; data: T } | { ok: false; reason: string; detail?: string };
const asCall = (r: WaSend): Call<{ messageId: string | null }> =>
   r.ok ? { ok: true, data: { messageId: r.messageId } } : { ok: false, reason: r.reason, detail: r.detail };
const asResult = (r: WaSend): { ok: true } | { ok: false; reason: string } =>
   r.ok
      ? { ok: true }
      : {
           ok: false,
           reason:
              r.reason === 'no_phone'
                 ? 'no_contact'
                 : r.reason === 'no_token' || r.reason === 'no_phone_id'
                   ? 'not_configured'
                   : 'send_failed'
        };

export type WaThreadMessage = {
   id: string;
   direction: number;
   type: string;
   text: string;
   status: number | null;
   createdAt: string | null;
   raw?: unknown;
};

/** Our saved rows in the shape the SendPulse reader gave: direction 1 = they wrote, 2 = we did. Oldest first. Pure. */
export const waThreadFromRows = (rows: Raw[]): WaThreadMessage[] =>
   [...rows]
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .map((r) => ({
         id: String(r.wa_message_id ?? r.id ?? ''),
         direction: r.direction === 'in' ? 1 : 2,
         type: String(r.kind ?? 'text'),
         text: String(r.body ?? ''),
         status: null,
         createdAt: r.created_at ?? null
      }))
      .filter((m) => m.text);

const serviceClient = async (): Promise<Svc | null> => {
   const url = Deno.env.get('SUPABASE_URL') ?? '';
   const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
   if (!url || !key) return null;
   const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
   return createClient(url, key);
};

const modeNow = async (svc: Svc): Promise<WaDirectMode> => waDirectMode(await readSettingCached(svc, WA_DIRECT_KEY));

/**
 * For one person: the direct path when the switch covers them, null when SendPulse should go on as before.
 * Called by every WhatsApp helper in _shared/sendpulse.ts. Never throws.
 */
export const waDirectFor = async (target: { contactId?: string | null; phone?: string | null }) => {
   const ours = !!phoneFromContactId(target.contactId);
   const svc = await serviceClient();
   if (!svc) return null;
   const mode = await modeNow(svc);
   if (!ours && (mode === 'off' || mode === 'shadow')) return null;
   const person = await waPerson(svc, target);
   const testPhones = mode === 'test' ? waTestPhones(await readSettingCached(svc, WA_TEST_PHONES_KEY)) : [];
   if (!waCovers(mode, person, testPhones)) return null;
   return {
      person,
      sendTemplate: async (t: WaTemplate) => asResult(await sendWaTemplate(svc, person.phone, t)),
      sendText: async (text: string) => asResult(await sendWaText(svc, person.phone, text)),
      sendTemplateCall: async (t: WaTemplate) => asCall(await sendWaTemplate(svc, person.phone, t)),
      sendTextCall: async (text: string) => asCall(await sendWaText(svc, person.phone, text.slice(0, 1024))),
      /** What getWhatsAppContact gave: the id and the number. Status 1 = active (a STOP sets users.notif_whatsapp). */
      contact: () =>
         person.phone
            ? { id: person.contactId ?? waContactIdForPhone(person.phone), status: 1, channel_data: { phone: person.phone } }
            : null,
      messages: async (size: number): Promise<Call<WaThreadMessage[]>> => {
         if (!person.phone) return { ok: true, data: [] };
         const { data, error } = await svc
            .from('whatsapp_messages')
            .select('id, wa_message_id, direction, kind, body, created_at')
            .eq('phone', person.phone)
            .order('created_at', { ascending: false })
            .limit(Math.max(1, Math.min(size, 500)));
         if (error) return { ok: false, reason: 'request_failed', detail: error.message };
         return { ok: true, data: waThreadFromRows(data ?? []) };
      },
      markRead: async (): Promise<Call<null>> => {
         if (!person.phone) return { ok: true, data: null };
         const { error } = await svc
            .from('whatsapp_messages')
            .update({ read_at: new Date().toISOString() })
            .eq('phone', person.phone)
            .eq('direction', 'in')
            .is('read_at', null);
         return error ? { ok: false, reason: 'request_failed', detail: error.message } : { ok: true, data: null };
      }
   };
};

export type WaChat = {
   contactId: string;
   name: string | null;
   phone: string | null;
   lastActivityAt: string | null;
   unread: number;
   lastText: string;
   lastDirection: number | null;
   lastAt: string | null;
};

/** whatsapp_direct_chats rows in the shape of the SendPulse chat list. Pure. */
export const waChatsFromRows = (rows: Raw[]): WaChat[] =>
   rows
      .map((r) => ({
         contactId: String(r.contact_id ?? ''),
         name: r.name ?? null,
         phone: r.phone ?? null,
         lastActivityAt: r.last_at ?? null,
         unread: Number(r.unread ?? 0) || 0,
         lastText: String(r.last_text ?? ''),
         lastDirection: r.last_direction === 'in' ? 1 : r.last_direction === 'out' ? 2 : null,
         lastAt: r.last_at ?? null
      }))
      .filter((c) => c.contactId);

export type WaTemplateRow = {
   name: string;
   language: string;
   category: string;
   status: string;
   content: string;
   params: number;
   rejectedReason: string | null;
};

/** Meta's template list as the admin needs it. Pure. */
export const waTemplatesFromGraph = (json: Raw): WaTemplateRow[] =>
   (Array.isArray(json?.data) ? json.data : [])
      .map((t: Raw) => {
         const body = (Array.isArray(t?.components) ? t.components : []).find((c: Raw) => String(c?.type).toUpperCase() === 'BODY');
         const content = String(body?.text ?? '');
         return {
            name: String(t?.name ?? ''),
            language: String(t?.language ?? 'en'),
            category: String(t?.category ?? ''),
            status: String(t?.status ?? ''),
            content,
            params: new Set(content.match(/\{\{\s*\d+\s*\}\}/g) ?? []).size,
            rejectedReason: t?.rejected_reason && t.rejected_reason !== 'NONE' ? String(t.rejected_reason) : null
         };
      })
      .filter((t: WaTemplateRow) => t.name);

/**
 * For the things that are about nobody in particular (the chat list, the templates): the direct path when the
 * switch is fully on, null otherwise. Never throws.
 */
export const waDirectAll = async () => {
   const svc = await serviceClient();
   if (!svc || (await modeNow(svc)) !== 'on') return null;
   const templates = async (): Promise<Call<WaTemplateRow[]>> => {
      const token = await readToken(svc);
      if (!token) return { ok: false, reason: 'not_configured' };
      const r = await graph(
         token,
         'GET',
         `${WHATSAPP_ACCOUNT_ID}/message_templates?fields=name,language,status,category,components,rejected_reason&limit=200`
      );
      return r.ok
         ? { ok: true, data: waTemplatesFromGraph(r.json) }
         : { ok: false, reason: 'meta_error', detail: waError(r.status, r.json).detail };
   };
   return {
      chats: async (size: number): Promise<Call<WaChat[]>> => {
         const { data, error } = await svc.rpc('whatsapp_direct_chats', { p_limit: size });
         return error ? { ok: false, reason: 'request_failed', detail: error.message } : { ok: true, data: waChatsFromRows(data ?? []) };
      },
      templates,
      createTemplate: async (t: {
         name: string;
         language: string;
         category: string;
         body: string;
         example: string[];
      }): Promise<Call<unknown>> => {
         const token = await readToken(svc);
         if (!token) return { ok: false, reason: 'not_configured' };
         const r = await graph(token, 'POST', `${WHATSAPP_ACCOUNT_ID}/message_templates`, {
            name: t.name,
            language: t.language,
            category: t.category,
            components: [{ type: 'BODY', text: t.body, example: { body_text: [t.example] } }]
         });
         return r.ok ? { ok: true, data: r.json } : { ok: false, reason: 'meta_error', detail: waError(r.status, r.json).detail };
      }
   };
};

// ---- set-up and proof, from admin-messenger (X-Admin-Token) ----

/**
 * wa_direct_check  reads only: does the token work, which numbers and templates does the account have, is our app
 *                  subscribed to its messages, what is the switch.
 * wa_direct_setup  with confirm: true: points our app's WhatsApp webhook at whatsapp-webhook (that function must be
 *                  live: Meta calls it at once to check), subscribes our app to the account's messages, and saves
 *                  the number's id. Without confirm, says what it would do.
 * wa_direct_test   sends ONE message to `phone` through Meta, whatever the switch says: `template` + `params`
 *                  (+ `language`), or `text` (only inside their 24 hours).
 * Null for any other action.
 */
export const waDirectAdmin = async (svc: Svc, body: Raw): Promise<Record<string, unknown> | null> => {
   const action = String(body?.action ?? '');
   if (!['wa_direct_check', 'wa_direct_setup', 'wa_direct_test'].includes(action)) return null;
   const token = await readToken(svc);
   const mode = waDirectMode(await readSettingCached(svc, WA_DIRECT_KEY));
   const savedPhoneId = ((await readSettingCached(svc, WA_PHONE_ID_KEY)) ?? '').trim() || null;
   if (!token) return { ok: false, reason: 'no_token', mode, hint: 'vault secret META_WHATSAPP_TOKEN is missing' };

   if (action === 'wa_direct_test') {
      const phone = waDigits(body.phone);
      if (!phone) return { ok: false, reason: 'bad_phone' };
      if (!savedPhoneId) return { ok: false, reason: 'no_phone_id', hint: 'run wa_direct_setup first' };
      const r =
         typeof body.template === 'string' && body.template
            ? await sendWaTemplate(
                 svc,
                 phone,
                 waSimpleTemplate({
                    name: body.template,
                    language: String(body.language ?? 'en'),
                    params: Array.isArray(body.params) ? body.params.map(String) : []
                 })
              )
            : await sendWaText(svc, phone, String(body.text ?? '').trim() || 'Test from Moodeng.');
      return { ...r, mode };
   }

   const secret = async (name: string): Promise<string> => {
      const { data } = await svc.rpc('read_meta_secret', { secret_name: name });
      return typeof data === 'string' ? data.trim() : '';
   };
   // The app's own token (id|secret) is what Meta wants for anything about the app's webhooks. It never leaves this function.
   const appSecret = await secret('META_APP_SECRET');
   const appToken = appSecret ? `${WA_APP_ID}|${appSecret}` : '';
   const callback = `${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/whatsapp-webhook`;
   const none = { ok: false, status: 0, json: { error: { message: 'META_APP_SECRET is not in the vault' } } };

   const [account, numbers, apps, templates, hooks] = await Promise.all([
      graph(token, 'GET', `${WHATSAPP_ACCOUNT_ID}?fields=name,account_review_status,business_verification_status`),
      graph(
         token,
         'GET',
         `${WHATSAPP_ACCOUNT_ID}/phone_numbers?fields=display_phone_number,verified_name,quality_rating,platform_type,status`
      ),
      graph(token, 'GET', `${WHATSAPP_ACCOUNT_ID}/subscribed_apps`),
      graph(token, 'GET', `${WHATSAPP_ACCOUNT_ID}/message_templates?fields=name,status&limit=200`),
      appToken ? graph(appToken, 'GET', `${WA_APP_ID}/subscriptions`) : Promise.resolve(none)
   ]);
   const say = (r: { ok: boolean; status: number; json: Raw }) => (r.ok ? null : waError(r.status, r.json).detail);
   const list = (Array.isArray(numbers.json?.data) ? numbers.json.data : []) as Raw[];
   const hook = hooks.ok ? ((hooks.json?.data ?? []) as Raw[]).find((h) => h?.object === 'whatsapp_business_account') : null;
   const report: Record<string, unknown> = {
      ok: account.ok && numbers.ok,
      mode,
      savedPhoneId,
      account: account.ok ? account.json : say(account),
      numbers: numbers.ok ? list : say(numbers),
      subscribedApps: apps.ok
         ? (apps.json?.data ?? []).map((a: Raw) => a?.whatsapp_business_api_data?.name ?? a?.name ?? a?.id)
         : say(apps),
      templates: templates.ok ? (templates.json?.data ?? []).map((t: Raw) => `${t?.name}:${t?.status}`) : say(templates),
      webhook: hooks.ok
         ? hook
            ? { url: hook.callback_url, active: hook.active, fields: (hook.fields ?? []).map((f: Raw) => f?.name) }
            : 'not set'
         : say(hooks)
   };
   if (action === 'wa_direct_check') return report;

   if (list.length !== 1) return { ...report, ok: false, reason: 'need_exactly_one_number' };
   const phoneId = String(list[0].id ?? '');
   if (body.confirm !== true)
      return {
         ...report,
         wouldDo: [
            `point our app's WhatsApp webhook at ${callback}`,
            `subscribe our app to account ${WHATSAPP_ACCOUNT_ID}`,
            `save ${WA_PHONE_ID_KEY} = ${phoneId}`
         ]
      };

   const verifyToken = await secret('META_WEBHOOK_VERIFY_TOKEN');
   if (!appToken || !verifyToken) return { ...report, ok: false, reason: 'no_app_secret_or_verify_token' };
   const subscribeHook = (fields: string[]) =>
      graph(appToken, 'POST', `${WA_APP_ID}/subscriptions`, {
         object: 'whatsapp_business_account',
         callback_url: callback,
         verify_token: verifyToken,
         fields,
         include_values: true
      });
   // smb_message_echoes = what is typed in the WhatsApp Business app on the business phone. Not every app is offered
   // it: without it the messages still arrive.
   let hooked = await subscribeHook(['messages', 'smb_message_echoes']);
   let hookFields = 'messages, smb_message_echoes';
   if (!hooked.ok) {
      const first = say(hooked);
      hooked = await subscribeHook(['messages']);
      hookFields = `messages (with smb_message_echoes Meta said: ${first})`;
   }
   if (!hooked.ok) return { ...report, ok: false, reason: 'webhook_not_set', detail: say(hooked) };
   const sub = await graph(token, 'POST', `${WHATSAPP_ACCOUNT_ID}/subscribed_apps`);
   const { error } = await svc.from('telegram_bot_settings').upsert({ key: WA_PHONE_ID_KEY, value: phoneId }, { onConflict: 'key' });
   return {
      ...report,
      ok: sub.ok && !error,
      webhookSet: hookFields,
      subscribed: sub.ok ? true : say(sub),
      savedPhoneId: error ? `not saved: ${error.message}` : phoneId
   };
};

// ---- what the webhook answers (the two things SendPulse's flows did) ----

/** Exactly "STOP" (any case, a full stop allowed): reminders off. Pure. */
export const isWaStop = (text: string): boolean => /^\s*stop[.!]?\s*$/i.test(text);

export const WA_STOP_TEXT = 'Okay, no more reminders here. Send your Moodeng code again any time to turn them back on.';
export const WA_SET_TEXT = "You're set! We'll send your payment reminders here.";
export const WA_EXPIRED_TEXT = 'That code has expired. Open Moodeng and tap the WhatsApp button again for a new one.';
export const WA_NO_MATCH_TEXT = "We couldn't find that code. Open Moodeng and tap the WhatsApp button again for a new one.";

/**
 * What to write back after sendpulse-messenger-verify looked at a code, or null for nothing. That function already
 * answers by itself when the number is on another account and when it sends its own next steps (wa_first), and a
 * code sent twice (already) gets no second "you're set": the same rules SendPulse's flow had. Pure.
 */
export const waReplyForVerify = (result: unknown): string | null => {
   const r = (result && typeof result === 'object' ? result : {}) as Record<string, unknown>;
   const yes = (v: unknown) => v === true || v === 1 || v === '1';
   if (r.ok === true) return yes(r.already) || yes(r.wa_first) ? null : WA_SET_TEXT;
   if (r.error === 'expired') return WA_EXPIRED_TEXT;
   if (r.error === 'no_match') return WA_NO_MATCH_TEXT;
   return null;
};

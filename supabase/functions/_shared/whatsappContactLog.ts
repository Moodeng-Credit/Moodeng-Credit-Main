// WhatsApp: WHEN a person wrote to us (or we to them), never what (George 2026-12-20: replies were only in SendPulse,
// so the team could not see who has gone silent). Rows in whatsapp_contact_events through log_whatsapp_contact (migration
// 20261220130000_reminder_answers.sql), off unless telegram_bot_settings.whatsapp_reply_log = 'on'. Read by the
// admin Reach block and the morning "📞 Call today" list.

import { readSettingCached, WHATSAPP_REPLY_LOG_KEY } from './reminderAnswerWords.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** whatsapp_reply_log = 'on' (cached a minute). Missing, unreadable or anything else = off. */
export const whatsappReplyLogOn = async (svc: Svc): Promise<boolean> =>
   ((await readSettingCached(svc, WHATSAPP_REPLY_LOG_KEY)) ?? '').trim().toLowerCase() === 'on';

export type WhatsAppKind = 'text' | 'image' | 'audio' | 'template' | 'other';

/** A WhatsApp message type (Meta's or SendPulse's) → our kind. Pure. */
export const whatsappKind = (type: unknown): WhatsAppKind => {
   const t = typeof type === 'string' ? type.toLowerCase() : '';
   if (t === 'text' || t === 'button' || t === 'interactive') return 'text';
   if (t === 'image') return 'image';
   if (t === 'audio' || t === 'voice') return 'audio';
   if (t === 'template') return 'template';
   return 'other';
};

/** One row in whatsapp_contact_events, only when whatsapp_reply_log = 'on' (checked here first). Never throws. */
export const logWhatsAppContact = async (
   svc: Svc,
   row: { contactId?: string | null; phone?: string | null; direction: 'in' | 'out'; kind: WhatsAppKind; at?: Date | null }
): Promise<boolean> => {
   // Switch off (the default): no RPC at all, so live paths cost nothing and work before the migration exists.
   if (!(await whatsappReplyLogOn(svc))) return false;
   try {
      const { data, error } = await svc.rpc('log_whatsapp_contact', {
         p_contact_id: row.contactId ?? null,
         p_phone: row.phone ?? null,
         p_direction: row.direction,
         p_kind: row.kind,
         p_at: row.at ? row.at.toISOString() : null
      });
      if (error) console.error('[reminderAnswers] WhatsApp log failed', error.message);
      return !error && data === true;
   } catch (err) {
      console.error('[reminderAnswers] WhatsApp log threw', err instanceof Error ? err.message : err);
      return false;
   }
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

/**
 * Incoming WhatsApp messages in a SendPulse bot webhook (service "whatsapp", title "incoming_message"): who and when,
 * never the text. The exact shape is not documented and none has reached us yet (UNVERIFIED until the WhatsApp bot's
 * webhook points at sendpulse-events), so everything is optional; the message type is read from
 * info.message.channel_data.message.type when it is there. Pure.
 */
export const sendPulseWhatsAppInbound = (body: unknown, now = Date.now()): Array<{ contactId: string; phone: string | null; kind: WhatsAppKind; at: Date }> => {
   const list = Array.isArray(body) ? body : body ? [body] : [];
   return list.flatMap((raw) => {
      const e = obj(raw);
      if (!e || !/whatsapp/i.test(str(e.service) ?? '')) return [];
      const title = str(e.title) ?? str(e.event) ?? '';
      if (!/incoming/i.test(title)) return [];
      const contact = obj(e.contact);
      const contactId = str(contact?.id);
      if (!contactId) return [];
      const message = obj(obj(obj(obj(e.info)?.message)?.channel_data)?.message);
      const n = typeof e.date === 'number' ? e.date : Number(e.date);
      const at = Number.isFinite(n) && n > 0 ? new Date(n > 1e12 ? n : n * 1000) : new Date(now);
      return [{ contactId, phone: str(contact?.phone), kind: whatsappKind(message?.type ?? 'text'), at }];
   });
};

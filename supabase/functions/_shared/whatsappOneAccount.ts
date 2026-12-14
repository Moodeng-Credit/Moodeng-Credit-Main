// One WhatsApp number = one Moodeng account (migration 20261202190000). Before a WhatsApp code verifies,
// ask the DB whether another account already holds the number; if so the person is told on WhatsApp,
// the team hears about it, and nothing is verified. The DB trigger keep_whatsapp_one_account is the
// backstop for paths that don't ask.

import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type WhatsAppOwner = { user_id: string; username: string | null; display_name: string | null; status: string | null };

export const WHATSAPP_TAKEN_TEXT: Record<'en' | 'id', string> = {
   en: 'This WhatsApp number is already connected to another Moodeng account, so we can’t connect it again. Each person needs their own account with their own WhatsApp number. If this is your number, sign in to your old account instead.',
   id: 'Nomor WhatsApp ini sudah terhubung ke akun Moodeng lain, jadi tidak bisa dihubungkan lagi. Setiap orang perlu akun sendiri dengan nomor WhatsApp sendiri. Kalau ini nomormu, masuk ke akun lamamu saja.'
};

/** The other account holding this verified number, or null (also null on a lookup error: never block on a hiccup). */
export const whatsappTakenBy = async (svc: Svc, userId: string, phone: string | null): Promise<WhatsAppOwner | null> => {
   if (!phone) return null;
   const { data, error } = await svc.rpc('whatsapp_taken_by', { p_user: userId, p_phone: phone });
   if (error) {
      console.error('whatsappTakenBy: lookup failed', error.message);
      return null;
   }
   return (data as WhatsAppOwner | null) ?? null;
};

const handle = (u: { username?: string | null; display_name?: string | null } | null | undefined, id: string) =>
   u?.username ? `@${u.username}` : u?.display_name || id.slice(0, 8);

/** Team line in the KYC chat. Pure. */
export const whatsappTakenAlert = (
   who: { username?: string | null; display_name?: string | null } | null,
   userId: string,
   owner: WhatsAppOwner,
   phone: string
) =>
   `🚫 ${handle(who, userId)} tried to connect WhatsApp +${phone}, which is already on ${handle(owner, owner.user_id)}${owner.status ? ` (${owner.status})` : ''}. Refused: one WhatsApp per account. Same phone often means a mule or second account.\nAdmin: https://moodeng.app/admin/user/${userId}`;

/** Best-effort team ping. */
export const alertWhatsAppTaken = async (svc: Svc, userId: string, owner: WhatsAppOwner, phone: string) => {
   try {
      const [{ data: who }, { data: chatRow }] = await Promise.all([
         svc.from('users').select('username, display_name').eq('id', userId).maybeSingle(),
         svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle()
      ]);
      const chat = (chatRow as { value?: string } | null)?.value;
      if (chat) await sendTelegramMessage(chat, whatsappTakenAlert(who, userId, owner, phone), { aboutUserIds: [userId, owner.user_id] });
   } catch (err) {
      console.error('alertWhatsAppTaken failed', err instanceof Error ? err.message : err);
   }
};

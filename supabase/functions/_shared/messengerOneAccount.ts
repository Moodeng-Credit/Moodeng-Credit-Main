// One Messenger = one Moodeng account (migration 20261202200000). Before a Messenger code verifies, ask the DB
// whether another account already holds this Messenger contact; if so the person is told in Messenger, the
// team hears about it once a day, and nothing is verified. The DB trigger keep_messenger_one_account is the
// backstop for paths that don't ask.
import { CONTINUE_URL } from './messengerStatusFollowUp.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type MessengerOwner = { user_id: string; username: string | null; display_name: string | null; status: string | null };

const BACK = `👉 Back to Moodeng: ${CONTINUE_URL}`;

export const messengerTakenText = (locale: string | null | undefined): string =>
   locale === 'fil'
      ? `Naka-connect na ang Facebook account na ito sa ibang Moodeng account, kaya hindi na namin ito maikokonek ulit. Isang account lang bawat tao. Kung sa iyo ang account na iyon, doon ka na lang mag-sign in.\n\n${BACK}`
      : `This Facebook account is already connected to another Moodeng account, so we can’t connect it again. Each person can have only one account. If that account is yours, sign in to it instead.\n\n${BACK}`;

/** The other account holding this Messenger contact, or null (also null on a lookup error: never block on a hiccup). */
export const messengerTakenBy = async (svc: Svc, userId: string, psid: string | null): Promise<MessengerOwner | null> => {
   if (!psid) return null;
   const { data, error } = await svc.rpc('messenger_taken_by', { p_user: userId, p_psid: psid });
   if (error) {
      console.error('messengerTakenBy: lookup failed', error.message);
      return null;
   }
   return (data as MessengerOwner | null) ?? null;
};

/** Rate limit for the refusal reply ('reply': 1/min, 5/day) and the team line ('alert': 1/day). */
export const takeMessengerNotice = async (svc: Svc, userId: string, kind: 'reply' | 'alert'): Promise<boolean> => {
   const { data, error } = await svc.rpc('messenger_taken_notice_take', { p_user: userId, p_kind: kind });
   if (error) {
      console.error('takeMessengerNotice failed', error.message);
      return kind === 'reply'; // better one extra reply than silence; the alert can wait
   }
   return data !== false;
};

const handle = (u: { username?: string | null; display_name?: string | null } | null | undefined, id: string) =>
   u?.username ? `@${u.username}` : u?.display_name || id.slice(0, 8);

/** Team line. Pure. */
export const messengerTakenAlert = (
   who: { username?: string | null; display_name?: string | null } | null,
   userId: string,
   owner: MessengerOwner,
   facebookName: string | null
) =>
   `🚫 ${handle(who, userId)} tried to connect Messenger${facebookName ? ` (Facebook: ${facebookName})` : ''}, which is already on ${handle(owner, owner.user_id)}${owner.status ? ` (${owner.status})` : ''}. Refused: one Messenger per account. A second account on the same Facebook can be a mule.\nAdmin: https://moodeng.app/admin/user/${userId}`;

/** Best-effort team ping, once a day per person. */
export const alertMessengerTaken = async (svc: Svc, userId: string, owner: MessengerOwner, facebookName: string | null) => {
   try {
      if (!(await takeMessengerNotice(svc, userId, 'alert'))) return;
      const [{ data: who }, { data: chatRow }] = await Promise.all([
         svc.from('users').select('username, display_name').eq('id', userId).maybeSingle(),
         svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle()
      ]);
      const chat = (chatRow as { value?: string } | null)?.value;
      if (chat)
         await sendTelegramMessage(chat, messengerTakenAlert(who, userId, owner, facebookName), { aboutUserIds: [userId, owner.user_id] });
   } catch (err) {
      console.error('alertMessengerTaken failed', err instanceof Error ? err.message : err);
   }
};

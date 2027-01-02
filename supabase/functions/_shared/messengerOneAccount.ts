// One Messenger = one Moodeng account (migration 20261202200000). Before a Messenger code verifies, ask the DB
// whether another account already holds this Messenger contact; if so the person is told in Messenger, the
// team hears about it once a day, and nothing is verified. The DB trigger keep_messenger_one_account is the
// backstop for paths that don't ask.

import { CONTINUE_URL } from './messengerStatusFollowUp.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export type MessengerOwner = { user_id: string; username: string | null; display_name: string | null; status: string | null };

const SIGN_IN_URL = 'https://moodeng.app/sign-in';
const BACK = `👉 Back to Moodeng: ${CONTINUE_URL}`;

/** How the account that holds the Messenger signs in (messenger_taken_record). */
export type OwnerSignIn = { method: string | null; phone_last4: string | null };

// Same words as the app's "You already have a Moodeng account" card (src/lib/otherAccount.ts HOW).
const HOW: Record<string, { en: string; fil: string }> = {
   phone: { en: 'with your phone number', fil: 'gamit ang phone number mo' },
   facebook: { en: 'with Facebook', fil: 'gamit ang Facebook' },
   google: { en: 'with Google', fil: 'gamit ang Google' },
   telegram: { en: 'with Telegram', fil: 'gamit ang Telegram' },
   tiktok: { en: 'with TikTok', fil: 'gamit ang TikTok' },
   line: { en: 'with LINE', fil: 'gamit ang LINE' },
   email: { en: 'with your email', fil: 'gamit ang email mo' }
};

/**
 * Names how the other account signs in and links its sign-in. A link back into the app alone was a loop: it opens
 * the account they are stuck in. Goes to the Messenger verified on that other account, so only its owner reads it.
 */
export const messengerTakenText = (locale: string | null | undefined, signIn?: OwnerSignIn | null): string => {
   const fil = locale === 'fil';
   const how = signIn?.method ? HOW[signIn.method] : undefined;
   if (!how) {
      return fil
         ? `Naka-connect na ang Facebook account na ito sa ibang Moodeng account, kaya hindi na namin ito maikokonek ulit. Isang account lang bawat tao. Kung sa iyo ang account na iyon, doon ka na lang mag-sign in.\n\n${BACK}`
         : `This Facebook account is already connected to another Moodeng account, so we can’t connect it again. Each person can have only one account. If that account is yours, sign in to it instead.\n\n${BACK}`;
   }
   const last4 = signIn?.method === 'phone' && /^\d{4}$/.test(signIn.phone_last4 ?? '') ? ` ••••${signIn.phone_last4}` : '';
   const link = `${SIGN_IN_URL}${signIn?.method === 'phone' || signIn?.method === 'facebook' ? `?with=${signIn.method}` : ''}`;
   return fil
      ? `May Moodeng account ka na, at doon naka-connect ang Facebook na ito. Ito yung ${how.fil}${last4}. Doon ka mag-sign in.\n\n👉 ${link}`
      : `You already have a Moodeng account, and this Facebook is connected to it. It’s the one ${how.en}${last4}. Sign in to that one.\n\n👉 ${link}`;
};

/**
 * Saves the refusal as proof both accounts are the same person, so the app shows the "You already have a Moodeng
 * account" card (migration 20261221150000). Returns how the other account signs in; null on error (general reply).
 */
export const recordMessengerTaken = async (svc: Svc, userId: string, ownerId: string): Promise<OwnerSignIn | null> => {
   const { data, error } = await svc.rpc('messenger_taken_record', { p_user: userId, p_other: ownerId });
   if (error) {
      console.error('recordMessengerTaken failed', error.message);
      return null;
   }
   return (data as OwnerSignIn | null) ?? null;
};

/**
 * The Messenger is held by a guest account with the same email as this one (signed up inside Facebook, came back
 * with Google): nobody can sign in to that guest any more, so it gives its Messenger up (messenger_guest_yield,
 * migration 20270104090000, decides). False = refuse as before, also on an error.
 */
export const guestGivesUpMessenger = async (svc: Svc, userId: string, ownerId: string): Promise<boolean> => {
   const { data, error } = await svc.rpc('messenger_guest_yield', { p_user: userId, p_guest: ownerId });
   if (error) console.error('guestGivesUpMessenger failed', error.message);
   return !error && data === true;
};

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
   `🚫 ${handle(who, userId)} tried to connect Messenger${facebookName ? ` (Facebook: ${facebookName})` : ''}, which is already on ${handle(owner, owner.user_id)}${owner.status ? ` (${owner.status})` : ''}. Refused: one Messenger per account. A second account on the same Facebook can be a mule.\nThis account: https://moodeng.app/admin/user/${userId}\nThe first account: https://moodeng.app/admin/user/${owner.user_id}`;

/** Best-effort team ping, once a day per person. */
export const alertMessengerTaken = async (svc: Svc, userId: string, owner: MessengerOwner, facebookName: string | null) => {
   try {
      if (!(await takeMessengerNotice(svc, userId, 'alert'))) return;
      const [{ data: who }, { data: chatRow }] = await Promise.all([
         svc.from('users').select('username, display_name').eq('id', userId).maybeSingle(),
         svc.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle()
      ]);
      const chat = (chatRow as { value?: string } | null)?.value;
      if (chat) await sendTelegramMessage(chat, messengerTakenAlert(who, userId, owner, facebookName), { aboutUserIds: [userId, owner.user_id] });
   } catch (err) {
      console.error('alertMessengerTaken failed', err instanceof Error ? err.message : err);
   }
};

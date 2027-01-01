import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

/**
 * A sign-in link on Messenger, for an account whose only way in is a text code (George, 2027-01-01: text
 * codes are ending, a lost number locks people out). The person types their number, sends us any message
 * from the Messenger they connected, and our reply is a link that signs them in: once, for 10 minutes.
 * Server side and the safety rules: supabase/functions/_shared/messengerSignin.ts and migration
 * 20270102210000_messenger_signin.sql. Switch: telegram_bot_settings.messenger_signin (off | test | on).
 */
export const MESSENGER_SIGNIN_PATH = '/auth/messenger';

export type MessengerSigninLanguage = 'en' | 'fil';

export const MESSENGER_SIGNIN_OFFER = 'Get a sign-in link on Messenger';

type Copy = {
   askTitle: string;
   askBody: string;
   numberLabel: string;
   badNumber: string;
   askButton: string;
   asking: string;
   askFailed: string;
   sendTitle: string;
   sendBody: string;
   openMessenger: string;
   /** Written in their message box already, where the link can carry it. Any message works. */
   firstMessage: string;
   noLink: string;
   otherNumber: string;
   otherWay: string;
   opening: string;
   used: string;
   expired: string;
   unknown: string;
   failed: string;
   newLink: string;
   back: string;
};

export const MESSENGER_SIGNIN_COPY: Record<MessengerSigninLanguage, Copy> = {
   en: {
      askTitle: 'Sign in with Messenger',
      askBody: 'We send a sign-in link to the Messenger on your account.',
      numberLabel: 'Your mobile number',
      badNumber: 'Enter a Philippine mobile number, like 0917 123 4567.',
      askButton: 'Send my link',
      asking: 'One moment…',
      askFailed: 'That did not go through. Check your connection and try again.',
      sendTitle: 'Now send us hi on Messenger',
      sendBody: 'Your link comes back in the chat. Tap it there. It works once, for 10 minutes.',
      openMessenger: 'Open Messenger',
      firstMessage: 'Hi, please send my sign-in link',
      noLink: 'No link? Tell us in the same chat. A person will help.',
      otherNumber: 'Use another number',
      otherWay: 'Use Facebook or email',
      opening: 'Signing you in…',
      used: 'This link was already used.',
      expired: 'This link is too old. It works for 10 minutes.',
      unknown: 'This link does not work.',
      failed: 'We could not sign you in.',
      newLink: 'Get a new link',
      back: 'Back to sign in'
   },
   fil: {
      askTitle: 'Mag-sign in gamit ang Messenger',
      askBody: 'Ipapadala namin ang sign-in link sa Messenger ng account mo.',
      numberLabel: 'Ang mobile number mo',
      badNumber: 'Ilagay ang Philippine mobile number mo, tulad ng 0917 123 4567.',
      askButton: 'Ipadala ang link ko',
      asking: 'Sandali lang…',
      askFailed: 'Hindi natuloy. Tingnan ang connection mo at subukan ulit.',
      sendTitle: 'I-send na sa amin ang hi sa Messenger',
      sendBody: 'Babalik sa chat ang link mo. I-tap doon. Isang beses lang ito, sa loob ng 10 minuto.',
      openMessenger: 'Buksan ang Messenger',
      firstMessage: 'Hi, paki-send po ang sign-in link ko',
      noLink: 'Walang link? Sabihin sa amin sa parehong chat. May taong tutulong.',
      otherNumber: 'Gumamit ng ibang number',
      otherWay: 'Gumamit ng Facebook o email',
      opening: 'Sina-sign in ka…',
      used: 'Nagamit na ang link na ito.',
      expired: 'Luma na ang link na ito. 10 minuto lang ito gumagana.',
      unknown: 'Hindi gumagana ang link na ito.',
      failed: 'Hindi ka namin na-sign in.',
      newLink: 'Kumuha ng bagong link',
      back: 'Bumalik sa sign in'
   }
};

/** Filipino only for someone who chose Filipino; English for everyone else. */
export const messengerSigninLanguage = (locale: string | null | undefined): MessengerSigninLanguage => (locale === 'fil' ? 'fil' : 'en');

/** The secret of a sign-in link in this address (?token=…), or null. Only the shape our links have. */
export function messengerSigninTokenFrom(search: string): string | null {
   const token = new URLSearchParams(search).get('token');
   return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

/**
 * Asks for the link. The server answers the same for every number (it never says whether a number has an
 * account), so `true` only means the ask arrived.
 */
export async function askForMessengerSigninLink(phoneE164: string): Promise<boolean> {
   if (!isSupabaseBrowserConfigured()) return false;
   try {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('forgot-password', {
         body: { action: 'messenger_signin', phone: phoneE164 }
      });
      return !error && (data as { ok?: boolean } | null)?.ok === true;
   } catch {
      return false;
   }
}

export type MessengerSigninOpened =
   | { ok: true; session: { access_token: string; refresh_token: string } }
   | { ok: false; reason: 'used' | 'expired' | 'unknown' | 'failed' };

/** Uses the link's secret. One use: asked twice, the second answer is "used". */
export async function openMessengerSigninLink(token: string): Promise<MessengerSigninOpened> {
   if (!isSupabaseBrowserConfigured()) return { ok: false, reason: 'failed' };
   try {
      const { data, error } = await getSupabaseBrowserClient().functions.invoke('forgot-password', {
         body: { action: 'messenger_signin_open', token }
      });
      if (error) return { ok: false, reason: 'failed' };
      const answer = (data ?? {}) as { ok?: boolean; reason?: string; session?: { access_token?: string; refresh_token?: string } };
      if (answer.ok && answer.session?.access_token && answer.session.refresh_token) {
         return { ok: true, session: { access_token: answer.session.access_token, refresh_token: answer.session.refresh_token } };
      }
      return {
         ok: false,
         reason: answer.reason === 'used' || answer.reason === 'expired' || answer.reason === 'unknown' ? answer.reason : 'failed'
      };
   } catch {
      return { ok: false, reason: 'failed' };
   }
}

let switchAnswer: Promise<boolean> | null = null;

/**
 * Is the offer shown on the sign-in screens? Asked once per page load. False until the answer is in, and whenever
 * it cannot be asked: the sign-in screens must never break over an extra offer.
 */
export function readMessengerSigninOn(): Promise<boolean> {
   if (switchAnswer) return switchAnswer;
   try {
      if (!isSupabaseBrowserConfigured()) return Promise.resolve(false);
      switchAnswer = Promise.resolve(getSupabaseBrowserClient().rpc('get_messenger_signin_on'))
         .then((answer) => (answer as { data?: unknown } | null | undefined)?.data === true)
         .catch(() => false);
      return switchAnswer;
   } catch {
      return Promise.resolve(false);
   }
}

export function useMessengerSigninOn(): boolean {
   const [on, setOn] = useState(false);
   useEffect(() => {
      let current = true;
      void readMessengerSigninOn().then((answer) => {
         if (current) setOn(answer);
      });
      return () => {
         current = false;
      };
   }, []);
   return on;
}

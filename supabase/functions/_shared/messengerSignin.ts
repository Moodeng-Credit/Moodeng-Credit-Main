// A sign-in link on Messenger for an account whose only way in is a text code (George, 2027-01-01).
// The whole story, the limits and the switch: migration 20270102210000_messenger_signin.sql.
//
//   forgot-password  { action: 'messenger_signin', phone }        → askForSigninLink   (the sign-in screen)
//   sendpulse-events ?meta=1, a message from a person             → runSigninInbound   (their "hi" gets the link)
//   forgot-password  { action: 'messenger_signin_open', token }   → openSigninLink     (the link page)
//
// WHAT PROVES THE PERSON. Not the number they type: that only picks the account. The link goes only to the
// Messenger that was confirmed on that exact account, and whoever opens it is signed in on the device that
// opened it. So an outsider who types someone's number gets nothing: the link lands in the owner's chat.
//
// THE LINK. Its secret is ours (32 random bytes, only the hash is stored, one use, 10 minutes). Supabase's
// own one-time token is made and used on the server in the same second and never travels: its life is the
// project's email-code life (an hour), which is too long for a link in a chat.
//
// THE ACCOUNT. These accounts have no email, and Supabase can only make a session through one. So the first
// Messenger sign-in puts the placeholder phone_<id>@moodeng.app on the account (the same address its profile
// row has always had). Tested on a local Supabase Auth v2.190.0 (2027-01-01): the phone and its identity
// stay, an `email` identity is added, email_confirmed_at is set (which is also what keeps the phone identity
// when they add Facebook afterwards), and the phone code still works. Asking Supabase for a link for an
// address NO account has does not fail: it makes a new, empty account. Hence the check on the account id.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { type DirectContent, type DirectSendResult, sendMessengerDirect } from './messengerDirect.ts';
import { type MessageReadBack, verifyMetaSignature } from './metaInbound.ts';
import { metaMessages } from './metaInboundRun.ts';
import { readMetaSecret, readPageMessage } from './metaMessenger.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const SITE = 'https://moodeng.app';
export const SIGNIN_LINK_PATH = '/auth/messenger';

export type SigninLanguage = 'en' | 'fil';

/** users.preferred_locale → the language of the message. English unless they chose Filipino. Pure. */
export const signinLanguage = (locale: unknown): SigninLanguage => (String(locale ?? '').toLowerCase() === 'fil' ? 'fil' : 'en');

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** sha256 of the link's secret, as stored. */
export const signinTokenHash = async (token: string): Promise<string> =>
   toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));

/** The secret in a link, as it may arrive: 43 characters of base64url. Anything else is not ours. Pure. */
export const isSigninToken = (token: unknown): token is string => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

/** A new secret (32 random bytes) and its hash. */
export const newSigninToken = async (): Promise<{ token: string; hash: string }> => {
   const bytes = new Uint8Array(32);
   crypto.getRandomValues(bytes);
   const token = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
   return { token, hash: await signinTokenHash(token) };
};

export const signinLinkUrl = (token: string): string => `${SITE}${SIGNIN_LINK_PATH}?token=${token}`;

/** The message: one card, one button. Few words; it says how long it works and what to do if it was not them. Pure. */
export const signinCard = (language: SigninLanguage, url: string): DirectContent =>
   language === 'fil'
      ? {
           card: {
              title: 'Ang sign-in link mo sa Moodeng',
              subtitle: 'Isang beses lang, sa loob ng 10 minuto. Hindi ikaw? Huwag pansinin.',
              button: { title: 'Mag-sign in', url }
           }
        }
      : {
           card: {
              title: 'Your Moodeng sign-in link',
              subtitle: 'Works once, for 10 minutes. Not you? Ignore this.',
              button: { title: 'Sign in', url }
           }
        };

export type SendLinkDeps = {
   /** public.messenger_signin_link: true only for the one call that takes the ask. */
   claim: (requestId: string, tokenHash: string) => Promise<boolean>;
   language: (userId: string) => Promise<SigninLanguage>;
   send: (psid: string, content: DirectContent) => Promise<DirectSendResult>;
   /** public.messenger_signin_sent */
   report: (requestId: string, ok: boolean, note: string | null) => Promise<void>;
};

export const sendLinkDeps = (svc: Svc): SendLinkDeps => ({
   claim: async (requestId, tokenHash) => {
      const { data, error } = await svc.rpc('messenger_signin_link', { p_request: requestId, p_token_hash: tokenHash });
      if (error) throw new Error(error.message);
      return data === true;
   },
   language: async (userId) => {
      const { data } = await svc.from('users').select('preferred_locale').eq('id', userId).maybeSingle();
      return signinLanguage(data?.preferred_locale);
   },
   send: (psid, content) => sendMessengerDirect(svc, psid, content),
   report: async (requestId, ok, note) => {
      const { error } = await svc.rpc('messenger_signin_sent', { p_request: requestId, p_ok: ok, p_note: note });
      if (error) console.error('[messenger-signin] report failed', error.message);
   }
});

export type SendLinkOutcome = 'sent' | 'taken' | 'send_failed';

/** Makes the link for one waiting ask and sends it. The ask is taken first, so two messages make one link. */
export const sendSigninLink = async (
   who: { requestId: string; userId: string; psid: string },
   deps: SendLinkDeps
): Promise<SendLinkOutcome> => {
   const { token, hash } = await newSigninToken();
   if (!(await deps.claim(who.requestId, hash))) return 'taken';
   const language = await deps.language(who.userId).catch(() => 'en' as const);
   const sent = await deps.send(who.psid, signinCard(language, signinLinkUrl(token)));
   await deps.report(who.requestId, sent.ok, sent.ok ? null : sent.reason);
   return sent.ok ? 'sent' : 'send_failed';
};

/**
 * The sign-in screen asked for a link. The answer for the browser is always the same, so this returns only
 * what the server does next: `sendNow` is there when they wrote to us in the last 24 hours and the link can
 * go at once (run it after answering the browser: a slow answer would tell account from no account).
 */
export const askForSigninLink = async (
   svc: Svc,
   phone: string,
   deps: SendLinkDeps = sendLinkDeps(svc)
): Promise<{ reason: string; sendNow?: () => Promise<SendLinkOutcome> }> => {
   const { data, error } = await svc.rpc('messenger_signin_ask', { p_phone: phone });
   if (error) {
      console.error('[messenger-signin] ask failed', error.message);
      return { reason: 'error' };
   }
   const row = (data ?? {}) as {
      matched?: boolean;
      reason?: string;
      request_id?: string;
      user_id?: string;
      psid?: string;
      open_now?: boolean;
   };
   if (!row.matched || !row.request_id || !row.user_id || !row.psid) return { reason: row.reason ?? 'no_match' };
   if (!row.open_now) return { reason: 'waiting' };
   const who = { requestId: row.request_id, userId: row.user_id, psid: row.psid };
   return { reason: 'open_now', sendNow: () => sendSigninLink(who, deps) };
};

// ---------------------------------------------------------------------------------------------------
// Their message arrives (Meta's webhook).

export type SigninInboundDeps = {
   /** public.messenger_signin_waiting: the ask that waits for this Messenger, or null. Also null when the switch is off. */
   waiting: (psid: string) => Promise<{ requestId: string; userId: string } | null>;
   /** The post's signature against the app secret: 'none' when the secret is not in the vault. */
   signature: () => Promise<'ok' | 'bad' | 'none'>;
   /** Graph API read-back of one message id. */
   readMessage: (mid: string) => Promise<MessageReadBack | null>;
   sendLink: (who: { requestId: string; userId: string; psid: string }) => Promise<SendLinkOutcome>;
};

export type SigninInboundOutcome = { messages: number; sent: number; notes: string[] };

/**
 * For each message a person sent the Page: if an ask waits for that Messenger, reply with the link. Any
 * message counts (their "hi" is only there to open Meta's 24 hours). A message is acted on only when it is
 * Meta's: the post was signed, or Meta, asked by message id, says that person sent it. Never throws.
 */
export const runSigninInbound = async (body: unknown, deps: SigninInboundDeps): Promise<SigninInboundOutcome> => {
   const outcome: SigninInboundOutcome = { messages: 0, sent: 0, notes: [] };
   const done = new Set<string>();
   let signature: 'ok' | 'bad' | 'none' | null = null;
   for (const m of metaMessages(body)) {
      if (done.has(m.psid)) continue;
      const tag = `from=${m.psid.slice(0, 4)}…`;
      try {
         const waiting = await deps.waiting(m.psid);
         if (!waiting) continue;
         outcome.messages++;
         signature ??= await deps.signature();
         if (signature === 'bad') {
            outcome.notes.push(`${tag}: bad signature, ignored`);
            continue;
         }
         if (signature !== 'ok') {
            const back = await deps.readMessage(m.mid);
            if (!back || back.fromId !== m.psid) {
               outcome.notes.push(`${tag}: not confirmed by Meta, ignored`);
               continue;
            }
         }
         done.add(m.psid);
         const result = await deps.sendLink({ requestId: waiting.requestId, userId: waiting.userId, psid: m.psid });
         if (result === 'sent') outcome.sent++;
         outcome.notes.push(`${tag}: ${result}`);
      } catch (err) {
         outcome.notes.push(`${tag}: failed (${err instanceof Error ? err.message : String(err)})`);
      }
   }
   return outcome;
};

export const signinInboundDeps = (svc: Svc, rawBody: string, signatureHeader: string | null): SigninInboundDeps => ({
   waiting: async (psid) => {
      const { data, error } = await svc.rpc('messenger_signin_waiting', { p_psid: psid });
      if (error) throw new Error(error.message);
      const row = data as { request_id?: string; user_id?: string } | null;
      return row?.request_id && row.user_id ? { requestId: row.request_id, userId: row.user_id } : null;
   },
   signature: async () => {
      const secret = (await readMetaSecret(svc, 'META_APP_SECRET').catch(() => '')) ?? '';
      if (!secret) return 'none';
      return (await verifyMetaSignature(rawBody, signatureHeader, secret)) ? 'ok' : 'bad';
   },
   readMessage: (mid) => readPageMessage(svc, mid),
   sendLink: (who) => sendSigninLink(who, sendLinkDeps(svc))
});

// ---------------------------------------------------------------------------------------------------
// The link is opened.

/** The address a phone-only account gets so Supabase can make it a session. The same as src/lib/phoneAuth.ts. Pure. */
export const phonePlaceholderEmail = (userId: string): string => `phone_${userId.replace(/-/g, '')}@moodeng.app`;

export type SigninSession = { access_token: string; refresh_token: string };

export type OpenLinkDeps = {
   /** public.messenger_signin_open: takes the link (one use). */
   open: (tokenHash: string) => Promise<{ ok: true; requestId: string; userId: string } | { ok: false; reason: string }>;
   /** The account's email at Supabase Auth, '' when it has none, null when the account is gone. */
   accountEmail: (userId: string) => Promise<string | null>;
   /** Puts an address on the account, confirmed. */
   setEmail: (userId: string, email: string) => Promise<void>;
   /** Supabase's one-time token for that address, and the account it is for. */
   makeToken: (email: string) => Promise<{ userId: string | null; tokenHash: string | null; madeNewAccount: boolean }>;
   /** Removes an account makeToken made by mistake (an address no account had). */
   removeAccount: (userId: string) => Promise<void>;
   /** Uses the one-time token: the session. */
   exchange: (tokenHash: string) => Promise<SigninSession>;
   /** public.messenger_signin_failed */
   failed: (requestId: string, note: string) => Promise<void>;
};

export type OpenLinkResult =
   | { ok: true; session: SigninSession }
   | { ok: false; reason: 'used' | 'expired' | 'unknown' | 'off' | 'failed' };

/** Opens one sign-in link: takes it (one use), then signs that account in. Never throws. */
export const openSigninLink = async (token: unknown, deps: OpenLinkDeps): Promise<OpenLinkResult> => {
   if (!isSigninToken(token)) return { ok: false, reason: 'unknown' };
   let requestId: string | null = null;
   try {
      const opened = await deps.open(await signinTokenHash(token));
      if (!opened.ok) {
         const reason = opened.reason;
         return { ok: false, reason: reason === 'used' || reason === 'expired' || reason === 'off' ? reason : 'unknown' };
      }
      requestId = opened.requestId;
      let email = await deps.accountEmail(opened.userId);
      if (email === null) throw new Error('the account is gone');
      if (!email) {
         email = phonePlaceholderEmail(opened.userId);
         await deps.setEmail(opened.userId, email);
      }
      const made = await deps.makeToken(email);
      // The token must be for THIS account. Another id means Supabase found no account under the address and
      // made a new one: remove it, sign nobody in.
      if (made.userId !== opened.userId) {
         if (made.userId && made.madeNewAccount) await deps.removeAccount(made.userId).catch(() => undefined);
         throw new Error('the one-time token was not for this account');
      }
      if (!made.tokenHash) throw new Error('no one-time token');
      return { ok: true, session: await deps.exchange(made.tokenHash) };
   } catch (err) {
      const note = err instanceof Error ? err.message : String(err);
      console.error('[messenger-signin] open failed', note);
      if (requestId) await deps.failed(requestId, note).catch(() => undefined);
      return { ok: false, reason: 'failed' };
   }
};

export const openLinkDeps = (admin: Svc): OpenLinkDeps => ({
   open: async (tokenHash) => {
      const { data, error } = await admin.rpc('messenger_signin_open', { p_token_hash: tokenHash });
      if (error) throw new Error(error.message);
      const row = (data ?? {}) as { ok?: boolean; reason?: string; request_id?: string; user_id?: string };
      return row.ok && row.request_id && row.user_id
         ? { ok: true, requestId: row.request_id, userId: row.user_id }
         : { ok: false, reason: row.reason ?? 'unknown' };
   },
   accountEmail: async (userId) => {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      if (error || !data?.user) return null;
      return (data.user.email ?? '').trim();
   },
   setEmail: async (userId, email) => {
      const { error } = await admin.auth.admin.updateUserById(userId, { email, email_confirm: true });
      if (error) throw error;
   },
   makeToken: async (email) => {
      const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
      if (error) throw error;
      return {
         userId: data?.user?.id ?? null,
         tokenHash: data?.properties?.hashed_token ?? null,
         madeNewAccount: data?.properties?.verification_type === 'signup'
      };
   },
   removeAccount: async (userId) => {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) throw error;
   },
   exchange: async (tokenHash) => {
      // On a throwaway client: verifyOtp switches the client it runs on to the person's session, and the
      // admin client must keep acting with the service key.
      const client = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
         auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      });
      const { data, error } = await client.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash });
      if (error) throw error;
      if (!data?.session) throw new Error('no session');
      return { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
   },
   failed: async (requestId, note) => {
      await admin.rpc('messenger_signin_failed', { p_request: requestId, p_note: note });
   }
});

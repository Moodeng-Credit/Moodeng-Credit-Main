// "Hi, please send my sign-in link": the message our sign-in page prepares (src/lib/messengerSignin.ts, firstMessage). When a link
// waits for this Messenger, messengerSignin.ts sends it. Everybody else (an account with Facebook or email, or none connected here)
// got "George or Emma will reply" and waited. Now the bot says at once how they get in (George, 2027-01-02).
// Only these exact words: anything typed by hand goes on to the team as before.
import { sendMessengerMessage } from './sendpulse.ts';
import { HOUR_MIN, sayOnce, unsay } from './sayOnce.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
export type AskLanguage = 'en' | 'fil';

/** The prepared message, per language of the page. A test compares it with the page's own words. */
export const SIGNIN_ASKS: Record<AskLanguage, string> = {
   en: 'Hi, please send my sign-in link',
   fil: 'Hi, paki-send po ang sign-in link ko'
};

const plain = (text: string) =>
   text
      .toLowerCase()
      .replace(/[.!?,"']/g, '')
      .replace(/\s+/g, ' ')
      .trim();

/** The language of the page they came from, or null: not our prepared message. Pure. */
export const signinAskLanguage = (text: string | null | undefined): AskLanguage | null => {
   const said = plain(text ?? '');
   return (['en', 'fil'] as const).find((l) => plain(SIGNIN_ASKS[l]) === said) ?? null;
};

const NAMES: Record<string, string> = { facebook: 'Facebook', google: 'Google', apple: 'Apple', email: 'email', tiktok: 'TikTok' };
/** The ways in we can name to a person, Facebook first. Phone is none: we send no text codes. Pure. */
export const namedWays = (ways: readonly string[]): string[] =>
   Object.keys(NAMES)
      .filter((w) => ways.includes(w) || ways.includes(`custom:${w}`))
      .map((w) => NAMES[w]);

const SIGN_IN = 'https://moodeng.app/continue';
const LINK_PAGE = 'https://moodeng.app/auth/messenger';

/** How they get in. `ways` = of the account connected to this chat; empty = none is connected. Pure. */
export const signinAskAnswer = (language: AskLanguage, ways: readonly string[]): string => {
   const named = namedWays(ways);
   const or = language === 'fil' ? ' o ' : ' or ';
   if (named.length) {
      const how = named.join(or);
      return language === 'fil'
         ? `Hi! Hindi mo kailangan ng link. Mag-sign in gamit ang ${how}:\n${SIGN_IN}\n\nAyaw gumana? Mag-send ng screenshot dito. May taong tutulong.`
         : `Hi! You don't need a link. Sign in with ${how}:\n${SIGN_IN}\n\nDoes it not work? Send a screenshot here. A person will help.`;
   }
   // Their number is the only way in, and no ask waits any more (it waits 10 minutes).
   if (ways.includes('phone'))
      return language === 'fil'
         ? `Hi! Buksan ito at ilagay ang number mo. Pagkatapos, i-send ulit ang message na ito at darating dito ang link mo:\n${LINK_PAGE}\n\nAyaw gumana? Mag-send ng screenshot dito. May taong tutulong.`
         : `Hi! Open this and type your number. Then send us this message again, and your link comes here:\n${LINK_PAGE}\n\nDoes it not work? Send a screenshot here. A person will help.`;
   return language === 'fil'
      ? `Hi! Mag-sign in gamit ang Facebook o email, kung alin ang ginamit mo noong nag-sign up ka:\n${SIGN_IN}\n\nBago ka pa lang? Doon ka rin magsisimula. Ayaw gumana? Mag-send ng screenshot dito. May taong tutulong.`
      : `Hi! Sign in with Facebook or email, the one you used when you signed up:\n${SIGN_IN}\n\nAre you new? You can start there too. Does it not work? Send a screenshot here. A person will help.`;
};

export type SigninAskDeps = {
   look: () => Promise<{ link: boolean; ways: string[] }>;
   once: () => Promise<boolean>;
   undo: () => Promise<void>;
   send: (text: string) => Promise<boolean>;
};

/**
 * True = answered (or the link itself is the answer): no ticket, no "George or Emma will reply". False = not our prepared message,
 * asked again within the hour, or something failed: it goes on to the team as before. Never throws.
 */
export const answerSigninAsk = async (text: string | null | undefined, deps: SigninAskDeps): Promise<boolean> => {
   const language = signinAskLanguage(text);
   if (!language) return false;
   try {
      const { link, ways } = await deps.look();
      if (link) return true;
      if (!(await deps.once())) return false;
      if (await deps.send(signinAskAnswer(language, ways))) return true;
      await deps.undo();
      return false;
   } catch (err) {
      console.error('[signin ask] failed', err instanceof Error ? err.message : err);
      return false;
   }
};

const KEY = 'signin_ask';
export const handleSigninAsk = (svc: Svc, contactId: string, userId: string | null, psid: string | null, text: string | null): Promise<boolean> =>
   answerSigninAsk(text, {
      look: async () => {
         const { data, error } = await svc.rpc('messenger_signin_ways', { p_user: userId, p_psid: psid ?? contactId });
         if (error) throw new Error(error.message);
         const row = (data ?? {}) as { link?: boolean; ways?: string[] };
         return { link: row.link === true, ways: row.ways ?? [] };
      },
      once: () => sayOnce(svc, contactId, KEY, HOUR_MIN),
      undo: () => unsay(svc, contactId, KEY),
      send: async (words) => (await sendMessengerMessage(contactId, { text: words, answers: true })).ok
   });

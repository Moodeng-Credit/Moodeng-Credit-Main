// The ☰ menu and Get Started button on our own Meta app. Step 5 of moving Messenger off SendPulse.
//
// Today the buttons belong to SendPulse: a tap goes to SendPulse, whose flow calls sendpulse-messenger-verify
// (actions next_step, how_to_borrow, locale), and that code sends the answer. Once SendPulse is gone a tap
// reaches our app as a `postback`, so our app has to know which button means what, and has to register the
// buttons itself (Meta's Messenger Profile). The answers are the same code as before.
//
// Switch telegram_bot_settings.messenger_own_menu: 'off' (default; taps are left to SendPulse) | 'test' (only
// for a person whose accounts are all test accounts) | 'on'. Since our app registered these buttons (2026-12-14)
// SendPulse's log has not had one tap: they are ours alone to answer, and reach us only with messaging_postbacks
// on in BOTH of Meta's lists (the Page's and the app's own webhook fields).
//
// TRUST. A tap has no message id to read back from Meta, so it is only acted on when the post carried Meta's
// signature (META_APP_SECRET in the vault). Without the secret, nothing here runs.

import { isMetaPsid, parseMetaWebhook } from './metaInbound.ts';
import { extractMessengerCodes } from './messengerCodes.ts';
import { META_PAGE_ID } from './metaMessenger.ts';
import type { BotLocale } from './messengerSupport.ts';

export type MenuAction = 'get_started' | 'menu' | 'repay' | 'verify' | 'borrow' | 'language' | 'lang_en' | 'lang_fil';
const ACTIONS: MenuAction[] = ['get_started', 'menu', 'repay', 'verify', 'borrow', 'language', 'lang_en', 'lang_fil'];

const PREFIX = 'MDNG_MENU:';
export const menuPayload = (action: MenuAction) => `${PREFIX}${action}`;

export type OwnMenuMode = 'off' | 'test' | 'on';
export const ownMenuMode = (value: unknown): OwnMenuMode => {
   const v = String(value ?? '')
      .replace(/"/g, '')
      .trim()
      .toLowerCase();
   return v === 'test' || v === 'on' ? v : 'off';
};

// Letters and digits only, lower case: "✅ How do I verify?" → "how do i verify".
const plain = (s: string) =>
   s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();

/**
 * Which button was tapped. Our own payload first; else the button's title, so a button SendPulse registered
 * (whose payload is SendPulse's own id, and which Meta strips on the standby lane) is still understood. Pure.
 */
export const menuActionFor = (tap: { payload?: string | null; title?: string | null }): MenuAction | null => {
   const payload = tap.payload?.trim() ?? '';
   if (payload.startsWith(PREFIX)) {
      const action = payload.slice(PREFIX.length) as MenuAction;
      return ACTIONS.includes(action) ? action : null;
   }
   // SendPulse registered Get Started with this payload (read from the Page 2026-12-14).
   if (payload === 'get_started') return 'get_started';
   const title = plain(tap.title ?? '');
   if (!title) return null;
   if (/^(get started|magsimula|start)$/.test(title)) return 'get_started';
   if (/^(menu|menu help|help|main menu|back to menu)$/.test(title)) return 'menu';
   if (/\brepay\b|\bmagbayad ng loan\b/.test(title)) return 'repay';
   if (/\bverify\b|\bmag verify\b/.test(title)) return 'verify';
   if (/\bborrow\b|\bumutang\b|\bmanghiram\b/.test(title)) return 'borrow';
   if (/^english$/.test(title)) return 'lang_en';
   if (/^(filipino|tagalog)$/.test(title)) return 'lang_fil';
   if (/\blanguage\b|\bwika\b/.test(title)) return 'language';
   return null;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

/** One button tap a person made, as Meta posted it. `id` is stable across Meta's retries of the same post. */
export type MetaPostback = {
   lane: 'messaging' | 'standby';
   psid: string;
   payload: string | null;
   title: string | null;
   at: number;
   id: string;
   /** They came in through our confirm link: Get Started carries the link's code. */
   hasCode: boolean;
};

const MAX_TAPS = 20;

/** Button taps (☰ menu, Get Started, a card's button) in one webhook post. Pure. */
export const metaPostbacks = (body: unknown, now = Date.now()): MetaPostback[] => {
   const out: MetaPostback[] = [];
   const root = obj(body);
   if (root?.object !== 'page') return out;
   for (const rawEntry of Array.isArray(root.entry) ? root.entry : []) {
      const entry = obj(rawEntry);
      if (!entry || (str(entry.id) && str(entry.id) !== META_PAGE_ID)) continue;
      for (const lane of ['messaging', 'standby'] as const) {
         for (const rawEvent of Array.isArray(entry[lane]) ? (entry[lane] as unknown[]) : []) {
            const ev = obj(rawEvent);
            const postback = obj(ev?.postback);
            const psid = str(obj(ev?.sender)?.id);
            if (!ev || !postback || !isMetaPsid(psid) || psid === META_PAGE_ID) continue;
            const ts = Number(ev.timestamp);
            const at = Number.isFinite(ts) && ts > 0 ? Math.min(ts, now) : now;
            // Meta gives a postback a mid on newer API versions; else sender + its own timestamp identifies it.
            const mid = str(postback.mid);
            const id = mid && /^[A-Za-z0-9_.\-]{8,400}$/.test(mid) ? mid : `pb_${psid}_${Number.isFinite(ts) && ts > 0 ? ts : at}`;
            const ref = str(obj(postback.referral)?.ref) ?? str(obj(ev.referral)?.ref);
            out.push({ lane, psid, payload: str(postback.payload), title: str(postback.title), at, id, hasCode: extractMessengerCodes(ref ?? '').length > 0 });
            if (out.length >= MAX_TAPS) return out;
         }
      }
   }
   return out;
};

/** One time a person was here without writing: a button tap, or our link opened in a chat they already have. */
export type MetaTap = { psid: string; at: number; hasCode: boolean };

/**
 * Every tap in one webhook post, newest per person: button taps (☰ menu, Get Started, a card's button) and
 * m.me link opens (messaging_referrals). Not messages. Used for our own record of when someone was last here
 * (Meta's 24-hour rule) once SendPulse no longer keeps it. Pure.
 */
export const metaTaps = (body: unknown, now = Date.now()): MetaTap[] => {
   const byPsid = new Map<string, MetaTap>();
   const add = (psid: string, at: number, hasCode: boolean) => {
      const known = byPsid.get(psid);
      byPsid.set(psid, { psid, at: Math.max(at, known?.at ?? 0), hasCode: hasCode || Boolean(known?.hasCode) });
   };
   for (const tap of metaPostbacks(body, now)) add(tap.psid, tap.at, false);
   for (const ev of parseMetaWebhook(body, now)) if (ev.kind !== 'message') add(ev.psid, ev.at, ev.codes.length > 0);
   return [...byPsid.values()];
};

// ---------------------------------------------------------------------------------------------------
// The buttons under the menu message, in English and Filipino.
const MENU_TITLES: Record<BotLocale, { repay: string; verify: string; borrow: string; language: string }> = {
   en: { repay: '💸 Repay my loan', verify: '✅ How do I verify?', borrow: '📝 How to borrow', language: '🌐 Language' },
   fil: { repay: '💸 Magbayad ng loan', verify: '✅ Paano mag-verify?', borrow: '📝 Paano umutang', language: '🌐 Wika' }
};

/**
 * The Messenger Profile our app registers: the Get Started button and the ☰ menu. The ☰ menu is the one entry
 * the Page has today ("📋 Menu / Help", read from the Page 2026-12-14); tapping it sends the menu message
 * with its buttons. Pure.
 */
export const messengerProfileBody = () => ({
   get_started: { payload: menuPayload('get_started') },
   persistent_menu: [
      { locale: 'default', composer_input_disabled: false, call_to_actions: [{ type: 'postback', title: '📋 Menu / Help', payload: menuPayload('menu') }] }
   ]
});

const MENU_TEXT: Record<BotLocale, { welcome: (name: string | null) => string; menu: string; pickLanguage: string; languageSaved: string }> = {
   en: {
      welcome: (name) => `Hi${name ? ` ${name}` : ''}! 👋 Welcome to Moodeng Credit. What would you like to do?`,
      menu: 'What would you like to do?',
      pickLanguage: 'Which language would you like?',
      languageSaved: 'Done. I will write to you in English.'
   },
   fil: {
      welcome: (name) => `Hi${name ? ` ${name}` : ''}! 👋 Welcome sa Moodeng Credit. Ano ang gusto mong gawin?`,
      menu: 'Ano ang gusto mong gawin?',
      pickLanguage: 'Anong wika ang gusto mo?',
      languageSaved: 'Ayos. Filipino na ang gagamitin ko.'
   }
};

/** What the bot sends: text with quick replies, the row of buttons above the message box. */
export type MenuContent = { text: string; quickReplies: string[] };

/**
 * The menu: its text and three quick replies (the welcome when `greet`). Somebody who `owes` gets "Repay my loan" first
 * instead of "How do I verify?": they are past that. Pure.
 */
export const menuContent = (locale: BotLocale, greet: { name: string | null } | null = null, owes = false): MenuContent => ({
   text: greet ? MENU_TEXT[locale].welcome(greet.name) : MENU_TEXT[locale].menu,
   quickReplies: [owes ? MENU_TITLES[locale].repay : MENU_TITLES[locale].verify, MENU_TITLES[locale].borrow, MENU_TITLES[locale].language]
});

/** Under the repay answer (repayMenu.ts), for somebody with an open loan: the rest of the menu. Pure. */
export const afterRepayContent = (locale: BotLocale): MenuContent => ({
   text: locale === 'fil' ? 'May iba ka pang kailangan?' : 'Need something else?',
   quickReplies: [MENU_TITLES[locale].borrow, MENU_TITLES[locale].language]
});

const LANGUAGE_REPLIES = ['English', 'Filipino'];

/** "Which language?" with its two quick replies. Pure. */
export const languageContent = (locale: BotLocale): MenuContent => ({ text: MENU_TEXT[locale].pickLanguage, quickReplies: LANGUAGE_REPLIES });

/**
 * Which menu entry a tapped quick reply is. A quick reply comes back as a message whose text is its title,
 * so only an exact title of ours counts (other bots have quick replies too). Pure.
 */
export const quickReplyAction = (title: string | null | undefined): MenuAction | null => {
   const t = title?.trim() ?? '';
   if (!t) return null;
   for (const locale of ['en', 'fil'] as const) {
      const m = MENU_TITLES[locale];
      if (t === m.repay) return 'repay';
      if (t === m.verify) return 'verify';
      if (t === m.borrow) return 'borrow';
      if (t === m.language) return 'language';
   }
   return t === 'English' ? 'lang_en' : t === 'Filipino' ? 'lang_fil' : null;
};

export const languageSavedText = (locale: BotLocale) => MENU_TEXT[locale].languageSaved;

// ---------------------------------------------------------------------------------------------------
export type MenuRoute = { contactId: string; isTest: boolean };

export type OwnMenuDeps = {
   mode: () => Promise<OwnMenuMode>;
   /** The post's signature against the app secret: 'none' when the secret is not in the vault yet. */
   signature: () => Promise<'ok' | 'bad' | 'none'>;
   /** public.messenger_inbound_route */
   route: (psid: string) => Promise<MenuRoute | null>;
   /** True only for the one call that takes this tap (Meta retries a post it thinks we missed). */
   claim: (id: string, psid: string) => Promise<boolean>;
   /** Answers one tap. */
   answer: (action: MenuAction, tap: MetaPostback, route: MenuRoute) => Promise<void>;
};

export type OwnMenuOutcome = { mode: OwnMenuMode; taps: number; answered: number; notes: string[] };

/** Run the menu for one webhook post. Never throws for one bad tap: it is noted and the rest go on. */
export const runOwnMenu = async (body: unknown, deps: OwnMenuDeps): Promise<OwnMenuOutcome> => {
   const outcome: OwnMenuOutcome = { mode: 'off', taps: 0, answered: 0, notes: [] };
   const taps = metaPostbacks(body);
   if (!taps.length) return outcome;
   outcome.mode = await deps.mode();
   if (outcome.mode === 'off') return outcome;
   outcome.taps = taps.length;
   const signature = await deps.signature();
   if (signature !== 'ok') {
      outcome.notes.push(signature === 'bad' ? 'bad signature, ignored' : 'no app secret: taps cannot be trusted, ignored');
      return outcome;
   }
   for (const tap of taps) {
      const tag = `${tap.lane} from=${tap.psid.slice(0, 4)}…`;
      try {
         const action = menuActionFor(tap);
         if (!action) {
            outcome.notes.push(`${tag}: unknown button "${(tap.title ?? '').slice(0, 30)}"`);
            continue;
         }
         // Get Started from our confirm link: the answer about their code is the reply (metaLink.ts, or SendPulse's
         // flow while it is on the Page), so no "Welcome, what would you like to do?" next to it.
         if (action === 'get_started' && tap.hasCode) {
            outcome.notes.push(`${tag}: get_started with a link code, no welcome`);
            continue;
         }
         const route = await deps.route(tap.psid);
         if (!route || (outcome.mode === 'test' && !route.isTest)) continue;
         if (!(await deps.claim(tap.id, tap.psid))) continue;
         await deps.answer(action, tap, route);
         outcome.answered++;
         outcome.notes.push(`${tag}: ${action}`);
      } catch (err) {
         outcome.notes.push(`${tag}: failed (${err instanceof Error ? err.message : String(err)})`);
      }
   }
   return outcome;
};

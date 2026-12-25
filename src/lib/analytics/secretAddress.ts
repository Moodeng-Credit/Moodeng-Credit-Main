import type { CaptureResult } from 'posthog-js';

// Some addresses are a key: whoever has moodeng.app/proof/<token> opens that person's page with no sign-in. PostHog puts the
// address of the page on every event ($current_url, $pathname, the first and last page of the session, the page before),
// so until 2026-12-25 those keys were readable there. This takes the key out and leaves the rest: "/proof/[link]".
const GONE = '[link]';
/** A value in an address. Never cut at %40 or %3D inside it, only at the next name, which can be written as %26 too. */
const VALUE = `(?:(?!%26|%23)[^&#\\s"'<>\\\\])+`;

/** Pages whose address holds a key: proof and send links, partner sign-up, the interview, its history guide, a shared credit record, sign-in on another phone. */
const KEY_PATH = /(\/|%2F)(proof|send|partner|screen-interview|r|guide(?:\/|%2F)history|fb)(\/|%2F)(?!\[link\])[^/?#&%\s"'<>\\]+/gi;
/** Short links that lead to one of them (moodeng.app/t/…, /v/…). Only the shape of a real key: other sites use these letters too. */
const SHORT_LINK = /(moodeng\.app\/(?:t|v)\/)[A-Za-z0-9_-]{16,40}/gi;
/** Uploads: the folder of a file is the key itself (proof link, interview) or holds it (link-KEY, the send link). */
const FILE_KEY = /((?:proof-requests|pre-screenings)(?:\/|%2F)|(?:^|\/|%2F)link-)[0-9a-f]{20,64}(?![0-9a-z])/gi;
/** The one-time code that links their Messenger: /fb/CODE, and inside the m.me link. */
const MESSENGER_CODE = /MDNG-[A-Z0-9]{4,12}(?![A-Z0-9])/gi;
/** A company's private page: moodeng.app/company#SECRET (agency/link.ts). */
const COMPANY_LINK = /((?:\/|%2F)company(?:\/|%2F)?(?:\?[^#\s"'<>\\]*)?(?:#|%23))(?!\[link\])[^&\s"'<>\\]+/gi;
/** ?token_hash=… and the like, on any page. */
const KEY_PARAM = new RegExp(
   `([?&#]|%3F|%26|%23)(token|token_hash|access_token|refresh_token|provider_token|provider_refresh_token|id_token|tgAuthResult|hash|ps|fbcode)(=|%3D)(?!\\[link\\])${VALUE}`,
   'gi'
);
/** Someone's email or phone number: the sign-in page's links with ?email=, old links to /auth/verify-code. */
const CONTACT_PARAM = new RegExp(`([?&#]|%3F|%26|%23)(email|phone|whatsapp)(=|%3D)(?!\\[contact\\])${VALUE}`, 'gi');
/** Short names that are a key on these pages only: ?code= is an invite code elsewhere. */
const PAGE_WITH_KEYS = /\/(?:auth\/[a-z/-]+|reset-password|unsubscribe|sms-test)\?[^\s"'<>\\]+/gi;
const PAGE_PARAM = /([?&](?:code|state|t)=)(?!\[link\])[^&#]+/gi;

/** The text with every key taken out of the addresses in it. Pure. */
export const withoutKeys = (text: string): string =>
   text
      .replace(KEY_PATH, `$1$2$3${GONE}`)
      .replace(SHORT_LINK, `$1${GONE}`)
      .replace(FILE_KEY, `$1${GONE}`)
      .replace(COMPANY_LINK, `$1${GONE}`)
      .replace(MESSENGER_CODE, GONE)
      .replace(KEY_PARAM, `$1$2$3${GONE}`)
      .replace(PAGE_WITH_KEYS, (address) => address.replace(PAGE_PARAM, `$1${GONE}`));

/** The same, and without the emails and phone numbers in them. Pure. */
export const withoutKeysOrContacts = (text: string): string => withoutKeys(text).replace(CONTACT_PARAM, '$1$2$3[contact]');

/** This address is a key: whoever has it opens someone's page or account. */
export const holdsKey = (address: string): boolean => withoutKeys(address) !== address;
/** A key, or someone's email or phone number. */
export const holdsKeyOrContact = (address: string): boolean => withoutKeysOrContacts(address) !== address;

/** Every text in it, however deep, and the names too (heatmaps use the address as the name). Pure. */
const clean = (value: unknown): unknown => {
   if (typeof value === 'string') return withoutKeysOrContacts(value);
   if (Array.isArray(value)) return value.map(clean);
   if (value && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null))
      return Object.fromEntries(Object.entries(value).map(([name, inner]) => [withoutKeysOrContacts(name), clean(inner)]));
   return value;
};

/**
 * PostHog `before_send`: no event leaves with a key, or an email or phone number, in an address. A recording's own frames
 * ($snapshot_data) are left alone, they are big and packed: they are cleaned while they are made, by the masks in main.tsx
 * (replayMasking.ts): request and page addresses, bodies, what is typed, and the links in the page.
 */
export const hideSecretAddresses = (event: CaptureResult | null): CaptureResult | null => {
   if (!event) return event;
   const { $snapshot_data: frames, ...properties } = event.properties ?? {};
   return {
      ...event,
      properties: { ...(clean(properties) as typeof properties), ...(frames === undefined ? {} : { $snapshot_data: frames }) },
      ...(event.$set ? { $set: clean(event.$set) as typeof event.$set } : {}),
      ...(event.$set_once ? { $set_once: clean(event.$set_once) as typeof event.$set_once } : {})
   };
};

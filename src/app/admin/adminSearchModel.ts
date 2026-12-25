// Matching for the admin panel's global search bar — pure so it's unit-testable.
// Searches the admin pages (nav tabs), the loaded user directory and the loan-request board.

export interface SearchablePage {
   id: string;
   label: string;
   group: string;
   /** What the tab is for, in plain words (adminSearchHints.ts). */
   hint?: string;
}

export interface SearchableUser {
   id: string;
   username: string;
   email: string | null;
   /** Real name. Facebook sign-ups have a placeholder username (user-xxxxxx), so these are how you find them. */
   display_name?: string | null;
   facebook_name?: string | null;
   wallet_address: string | null;
   user_role: string;
   account_status: string;
   phone?: string | null;
   /** When their video call is or was: they have a call sheet to open. */
   video_call_starts_at?: string | null;
   /** Their empty second accounts, left out of the list (emptyTwins.ts): searching for one finds this person. */
   hiddenAccounts?: Array<{ username: string | null; find: string[] }>;
}

export interface SearchableRequest {
   id: string;
   tracking_id: string;
   loan_amount: number;
   reason: string;
   borrower: { username: string } | null;
   borrower_user_id?: string | null;
   borrower_wallet: string | null;
   /** 'ID' = Indonesia-track request: titled with 🇮🇩 and found by "indonesia". */
   market?: 'ID' | null;
}

export type PersonResult = Extract<AdminSearchResult, { kind: 'user' }>;

export type AdminSearchResult =
   | { kind: 'page'; id: string; title: string; detail: string }
   // hasCall / hasRequest: there is a call sheet / a loan request to link to on the row.
   | { kind: 'user'; id: string; title: string; detail: string; hasCall?: boolean; hasRequest?: boolean }
   | { kind: 'request'; id: string; title: string; detail: string }
   // A tab DeepSeek picked for a plain-words question, with its one-line reason.
   | { kind: 'ai'; id: string; title: string; detail: string };

const LIMITS = { page: 5, user: 8, request: 5 };

const shortWallet = (wallet: string) => `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;

/** Lower case, without accents: "Niño" and "nino" are the same. */
export const fold = (text: string) =>
   text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

/** Only digits, with the spaces and signs people put in a phone number. */
export const isNumberQuery = (query: string) => /\d/.test(query) && /^[\d\s+().-]+$/.test(query.trim());

/** A phone number without its country code or leading 0: +63 917…, 0917… and 917… are the same number. */
export const phoneKey = (raw: string) =>
   raw
      .replace(/\D/g, '')
      .replace(/^(00)?63(?=9)/, '')
      .replace(/^0+/, '');

const MIN_PHONE_DIGITS = 3;

/** Does the typed number sit in this phone number? Also tried as typed: "6391" can be the middle of a number. */
export function phoneMatches(typed: string, phone: string | null | undefined): boolean {
   if (!phone) return false;
   const stored = phoneKey(phone);
   return [phoneKey(typed), typed.replace(/\D/g, '')].some((digits) => digits.length >= MIN_PHONE_DIGITS && stored.includes(digits));
}

/** What was typed, cut into the pieces that must each match. A phone number with spaces in it is one piece. */
export const queryWords = (query: string): string[] => {
   const text = fold(query).trim().replace(/^@/, '');
   return isNumberQuery(text) ? [text] : text.split(/[\s,]+/).filter(Boolean);
};

export interface PersonFields {
   texts: Array<string | null | undefined>;
   phones?: Array<string | null | undefined>;
}

/** Every typed word is somewhere in the person, in any order. */
export function matchesPerson(query: string, { texts, phones = [] }: PersonFields): boolean {
   const words = queryWords(query);
   const fields = texts.filter((t): t is string => Boolean(t)).map(fold);
   return (
      words.length > 0 &&
      words.every((word) => fields.some((f) => f.includes(word)) || (isNumberQuery(word) && phones.some((p) => phoneMatches(word, p))))
   );
}

export interface MatchReasons {
   idName?: string | null;
   facebookName?: string | null;
   phone?: string | null;
   email?: string | null;
   wallet?: string | null;
   job?: string | null;
   places?: Array<string | null | undefined>;
}

/** Why this person came up, in a few words. Null when the name on the row already shows it. */
export function whyMatched(query: string, names: Array<string | null | undefined>, from: MatchReasons): string | null {
   if (matchesPerson(query, { texts: names })) return null;
   const withText = (text: string | null | undefined) => Boolean(text) && matchesPerson(query, { texts: [...names, text] });
   if (withText(from.idName)) return `name on ID: ${from.idName}`;
   if (withText(from.facebookName)) return `Facebook name: ${from.facebookName}`;
   if (from.phone && matchesPerson(query, { texts: names, phones: [from.phone] }))
      return `phone ends ${from.phone.replace(/\D/g, '').slice(-4)}`;
   if (withText(from.email)) return `email ${from.email}`;
   if (withText(from.wallet)) return `wallet ${shortWallet(from.wallet ?? '')}`;
   if (withText(from.job)) return `job: ${from.job}`;
   const place = from.places?.find(withText);
   return place ? `lives in ${place}` : null;
}

// Lower is better: exact match, then prefix, then substring anywhere. -1 = no match.
function score(query: string, fields: Array<string | null | undefined>): number {
   let best = -1;
   for (const raw of fields) {
      if (!raw) continue;
      const field = raw.toLowerCase();
      const rank = field === query ? 0 : field.startsWith(query) ? 1 : field.includes(query) ? 2 : -1;
      if (rank !== -1 && (best === -1 || rank < best)) best = rank;
   }
   return best;
}

const STOP_WORDS = new Set([
   'the',
   'and',
   'for',
   'who',
   'whos',
   'what',
   'where',
   'how',
   'can',
   'see',
   'show',
   'find',
   'this',
   'that',
   'with',
   'from',
   'want',
   'need',
   'page',
   'tab'
]);

// Words worth matching in a plain-words query: 3+ letters, not filler. "who's late this week" → late, week.
export const meaningfulWords = (query: string) =>
   query
      .toLowerCase()
      .replace(/['’]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));

// A person: the whole phrase ranks as above, then every word in any order (3). A phone number ranks as a substring.
function personScore(query: string, person: PersonFields): number {
   const phrase = score(
      fold(query),
      person.texts.map((t) => t && fold(t))
   );
   if (phrase !== -1) return phrase;
   if (!matchesPerson(query, person)) return -1;
   return isNumberQuery(query) ? 2 : 3;
}

// Pages also match on their hint, ranked after any name match: the whole query inside the hint (3),
// else the share of meaningful query words that start a word in the hint (between 3 and 4).
function pageScore(query: string, page: SearchablePage): number {
   const byName = score(query, [page.label, page.group, page.id]);
   if (byName !== -1 || !page.hint) return byName;
   const hint = page.hint.toLowerCase();
   if (hint.includes(query)) return 3;
   const words = meaningfulWords(query);
   if (words.length === 0) return -1;
   const hintWords = hint.split(/[^a-z0-9]+/);
   const hits = words.filter((word) => hintWords.some((h) => h.startsWith(word))).length;
   // One word has to hit; longer questions need at least half their words to hit.
   if (hits === 0 || (words.length > 2 && hits * 2 < words.length)) return -1;
   return 4 - hits / words.length;
}

function ranked<T>(items: T[], query: string, fields: (item: T) => Array<string | null | undefined>, limit: number): T[] {
   return rankedBy(items, (item) => score(query, fields(item)), limit);
}

function rankedBy<T>(items: T[], rankOf: (item: T) => number, limit: number): T[] {
   return items
      .map((item, index) => ({ item, index, rank: rankOf(item) }))
      .filter((entry) => entry.rank !== -1)
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .slice(0, limit)
      .map((entry) => entry.item);
}

const ownFields = (u: SearchableUser) => [u.username, u.display_name, u.facebook_name, u.email, u.wallet_address, u.id];

const ownPerson = (u: SearchableUser): PersonFields => ({ texts: ownFields(u), phones: [u.phone] });
const withHidden = (u: SearchableUser, hidden: Array<{ find: string[] }> = u.hiddenAccounts ?? []): PersonFields => ({
   texts: [...ownFields(u), ...hidden.flatMap((h) => h.find)],
   phones: [u.phone]
});

/** The row of a person this page has loaded. Without a query it only says who they are. */
export function userResult(u: SearchableUser, query: string, requests: SearchableRequest[]): PersonResult {
   const name = u.display_name?.trim() || u.facebook_name?.trim() || null;
   // Found only through the empty account: say why this person came up.
   const via =
      query && personScore(query, ownPerson(u)) === -1
         ? u.hiddenAccounts?.find((h) => personScore(query, withHidden(u, [h])) !== -1)
         : undefined;
   const why = query
      ? whyMatched(query, [name, u.username], { facebookName: u.facebook_name, phone: u.phone, email: u.email, wallet: u.wallet_address })
      : null;
   return {
      kind: 'user',
      id: u.id,
      title: name ?? u.username,
      // The reason comes first: the row cuts off what does not fit.
      detail: [
         via ? `also has the empty account ${via.username ?? 'without a name'}` : why,
         name ? u.username : null,
         u.user_role === 'unset' ? 'no role' : u.user_role,
         why?.startsWith('email ') ? null : u.email,
         u.wallet_address && !why?.startsWith('wallet ') ? shortWallet(u.wallet_address) : null,
         u.account_status !== 'active' ? u.account_status : null
      ]
         .filter(Boolean)
         .join(' · '),
      hasCall: Boolean(u.video_call_starts_at) || undefined,
      hasRequest: requests.some((r) => r.borrower_user_id === u.id) || undefined
   };
}

export function searchAdmin(
   rawQuery: string,
   sources: { pages: SearchablePage[]; users: SearchableUser[]; requests: SearchableRequest[] }
): AdminSearchResult[] {
   const query = rawQuery.trim().toLowerCase().replace(/^@/, '');
   if (!query) return [];

   const pages = rankedBy(sources.pages, (p) => pageScore(query, p), LIMITS.page).map<AdminSearchResult>((p) => ({
      kind: 'page',
      id: p.id,
      title: p.label,
      detail: p.group
   }));

   const users = rankedBy(sources.users, (u) => personScore(query, withHidden(u)), LIMITS.user).map((u) =>
      userResult(u, query, sources.requests)
   );

   const requests = ranked(
      sources.requests,
      query,
      (r) => [r.borrower?.username, r.tracking_id, r.borrower_wallet, r.reason, r.id, r.market === 'ID' ? 'indonesia' : null],
      LIMITS.request
   ).map<AdminSearchResult>((r) => ({
      kind: 'request',
      id: r.id,
      title: `${r.market === 'ID' ? '🇮🇩 ' : ''}${r.borrower?.username ?? 'Unknown borrower'} · $${Number(r.loan_amount ?? 0).toLocaleString()}`,
      detail: r.reason || r.tracking_id
   }));

   return [...pages, ...users, ...requests];
}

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
   /** Their empty second accounts, left out of the list (emptyTwins.ts): searching for one finds this person. */
   hiddenAccounts?: Array<{ username: string | null; find: string[] }>;
}

export interface SearchableRequest {
   id: string;
   tracking_id: string;
   loan_amount: number;
   reason: string;
   borrower: { username: string } | null;
   borrower_wallet: string | null;
   /** 'ID' = Indonesia-track request: titled with 🇮🇩 and found by "indonesia". */
   market?: 'ID' | null;
}

export type AdminSearchResult =
   | { kind: 'page'; id: string; title: string; detail: string }
   | { kind: 'user'; id: string; title: string; detail: string }
   | { kind: 'request'; id: string; title: string; detail: string }
   // A tab DeepSeek picked for a plain-words question, with its one-line reason.
   | { kind: 'ai'; id: string; title: string; detail: string };

const LIMITS = { page: 5, user: 8, request: 5 };

const shortWallet = (wallet: string) => `${wallet.slice(0, 6)}…${wallet.slice(-4)}`;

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

   const users = ranked(
      sources.users,
      query,
      (u) => [...ownFields(u), ...(u.hiddenAccounts ?? []).flatMap((h) => h.find)],
      LIMITS.user
   ).map<AdminSearchResult>((u) => {
      const name = u.display_name?.trim() || u.facebook_name?.trim() || null;
      // Found only through the empty account: say why this person came up.
      const via = score(query, ownFields(u)) === -1 ? u.hiddenAccounts?.find((h) => score(query, h.find) !== -1) : undefined;
      return {
         kind: 'user',
         id: u.id,
         title: name ?? u.username,
         // The reason comes first: the row cuts off what does not fit.
         detail: [
            via ? `also has the empty account ${via.username ?? 'without a name'}` : null,
            name ? u.username : null,
            u.user_role === 'unset' ? 'no role' : u.user_role,
            u.email,
            u.wallet_address ? shortWallet(u.wallet_address) : null
         ]
            .concat(u.account_status !== 'active' ? [u.account_status] : [])
            .filter(Boolean)
            .join(' · ')
      };
   });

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

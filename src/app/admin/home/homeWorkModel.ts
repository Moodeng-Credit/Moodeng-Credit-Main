import type { AdminDecision } from '@/app/admin/AdminShell';

// Admin → Home, the worklist: real things that need George or Emma, each opening the exact place to deal with it.
// Pure rules only (order, wording, counts). The chips across the top, the sidebar badge and Home all count with
// homeChipCounts, so they can never show different numbers. The reads are in homeData.ts.

export interface HomeWorkItem {
   id: string;
   /** The person's name, or the thing itself. */
   title: string;
   /** "$20 request", "Payslip", "Call at 3:00 pm". */
   detail?: string;
   userId?: string | null;
   /** When it started waiting, ISO. */
   waitingSince?: string | null;
   /** Nobody is held up by it: under the others, however long it waits. */
   later?: boolean;
   /** One yes finishes it: above the others, however short it waits. */
   first?: boolean;
   /** The exact place to deal with it. */
   href: string;
}

export interface HomeWorkGroup {
   key: string;
   /** "Loan requests to decide". */
   title: string;
   items: HomeWorkItem[];
   /** All of them, when `items` is only the first few. Only what came in this week: the rest is in `older`. */
   total: number;
   /** Still undecided, but it came in more than a week ago (splitByAge in freshRequest.ts): one line, never in a count. */
   older?: HomeWorkItem[];
   /** All of the older ones (papers, where `older` is people). Left out = none. */
   olderTotal?: number;
   seeAllHref: string;
   state: 'ready' | 'loading' | 'failed';
   /** How pressing: money and time-critical first. 'plain' = when there is a minute: one quiet line, never counted. */
   tone?: 'now' | 'soon' | 'plain';
   /** One or two words for the chip at the top; the title when left out. */
   short?: string;
   /** Set for later today (a call at 3 pm): shown, but nobody is waiting yet, so it is not counted. */
   planned?: boolean;
   /** Reads it again, for "Try again" when it failed. No button when left out. */
   retry?: () => void;
}

/** Rows shown before "See all". */
export const FIRST_ITEMS = 3;

// Money and people held up right now first, then today's calls, then papers and bills. Unknown groups go by their tone.
const ORDER = [
   'requests',
   'calls',
   'calls-today',
   'notes',
   'late',
   'pre-screening',
   'income-docs',
   'proof-requests',
   'bills',
   'services',
   'interest-refunds'
];
const TONE_RANK = { now: 0, soon: 1, plain: 2 } as const;
const toneOf = (group: HomeWorkGroup) => group.tone ?? 'soon';
const placeOf = (group: HomeWorkGroup) => {
   const place = ORDER.indexOf(group.key);
   return place < 0 ? ORDER.length : place;
};

/** What one yes finishes (`first`) on top, then longest waiting first, with what holds nobody up (`later`) under it. Items without a time keep their order, after the others. Pure. */
export function oldestFirst(items: readonly HomeWorkItem[]): HomeWorkItem[] {
   const at = (item: HomeWorkItem) => {
      const ms = Date.parse(item.waitingSince ?? '');
      return Number.isNaN(ms) ? Number.MAX_SAFE_INTEGER : ms;
   };
   return [...items].sort(
      (a, b) => Number(b.first ?? false) - Number(a.first ?? false) || Number(a.later ?? false) - Number(b.later ?? false) || at(a) - at(b)
   );
}

/** Every group in one list, most pressing first. A group given twice (same key) counts once: the later one wins. Pure. */
export function orderGroups(groups: readonly HomeWorkGroup[]): HomeWorkGroup[] {
   const byKey = new Map(groups.map((group) => [group.key, group]));
   return [...byKey.values()]
      .map((group) => ({ ...group, items: oldestFirst(group.items), ...(group.older ? { older: oldestFirst(group.older) } : {}) }))
      .sort((a, b) => TONE_RANK[toneOf(a)] - TONE_RANK[toneOf(b)] || placeOf(a) - placeOf(b));
}

export const isQuiet = (group: HomeWorkGroup) => toneOf(group) === 'plain';

/** The rows to show, and whether "See all" is needed. Pure. */
export function firstItems(group: HomeWorkGroup, max = FIRST_ITEMS): { shown: HomeWorkItem[]; seeAll: number | null } {
   const shown = group.items.slice(0, max);
   return { shown, seeAll: group.total > shown.length ? group.total : null };
}

/** "waiting 20 min" / "waiting 5 hours" / "waiting 3 days". Empty when unknown or still ahead. Pure. */
export function waitingWords(since: string | null | undefined, now: number = Date.now()): string {
   const at = Date.parse(since ?? '');
   if (Number.isNaN(at) || at > now) return '';
   const minutes = Math.floor((now - at) / 60_000);
   if (minutes < 1) return 'just came in';
   if (minutes < 60) return `waiting ${minutes} min`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `waiting ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
   const days = Math.floor(hours / 24);
   return `waiting ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** The groups' own titles, for one person. */
const ONE_TITLE: Record<string, string> = {
   requests: 'Loan request to decide',
   calls: 'Call to decide',
   notes: 'Note for today',
   'pre-screening': 'Pre-screening to decide',
   'income-docs': 'Income paper to decide',
   'proof-requests': 'Proof sent in, to check',
   'interest-refunds': 'Interest refund to send'
};

/** One word for a group, after "also here with:". */
const ALSO: Record<string, string> = {
   requests: 'a loan request',
   calls: 'a call',
   notes: 'a note',
   late: 'a late loan',
   'pre-screening': 'a pre-screening',
   'income-docs': 'an income paper',
   'proof-requests': 'a proof'
};

/** A first and last name, to compare: "@username" and one-word names say too little. */
const fullName = (title: string) => {
   const name = title.trim().toLowerCase().replace(/\s+/g, ' ');
   return name.includes(' ') && !name.startsWith('@') ? name : null;
};

/**
 * Says on each line what else of the same person waits on this list (one look at them can settle it all), and when
 * another account here has the same name. Pure.
 */
export function withAlso(groups: readonly HomeWorkGroup[]): HomeWorkGroup[] {
   const where = new Map<string, Set<string>>();
   const accounts = new Map<string, Set<string>>();
   const counted = (group: HomeWorkGroup) => group.key in ALSO && !isQuiet(group) && !group.planned;
   for (const group of groups.filter(counted))
      for (const { userId, title } of group.items) {
         if (!userId) continue;
         where.set(userId, (where.get(userId) ?? new Set<string>()).add(group.key));
         const name = fullName(title);
         if (name) accounts.set(name, (accounts.get(name) ?? new Set<string>()).add(userId));
      }
   return groups.map((group) => {
      if (!counted(group)) return group;
      const items = group.items.map((item) => {
         const others = [...(where.get(item.userId ?? '') ?? [])].filter((key) => key !== group.key).map((key) => ALSO[key]);
         const twin = item.userId && (accounts.get(fullName(item.title) ?? '')?.size ?? 0) > 1;
         if (!others.length && !twin) return item;
         const more = [
            others.length ? `also here with: ${others.join(', ')}` : null,
            twin ? 'another account here has the same name' : null
         ];
         return { ...item, detail: [item.detail, ...more].filter(Boolean).join(' · ') };
      });
      return { ...group, items };
   });
}

export interface PersonWork {
   key: string;
   title: string;
   detail?: string;
   waiting: string;
   href: string;
}

/** What waits for the team about one person, most pressing first, older than a week too: on their own page it is not old news. Pure. */
export const waitingFor = (groups: readonly HomeWorkGroup[], userId: string, now: number = Date.now()): PersonWork[] =>
   orderGroups(groups)
      .filter((group) => !isQuiet(group) && !group.planned)
      .flatMap((group) => {
         const item = [...group.items, ...(group.older ?? [])].find((entry) => entry.userId === userId);
         if (!item) return [];
         return {
            key: group.key,
            title: ONE_TITLE[group.key] ?? group.title,
            detail: item.detail,
            waiting: waitingWords(item.waitingSince, now),
            href: item.href
         };
      });

export type WorkStatus = 'loading' | 'empty' | 'quiet-only' | 'work' | 'unsure';

/**
 * What Home may say. "Nothing needs you" is only true when every group was read and is empty; with a failed read and
 * nothing else to show it is 'unsure', never empty. Pure.
 */
export function workStatus(groups: readonly HomeWorkGroup[]): WorkStatus {
   if (groups.some((group) => group.total > 0 && !isQuiet(group))) return 'work';
   if (!groups.length || groups.some((group) => group.state === 'loading')) return 'loading';
   if (groups.some((group) => group.state === 'failed')) return 'unsure';
   return groups.some((group) => group.total > 0 || group.olderTotal) ? 'quiet-only' : 'empty';
}

export interface OlderWork {
   key: string;
   /** "Pre-screenings", "Income papers". */
   label: string;
   total: number;
   items: HomeWorkItem[];
   href: string;
}

/** What came in more than a week ago and nobody decided yet, by kind, in the same order as the rest. Pure. */
export const olderWork = (groups: readonly HomeWorkGroup[]): OlderWork[] =>
   orderGroups(groups)
      .filter((group) => (group.olderTotal ?? 0) > 0)
      .map((group) => ({
         key: group.key,
         label: group.short ?? group.title,
         total: group.olderTotal ?? 0,
         items: group.older ?? [],
         href: group.seeAllHref
      }));

export interface HomeChipCounts {
   /** Ready for AdminShell's `decisions`. */
   chips: AdminDecision[];
   /** Everything waiting now: the number on Home in the sidebar. */
   badge: number;
   /** False while a group is still loading or could not be read: then an empty list does not mean "all clear". */
   ready: boolean;
}

const tabOf = (href: string) => href.match(/^\/admin\/([^/?#]+)/)?.[1] ?? 'home';

/** The numbers for the chips and the badge: real work only (no quiet lines, nothing that is only planned). Pure. */
export function homeChipCounts(groups: readonly HomeWorkGroup[]): HomeChipCounts {
   const counted = orderGroups(groups).filter((group) => !isQuiet(group) && !group.planned);
   const chips = counted
      .filter((group) => group.total > 0)
      .map((group) => ({
         id: group.key,
         count: group.total,
         label: group.short ?? group.title,
         tab: tabOf(group.seeAllHref),
         href: group.seeAllHref,
         tone: group.tone === 'now' ? ('warn' as const) : ('info' as const)
      }));
   return {
      chips,
      badge: chips.reduce((sum, chip) => sum + chip.count, 0),
      ready: counted.length > 0 && counted.every((group) => group.state === 'ready')
   };
}

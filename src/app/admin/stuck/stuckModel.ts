// Admin → Stuck people (George, 2026-12-25: "every time someone is stuck we dont really know they are stuck and stuck
// on what"). Everyone who is not finished and not closed: the step they stopped at, what stops them, whose move it is
// and since when. Facts: public.admin_stuck_people. This file is pure: it only reads those facts.
import { holdWords } from '@/app/admin/loanRequestHold';
import { bkk, howLong, money } from '@/app/admin/requestPipeline';

import {
   isPathKey,
   PATH_KEYS,
   type PathFacts,
   type PathKey,
   personPath,
   type PersonPath
} from '../../../../supabase/functions/_shared/personPath';
import { type Gaps, type OpenItem, openItems, pathWithItems } from '../../../../supabase/functions/_shared/stuckItems';
import { LIST_DAYS, looksLikeNo, onList, quietAtBottom, warningsOf } from '../../../../supabase/functions/_shared/stuckList';

export { personPath };
export type { OpenItem, PathFacts, PathKey, PersonPath };

const HOUR = 3600 * 1000;

export type StuckReach = Partial<Record<'push' | 'messenger' | 'messenger_open' | 'whatsapp' | 'viber' | 'telegram' | 'email', boolean>>;

/** One person, as public.admin_stuck_people returns them. Keys we do not know yet are shown as they come. */
export type StuckFacts = {
   user_id: string;
   username: string | null;
   name: string | null;
   joined_at?: string | null;
   market?: string | null;
   stage: string;
   since: string | null;
   whose: string;
   blocker?: string | null;
   detail?: Record<string, unknown> | null;
   reach?: StuckReach | null;
   last_seen_at?: string | null;
   last_told_at?: string | null;
   last_told_via?: string | null;
   /** One sentence for the team, written in the database so the Telegram post says the same words. Never re-worded here. */
   team_line?: string | null;
   /** What is missing from them, what waits for us and what nobody asked for yet; and what their Messenger chat says. Also written in the database. */
   missing?: string | null;
   /** The same as data: the buttons (stuckItems.ts). null = the step says it all, or an older database. */
   gaps?: Gaps | null;
   chat?: string | null;
   /** Before the interview is sent: when we checked in with them since the last thing they did. */
   check_in_at?: string | null;
   request?: { amount?: number | string | null; hold?: string | null } | null;
   /** The facts behind their dots, when the list brought them along (public.admin_stuck_page). */
   path?: PathFacts | null;
   /** A group with its evidence, never a number. Only on who stopped lately or waits for our yes or no. */
   risk?: { group?: string | null; label?: string | null; evidence?: string[] | null } | null;
};
/** Only where somebody stands: whose move it is, since when, and the sentence. */
export type Standing = Pick<StuckFacts, 'stage' | 'whose' | 'since' | 'detail' | 'team_line'>;

/**
 * Where a person can stop, in the order a person moves. `active` and `closed` are not stuck; the list leaves them out.
 * The words are the ones the team already reads on the other pages: New applicants ("Only signed up", "Started, not
 * finished", "Being checked", "Waiting for your yes or no", "We asked them"), Waiting to book, and Requests
 * ("Waiting for the call", "Papers missing", "Our check", "On the board").
 */
export const STAGES: ReadonlyArray<{ key: string; words: string }> = [
   { key: 'signup', words: 'Only signed up' },
   { key: 'contact', words: 'Not connected yet' },
   { key: 'interview_start', words: 'Interview not started' },
   { key: 'interview_open', words: 'Started, not finished' },
   { key: 'grading', words: 'Being checked' },
   { key: 'decision', words: 'Waiting for your yes or no' },
   { key: 'asked', words: 'We asked them' },
   { key: 'book_call', words: 'Waiting to book' },
   { key: 'call', words: 'Waiting for the call' },
   { key: 'form', words: 'Can borrow, no request' },
   { key: 'papers', words: 'Papers missing' },
   { key: 'team_check', words: 'Our check' },
   { key: 'board', words: 'On the board' },
   { key: 'active', words: 'Nothing to do' },
   { key: 'closed', words: 'Closed' }
];
const STAGE_WORDS = new Map(STAGES.map((s) => [s.key, s.words]));

/** A key nobody gave words yet: shown as it is, only easier to read. */
const plainKey = (key: string) => key.replace(/_/g, ' ').trim();

// These say what is going on by themselves, whatever the step.
const STEP_WORDS_BY_BLOCKER: Record<string, string> = {
   answer_not_read: 'Answered, nobody has looked',
   paper_reading: 'Our AI is reading their papers',
   paper_cannot_get: 'They can’t get a paper',
   wrong_paper: 'They sent another paper',
   call_slot_released: 'Waiting to book'
};
// One step can be two different things to do: what stops them says which.
const STAGE_BLOCKER_WORDS: Record<string, string> = {
   'grading:ai_grade_failed': 'Our check failed',
   'call:call_not_booked': 'Waiting to book',
   'call:call_missed': 'Missed the call',
   'call:call_no_outcome': 'Call time passed',
   'call:call_done_no_decision': 'Call done, your yes or no',
   'form:request_expired': 'Request expired'
};

/** "Started, not finished". A stage this page does not know shows its key. Pure. */
export const stageWords = (stage: string | null | undefined, blocker?: string | null): string =>
   STEP_WORDS_BY_BLOCKER[blocker ?? ''] ??
   (!stage ? 'Not known' : (STAGE_BLOCKER_WORDS[`${stage}:${blocker ?? ''}`] ?? STAGE_WORDS.get(stage) ?? plainKey(stage)));

// What stops them, in a few words: only used when the database sent no sentence. Unknown ones show their key.
// The list is the one at the top of migration 20261225219000_stuck_people.sql.
const BLOCKER_WORDS: Record<string, string> = {
   first_questions: 'First questions not finished',
   no_contact: 'Messenger not connected',
   not_started: 'Never opened the interview',
   nothing_answered: 'Opened the interview, answered nothing',
   videos_left: 'Stopped at a video',
   questions_left: 'Stopped at a question',
   papers_left: 'Stopped at a photo or a paper',
   not_sent: 'Everything answered, not sent',
   ai_not_graded: 'Our AI has not graded it',
   ai_grade_failed: 'Our AI could not grade it',
   team_decision: 'Nobody decided yet',
   answer_not_read: 'They answered, nobody has looked',
   ai_question_open: 'Our AI asked, no answer yet',
   team_question_open: 'We asked, no answer yet',
   wrong_paper: 'They sent another paper than we asked for',
   call_not_booked: 'No call booked',
   call_booked: 'Call is booked',
   call_slot_released: 'Their call time was given up, no new one booked',
   call_missed: 'Missed the call',
   call_no_outcome: 'Nobody marked how the call went',
   call_done_no_decision: 'Call done, not decided',
   form_not_opened: 'Loan form never opened',
   request_expired: 'Their request expired',
   form_no_amount: 'No amount typed in the loan form',
   paper_missing: 'A paper is missing',
   paper_question_open: 'Our question about a paper is not answered',
   locked_pdf: 'Their PDF is locked',
   paper_team_check: 'A paper waits for our check',
   paper_reading: 'Our AI is reading what they sent',
   paper_cannot_get: 'They told us they cannot get the paper',
   not_funded: 'Waiting for money'
};
export const blockerWords = (blocker: string | null | undefined): string => (blocker ? (BLOCKER_WORDS[blocker] ?? plainKey(blocker)) : '');

/** The lists of the page. Anything that is not ours, theirs or our system's is only in "All". */
export type ListKey = 'us' | 'them' | 'system' | 'other';
export const LISTS: ReadonlyArray<{ key: ListKey; title: string; hint: string }> = [
   { key: 'us', title: 'Needs you', hint: 'Somebody on the team has to do something.' },
   { key: 'them', title: 'Waiting on them', hint: 'They have to do the next thing.' },
   { key: 'system', title: 'Our system', hint: 'Our own software has to finish. Longer than a few minutes means it is stuck.' },
   { key: 'other', title: 'Nobody’s move', hint: 'Nothing to do right now, for example a call that is booked.' }
];
const listOf = (whose: string | null | undefined): ListKey => (whose === 'us' || whose === 'them' || whose === 'system' ? whose : 'other');

/** "Dec 23", Bangkok. */
const bkkDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
const isDate = (iso: string | null | undefined): iso is string => Boolean(iso) && !Number.isNaN(new Date(iso as string).getTime());

const VIA_WORDS: Record<string, string> = {
   messenger: 'Messenger',
   push: 'Push',
   email: 'Email',
   sms: 'SMS',
   text: 'text message',
   whatsapp: 'WhatsApp',
   viber: 'Viber',
   telegram: 'Telegram',
   app: 'the app',
   call: 'a call'
};

/** "push+messenger" → "Push and Messenger". */
const viaWords = (via: string) =>
   via
      .split(/[+,]/)
      .map((v) => v.trim())
      .filter(Boolean)
      .map((v) => VIA_WORDS[v.toLowerCase()] ?? plainKey(v))
      .join(' and ');

// No day = this list has no reminder on record. It does not see every message (the "You're approved" one, for example),
// so the page never says that they were not told.
const NOT_ON_RECORD = 'No reminder on record';

/** "Told Dec 23 by Messenger", "No reminder on record". Pure. */
export function toldWords(at: string | null | undefined, via: string | null | undefined): string {
   if (!isDate(at)) return NOT_ON_RECORD;
   return `Told ${bkkDay(at)}${via ? ` by ${viaWords(via)}` : ''}`;
}

/** The opened row: "Dec 23, 10:05 AM by Messenger" (Bangkok), "No reminder on record". Pure. */
export function toldFull(at: string | null | undefined, via: string | null | undefined): string {
   if (!isDate(at)) return NOT_ON_RECORD;
   return `${bkk(at)}${via ? ` by ${viaWords(via)}` : ''}`;
}

/** "Seen 3 days ago", "Not seen". Pure. */
export function seenWords(at: string | null | undefined, now: number): string {
   if (!isDate(at)) return 'Not seen';
   return `Seen ${howLong(at, now)} ago`;
}

export type ReachView = {
   /** "Messenger (closed), Push", "Email only", "No way to reach them". */
   words: string;
   /** warn = we cannot reach them at all. */
   tone: 'plain' | 'warn';
   ways: string[];
   /** What "closed" means, when Messenger is closed. */
   note: string;
};
const CLOSED_NOTE = 'Messenger is closed: they have not written to us in the last 24 hours, so we cannot message them freely there.';

/**
 * How we can reach them. Messenger is "open" only for 24 hours after they last wrote; "closed" = connected, but we
 * cannot message them freely right now. Pure.
 */
export function reachView(reach: StuckReach | null | undefined): ReachView {
   if (!reach) return { words: 'Not known', tone: 'plain', ways: [], note: '' };
   const ways = [
      reach.messenger ? `Messenger (${reach.messenger_open ? 'open' : 'closed'})` : null,
      reach.push ? 'Push' : null,
      reach.whatsapp ? 'WhatsApp' : null,
      reach.viber ? 'Viber' : null,
      reach.telegram ? 'Telegram' : null,
      reach.email ? 'Email' : null
   ].filter((w): w is string => Boolean(w));
   const note = reach.messenger && !reach.messenger_open ? CLOSED_NOTE : '';
   if (!ways.length) return { words: 'No way to reach them', tone: 'warn', ways, note };
   if (ways.length === 1 && reach.email) return { words: 'Email only', tone: 'plain', ways, note };
   return { words: ways.join(', '), tone: 'plain', ways, note };
}

export type StuckFact = { word: string; evidence: string };

// The only facts this page prints, by name. `detail` also carries free text our AI wrote about a person, sometimes about
// their health (flags, holds), and row ids: anything not named here is never shown. The sentence says the rest.
const PAPER_FACTS: Record<string, string> = {
   missing: 'Missing papers',
   cannot_get: 'They say they cannot get',
   waiting_on_us: 'Waiting for our check'
};
const DAY_FACTS: Record<string, string> = {
   call_at: 'Call time',
   sent_at: 'Request sent',
   form_opened_at: 'Loan form opened',
   asked_at: 'We asked them',
   answered_at: 'They answered',
   last_answer_at: 'Last answer',
   tried_at: 'Tried to remind them, nothing reached them'
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]|$)/;

/**
 * The facts behind the sentence, one row each: a word and the evidence ("Missing papers: Electric bill, Payslip").
 * Paper names and days only; a value of another kind is left out. Pure.
 */
export function detailFacts(detail: Record<string, unknown> | null | undefined): StuckFact[] {
   if (!detail || typeof detail !== 'object') return [];
   const out: StuckFact[] = [];
   for (const [key, word] of Object.entries(PAPER_FACTS)) {
      const names = Array.isArray(detail[key])
         ? (detail[key] as unknown[]).filter((n): n is string => typeof n === 'string' && Boolean(n.trim()))
         : [];
      if (names.length) out.push({ word, evidence: names.join(', ') });
   }
   for (const [key, word] of Object.entries(DAY_FACTS)) {
      const at = detail[key];
      if (typeof at === 'string' && ISO_DATE.test(at) && isDate(at)) out.push({ word, evidence: `${bkk(at)} Bangkok` });
   }
   return out;
}

export type StuckRow = {
   userId: string;
   /** Their display name, else "@username". */
   name: string;
   username: string | null;
   stage: string;
   stageWords: string;
   list: ListKey;
   /** The team's sentence as it came from the database; a few words from the blocker or the stage only when it is empty. */
   line: string;
   /** false = `line` is our fallback, not the database's sentence. */
   lineGiven: boolean;
   /** Under the sentence: what is missing (only when it did not come as data), and what their Messenger chat says. */
   gaps: string[];
   /** Everything open for them, one button each: theirs first, then ours, then what comes later. */
   items: OpenItem[];
   blocker: string | null;
   /** They signed up outside the interview path: the pages about interviews do not have them. */
   oldPath: boolean;
   /** null = not known, or the day we have is not the day this wait began. */
   since: string | null;
   /** "3 days"; '' when we do not know since when. */
   waiting: string;
   /** Our side has let it sit: over 3 days on the team, over an hour in our own software. Never said of their side. */
   late: boolean;
   /** When they joined; null when the list does not say. */
   joined: string | null;
   seen: string;
   /** "Dec 24, 6:20 PM" (Bangkok); '' when never seen. */
   seenAt: string;
   told: string;
   /** For the opened row: the day and the time. */
   toldAt: string;
   reach: ReachView;
   /** "$15" when they have a loan request. */
   amount: string | null;
   /** "$15, Waiting for papers": the request and why it is held, when it is. */
   requestWords: string | null;
   /** The Requests page has them: a request of any age, or a loan form touched in the last 7 days. */
   hasRequest: boolean;
   risk: { label: string; evidence: string[] } | null;
   facts: StuckFact[];
   /** Their line of dots. null = not loaded, or the database did not send it. */
   path: PersonPath | null;
   /** Their dots are still on their way: nothing here may be read as "nothing is missing" or "nobody told them". */
   wait: boolean;
   /** The last update the team sent them with the button. */
   update: UpdateSeen | null;
};

export type UpdateSeen = {
   /** "Update sent 3 h ago by Rosa", "Update sent 3 h ago, it reached nobody". */
   words: string;
   /** Under 12 hours old, and it reached them: the server sends no second one yet. */
   fresh: boolean;
};
/** Never two within this many hours (public.person_update_claim). */
export const UPDATE_HOURS = 12;
/** What the team told them last, with the button. Pure. */
export function updateSeen(update: PathFacts['update'], now: number): UpdateSeen | null {
   if (!update || !isDate(update.at)) return null;
   const reached = (update.ways ?? []).length > 0;
   const ago = `Update sent ${howLong(update.at, now)} ago`;
   return {
      words: reached ? `${ago}${update.by ? ` by ${update.by}` : ''}` : `${ago}, it reached nobody`,
      fresh: reached && now - new Date(update.at).getTime() < UPDATE_HOURS * HOUR
   };
}

const LATE_AFTER: Record<ListKey, number> = { us: 72 * HOUR, system: HOUR, them: Infinity, other: Infinity };

/** The Requests page keeps a loan form that was never sent for this many days (listRequestPipeline). */
const FORM_DAYS = 7;

/** What is missing, then what their chat says: only the ones the database sent. With buttons it is not said twice. Pure. */
export const gapLines = (f: Pick<StuckFacts, 'missing' | 'chat'>, buttons = false): string[] =>
   [buttons && f.missing?.trim() !== 'No paper is missing.' ? null : f.missing, f.chat]
      .map((t) => (typeof t === 'string' ? t.trim() : ''))
      .filter(Boolean);

/** One person's row. `wait` = their dots are still on their way. Pure. */
export function stuckRow(f: StuckFacts, now: number, path?: PathFacts | null, wait = false): StuckRow {
   const given = typeof f.team_line === 'string' ? f.team_line.trim() : '';
   const list = listOf(f.whose);
   const risk = f.risk && (f.risk.label || f.risk.group) ? f.risk : null;
   // A loan form that was never sent has its amount in the facts.
   const draft = !f.request && isDate(f.detail?.form_opened_at as string | null | undefined);
   const amount = f.request?.amount ?? (draft ? (f.detail?.amount as number | string | null | undefined) : null);
   const amountWords = amount === null || amount === undefined || amount === '' ? null : money(amount);
   // For a paper our AI is reading the list sends the day of the request, not the minute the reading began.
   const since = isDate(f.since) && f.blocker !== 'paper_reading' ? f.since : null;
   const hold = f.request?.hold ? holdWords(f.request.hold)?.badge : null;
   const line = path ? personPath(path, now) : null;
   // A sentence without the data behind it: the sentence stays, the dots alone would count something else. The same while the
   // dots are on their way: "2 things missing" could become 3.
   const items = wait || (f.missing && !f.gaps) ? [] : openItems(f.gaps, line);
   return {
      userId: f.user_id,
      name: f.name?.trim() || (f.username ? `@${f.username}` : 'No name'),
      username: f.username ?? null,
      stage: f.stage || 'not_known',
      stageWords: stageWords(f.stage, f.blocker),
      list,
      line: given || blockerWords(f.blocker) || stageWords(f.stage, f.blocker),
      lineGiven: Boolean(given),
      gaps: gapLines(f, items.length > 0),
      items,
      blocker: f.blocker ?? null,
      oldPath: f.detail?.old_path === true,
      since,
      waiting: since ? howLong(since, now) : '',
      late: Boolean(since) && now - new Date(since ?? 0).getTime() > LATE_AFTER[list],
      joined: isDate(f.joined_at) ? f.joined_at : null,
      seen: seenWords(f.last_seen_at, now),
      seenAt: isDate(f.last_seen_at) ? bkk(f.last_seen_at) : '',
      told: toldWords(f.last_told_at, f.last_told_via),
      toldAt: toldFull(f.last_told_at, f.last_told_via),
      reach: reachView(f.reach),
      amount: amountWords,
      requestWords: f.request
         ? [amountWords, hold].filter(Boolean).join(', ') || 'Sent'
         : draft
           ? [amountWords, 'not sent'].filter(Boolean).join(', ')
           : null,
      hasRequest: Boolean(f.request) || (draft && isDate(f.since) && now - new Date(f.since).getTime() < FORM_DAYS * 24 * HOUR),
      risk: risk
         ? {
              label: (risk.label || plainKey(risk.group ?? '')).trim(),
              evidence: (Array.isArray(risk.evidence) ? risk.evidence : []).filter((e) => typeof e === 'string' && e.trim())
           }
         : null,
      facts: detailFacts(f.detail),
      path: line && f.gaps ? pathWithItems(line, items) : line,
      wait,
      update: updateSeen(path?.update, now)
   };
}

export type RowLink = { label: string; to: string };

/**
 * Where the team already works on this step: this page only shows who is stuck, the yes, the no and the asking stay
 * on the pages that have them. The person page is always first. Pure.
 */
export function rowLinks(r: Pick<StuckRow, 'userId' | 'stage' | 'hasRequest' | 'blocker' | 'oldPath'>): RowLink[] {
   const out: RowLink[] = [{ label: 'Open profile', to: `/admin/user/${r.userId}` }];
   // Already decided on, so not a new applicant any more: the answer waits under "To review".
   if (r.blocker === 'answer_not_read') return [...out, { label: 'Open Proof requests', to: '/admin/proof-requests' }];
   if (r.hasRequest) out.push({ label: 'Open their request', to: `/admin/requests?person=${r.userId}` });
   if (r.blocker === 'paper_cannot_get') return out;
   if (r.stage === 'decision') out.push({ label: 'Open in New applicants', to: '/admin/new-applicants?view=sort' });
   if (r.stage === 'grading' || r.stage === 'decision' || r.stage === 'asked')
      out.push({ label: 'Open Pre-screening', to: '/admin/pre-screening' });
   if (r.stage === 'book_call' && !r.oldPath) out.push({ label: 'Open Waiting to book', to: '/admin/calls?view=waiting' });
   // Calls lists the last 30 days; their own sheet opens for an older call too.
   if (r.stage === 'call') out.push({ label: 'Open call sheet', to: `/admin/calls?sheet=${r.userId}` });
   return out;
}

// Who is on the list: the last 7 days and everyone who waits for our yes or no, without the ones who look like a no. The 09:10 Telegram post uses the same rule.
export { LIST_DAYS, onList };

/** The ones who stopped most lately first; the ones with no date last. */
const newestFirst = (a: StuckRow, b: StuckRow) =>
   (b.since ? new Date(b.since).getTime() : -Infinity) - (a.since ? new Date(a.since).getTime() : -Infinity) ||
   a.name.localeCompare(b.name);

/** The facts of the dots, by user id (public.admin_people_paths). */
export type Paths = Readonly<Record<string, PathFacts>>;
const NOBODY: ReadonlySet<string> = new Set();

/** Everyone who stopped in the last 7 days or waits for our yes or no, does not look like a no and is not quiet at the bottom, the newest first. `waiting` = whose dots are still on their way: it never changes who is here. Pure. */
export function stuckRows(facts: readonly StuckFacts[], now: number, paths: Paths = {}, waiting = NOBODY): StuckRow[] {
   return facts
      .filter((f) => !looksLikeNo(f) && !quietAtBottom(f, now))
      .map((f) => stuckRow(f, now, paths[f.user_id], waiting.has(f.user_id)))
      .filter((r) => onList(r, now))
      .sort(newestFirst);
}

export type QuietRow = { userId: string; name: string; line: string };
/** Off the ranking: we checked in, no answer for over a day (quietAtBottom). They come back with the next thing they do. Asked last first. Pure. */
export function quietRows(facts: readonly StuckFacts[], now: number): QuietRow[] {
   return facts
      .filter((f) => !looksLikeNo(f) && quietAtBottom(f, now))
      .map((f) => ({ at: f.check_in_at as string, row: stuckRow(f, now) }))
      .filter(({ row }) => onList(row, now))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.row.name.localeCompare(b.row.name))
      .map(({ at, row }) => ({ userId: row.userId, name: row.name, line: `${row.stageWords}, we asked ${howLong(at, now)} ago` }));
}

export type LeftOut = { userId: string; name: string; why: string };
/** The ones who look like a no, named apart so nobody is lost: they still need a person's no. Newest first. Pure. */
export function leftOutRows(facts: readonly StuckFacts[], now: number): LeftOut[] {
   const why = new Map(facts.filter(looksLikeNo).map((f) => [f.user_id, warningsOf(f).join(', ')]));
   return facts
      .filter((f) => why.has(f.user_id))
      .map((f) => stuckRow(f, now))
      .filter((r) => onList(r, now))
      .sort(newestFirst)
      .map((r) => ({ userId: r.userId, name: r.name, why: why.get(r.userId) ?? '' }));
}

/** Joined in the last `days` days. Someone with no join date is kept: we cannot say they are old. Pure. */
export const joinedWithin = (r: StuckRow, days: number, now: number) => !r.joined || now - new Date(r.joined).getTime() <= days * 24 * HOUR;

export type TabKey = 'us' | 'them' | 'system' | 'all';
export const TABS: ReadonlyArray<{ key: TabKey; label: string }> = [
   { key: 'all', label: 'All' },
   { key: 'us', label: 'Needs you' },
   { key: 'them', label: 'Waiting on them' },
   { key: 'system', label: 'Our system' }
];
export const inTab = (tab: TabKey, r: StuckRow) => tab === 'all' || r.list === tab;

/** How many people each tab has. Pure. */
export function tabCounts(rows: readonly StuckRow[]): Record<TabKey, number> {
   const out: Record<TabKey, number> = { us: 0, them: 0, system: 0, all: rows.length };
   for (const r of rows) if (r.list !== 'other') out[r.list] += 1;
   return out;
}

/** By name or username, any letters case. Pure. */
export function matchesSearch(r: StuckRow, search: string): boolean {
   const q = search.trim().toLowerCase().replace(/^@/, '');
   if (!q) return true;
   return r.name.toLowerCase().includes(q) || (r.username ?? '').toLowerCase().includes(q);
}

// ── The ranking (George, 2026-12-27: how far they came "will be part of the ranking") ──

export type SortKey = 'close' | 'longest' | 'newest';
export const SORTS: ReadonlyArray<{ key: SortKey; label: string; hint: string }> = [
   { key: 'close', label: 'Closest to a loan', hint: 'Fewest dots left first. The same number of dots: who waits longest.' },
   { key: 'longest', label: 'Waiting longest', hint: 'Who has stood on the same dot the longest first.' },
   { key: 'newest', label: 'Newest', hint: 'Who stopped most lately first.' }
];
const longestFirst = (a: StuckRow, b: StuckRow) =>
   (a.since ? new Date(a.since).getTime() : Infinity) - (b.since ? new Date(b.since).getTime() : Infinity) || a.name.localeCompare(b.name);
const ORDERS: Record<SortKey, (a: StuckRow, b: StuckRow) => number> = {
   // Without their dots nobody can say how far they are: after the ones we know.
   close: (a, b) => (a.path?.left ?? 99) - (b.path?.left ?? 99) || longestFirst(a, b),
   longest: longestFirst,
   newest: newestFirst
};
/** The order there can be now. Closest to a loan needs everybody's dots: from some of them it would be wrong, so until then who waits longest. Pure. */
export const sortNow = (sort: SortKey, everyDot: boolean): SortKey => (sort === 'close' && !everyDot ? 'longest' : sort);
export const ranked = (rows: readonly StuckRow[], sort: SortKey): StuckRow[] => [...rows].sort(ORDERS[sort]);

/** Where someone stands who is on no dot we know. */
export type StepKey = PathKey | 'other';
export const isStep = (key: string | null | undefined): key is StepKey => key === 'other' || isPathKey(key);
const stepOf = (r: StuckRow): StepKey => r.path?.here ?? 'other';

/** How many of these people stand on each dot. null = their dots are not here, so nothing can be counted. Pure. */
export function stepCounts(rows: readonly StuckRow[]): Record<StepKey, number> | null {
   if (rows.length && !rows.some((r) => r.path)) return null;
   const out = Object.fromEntries([...PATH_KEYS, 'other'].map((k) => [k, 0])) as Record<StepKey, number>;
   for (const r of rows) out[stepOf(r)] += 1;
   return out;
}

export type StuckGroup = { key: ListKey; title: string; hint: string; rows: StuckRow[] };

export type StuckPick = {
   tab: TabKey;
   /** Only people who stand on this dot. */
   step?: StepKey | null;
   sort?: SortKey;
   search?: string;
   /** Only people who joined in the last so many days (needs `now`). */
   joinedDays?: number | null;
   now?: number;
};

/**
 * What the page shows: the tab's people who match the search, the join date and the picked dot, in their lists (ours
 * first), ranked. `steps` counts those people before a dot is picked, so a dot's number is what a tap on it shows. Pure.
 */
export function stuckView(
   rows: readonly StuckRow[],
   pick: StuckPick
): { groups: StuckGroup[]; steps: Record<StepKey, number> | null; step: StepKey | null; shown: number } {
   const inScope = rows.filter(
      (r) =>
         inTab(pick.tab, r) &&
         matchesSearch(r, pick.search ?? '') &&
         (!pick.joinedDays || joinedWithin(r, pick.joinedDays, pick.now ?? Date.now()))
   );
   const steps = stepCounts(inScope);
   // A dot picked on another tab that nobody here stands on: show everyone, not an empty page.
   const step = pick.step && steps?.[pick.step] ? pick.step : null;
   const shown = ranked(step ? inScope.filter((r) => stepOf(r) === step) : inScope, pick.sort ?? 'close');
   const groups = LISTS.map((l) => ({ ...l, rows: shown.filter((r) => r.list === l.key) })).filter((g) => g.rows.length > 0);
   return { groups, steps, step, shown: shown.length };
}

/** The person page's line: "Interview not finished · <the team's sentence> · 3 days". null = they are not stuck. Pure. */
export function whereNow(facts: readonly StuckFacts[], userId: string, now: number): { row: StuckRow; words: string } | null {
   const f = facts.find((x) => x.user_id === userId);
   if (!f) return null;
   const row = stuckRow(f, now);
   // The sentence most often says how long by itself: the days are not said twice.
   const saidHowLong = /\b\d+ (min|hours?|h|days?|months?)\b/.test(row.line);
   const parts = [row.stageWords, row.line === row.stageWords ? '' : row.line, saidHowLong ? '' : row.waiting].filter(Boolean);
   return { row, words: parts.join(' · ') };
}

/**
 * The database does not have this function yet: the function itself is not there. Something else missing inside it is a
 * real fault and must not read as "not switched on". Pure.
 */
const isMissing =
   (fn: string) =>
   (error: unknown): boolean => {
      const e = (error ?? {}) as { code?: string; message?: string };
      const words = e.message ?? '';
      return (
         e.code === 'PGRST202' || (words.includes(fn) && (e.code === '42883' || /could not find the function|does not exist/i.test(words)))
      );
   };
export const isListMissing = isMissing('admin_stuck_people');
/** The list with the dots in it is not there yet: the list and the dots come apart. */
export const isPageMissing = isMissing('admin_stuck_page');
/** Nor the one that also keeps its answer for the next look. */
export const isNowMissing = isMissing('admin_stuck_now');

/** The dots' own function is not there yet: the list stays, without dots. */
export const isPathsMissing = isMissing('admin_people_paths');
/** The two for a few people are not there yet: the whole list has the same answers. */
export const isStandingMissing = isMissing('admin_people_standing');
export const isPersonMissing = isMissing('admin_stuck_person');

/** How old the list on the screen is, while the new one is on its way. */
export const savedWords = (savedAt: number, now: number): string =>
   now - savedAt < 60_000 ? 'From a moment ago' : `From ${howLong(new Date(savedAt).toISOString(), now)} ago`;

// ── One checklist per person (public.admin_person_checklist) ──────────────────────────────────────────────────────────
// George, 2026-12-25: who can get a loan and what is missing was spread over many lines. The database works out one answer
// and one line each for ID, job, pay, money history, betting, other loans and bills; the Telegram card says the same.

export type ChecklistState = 'done' | 'missing' | 'checking' | 'person' | 'seen' | 'later' | 'none';
export type ChecklistAnswer = 'ready' | 'them' | 'us' | 'system' | 'no' | 'active';
export type Checklist = {
   answer: ChecklistAnswer;
   /** The database's one sentence: where they stand. */
   line: string;
   lines: Array<{ key: string; label: string; state: ChecklistState; text: string; warn?: string[] }>;
   /** Where betting was found, the largest first. Not there = the database does not say. */
   betting?: BetFind[];
   /** Who said yes or no, and to what. null = nobody yet; not there = the database does not say. */
   decided?: Decided | null;
};
export type BetFind = { src: string; at: string | null; php: number | null; open: boolean; names: string[] };
export type Decided = { what: 'call' | 'loan' | 'no'; by: string | null; at: string | null };

const ANSWERS: Record<ChecklistAnswer, string> = {
   ready: 'Ready',
   them: 'Waiting on them',
   us: 'Needs you',
   system: 'Being checked',
   no: '',
   active: ''
};
/** "Ready", "Needs you"…, the words of the Stuck people list. Empty for closed accounts and people with nothing to do. Pure. */
export const checklistAnswer = (c: Checklist | null): string => (c ? ANSWERS[c.answer] : '');

const CHECKLIST_STATES: readonly string[] = ['done', 'missing', 'checking', 'person', 'seen', 'later', 'none'];

const str = (x: unknown): string | null => (typeof x === 'string' && x ? x : null);
const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((n): n is string => typeof n === 'string' && Boolean(n)) : []);

/** The server's answer. An answer or a state this page does not know is dropped, never guessed. Pure. */
export function parseChecklist(raw: unknown): Checklist | null {
   const c = (raw ?? null) as { answer?: unknown; line?: unknown; lines?: unknown; betting?: unknown; decided?: unknown } | null;
   if (!c || typeof c.answer !== 'string' || !(c.answer in ANSWERS)) return null;
   const lines = (Array.isArray(c.lines) ? c.lines : []).flatMap((l: unknown): Checklist['lines'] => {
      const { key, label, state, text, warn } = (l ?? {}) as Record<string, unknown>;
      if (typeof key !== 'string' || typeof label !== 'string' || !label || !CHECKLIST_STATES.includes(state as string)) return [];
      return [
         { key, label, state: state as ChecklistState, text: str(text) ?? '', ...(Array.isArray(warn) ? { warn: strings(warn) } : {}) }
      ];
   });
   const out: Checklist = { answer: c.answer as ChecklistAnswer, line: str(c.line) ?? '', lines };
   if (Array.isArray(c.betting))
      out.betting = c.betting.map((b: unknown): BetFind => {
         const { src, at, php, open, names } = (b ?? {}) as Record<string, unknown>;
         return { src: str(src) ?? '', at: str(at), php: typeof php === 'number' ? php : null, open: open === true, names: strings(names) };
      });
   if (c.decided === null) out.decided = null;
   else if (c.decided) {
      const { what, by, at } = c.decided as Record<string, unknown>;
      if (what === 'call' || what === 'loan' || what === 'no') out.decided = { what, by: str(by), at: str(at) };
   }
   return out;
}

/** The function is not there yet: the page stays as it was. Something else missing inside it is a real fault. Pure. */
export const isChecklistMissing = isMissing('admin_person_checklist');

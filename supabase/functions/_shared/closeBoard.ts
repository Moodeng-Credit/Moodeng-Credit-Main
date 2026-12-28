// The cards of "Who is close to a loan" (closePeople.ts), worked out from what the database already knows: the Stuck
// people list, the line of dots and the message their own Home card would give. No new rule about anybody is made here, and
// nothing is decided or sent. Pure: closeWork.ts reads the database and calls this.
import type { ClosePerson, Doer, Lane } from './closePeople.ts';
import { type PathFacts, type PathKey, personPath } from './personPath.ts';
import { looksLikeNo, onList, quietAtBottom, waitsForYesNo } from './stuckList.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** One person of public.admin_stuck_people, as far as the cards need them. */
export type StuckPerson = {
   user_id: string;
   username?: string | null;
   name?: string | null;
   stage: string;
   since: string | null;
   joined_at?: string | null;
   whose: string;
   blocker?: string | null;
   detail?: Record<string, unknown> | null;
   reach?: Record<string, unknown> | null;
   last_told_at?: string | null;
   /** Before the interview is sent: when we checked in with them since the last thing they did. */
   check_in_at?: string | null;
   request?: { amount?: number | string | null; hold?: string | null } | null;
   team_line?: string | null;
   missing?: string | null;
   chat?: string | null;
   risk?: { label?: string | null; evidence?: string[] | null } | null;
};
export type Follow = {
   user_id: string;
   started_by_name: string | null;
   started_at: string;
   sent: number;
   max_sends: number;
   next_at: string | null;
   ended_at: string | null;
   end_reason: string | null;
};
export type Message = NonNullable<ClosePerson['message']>;
/** Midnight yesterday in Bangkok: "new" = signed up yesterday or today. Pure. */
export const newFrom = (now: number): number => Math.floor((now + 7 * HOUR) / DAY) * DAY - 31 * HOUR;
/** What only the cards need to know about a person. */
export type Extra = { job?: string | null; purpose?: string | null; amount?: number | string | null; auto?: AutoFacts | null; chat?: { problem: string; waits: boolean } | null };
/** How far our own reminders are for this person (public.close_people_extra). Read in closeAuto.ts. */
export type AutoFacts = {
   connected_at?: string | null;
   start_nudges?: number | null;
   start_nudged_at?: string | null;
   good_at?: string | null;
   book_nudges?: number | null;
   book_nudged_at?: string | null;
   guard_remove_at?: string | null;
};
/** Something our own software sends or does by itself, and when. */
export type Auto = { line: string; at: string | null };

/** Steps after the interview: these people are really on their way to a loan. */
const PAST = ['grading', 'decision', 'asked', 'book_call', 'call', 'form', 'papers', 'team_check', 'board'];
/** Longer than this without a move, and they are quiet: below the others, unless it is our move. */
const QUIET_MS = 5 * DAY;
const RANK: Record<Lane, number> = { now: 0, new: 1, soon: 2, later: 3 };
/** How many big cards fit in one look. */
export const TOP = 6;

/** What each dot is called when it is still to do. */
const TODO: Partial<Record<PathKey, string>> = {
   signup: 'first questions',
   messenger: 'Messenger',
   interview: 'interview',
   payslip: 'payslip',
   history: 'GCash or bank history',
   bills: 'bill',
   call: 'video call',
   id: 'ID check',
   request: 'loan request'
};
const NEWS: Partial<Record<PathKey, string>> = {
   signup: 'Finished the first questions',
   messenger: 'Connected Messenger',
   interview: 'Sent the interview',
   payslip: 'Payslip is in',
   history: 'GCash or bank history is in',
   bills: 'Bill is in',
   yes: 'Got our yes',
   call: 'Did the video call',
   id: 'Passed the ID check',
   request: 'Sent the loan request'
};

/** What is left for THEM, the next one first. What waits for us or is being read is not theirs. Pure. */
export function leftForThem(f: PathFacts, now: number): string[] {
   const { dots, here } = personPath(f, now);
   const theirs = dots.filter((d) => TODO[d.key] && (d.state === 'missing' || d.state === 'later'));
   const next = theirs.filter((d) => d.key === here);
   return [...next, ...theirs.filter((d) => d.key !== here)].map((d) => TODO[d.key] as string);
}

/** "Only the payslip is left", "The payslip and the video call are left", "Next: the interview, then 4 more". Pure. */
export function leftLine(left: readonly string[]): string {
   const the = (name: string) => (name === 'Messenger' || name === 'first questions' ? name : `the ${name}`);
   const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
   if (!left.length) return 'They have done everything';
   if (left.length === 1) return `Only ${the(left[0])} ${left[0].endsWith('questions') ? 'are' : 'is'} left`;
   if (left.length === 2) return `${cap(the(left[0]))} and ${the(left[1])} are left`;
   return `Next: ${the(left[0])}, then ${left.length - 1} more`;
}

/** "4 days", "3 h". Pure. */
export function longAgo(since: string | null | undefined, now: number): string {
   const at = since ? Date.parse(since) : NaN;
   if (!Number.isFinite(at)) return '';
   const h = Math.max(0, Math.floor((now - at) / HOUR));
   if (h < 1) return 'less than 1 h';
   if (h < 48) return `${h} h`;
   return `${Math.floor(h / 24)} days`;
}

/** Where one of us does the next thing. The same pages as the links on Stuck people. Pure. */
export function todoOf(p: Pick<StuckPerson, 'user_id' | 'stage' | 'blocker'>): { label: string; to: string } {
   const page = `/admin/user/${p.user_id}`;
   switch (p.blocker) {
      case 'answer_not_read':
         return { label: 'Read their answer', to: '/admin/proof-requests' };
      case 'call_no_outcome':
         return { label: 'Say how the call went', to: `/admin/calls?sheet=${p.user_id}` };
      case 'call_done_no_decision':
         return { label: 'Say yes or no', to: `/admin/calls?sheet=${p.user_id}` };
      case 'paper_cannot_get':
         return { label: 'Help with a paper', to: page };
      case 'paper_team_check':
         return { label: 'Look at the paper', to: `/admin/requests?person=${p.user_id}` };
   }
   if (p.stage === 'decision') return { label: 'Say yes or no', to: page };
   if (p.stage === 'team_check' || p.stage === 'papers') return { label: 'Check the request', to: `/admin/requests?person=${p.user_id}` };
   if (p.stage === 'board') return { label: 'Fund the loan', to: `/admin/requests?person=${p.user_id}` };
   return { label: 'Open their page', to: page };
}

const TODO_LINE: Record<string, string> = {
   answer_not_read: 'sent an answer. Nobody has read it yet.',
   call_no_outcome: 'had a call. Nobody said how it went.',
   call_done_no_decision: 'did the call. Your yes or no is next.',
   paper_cannot_get: 'says they can’t get a paper. Tell them what to do.',
   paper_team_check: 'sent a paper. One of you has to look at it.'
};
const todoLine = (first: string, p: StuckPerson): string =>
   `${first} ${
      TODO_LINE[p.blocker ?? ''] ??
      (p.stage === 'decision'
         ? 'is waiting for your yes or no.'
         : p.stage === 'board'
           ? 'is on the board. Somebody has to fund it.'
           : p.stage === 'team_check'
             ? 'sent a request. It waits for your check.'
             : 'waits for one of you.')
   }`;

/** Why the AI stopped following up, for a person of the team. */
const ENDED: Record<string, (first: string) => string> = {
   no_answer: (first) => `${first} did not answer the AI. Call them, or let them go.`,
   wrote_back: (first) => `${first} wrote back and needs a person. Read it.`,
   no_way: (first) => `The AI can’t reach ${first} any more. Call them, or write by hand.`
};

export const nameOf = (p: StuckPerson) => p.name?.trim() || (p.username ? `@${p.username}` : 'No name');
export const firstOf = (name: string) => (name.startsWith('@') ? name : (name.split(/\s+/)[0] ?? name));
const PURPOSE: Record<string, string> = { bills: 'bills', food: 'food', school: 'school', stock: 'their shop', transport: 'transport' };
/** "$15 for school". Health is never named on the card. Pure. */
export function wantsWords(amount: number | string | null | undefined, purpose: string | null | undefined): string | null {
   const n = Number(amount);
   const what = PURPOSE[purpose ?? ''];
   if (!Number.isFinite(n) || n <= 0) return what ? `For ${what}` : null;
   return `$${Number.isInteger(n) ? n : n.toFixed(2)}${what ? ` for ${what}` : ''}`;
}
/** Their job in their own words, short enough for a card. Pure. */
export function jobWords(raw: string | null | undefined): string | null {
   const job = (raw ?? '').replace(/\s+/g, ' ').trim().replace(/[.,;]+$/, '');
   if (job.length < 3 || /\d{5,}|@|https?:/i.test(job)) return null;
   const short = job.length > 34 ? `${job.slice(0, 32).replace(/\s+\S*$/, '')}…` : job;
   return short.charAt(0).toUpperCase() + short.slice(1);
}

export type CardInput = {
   person: StuckPerson;
   path: PathFacts;
   extra?: Extra;
   follow?: Follow | null;
   message?: Message | null;
   auto?: Auto | null;
   /** Our automatic messages stopped: 'paused' = they did not answer, 'lost' = no way of ours reaches them. */
   stopped?: 'paused' | 'lost' | null;
   /** The dots they had finished at the last 6-hour look. null = they were not on it. */
   before?: readonly string[] | null;
};
/** Kept with the look, never shown on the card: the finished dots (what moved since), and what our AI is told when asked. */
export type SavedPerson = ClosePerson & { doneKeys: string[]; facts: string[] };
/** The database's own sentences about them. Pure. */
export const factsOf = (p: StuckPerson, path: PathFacts, now: number): string[] => [
   ...[p.team_line, p.missing, p.chat, p.risk?.label ? `Risk group: ${p.risk.label}${p.risk.evidence?.length ? ` (${p.risk.evidence.join('; ')})` : ''}` : null].flatMap(
      (t) => (typeof t === 'string' && t.trim() ? [t.trim()] : [])
   ),
   `Steps: ${personPath(path, now)
      .dots.filter((d) => d.state !== 'none')
      .map((d) => `${d.name} = ${d.state === 'person' ? 'waits for our team' : d.state === 'checking' ? 'being checked' : d.state === 'later' ? 'not yet' : d.state}${d.words ? ` (${d.words})` : ''}`)
      .join('; ')}`
];

/** One card, without its place. Pure. */
export function closeCard(i: CardInput, now: number): Omit<SavedPerson, 'lane'> {
   const { person: p, follow } = i;
   const path = personPath(i.path, now);
   const name = nameOf(p);
   const first = firstOf(name);
   const left = leftForThem(i.path, now);
   const doneKeys = path.dots.filter((d) => d.state === 'done').map((d) => d.key);
   const fresh = i.before ? doneKeys.filter((k) => !i.before?.includes(k)) : [];
   const running = follow && !follow.ended_at ? follow : null;
   const ended = follow?.ended_at && now - Date.parse(follow.ended_at) < 7 * DAY ? ENDED[follow.end_reason ?? ''] : undefined;
   const asked = i.extra?.chat?.waits === true && i.extra.chat.problem !== 'no_loan';
   const noLoan = i.extra?.chat?.problem === 'no_loan';
   const reach = !noLoan && !!i.message && i.message.ways.length > 0;

   let doer: Doer;
   let line: string;
   let at: string | null = null;
   if (p.whose === 'us') {
      doer = 'you';
      line = todoLine(first, p);
   } else if (asked) {
      doer = 'you';
      line = `${first} wrote on Messenger. Nobody answered yet.`;
   } else if (noLoan) {
      doer = 'them';
      line = `${first} said they do not want the loan any more.`;
   } else if (running) {
      doer = 'ai';
      at = running.next_at;
      line = running.sent >= running.max_sends ? `The AI is waiting for ${first} to answer.` : `The AI writes to ${first} until this is done.`;
   } else if (i.auto) {
      doer = 'ai';
      at = i.auto.at;
      line = i.auto.line;
   } else if (ended && !(follow?.end_reason === 'no_way' && reach)) {
      doer = 'you';
      line = ended(first);
   } else {
      doer = 'them';
      // A timer may not write to a closed chat; a person pressing the button may, for 7 days.
      line =
         i.stopped === 'paused'
            ? `Paused: ${first} did not answer us. It opens again when they come back.`
            : !reach
              ? `${first} has to do this, and we have no way to reach them.`
              : ended || i.stopped === 'lost'
                ? `The AI can’t write to ${first} by itself any more. It can when you press.`
                : `${first} has to do this. No reminder is planned.`;
   }
   return {
      userId: p.user_id,
      name,
      first,
      job: jobWords(i.extra?.job),
      wants: wantsWords(p.request?.amount ?? i.extra?.amount, i.extra?.purpose),
      joined: p.joined_at && Date.parse(p.joined_at) >= newFrom(now) ? p.joined_at : null,
      done: path.done,
      total: path.total,
      left,
      leftLine: p.whose === 'us' && !left.length ? 'They have done their part' : leftLine(left),
      waiting: longAgo(p.since, now),
      news: fresh.map((k) => NEWS[k as PathKey]).filter(Boolean).join(', ') || null,
      plan: { doer, line, at },
      follow: running ? { by: running.started_by_name, since: running.started_at, sent: running.sent, max: running.max_sends } : null,
      message: reach ? (i.message ?? null) : null,
      todo: doer === 'you' ? (asked && p.whose !== 'us' ? { label: 'Read and answer', to: `/admin/user/${p.user_id}` } : p.whose !== 'us' ? { label: `Open ${first}’s page`, to: `/admin/user/${p.user_id}` } : todoOf(p)) : null,
      doneKeys,
      facts: factsOf(p, i.path, now)
   };
}

/** Who gets a card: the same people as on Stuck people, by the same rules (stuckList.ts). Pure. */
export const onBoard = (p: StuckPerson, now: number): boolean => onList(p, now) && !looksLikeNo(p) && !quietAtBottom(p, now);

/**
 * Everyone on the list, in the order of a triage. Closest to a loan first; the same number of steps left: our own move
 * first, then who waits longest. Big = past the interview and not quiet, at most TOP. Then everyone who signed up yesterday
 * or today, so nobody new is missed. Among the ones who wait for our yes or no: who waits longest comes first. Pure.
 */
export function closeBoard(people: readonly CardInput[], now: number): SavedPerson[] {
   const cards = people
      .filter((i) => onBoard(i.person, now))
      .map((i) => ({ i, card: closeCard(i, now), stepsLeft: personPath(i.path, now).left }));
   const started = (x: (typeof cards)[number]) => PAST.includes(x.i.person.stage);
   const begun = (x: (typeof cards)[number]) => x.i.person.stage === 'interview_open' && x.i.person.blocker !== 'nothing_answered';
   const quiet = (x: (typeof cards)[number]) =>
      x.card.plan.doer !== 'you' && x.i.person.since !== null && now - Date.parse(x.i.person.since) > QUIET_MS;
   const dead = (x: (typeof cards)[number]) => x.card.plan.doer === 'them' && (!x.card.message || x.i.stopped === 'paused');
   const since = (x: (typeof cards)[number]) => (x.i.person.since ? Date.parse(x.i.person.since) : Infinity);
   cards.sort(
      (a, b) =>
         a.stepsLeft - b.stepsLeft ||
         Number(b.card.plan.doer === 'you') - Number(a.card.plan.doer === 'you') ||
         since(a) - since(b) ||
         a.card.name.localeCompare(b.card.name)
   );
   // They keep the places they have together, filled by who waits longest.
   const undecided = cards.filter((x) => waitsForYesNo(x.i.person)).sort((a, b) => since(a) - since(b));
   const ordered = cards.map((x) => (waitsForYesNo(x.i.person) ? (undecided.shift() as typeof x) : x));
   let big = 0;
   const placed = ordered.map((x): SavedPerson & { rank: number } => {
      const top = started(x) && !quiet(x) && !dead(x) && big++ < TOP;
      const lane: Lane = top ? 'now' : x.card.joined ? 'new' : !dead(x) && (started(x) || (begun(x) && !quiet(x))) ? 'soon' : 'later';
      return { ...x.card, lane, rank: RANK[lane] };
   });
   return placed.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...card }) => card);
}

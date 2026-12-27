import { incomeDocWaiting } from '@/app/admin/incomeDocModel';
import { countAppLinks, type LinkAnswers, type LinkMove, linkMove, type MarkedLink } from '@/app/admin/proof/linkMarks';
import { loadLinkAnswers, newestSent, setAppLinks } from '@/app/admin/proof/linkMarksApi';
import { loadStuckPeople, OLD_LIST_OK_MS } from '@/app/admin/stuck/stuckApi';
import type { StuckFacts } from '@/app/admin/stuck/stuckModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The one rule for "this paper still needs a person's decision". Pre-screenings, Income papers and Proof requests
// open on it, and Admin → Home counts with it, so the numbers always match. The reads take only undecided papers,
// however old: a list of "the newest 100" would lose exactly the ones that waited longest.

export interface PaperToDecide {
   id: string;
   kind: 'pre-screening' | 'income-paper' | 'proof';
   userId: string | null;
   name: string;
   /** When it arrived, ISO. */
   waitingSince: string;
   /** Nobody is held up by it (they can already borrow and ask for nothing): it goes under the others. */
   later: boolean;
   /** What waits on it, or why it is still here. */
   why?: string;
   /** Where to decide it. */
   href: string;
}
export type PaperKind = PaperToDecide['kind'];
export interface PapersToDecide {
   preScreenings: PaperToDecide[];
   incomePapers: PaperToDecide[];
   proofs: PaperToDecide[];
   /** Reads that failed. Never show these as zero. */
   failed: PaperKind[];
}

/** The fields of `users` the rule goes by. */
export interface PaperPerson {
   loan_access_status?: string | null;
   account_status?: string | null;
   blocked_for_good_at?: string | null;
   is_test?: boolean | null;
}
/** The same fields, for a `user:users(...)` select. */
export const PAPER_PERSON_COLUMNS = 'loan_access_status, account_status, blocked_for_good_at, is_test';

/** Our own accounts, and the "TEST CARD" pre-screenings we made: never something to decide. Pure. */
export const isOurs = (person: PaperPerson | null | undefined, name?: string | null): boolean =>
   Boolean(person?.is_test) || /^\s*test card\b/i.test(name ?? '');

/**
 * Nobody has said yes or no to this person yet. Goes by `users.loan_access_status` ('approved' = may borrow,
 * 'rejected' = turned down; 'none', 'pending' or empty = undecided), `users.account_status` (anything but
 * 'active' = banned, blocked or deleted; a ban in Admin → Users sets it too) and `users.blocked_for_good_at`.
 * No account yet (a pre-screening before sign-up) = undecided. Pure.
 */
export function personUndecided(person: PaperPerson | null | undefined): boolean {
   if (!person) return true;
   if (person.loan_access_status === 'approved' || person.loan_access_status === 'rejected') return false;
   if (person.account_status && person.account_status !== 'active') return false;
   return !person.blocked_for_good_at;
}

/** Turned down, banned, blocked or deleted: nothing they sent still needs an answer. Pure. */
export const personClosed = (person: PaperPerson | null | undefined): boolean =>
   Boolean(person) &&
   !personUndecided({ ...person, loan_access_status: person?.loan_access_status === 'approved' ? null : person?.loan_access_status });

/** Goes by `pre_screenings.team_decision` and `status` ('open' = started, not sent in yet), then the person. Pure. */
export const preScreeningNeedsDecision = (row: {
   status: string;
   team_decision: string | null;
   name?: string | null;
   user?: PaperPerson | null;
}): boolean => !row.team_decision && row.status !== 'open' && !isOurs(row.user, row.name) && personUndecided(row.user);

/**
 * Goes by `income_documents.decision`, then the person. A paper we already asked the borrower to send again waits
 * on them, not on us, unless it looks risky (`incomeDocWaiting`). A deleted account has nobody to decide on.
 * Someone already approved can borrow again, so a paper of theirs that looks fake ('red') still needs a look; their
 * other papers do not. Pure.
 */
export const incomePaperNeedsDecision = (row: {
   decision: string | null;
   verdict: string | null;
   risk: string | null;
   user?: PaperPerson | null;
}): boolean => {
   if (!row.user || isOurs(row.user) || !incomeDocWaiting(row)) return false;
   return personUndecided(row.user) || (row.risk === 'red' && !personClosed(row.user));
};

/**
 * Goes by `proof_requests.status`: 'open' = waiting on them, 'submitted' = sent in, 'reviewed' = done. We ask for
 * these papers also from people who may already borrow, so only a closed person's proof is left out. Pure.
 */
export const proofNeedsReview = (row: { status: string; user?: PaperPerson | null }): boolean =>
   row.status === 'submitted' && !isOurs(row.user) && !personClosed(row.user);

/** People held up by it first, then the longest wait. Pure. */
export const mostHeldUpFirst = (papers: readonly PaperToDecide[]): PaperToDecide[] =>
   [...papers].sort((a, b) => Number(a.later) - Number(b.later) || (Date.parse(a.waitingSince) || 0) - (Date.parse(b.waitingSince) || 0));

/** "came in today" / "waiting 1 day" / "waiting 9 days". Pure. */
export function waitingText(since: string, now: number = Date.now()): string {
   const days = Math.floor((now - Date.parse(since)) / 86_400_000);
   if (!(days >= 1)) return 'came in today';
   return `waiting ${days} ${days === 1 ? 'day' : 'days'}`;
}

type NamedPerson = PaperPerson & { id: string; username: string | null; display_name: string | null };
const personName = (p: NamedPerson | null): string =>
   p ? p.display_name?.trim() || (p.username ? `@${p.username}` : 'Unknown') : 'Deleted account';

export interface PreScreeningLight {
   id: string;
   name: string | null;
   user_id: string | null;
   status: string;
   created_at: string;
   team_decision: string | null;
   score?: number | null;
   user: PaperPerson | null;
}
export interface IncomePaperLight {
   id: string;
   created_at: string;
   decision: string | null;
   verdict: string | null;
   risk: string | null;
   user: NamedPerson | null;
}
export interface ProofLight {
   id: string;
   status: string;
   created_at: string;
   submitted_at: string | null;
   items?: MarkedLink['items'];
   user: NamedPerson | null;
}

/** Where Stuck people says a person stands (docs/STUCK_PEOPLE.md): whose move it is, and since when. */
export type Standing = Pick<StuckFacts, 'stage' | 'whose' | 'since' | 'detail' | 'team_line'>;
const DAY_MS = 86_400_000;
/** We asked them something: it is their turn for this many days, then the yes or no is ours again. */
export const ANSWER_DAYS = 7;
const askedDays = (standing: Standing | undefined, now: number): number | null => {
   const at = Date.parse(standing?.since ?? '');
   return standing?.stage === 'asked' && standing.whose === 'them' && !Number.isNaN(at) ? (now - at) / DAY_MS : null;
};

/** What to know before opening it. The warning is the one Stuck people names, never worded again here. */
function screeningWhy(row: PreScreeningLight, standing: Standing | undefined, now: number): string | undefined {
   const asked = askedDays(standing, now);
   const warning = standing?.team_line?.match(/To look at: (.+?)\.?$/)?.[1];
   // The same meaning as stage_team_line: only a saved day of an answer is "they answered your question".
   const deciding = standing?.stage === 'decision' ? standing.detail : null;
   const answered = Boolean(deciding?.answered_at);
   const silent = !answered && Boolean(deciding?.asked_at) && !deciding?.answered;
   const parts = [
      typeof row.score === 'number' ? `AI score ${row.score} of 100` : row.status === 'sent' ? 'Our AI has not scored it yet' : null,
      asked === null ? null : `we asked them something ${Math.floor(asked)} days ago, no answer`,
      answered ? 'they answered your question' : silent ? 'asked on Messenger, never answered' : null,
      warning ? `look at: ${warning}` : null
   ];
   return parts.filter(Boolean).join(' · ') || undefined;
}

/** `standings` = null: that list could not be read, so everyone undecided is shown. Pure. */
export const preScreeningsToDecide = (
   rows: PreScreeningLight[],
   standings: ReadonlyMap<string, Standing> | null = null,
   now: number = Date.now()
): PaperToDecide[] =>
   mostHeldUpFirst(
      rows.filter(preScreeningNeedsDecision).flatMap((r): PaperToDecide[] => {
         const standing = standings?.get(r.user_id ?? '');
         const asked = askedDays(standing, now);
         if (asked !== null && asked < ANSWER_DAYS) return [];
         return [
            {
               id: r.id,
               kind: 'pre-screening',
               userId: r.user_id,
               name: r.name?.trim() || 'Unknown',
               waitingSince: (standing?.stage === 'decision' && standing.since) || r.created_at,
               later: false,
               why: screeningWhy(r, standing, now),
               href: `/admin/pre-screening?screen=${r.id}`
            }
         ];
      })
   );

const NO_ANSWER_YET = 'No yes or no yet';
const PAPER_SAYS: Record<string, string> = {
   looks_good: 'Looks good to the AI',
   needs_review: 'The AI wants a person to look'
};

export const incomePapersToDecide = (rows: IncomePaperLight[]): PaperToDecide[] =>
   mostHeldUpFirst(
      rows.filter(incomePaperNeedsDecision).map((r) => ({
         id: r.id,
         kind: 'income-paper',
         userId: r.user?.id ?? null,
         name: personName(r.user),
         waitingSince: r.created_at,
         later: !personUndecided(r.user),
         why: personUndecided(r.user) ? (PAPER_SAYS[r.verdict ?? ''] ?? NO_ANSWER_YET) : 'Already approved, but this paper is marked red',
         href: `/admin/income-docs?doc=${r.id}`
      }))
   );

const proofPapers = (rows: ProofLight[], asking: ReadonlySet<string> | null): PaperToDecide[] =>
   mostHeldUpFirst(
      rows.map((r) => {
         const asks = Boolean(r.user && asking?.has(r.user.id));
         const undecided = personUndecided(r.user);
         const later = Boolean(asking) && !asks && !undecided;
         return {
            id: r.id,
            kind: 'proof',
            userId: r.user?.id ?? null,
            name: personName(r.user),
            waitingSince: r.submitted_at ?? r.created_at,
            later,
            why: asks ? 'Asking for a loan now' : undecided ? NO_ANSWER_YET : later ? 'Already approved, no request open' : undefined,
            href: `/admin/proof-requests?request=${r.id}`
         };
      })
   );

export interface ProofQueues {
   /** A person has to look. */
   needsYou: PaperToDecide[];
   /** The app closes it, asks them again or reads it by itself: nothing to do. */
   app: PaperToDecide[];
   /** Whose move each link is, and what the app does with its own. */
   moves: LinkMove[];
}
/**
 * The sent-in links, by whose move it is (proof/linkMarks.ts). `asking` = who has a loan request open now; null = that
 * read failed, so nobody is put under the others. `answers` = null: the database did not say, so all are the team's. Pure.
 */
export function proofQueues(
   rows: ProofLight[],
   asking: ReadonlySet<string> | null = null,
   answers: LinkAnswers = null,
   now: number = Date.now()
): ProofQueues {
   const sentIn = rows.filter(proofNeedsReview).map((row) => ({ row, move: linkMove(row, answers?.get(row.id), now) }));
   const papers = (whose: LinkMove['whose']) =>
      proofPapers(
         sentIn.filter(({ move }) => move.whose === whose).map(({ row }) => row),
         asking
      );
   return { needsYou: papers('team'), app: papers('app'), moves: sentIn.map(({ move }) => move) };
}

/** Only the ones a person has to look at. Pure. */
export const proofsToReview = (...args: Parameters<typeof proofQueues>): PaperToDecide[] => proofQueues(...args).needsYou;

const NAMED_PERSON = `id, username, display_name, ${PAPER_PERSON_COLUMNS}`;

/** Everyone's standing, by person. Null when it cannot be read: then nobody is left out. */
async function readStandings(): Promise<ReadonlyMap<string, Standing> | null> {
   try {
      const load = await loadStuckPeople(false, OLD_LIST_OK_MS);
      return load.on ? new Map(load.facts.map((facts) => [facts.user_id, facts])) : null;
   } catch {
      return null;
   }
}

export async function loadPreScreeningsToDecide(): Promise<PaperToDecide[]> {
   const [{ data, error }, standings] = await Promise.all([
      getSupabaseBrowserClient()
         .from('pre_screenings')
         .select(`id, name, user_id, status, score, created_at, team_decision, user:users(${PAPER_PERSON_COLUMNS})`)
         .is('team_decision', null)
         .neq('status', 'open')
         .order('created_at', { ascending: true })
         .limit(1000),
      readStandings()
   ]);
   if (error) throw error;
   return preScreeningsToDecide((data ?? []) as unknown as PreScreeningLight[], standings);
}

export async function loadIncomePapersToDecide(): Promise<PaperToDecide[]> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('income_documents')
      .select(`id, created_at, decision, verdict, risk, user:users!income_documents_user_id_fkey(${NAMED_PERSON})`)
      .is('decision', null)
      .order('created_at', { ascending: true })
      .limit(1000);
   if (error) throw error;
   return incomePapersToDecide((data ?? []) as unknown as IncomePaperLight[]);
}

/** Who has a loan request open. Only for the order: when it cannot be read, the list is still complete. */
async function peopleAsking(): Promise<ReadonlySet<string> | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient()
         .from('loans')
         .select('borrower_user_id')
         .eq('loan_status', 'Requested')
         .limit(1000);
      if (error) return null;
      return new Set(((data ?? []) as Array<{ borrower_user_id: string | null }>).flatMap((loan) => loan.borrower_user_id ?? []));
   } catch {
      return null;
   }
}

/** Every sent-in link by whose move it is. Also tells Home's quiet line how many the app is on. */
export async function loadProofQueues(): Promise<ProofQueues> {
   const [{ data, error }, asking] = await Promise.all([
      getSupabaseBrowserClient()
         .from('proof_requests')
         .select(`id, status, created_at, submitted_at, items, user:users!proof_requests_user_id_fkey(${NAMED_PERSON})`)
         .eq('status', 'submitted')
         .order('created_at', { ascending: true })
         .limit(1000),
      peopleAsking()
   ]);
   if (error) throw error;
   const rows = (data ?? []) as unknown as ProofLight[];
   const queues = proofQueues(rows, asking, rows.length ? await loadLinkAnswers(newestSent(rows)) : null);
   setAppLinks(countAppLinks(queues.moves));
   return queues;
}

export const loadProofsToReview = async (): Promise<PaperToDecide[]> => (await loadProofQueues()).needsYou;

/** Everything waiting on a person, for Admin → Home. Never throws: a read that failed is named in `failed`. */
export async function loadPapersToDecide(): Promise<PapersToDecide> {
   const failed: PaperKind[] = [];
   const read = (kind: PaperKind, load: () => Promise<PaperToDecide[]>) =>
      load().catch(() => {
         failed.push(kind);
         return [] as PaperToDecide[];
      });
   const [preScreenings, incomePapers, proofs] = await Promise.all([
      read('pre-screening', loadPreScreeningsToDecide),
      read('income-paper', loadIncomePapersToDecide),
      read('proof', loadProofsToReview)
   ]);
   return { preScreenings, incomePapers, proofs, failed };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A page's newest rows plus the ones in `ids` that are too old to be among them (waiting papers, or the one a link
 * opens), newest first. `read` is asked only for the missing ones.
 */
export async function withOlderRows<T extends { id: string; created_at: string }>(
   rows: T[],
   ids: ReadonlyArray<string | null>,
   read: (missing: string[]) => Promise<T[]>
): Promise<T[]> {
   const have = new Set(rows.map((r) => r.id));
   const missing = [...new Set(ids)].filter((id): id is string => Boolean(id) && UUID.test(id as string) && !have.has(id as string));
   const older: T[] = [];
   // The ids go in the web address, so ask for a few at a time.
   for (let i = 0; i < missing.length; i += 50) older.push(...(await read(missing.slice(i, i + 50))));
   if (!older.length) return rows;
   return [...rows, ...older].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

/** The rows of `queue`, in its order. Pure. */
export function rowsInQueue<T extends { id: string }>(rows: readonly T[], queue: readonly PaperToDecide[]): T[] {
   const byId = new Map(rows.map((r) => [r.id, r]));
   return queue.flatMap((p) => byId.get(p.id) ?? []);
}

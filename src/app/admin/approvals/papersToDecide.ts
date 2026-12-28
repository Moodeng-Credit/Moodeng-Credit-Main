import { loadCleanForLoan } from '@/app/admin/adminSupabase';
import { setWaitingForClaude } from '@/app/admin/claudeReads/waitingPapers';
import { splitByAge } from '@/app/admin/freshRequest';
import { incomeDocWaiting, paperWaitsForClaude } from '@/app/admin/incomeDocModel';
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
   /** All clean (admin_clean_for_loan): one yes finishes it, so it goes above the others. */
   first?: boolean;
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
 * other papers do not. A paper that waits for Claude's next batch is nobody's work yet (`paperWaitsForClaude`). Pure.
 */
export const incomePaperNeedsDecision = (row: {
   decision: string | null;
   verdict: string | null;
   risk: string | null;
   error?: string | null;
   user?: PaperPerson | null;
}): boolean => {
   if (!row.user || isOurs(row.user) || !incomeDocWaiting(row) || paperWaitsForClaude(row)) return false;
   return personUndecided(row.user) || (row.risk === 'red' && !personClosed(row.user));
};

/** How many papers wait for Claude's next batch: people who may already borrow too, never a closed or a test account. Pure. */
export const incomePapersWaitingForClaude = (
   rows: ReadonlyArray<{ decision: string | null; error?: string | null; user?: PaperPerson | null }>
): number => rows.filter((row) => row.user && !isOurs(row.user) && !personClosed(row.user) && paperWaitsForClaude(row)).length;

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
   error?: string | null;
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

const ALL_GOOD = 'All good: every paper filled out correctly. One yes.';

/** What to know before opening it. The warning is the one Stuck people names, never worded again here. */
function screeningWhy(row: PreScreeningLight, standing: Standing | undefined, now: number, allGood: boolean): string | undefined {
   const asked = askedDays(standing, now);
   const warning = standing?.team_line?.match(/To look at: (.+?)\.?$/)?.[1];
   // The same meaning as stage_team_line: only a saved day of an answer is "they answered your question".
   const deciding = standing?.stage === 'decision' ? standing.detail : null;
   const answered = Boolean(deciding?.answered_at);
   const silent = !answered && Boolean(deciding?.asked_at) && !deciding?.answered;
   const parts = [
      allGood ? ALL_GOOD : null,
      typeof row.score === 'number' ? `AI score ${row.score} of 100` : row.status === 'sent' ? 'Our AI has not scored it yet' : null,
      asked === null ? null : `we asked them something ${Math.floor(asked)} days ago, no answer`,
      answered ? 'they answered your question' : silent ? 'asked on Messenger, never answered' : null,
      warning ? `look at: ${warning}` : null
   ];
   return parts.filter(Boolean).join(' · ') || undefined;
}

/**
 * `standings` = null: that list could not be read, so everyone undecided is shown. `clean` = who is all clean: their
 * newest one goes above all others and says so. Pure.
 */
export const preScreeningsToDecide = (
   rows: PreScreeningLight[],
   standings: ReadonlyMap<string, Standing> | null = null,
   now: number = Date.now(),
   clean: ReadonlySet<string> = new Set()
): PaperToDecide[] => {
   // The yes is for the person, and its button stands on their newest one only (PreScreeningSection.tsx).
   const newest = new Map<string, PreScreeningLight>();
   for (const r of rows)
      if (r.user_id && !(Date.parse(newest.get(r.user_id)?.created_at ?? '') > Date.parse(r.created_at))) newest.set(r.user_id, r);
   const list = mostHeldUpFirst(
      rows.filter(preScreeningNeedsDecision).flatMap((r): PaperToDecide[] => {
         const standing = standings?.get(r.user_id ?? '');
         const asked = askedDays(standing, now);
         if (asked !== null && asked < ANSWER_DAYS) return [];
         const allGood = Boolean(r.user_id && clean.has(r.user_id)) && newest.get(r.user_id as string) === r;
         return [
            {
               id: r.id,
               kind: 'pre-screening',
               userId: r.user_id,
               name: r.name?.trim() || 'Unknown',
               waitingSince: (standing?.stage === 'decision' && standing.since) || r.created_at,
               later: false,
               ...(allGood ? { first: true } : {}),
               why: screeningWhy(r, standing, now, allGood),
               href: `/admin/pre-screening?screen=${r.id}`
            }
         ];
      })
   );
   return [...list.filter((p) => p.first), ...list.filter((p) => !p.first)];
};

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

/** Home reads its list again all the time, and this check is a heavy one: each person is asked about once in 5 minutes. */
const CLEAN_OK_MS = 5 * 60_000;
const cleanAnswers = new Map<string, { at: number; clean: Promise<boolean> }>();

/** Which of these people are all clean. A call that failed is not kept, and says nobody is. Never throws. */
async function cleanPeople(ids: readonly string[], now: number = Date.now()): Promise<ReadonlySet<string>> {
   const people = [...new Set(ids)];
   for (const [id, answer] of cleanAnswers) if (now - answer.at >= CLEAN_OK_MS) cleanAnswers.delete(id);
   const ask = people.filter((id) => !cleanAnswers.has(id));
   if (ask.length) {
      const failed: string[] = [];
      const got = loadCleanForLoan(ask, (these) => failed.push(...these)).then((clean) => {
         failed.forEach((id) => cleanAnswers.delete(id));
         return clean;
      });
      for (const id of ask) cleanAnswers.set(id, { at: now, clean: got.then((clean) => clean.has(id)) });
   }
   const answers = await Promise.all(people.map(async (id) => ((await cleanAnswers.get(id)?.clean) ? id : null)));
   return new Set(answers.filter((id) => id !== null));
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
   const rows = (data ?? []) as unknown as PreScreeningLight[];
   const now = Date.now();
   const list = preScreeningsToDecide(rows, standings, now);
   // Only this week's people: the older ones are not in the group on Home.
   const clean = await cleanPeople(
      splitByAge(list, now).recent.flatMap((p) => p.userId ?? []),
      now
   );
   return clean.size ? preScreeningsToDecide(rows, standings, now, clean) : list;
}

export interface IncomePapers {
   toDecide: PaperToDecide[];
   /** Papers that wait for Claude's next batch: nothing to do, so not in `toDecide`. */
   waitingForClaude: number;
}

/** The income papers to decide, and how many wait for Claude, from one read. */
export async function loadIncomePapers(): Promise<IncomePapers> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('income_documents')
      .select(`id, created_at, decision, verdict, risk, error, user:users!income_documents_user_id_fkey(${NAMED_PERSON})`)
      .is('decision', null)
      .order('created_at', { ascending: true })
      .limit(1000);
   if (error) throw error;
   const rows = (data ?? []) as unknown as IncomePaperLight[];
   const waitingForClaude = incomePapersWaitingForClaude(rows);
   setWaitingForClaude(waitingForClaude);
   return { toDecide: incomePapersToDecide(rows), waitingForClaude };
}

export const loadIncomePapersToDecide = async (): Promise<PaperToDecide[]> => (await loadIncomePapers()).toDecide;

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

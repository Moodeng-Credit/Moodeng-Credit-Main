import type { AdminRiskChecks } from '@/app/admin/adminSupabase';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { incomeNumbers, type StoredIncome } from '@/app/admin/scorecard/incomePicture';
import { syncMoneyAsks } from '@/app/admin/scorecard/moneyAsks';
import {
   buildScorecard,
   type CellKey,
   type Scorecard,
   SCORECARD_RULES_VERSION,
   type ScorecardIncomeDoc,
   type Verdict,
   withMetrics
} from '@/app/admin/scorecard/scorecardModel';
import { sharedAiRead, sharedDossier, sharedIncomeDocs, sharedRiskChecks } from '@/app/admin/sharedLoads';
import { type EvidenceLoad, sharedEvidence } from '@/app/admin/user/evidenceApi';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The stored scorecard numbers (public.borrower_scorecards), so the Users tab can sort borrowers by them. Team only,
// never shown to a borrower. The numbers are still worked out ONLY by scorecardModel.ts, in the admin's browser;
// this file saves and reads them, and holds the small pure helpers the Users tab needs (out of date, sort, queue).

/** The 11 numbers, in the card's order (musts first). Also the stored column names. */
export const CELL_KEYS: readonly CellKey[] = [
   'gambling',
   'job',
   'ambition',
   'income_proof',
   'adds_up',
   'answers',
   'call',
   'identity',
   'accounts',
   'fraud',
   'repays'
];

/** One public.borrower_scorecards row as the browser writes it (computed_at / computed_by are set by the database). */
export type ScorecardRow = Record<CellKey, number | null> & {
   user_id: string;
   seen: number;
   verdict: Verdict | null;
   weak_musts: string[];
   rules_version: number;
   /** The income numbers for the Compare view (incomePicture.ts); null = nothing about income could be loaded. */
   income: StoredIncome | null;
};

/** One public.borrower_scorecards row as read back. */
export type StoredScorecard = ScorecardRow & { computed_at: string; computed_by?: string | null };

/** The call sheet's card recomputes on every tap: it saves once the numbers have been still this long. */
export const SAVE_DELAY_MS = 1500;

/**
 * When the risk check fails on the card's first load (the database was busy), the card asks once more after this
 * long. Only the card does this; "Update numbers" on the Users tab never asks twice (no extra load on a busy database).
 */
export const RISK_RETRY_MS = 3000;

/**
 * A stored row is out of date after this long (30 days). A backstop only: people whose numbers can have changed are
 * listed by the database (readScorecardsDue), so the button does not offer every borrower every day.
 */
export const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/** "Update numbers": the pause between two people, so the run never puts steady load on the small database. */
export const FILL_PAUSE_MS = 1000;
/** The longer pause after a person who could not be read (the database may be busy). */
export const FILL_PAUSE_AFTER_UNREAD_MS = 5000;
/** The run stops after this many people IN A ROW could not be read. */
export const FILL_STOP_AFTER_UNREAD = 3;

const db = () => getSupabaseBrowserClient();
const COLUMNS = ['user_id', ...CELL_KEYS, 'seen', 'verdict', 'weak_musts', 'rules_version', 'income', 'computed_at'].join(', ');
const PAGE = 1000;

/** The row to store for one card: the 11 numbers (null stays null), how many were seen, verdict, weak musts. Pure. */
export function toStoredRow(userId: string, card: Scorecard): ScorecardRow {
   const score = (k: CellKey) => card.cells.find((c) => c.key === k)?.score ?? null;
   const numbers = Object.fromEntries(CELL_KEYS.map((k) => [k, score(k)])) as Record<CellKey, number | null>;
   return {
      user_id: userId,
      ...numbers,
      seen: card.seen.n,
      verdict: card.verdict,
      weak_musts: [...card.weakMusts],
      rules_version: SCORECARD_RULES_VERSION,
      income: card.income ? incomeNumbers(card.income) : null
   };
}

/** Upsert one person's numbers. Never throws: true when saved, false when not (no message, nothing logged). */
export async function saveScorecard(userId: string, card: Scorecard): Promise<boolean> {
   try {
      const { error } = await db()
         .from('borrower_scorecards' as never)
         .upsert(toStoredRow(userId, card) as never, { onConflict: 'user_id' });
      // The "Who is this?" questions go with the numbers (moneyAsks.ts); a failure there never fails the save.
      if (!error) await syncMoneyAsks(userId, card.goes ?? null);
      return !error;
   } catch {
      return false;
   }
}

/** Every stored row, 1000 at a time (the API caps rows per read). null when any page failed to read. */
export async function readStoredScorecards(): Promise<Map<string, StoredScorecard> | null> {
   try {
      const out = new Map<string, StoredScorecard>();
      for (let from = 0; from < 1_000_000; from += PAGE) {
         const { data, error } = await db()
            .from('borrower_scorecards' as never)
            .select(COLUMNS)
            .order('user_id' as never, { ascending: true })
            .range(from, from + PAGE - 1);
         if (error) return null;
         const rows = (data ?? []) as unknown as StoredScorecard[];
         for (const r of rows) if (r && typeof r.user_id === 'string') out.set(r.user_id, r);
         if (rows.length < PAGE) break;
      }
      return out;
   } catch {
      return null;
   }
}

/**
 * Why the database says a person with stored numbers needs them worked out again (public.admin_scorecards_due):
 * something that feeds them changed since, a loan became overdue since, or a booked call time passed since.
 */
export type DueWhy = 'changed' | 'loan_due' | 'call_time';
const DUE_WHY: readonly DueWhy[] = ['changed', 'loan_due', 'call_time'];

/** Everyone the database lists as due, 1000 at a time. null when any page failed to read. */
export async function readScorecardsDue(): Promise<Map<string, DueWhy> | null> {
   try {
      const out = new Map<string, DueWhy>();
      for (let from = 0; from < 1_000_000; from += PAGE) {
         const { data, error } = await db()
            .rpc('admin_scorecards_due' as never)
            .order('user_id' as never, { ascending: true })
            .range(from, from + PAGE - 1);
         if (error) return null;
         const rows = (data ?? []) as unknown as Array<{ user_id?: unknown; why?: unknown }>;
         for (const r of rows) {
            if (r && typeof r.user_id === 'string' && DUE_WHY.includes(r.why as DueWhy)) out.set(r.user_id, r.why as DueWhy);
         }
         if (rows.length < PAGE) break;
      }
      return out;
   } catch {
      return null;
   }
}

/** Every stored row by person. On a failed read: an empty map (the list must still work). */
export async function listStoredScorecards(): Promise<Map<string, StoredScorecard>> {
   return (await readStoredScorecards()) ?? new Map();
}

/** What the card reads, each one null when that read failed. `userId` = the person it was read for. */
export interface ScorecardLoads {
   userId: string;
   dossier: Dossier | null;
   evidence: EvidenceLoad | null;
   docs: ScorecardIncomeDoc[] | null;
   risk: AdminRiskChecks | null;
   /** The optional AI read (aiReads.ts); null = none or it failed. Not one of the four: it never blocks a save. */
   aiRead?: AiRead | null;
}

/**
 * True only when all four reads worked, for this person. Only then may numbers be stored: a failed read shows as
 * "not seen yet" on the card, and that must never overwrite a number already stored. Pure.
 */
export const loadsComplete = (l: ScorecardLoads, userId: string): boolean =>
   l.userId === userId && l.dossier?.user?.id === userId && l.evidence != null && l.docs != null && l.risk != null;

/**
 * True when the dossier and the papers are both this person's: only then are the papers held against their answers (the
 * marks on Emma's list). For a moment after the page moves to someone else the last person's reads are still here. Unlike
 * loadsComplete a failed risk check does not matter. Pure.
 */
export const papersAreTheirs = (l: ScorecardLoads, userId: string): boolean => l.userId === userId && l.dossier?.user?.id === userId;

const settle = <T>(p: () => Promise<T>): Promise<T | null> => {
   try {
      return p().then(
         (x) => x,
         () => null
      );
   } catch {
      return Promise.resolve(null);
   }
};

/**
 * One person's scorecard, worked out the way the card does it, through the same shared reads. The four reads run
 * ONE AFTER ANOTHER (the Users tab fills in many people and the database is a small instance), risk check first:
 * it refreshes the person's risk score when it is more than 6 hours old, so the fraud number then reads the fresh
 * one. `complete` is true only when all four reads worked and the rules did not fail. When a read fails, the rest
 * are not made (nothing can be saved for that person anyway) and `card` is null. Then the person's AI read
 * (aiReads.ts), last: it never blocks the card or the save; a failed one counts as none.
 */
export async function computeScorecardFor(userId: string, now = Date.now()): Promise<{ card: Scorecard | null; complete: boolean }> {
   const failed = { card: null, complete: false };
   const risk = await settle(() => sharedRiskChecks(userId));
   if (!risk) return failed;
   const dossier = await settle(() => sharedDossier(userId));
   if (!dossier) return failed;
   const evidence = await settle(() => sharedEvidence(userId));
   if (!evidence) return failed;
   const rows = await settle(() => sharedIncomeDocs(userId));
   if (!rows) return failed;
   const loads: ScorecardLoads = { userId, dossier, evidence, docs: rows ? withMetrics(rows, dossier?.income_docs) : null, risk };
   const aiRead = await settle(() => sharedAiRead(userId));
   try {
      const card = buildScorecard({ dossier, evidence, incomeDocs: loads.docs, risk, aiRead, now });
      return { card, complete: loadsComplete(loads, userId) };
   } catch {
      return failed;
   }
}

export type OutOfDate = 'missing' | 'old_rules' | 'changed' | 'old' | null;

/**
 * Why a stored row needs working out again: none stored, made by older rules, listed by the database as due
 * (`due` = this person's reason from readScorecardsDue; any reason counts as 'changed'), or more than 30 days old.
 * Pure.
 */
export function outOfDateWhy(row: StoredScorecard | undefined, now: number, due?: DueWhy | null): OutOfDate {
   if (!row) return 'missing';
   if (row.rules_version !== SCORECARD_RULES_VERSION) return 'old_rules';
   if (due) return 'changed';
   const at = Date.parse(row.computed_at);
   if (!Number.isFinite(at) || now - at > STALE_AFTER_MS) return 'old';
   return null;
}

/** True when missing, made by older rules, listed as due, or more than 30 days old. Pure. */
export const isOutOfDate = (row: StoredScorecard | undefined, now: number, due?: DueWhy | null): boolean =>
   outOfDateWhy(row, now, due) !== null;

export type SortKey = 'newest' | CellKey;
export type SortDirection = 'high' | 'low';

/**
 * The list in the chosen order. 'newest' returns the list untouched. By a number: highest or lowest first; people
 * with no stored row or no number for it ALWAYS go last, in their original order, both ways (no number is never
 * read as 0). Ties keep their original order. Pure.
 */
export function sortDirectory<T extends { id: string }>(
   users: T[],
   stored: ReadonlyMap<string, StoredScorecard>,
   key: SortKey,
   direction: SortDirection
): T[] {
   if (key === 'newest') return users;
   const withNumber: Array<{ u: T; v: number; i: number }> = [];
   const without: T[] = [];
   users.forEach((u, i) => {
      const v = stored.get(u.id)?.[key];
      if (typeof v === 'number' && Number.isFinite(v)) withNumber.push({ u, v, i });
      else without.push(u);
   });
   withNumber.sort((a, b) => (a.v === b.v ? a.i - b.i : direction === 'high' ? b.v - a.v : a.v - b.v));
   return [...withNumber.map((x) => x.u), ...without];
}

/**
 * Who "Update numbers" works through: borrowers only, only those out of date; people with no stored row first (in
 * list order), then the oldest worked out first. `due` = what the database listed (readScorecardsDue); null when
 * that could not be read, and then only people with no row, older rules or older than 30 days are queued (never
 * everyone). Pure.
 */
export function fillQueue<T extends { id: string; user_role?: string | null }>(
   users: T[],
   stored: ReadonlyMap<string, StoredScorecard>,
   now: number,
   dueList: ReadonlyMap<string, DueWhy> | null = null
): T[] {
   const due = users
      .map((u, i) => ({ u, i, row: stored.get(u.id) }))
      .filter((x) => x.u.user_role === 'borrower' && isOutOfDate(x.row, now, dueList?.get(x.u.id)));
   const at = (r: StoredScorecard | undefined) => {
      const t = r ? Date.parse(r.computed_at) : NaN;
      return Number.isFinite(t) ? t : -Infinity;
   };
   return due
      .sort((a, b) => {
         if (!a.row !== !b.row) return a.row ? 1 : -1;
         const [ta, tb] = [at(a.row), at(b.row)];
         return ta === tb ? a.i - b.i : ta < tb ? -1 : 1;
      })
      .map((x) => x.u);
}

export type FillEnd = 'done' | 'stopped' | 'save_failed' | 'busy';
export interface FillCount {
   total: number;
   worked: number;
   unread: number;
}

/**
 * Wait `ms`, or less when `signal` is aborted (Stop, leaving the tab): it then resolves at once. Uses setTimeout, so
 * tests can use fake timers.
 */
export function pauseFor(ms: number, signal: AbortSignal): Promise<void> {
   return new Promise((resolve) => {
      if (signal.aborted) return resolve();
      const done = () => {
         clearTimeout(timer);
         signal.removeEventListener('abort', done);
         resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener('abort', done);
   });
}

/** What runFill uses; the Users tab passes nothing (the real ones), tests pass their own. */
export interface FillDeps {
   compute?: (userId: string) => Promise<{ card: Scorecard | null; complete: boolean }>;
   save?: (userId: string, card: Scorecard) => Promise<boolean>;
   pause?: (ms: number, signal: AbortSignal) => Promise<void>;
   /** Before each person: "Working out at of total". */
   onProgress?: (at: number, count: FillCount) => void;
   /** After a person's numbers were saved. */
   onSaved?: (userId: string, card: Scorecard) => void;
}

/**
 * "Update numbers": works out and saves `queue`, ONE PERSON AT A TIME, with a pause between people (FILL_PAUSE_MS,
 * or FILL_PAUSE_AFTER_UNREAD_MS after a person who could not be read). Stops when `signal` is aborted (after the
 * person it is on; a pause ends at once), when a save fails, or when FILL_STOP_AFTER_UNREAD people in a row could
 * not be read ('busy': the database is struggling, so it is left alone). People not reached stay out of date, so
 * they are offered again next time.
 */
export async function runFill(queue: readonly string[], signal: AbortSignal, deps: FillDeps = {}): Promise<FillCount & { end: FillEnd }> {
   const compute = deps.compute ?? ((id: string) => computeScorecardFor(id));
   const save = deps.save ?? saveScorecard;
   const pause = deps.pause ?? pauseFor;
   const total = queue.length;
   let worked = 0;
   let unread = 0;
   let unreadInARow = 0;
   const count = () => ({ total, worked, unread });
   for (let i = 0; i < total; i += 1) {
      if (i > 0) await pause(unreadInARow > 0 ? FILL_PAUSE_AFTER_UNREAD_MS : FILL_PAUSE_MS, signal);
      if (signal.aborted) return { end: 'stopped', ...count() };
      deps.onProgress?.(i + 1, count());
      const id = queue[i];
      const { card, complete } = await compute(id);
      if (!card || !complete) {
         unread += 1;
         unreadInARow += 1;
         if (unreadInARow >= FILL_STOP_AFTER_UNREAD) return { end: 'busy', ...count() };
         continue;
      }
      unreadInARow = 0;
      // Most likely nothing can be saved right now (signed out, or the table is not there): stop here.
      if (!(await save(id, card))) return { end: 'save_failed', ...count() };
      worked += 1;
      deps.onSaved?.(id, card);
   }
   return { end: signal.aborted ? 'stopped' : 'done', ...count() };
}

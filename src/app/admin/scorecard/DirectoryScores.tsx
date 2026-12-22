'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { ChevronDown } from 'lucide-react';

import { BentoState, type BentoTone } from '@/app/admin/bento/Bento';
import { agoText, band, type CellKey, gamblingWord } from '@/app/admin/scorecard/scorecardModel';
import {
   CELL_KEYS,
   type DueWhy,
   fillQueue,
   outOfDateWhy,
   readScorecardsDue,
   readStoredScorecards,
   runFill,
   type SortDirection,
   sortDirectory,
   type SortKey,
   type StoredScorecard,
   toStoredRow
} from '@/app/admin/scorecard/scorecardStore';

// Admin → Users: the borrower scorecard numbers inside each borrower's Manage panel, "Sort by" one of them, and "Update numbers"
// to work out the missing or old ones. Team only, never shown to a borrower. The numbers come from
// public.borrower_scorecards (scorecardStore.ts); the rules that make them are only in scorecardModel.ts. Who needs
// working out again comes from the database (public.admin_scorecards_due: something about them changed since). If
// the stored numbers cannot be read, none of this shows and the tab works as before.

type DirectoryPerson = { id: string; user_role?: string | null };

/** "Sort by" choices, in this order, with the card's names. */
export const SORT_LABEL: Record<CellKey, string> = {
   gambling: 'No gambling',
   job: 'Job and income held',
   ambition: 'Ambition',
   income_proof: 'Income proof',
   adds_up: 'Story adds up',
   answers: 'Recorded answers',
   call: 'Call',
   identity: 'ID and face',
   accounts: 'Other accounts',
   fraud: 'Fraud signals',
   repays: 'Repays on time'
};

const MUSTS: CellKey[] = ['gambling', 'job', 'ambition'];
const OTHERS: CellKey[] = CELL_KEYS.filter((k) => !MUSTS.includes(k));

export type FillState =
   | { status: 'idle' }
   | { status: 'running'; at: number; total: number; worked: number; unread: number }
   | { status: 'done' | 'stopped' | 'save_failed' | 'busy'; total: number; worked: number; unread: number };

export interface DirectoryScores {
   /** False until the stored numbers have been read; true for good after a failed read (nothing shows). */
   ready: boolean;
   failed: boolean;
   stored: ReadonlyMap<string, StoredScorecard>;
   /** Who the database says needs working out again, and why; null when that could not be read. */
   due: ReadonlyMap<string, DueWhy> | null;
   reload: () => void;
   sortKey: SortKey;
   setSortKey: (key: SortKey) => void;
   direction: SortDirection;
   setDirection: (d: SortDirection) => void;
   /** The list in the chosen order (untouched for "Smart order" or when the numbers could not be read). */
   sort: <T extends DirectoryPerson>(users: T[]) => T[];
   /** For the line under the tabs when a number is chosen ("66 people · sorted by …"). */
   sortText: string;
   fill: FillState;
   startFill: (users: DirectoryPerson[]) => void;
   stopFill: () => void;
}

/** The stored numbers for the Users tab. `active` = the Users tab is showing: read once then; leaving it stops a fill. */
export function useDirectoryScores(active: boolean): DirectoryScores {
   const [stored, setStored] = useState<Map<string, StoredScorecard>>(() => new Map());
   const [due, setDue] = useState<Map<string, DueWhy> | null>(null);
   const [ready, setReady] = useState(false);
   const [failed, setFailed] = useState(false);
   const [sortKey, setSortKey] = useState<SortKey>('newest');
   const [direction, setDirection] = useState<SortDirection>('high');
   const [fill, setFill] = useState<FillState>({ status: 'idle' });
   const asked = useRef(false);
   const mounted = useRef(true);
   /** The run going on now. Aborting it stops it after the person it is on, and ends a pause at once. */
   const run = useRef<AbortController | null>(null);

   const reload = useCallback(() => {
      void Promise.all([readStoredScorecards(), readScorecardsDue()]).then(([rows, dueRows]) => {
         if (!mounted.current) return;
         setStored(rows ?? new Map());
         setDue(dueRows);
         setFailed(rows === null);
         setReady(true);
      });
   }, []);

   useEffect(() => {
      mounted.current = true;
      return () => {
         mounted.current = false;
         run.current?.abort();
      };
   }, []);

   useEffect(() => {
      if (active && !asked.current) {
         asked.current = true;
         reload();
      }
      // Leaving the Users tab stops a fill (after the person it is on; a pause ends at once).
      if (!active) run.current?.abort();
   }, [active, reload]);

   const stopFill = useCallback(() => {
      run.current?.abort();
   }, []);

   // IMPORTANT: one person at a time, and only when someone clicks. Each person's risk check refreshes their risk
   // score when it is more than 6 hours old (migration 20261213170000_risk_score_refresh_on_check). That is plain
   // SQL and sends nothing, but it is real work on a small database, so people are never worked out in parallel.
   // The first full run, on 2026-12-13 (542 borrowers, 70 minutes, back to back), kept going after the risk checks
   // started failing, and the database stalled for about half an hour and had to be restarted. So runFill
   // (scorecardStore.ts) now pauses 1 second between people, 5 seconds after a person who could not be read, and
   // stops the run once 3 people in a row could not be read ("the database is busy").
   const startFill = useCallback((users: DirectoryPerson[]) => {
      const queue = users.map((u) => u.id);
      if (!queue.length) return;
      run.current?.abort();
      const me = new AbortController();
      run.current = me;
      void runFill(queue, me.signal, {
         onProgress: (at, count) => {
            if (mounted.current) setFill({ status: 'running', at, ...count });
         },
         onSaved: (id, card) => {
            if (!mounted.current) return;
            const row: StoredScorecard = { ...toStoredRow(id, card), computed_at: new Date().toISOString() };
            setStored((prev) => new Map(prev).set(id, row));
            setDue((prev) => {
               if (!prev?.has(id)) return prev;
               const next = new Map(prev);
               next.delete(id);
               return next;
            });
         }
      }).then(({ end, ...count }) => {
         // A newer run (started after this one was stopped) owns the status now.
         if (run.current !== me) return;
         run.current = null;
         if (mounted.current) setFill({ status: end, ...count });
      });
   }, []);

   const usable = ready && !failed;
   const sort = useCallback(
      <T extends DirectoryPerson>(users: T[]): T[] => (usable ? sortDirectory(users, stored, sortKey, direction) : users),
      [usable, stored, sortKey, direction]
   );
   const sortText =
      usable && sortKey !== 'newest'
         ? `sorted by ${SORT_LABEL[sortKey]}, ${direction === 'high' ? 'highest' : 'lowest'} first · people with no number last`
         : 'smart order';

   return { ready, failed, stored, due, reload, sortKey, setSortKey, direction, setDirection, sort, sortText, fill, startFill, stopFill };
}

/** One number in words, with its icon tone. A low number that rests only on an AI read is "Check it", never "Weak". Pure. */
export function checkView(k: CellKey, value: number | null | undefined, ai = false): { words: string; tone: BentoTone } {
   const b = band(value);
   if (value == null || b === 'none') return { words: 'Not seen yet', tone: 'plain' };
   const tone: BentoTone = b === 'good' ? 'good' : b === 'check' || ai ? 'warn' : 'bad';
   if (k === 'gambling')
      return { words: { None: 'None found', Said: 'They mentioned it', Found: 'Found' }[gamblingWord(value) ?? ''] ?? '', tone };
   return { words: tone === 'good' ? 'OK' : tone === 'warn' ? 'Check it' : 'Weak', tone };
}

/**
 * "Sort" at the top right of the Users tab, plus Highest first / Lowest first once a number is chosen. "Smart order"
 * (the 'newest' key, kept so nothing stored changes) leaves the order to the tab (usersDirectory/directoryStages.ts).
 */
export function DirectorySortControl({ scores }: { scores: DirectoryScores }) {
   if (!scores.ready || scores.failed) return null;
   return (
      <span className="bento-users-sort">
         <label className="bento-chip bento-sort">
            Sort:
            <select data-testid="directory-sort" onChange={(e) => scores.setSortKey(e.target.value as SortKey)} value={scores.sortKey}>
               <option value="newest">Smart order</option>
               {CELL_KEYS.map((k) => (
                  <option key={k} value={k}>
                     {SORT_LABEL[k]}
                  </option>
               ))}
            </select>
            <ChevronDown aria-hidden size={18} strokeWidth={3} />
         </label>
         {scores.sortKey !== 'newest' ? (
            <button
               className="bento-chip"
               data-testid="directory-sort-direction"
               onClick={() => scores.setDirection(scores.direction === 'high' ? 'low' : 'high')}
               type="button"
            >
               {scores.direction === 'high' ? 'Highest first' : 'Lowest first'}
            </button>
         ) : null}
      </span>
   );
}

/**
 * "Update numbers (N)": works out the people shown whose numbers are missing or out of date (something about them
 * changed since, older rules, or over 30 days old), one at a time.
 */
export function DirectoryFillButton({ scores, users }: { scores: DirectoryScores; users: DirectoryPerson[] }) {
   const { fill } = scores;
   if (!scores.ready || scores.failed) return null;
   const queue = fillQueue(users, scores.stored, Date.now(), scores.due);
   const done =
      fill.status === 'done' || fill.status === 'stopped'
         ? `${fill.status === 'done' ? 'Done' : 'Stopped'}: ${fill.worked} worked out, ${fill.unread} could not be read`
         : fill.status === 'save_failed'
           ? `Stopped: could not save the numbers (${fill.worked} worked out before that)`
           : fill.status === 'busy'
             ? `Stopped: the database is busy, so some people could not be read. ${fill.worked} worked out. Try again in a few minutes.`
             : null;
   return (
      <>
         {fill.status === 'running' ? (
            <span className="bento-fill" data-testid="directory-fill-running" role="status">
               Working out {fill.at} of {fill.total}, keep this tab open
               <button className="bento-link" data-testid="directory-fill-stop" onClick={scores.stopFill} type="button">
                  Stop
               </button>
            </span>
         ) : !users.length ? null : (
            <button
               className="bento-link"
               data-testid="directory-fill"
               disabled={!queue.length}
               onClick={() => scores.startFill(queue)}
               type="button"
            >
               {queue.length ? `Update numbers (${queue.length})` : 'Numbers up to date'}
            </button>
         )}
         {done ? (
            <span className="bento-fill" data-testid="directory-fill-result" role="status">
               {done}
            </span>
         ) : null}
      </>
   );
}

/** Every number about a borrower in words: the three musts first, then the other eight, then when they were worked out. */
export function DirectoryScoreStrip({
   scores,
   user,
   aiAmbition = false
}: {
   scores: DirectoryScores;
   user: DirectoryPerson;
   /** Their ambition number comes from an AI read, not from a host's tap. */
   aiAmbition?: boolean;
}) {
   if (!scores.ready || scores.failed || user.user_role !== 'borrower') return null;
   const row = scores.stored.get(user.id);
   if (!row) {
      return (
         <p className="bento-dim" data-testid="score-strip-empty">
            Numbers not worked out yet
         </p>
      );
   }
   const now = Date.now();
   const ago = agoText(row.computed_at, now);
   const why = outOfDateWhy(row, now, scores.due?.get(user.id));
   const check = (k: CellKey) => {
      const v = row[k];
      const ai = aiAmbition && k === 'ambition';
      const { words, tone } = checkView(k, v, ai);
      return (
         <li
            data-band={band(v)}
            data-cell={k}
            data-must={MUSTS.includes(k) ? k : undefined}
            data-sorted={scores.sortKey === k ? '' : undefined}
            key={k}
         >
            <span>{SORT_LABEL[k]}</span>
            <BentoState tone={tone}>
               {words}
               {v != null && k !== 'gambling' ? <span className="bento-check-n">{v}</span> : null}
               {ai ? (
                  <span className="bento-check-n" data-testid="must-ai">
                     AI read
                  </span>
               ) : null}
            </BentoState>
         </li>
      );
   };
   return (
      <div className="bento-checks" data-testid="score-strip">
         <ul className="bento-checks-must" aria-label="The three musts">
            {MUSTS.map(check)}
         </ul>
         <ul aria-label="Other checks" data-testid="row-dots">
            {OTHERS.map(check)}
         </ul>
         <p className="bento-dim">
            {ago ? `Worked out ${ago}` : null}
            {why === 'old_rules' ? ', old rules' : why === 'changed' ? ', needs update' : null}
         </p>
      </div>
   );
}

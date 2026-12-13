'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { BOX } from '@/app/admin/scorecard/scorecardLook';
import { agoText, band, type CellKey } from '@/app/admin/scorecard/scorecardModel';
import {
   CELL_KEYS,
   computeScorecardFor,
   fillQueue,
   outOfDateWhy,
   readStoredScorecards,
   saveScorecard,
   type SortDirection,
   sortDirectory,
   type SortKey,
   type StoredScorecard,
   toStoredRow
} from '@/app/admin/scorecard/scorecardStore';

// Admin → Users: the borrower scorecard numbers on each borrower's row, "Sort by" one of them, and "Update numbers"
// to work out the missing or old ones. Team only, never shown to a borrower. The numbers come from
// public.borrower_scorecards (scorecardStore.ts); the rules that make them are only in scorecardModel.ts. If the
// stored numbers cannot be read, none of this shows and the tab works as before.

type DirectoryPerson = { id: string; user_role?: string | null };

/** "Sort by" choices, in this order, with the card's names. */
const SORT_LABEL: Record<CellKey, string> = {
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

/** The short names on a row's strip. */
const SHORT_LABEL: Record<CellKey, string> = {
   gambling: 'Gambling',
   job: 'Job',
   ambition: 'Ambition',
   income_proof: 'Income',
   adds_up: 'Story',
   answers: 'Answers',
   call: 'Call',
   identity: 'ID',
   accounts: 'Accounts',
   fraud: 'Fraud',
   repays: 'Repays'
};

const MUSTS: CellKey[] = ['gambling', 'job', 'ambition'];
const OTHERS: CellKey[] = CELL_KEYS.filter((k) => !MUSTS.includes(k));

export type FillState =
   | { status: 'idle' }
   | { status: 'running'; at: number; total: number; worked: number; unread: number }
   | { status: 'done' | 'stopped' | 'save_failed'; total: number; worked: number; unread: number };

export interface DirectoryScores {
   /** False until the stored numbers have been read; true for good after a failed read (nothing shows). */
   ready: boolean;
   failed: boolean;
   stored: ReadonlyMap<string, StoredScorecard>;
   reload: () => void;
   sortKey: SortKey;
   setSortKey: (key: SortKey) => void;
   direction: SortDirection;
   setDirection: (d: SortDirection) => void;
   /** The list in the chosen order (untouched for "Newest first" or when the numbers could not be read). */
   sort: <T extends DirectoryPerson>(users: T[]) => T[];
   /** For "Showing X of Y users · …". */
   sortText: string;
   fill: FillState;
   startFill: (users: DirectoryPerson[]) => void;
   stopFill: () => void;
}

/** The stored numbers for the Users tab. `active` = the Users tab is showing: read once then; leaving it stops a fill. */
export function useDirectoryScores(active: boolean): DirectoryScores {
   const [stored, setStored] = useState<Map<string, StoredScorecard>>(() => new Map());
   const [ready, setReady] = useState(false);
   const [failed, setFailed] = useState(false);
   const [sortKey, setSortKey] = useState<SortKey>('newest');
   const [direction, setDirection] = useState<SortDirection>('high');
   const [fill, setFill] = useState<FillState>({ status: 'idle' });
   const asked = useRef(false);
   const mounted = useRef(true);
   /** The run that is allowed to go on; anything else stops after the person it is on. */
   const run = useRef(0);

   const reload = useCallback(() => {
      void readStoredScorecards().then((rows) => {
         if (!mounted.current) return;
         setStored(rows ?? new Map());
         setFailed(rows === null);
         setReady(true);
      });
   }, []);

   useEffect(() => {
      mounted.current = true;
      return () => {
         mounted.current = false;
         run.current += 1;
      };
   }, []);

   useEffect(() => {
      if (active && !asked.current) {
         asked.current = true;
         reload();
      }
      // Leaving the Users tab stops a fill (after the person it is on).
      if (!active) run.current += 1;
   }, [active, reload]);

   const stopFill = useCallback(() => {
      run.current += 1;
   }, []);

   // IMPORTANT: one person at a time, and only when someone clicks. Each person's risk check refreshes their risk
   // score when it is more than 6 hours old (migration 20261213170000_risk_score_refresh_on_check). That is plain
   // SQL and sends nothing, but it is real work on a small database, so people are never worked out in parallel.
   const startFill = useCallback((users: DirectoryPerson[]) => {
      const queue = users.map((u) => u.id);
      if (!queue.length) return;
      run.current += 1;
      const me = run.current;
      const going = () => mounted.current && run.current === me;
      void (async () => {
         let worked = 0;
         let unread = 0;
         const total = queue.length;
         for (let i = 0; i < total; i += 1) {
            if (!going()) {
               if (mounted.current) setFill({ status: 'stopped', total, worked, unread });
               return;
            }
            setFill({ status: 'running', at: i + 1, total, worked, unread });
            const id = queue[i];
            const { card, complete } = await computeScorecardFor(id);
            if (!card || !complete) {
               unread += 1;
               continue;
            }
            if (!(await saveScorecard(id, card))) {
               // Most likely nothing can be saved right now (signed out, or the table is not there): stop here.
               if (mounted.current) setFill({ status: 'save_failed', total, worked, unread });
               return;
            }
            worked += 1;
            const row: StoredScorecard = { ...toStoredRow(id, card), computed_at: new Date().toISOString() };
            if (mounted.current) setStored((prev) => new Map(prev).set(id, row));
         }
         if (mounted.current) setFill({ status: run.current === me ? 'done' : 'stopped', total, worked, unread });
         if (run.current === me) run.current += 1;
      })();
   }, []);

   const usable = ready && !failed;
   const sort = useCallback(
      <T extends DirectoryPerson>(users: T[]): T[] => (usable ? sortDirectory(users, stored, sortKey, direction) : users),
      [usable, stored, sortKey, direction]
   );
   const sortText =
      usable && sortKey !== 'newest'
         ? `sorted by ${SORT_LABEL[sortKey]}, ${direction === 'high' ? 'highest' : 'lowest'} first · people with no number last`
         : 'newest first';

   return { ready, failed, stored, reload, sortKey, setSortKey, direction, setDirection, sort, sortText, fill, startFill, stopFill };
}

/** "Sort by" in the Users filter bar, plus Highest first / Lowest first once a number is chosen. */
export function DirectorySortControl({ scores }: { scores: DirectoryScores }) {
   if (!scores.ready || scores.failed) return null;
   return (
      <span className="flex items-center gap-2">
         <label className="flex items-center gap-2 text-sm font-black text-[#a89bb8]">
            Sort by
            <select
               className="rounded-full border border-[#3d1f6e] bg-[#241044] px-3 py-1.5 text-sm font-black text-white"
               data-testid="directory-sort"
               onChange={(e) => scores.setSortKey(e.target.value as SortKey)}
               value={scores.sortKey}
            >
               <option value="newest">Newest first</option>
               {CELL_KEYS.map((k) => (
                  <option key={k} value={k}>
                     {SORT_LABEL[k]}
                  </option>
               ))}
            </select>
         </label>
         {scores.sortKey !== 'newest' ? (
            <button
               className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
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

/** "Update numbers (N)": works out the people shown whose numbers are missing or out of date, one at a time. */
export function DirectoryFillButton({ scores, users }: { scores: DirectoryScores; users: DirectoryPerson[] }) {
   const { fill } = scores;
   if (!scores.ready || scores.failed) return null;
   const queue = fillQueue(users, scores.stored, Date.now());
   const done =
      fill.status === 'done' || fill.status === 'stopped'
         ? `${fill.status === 'done' ? 'Done' : 'Stopped'}: ${fill.worked} worked out, ${fill.unread} could not be read`
         : fill.status === 'save_failed'
           ? `Stopped: could not save the numbers (${fill.worked} worked out before that)`
           : null;
   return (
      <>
         {fill.status === 'running' ? (
            <span className="flex items-center gap-2 text-sm font-black text-white" data-testid="directory-fill-running">
               Working out {fill.at} of {fill.total} …
               <button
                  className="rounded-full bg-[#34234f] px-4 py-1.5 text-sm font-black text-white"
                  data-testid="directory-fill-stop"
                  onClick={scores.stopFill}
                  type="button"
               >
                  Stop
               </button>
            </span>
         ) : (
            <button
               className={`rounded-full px-4 py-1.5 text-sm font-black ${queue.length ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
               data-testid="directory-fill"
               disabled={!queue.length}
               onClick={() => scores.startFill(queue)}
               type="button"
            >
               {queue.length ? `Update numbers (${queue.length})` : 'Numbers up to date'}
            </button>
         )}
         {fill.status === 'running' ? (
            <span className="basis-full text-sm font-bold text-[#a89bb8]">Keep this tab open. Each person takes a few seconds.</span>
         ) : done ? (
            <span className="basis-full text-sm font-bold text-[#a89bb8]" data-testid="directory-fill-result">
               {done}
            </span>
         ) : null}
      </>
   );
}

/** The numbers under a borrower's name: the three musts, a divider, the other eight, then when they were worked out. */
export function DirectoryScoreStrip({ scores, user }: { scores: DirectoryScores; user: DirectoryPerson }) {
   if (!scores.ready || scores.failed || user.user_role !== 'borrower') return null;
   const row = scores.stored.get(user.id);
   if (!row) {
      return (
         <p className="mt-1 text-xs font-bold text-[#8c7fa3]" data-testid="score-strip-empty">
            Numbers not worked out yet
         </p>
      );
   }
   const now = Date.now();
   const ago = agoText(row.computed_at, now);
   const oldRules = outOfDateWhy(row, now) === 'old_rules';
   const box = (k: CellKey) => {
      const v = row[k];
      const ring = scores.sortKey === k ? 'ring-2 ring-[#8336f0]' : '';
      return (
         <span className="inline-flex items-center gap-1" data-cell={k} key={k}>
            <span className="text-[11px] font-bold text-[#8c7fa3]">{SHORT_LABEL[k]}</span>
            <span
               className={`grid h-5 min-w-[1.75rem] place-items-center rounded-md px-1 text-xs font-black tabular-nums ${BOX[band(v)]} ${ring}`}
               data-band={band(v)}
            >
               {v == null ? '–' : v}
            </span>
         </span>
      );
   };
   return (
      <div className="mt-1.5 flex items-center gap-2.5 overflow-x-auto whitespace-nowrap pb-0.5" data-testid="score-strip">
         {MUSTS.map(box)}
         <span aria-hidden="true" className="h-4 w-px shrink-0 bg-[#3d1f6e]" />
         {OTHERS.map(box)}
         <span className="text-[11px] font-bold text-[#8c7fa3]">
            {ago ? `worked out ${ago}` : null}
            {oldRules ? ' · old rules' : null}
         </span>
      </div>
   );
}

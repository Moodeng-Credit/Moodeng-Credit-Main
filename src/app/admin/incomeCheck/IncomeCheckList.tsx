import { useCallback, useEffect, useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import '@/app/admin/incomeCheck/incomeCheck.css';
import { fetchIncomeChecks } from '@/app/admin/incomeCheck/incomeCheckApi';
import {
   bkkWhen,
   filterCounts,
   type FilterKey,
   FILTERS,
   type IncomeCheckRow,
   inFilter,
   peso
} from '@/app/admin/incomeCheck/incomeCheckModel';
import { PageIcon } from '@/app/admin/PageIcon';

// Admin → Risk → Income check (/admin/income-checks): everyone who finished the income questions, needs-a-
// person first, then newest (the server's order). Read only; a row opens /admin/income-checks/:id.

export function IncomeCheckRows({ rows, now = Date.now() }: { rows: IncomeCheckRow[]; now?: number }) {
   return (
      <>
         <div className="ic-qhead">
            <span>Applicant</span>
            <span>Finished</span>
            <span>Said → shown</span>
            <span className="ic-num">Left over</span>
            <span>Flags</span>
            <span>Tier</span>
            <span className="ic-r-status">Status</span>
         </div>
         {rows.map((r) => {
            const nFlags = r.flags.length;
            const nHolds = r.holds.length;
            return (
               <Link
                  key={r.id}
                  to={`/admin/income-checks/${r.id}`}
                  className="ic-row"
                  data-testid={`row-${r.id}`}
                  data-status={r.status.key}
               >
                  <span className="ic-r-name">
                     <b>{r.handle}</b>
                     <small>{r.work ?? 'Work not saved'}</small>
                  </span>
                  <span className="ic-r-when">{bkkWhen(r.finishedAt, now)}</span>
                  <span className="ic-r-income">
                     <span className="ic-cap">Said → shown</span>
                     {r.outcome === 'not_yet' && !r.saidLabel ? (
                        <span className="ic-dim">No income</span>
                     ) : (
                        <>
                           {r.saidLabel ?? '—'}
                           <span className="ic-arrow">→</span>
                           {r.shownPhp != null ? (
                              <b className={r.mismatch ? 'ic-mis' : undefined} data-testid="shown">
                                 {peso(r.shownPhp)}
                                 {r.mismatch ? ' ≠' : ''}
                              </b>
                           ) : (
                              <span className="ic-dim">not read</span>
                           )}
                        </>
                     )}
                  </span>
                  <span className="ic-r-left ic-num">
                     <span className="ic-cap">Left over</span>
                     {r.leftOver == null ? (
                        <span className="ic-dim">—</span>
                     ) : (
                        <span className={`ic-left-${r.leftOver <= 0 ? 'bad' : r.leftOver < 4000 ? 'warn' : 'ok'}`}>{peso(r.leftOver)}</span>
                     )}
                  </span>
                  <span className="ic-r-flags ic-flags">
                     {nHolds ? <span className="ic-flag bad">{`${nHolds} hold${nHolds === 1 ? '' : 's'}`}</span> : null}
                     {nFlags ? (
                        <span className="ic-flag warn" data-testid="flag-count">{`${nFlags} flag${nFlags === 1 ? '' : 's'}`}</span>
                     ) : null}
                  </span>
                  <span className="ic-r-group">
                     <span className="ic-cap">Tier</span>
                     {r.groupLabel ?? '—'}
                     {r.tier ? <small>band {r.tier}</small> : null}
                  </span>
                  <span className="ic-r-status">
                     <span className={`ic-pill ${r.status.tone}`} data-testid="status">
                        {r.status.label}
                     </span>
                  </span>
               </Link>
            );
         })}
      </>
   );
}

export default function IncomeCheckList() {
   const [rows, setRows] = useState<IncomeCheckRow[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [filter, setFilter] = useState<FilterKey>('all');

   const load = useCallback(async () => {
      setError(null);
      try {
         setRows(await fetchIncomeChecks());
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not load');
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);

   const counts = useMemo(() => filterCounts(rows ?? []), [rows]);
   const shown = useMemo(() => (rows ?? []).filter((r) => inFilter(r, filter)), [rows, filter]);

   return (
      <div className="ic ic-embedded" data-view="queue">
         <div className="ic-wrap">
            <h1 className="ic-h1">
               <PageIcon tab="income-checks" />
               Income check
            </h1>
            <p className="ic-sub">
               What each applicant said and sent in the income questions, and where the rules put them. Times are Bangkok time.
            </p>
            <div className="ic-chips" role="group" aria-label="Filter">
               {FILTERS.map(([key, label]) => (
                  <button
                     key={key}
                     type="button"
                     className="ic-chip"
                     aria-pressed={filter === key}
                     data-testid={`chip-${key}`}
                     onClick={() => setFilter(key)}
                  >
                     {label}
                     <b>{rows ? counts[key] : ''}</b>
                  </button>
               ))}
            </div>
            <div className="ic-card ic-queue">
               {error ? (
                  <div className="ic-empty ic-error" data-testid="error" role="alert">
                     <b>Could not load</b>
                     {error}
                     <br />
                     <button type="button" className="ic-btn-q" onClick={() => void load()}>
                        Try again
                     </button>
                  </div>
               ) : !rows ? (
                  <div className="ic-empty" data-testid="loading">
                     Loading…
                  </div>
               ) : !shown.length ? (
                  <div className="ic-empty" data-testid="empty">
                     {rows.length ? (
                        <>
                           <b>Nothing here</b>No applicants under this filter.
                        </>
                     ) : (
                        <>
                           <b>All caught up</b>No one has finished the income questions yet. New applicants show up here as soon as they
                           finish.
                        </>
                     )}
                  </div>
               ) : (
                  <IncomeCheckRows rows={shown} />
               )}
            </div>
         </div>
      </div>
   );
}

'use client';

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { ChevronDown } from 'lucide-react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { RecentChangesFeed } from '@/app/admin/AdminHistory';
import type { MoneyLoan } from '@/app/admin/adminHomeModel';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import '@/app/admin/bento/bento.css';
import '@/app/admin/bento/users.css';
import { activeDirectoryFilterCount } from '@/app/admin/directoryLayout';
import { countsLate, type LoanLabels, MONEY_VIEW, NO_LABELS, NOT_COUNTED_VIEW, type NotCountedKind } from '@/app/admin/loanLabels';
import { closedByUs } from '@/app/admin/oldLoanPlans';
import { PageIcon } from '@/app/admin/PageIcon';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { DirectoryCompare } from '@/app/admin/scorecard/DirectoryCompare';
import {
   checkView,
   DirectoryFillButton,
   type DirectoryScores,
   DirectorySortControl,
   SORT_LABEL
} from '@/app/admin/scorecard/DirectoryScores';
import { takeTrailScroll } from '@/app/admin/trail/adminTrail';
import type { PersonLinkTrail } from '@/app/admin/trail/PersonLink';
import { countryLabel, formatMoney, isUserVerified } from '@/app/admin/usersDirectory/directoryFormat';
import { inStage, peopleText, stageCounts, stageOrder, stageOrderText, STAGES } from '@/app/admin/usersDirectory/directoryStages';
import {
   directoryTrailLabel,
   type DirectoryView,
   type JoinedFilter,
   NO_FILTERS,
   type PersonRole,
   readDirectoryView,
   type StatusFilter,
   type VerificationFilter,
   writeDirectoryView
} from '@/app/admin/usersDirectory/directoryUrlModel';
import type { ListAge } from '@/app/admin/usersDirectory/listAges';
import ManagePanel, { type ManagePanelHandlers } from '@/app/admin/usersDirectory/ManagePanel';
import PersonRow from '@/app/admin/usersDirectory/PersonRow';
import {
   dueByPerson,
   dueState,
   forTabs,
   lateByMoney,
   lateNames,
   type LateNow,
   lateNow,
   lateOnlyLeftOut,
   lateText,
   type NotCountedLate,
   notCountedLate,
   notCountedNames,
   openLoansOf,
   quietLateCells,
   ROW_COLUMNS,
   type RowCell,
   rowCells,
   tagsByPerson,
   whoFallback,
   withLateCount
} from '@/app/admin/usersDirectory/personRowModel';
import { useNearFaces } from '@/app/admin/usersDirectory/useNearFaces';
import type { PlansByUser } from '@/app/admin/usersDirectory/useOldLoanPlans';

// Admin → Users (/admin/users): stage chips with live counts (Owe now first), who is late right now, and one line per
// person. Their checks and everything we can do are inside Manage. page.tsx passes the data and the handlers;
// everything about how the list looks lives here and in bento/users.css. Team only.

const JOINED_WINDOW_MS: Record<Exclude<JoinedFilter, 'any'>, number> = {
   '24h': 24 * 60 * 60 * 1000,
   '7d': 7 * 24 * 60 * 60 * 1000,
   '30d': 30 * 24 * 60 * 60 * 1000
};

function DirectoryFilter({
   label,
   value,
   onChange,
   children
}: {
   label: string;
   value: string;
   onChange: (value: string) => void;
   children: ReactNode;
}) {
   return (
      <label className="bento-users-filter">
         {label}
         <select value={value} onChange={(event) => onChange(event.target.value)} className="bento-field">
            {children}
         </select>
      </label>
   );
}

const NOT_COUNTED_WORDS = Object.fromEntries(Object.entries(NOT_COUNTED_VIEW).map(([kind, view]) => [kind, view.words])) as Record<
   NotCountedKind,
   string
>;

/** The one number that matters here: how much is late, and whose it is. Loans the team left out are named under it. */
function LateBox({
   late,
   program,
   byMoney,
   notCounted
}: {
   late: LateNow | null;
   program: { people: number; amount: number } | null;
   byMoney: Array<{ money: keyof typeof MONEY_VIEW; amount: number }>;
   notCounted: NotCountedLate | null;
}) {
   return (
      <section aria-label="Late right now" className="bento-box bento-late" data-testid="late-now" data-tone="nori">
         <div>
            <h2>Late right now</h2>
            {late ? (
               <>
                  {late.total != null ? <p className="bento-num">{formatMoney(late.total)}</p> : null}
                  <p className="bento-late-who">
                     <b>{peopleText(late.people.length)}:</b> {lateNames(late.people)}
                  </p>
               </>
            ) : (
               <p className="bento-num">{formatMoney(0)}</p>
            )}
            {late?.total != null && byMoney.length ? (
               <p className="bento-late-who bento-late-more" data-testid="late-by-money">
                  {byMoney.map(({ money, amount }, i) => (
                     <span key={money} title={MONEY_VIEW[money].title}>
                        {i ? ' · ' : ''}
                        <b>{MONEY_VIEW[money].label}</b> {formatMoney(amount)}
                     </span>
                  ))}
               </p>
            ) : null}
            {notCounted ? (
               <p className="bento-late-who bento-late-more ph-no-capture" data-clarity-mask="true" data-testid="late-not-counted">
                  <b>
                     {notCounted.people.length} not counted, {formatMoney(notCounted.total)}:
                  </b>{' '}
                  {notCountedNames(notCounted.people, NOT_COUNTED_WORDS)}
               </p>
            ) : null}
            {program ? (
               <p className="bento-late-who ph-no-capture" data-clarity-mask="true" data-testid="late-program">
                  {formatMoney(program.amount)} of it: {peopleText(program.people)} offered the Mahjid program
               </p>
            ) : null}
         </div>
         <img alt="" height={480} src="/admin/moodeng-late.webp" width={361} />
      </section>
   );
}

export interface UsersDirectoryProps {
   users: AdminDirectoryUser[];
   /** False while the first load is running. */
   loaded: boolean;
   /** A linked search (?q= from a Telegram card): the list shows everyone matching it. */
   search: string;
   onClearSearch: () => void;
   scores: DirectoryScores;
   aiReads: ReadonlyMap<string, AiRead>;
   ages: ReadonlyMap<string, ListAge>;
   /** Everyone's real loans, for due dates and days late. Without them a late row just says "Late". */
   loans?: readonly MoneyLoan[] | null;
   /** Each open loan's labels: whose money it is, and the team's "not counted" mark (loanLabels.ts). */
   loanLabels?: LoanLabels;
   /** Mark one loan as not counted, or (null) count it again. Without it Manage only shows the loans. */
   onMarkLoan?: (loanId: string, kind: NotCountedKind | null) => Promise<unknown>;
   /** Who is in the Mahjid program (their loan money went to a scammer). */
   plans?: PlansByUser;
   /** The person whose Manage panel is open ('' = none). */
   selectedUserId: string;
   onSelectUser: (id: string) => void;
   handlers: ManagePanelHandlers;
}

const NO_PLANS: PlansByUser = new Map();

export default function UsersDirectory({
   users: everyone,
   loaded,
   search,
   onClearSearch,
   scores,
   aiReads,
   ages,
   loans,
   loanLabels = NO_LABELS,
   onMarkLoan,
   plans = NO_PLANS,
   selectedUserId,
   onSelectUser,
   handlers
}: UsersDirectoryProps) {
   // The rows go by every loan. The late number and the Overdue tab go only by the loans that count (not marked by the
   // team): someone late only on a marked loan sits under Owe now, their row saying "not counted".
   const dues = useMemo(() => dueByPerson(loans, Date.now()), [loans]);
   const countedLoans = useMemo(() => (loans ?? []).filter((loan) => countsLate(loan, loanLabels)), [loans, loanLabels]);
   const countedDues = useMemo(() => dueByPerson(countedLoans, Date.now()), [countedLoans]);
   const tags = useMemo(() => tagsByPerson(loans, loanLabels), [loans, loanLabels]);
   const users = useMemo(() => everyone.map((u) => withLateCount(u, dues.get(u.id))), [everyone, dues]);
   const onTab = (user: AdminDirectoryUser): AdminDirectoryUser => forTabs(user, dues.get(user.id), countedDues.get(user.id));
   // The tab, the filters and the order live in the address (directoryUrlModel.ts): a reload, Back and a shared link
   // show the same list. A linked search shows everyone matching it, unless a tab was picked too.
   const location = useLocation();
   const navigate = useNavigate();
   const [params, setParams] = useSearchParams();
   const searching = Boolean(search || params.get('q'));
   const view = readDirectoryView(params, searching);
   const {
      stage,
      role: roleFilter,
      joined: joinedFilter,
      verification: verificationFilter,
      country: countryFilter,
      status: statusFilter
   } = view;
   const show = (change: Partial<DirectoryView>) =>
      setParams(writeDirectoryView(params, { ...view, ...change }, searching), { replace: true });
   // Folds: the dropdown filters and the "Recent changes" feed start closed.
   const [filtersOpen, setFiltersOpen] = useState(false);
   const [recentChangesOpen, setRecentChangesOpen] = useState(false);

   // A search kept while they looked at another tab goes back in the address, so Back finds it again.
   useEffect(() => {
      if (!search || params.get('q')) return;
      const next = new URLSearchParams(params);
      next.set('q', search);
      setParams(next, { replace: true });
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [search, params]);
   // "Show everyone": the search leaves the address too. /admin without it is Home, so this goes to /admin/users.
   const showEveryone = () => {
      onClearSearch();
      const next = writeDirectoryView(params, view, false);
      for (const key of ['q', 'user', 'tab']) next.delete(key);
      navigate({ pathname: '/admin/users', search: next.toString() }, { replace: true });
   };

   // The order is kept with the scores (page.tsx holds them): the address says which, the scores do the sorting.
   const { setSortKey, setDirection } = scores;
   useEffect(() => {
      if (scores.sortKey !== view.sort) setSortKey(view.sort);
      if (scores.direction !== view.direction) setDirection(view.direction);
   }, [scores.sortKey, scores.direction, setSortKey, setDirection, view.sort, view.direction]);

   // A linked person (?user= from a Telegram card) opens on their row: if this tab does not show them, show everyone.
   useEffect(() => {
      if (!selectedUserId) return;
      const person = users.find((u) => u.id === selectedUserId);
      if (person && !inStage(onTab(person), stage)) show({ stage: 'everyone' });
      // Only when the selection changes: a later reload that moves them out of the tab leaves the tab alone.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [selectedUserId]);

   const countryOptions = useMemo(() => {
      const counts = new Map<string, number>();
      users.forEach((user) => {
         const key = user.countryIso ?? 'unknown';
         counts.set(key, (counts.get(key) ?? 0) + 1);
      });
      return [...counts.entries()].sort((first, second) => second[1] - first[1]);
   }, [users]);

   const dropdownCount = activeDirectoryFilterCount({
      joined: joinedFilter,
      verification: verificationFilter,
      country: countryFilter,
      status: statusFilter,
      role: roleFilter
   });
   const clearFilters = () => show(NO_FILTERS);

   // The Filters fold first (the tab counts follow it), then the tab.
   const filtered = users.filter((user) => {
      if (roleFilter !== 'all' && user.user_role !== roleFilter) return false;
      if (joinedFilter !== 'any') {
         const joinedAt = user.created_at ? new Date(user.created_at).getTime() : 0;
         if (!joinedAt || Date.now() - joinedAt > JOINED_WINDOW_MS[joinedFilter]) return false;
      }
      if (verificationFilter === 'verified' && !isUserVerified(user)) return false;
      if (verificationFilter === 'unverified' && isUserVerified(user)) return false;
      if (verificationFilter === 'didit' && user.is_didit !== 'ACTIVE') return false;
      if (verificationFilter === 'world_id' && user.is_world_id !== 'ACTIVE') return false;
      if (countryFilter !== 'all' && (user.countryIso ?? 'unknown') !== countryFilter) return false;
      if (statusFilter !== 'all' && user.account_status !== statusFilter) return false;
      return true;
   });
   const counts = stageCounts(filtered.map(onTab));
   const shown = filtered.filter((user) => inStage(onTab(user), stage));
   const smart = !scores.ready || scores.failed || scores.sortKey === 'newest';
   // Late, but only on loans the team left out of the late number: the row says so quietly, without the pink.
   const quietLate = (user: AdminDirectoryUser): boolean => lateOnlyLeftOut(user, dues.get(user.id), countedDues.get(user.id));
   // Smart order for the tab, then (when a number is chosen in "Sort by") by that number; ties keep the smart order.
   const sorted = scores.sort(stageOrder(shown, stage));
   // Owe now in its smart order: the people who are not late first, the ones late on a left-out loan after them.
   const quietLast = stage === 'owe' && smart && sorted.some(quietLate);
   const ordered = quietLast ? [...sorted.filter((user) => !quietLate(user)), ...sorted.filter(quietLate)] : sorted;
   const stageLabel = STAGES.find((s) => s.key === stage)?.label ?? '';

   const [compare, setCompare] = useState(false);

   const now = Date.now();
   // From everyone loaded, not from this tab. A linked search only loads the people it found, so no total then.
   const showLate = loaded && !search && !compare;
   const late = showLate ? lateNow(users, countedDues, dues.size > 0) : null;
   const lateLeftOut = showLate ? notCountedLate(users, loans, loanLabels, now) : null;
   const lateSplit = late ? lateByMoney(loans, loanLabels, new Set(late.people.map((p) => p.id)), now) : [];
   // Late people we offered the program are still late; the box says how much of it is theirs.
   const offeredLate = late?.people.filter((p) => plans.get(p.id)?.status === 'offered' && countedDues.has(p.id)) ?? [];
   const lateProgram = offeredLate.length
      ? { people: offeredLate.length, amount: offeredLate.reduce((sum, p) => sum + (countedDues.get(p.id)?.lateAmount ?? 0), 0) }
      : null;

   // Sorted by a check: the last column says that check in words, so the order can be understood.
   const sortCheck = smart || scores.sortKey === 'newest' ? null : scores.sortKey;
   const columns = ROW_COLUMNS[stage].map((label, i) => (i === 2 && sortCheck ? SORT_LABEL[sortCheck] : label));
   const cellsOf = (user: AdminDirectoryUser): [RowCell, RowCell, RowCell] => {
      const cells = rowCells(user, stage, dues.get(user.id), now, closedByUs(plans.get(user.id)));
      if (sortCheck) {
         const label = SORT_LABEL[sortCheck];
         const { words, tone } = checkView(sortCheck, scores.stored.get(user.id)?.[sortCheck]);
         cells[2] =
            user.user_role === 'borrower' ? { label, main: words, kind: 'state', tone } : { label, main: 'Not a borrower', kind: 'quiet' };
      }
      return quietLate(user) ? quietLateCells(cells) : cells;
   };

   const list = useRef<HTMLDivElement | null>(null);
   const showRows = loaded && !compare && ordered.length > 0;
   const trail: PersonLinkTrail = { label: directoryTrailLabel(stage, search), ids: ordered.map((user) => user.id) };

   // Back from a person: once the rows are drawn, the page goes to where they were on it.
   const scrollAsked = useRef(false);
   useEffect(() => {
      if (!showRows || scrollAsked.current) return;
      scrollAsked.current = true;
      const y = takeTrailScroll(`${location.pathname}${location.search}`);
      if (y) window.scrollTo(0, y);
   }, [showRows, location.pathname, location.search]);
   const { faces, loader } = useNearFaces(list, showRows ? ordered.map((user) => user.id) : []);

   // A tab picked by a link can be off the side of a phone: bring its chip into view, without moving the page.
   const chips = useRef<HTMLDivElement | null>(null);
   useEffect(() => {
      const row = chips.current;
      const chip = row?.querySelector<HTMLElement>(`[data-stage="${stage}"]`);
      if (!row || !chip) return;
      const [left, right] = [chip.offsetLeft - row.offsetLeft, chip.offsetLeft - row.offsetLeft + chip.offsetWidth];
      if (left < row.scrollLeft || right > row.scrollLeft + row.clientWidth) row.scrollLeft = left - 12;
   }, [stage]);

   const orderLine = `${peopleText(shown.length)} · ${smart ? stageOrderText(stage) : scores.sortText}${quietLast ? ', not counted last' : ''}`;

   return (
      <section className="bento bento-users">
         <div className="bento-users-head">
            <h1>
               <PageIcon tab="users" />
               People
            </h1>
            <DirectorySortControl
               scores={{ ...scores, setSortKey: (sort) => show({ sort }), setDirection: (direction) => show({ direction }) }}
            />
         </div>

         <div aria-label="Which people" className="bento-users-chips" ref={chips} role="group">
            {STAGES.map((s) => (
               <button
                  aria-pressed={stage === s.key}
                  className="bento-chip"
                  data-stage={s.key}
                  data-tone={s.tone === 'danger' && counts[s.key] > 0 ? 'bad' : undefined}
                  key={s.key}
                  onClick={() => show({ stage: s.key })}
                  type="button"
               >
                  {s.label} <b data-count={s.key}>{loaded ? counts[s.key] : '…'}</b>
               </button>
            ))}
         </div>

         <div className="bento-users-tools">
            <button aria-expanded={filtersOpen} className="bento-link" onClick={() => setFiltersOpen((open) => !open)} type="button">
               Filters{dropdownCount ? ` (${dropdownCount})` : ''}
               <ChevronDown aria-hidden size={18} strokeWidth={2.6} />
            </button>
            {scores.ready && !scores.failed ? (
               <button
                  aria-pressed={compare}
                  className="bento-link"
                  data-testid="directory-compare-toggle"
                  onClick={() => setCompare((on) => !on)}
                  type="button"
               >
                  {compare ? 'Back to the list' : 'Compare'}
               </button>
            ) : null}
            <button
               aria-expanded={recentChangesOpen}
               className="bento-link"
               onClick={() => setRecentChangesOpen((open) => !open)}
               type="button"
            >
               Recent changes
               <ChevronDown aria-hidden size={18} strokeWidth={2.6} />
            </button>
            <DirectoryFillButton scores={scores} users={ordered} />
         </div>

         {filtersOpen ? (
            <div className="bento-users-filters">
               <DirectoryFilter label="Role" value={roleFilter} onChange={(value) => show({ role: value as PersonRole })}>
                  <option value="all">All</option>
                  <option value="borrower">Borrowers</option>
                  <option value="lender">Lenders</option>
                  <option value="unset">No role</option>
               </DirectoryFilter>
               <DirectoryFilter label="Joined" value={joinedFilter} onChange={(value) => show({ joined: value as JoinedFilter })}>
                  <option value="any">Any time</option>
                  <option value="24h">Last 24 hours</option>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
               </DirectoryFilter>
               <DirectoryFilter
                  label="Verification"
                  value={verificationFilter}
                  onChange={(value) => show({ verification: value as VerificationFilter })}
               >
                  <option value="all">All</option>
                  <option value="verified">Verified (any)</option>
                  <option value="unverified">Not verified</option>
                  <option value="didit">Didit KYC</option>
                  <option value="world_id">World ID</option>
               </DirectoryFilter>
               <DirectoryFilter label="Country (login IP)" value={countryFilter} onChange={(country) => show({ country })}>
                  <option value="all">All countries</option>
                  {countryOptions.map(([iso, count]) => (
                     <option key={iso} value={iso}>
                        {iso === 'unknown' ? 'Unknown' : countryLabel(iso)} ({count})
                     </option>
                  ))}
               </DirectoryFilter>
               <DirectoryFilter label="Status" value={statusFilter} onChange={(value) => show({ status: value as StatusFilter })}>
                  <option value="all">All</option>
                  <option value="active">Active</option>
                  <option value="blocked">Blocked</option>
                  <option value="banned">Banned</option>
               </DirectoryFilter>
            </div>
         ) : null}

         {/* Seen only when something changed what the list shows; always there to be read out. */}
         <div className="bento-users-line" data-quiet={dropdownCount || search || !smart ? undefined : ''}>
            {search ? (
               <span>
                  Matching “{search}”{' '}
                  <button className="bento-link" onClick={showEveryone} type="button">
                     Show everyone
                  </button>
               </span>
            ) : null}
            <span data-testid="directory-count-line" role="status">
               {loaded ? orderLine : 'Loading people'}
            </span>
            {dropdownCount ? (
               <button className="bento-link" onClick={clearFilters} type="button">
                  Clear filters
               </button>
            ) : null}
         </div>

         {recentChangesOpen ? (
            <div className="bento-users-recent">
               <RecentChangesFeed hideTitle />
            </div>
         ) : null}

         <div className="bento-tray">
            {late || lateLeftOut ? <LateBox byMoney={lateSplit} late={late} notCounted={lateLeftOut} program={lateProgram} /> : null}
            {!loaded ? (
               <div aria-hidden="true" className="bento-users-wait">
                  <span />
                  <span />
                  <span />
                  <span />
               </div>
            ) : null}
            {loaded && compare ? <DirectoryCompare scores={scores} users={ordered} /> : null}
            {showRows ? (
               <>
                  <div aria-hidden="true" className="bento-ur-head">
                     <span>Person</span>
                     {columns.map((label) => (
                        <span key={label}>{label}</span>
                     ))}
                  </div>
                  <div className="bento-users-list" ref={list}>
                     {ordered.map((user) => {
                        const aiRead = aiReads.get(user.id);
                        const open = selectedUserId === user.id;
                        return (
                           <PersonRow
                              cells={cellsOf(user)}
                              face={faces[user.id]}
                              key={user.id}
                              late={dueState(user, dues.get(user.id)) === 'late' && !quietLate(user) ? lateText(dues.get(user.id)) : null}
                              manage={
                                 open ? (
                                    <ManagePanel
                                       age={ages.get(user.id)}
                                       aiRead={aiRead}
                                       loans={openLoansOf(loans, user.id, loanLabels, now)}
                                       onMarkLoan={onMarkLoan}
                                       plan={plans.get(user.id)}
                                       scores={scores}
                                       user={user}
                                       {...handlers}
                                    />
                                 ) : null
                              }
                              onToggleManage={() => onSelectUser(open ? '' : user.id)}
                              open={open}
                              plan={plans.get(user.id)}
                              tags={tags.get(user.id)}
                              trail={trail}
                              user={user}
                              who={aiRead?.who ?? whoFallback(user, now)}
                           />
                        );
                     })}
                  </div>
               </>
            ) : null}
            {loaded && !compare && !ordered.length ? (
               <p className="bento-box bento-users-none">
                  {dropdownCount || search ? 'Nobody matches.' : `Nobody in “${stageLabel}” right now.`}
               </p>
            ) : null}
         </div>
         {loader}
      </section>
   );
}

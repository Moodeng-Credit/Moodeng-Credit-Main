'use client';

import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { RecentChangesFeed } from '@/app/admin/AdminHistory';
import type { AdminDirectoryUser } from '@/app/admin/adminSupabase';
import { activeDirectoryFilterCount, type NeedsYouChip } from '@/app/admin/directoryLayout';
import type { AiRead } from '@/app/admin/scorecard/aiReads';
import { DirectoryCompare } from '@/app/admin/scorecard/DirectoryCompare';
import { DirectoryFillButton, type DirectoryScores, DirectorySortControl } from '@/app/admin/scorecard/DirectoryScores';
import { EmptyPanel } from '@/app/admin/usersDirectory/DirectoryBits';
import { countryLabel, isUserVerified } from '@/app/admin/usersDirectory/directoryFormat';
import {
   DEFAULT_STAGE,
   inStage,
   peopleText,
   stageCounts,
   type StageKey,
   stageOrder,
   stageOrderText,
   STAGES
} from '@/app/admin/usersDirectory/directoryStages';
import type { ListAge } from '@/app/admin/usersDirectory/listAges';
import ManagePanel, { type ManagePanelHandlers } from '@/app/admin/usersDirectory/ManagePanel';
import PersonRow from '@/app/admin/usersDirectory/PersonRow';
import { ROW_GRID } from '@/app/admin/usersDirectory/personRowModel';

// Admin → Users (/admin/users): stage tabs with live counts (Owe now first), one tidy line per person, the stored
// scorecard numbers as three must boxes and eight dots, and the unchanged Manage panel. page.tsx passes the data and
// the handlers; everything about how the list looks lives here. Team only.

type PersonRole = 'all' | 'borrower' | 'lender' | 'unset';
type JoinedFilter = 'any' | '24h' | '7d' | '30d';
type VerificationFilter = 'all' | 'verified' | 'unverified' | 'didit' | 'world_id';
type StatusFilter = 'all' | 'active' | 'blocked' | 'banned';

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
      <label className="grid gap-2 text-sm font-black uppercase tracking-wide text-[#a89bb8]">
         {label}
         <select
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className="h-14 rounded-2xl border border-[#3d1f6e] bg-[#241044] px-4 text-lg font-bold normal-case tracking-normal text-white"
         >
            {children}
         </select>
      </label>
   );
}

export interface UsersDirectoryProps {
   users: AdminDirectoryUser[];
   /** False while the first load is running. */
   loaded: boolean;
   /** A linked search (?q= from a Telegram card): the list shows everyone matching it. */
   search: string;
   onClearSearch: () => void;
   needsYou: NeedsYouChip[];
   onOpenTab: (tab: NonNullable<NeedsYouChip['tab']>) => void;
   scores: DirectoryScores;
   aiReads: ReadonlyMap<string, AiRead>;
   ages: ReadonlyMap<string, ListAge>;
   /** The person whose Manage panel is open ('' = none). */
   selectedUserId: string;
   onSelectUser: (id: string) => void;
   handlers: ManagePanelHandlers;
}

export default function UsersDirectory({
   users,
   loaded,
   search,
   onClearSearch,
   needsYou,
   onOpenTab,
   scores,
   aiReads,
   ages,
   selectedUserId,
   onSelectUser,
   handlers
}: UsersDirectoryProps) {
   const [stage, setStage] = useState<StageKey>(DEFAULT_STAGE);
   const [roleFilter, setRoleFilter] = useState<PersonRole>('all');
   const [joinedFilter, setJoinedFilter] = useState<JoinedFilter>('any');
   const [verificationFilter, setVerificationFilter] = useState<VerificationFilter>('all');
   const [countryFilter, setCountryFilter] = useState('all');
   const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
   // Folds: the dropdown filters and the "Recent changes" feed start closed.
   const [filtersOpen, setFiltersOpen] = useState(false);
   const [recentChangesOpen, setRecentChangesOpen] = useState(false);
   /** People whose 11 numbers are shown in full under their row. */
   const [detailOpen, setDetailOpen] = useState<ReadonlySet<string>>(() => new Set());

   // A linked search must never be hidden by a tab: show everyone matching it.
   useEffect(() => {
      if (search) setStage('everyone');
   }, [search]);

   // A linked person (?user= from a Telegram card) opens on their row: if this tab does not show them, show everyone.
   useEffect(() => {
      if (!selectedUserId) return;
      const person = users.find((u) => u.id === selectedUserId);
      if (person && !inStage(person, stage)) setStage('everyone');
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
   const clearFilters = () => {
      setRoleFilter('all');
      setJoinedFilter('any');
      setVerificationFilter('all');
      setCountryFilter('all');
      setStatusFilter('all');
   };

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
   const counts = stageCounts(filtered);
   const shown = filtered.filter((user) => inStage(user, stage));
   // Smart order for the tab, then (when a number is chosen in "Sort by") by that number; ties keep the smart order.
   const ordered = scores.sort(stageOrder(shown, stage));
   const smart = !scores.ready || scores.failed || scores.sortKey === 'newest';
   const stageLabel = STAGES.find((s) => s.key === stage)?.label ?? '';

   const [compare, setCompare] = useState(false);
   const toggleDetail = (id: string) =>
      setDetailOpen((prev) => {
         const next = new Set(prev);
         if (next.has(id)) next.delete(id);
         else next.add(id);
         return next;
      });

   return (
      <section className="space-y-4">
         <h2 className="sr-only">User directory</h2>
         <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm font-black uppercase tracking-wide text-[#a89bb8]">Needs you</span>
            {needsYou.map((chip) => {
               const chipClass = `rounded-full px-4 py-1.5 text-sm font-black ${chip.tone === 'danger' ? 'bg-red-900/50 text-red-300' : chip.tone === 'warning' ? 'bg-amber-900/50 text-amber-300' : 'bg-purple-900/50 text-purple-300'}`;
               const chipTab = chip.tab;
               return chipTab ? (
                  <button key={chip.id} type="button" onClick={() => onOpenTab(chipTab)} className={chipClass}>
                     {chip.label} {chip.count} →
                  </button>
               ) : (
                  <span key={chip.id} className={chipClass}>
                     {chip.label} {chip.count}
                  </span>
               );
            })}
            {!needsYou.length ? (
               <span className="text-sm font-bold text-[#a89bb8]">{loaded ? 'Nothing right now.' : 'Loading…'}</span>
            ) : null}
         </div>

         <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-4">
            {search ? (
               <p className="mb-3 text-sm font-bold text-[#c9bde0]">
                  Matching “{search}” ·{' '}
                  <button type="button" onClick={onClearSearch} className="font-black text-[#8336f0] underline">
                     Show everyone
                  </button>
               </p>
            ) : null}
            <div aria-label="Which people" className="flex flex-wrap items-center gap-2" role="tablist">
               {STAGES.map((s) => {
                  const active = stage === s.key;
                  const n = counts[s.key];
                  return (
                     <button
                        aria-selected={active}
                        className={`flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-black ${active ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
                        data-stage={s.key}
                        key={s.key}
                        onClick={() => setStage(s.key)}
                        role="tab"
                        type="button"
                     >
                        {s.label}
                        <span
                           className={`tabular-nums ${active ? 'text-white' : s.tone === 'danger' && n > 0 ? 'text-red-300' : 'text-[#8c7fa3]'}`}
                           data-count={s.key}
                        >
                           {loaded ? n : '…'}
                        </span>
                     </button>
                  );
               })}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#2a1453] pt-3">
               <DirectorySortControl scores={scores} />
               <button
                  type="button"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((open) => !open)}
                  className={`rounded-full border border-[#3d1f6e] px-4 py-1.5 text-sm font-black ${dropdownCount ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
               >
                  Filters{dropdownCount ? ` (${dropdownCount})` : ''} {filtersOpen ? '▴' : '▾'}
               </button>
               {scores.ready && !scores.failed ? (
                  <button
                     aria-pressed={compare}
                     className={`rounded-full border border-[#3d1f6e] px-4 py-1.5 text-sm font-black ${compare ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
                     data-testid="directory-compare-toggle"
                     onClick={() => setCompare((on) => !on)}
                     type="button"
                  >
                     Compare
                  </button>
               ) : null}
               <DirectoryFillButton scores={scores} users={ordered} />
            </div>
            <div className={filtersOpen ? 'mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5' : 'hidden'}>
               <DirectoryFilter label="Role" value={roleFilter} onChange={(value) => setRoleFilter(value as PersonRole)}>
                  <option value="all">All</option>
                  <option value="borrower">Borrowers</option>
                  <option value="lender">Lenders</option>
                  <option value="unset">No role</option>
               </DirectoryFilter>
               <DirectoryFilter label="Joined" value={joinedFilter} onChange={(value) => setJoinedFilter(value as JoinedFilter)}>
                  <option value="any">Any time</option>
                  <option value="24h">Last 24 hours</option>
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
               </DirectoryFilter>
               <DirectoryFilter
                  label="Verification"
                  value={verificationFilter}
                  onChange={(value) => setVerificationFilter(value as VerificationFilter)}
               >
                  <option value="all">All</option>
                  <option value="verified">Verified (any)</option>
                  <option value="unverified">Not verified</option>
                  <option value="didit">Didit KYC</option>
                  <option value="world_id">World ID</option>
               </DirectoryFilter>
               <DirectoryFilter label="Country (login IP)" value={countryFilter} onChange={setCountryFilter}>
                  <option value="all">All countries</option>
                  {countryOptions.map(([iso, count]) => (
                     <option key={iso} value={iso}>
                        {iso === 'unknown' ? 'Unknown' : countryLabel(iso)} ({count})
                     </option>
                  ))}
               </DirectoryFilter>
               <DirectoryFilter label="Status" value={statusFilter} onChange={(value) => setStatusFilter(value as StatusFilter)}>
                  <option value="all">All</option>
                  <option value="active">Active</option>
                  <option value="blocked">Blocked</option>
                  <option value="banned">Banned</option>
               </DirectoryFilter>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-[#a89bb8]">
               <span data-testid="directory-count-line">
                  {peopleText(shown.length)} · {smart ? stageOrderText(stage) : scores.sortText}
               </span>
               {dropdownCount ? (
                  <button type="button" onClick={clearFilters} className="font-black text-[#c9a7ff] underline">
                     Clear filters
                  </button>
               ) : null}
            </div>
         </div>

         <div>
            <button
               type="button"
               aria-expanded={recentChangesOpen}
               onClick={() => setRecentChangesOpen((open) => !open)}
               className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] px-4 py-2.5 text-left"
            >
               <span className="text-base font-black text-white">Recent changes {recentChangesOpen ? '▴' : '▾'}</span>
               <span className="text-sm font-bold text-[#a89bb8]">The last 20 things that changed on any account.</span>
            </button>
            {recentChangesOpen ? (
               <div className="mt-2">
                  <RecentChangesFeed hideTitle />
               </div>
            ) : null}
         </div>

         <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a]">
            {!loaded ? <EmptyPanel message="Loading user directory from Supabase..." /> : null}
            {loaded && compare ? <DirectoryCompare scores={scores} users={ordered} /> : null}
            {loaded && !compare && ordered.length ? (
               <div
                  aria-hidden="true"
                  className={`sticky top-[115px] z-20 hidden rounded-t-3xl border-b border-[#2a1453] bg-[#1c0a3a] px-4 py-2 text-[11px] font-black uppercase tracking-wide text-[#8c7fa3] ${ROW_GRID}`}
               >
                  <span className="pl-[3.25rem]">Person</span>
                  <span className="text-right">Loans</span>
                  <span>The three musts</span>
                  <span>Other checks</span>
                  {/* Holds the Manage column's width so the header lines up with the rows. */}
                  <span className="invisible rounded-xl px-4 text-sm normal-case tracking-normal">Manage ▾</span>
               </div>
            ) : null}
            {loaded && !compare
               ? ordered.map((user) => (
                    <PersonRow
                       age={ages.get(user.id)}
                       aiRead={aiReads.get(user.id)}
                       detailOpen={detailOpen.has(user.id)}
                       key={user.id}
                       manage={<ManagePanel user={user} {...handlers} />}
                       onToggleDetail={() => toggleDetail(user.id)}
                       onToggleManage={() => onSelectUser(selectedUserId === user.id ? '' : user.id)}
                       open={selectedUserId === user.id}
                       scores={scores}
                       user={user}
                    />
                 ))
               : null}
            {loaded && !compare && !ordered.length ? (
               <EmptyPanel message={dropdownCount ? 'No users match these filters.' : `No one in “${stageLabel}” right now.`} />
            ) : null}
         </div>
      </section>
   );
}

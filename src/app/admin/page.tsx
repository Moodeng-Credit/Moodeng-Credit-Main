'use client';

import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';

import { useSelector } from 'react-redux';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { useIsFundingAdmin } from '@/hooks/useIsFundingAdmin';

import AdminHome from '@/app/admin/AdminHome';
import { bareAdminTab, bareAdminTarget, dailyCheckResult, type MoneyLoan } from '@/app/admin/adminHomeModel';
import { type AdminTab, adminTabPath, isAdminTab, navGroups, retiredTabTarget } from '@/app/admin/adminNav';
import { forget, openPageCache, recall, remember } from '@/app/admin/adminPageCache';
import AdminSearch from '@/app/admin/AdminSearch';
import { TAB_HINTS } from '@/app/admin/adminSearchHints';
import type { AdminSearchResult } from '@/app/admin/adminSearchModel';
import AdminShell from '@/app/admin/AdminShell';
import AgenciesSection from '@/app/admin/AgenciesSection';
import AudienceHub from '@/app/admin/AudienceHub';
import CallApprovalsSection from '@/app/admin/CallApprovalsSection';
import {
   ApprovalFunnelChart,
   LoansFlowChart,
   MoneyOutChart,
   MoneyTodayCard,
   RequestsFlowChart,
   UsersStagesChart
} from '@/app/admin/charts/lazyCharts';
import ClaudeReadsSection from '@/app/admin/claudeReads/ClaudeReadsSection';
import ReaderStrip from '@/app/admin/claudeReads/ReaderStrip';
import ClaudeRulesSection from '@/app/admin/claudeRules/ClaudeRulesSection';
import CollectSection from '@/app/admin/collect/CollectSection';
import { lateGroup } from '@/app/admin/collect/lateItems';
import { useLateCounts } from '@/app/admin/collect/useLateCounts';
import CostSection from '@/app/admin/CostSection';
import { type EmptyTwin, hideEmptyTwins, loadEmptyTwins } from '@/app/admin/emptyTwins';
import FilloutSection from '@/app/admin/FilloutSection';
import FraudSection from '@/app/admin/FraudSection';
import { homeChipCounts } from '@/app/admin/home/homeWorkModel';
import { useHomeWork } from '@/app/admin/home/homeWorkStore';
import RequestsWaiting from '@/app/admin/home/RequestsWaiting';
import IdPayoutWalletPanel from '@/app/admin/IdPayoutWalletPanel';
import IncomeCheckList from '@/app/admin/incomeCheck/IncomeCheckList';
import IndonesiaContactCard from '@/app/admin/IndonesiaContactCard';
import {
   countsLate,
   loadLoanLabels,
   type LoanLabels,
   NO_LABELS,
   NOT_COUNTED_VIEW,
   type NotCountedKind,
   setLoanNotCounted
} from '@/app/admin/loanLabels';
import LoanRequestDetail from '@/app/admin/LoanRequestDetail';
import NewApplicantsSection from '@/app/admin/NewApplicantsSection';
import NextLoanSection from '@/app/admin/NextLoanSection';
import OldLoanPlansSection from '@/app/admin/OldLoanPlansSection';
import { PageIcon } from '@/app/admin/PageIcon';
import RejectedSection from '@/app/admin/RejectedSection';
import RemoveLoanRequestDialog from '@/app/admin/RemoveLoanRequestDialog';
import RequestPipelineSection from '@/app/admin/RequestPipelineSection';
import { useDirectoryScores } from '@/app/admin/scorecard/DirectoryScores';
import PaidServicesSection from '@/app/admin/services/PaidServicesSection';
import StuckPeopleSection from '@/app/admin/stuck/StuckPeopleSection';
import ToolsSection from '@/app/admin/ToolsSection';
import { AdminLiveProvider, useAdminLiveReload } from '@/app/admin/useAdminLive';
import { formatMoney } from '@/app/admin/usersDirectory/directoryFormat';
import { dueByPerson, forTabs, withLateCount } from '@/app/admin/usersDirectory/personRowModel';
import { useAiReads } from '@/app/admin/usersDirectory/useAiReads';
import { useListAges } from '@/app/admin/usersDirectory/useListAges';
import { useOldLoanPlans } from '@/app/admin/usersDirectory/useOldLoanPlans';
import UsersDirectory from '@/app/admin/usersDirectory/UsersDirectory';
import WaltPayoutCard from '@/app/admin/WaltPayoutCard';
import type { RootState } from '@/store/store';

import {
   type AdminDirectoryUser,
   type AdminIntegrityRun,
   type AdminLoanRequest,
   type AdminUser,
   banUser,
   getAdminHomeLoans,
   getCurrentAdmin,
   getLatestAdminIntegrityRun,
   listAdminDirectoryUsers,
   listAdminLoanRequests,
   logAdminAction,
   resetUserMfa,
   upsertAccountRestrictionByUserId
} from './adminSupabase';
import AffiliatePayoutsSection from './AffiliatePayoutsSection';
import AiBrainSection from './AiBrainSection';
import AiRulesSection from './AiRulesSection';
import BillsSection from './BillsSection';
import BorrowerContactsSection from './BorrowerContactsSection';
import CampaignsSection from './CampaignsSection';
import CreatorApplicationsSection from './CreatorApplicationsSection';
import CreditLineSection from './CreditLineSection';
import EmailUsersSection from './EmailUsersSection';
import IncomeDocsSection from './IncomeDocsSection';
import InterestRefundsSection from './InterestRefundsSection';
import LoanExplorerSection from './LoanExplorerSection';
import MarketingSection from './MarketingSection';
import PostLinksSection from './PostLinksSection';
import PreScreeningSection from './PreScreeningSection';
import ProofRequestsSection from './ProofRequestsSection';
import ReferralCodesSection from './ReferralCodesSection';
import RelayLinksSection from './RelayLinksSection';
import RiskAssessmentSection from './RiskAssessmentSection';
import TeamNotesSection from './TeamNotesSection';
import TestLabSection from './TestLabSection';
import WhatsAppInboxSection from './WhatsAppInboxSection';

const AdsSection = lazy(() => import('@/app/admin/ads/SpendSection'));

/** The pages that show the people and loans this file loads. Every other page loads its own, and says so itself. */
const USES_SHARED_DATA: ReadonlySet<AdminTab> = new Set(['home', 'users', 'requests', 'risk']);

/** The two reads behind the late numbers on Home and People, in the words of the red line on top. */
const LATE_READS = { loans: 'the open loans', marks: 'the “not counted” marks' } as const;

function formatDateTime(value: string | null | undefined) {
   if (!value) return 'Never checked';
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return 'Never checked';
   return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// Bare /admin: legacy ?tab= links (predate the /admin/:tab routes) keep working, ?q= / ?user= deep links
// (the Telegram "Open in admin" cards) still open the directory, and everything else lands on Home.
function bareTab(): AdminTab {
   if (typeof window === 'undefined') return 'home';
   return bareAdminTab(window.location.search);
}

export default function AdminPanelPage() {
   return (
      <AdminLiveProvider>
         <AdminPanel />
      </AdminLiveProvider>
   );
}

function AdminPanel() {
   const reduxUser = useSelector((state: RootState) => state.auth.user);
   // What this panel loaded last time it was open in this browser tab (adminPageCache.ts): shown at once, then read again.
   openPageCache(reduxUser?.id);
   // The Liquidity Relay share panel is gated to the two Moodeng funding admins (George/Emma).
   const isFundingAdmin = useIsFundingAdmin();
   const visibleNavGroups = isFundingAdmin
      ? navGroups
      : navGroups.map((group) => ({ ...group, items: group.items.filter((item) => item.id !== 'relay') }));
   const navigate = useNavigate();
   const location = useLocation();
   const { tab: tabParam } = useParams<{ tab?: string }>();
   // The URL is the source of truth for the active tab: /admin/calls, /admin/collect, …
   // Bare /admin forwards to the page it stands for: /admin/home, or Users for an old ?q= / ?user= link.
   const activeTab: AdminTab = tabParam && isAdminTab(tabParam) ? tabParam : bareTab();
   const setActiveTab = (tab: AdminTab) => navigate(adminTabPath(tab));
   // A page that was merged or removed: its old link goes to where the work lives now (adminNav.ts RETIRED_TABS).
   const forwardTo = tabParam ? retiredTabTarget(tabParam, location.search) : bareAdminTarget(location.search, location.hash);
   useEffect(() => {
      if (forwardTo) navigate(forwardTo, { replace: true });
   }, [forwardTo, navigate]);
   const [homeLoans, setHomeLoans] = useState<MoneyLoan[] | null>(() => recall<MoneyLoan[]>('homeLoans') ?? null);
   // Each open loan's labels: whose money it is, and the team's "not counted" mark (loanLabels.ts).
   const [loanLabels, setLoanLabels] = useState<LoanLabels>(() => recall<LoanLabels>('loanLabels') ?? NO_LABELS);
   const [admin, setAdmin] = useState<AdminUser | null>(() => recall<AdminUser>('admin') ?? null);
   const [integrityRun, setIntegrityRun] = useState<AdminIntegrityRun | null>(() => recall<AdminIntegrityRun>('integrityRun') ?? null);
   const [users, setUsers] = useState<AdminDirectoryUser[]>(() =>
      // A linked search (?q=) loads its own people: everyone from before would show first.
      new URLSearchParams(window.location.search).get('q')?.trim() ? [] : (recall<AdminDirectoryUser[]>('users') ?? [])
   );
   const [emptyTwins, setEmptyTwins] = useState<EmptyTwin[]>(() => recall<EmptyTwin[]>('emptyTwins') ?? []);
   const [loanRequests, setLoanRequests] = useState<AdminLoanRequest[]>(() => recall<AdminLoanRequest[]>('loanRequests') ?? []);
   const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('q')?.trim() ?? '');
   const directoryScores = useDirectoryScores(activeTab === 'users');
   const directoryAiReads = useAiReads(activeTab === 'users');
   const directoryAges = useListAges(activeTab === 'users');
   const [selectedUserId, setSelectedUserId] = useState('');
   const [removingRequest, setRemovingRequest] = useState<AdminLoanRequest | null>(null);
   // Requests: goes up after a Remove, so the lists are read again.
   const [requestsVersion, setRequestsVersion] = useState(0);
   // A request picked in the search bar: the lists open it; one that isn't in them (a test account) shows under them.
   const [searchedRequestId, setSearchedRequestId] = useState<string | null>(null);
   const [looseRequestId, setLooseRequestId] = useState<string | null>(null);
   const [statusMessage, setStatusMessage] = useState<string | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [loading, setLoading] = useState(() => !recall('admin'));
   const [adminDataLoading, setAdminDataLoading] = useState(false);
   const [adminDataLoaded, setAdminDataLoaded] = useState(() => Boolean(recall('users')));
   const directoryPlans = useOldLoanPlans(activeTab === 'users' && adminDataLoaded, users);

   const currentAdminName = useMemo(
      () => admin?.display_name ?? reduxUser?.username ?? 'Moodeng admin',
      [admin?.display_name, reduxUser?.username]
   );
   const adminInitial = currentAdminName.trim().charAt(0).toUpperCase() || 'M';
   // What waits for a person, one rule per kind (home/homeData.ts), and who is late (collect/lateBook.ts). Home, the
   // sidebar, the chips on top and each page itself count with the same rules, so the numbers always agree.
   const work = useHomeWork(Boolean(admin));
   const lateCounts = useLateCounts(Boolean(admin));
   // Late people are one line of the worklist too, so Home never says "nothing needs you" while somebody is late.
   const lateWork = lateGroup(lateCounts, users);
   const waiting = homeChipCounts([...work, lateWork]);
   const workCount = (key: string) => work.find((group) => group.key === key)?.total ?? 0;
   const callsToDecide = workCount('calls');
   const decisions = waiting.chips.map((chip) => (chip.id === 'late' ? { ...chip, tone: 'bad' as const } : chip));
   const dailyCheck = dailyCheckResult(integrityRun);
   // Global search bar: pages, users and loan requests, jumping straight to the match.
   const searchPages = useMemo(
      () =>
         visibleNavGroups.flatMap((group) =>
            group.items.map((item) => ({ id: item.id, label: item.label, group: group.label, hint: TAB_HINTS[item.id] }))
         ),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [isFundingAdmin]
   );
   // The search and the Users list leave out an empty second account when the same person has a real one.
   const searchUsers = useMemo(() => hideEmptyTwins(users, emptyTwins), [users, emptyTwins]);
   const listUsers = useMemo(() => hideEmptyTwins(users, emptyTwins, selectedUserId), [users, emptyTwins, selectedUserId]);
   // The same "late" as the Users page's own chips (personRowModel.ts), for the chart on Home.
   const stageUsers = useMemo(() => {
      const dues = dueByPerson(homeLoans, Date.now());
      const counted = dueByPerson(
         (homeLoans ?? []).filter((loan) => countsLate(loan, loanLabels)),
         Date.now()
      );
      return listUsers.map((user) => forTabs(withLateCount(user, dues.get(user.id)), dues.get(user.id), counted.get(user.id)));
   }, [listUsers, homeLoans, loanLabels]);
   function handleSearchSelect(result: AdminSearchResult) {
      if (result.kind === 'page' || result.kind === 'ai') {
         setActiveTab(result.id as AdminTab);
      } else if (result.kind === 'user') {
         // Straight to their full account page (everything about them, call sheet, approve / reject),
         // not a scroll down the directory.
         navigate(`/admin/user/${result.id}`);
      } else {
         setSearchedRequestId(result.id);
         setActiveTab('requests');
      }
   }
   const looseRequest = loanRequests.find((request) => request.id === looseRequestId) ?? null;
   // A request picked in the search that isn't in the lists (a test account's) is shown on its own, under them.
   const searchDone = useCallback((id: string, here: boolean) => {
      setSearchedRequestId(null);
      setLooseRequestId(here ? null : id);
   }, []);

   // One sent request's own panel: everything about it, Remove. Shown when a row in the pipeline is opened whole.
   function renderRequestDetail(request: AdminLoanRequest) {
      return (
         <LoanRequestDetail key={request.id} request={request}>
            {request.market === 'ID' ? (
               <div className="mt-4 space-y-3">
                  <IndonesiaContactCard userId={request.borrower_user_id} />
                  <WaltPayoutCard loanId={request.id} />
               </div>
            ) : null}
            <div className="mt-5 border-t border-[#2a1453] pt-4">
               <div className="flex flex-wrap gap-2">
                  <button
                     type="button"
                     onClick={() => setRemovingRequest(request)}
                     className="inline-flex min-h-9 items-center justify-center rounded-lg bg-red-600 px-3 text-[13px] font-semibold text-white"
                  >
                     Remove request
                  </button>
               </div>
            </div>
         </LoanRequestDetail>
      );
   }

   // What is on screen is also what the next visit starts with.
   const showLabels = (labels: LoanLabels) => setLoanLabels(remember('loanLabels', labels));

   // Reads everything the panel keeps. Each read stands alone: one that fails is named in the red line on top and
   // leaves what was on screen, it never blanks the rest (before, one failed read meant an empty panel).
   async function refresh(searchValue = search, options: { showLoading?: boolean } = {}) {
      if (options.showLoading) setAdminDataLoading(true);
      setError(null);
      const failed: string[] = [];
      const read = async <T,>(what: string, load: () => Promise<T>, use: (value: T) => void) => {
         try {
            use(await load());
         } catch {
            failed.push(what);
         }
      };

      let peopleRead = false;
      await Promise.all([
         read('the daily data check', getLatestAdminIntegrityRun, (value) => setIntegrityRun(remember('integrityRun', value))),
         read(
            'the list of people',
            () => listAdminDirectoryUsers(searchValue),
            // Only the full list is kept: one narrowed by a ?q= link is not what the next visit wants.
            (value) => {
               peopleRead = true;
               setUsers(searchValue ? value : remember('users', value));
            }
         ),
         read('the loan requests', listAdminLoanRequests, (value) => setLoanRequests(remember('loanRequests', value))),
         read('the empty second accounts', loadEmptyTwins, (value) => setEmptyTwins(remember('emptyTwins', value))),
         read(LATE_READS.loans, getAdminHomeLoans, (value) => setHomeLoans(remember('homeLoans', value))),
         // Read with the rest, never after it: the late numbers would first show the loans the team left out.
         read(LATE_READS.marks, loadLoanLabels, showLabels)
      ]);
      // Without the people list the pages must keep saying "loading", never "nobody here".
      if (peopleRead) setAdminDataLoaded(true);

      if (failed.length) {
         // Without these two the People page counts every late loan, also the ones the team left out.
         const lateTooHigh = failed.includes(LATE_READS.loans) || failed.includes(LATE_READS.marks);
         setError(
            `Could not load ${failed.join(', ')}. ${lateTooHigh ? 'Late numbers can be too high for now. ' : ''}Everything else on this page is up to date. Reload to try again.`
         );
      }
      if (options.showLoading) setAdminDataLoading(false);
   }

   useEffect(() => {
      let alive = true;

      async function load() {
         try {
            // Known from earlier in this tab: no "Checking admin access" screen, the check runs behind the page.
            const known = Boolean(recall('admin'));
            if (!known) setLoading(true);
            const currentAdmin = await getCurrentAdmin(reduxUser?.id);
            if (!alive) return;

            if (currentAdmin) remember('admin', currentAdmin);
            else forget('admin');
            setAdmin(currentAdmin);
            setLoading(false);
            if (currentAdmin) {
               // Deep links from the Telegram admin cards ("👤 Open in admin"): ?q= searches the
               // directory for them, ?user= opens their card and scrolls to it.
               const params = new URLSearchParams(window.location.search);
               const linkedQuery = params.get('q')?.trim() ?? '';
               const linkedUserId = params.get('user');
               if (linkedQuery) setSearch(linkedQuery);
               // The first read shows the loading line; later visits already have the lists and read again quietly.
               await refresh(linkedQuery, { showLoading: !recall('users') || Boolean(linkedQuery) });
               if (alive && linkedUserId) {
                  setSelectedUserId(linkedUserId);
                  window.setTimeout(
                     () => document.getElementById(`admin-user-${linkedUserId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                     80
                  );
               }
            }
         } catch (caught) {
            if (alive) setError(caught instanceof Error ? caught.message : 'Could not load admin panel.');
         } finally {
            if (alive) setLoading(false);
         }
      }

      load();
      return () => {
         alive = false;
      };
   }, [reduxUser?.id]);

   // Directory / Requests / overview counts are page state — reload them quietly on live changes.
   useAdminLiveReload(['users', 'loans', 'loan_access_requests', 'admin_account_restrictions', 'account_status_audit_logs'], () =>
      admin ? refresh(search) : undefined
   );
   // Marking a loan "not counted" only writes to the log.
   useAdminLiveReload(['admin_audit_logs'], () =>
      admin
         ? loadLoanLabels()
              .then(showLabels)
              .catch(() => undefined)
         : undefined
   );

   async function clearLinkedSearch() {
      setSearch('');
      // Everyone from before, or "loading": the people the search found must never be counted as if they were everyone.
      const everyone = recall<AdminDirectoryUser[]>('users');
      setUsers(everyone ?? []);
      setAdminDataLoaded(Boolean(everyone));
      await refresh('', { showLoading: true });
   }

   async function handleWatchlistUser(user: AdminDirectoryUser, severity: 'watchlist' | 'ban_review') {
      setError(null);
      setStatusMessage(null);

      try {
         await upsertAccountRestrictionByUserId({
            user_id: user.id,
            status: 'watchlist',
            reason: severity === 'ban_review' ? 'manual' : user.overdueLoanCount > 0 ? 'default' : 'manual',
            risk_level: severity === 'ban_review' || user.overdueLoanCount > 0 ? 'high' : 'medium',
            evidence_summary:
               severity === 'ban_review'
                  ? 'Flagged for ban review. No ban was applied.'
                  : `${user.overdueLoanCount} overdue loans; ${formatMoney(user.outstandingDue)} outstanding.`,
            admin_note: severity === 'ban_review' ? `Ban review requested by ${currentAdminName}.` : `Watchlisted by ${currentAdminName}.`,
            updated_by: admin?.user_id ?? reduxUser?.id ?? null
         });
         await logAdminAction({
            action: severity === 'ban_review' ? 'ban_review_flagged' : 'account_watchlisted',
            target_table: 'admin_account_restrictions',
            target_user_id: user.id,
            metadata: { username: user.username, source: 'live_admin_panel' }
         });
         setStatusMessage(`${user.username} was flagged for review. No ban was applied.`);
         await refresh(search);
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not update this user.');
      }
   }

   async function handleClearRestriction(user: AdminDirectoryUser) {
      setError(null);
      setStatusMessage(null);

      try {
         await upsertAccountRestrictionByUserId({
            user_id: user.id,
            status: 'active',
            reason: 'manual',
            risk_level: 'low',
            evidence_summary: 'Restriction cleared from live admin panel.',
            admin_note: `Cleared by ${currentAdminName}.`,
            updated_by: admin?.user_id ?? reduxUser?.id ?? null
         });
         setStatusMessage(`${user.username} restriction cleared.`);
         await refresh(search);
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not clear this user.');
      }
   }

   async function handleBanUser(user: AdminDirectoryUser) {
      setError(null);
      setStatusMessage(null);

      const note = window.prompt(
         `Ban ${user.username}?\n\nThis bans the account, blocks them in Didit, blacklists their KYC, deletes any open unfunded ` +
            'requests, and emails/Telegrams them that the account is closed.\n\nWhy are you banning them? (saved as the admin note)'
      );
      if (note === null) return;
      if (!note.trim()) {
         setError('A ban note is required.');
         return;
      }

      try {
         const result = await banUser({ userId: user.id, note: note.trim() });
         const parts = [
            `${user.username} was banned and will be blocked in Didit`,
            result.removedRequests > 0 ? `${result.removedRequests} open request${result.removedRequests > 1 ? 's' : ''} deleted` : null,
            result.emailSent || result.telegramSent
               ? `notified by ${[result.emailSent && 'email', result.telegramSent && 'Telegram'].filter(Boolean).join(' + ')}`
               : 'no email/Telegram on file to notify'
         ].filter(Boolean);
         setStatusMessage(`${parts.join(' · ')}.`);
         if (result.errors.length) setError(`Banned, but some steps failed: ${result.errors.join('; ')}`);
         await refresh(search);
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not ban this user.');
      }
   }

   /** Users → Manage → "Overdue counts and call lists": mark one loan as not counted, or count it again. */
   async function handleMarkLoan(loanId: string, kind: NotCountedKind | null) {
      setError(null);
      setStatusMessage(null);
      try {
         await setLoanNotCounted(loanId, kind);
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not change that loan.');
         return;
      }
      setStatusMessage(
         kind
            ? `That loan is left out of the overdue counts and call lists now (${NOT_COUNTED_VIEW[kind].words}).`
            : 'That loan is back in the overdue counts and call lists.'
      );
      // Saved. The menu and this page follow at once, not with the next live update.
      lateCounts.reload();
      try {
         showLabels(await loadLoanLabels());
      } catch {
         setError('Saved, but the marks could not be read again. Reload the page to see the new numbers.');
      }
   }

   async function handleResetMfa(user: AdminDirectoryUser) {
      setError(null);
      setStatusMessage(null);

      try {
         const result = await resetUserMfa(user.id);
         await logAdminAction({
            action: 'mfa_reset',
            target_table: 'users',
            target_id: user.id,
            target_user_id: user.id,
            metadata: { username: user.username, removed_factor_types: result.removedFactorTypes, source: 'live_admin_panel' }
         });
         setStatusMessage(
            result.removedCount > 0
               ? `${user.username}'s 2FA was reset. They can sign in with just their password/link next time.`
               : `${user.username} had no 2FA enrolled — nothing to reset.`
         );
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not reset 2FA for this user.');
      }
   }

   if (loading) {
      return <main className="min-h-screen bg-[#120429] p-8 text-xl font-black text-white">Checking admin access...</main>;
   }
   // On its way to the page that replaced it: draw nothing for that one moment.
   // Bare /admin already shows the right page while its address changes, so that one stays on screen.
   if (tabParam && forwardTo) return null;

   if (!admin) {
      return (
         <main className="min-h-screen bg-[#120429] p-6">
            <section className="mx-auto max-w-xl rounded-3xl border border-red-900 bg-[#1c0a3a] p-8">
               <p className="text-sm font-black uppercase tracking-wide text-red-400">Admin panel</p>
               <h1 className="mt-3 text-4xl font-black text-white">You do not have access</h1>
               <p className="mt-3 text-lg text-[#a89bb8]">Only approved Moodeng admins can open this panel.</p>
               {error ? <p className="mt-5 rounded-2xl bg-red-950/60 p-4 text-red-300">{error}</p> : null}
            </section>
         </main>
      );
   }

   const actorUserId = admin?.user_id ?? reduxUser?.id ?? null;

   return (
      <AdminShell
         adminName={currentAdminName}
         adminInitial={adminInitial}
         groups={visibleNavGroups}
         counts={{
            calls: callsToDecide,
            requests: workCount('requests'),
            'pre-screening': workCount('pre-screening'),
            'income-docs': workCount('income-docs'),
            'proof-requests': workCount('proof-requests'),
            collect: lateWork.total,
            bills: workCount('bills'),
            services: workCount('services'),
            'team-notes': workCount('notes'),
            referrals: workCount('interest-refunds')
         }}
         decisions={decisions.length || waiting.ready ? decisions : null}
         activeTab={activeTab}
         onSelectTab={(tab) => setActiveTab(tab as AdminTab)}
         search={<AdminSearch pages={searchPages} users={searchUsers} requests={loanRequests} onSelect={handleSearchSelect} />}
      >
         {/* On the Requests page they are the list itself. */}
         {activeTab === 'requests' ? null : <RequestsWaiting group={work.find((group) => group.key === 'requests')} />}
         {error ? (
            <div className="mb-5 rounded-3xl border border-red-900 bg-red-950/60 p-5 text-lg font-bold text-red-300">{error}</div>
         ) : null}
         {statusMessage ? (
            <div className="mb-5 rounded-3xl border border-emerald-900 bg-emerald-950/60 p-5 text-lg font-bold text-emerald-300">
               {statusMessage}
            </div>
         ) : null}
         {adminDataLoading && USES_SHARED_DATA.has(activeTab) ? (
            <div className="mb-5 rounded-3xl border border-purple-900 bg-purple-950/60 p-5 text-lg font-bold text-purple-300">Loading…</div>
         ) : null}

         {activeTab === 'home' ? (
            <AdminHome
               dailyCheck={{ ran: Boolean(integrityRun), checkedAt: formatDateTime(integrityRun?.created_at), ...dailyCheck }}
               loaded={adminDataLoaded}
               extraGroups={[lateWork]}
               onOpen={setActiveTab}
               moneyToday={<MoneyTodayCard />}
               charts={
                  <>
                     <LoansFlowChart />
                     <div className="grid gap-4 lg:grid-cols-2">
                        <ApprovalFunnelChart />
                        {adminDataLoaded && !search ? (
                           <UsersStagesChart users={stageUsers} onPick={(stage) => navigate(`/admin/users?stage=${stage}`)} />
                        ) : null}
                     </div>
                  </>
               }
            />
         ) : null}

         {activeTab === 'users' ? (
            <UsersDirectory
               users={listUsers}
               loans={homeLoans}
               loanLabels={loanLabels}
               onMarkLoan={handleMarkLoan}
               plans={directoryPlans}
               loaded={adminDataLoaded}
               search={search}
               onClearSearch={() => void clearLinkedSearch()}
               scores={directoryScores}
               aiReads={directoryAiReads}
               ages={directoryAges}
               selectedUserId={selectedUserId}
               onSelectUser={setSelectedUserId}
               handlers={{ handleWatchlistUser, handleClearRestriction, handleBanUser, handleResetMfa }}
            />
         ) : null}

         {activeTab === 'requests' ? (
            <RequestPipelineSection
               onRemoveRequest={(id) => {
                  const request = loanRequests.find((r) => r.id === id);
                  if (request) setRemovingRequest(request);
                  return Boolean(request);
               }}
               version={requestsVersion}
               findRequestId={searchedRequestId}
               onFindDone={searchDone}
               findUserId={new URLSearchParams(location.search).get('user')}
               renderRequest={(id) => {
                  const request = loanRequests.find((r) => r.id === id);
                  return request ? (
                     renderRequestDetail(request)
                  ) : (
                     <p className="text-sm text-[#a89bb8]">This request isn&apos;t in the loaded list yet. Refresh the page.</p>
                  );
               }}
            />
         ) : null}

         {activeTab === 'requests' && callsToDecide ? (
            <p className="mt-6 text-sm text-[#a89bb8]">
               {callsToDecide === 1 ? '1 new borrower is' : `${callsToDecide} new borrowers are`} waiting for a yes or no after their call.{' '}
               <button
                  type="button"
                  onClick={() => setActiveTab('calls')}
                  className="inline-flex min-h-11 items-center font-semibold text-[#b99cff] underline underline-offset-2 sm:min-h-0"
               >
                  Open Calls
               </button>
            </p>
         ) : null}

         {activeTab === 'requests' ? (
            <div className="mt-6">
               <RequestsFlowChart />
            </div>
         ) : null}

         {activeTab === 'requests' && looseRequest ? (
            <section className="mt-6">
               <p className="mb-3 text-sm text-[#a89bb8]">This request is not in the lists above: it is from a test account.</p>
               {renderRequestDetail(looseRequest)}
            </section>
         ) : null}

         {activeTab === 'risk' ? (
            <RiskAssessmentSection
               directoryRows={users}
               adminDataLoading={adminDataLoading}
               adminDataLoaded={adminDataLoaded}
               currentAdminId={actorUserId}
            />
         ) : null}

         {activeTab === 'self-lending' ? <FraudSection /> : null}

         {activeTab === 'collect' ? <CollectSection actorUserId={actorUserId} /> : null}

         {activeTab === 'tools' ? <ToolsSection groups={visibleNavGroups} /> : null}

         {activeTab === 'test-lab' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="test-lab" />
                     Test lab
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Try things for real before people do. Sends here are real and cost credits.
                  </p>
               </div>
               <TestLabSection />
            </section>
         ) : null}

         {activeTab === 'post-links' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="post-links" />
                     Post links
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     A tracked link for each Facebook post, and how many clicks, sign-ups and borrowers each one brought.
                  </p>
               </div>
               <PostLinksSection />
            </section>
         ) : null}

         {activeTab === 'audience' ? <AudienceHub /> : null}

         {activeTab === 'loans' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="loans" />
                     Loans
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Every loan — requested, active, paid back, or not paid back. Filter and search to dig in.
                  </p>
               </div>
               <MoneyOutChart />
               <LoanExplorerSection />
            </section>
         ) : null}

         {activeTab === 'referrals' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="referrals" />
                     Referral codes
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">Create codes, deactivate old ones, and track redemptions.</p>
               </div>
               <InterestRefundsSection />
               <ReferralCodesSection />
            </section>
         ) : null}

         {activeTab === 'affiliates' ? (
            <div className="space-y-10">
               <CreatorApplicationsSection />
               <AffiliatePayoutsSection />
            </div>
         ) : null}

         {activeTab === 'income-docs' ? <IncomeDocsSection /> : null}
         {activeTab === 'pre-screening' ? <PreScreeningSection /> : null}
         {activeTab === 'new-applicants' ? <NewApplicantsSection /> : null}
         {activeTab === 'claude-reads' ? <ClaudeReadsSection top={<ReaderStrip />} /> : null}
         {activeTab === 'stuck' ? <StuckPeopleSection /> : null}
         {activeTab === 'ai-brain' ? <AiBrainSection /> : null}
         {activeTab === 'ai-rules' ? <AiRulesSection /> : null}
         {activeTab === 'claude-rules' ? <ClaudeRulesSection /> : null}
         {activeTab === 'income-checks' ? <IncomeCheckList /> : null}

         {activeTab === 'proof-requests' ? <ProofRequestsSection /> : null}

         {activeTab === 'bills' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="bills" />
                     Bills
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     What we owe right now (BitRepo vault, affiliates, lenders whose borrower is late), paid in one tap.
                  </p>
               </div>
               <BillsSection />
            </section>
         ) : null}

         {activeTab === 'services' ? <PaidServicesSection /> : null}

         {activeTab === 'credit-line' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="credit-line" />
                     Credit line
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     What to pay now, the BitRepo vault, the original advance being paid back, and the lender&apos;s monthly report.
                  </p>
               </div>
               <CreditLineSection />
            </section>
         ) : null}

         {activeTab === 'real-cost' ? <CostSection /> : null}

         {activeTab === 'ads' ? (
            <Suspense fallback={<p className="text-[#a89bb8]">Loading…</p>}>
               <AdsSection />
            </Suspense>
         ) : null}

         {activeTab === 'marketing' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="marketing" />
                     Marketing
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     How close we are to this month&apos;s lending goal, what each week needs, what marketing costs per real borrower, and
                     who to contact.
                  </p>
               </div>
               <MarketingSection />
            </section>
         ) : null}

         {activeTab === 'borrower-contacts' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="borrower-contacts" />
                     Borrower contacts
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Facebook, WhatsApp, Telegram and LINE for every borrower, with who repaid late. Borrowers only.
                  </p>
               </div>
               <BorrowerContactsSection />
            </section>
         ) : null}

         {activeTab === 'email' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="email" />
                     Email users
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Write one message, tick the people, send. Each person gets their own copy addressed by name.
                  </p>
               </div>
               <EmailUsersSection />
            </section>
         ) : null}

         {activeTab === 'campaigns' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">
                     <PageIcon tab="campaigns" />
                     Campaigns
                  </h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Bring borrowers back — automatically after they repay, or with a one-off message to an audience. Each person gets it on
                     Messenger if they&apos;ve messaged us in the last day, otherwise by email and app notification.
                  </p>
               </div>
               <CampaignsSection />
            </section>
         ) : null}

         {activeTab === 'calls' ? <CallApprovalsSection /> : null}

         {activeTab === 'agencies' ? <AgenciesSection /> : null}

         {activeTab === 'old-loan-plans' ? <OldLoanPlansSection /> : null}

         {activeTab === 'rejected' ? <RejectedSection /> : null}

         {activeTab === 'next-loans' ? <NextLoanSection /> : null}

         {activeTab === 'fillout' ? <FilloutSection /> : null}

         {activeTab === 'whatsapp' ? <WhatsAppInboxSection /> : null}

         {activeTab === 'team-notes' ? <TeamNotesSection /> : null}

         {activeTab === 'relay' && isFundingAdmin ? <RelayLinksSection /> : null}

         {activeTab === 'payout-wallet' ? <IdPayoutWalletPanel /> : null}

         {removingRequest ? (
            <RemoveLoanRequestDialog
               loan={removingRequest}
               onClose={() => setRemovingRequest(null)}
               onRemoved={() => {
                  setLoanRequests((prev) => prev.filter((request) => request.id !== removingRequest.id));
                  setRequestsVersion((v) => v + 1);
                  void refresh(search);
               }}
            />
         ) : null}
      </AdminShell>
   );
}

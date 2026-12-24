'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { ChevronRight } from 'lucide-react';
import { useSelector } from 'react-redux';
import { useNavigate, useParams } from 'react-router-dom';

import { useIsFundingAdmin } from '@/hooks/useIsFundingAdmin';

import AdminSearch from '@/app/admin/AdminSearch';
import AdminShell from '@/app/admin/AdminShell';
import AdminHome from '@/app/admin/AdminHome';
import { bareAdminTab, dailyCheckLines, HOME_SHORTCUTS, homeMoney, homeTasks, type MoneyLoan } from '@/app/admin/adminHomeModel';
import { type AdminTab, isAdminTab, navGroups } from '@/app/admin/adminNav';
import CalendarSection from '@/app/admin/CalendarSection';
import CallApprovalsSection from '@/app/admin/CallApprovalsSection';
import NextLoanSection from '@/app/admin/NextLoanSection';
import RejectedSection from '@/app/admin/RejectedSection';
import WaitingToBookSection from '@/app/admin/WaitingToBookSection';
import AgenciesSection from '@/app/admin/AgenciesSection';
import NewApplicantsSection from '@/app/admin/NewApplicantsSection';
import OldLoanPlansSection from '@/app/admin/OldLoanPlansSection';
import CallTodaySection from '@/app/admin/CallTodaySection';
import IdPayoutWalletPanel from '@/app/admin/IdPayoutWalletPanel';
import IndonesiaContactCard from '@/app/admin/IndonesiaContactCard';
import WaltPayoutCard from '@/app/admin/WaltPayoutCard';
import IndonesiaBadge from '@/components/IndonesiaBadge';
import FilloutSection from '@/app/admin/FilloutSection';
import { groupCallApprovals } from '@/app/admin/callApprovalsModel';
import { useDirectoryScores } from '@/app/admin/scorecard/DirectoryScores';
import { Badge, DirectoryMetric, EmptyPanel } from '@/app/admin/usersDirectory/DirectoryBits';
import { formatDate, formatMoney, hasPositivePoints, isUserVerified, roleLabel } from '@/app/admin/usersDirectory/directoryFormat';
import UsersDirectory from '@/app/admin/usersDirectory/UsersDirectory';
import { useAiReads } from '@/app/admin/usersDirectory/useAiReads';
import { useListAges } from '@/app/admin/usersDirectory/useListAges';
import { useOldLoanPlans } from '@/app/admin/usersDirectory/useOldLoanPlans';
import { TAB_HINTS } from '@/app/admin/adminSearchHints';
import { deriveBorrowerStatus } from '@/app/admin/adminStatus';
import LoanRequestDetail from '@/app/admin/LoanRequestDetail';
import {
   countsLate,
   loadLoanLabels,
   type LoanLabels,
   NO_LABELS,
   NOT_COUNTED_VIEW,
   type NotCountedKind,
   setLoanNotCounted
} from '@/app/admin/loanLabels';
import { holdWords } from '@/app/admin/loanRequestHold';
import { BUTTON, Pill } from '@/app/admin/user/pageParts';
import AdminStatusBadge from '@/app/admin/AdminStatusBadge';
import type { AdminSearchResult } from '@/app/admin/adminSearchModel';
import { needsYouChips } from '@/app/admin/directoryLayout';
import { type EmptyTwin, hideEmptyTwins, loadEmptyTwins } from '@/app/admin/emptyTwins';
import { isFreshRequest } from '@/app/admin/freshRequest';
import { AdminLiveProvider, useAdminLiveReload } from '@/app/admin/useAdminLive';
import { formatPointsMajor, iouPointsAwardRules, loanFundingPointsPerUsdc, pointsAwardRules, trustPointsAwardRules } from '@/shared/points';
import type { RootState } from '@/store/store';

import {
   type AdminDefaultCase,
   type AdminDirectoryUser,
   type AdminIntegrityRun,
   type AdminLoanRequest,
   type AdminOverview,
   type AdminUser,
   banUser,
   getAdminCallApprovals,
   getAdminHomeLoans,
   getAdminHomeQueueCounts,
   getAdminOverview,
   getCurrentAdmin,
   getLatestAdminIntegrityRun,
   listAdminDefaultCases,
   listAdminDirectoryUsers,
   listAdminLoanRequests,
   logAdminAction,
   type NoticeAudience,
   type RecoveryPath,
   resetUserMfa,
   saveDefaultRecoveryPlan,
   upsertAccountRestrictionByUserId,
   upsertLoanRequestReview
} from './adminSupabase';
import BorrowerNameLink from '@/app/admin/BorrowerNameLink';
import BorrowerContactsSection from './BorrowerContactsSection';
import BorrowerCostSection from './BorrowerCostSection';
import CreditLineSection from './CreditLineSection';
import MarketingSection from './MarketingSection';
import CampaignsSection from './CampaignsSection';
import AiBrainSection from './AiBrainSection';
import AiRulesSection from './AiRulesSection';
import ComingDueSection from './ComingDueSection';
import DemoB2BSection from './DemoB2BSection';
import DemoB2CSection from './DemoB2CSection';
import EmailUsersSection from './EmailUsersSection';
import GrowthAnalyticsSection from './GrowthAnalyticsSection';
import PostLinksSection from './PostLinksSection';
import SignupSourcesSection from './SignupSourcesSection';
import AudienceSection from './AudienceSection';
import BorrowerProfileSection from '@/app/admin/BorrowerProfileSection';
import LoanExplorerSection from './LoanExplorerSection';
import LoanExtensionSection from './LoanExtensionSection';
import MuleRiskSection from './MuleRiskSection';
import OnChainSection from './OnChainSection';
import IncomeDocsSection from './IncomeDocsSection';
import PreScreeningSection from './PreScreeningSection';
import IncomeCheckList from '@/app/admin/incomeCheck/IncomeCheckList';
import RequestPipelineSection from '@/app/admin/RequestPipelineSection';
import StuckPeopleSection from '@/app/admin/stuck/StuckPeopleSection';
import ProgressSection from './ProgressSection';
import ProofRequestsSection from './ProofRequestsSection';
import AffiliatePayoutsSection from './AffiliatePayoutsSection';
import BillsSection from './BillsSection';
import CreatorApplicationsSection from './CreatorApplicationsSection';
import InterestRefundsSection from './InterestRefundsSection';
import RemoveLoanRequestDialog from '@/app/admin/RemoveLoanRequestDialog';
import ReferralCodesSection from './ReferralCodesSection';
import RefundSection from './RefundSection';
import RelayLinksSection from './RelayLinksSection';
import RiskAssessmentSection from './RiskAssessmentSection';
import SelfLendingSection from './SelfLendingSection';
import SupportChatSection from './SupportChatSection';
import WhatsAppInboxSection from './WhatsAppInboxSection';
import TestLabSection from './TestLabSection';
import UxHealthSection from './UxHealthSection';

const recoveryPaths: Array<{ name: RecoveryPath; label: string; detail: string }> = [
   { name: 'repay_now', label: 'Repay now', detail: 'Keep the account paused and direct the borrower to repay or contact support.' },
   { name: 'extension', label: 'Extend loan', detail: 'Record a possible extension path for the same lender and borrower.' },
   { name: 'payment_plan', label: 'Payment plan', detail: 'Record smaller scheduled repayments for the borrower to complete.' },
   { name: 'bridge_loan', label: 'Bridge refinance', detail: 'Record a recovery path where a new lender helps resolve the old lender.' },
   { name: 'manual', label: 'Manual resolution', detail: 'Use this for disputes, waivers, reporting errors, or team-only notes.' }
];

function StatCard({ label, value, note }: { label: string; value: number; note: string }) {
   return (
      <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6">
         <p className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">{label}</p>
         <strong className="mt-3 block text-5xl font-black text-white">{value}</strong>
         <p className="mt-2 text-sm font-bold text-[#a89bb8]">{note}</p>
      </div>
   );
}

function formatDateTime(value: string | null | undefined) {
   if (!value) return 'Never checked';
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return 'Never checked';
   return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function recoveryPathLabel(path: RecoveryPath | null | undefined) {
   return recoveryPaths.find((item) => item.name === path)?.label ?? 'Not selected';
}

function ruleStatusLabel(status: (typeof pointsAwardRules)[number]['status']) {
   if (status === 'live') return 'Live';
   if (status === 'display-only') return 'Display only';
   return 'Not awarded';
}

function pointEventRuleLabel(eventType: string, sourceType: string) {
   const rule = pointsAwardRules.find((item) => item.eventType === eventType && item.sourceType === sourceType);
   return rule?.action ?? `${sourceType} ${eventType}`;
}

function trustPointEventRuleLabel(event: AdminDirectoryUser['recentTrustPointEvents'][number]) {
   const title = event.metadata?.title;
   if (typeof title === 'string' && title.trim()) return title;
   return `${event.source_type} ${event.event_type}`;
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
   // The Liquidity Relay share panel is gated to the two Moodeng funding admins (George/Emma).
   const isFundingAdmin = useIsFundingAdmin();
   const visibleNavGroups = isFundingAdmin
      ? navGroups
      : navGroups.map((group) => ({ ...group, items: group.items.filter((item) => item.id !== 'relay') }));
   const navigate = useNavigate();
   const { tab: tabParam } = useParams<{ tab?: string }>();
   // The URL is the source of truth for the active tab: /admin/relay, /admin/points, …
   // Bare /admin is Home (see bareTab for the old links that still open the directory there).
   const activeTab: AdminTab = tabParam && isAdminTab(tabParam) ? tabParam : bareTab();
   const setActiveTab = (tab: AdminTab) => navigate(tab === 'home' ? '/admin' : `/admin/${tab}`);
   // When the team clicks "Extend" on a coming-due loan, jump to the extensions tab with it preselected.
   const [extensionLoanId, setExtensionLoanId] = useState<string | null>(null);
   // People waiting on a call decision — reported by the Call approvals tab once it has loaded.
   const [callApprovalCount, setCallApprovalCount] = useState(0);
   // Pre-screenings and income documents waiting on the team — two count-only reads for Home and the sidebar.
   const [queueCounts, setQueueCounts] = useState({ preScreenings: 0, incomeDocs: 0 });
   const [homeLoans, setHomeLoans] = useState<MoneyLoan[] | null>(null);
   // Each open loan's labels: whose money it is, and the team's "not counted" mark (loanLabels.ts).
   const [loanLabels, setLoanLabels] = useState<LoanLabels>(NO_LABELS);
   const [admin, setAdmin] = useState<AdminUser | null>(null);
   const [overview, setOverview] = useState<AdminOverview | null>(null);
   const [integrityRun, setIntegrityRun] = useState<AdminIntegrityRun | null>(null);
   const [users, setUsers] = useState<AdminDirectoryUser[]>([]);
   const [emptyTwins, setEmptyTwins] = useState<EmptyTwin[]>([]);
   const [defaultCases, setDefaultCases] = useState<AdminDefaultCase[]>([]);
   const [loanRequests, setLoanRequests] = useState<AdminLoanRequest[]>([]);
   const [search, setSearch] = useState('');
   const directoryScores = useDirectoryScores(activeTab === 'users');
   const directoryAiReads = useAiReads(activeTab === 'users');
   const directoryAges = useListAges(activeTab === 'users');
   const [selectedUserId, setSelectedUserId] = useState('');
   const [selectedDefaultCaseId, setSelectedDefaultCaseId] = useState('');
   const [selectedRecoveryPath, setSelectedRecoveryPath] = useState<RecoveryPath>('repay_now');
   const [recoveryNote, setRecoveryNote] = useState('');
   const [selectedRequestId, setSelectedRequestId] = useState('');
   const [removingRequest, setRemovingRequest] = useState<AdminLoanRequest | null>(null);
   // Requests: goes up after a Remove, so the lists are read again.
   const [requestsVersion, setRequestsVersion] = useState(0);
   // A request picked in the search bar: the lists open it; one that isn't in them (a test account) shows in the full list.
   const [searchedRequestId, setSearchedRequestId] = useState<string | null>(null);
   const [fullRequestList, setFullRequestList] = useState(false);
   const [requestReviewNote, setRequestReviewNote] = useState('Reviewed from the admin panel.');
   const [statusMessage, setStatusMessage] = useState<string | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [loading, setLoading] = useState(true);
   const [adminDataLoading, setAdminDataLoading] = useState(false);
   const [adminDataLoaded, setAdminDataLoaded] = useState(false);
   const directoryPlans = useOldLoanPlans(activeTab === 'users' && adminDataLoaded, users);

   const currentAdminName = useMemo(
      () => admin?.display_name ?? reduxUser?.username ?? 'Moodeng admin',
      [admin?.display_name, reduxUser?.username]
   );
   const adminInitial = currentAdminName.trim().charAt(0).toUpperCase() || 'M';
   // Asked in the last 7 days: the same rule as the "Asked for a loan" list.
   const freshRequestCount = loanRequests.filter((request) => isFreshRequest(request)).length;
   // "Needs you" strip on the directory: only numbers this page has already loaded.
   const directoryNeedsYou = needsYouChips({
      openRequests: freshRequestCount,
      overdueLoans: overview?.defaultedLoanCount ?? 0,
      callDecisions: callApprovalCount,
      dailyCheckIssues: integrityRun?.issue_count ?? 0,
      dailyCheckStatus: integrityRun?.status
   });
   // Home: what is waiting, from numbers this page has already loaded.
   const tasks = homeTasks({
      overdueLoans: overview?.defaultedLoanCount ?? 0,
      callDecisions: callApprovalCount,
      openRequests: freshRequestCount,
      preScreenings: queueCounts.preScreenings,
      incomeDocs: queueCounts.incomeDocs,
      recoveryCases: overview?.recoveryReviewCount ?? 0
   });
   const dailyCheckFailed = Boolean(integrityRun?.status && integrityRun.status !== 'success');
   // Money with borrowers comes straight from the loans (real ones only), not from the directory list.
   // A loan the team marked "not counted" is still owed, but never part of the late money.
   const money = homeLoans ? homeMoney(homeLoans, Date.now(), (loan) => countsLate(loan, loanLabels)) : null;
   // Global search bar: pages, users and loan requests, jumping straight to the match.
   const searchPages = useMemo(
      () => visibleNavGroups.flatMap((group) => group.items.map((item) => ({ id: item.id, label: item.label, group: group.label, hint: TAB_HINTS[item.id] }))),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [isFundingAdmin]
   );
   // The search and the Users list leave out an empty second account when the same person has a real one.
   const searchUsers = useMemo(() => hideEmptyTwins(users, emptyTwins), [users, emptyTwins]);
   const listUsers = useMemo(() => hideEmptyTwins(users, emptyTwins, selectedUserId), [users, emptyTwins, selectedUserId]);
   function handleSearchSelect(result: AdminSearchResult) {
      if (result.kind === 'page' || result.kind === 'ai') {
         setActiveTab(result.id as AdminTab);
      } else if (result.kind === 'user') {
         // Straight to their full account page (everything about them, call sheet, approve / reject),
         // not a scroll down the directory.
         navigate(`/admin/user/${result.id}`);
      } else {
         setSearchedRequestId(result.id);
         setSelectedRequestId(result.id);
         setActiveTab('requests');
      }
   }
   const selectedDefaultCase = defaultCases.find((item) => item.id === selectedDefaultCaseId) ?? defaultCases[0] ?? null;
   const selectedRequest = loanRequests.find((request) => request.id === selectedRequestId) ?? loanRequests[0] ?? null;
   const usersByIouPoints = [...users].sort(
      (first, second) => Number(formatPointsMajor(second.pointsTotal)) - Number(formatPointsMajor(first.pointsTotal))
   );
   const borrowerTrustRows = users.filter((user) => user.user_role === 'borrower');
   const usersByTrustPoints = [...borrowerTrustRows].sort(
      (first, second) => Number(formatPointsMajor(second.trustPointsTotal)) - Number(formatPointsMajor(first.trustPointsTotal))
   );

   // Narrow screens put the detail under the list, out of sight: bring it up, or the tap looks like it did nothing.
   const requestDetailRef = useRef<HTMLDivElement | null>(null);
   function showRequest(id: string) {
      setSelectedRequestId(id);
      if (window.matchMedia('(min-width: 1280px)').matches) return;
      requestAnimationFrame(() => requestDetailRef.current?.scrollIntoView({ block: 'start' }));
   }

   const searchDone = useCallback((id: string, here: boolean) => {
      setSearchedRequestId(null);
      if (here) return;
      setFullRequestList(true);
      setSelectedRequestId(id);
      requestAnimationFrame(() => document.getElementById('loan-request-review')?.scrollIntoView({ block: 'start' }));
   }, []);

   // One sent request's own panel: everything about it, the review note, keep / flag / Remove. Shown inside its open row
   // in the pipeline, and in the full list below.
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
               <label className="grid gap-1.5 text-sm font-semibold text-[#a89bb8]">
                  Review note
                  <textarea
                     value={requestReviewNote}
                     onChange={(event) => setRequestReviewNote(event.target.value)}
                     rows={2}
                     className="rounded-lg border border-[#3d1f6e] bg-[#241044] p-3 text-sm font-medium text-white placeholder:text-[#a89bb8]"
                  />
               </label>
               <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => handleLoanRequestAction('keep', request)} className={BUTTON}>
                     Reviewed, keep it
                  </button>
                  <button type="button" onClick={() => handleLoanRequestAction('remove_review', request)} className={BUTTON}>
                     Flag for removal review
                  </button>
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

   async function refresh(searchValue = search, options: { showLoading?: boolean } = {}) {
      if (options.showLoading) setAdminDataLoading(true);
      setError(null);

      try {
         const [nextOverview, nextIntegrityRun, nextUsers, nextDefaults, nextLoanRequests, nextEmptyTwins, nextHomeLoans, nextLabels] =
            await Promise.all([
               getAdminOverview(),
               getLatestAdminIntegrityRun(),
               listAdminDirectoryUsers(searchValue),
               listAdminDefaultCases(),
               listAdminLoanRequests(),
               loadEmptyTwins(),
               // Read with the rest, never after it: the late numbers would first show the loans the team left out.
               getAdminHomeLoans().catch(() => null),
               loadLoanLabels().catch(() => null)
            ]);

         setOverview(nextOverview);
         setIntegrityRun(nextIntegrityRun);
         setUsers(nextUsers);
         setEmptyTwins(nextEmptyTwins);
         setDefaultCases(nextDefaults);
         setLoanRequests(nextLoanRequests);
         if (nextHomeLoans) setHomeLoans(nextHomeLoans);
         if (nextLabels) setLoanLabels(nextLabels);
         setAdminDataLoaded(true);
         setSelectedDefaultCaseId((current) => current || nextDefaults[0]?.id || '');
         setSelectedRequestId((current) => current || nextLoanRequests[0]?.id || '');
         // Badge count for people waiting on a call decision, before either tab that lists them is opened.
         void getAdminCallApprovals()
            .then((rows) => setCallApprovalCount(groupCallApprovals(rows, Date.now()).needsDecision.length))
            .catch(() => undefined);
         void getAdminHomeQueueCounts()
            .then(setQueueCounts)
            .catch(() => undefined);
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not load live admin data.');
      } finally {
         if (options.showLoading) setAdminDataLoading(false);
      }
   }

   useEffect(() => {
      let alive = true;

      async function load() {
         try {
            setLoading(true);
            const currentAdmin = await getCurrentAdmin(reduxUser?.id);
            if (!alive) return;

            setAdmin(currentAdmin);
            setLoading(false);
            if (currentAdmin) {
               // Deep links from the Telegram admin cards ("👤 Open in admin"): ?q= searches the
               // directory for them, ?user= opens their card and scrolls to it.
               const params = new URLSearchParams(window.location.search);
               const linkedQuery = params.get('q')?.trim() ?? '';
               const linkedUserId = params.get('user');
               if (linkedQuery) setSearch(linkedQuery);
               await refresh(linkedQuery, { showLoading: true });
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

   async function clearLinkedSearch() {
      setSearch('');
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
         setLoanLabels(await loadLoanLabels());
         // The overdue counts and the Overdue page skip a marked loan too.
         void Promise.all([getAdminOverview(), listAdminDefaultCases()])
            .then(([nextOverview, nextDefaults]) => {
               setOverview(nextOverview);
               setDefaultCases(nextDefaults);
            })
            .catch(() => undefined);
         setStatusMessage(
            kind
               ? `That loan is left out of the overdue counts and call lists now (${NOT_COUNTED_VIEW[kind].words}).`
               : 'That loan is back in the overdue counts and call lists.'
         );
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not change that loan.');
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

   async function handleLoanRequestAction(action: 'keep' | 'remove_review', selectedRequest: AdminLoanRequest | null) {
      if (!selectedRequest) return;
      setError(null);
      setStatusMessage(null);

      const nextStatus = action === 'keep' ? 'kept' : 'deleted';

      try {
         await upsertLoanRequestReview({
            loan_id: selectedRequest.id,
            borrower_user_id: selectedRequest.borrower_user_id,
            status: nextStatus,
            reason: action === 'keep' ? 'manual' : 'unsafe',
            risk_level: action === 'keep' ? 'low' : 'high',
            evidence_summary:
               action === 'keep' ? 'Admin reviewed and kept visible.' : 'Admin flagged this request for removal. No loan row was deleted.',
            admin_note: requestReviewNote,
            reviewed_by: admin?.user_id ?? reduxUser?.id ?? null
         });
         setStatusMessage(
            action === 'keep'
               ? `${selectedRequest.borrower?.username ?? 'This request'} was reviewed and kept visible.`
               : `${selectedRequest.borrower?.username ?? 'This request'} was flagged for removal review. No loan row was deleted.`
         );
         await refresh(search);
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not review this loan request.');
      }
   }

   async function handleSaveRecoveryPath() {
      if (!selectedDefaultCase) return;
      setError(null);
      setStatusMessage(null);

      try {
         await saveDefaultRecoveryPlan({
            item: selectedDefaultCase,
            recovery_path: selectedRecoveryPath,
            note: recoveryNote || `${recoveryPathLabel(selectedRecoveryPath)} selected by ${currentAdminName}.`,
            actor_user_id: admin?.user_id ?? reduxUser?.id ?? null,
            payload: {
               source: 'live_admin_panel',
               amount_due: selectedDefaultCase.amount_due,
               days_late: selectedDefaultCase.days_late
            }
         });
         setStatusMessage(`${recoveryPathLabel(selectedRecoveryPath)} saved for ${selectedDefaultCase.borrower}.`);
         await refresh(search);
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : 'Could not save this recovery path.');
      }
   }

   if (loading) {
      return <main className="min-h-screen bg-[#120429] p-8 text-xl font-black text-white">Checking admin access...</main>;
   }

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

   return (
      <AdminShell
         adminName={currentAdminName}
         adminInitial={adminInitial}
         groups={visibleNavGroups}
         counts={{
            // Home: how many kinds of thing are waiting, plus one if the daily data check found something.
            home: tasks.length + (dailyCheckFailed ? 1 : 0),
            calls: callApprovalCount,
            requests: overview?.loanRequestReviewCount ?? 0,
            defaults: overview?.defaultedLoanCount ?? 0,
            'pre-screening': queueCounts.preScreenings,
            'income-docs': queueCounts.incomeDocs,
            risk: overview?.highRiskProfileCount ?? 0
         }}
         decisions={
            adminDataLoaded ? tasks.map((task) => ({ id: task.id, count: task.count, label: task.short, tab: task.tab, tone: task.tone })) : null
         }
         activeTab={activeTab}
         onSelectTab={(tab) => setActiveTab(tab as AdminTab)}
         search={<AdminSearch pages={searchPages} users={searchUsers} requests={loanRequests} onSelect={handleSearchSelect} />}
      >
         {error ? (
            <div className="mb-5 rounded-3xl border border-red-900 bg-red-950/60 p-5 text-lg font-bold text-red-300">{error}</div>
         ) : null}
         {statusMessage ? (
            <div className="mb-5 rounded-3xl border border-emerald-900 bg-emerald-950/60 p-5 text-lg font-bold text-emerald-300">
               {statusMessage}
            </div>
         ) : null}
         {adminDataLoading ? (
            <div className="mb-5 rounded-3xl border border-purple-900 bg-purple-950/60 p-5 text-lg font-bold text-purple-300">
               Loading live Supabase data...
            </div>
         ) : null}

         {activeTab === 'home' ? (
            <AdminHome
               activeLoans={money?.activeLoans ?? overview?.activeLoanCount ?? 0}
               dailyCheck={{
                  ran: Boolean(integrityRun),
                  ok: !dailyCheckFailed,
                  issues: integrityRun?.issue_count ?? 0,
                  checkedAt: formatDateTime(integrityRun?.created_at),
                  lines: dailyCheckLines(integrityRun)
               }}
               loaded={adminDataLoaded}
               money={money}
               onOpen={setActiveTab}
               shortcuts={HOME_SHORTCUTS.map((id) => ({ id, label: searchPages.find((page) => page.id === id)?.label ?? id }))}
               tasks={tasks}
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
               needsYou={directoryNeedsYou}
               onOpenTab={setActiveTab}
               scores={directoryScores}
               aiReads={directoryAiReads}
               ages={directoryAges}
               selectedUserId={selectedUserId}
               onSelectUser={setSelectedUserId}
               handlers={{ handleWatchlistUser, handleClearRestriction, handleBanUser, handleResetMfa }}
            />
         ) : null}

         {activeTab === 'points' ? (
            <section className="space-y-6">
               <div>
                  <p className="text-sm font-black uppercase tracking-wide text-[#8336f0]">Source of truth</p>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">IOU points</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Lender-only points from <span className="font-black text-white">user_points</span> and{' '}
                     <span className="font-black text-white">point_events</span>. The guide below reads from the shared points rules
                     used by the funding code.
                  </p>
               </div>

               <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
                  <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                     <p className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Live rule</p>
                     <h3 className="mt-2 text-3xl font-black text-white">
                        {loanFundingPointsPerUsdc} IOU per 1 USDC funded + borrower bonus
                     </h3>
                     <p className="mt-3 text-lg font-bold leading-8 text-[#a89bb8]">
                        Example: a $20 loan to a first-time borrower earns $20 base IOU + 25 bonus IOU = 45 IOU.
                     </p>
                  </div>
                  <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                     <p className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Reference guide</p>
                     <h3 className="mt-2 text-3xl font-black text-white">IOU guide only</h3>
                     <p className="mt-3 text-lg font-bold leading-8 text-[#a89bb8]">
                        This is separate from borrower credit, borrower trust, Academy display rewards, and risk scoring.
                     </p>
                     <a
                        href="#iou-points-reference-guide"
                        className="mt-5 inline-flex rounded-2xl bg-[#8336f0] px-5 py-4 text-xl font-black text-white no-underline"
                     >
                        Open IOU reference guide
                     </a>
                  </div>
               </div>

               <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard
                     label="People with IOU"
                     value={users.filter((user) => hasPositivePoints(user.pointsTotal)).length}
                     note="Loaded admin directory"
                  />
                  <StatCard
                     label="IOU events"
                     value={users.reduce((sum, user) => sum + user.pointEventCount, 0)}
                     note="Recent point events loaded"
                  />
                  <StatCard
                     label="Live IOU rules"
                     value={iouPointsAwardRules.filter((rule) => rule.status === 'live').length}
                     note="Shared rules"
                  />
                  <StatCard label="Point system" value={1} note="IOU points only" />
               </div>

               <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                  <h3 className="text-3xl font-black">Current IOU balances</h3>
                  <p className="mt-2 text-lg font-bold text-[#a89bb8]">
                     Sorted by highest IOU point balance in the currently loaded admin directory.
                  </p>
                  <div className="mt-5 grid gap-4 lg:grid-cols-2">
                     {usersByIouPoints.map((user) => (
                        <article key={user.id} className="rounded-2xl border border-[#2a1453] bg-[#241044] p-5">
                           <div className="flex items-start justify-between gap-4">
                              <div>
                                 <h4 className="break-words text-2xl font-black">{user.username}</h4>
                                 <p className="mt-1 text-lg font-bold text-[#a89bb8]">{roleLabel(user.user_role)}</p>
                              </div>
                              <strong className="rounded-2xl bg-[#1c053d] px-4 py-3 text-2xl font-black text-white">
                                 {formatPointsMajor(user.pointsTotal)}
                              </strong>
                           </div>
                           <div className="mt-4 grid gap-3 sm:grid-cols-2">
                              <DirectoryMetric label="Funded loans" value={user.lentLoanCount} />
                              <DirectoryMetric label="Points updated" value={formatDate(user.pointsUpdatedAt)} />
                           </div>
                           {user.recentPointEvents.length ? (
                              <div className="mt-4 space-y-3">
                                 {user.recentPointEvents.map((event) => (
                                    <div key={event.id} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
                                       <div className="flex flex-wrap items-center justify-between gap-3">
                                          <strong className="text-lg font-black text-white">
                                             {pointEventRuleLabel(event.event_type, event.source_type)}
                                          </strong>
                                          <Badge tone="active">+{formatPointsMajor(event.delta)} IOU</Badge>
                                       </div>
                                       <p className="mt-2 text-base font-bold text-[#a89bb8]">{formatDateTime(event.created_at)}</p>
                                    </div>
                                 ))}
                              </div>
                           ) : (
                              <p className="mt-4 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4 text-lg font-bold text-[#a89bb8]">
                                 No recent IOU point events loaded.
                              </p>
                           )}
                        </article>
                     ))}
                  </div>
                  {!usersByIouPoints.length ? <EmptyPanel message="Loading IOU point balances from Supabase..." /> : null}
               </div>

               <section id="iou-points-reference-guide" className="space-y-5 scroll-mt-8">
                  <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                     <p className="text-sm font-black uppercase tracking-wide text-[#8336f0]">Reference guide</p>
                     <h3 className="mt-2 text-4xl font-black text-white">IOU points reference guide</h3>
                     <p className="mt-3 text-xl font-bold leading-8 text-[#a89bb8]">
                        Year 1 only. Later-year tokenomics stay manual until we choose to wire them into the product.
                     </p>
                  </div>
                  <div className="grid gap-5 xl:grid-cols-2">
                     {iouPointsAwardRules.map((rule) => (
                        <article key={rule.id} className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                           <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                 <p className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">{rule.system}</p>
                                 <h4 className="mt-2 text-3xl font-black text-white">{rule.action}</h4>
                              </div>
                              <Badge tone={rule.status === 'live' ? 'active' : 'watchlist'}>{ruleStatusLabel(rule.status)}</Badge>
                           </div>
                           <dl className="mt-5 grid gap-4">
                              <div>
                                 <dt className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Points</dt>
                                 <dd className="mt-1 text-2xl font-black text-white">{rule.points}</dd>
                              </div>
                              <div>
                                 <dt className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Who gets it</dt>
                                 <dd className="mt-1 text-2xl font-black text-white">{rule.actor}</dd>
                              </div>
                              <div>
                                 <dt className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Criteria</dt>
                                 <dd className="mt-1 text-xl font-bold leading-8 text-[#a89bb8]">{rule.criteria}</dd>
                              </div>
                              <div>
                                 <dt className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Example</dt>
                                 <dd className="mt-1 text-xl font-black text-white">{rule.example}</dd>
                              </div>
                           </dl>
                           {rule.bonusTiers?.length ? (
                              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                                 {rule.bonusTiers.map((tier) => (
                                    <div key={tier.id} className="rounded-2xl border border-[#2a1453] bg-[#241044] p-4">
                                       <p className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">
                                          {tier.borrowerLoanNumber}
                                       </p>
                                       <p className="mt-1 text-2xl font-black text-white">+{tier.bonusPoints} IOU</p>
                                       <p className="mt-1 text-base font-bold text-[#a89bb8]">{tier.criteria}</p>
                                    </div>
                                 ))}
                              </div>
                           ) : null}
                        </article>
                     ))}
                  </div>
               </section>
            </section>
         ) : null}

         {activeTab === 'trust-points' ? (
            <section className="space-y-6">
               <div>
                  <p className="text-sm font-black uppercase tracking-wide text-[#8336f0]">Source of truth</p>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Pandesal points</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Borrower-only Pandesal points from <span className="font-black text-white">user_trust_points</span> and{' '}
                     <span className="font-black text-white">trust_point_events</span>. These are separate from lender IOU points.
                  </p>
               </div>

               <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
                  <div className="rounded-3xl border border-emerald-900 bg-emerald-950/60 p-6 ">
                     <p className="text-sm font-black uppercase tracking-wide text-emerald-300">Current storage</p>
                     <h3 className="mt-2 text-3xl font-black text-white">Live Pandesal points ledger</h3>
                     <p className="mt-3 text-lg font-bold leading-8 text-emerald-300">
                        Milestone completions write borrower Pandesal points events into Supabase. Credit limit fields such as
                        users.cs stay separate.
                     </p>
                  </div>
                  <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                     <p className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Reference guide</p>
                     <h3 className="mt-2 text-3xl font-black text-white">Pandesal points guide only</h3>
                     <p className="mt-3 text-lg font-bold leading-8 text-[#a89bb8]">
                        This page is intentionally separate from lender IOU points so we do not mix borrower trust with lender
                        rewards.
                     </p>
                     <a
                        href="#trust-points-reference-guide"
                        className="mt-5 inline-flex rounded-2xl bg-[#8336f0] px-5 py-4 text-xl font-black text-white no-underline"
                     >
                        Open Pandesal points reference guide
                     </a>
                  </div>
               </div>

               <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard label="Borrowers loaded" value={borrowerTrustRows.length} note="Admin directory rows" />
                  <StatCard
                     label="With Pandesal points"
                     value={borrowerTrustRows.filter((user) => hasPositivePoints(user.trustPointsTotal)).length}
                     note="Stored borrower totals"
                  />
                  <StatCard
                     label="Live Pandesal points rules"
                     value={trustPointsAwardRules.filter((rule) => rule.status === 'live').length}
                     note="Milestone rules"
                  />
                  <StatCard label="Pandesal points tables" value={2} note="Balance + event ledger" />
               </div>

               <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                  <h3 className="text-3xl font-black">Current Pandesal points balances</h3>
                  <p className="mt-2 text-lg font-bold text-[#a89bb8]">
                     Sorted by highest stored Pandesal points balance in the currently loaded admin directory.
                  </p>
                  <div className="mt-5 grid gap-4 lg:grid-cols-2">
                     {usersByTrustPoints.map((user) => (
                        <article key={user.id} className="rounded-2xl border border-[#2a1453] bg-[#241044] p-5">
                           <div className="flex flex-wrap items-start justify-between gap-4">
                              <div>
                                 <h4 className="break-words text-2xl font-black">{user.username}</h4>
                                 <p className="mt-1 text-lg font-bold text-[#a89bb8]">
                                    {isUserVerified(user) ? 'Verified borrower' : 'Not verified'}
                                 </p>
                              </div>
                              <strong className="rounded-2xl bg-[#1c053d] px-4 py-3 text-2xl font-black text-white">
                                 {formatPointsMajor(user.trustPointsTotal)}
                              </strong>
                           </div>
                           <div className="mt-4 grid gap-3 sm:grid-cols-2">
                              <DirectoryMetric label="Pandesal updated" value={formatDate(user.trustPointsUpdatedAt)} />
                              <DirectoryMetric label="Pandesal events" value={user.trustPointEventCount} />
                              <DirectoryMetric label="Paid loans" value={user.paidLoanCount} />
                              <DirectoryMetric label="Credit limit" value={`$${user.cs ?? 0}`} />
                           </div>
                           {user.recentTrustPointEvents.length ? (
                              <div className="mt-4 space-y-3">
                                 {user.recentTrustPointEvents.map((event) => (
                                    <div key={event.id} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4">
                                       <div className="flex flex-wrap items-center justify-between gap-3">
                                          <strong className="text-lg font-black text-white">{trustPointEventRuleLabel(event)}</strong>
                                          <Badge tone="active">+{formatPointsMajor(event.delta)} Pandesal</Badge>
                                       </div>
                                       <p className="mt-2 text-base font-bold text-[#a89bb8]">{formatDateTime(event.created_at)}</p>
                                    </div>
                                 ))}
                              </div>
                           ) : (
                              <p className="mt-4 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4 text-lg font-bold text-[#a89bb8]">
                                 No Pandesal points events loaded yet.
                              </p>
                           )}
                        </article>
                     ))}
                  </div>
                  {!borrowerTrustRows.length ? <EmptyPanel message="No borrower rows loaded yet." /> : null}
               </div>

               <section id="trust-points-reference-guide" className="space-y-5 scroll-mt-8">
                  <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                     <p className="text-sm font-black uppercase tracking-wide text-[#8336f0]">Reference guide</p>
                     <h3 className="mt-2 text-4xl font-black text-white">Pandesal points reference guide</h3>
                     <p className="mt-3 text-xl font-bold leading-8 text-[#a89bb8]">
                        These live rules are stored as milestone definitions and awarded through the borrower Pandesal points ledger.
                     </p>
                  </div>
                  <div className="grid gap-5 xl:grid-cols-2">
                     {trustPointsAwardRules.map((rule) => (
                        <article key={rule.id} className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                           <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                 <p className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">{rule.system}</p>
                                 <h4 className="mt-2 text-3xl font-black text-white">{rule.action}</h4>
                              </div>
                              <Badge tone={rule.status === 'live' ? 'active' : 'watchlist'}>{ruleStatusLabel(rule.status)}</Badge>
                           </div>
                           <dl className="mt-5 grid gap-4">
                              <div>
                                 <dt className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Points</dt>
                                 <dd className="mt-1 text-2xl font-black text-white">{rule.points}</dd>
                              </div>
                              <div>
                                 <dt className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Who gets it</dt>
                                 <dd className="mt-1 text-2xl font-black text-white">{rule.actor}</dd>
                              </div>
                              <div>
                                 <dt className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Criteria</dt>
                                 <dd className="mt-1 text-xl font-bold leading-8 text-[#a89bb8]">{rule.criteria}</dd>
                              </div>
                              <div>
                                 <dt className="text-sm font-black uppercase tracking-wide text-[#a89bb8]">Example</dt>
                                 <dd className="mt-1 text-xl font-black text-white">{rule.example}</dd>
                              </div>
                           </dl>
                        </article>
                     ))}
                  </div>
               </section>
            </section>
         ) : null}

         {activeTab === 'defaults' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Default recovery</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Live overdue loans plus active recovery cases. Saving a path creates or updates a recovery case and audit action.
                  </p>
               </div>
               <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard label="Overdue loans" value={overview?.defaultedLoanCount ?? 0} note="Live from loans" />
                  <StatCard label="Recovery cases" value={overview?.recoveryReviewCount ?? 0} note="Needs review / active" />
                  <StatCard label="Active loans" value={overview?.activeLoanCount ?? 0} note="Funded and unpaid" />
                  <StatCard label="High risk" value={overview?.highRiskProfileCount ?? 0} note="Risk profile rows" />
               </div>
               {!defaultCases.length ? <EmptyPanel message="No overdue loans or active recovery cases found." /> : null}
               {defaultCases.length ? (
                  <div className="grid items-start gap-5 xl:grid-cols-[minmax(360px,520px)_minmax(0,1fr)]">
                     <div className="self-start overflow-hidden rounded-3xl border border-[#2a1453] bg-[#1c0a3a] ">
                        {defaultCases.map((item) => (
                           <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                 setSelectedDefaultCaseId(item.id);
                                 setSelectedRecoveryPath(item.recovery_path ?? 'repay_now');
                                 setRecoveryNote(item.admin_note ?? '');
                              }}
                              className={`block w-full border-b border-[#2a1453] p-5 text-left transition last:border-b-0 hover:bg-[#241044] ${
                                 selectedDefaultCase?.id === item.id ? 'bg-[#241044]' : 'bg-[#1c0a3a]'
                              }`}
                           >
                              <div className="flex items-start justify-between gap-4">
                                 <div>
                                    <h3 className="text-2xl font-black">{item.borrower}</h3>
                                    <p className="mt-2 text-lg text-[#a89bb8]">
                                       Lender: {item.lender} · due {formatDate(item.due_date)}
                                    </p>
                                 </div>
                                 <strong className="text-3xl font-black">{formatMoney(item.amount_due)}</strong>
                              </div>
                              <div className="mt-4 flex flex-wrap gap-3">
                                 <Badge tone={item.days_late > 0 ? 'overdue' : 'default'}>{item.days_late} days late</Badge>
                                 <Badge tone={item.status}>{item.status.replace('_', ' ')}</Badge>
                                 <Badge tone={item.source}>{item.source === 'overdue_loan' ? 'live loan' : 'recovery case'}</Badge>
                              </div>
                              <p className="mt-4 text-lg leading-7 text-[#a89bb8]">
                                 {item.evidence_summary ?? item.borrower_explanation ?? 'No admin evidence note yet.'}
                              </p>
                           </button>
                        ))}
                     </div>
                     {selectedDefaultCase ? (
                        <div className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-6 ">
                           <div className="flex flex-wrap items-start justify-between gap-4">
                              <div>
                                 <h3 className="text-3xl font-black">Recovery plan</h3>
                                 <p className="mt-2 text-lg font-bold text-[#a89bb8]">
                                    {selectedDefaultCase.borrower} owes {formatMoney(selectedDefaultCase.amount_due)}.
                                 </p>
                              </div>
                              <Badge tone={selectedDefaultCase.status}>{selectedDefaultCase.status.replace('_', ' ')}</Badge>
                           </div>
                           <div className="mt-5 grid gap-4 lg:grid-cols-2">
                              {recoveryPaths.map((path) => (
                                 <button
                                    key={path.name}
                                    type="button"
                                    onClick={() => setSelectedRecoveryPath(path.name)}
                                    className={`rounded-2xl border p-5 text-left transition ${
                                       selectedRecoveryPath === path.name
                                          ? 'border-[#8336f0] bg-[#2a1453] shadow-[0_0_0_3px_rgba(131,54,240,0.12)]'
                                          : 'border-[#3d1f6e] bg-[#241044] hover:border-[#8336f0]'
                                    }`}
                                 >
                                    <span className="mb-3 inline-flex rounded-full bg-[#241044] px-3 py-1 text-sm font-black uppercase tracking-wide text-[#8336f0]">
                                       {selectedRecoveryPath === path.name ? 'Selected' : 'Choose'}
                                    </span>
                                    <strong className="block text-2xl font-black">{path.label}</strong>
                                    <span className="mt-2 block text-lg text-[#a89bb8]">{path.detail}</span>
                                 </button>
                              ))}
                           </div>
                           <label className="mt-5 grid gap-2 text-sm font-black uppercase tracking-wide text-[#a89bb8]">
                              Admin note
                              <textarea
                                 value={recoveryNote}
                                 onChange={(event) => setRecoveryNote(event.target.value)}
                                 className="min-h-28 rounded-2xl border border-[#3d1f6e] bg-[#241044] p-4 text-lg font-bold normal-case tracking-normal text-white placeholder:text-[#a89bb8]"
                                 placeholder="Record the team decision or next step"
                              />
                           </label>
                           <button
                              type="button"
                              onClick={handleSaveRecoveryPath}
                              className="mt-5 w-full rounded-2xl bg-[#8336f0] px-5 py-4 text-xl font-black text-white"
                           >
                              Save recovery plan
                           </button>
                           <p className="mt-3 text-base font-bold text-[#a89bb8]">
                              This records the plan and audit action. It does not silently change repayment amounts or send money.
                           </p>
                        </div>
                     ) : null}
                  </div>
               ) : null}
            </section>
         ) : null}

         {activeTab === 'requests' ? (
            <RequestPipelineSection
               onOpenRequest={setSelectedRequestId}
               onRemoveRequest={(id) => {
                  const request = loanRequests.find((r) => r.id === id);
                  if (request) setRemovingRequest(request);
                  return Boolean(request);
               }}
               version={requestsVersion}
               findRequestId={searchedRequestId}
               onFindDone={searchDone}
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

         {activeTab === 'requests' && callApprovalCount ? (
            <p className="mt-6 text-sm text-[#a89bb8]">
               {callApprovalCount === 1 ? '1 new borrower is' : `${callApprovalCount} new borrowers are`} waiting for a yes or no after their call.{' '}
               <button type="button" onClick={() => setActiveTab('calls')} className="inline-flex min-h-11 items-center font-semibold text-[#b99cff] underline underline-offset-2 sm:min-h-0">
                  Open Calls
               </button>
            </p>
         ) : null}

         {activeTab === 'requests' ? (
            <details
               id="loan-request-review"
               open={fullRequestList}
               onToggle={(event) => setFullRequestList(event.currentTarget.open)}
               className="group mt-2 scroll-mt-28 space-y-6"
            >
               <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg text-sm font-semibold text-[#cfc6dd] hover:text-white [&::-webkit-details-marker]:hidden">
                  <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-[#a89bb8] transition-transform group-open:rotate-90 motion-reduce:transition-none" />
                  Every sent request, test accounts too <span className="font-normal tabular-nums text-[#a89bb8]">{loanRequests.length}</span>
               </summary>
               {!loanRequests.length ? <EmptyPanel message="No open loan requests found." /> : null}
               {loanRequests.length ? (
                  <div className="grid items-start gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
                     <ul className="overflow-hidden rounded-2xl border border-[#2a1453] bg-[#1c0a3a]">
                        {loanRequests.map((request) => (
                           <li
                              key={request.id}
                              className={`relative border-b border-[#2a1453] p-4 last:border-b-0 ${selectedRequest?.id === request.id ? 'bg-[#34234f]' : ''} ${request.market === 'ID' ? 'border-l-4 border-l-[#ce1126]' : ''}`}
                           >
                              {/* Covers the whole row: a tap anywhere but the name shows everything about the request. */}
                              <button
                                 type="button"
                                 aria-label={`Show the request from ${request.borrower?.username ?? 'unknown borrower'}`}
                                 aria-pressed={selectedRequest?.id === request.id}
                                 onClick={() => showRequest(request.id)}
                                 className="absolute inset-0 h-full w-full cursor-pointer"
                              />
                              <div className="flex items-start justify-between gap-3">
                                 <h3 className="flex min-w-0 flex-wrap items-center gap-2 break-all text-lg font-bold text-white">
                                    <BorrowerNameLink
                                       userId={request.borrower_user_id}
                                       username={request.borrower?.username}
                                       className="relative z-10"
                                    />
                                    {request.market === 'ID' ? <IndonesiaBadge /> : null}
                                 </h3>
                                 <strong className="text-lg text-white">{formatMoney(request.loan_amount)}</strong>
                              </div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                 <Pill tone={request.hold ? 'warn' : 'default'}>{holdWords(request.hold)?.badge ?? 'On the board'}</Pill>
                                 {request.review ? <Pill>{request.review.status.replace('_', ' ')}</Pill> : null}
                                 <AdminStatusBadge status={deriveBorrowerStatus(request.borrower ?? {})} />
                              </div>
                              <p className="mt-2 line-clamp-2 break-words text-sm text-[#a89bb8]">{request.reason}</p>
                           </li>
                        ))}
                     </ul>
                     {selectedRequest ? (
                        <div className="min-w-0 scroll-mt-28" ref={requestDetailRef}>
                           {renderRequestDetail(selectedRequest)}
                        </div>
                     ) : null}
                  </div>
               ) : null}
            </details>
         ) : null}

         {activeTab === 'risk' ? (
            <RiskAssessmentSection
               directoryRows={users}
               adminDataLoading={adminDataLoading}
               adminDataLoaded={adminDataLoaded}
               currentAdminId={admin?.user_id ?? reduxUser?.id ?? null}
            />
         ) : null}

         {activeTab === 'self-lending' ? <SelfLendingSection /> : null}

         {activeTab === 'mule-risk' ? <MuleRiskSection /> : null}

         {activeTab === 'refunds' ? <RefundSection /> : null}

         {activeTab === 'analytics' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Growth &amp; analytics</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">Users, roles, verifications, and loan performance at a glance.</p>
               </div>
               <GrowthAnalyticsSection />
            </section>
         ) : null}

         {activeTab === 'progress' ? <ProgressSection /> : null}

         {activeTab === 'test-lab' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Test lab</h2>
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
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Post links</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     A tracked link for each Facebook post, and how many clicks, sign-ups and borrowers each one brought.
                  </p>
               </div>
               <PostLinksSection />
            </section>
         ) : null}

         {activeTab === 'audience' ? <AudienceSection /> : null}

         {activeTab === 'signups' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Sign-up sources</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Where new accounts came from, which browser or app they signed up in, how, and how far they got.
                  </p>
               </div>
               <SignupSourcesSection />
            </section>
         ) : null}

         {activeTab === 'borrower-profile' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Borrower profile</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Who our users are — age, gender, where they live, income — and which groups repay best, to decide who to target next.
                  </p>
               </div>
               <BorrowerProfileSection />
            </section>
         ) : null}

         {activeTab === 'on-chain' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">On-chain (Base)</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">Admin wallet & LoanManager activity, via Dune.</p>
               </div>
               <OnChainSection />
            </section>
         ) : null}

         {activeTab === 'ux-health' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">UX health</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Where users get stuck or frustrated — sign-in, onboarding, rage clicks, and errors.
                  </p>
               </div>
               <UxHealthSection />
            </section>
         ) : null}

         {activeTab === 'loans' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Loans</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Every loan — requested, active, paid back, or not paid back. Filter and search to dig in.
                  </p>
               </div>
               <LoanExplorerSection />
            </section>
         ) : null}

         {activeTab === 'coming-due' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Coming due</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Active loans by due date, with a countdown and borrower contact info — so we can nudge before anything defaults.
                  </p>
               </div>
               <ComingDueSection
                  onExtend={(loanId) => {
                     setExtensionLoanId(loanId);
                     setActiveTab('extensions');
                  }}
               />
            </section>
         ) : null}

         {activeTab === 'extensions' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Loan extensions</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Push a funded loan&apos;s due date out. Both the borrower and the lender are notified automatically.
                  </p>
               </div>
               <LoanExtensionSection initialLoanId={extensionLoanId} actorUserId={admin?.user_id ?? reduxUser?.id ?? null} />
            </section>
         ) : null}

         {activeTab === 'referrals' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Referral codes</h2>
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
         {activeTab === 'stuck' ? <StuckPeopleSection /> : null}
         {activeTab === 'ai-brain' ? <AiBrainSection /> : null}
         {activeTab === 'ai-rules' ? <AiRulesSection /> : null}
         {activeTab === 'income-checks' ? <IncomeCheckList /> : null}

         {activeTab === 'proof-requests' ? <ProofRequestsSection /> : null}

         {activeTab === 'bills' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Bills</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     What we owe right now (BitRepo vault, affiliates, lenders whose borrower is late), paid in one tap.
                  </p>
               </div>
               <BillsSection />
            </section>
         ) : null}

         {activeTab === 'credit-line' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Credit line</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     What to pay now, the BitRepo vault, the original advance being paid back, and the lender&apos;s monthly report.
                  </p>
               </div>
               <CreditLineSection />
            </section>
         ) : null}

         {activeTab === 'credit-line-cost' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Credit line real cost</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Team only. The same real-cost analytics for the loans funded from the credit line (BitRepo) only, since it started: our fee, the
                     exchange-rate move and exchange fees.
                  </p>
               </div>
               <BorrowerCostSection scope="credit_line" />
            </section>
         ) : null}

         {activeTab === 'real-cost' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Borrower real cost</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Team only. What loans really cost borrowers in pesos and rupiah: our fee, plus the exchange-rate move between cashing out and buying USDC back, plus exchange fees.
                  </p>
               </div>
               <BorrowerCostSection />
            </section>
         ) : null}

         {activeTab === 'marketing' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Marketing</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     How close we are to this month&apos;s lending goal, what each week needs, what marketing costs per real borrower, and who to contact.
                  </p>
               </div>
               <MarketingSection />
            </section>
         ) : null}

         {activeTab === 'borrower-contacts' ? (
            <section className="space-y-6">
               <div>
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Borrower contacts</h2>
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
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Email users</h2>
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
                  <h2 className="break-words text-2xl font-black sm:text-3xl">Campaigns</h2>
                  <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
                     Bring borrowers back — automatically after they repay, or with a one-off message to an audience. Each person
                     gets it on Messenger if they&apos;ve messaged us in the last day, otherwise by email and app notification.
                  </p>
               </div>
               <CampaignsSection />
            </section>
         ) : null}

         {activeTab === 'calls' ? <CallApprovalsSection onCountChange={setCallApprovalCount} /> : null}

         {activeTab === 'call-today' ? <CallTodaySection /> : null}

         {activeTab === 'agencies' ? <AgenciesSection /> : null}

         {activeTab === 'old-loan-plans' ? <OldLoanPlansSection /> : null}

         {activeTab === 'rejected' ? <RejectedSection /> : null}

         {activeTab === 'waiting-to-book' ? <WaitingToBookSection /> : null}

         {activeTab === 'next-loans' ? <NextLoanSection /> : null}

         {activeTab === 'fillout' ? <FilloutSection /> : null}

         {activeTab === 'calendar' ? <CalendarSection /> : null}

         {activeTab === 'chat' ? <SupportChatSection /> : null}

         {activeTab === 'whatsapp' ? <WhatsAppInboxSection /> : null}

         {activeTab === 'relay' && isFundingAdmin ? <RelayLinksSection /> : null}

         {activeTab === 'payout-wallet' ? <IdPayoutWalletPanel /> : null}

         {activeTab === 'demo-platform' ? <DemoB2BSection page="platform" /> : null}
         {activeTab === 'demo-b2c-dashboard' ? <DemoB2CSection page="dashboard" /> : null}
         {activeTab === 'demo-b2c-assets' ? <DemoB2CSection page="assets" /> : null}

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

import type { MoneyLoan } from '@/app/admin/adminHomeModel';
import type { CalAvailability, CalOverride, CalSchedule } from '@/app/admin/calendarModel';
import type { FormCheck } from '@/app/admin/callFormCheck';
import { isFreshRequest } from '@/app/admin/freshRequest';
import { incomeDocWaiting } from '@/app/admin/incomeDocModel';
import { daysPastDue, dueNow, isLateAt, isLoanLate, type LateLoan, lateOwed, partText } from '@/app/admin/lateRule';
import { messengerReadByUser, type MessengerReadState } from '@/app/admin/messengerReadModel';
import { openPdfCopy } from '@/app/admin/openPdfCopy';
import { type PaidExtensionKind, paidExtensionNotice, type PaidExtensionQuote } from '@/app/admin/paidExtension';
import { type PaperChecksLoad, withPaperChecks } from '@/app/admin/paperCheckLines';
import type { PipelineFacts } from '@/app/admin/requestPipeline';
import type { UnsentWhy } from '@/app/admin/unsentWhy';
import { DEFAULT_LOAN_TIMEZONE, getDaysUntilDueDay, getLoanTimezone } from '@/lib/loanDeadline';
import type { OpenProofLink, ProofAnswers, ProofItem } from '@/lib/proofRequests';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

export type AdminRole = 'owner' | 'admin' | 'support';
export type NoticeAudience = 'borrower' | 'lender' | 'candidate_lender' | 'admin';
export type RestrictionStatus = 'active' | 'watchlist' | 'banned';
export type AccountStatus = 'active' | 'blocked' | 'banned';
export type RiskLevel = 'low' | 'medium' | 'high';
export type UserRole = 'borrower' | 'lender' | 'unset';
export type RecoveryPath = 'repay_now' | 'extension' | 'payment_plan' | 'bridge_loan' | 'manual';

export interface AdminUser {
   id: string;
   user_id: string;
   role: AdminRole;
   active: boolean;
   display_name: string | null;
}

export interface AdminRiskProfile {
   id?: string;
   user_id: string;
   score: number;
   risk_level: RiskLevel;
   status: 'active' | 'watchlist' | 'blocked';
   algorithm_version?: string | null;
   algorithm_note?: string | null;
   override_score?: number | null;
   override_reason?: string | null;
   calculated_at?: string | null;
   updated_at?: string | null;
}

export interface AdminRestriction {
   id: string;
   user_id: string;
   status: RestrictionStatus;
   reason: string;
   risk_level: RiskLevel;
   evidence_summary: string | null;
   admin_note: string | null;
   restricted_at: string | null;
   unrestricted_at: string | null;
   updated_at: string | null;
}

export interface AdminPointEvent {
   id: number;
   user_id: string;
   event_type: string;
   delta: number | string;
   source_type: string;
   source_id: string;
   created_at: string;
   metadata: Record<string, any>;
}

export interface AdminDirectoryUser {
   id: string;
   username: string;
   email: string | null;
   // Real name: Facebook sign-ups have a placeholder username (user-xxxxxx), so search matches these too.
   display_name: string | null;
   facebook_name: string | null;
   wallet_address: string | null;
   wallet_provider: string | null;
   wallet_connector_name: string | null;
   wallet_chain_id: number | null;
   user_role: UserRole;
   account_status: AccountStatus;
   is_world_id: 'ACTIVE' | 'INACTIVE' | null;
   is_didit: 'ACTIVE' | 'INACTIVE' | null;
   // Facebook Messenger contact confirmation (the required contact step). messenger_verified_at is set
   // when they confirm; messenger_psid is the SendPulse contact id we can message them on.
   messenger_verified_at: string | null;
   messenger_psid: string | null;
   whatsapp_verified_at: string | null;
   // Connect → Approve → Apply gate (approved by an admin after the video call) and their latest call.
   loan_access_status: 'none' | 'pending' | 'approved' | 'rejected' | null;
   video_call_starts_at: string | null;
   video_call_outcome: 'attended' | 'no_show' | null;
   // Didit session state, for the shared status badge (see adminStatus.ts).
   didit_id_status: string | null;
   didit_submitted_at: string | null;
   cs: number | null;
   mal: number | null;
   nal: number | null;
   created_at: string | null;
   updated_at: string | null;
   /** Loan requests from the last 7 days (freshRequest.ts); older ones no longer count as asking. */
   openRequestCount: number;
   borrowedLoanCount: number;
   activeLoanCount: number;
   overdueLoanCount: number;
   paidLoanCount: number;
   lentLoanCount: number;
   totalBorrowedAmount: number;
   totalRepaymentAmount: number;
   totalRepaidAmount: number;
   outstandingDue: number;
   lastLoanAt: string | null;
   pointsTotal: number | string;
   pointsUpdatedAt: string | null;
   pointEventCount: number;
   latestPointEventAt: string | null;
   recentPointEvents: AdminPointEvent[];
   trustPointsTotal: number | string;
   trustPointsUpdatedAt: string | null;
   trustPointEventCount: number;
   latestTrustPointEventAt: string | null;
   recentTrustPointEvents: AdminPointEvent[];
   restriction: AdminRestriction | null;
   riskProfile: AdminRiskProfile | null;
   // Latest login location from auth_ip_log (IP geolocation, not KYC). Null if never seen.
   countryIso: string | null;
   city: string | null;
   lastSeenAt: string | null;
}

export interface AdminLoanRecord {
   id: string;
   tracking_id: string;
   borrower_user_id: string | null;
   lender_user_id: string | null;
   borrower_wallet: string | null;
   lender_wallet: string | null;
   loan_amount: number;
   total_repayment_amount: number;
   repaid_amount: number | null;
   due_date: string;
   // Zone the due day is measured in (saved on the loan); see src/lib/loanDeadline.ts.
   due_timezone: string | null;
   /** Loans paid back in parts: [{ due, amount }]. Read it through lateRule.ts. */
   repayment_schedule: unknown;
   reason: string;
   coin: string;
   loan_status: 'Requested' | 'Lent' | null;
   repayment_status: 'Unpaid' | 'Partial' | 'Paid' | null;
   is_test: boolean;
   created_at: string | null;
   funded_at: string | null;
   /** Refunded, or closed by the Mahjid program (adminStatus.ts isClosedOldLoan). Only listAdminLoans reads them. */
   refunded_at?: string | null;
   offplatform_settled_at?: string | null;
   // 'ID' = an Indonesia-track request (loans.market); shown with the 🇮🇩 badge.
   market: 'ID' | null;
   borrower: Pick<
      AdminDirectoryUser,
      'id' | 'username' | 'wallet_address' | 'user_role' | 'account_status' | 'is_world_id' | 'is_didit'
   > | null;
   lender: Pick<
      AdminDirectoryUser,
      'id' | 'username' | 'wallet_address' | 'user_role' | 'account_status' | 'is_world_id' | 'is_didit'
   > | null;
}

export interface AdminLoanRequestReview {
   id: string;
   loan_id: string | null;
   borrower_user_id: string | null;
   status: 'needs_review' | 'reported' | 'duplicate' | 'kept' | 'deleted';
   reason: 'spam' | 'duplicate' | 'unsafe' | 'bad_data' | 'manual' | null;
   risk_level: RiskLevel;
   evidence_summary: string | null;
   admin_note: string | null;
   reviewed_by: string | null;
   reviewed_at: string | null;
   updated_at: string | null;
}

export interface AdminLoanRequest extends AdminLoanRecord {
   /** Why lenders can't see it yet ('awaiting_proof', 'awaiting_call', 'over_cap'…); null = on the board. */
   hold: string | null;
   review: AdminLoanRequestReview | null;
}

export interface AdminDefaultCase {
   id: string;
   source: 'recovery_case' | 'overdue_loan';
   case_id: string | null;
   loan_id: string | null;
   borrower_user_id: string | null;
   lender_user_id: string | null;
   borrower: string;
   lender: string;
   amount_due: number;
   due_date: string | null;
   days_late: number;
   status: string;
   recovery_path: RecoveryPath | null;
   borrower_explanation: string | null;
   evidence_summary: string | null;
   admin_note: string | null;
   created_at: string | null;
   updated_at: string | null;
}

export interface AdminOverview {
   allUserCount: number;
   openLoanRequestCount: number;
   activeLoanCount: number;
   defaultedLoanCount: number;
   recoveryReviewCount: number;
   bannedUserCount: number;
   watchlistUserCount: number;
   loanRequestReviewCount: number;
   highRiskProfileCount: number;
}

export interface AdminIntegrityRun {
   id: string;
   status: 'success' | 'warning' | 'error';
   issue_count: number;
   summary: Record<string, any>;
   created_at: string;
}

export interface NoticeTemplateInput {
   audience: NoticeAudience;
   notice_type: string;
   title: string;
   body: string;
   metadata?: Record<string, unknown>;
}

type AnyRow = Record<string, any>;

async function requireOk<T>(request: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
   const { data, error } = await request;
   if (error) throw error;
   return data;
}

// loans.market comes with the Indonesia-track migration (20261107120000). Until it's applied the
// query is retried without the extra columns, so the admin keeps working either way.
async function requireOkWithExtraColumns<T>(
   make: (extraColumns: string) => PromiseLike<{ data: T; error: unknown }>,
   extraColumns: string
): Promise<T> {
   const first = await make(extraColumns);
   if (!first.error) return first.data;
   return requireOk(make(''));
}

async function optionalOk<T>(request: PromiseLike<{ data: T; error: unknown }>, fallback: T): Promise<T> {
   const { data, error } = await request;
   if (error) return fallback;
   return data ?? fallback;
}

/** Loans the team left out of the late numbers (loan_not_counted, see loanLabels.ts). Unreadable = none left out. */
async function leftOutLoanIds(): Promise<ReadonlySet<string>> {
   const rows = await optionalOk<AnyRow[]>(getSupabaseBrowserClient().from('loan_not_counted').select('loan_id'), []);
   return new Set(rows.map((row) => row.loan_id as string));
}

async function optionalCount(request: PromiseLike<{ count: number | null; error: unknown }>): Promise<number> {
   const { count, error } = await request;
   if (error) return 0;
   return count ?? 0;
}

function countFromResult(count: number | null): number {
   return count ?? 0;
}

function toNumber(value: unknown): number {
   const numberValue = Number(value ?? 0);
   return Number.isFinite(numberValue) ? numberValue : 0;
}

function shortUser(row: AdminDirectoryUser | undefined | null) {
   if (!row) return null;
   return {
      id: row.id,
      username: row.username,
      wallet_address: row.wallet_address,
      user_role: row.user_role,
      account_status: row.account_status,
      is_world_id: row.is_world_id,
      is_didit: row.is_didit
   };
}

function daysLate(dueDate: string | null | undefined, dueTimezone?: string | null) {
   return Math.max(0, daysPastDue(dueDate, dueTimezone) ?? 0);
}

function outstandingDue(loan: Pick<AdminLoanRecord, 'total_repayment_amount' | 'repaid_amount'>) {
   return Math.max(0, toNumber(loan.total_repayment_amount) - toNumber(loan.repaid_amount));
}

function normalizeRole(role: unknown): UserRole {
   return role === 'borrower' || role === 'lender' ? role : 'unset';
}

function normalizeAccountStatus(status: unknown): AccountStatus {
   return status === 'blocked' || status === 'banned' ? status : 'active';
}

function normalizeRiskLevel(value: unknown): RiskLevel {
   return value === 'high' || value === 'medium' ? value : 'low';
}

function mapRiskProfile(row: AnyRow | undefined): AdminRiskProfile | null {
   if (!row) return null;
   return {
      id: row.id,
      user_id: row.user_id,
      score: toNumber(row.score),
      risk_level: normalizeRiskLevel(row.risk_level),
      status: row.status === 'blocked' || row.status === 'watchlist' ? row.status : 'active',
      algorithm_version: row.algorithm_version ?? null,
      algorithm_note: row.algorithm_note ?? null,
      override_score: row.override_score ?? null,
      override_reason: row.override_reason ?? null,
      calculated_at: row.calculated_at ?? row.computed_at ?? null,
      updated_at: row.updated_at ?? null
   };
}

function mapRestriction(row: AnyRow | undefined): AdminRestriction | null {
   if (!row) return null;
   return {
      id: row.id,
      user_id: row.user_id,
      status: row.status === 'banned' || row.status === 'active' ? row.status : 'watchlist',
      reason: row.reason ?? 'manual',
      risk_level: normalizeRiskLevel(row.risk_level),
      evidence_summary: row.evidence_summary ?? null,
      admin_note: row.admin_note ?? null,
      restricted_at: row.restricted_at ?? null,
      unrestricted_at: row.unrestricted_at ?? null,
      updated_at: row.updated_at ?? null
   };
}

function mapLoan(row: AnyRow, usersById: Map<string, AdminDirectoryUser>): AdminLoanRecord {
   return {
      id: row.id,
      tracking_id: row.tracking_id,
      borrower_user_id: row.borrower_user_id ?? null,
      lender_user_id: row.lender_user_id ?? null,
      borrower_wallet: row.borrower_wallet ?? null,
      lender_wallet: row.lender_wallet ?? null,
      loan_amount: toNumber(row.loan_amount),
      total_repayment_amount: toNumber(row.total_repayment_amount),
      repaid_amount: row.repaid_amount == null ? null : toNumber(row.repaid_amount),
      due_date: row.due_date,
      due_timezone: row.due_timezone ?? null,
      repayment_schedule: row.repayment_schedule ?? null,
      reason: row.reason,
      coin: row.coin,
      loan_status: row.loan_status ?? null,
      repayment_status: row.repayment_status ?? null,
      is_test: Boolean(row.is_test),
      created_at: row.created_at ?? null,
      funded_at: row.funded_at ?? null,
      refunded_at: row.refunded_at ?? null,
      offplatform_settled_at: row.offplatform_settled_at ?? null,
      market: row.market === 'ID' ? 'ID' : null,
      borrower: shortUser(row.borrower_user_id ? usersById.get(row.borrower_user_id) : null),
      lender: shortUser(row.lender_user_id ? usersById.get(row.lender_user_id) : null)
   };
}

function mapReview(row: AnyRow | undefined): AdminLoanRequestReview | null {
   if (!row) return null;
   return {
      id: row.id,
      loan_id: row.loan_id ?? null,
      borrower_user_id: row.borrower_user_id ?? null,
      status: row.status ?? 'needs_review',
      reason: row.reason ?? null,
      risk_level: normalizeRiskLevel(row.risk_level),
      evidence_summary: row.evidence_summary ?? null,
      admin_note: row.admin_note ?? null,
      reviewed_by: row.reviewed_by ?? null,
      reviewed_at: row.reviewed_at ?? null,
      updated_at: row.updated_at ?? null
   };
}

function mapPointEvent(row: AnyRow): AdminPointEvent {
   return {
      id: toNumber(row.id),
      user_id: row.user_id,
      event_type: row.event_type,
      delta: row.delta ?? 0,
      source_type: row.source_type,
      source_id: row.source_id,
      created_at: row.created_at,
      metadata: row.metadata ?? {}
   };
}

async function fetchUsersByIds(userIds: string[]): Promise<Map<string, AdminDirectoryUser>> {
   const uniqueIds = [...new Set(userIds.filter(Boolean))];
   if (!uniqueIds.length) return new Map();

   const rows = await requireOk<AnyRow[]>(
      getSupabaseBrowserClient()
         .from('users')
         .select(
            'id,username,email,wallet_address,wallet_provider,wallet_connector_name,wallet_chain_id,user_role,account_status,is_world_id,is_didit,messenger_verified_at,messenger_psid,whatsapp_verified_at,loan_access_status,video_call_starts_at,video_call_outcome,didit_id_status,didit_submitted_at,cs,mal,nal,created_at,updated_at'
         )
         .in('id', uniqueIds)
   );

   const emptyLoans: AnyRow[] = [];
   return buildDirectoryRows(rows, emptyLoans, [], [], [], [], [], []).then((users) => new Map(users.map((user) => [user.id, user])));
}

async function buildDirectoryRows(
   userRows: AnyRow[],
   loanRows: AnyRow[],
   restrictionRows: AnyRow[],
   riskRows: AnyRow[],
   pointRows: AnyRow[],
   pointEventRows: AnyRow[],
   trustPointRows: AnyRow[],
   trustPointEventRows: AnyRow[],
   ipLogRows: AnyRow[] = []
): Promise<AdminDirectoryUser[]> {
   // Newest sighting first, so the first row per user with a country is their latest known location.
   const latestIpByUserId = [...ipLogRows]
      .sort((first, second) => new Date(second.last_seen_at).getTime() - new Date(first.last_seen_at).getTime())
      .reduce((byUser, row) => {
         const current = byUser.get(row.user_id);
         if (!current) byUser.set(row.user_id, row);
         else if (!current.country_iso && row.country_iso) byUser.set(row.user_id, { ...row, last_seen_at: current.last_seen_at });
         return byUser;
      }, new Map<string, AnyRow>());
   const restrictionsByUserId = new Map(restrictionRows.map((row) => [row.user_id, mapRestriction(row)]));
   const riskByUserId = new Map(riskRows.map((row) => [row.user_id, mapRiskProfile(row)]));
   const pointsByUserId = new Map(pointRows.map((row) => [row.user_id, row]));
   const trustPointsByUserId = new Map(trustPointRows.map((row) => [row.user_id, row]));
   const pointEventsByUserId = pointEventRows.reduce((eventsByUser, row) => {
      const userEvents = eventsByUser.get(row.user_id) ?? [];
      userEvents.push(mapPointEvent(row));
      eventsByUser.set(row.user_id, userEvents);
      return eventsByUser;
   }, new Map<string, AdminPointEvent[]>());
   const trustPointEventsByUserId = trustPointEventRows.reduce((eventsByUser, row) => {
      const userEvents = eventsByUser.get(row.user_id) ?? [];
      userEvents.push(mapPointEvent(row));
      eventsByUser.set(row.user_id, userEvents);
      return eventsByUser;
   }, new Map<string, AdminPointEvent[]>());
   const now = Date.now();

   return userRows.map((row) => {
      const userLoans = loanRows.filter((loan) => loan.borrower_user_id === row.id || loan.lender_user_id === row.id);
      const borrowedLoans = userLoans.filter((loan) => loan.borrower_user_id === row.id);
      const lentLoans = userLoans.filter((loan) => loan.lender_user_id === row.id);
      const openRequests = borrowedLoans.filter((loan) => loan.loan_status === 'Requested');
      const activeLoans = borrowedLoans.filter((loan) => loan.loan_status === 'Lent' && loan.repayment_status !== 'Paid');
      const overdueLoans = activeLoans.filter((loan) => isLoanLate(loan, now));
      const paidLoans = borrowedLoans.filter((loan) => loan.repayment_status === 'Paid' && !loan.refunded_at);
      const loanActivityDates = userLoans
         .map((loan) => loan.funded_at ?? loan.created_at ?? null)
         .filter(Boolean)
         .sort((first, second) => new Date(second).getTime() - new Date(first).getTime());
      const userPointEvents = pointEventsByUserId.get(row.id) ?? [];
      const latestPointEventAt = userPointEvents[0]?.created_at ?? null;
      const pointsRow = pointsByUserId.get(row.id);
      const userTrustPointEvents = trustPointEventsByUserId.get(row.id) ?? [];
      const latestTrustPointEventAt = userTrustPointEvents[0]?.created_at ?? null;
      const trustPointsRow = trustPointsByUserId.get(row.id);

      return {
         id: row.id,
         username: row.username ?? 'Unnamed user',
         email: row.email ?? null,
         display_name: row.display_name ?? null,
         facebook_name: row.facebook_name ?? null,
         wallet_address: row.wallet_address ?? null,
         wallet_provider: row.wallet_provider ?? null,
         wallet_connector_name: row.wallet_connector_name ?? null,
         wallet_chain_id: row.wallet_chain_id ?? null,
         user_role: normalizeRole(row.user_role),
         account_status: normalizeAccountStatus(row.account_status),
         is_world_id: row.is_world_id ?? null,
         is_didit: row.is_didit ?? null,
         messenger_verified_at: row.messenger_verified_at ?? null,
         messenger_psid: row.messenger_psid ?? null,
         whatsapp_verified_at: row.whatsapp_verified_at ?? null,
         loan_access_status: row.loan_access_status ?? null,
         video_call_starts_at: row.video_call_starts_at ?? null,
         video_call_outcome: row.video_call_outcome ?? null,
         didit_id_status: row.didit_id_status ?? null,
         didit_submitted_at: row.didit_submitted_at ?? null,
         cs: row.cs ?? null,
         mal: row.mal ?? null,
         nal: row.nal ?? null,
         created_at: row.created_at ?? null,
         updated_at: row.updated_at ?? null,
         openRequestCount: openRequests.filter((loan) => isFreshRequest(loan, now)).length,
         borrowedLoanCount: borrowedLoans.length,
         activeLoanCount: activeLoans.length,
         overdueLoanCount: overdueLoans.length,
         paidLoanCount: paidLoans.length,
         lentLoanCount: lentLoans.length,
         totalBorrowedAmount: borrowedLoans.reduce((sum, loan) => sum + toNumber(loan.loan_amount), 0),
         totalRepaymentAmount: borrowedLoans.reduce((sum, loan) => sum + toNumber(loan.total_repayment_amount), 0),
         totalRepaidAmount: borrowedLoans.reduce((sum, loan) => sum + toNumber(loan.repaid_amount), 0),
         outstandingDue: activeLoans.reduce(
            (sum, loan) => sum + Math.max(0, toNumber(loan.total_repayment_amount) - toNumber(loan.repaid_amount)),
            0
         ),
         lastLoanAt: loanActivityDates[0] ?? null,
         pointsTotal: pointsRow?.points_total ?? 0,
         pointsUpdatedAt: pointsRow?.updated_at ?? null,
         pointEventCount: userPointEvents.length,
         latestPointEventAt,
         recentPointEvents: userPointEvents.slice(0, 3),
         trustPointsTotal: trustPointsRow?.points_total ?? 0,
         trustPointsUpdatedAt: trustPointsRow?.updated_at ?? null,
         trustPointEventCount: userTrustPointEvents.length,
         latestTrustPointEventAt,
         recentTrustPointEvents: userTrustPointEvents.slice(0, 3),
         restriction: restrictionsByUserId.get(row.id) ?? null,
         riskProfile: riskByUserId.get(row.id) ?? null,
         countryIso: latestIpByUserId.get(row.id)?.country_iso ?? null,
         city: latestIpByUserId.get(row.id)?.city_name ?? null,
         lastSeenAt: latestIpByUserId.get(row.id)?.last_seen_at ?? null
      };
   });
}

export async function getCurrentAdmin(fallbackUserId?: string | null): Promise<AdminUser | null> {
   if (!isSupabaseBrowserConfigured()) return null;

   const supabase = getSupabaseBrowserClient();
   const { data: auth, error: authError } = await supabase.auth.getUser();
   if (authError) throw authError;

   const userId = auth.user?.id ?? fallbackUserId;
   if (!userId) return null;

   return requireOk(
      supabase.from('admin_users').select('id,user_id,role,active,display_name').eq('user_id', userId).eq('active', true).maybeSingle()
   );
}

export async function getAdminOverview(): Promise<AdminOverview> {
   // One request for all nine counts (admin_overview_counts, 20261117150000); per-count HEADs as fallback.
   const { data: counts, error: countsError } = await getSupabaseBrowserClient().rpc('admin_overview_counts');
   if (!countsError && counts && typeof counts === 'object') {
      const c = counts as Record<string, unknown>;
      return {
         allUserCount: toNumber(c.all_users),
         openLoanRequestCount: toNumber(c.open_requests),
         activeLoanCount: toNumber(c.active_loans),
         defaultedLoanCount: toNumber(c.defaulted_loans),
         recoveryReviewCount: toNumber(c.recovery_reviews),
         bannedUserCount: toNumber(c.banned_users),
         watchlistUserCount: toNumber(c.watchlist_users),
         loanRequestReviewCount: toNumber(c.loan_request_reviews),
         highRiskProfileCount: toNumber(c.high_risk_profiles)
      };
   }
   return getAdminOverviewByCount();
}

async function getAdminOverviewByCount(): Promise<AdminOverview> {
   const supabase = getSupabaseBrowserClient();
   const now = Date.now();

   const [
      allUsers,
      openRequests,
      activeLoans,
      defaultedLoans,
      recoveryReviews,
      bannedUsers,
      watchlistUsers,
      loanRequestReviews,
      highRiskProfiles,
      leftOut
   ] = await Promise.all([
      supabase.from('users').select('id', { count: 'exact', head: true }),
      supabase.from('loans').select('id', { count: 'exact', head: true }).eq('loan_status', 'Requested'),
      supabase
         .from('loans')
         .select('id', { count: 'exact', head: true })
         .eq('loan_status', 'Lent')
         .in('repayment_status', ['Unpaid', 'Partial']),
      supabase
         .from('loans')
         .select('id,due_date,due_timezone,repaid_amount,repayment_schedule')
         .eq('loan_status', 'Lent')
         .in('repayment_status', ['Unpaid', 'Partial'])
         .limit(5000),
      optionalCount(
         supabase.from('default_recovery_cases').select('id', { count: 'exact', head: true }).in('status', ['needs_review', 'active'])
      ),
      optionalCount(supabase.from('admin_account_restrictions').select('id', { count: 'exact', head: true }).eq('status', 'banned')),
      optionalCount(supabase.from('admin_account_restrictions').select('id', { count: 'exact', head: true }).eq('status', 'watchlist')),
      optionalCount(
         supabase
            .from('admin_loan_request_reviews')
            .select('id', { count: 'exact', head: true })
            .in('status', ['needs_review', 'reported', 'duplicate'])
      ),
      optionalCount(supabase.from('admin_risk_profiles').select('id', { count: 'exact', head: true }).eq('risk_level', 'high')),
      leftOutLoanIds()
   ]);

   const failed = [allUsers, openRequests, activeLoans, defaultedLoans].find((response: any) => response.error);
   if ((failed as any)?.error) throw (failed as any).error;

   return {
      allUserCount: countFromResult((allUsers as any).count),
      openLoanRequestCount: countFromResult((openRequests as any).count),
      activeLoanCount: countFromResult((activeLoans as any).count),
      defaultedLoanCount: ((defaultedLoans as any).data as AnyRow[]).filter((loan) => isLoanLate(loan, now) && !leftOut.has(loan.id))
         .length,
      recoveryReviewCount: recoveryReviews,
      bannedUserCount: bannedUsers,
      watchlistUserCount: watchlistUsers,
      loanRequestReviewCount: loanRequestReviews,
      highRiskProfileCount: highRiskProfiles
   };
}

/**
 * Two small counts for Admin → Home, matching each tool's own "to check" number: the tools list the latest
 * 100 rows, so these read the decision columns of the same 100 and count the undecided ones. 0 if a read fails.
 */
export async function getAdminHomeQueueCounts(): Promise<{ preScreenings: number; incomeDocs: number }> {
   const supabase = getSupabaseBrowserClient();
   const [screens, docs] = await Promise.all([
      optionalOk<AnyRow[]>(
         supabase.from('pre_screenings').select('team_decision').neq('status', 'open').order('created_at', { ascending: false }).limit(100),
         []
      ),
      optionalOk<AnyRow[]>(
         supabase
            .from('income_documents')
            .select('decision, verdict, risk, user:users!income_documents_user_id_fkey(loan_access_status)')
            .order('created_at', { ascending: false })
            .limit(100),
         []
      )
   ]);
   return {
      preScreenings: screens.filter((row) => !row.team_decision).length,
      incomeDocs: docs.filter((row) => incomeDocWaiting(row as Parameters<typeof incomeDocWaiting>[0])).length
   };
}

/** Real loans (no test, no refunded) with just what Admin → Home needs to add up money with borrowers. */
export async function getAdminHomeLoans(): Promise<MoneyLoan[]> {
   return optionalOk<MoneyLoan[]>(
      getSupabaseBrowserClient()
         .from('loans')
         .select(
            'id, borrower_user_id, total_repayment_amount, repaid_amount, repayment_status, funded_at, due_date, due_timezone, repayment_schedule'
         )
         .eq('is_test', false)
         .is('refunded_at', null)
         .limit(5000),
      []
   );
}

/** The directory loads the newest accounts up to this many (admin_directory_bundle); past it, sums are partial. */
export const ADMIN_DIRECTORY_CAP = 2000;

export async function getLatestAdminIntegrityRun(): Promise<AdminIntegrityRun | null> {
   return optionalOk<AdminIntegrityRun | null>(
      getSupabaseBrowserClient()
         .from('admin_integrity_runs')
         .select('id,status,issue_count,summary,created_at')
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle(),
      null
   );
}

// PostgREST filters go in the URL, so long `in.(...)` lists are split to keep requests well under
// the gateway's URL limit.
const ID_CHUNK = 100;
async function queryByIdChunks(ids: string[], run: (chunk: string[]) => PromiseLike<AnyRow[]>): Promise<AnyRow[]> {
   if (!ids.length) return [];
   const chunks: string[][] = [];
   for (let i = 0; i < ids.length; i += ID_CHUNK) chunks.push(ids.slice(i, i + ID_CHUNK));
   return (await Promise.all(chunks.map(run))).flat();
}

// Loads the whole directory (newest sign-ups first) so the panel's sort/verification/country
// filters see every user, not just a recent slice.
export async function listAdminDirectoryUsers(search?: string): Promise<AdminDirectoryUser[]> {
   // One request for the whole directory (admin_directory_bundle, 20261117150000). The per-table
   // path below stays as the fallback if the function is missing or fails.
   const { data: bundle, error: bundleError } = await getSupabaseBrowserClient().rpc('admin_directory_bundle', {
      p_search: search?.trim() || null
   });
   if (!bundleError && bundle && typeof bundle === 'object') {
      const b = bundle as Record<string, AnyRow[] | null>;
      const rows = (key: string) => (Array.isArray(b[key]) ? (b[key] as AnyRow[]) : []);
      return buildDirectoryRows(
         rows('users'),
         rows('loans'),
         rows('restrictions'),
         rows('risk_profiles'),
         rows('points'),
         rows('point_events'),
         rows('trust_points'),
         rows('trust_point_events'),
         rows('ip_log')
      );
   }
   return listAdminDirectoryUsersByTable(search);
}

async function listAdminDirectoryUsersByTable(search?: string): Promise<AdminDirectoryUser[]> {
   const supabase = getSupabaseBrowserClient();
   let query = supabase
      .from('users')
      .select(
         'id,username,email,wallet_address,wallet_provider,wallet_connector_name,wallet_chain_id,user_role,account_status,is_world_id,is_didit,messenger_verified_at,messenger_psid,whatsapp_verified_at,loan_access_status,video_call_starts_at,video_call_outcome,didit_id_status,didit_submitted_at,cs,mal,nal,created_at,updated_at,display_name,facebook_name'
      )
      .order('created_at', { ascending: false })
      .limit(2000);
   const trimmedSearch = search?.trim();

   if (trimmedSearch) {
      query = query.or(
         `username.ilike.%${trimmedSearch}%,wallet_address.ilike.%${trimmedSearch}%,email.ilike.%${trimmedSearch}%,display_name.ilike.%${trimmedSearch}%,facebook_name.ilike.%${trimmedSearch}%`
      );
   }

   const users = await requireOk<AnyRow[]>(query);
   const userIds = users.map((user) => user.id);
   const loanSelect =
      'id,borrower_user_id,lender_user_id,loan_amount,total_repayment_amount,repaid_amount,due_date,due_timezone,repayment_schedule,loan_status,repayment_status,refunded_at,created_at,funded_at';
   const pointEventSelect = 'id,user_id,event_type,delta,source_type,source_id,created_at,metadata';

   const [loans, restrictions, riskProfiles, points, pointEvents, trustPoints, trustPointEvents, ipLog] = await Promise.all([
      queryByIdChunks(userIds, async (ids) => {
         const rows = await requireOk<AnyRow[]>(
            supabase
               .from('loans')
               .select(loanSelect)
               .or(`borrower_user_id.in.(${ids.join(',')}),lender_user_id.in.(${ids.join(',')})`)
         );
         return rows;
      }).then((rows) => [...new Map(rows.map((loan) => [loan.id, loan])).values()]),
      queryByIdChunks(userIds, (ids) =>
         optionalOk<AnyRow[]>(supabase.from('admin_account_restrictions').select('*').in('user_id', ids), [])
      ),
      queryByIdChunks(userIds, (ids) => optionalOk<AnyRow[]>(supabase.from('admin_risk_profiles').select('*').in('user_id', ids), [])),
      queryByIdChunks(userIds, (ids) =>
         optionalOk<AnyRow[]>(supabase.from('user_points').select('user_id,points_total,updated_at,last_event_id').in('user_id', ids), [])
      ),
      queryByIdChunks(userIds, (ids) =>
         optionalOk<AnyRow[]>(
            supabase.from('point_events').select(pointEventSelect).in('user_id', ids).order('created_at', { ascending: false }).limit(300),
            []
         )
      ),
      queryByIdChunks(userIds, (ids) =>
         optionalOk<AnyRow[]>(
            supabase.from('user_trust_points').select('user_id,points_total,updated_at,last_event_id').in('user_id', ids),
            []
         )
      ),
      queryByIdChunks(userIds, (ids) =>
         optionalOk<AnyRow[]>(
            supabase
               .from('trust_point_events')
               .select(pointEventSelect)
               .in('user_id', ids)
               .order('created_at', { ascending: false })
               .limit(300),
            []
         )
      ),
      queryByIdChunks(userIds, (ids) =>
         optionalOk<AnyRow[]>(
            supabase
               .from('auth_ip_log')
               .select('user_id,country_iso,city_name,last_seen_at')
               .in('user_id', ids)
               .order('last_seen_at', { ascending: false }),
            []
         )
      )
   ]);

   return buildDirectoryRows(users, loans, restrictions, riskProfiles, points, pointEvents, trustPoints, trustPointEvents, ipLog);
}

export async function listAdminLoanRequests(): Promise<AdminLoanRequest[]> {
   const supabase = getSupabaseBrowserClient();
   const rows = await requireOkWithExtraColumns<AnyRow[]>(
      (extra) =>
         supabase
            .from('loans')
            .select(
               `id,tracking_id,borrower_user_id,lender_user_id,borrower_wallet,lender_wallet,loan_amount,total_repayment_amount,repaid_amount,due_date,reason,coin,loan_status,repayment_status,created_at,funded_at${extra}`
            )
            .eq('loan_status', 'Requested')
            .order('created_at', { ascending: false })
            .limit(100),
      ',market,on_hold_since,on_hold_reason'
   );

   const userIds = rows.flatMap((loan) => [loan.borrower_user_id, loan.lender_user_id].filter(Boolean));
   const usersById = await fetchUsersByIds(userIds);
   const loanIds = rows.map((loan) => loan.id);
   const reviews = loanIds.length
      ? await optionalOk<AnyRow[]>(supabase.from('admin_loan_request_reviews').select('*').in('loan_id', loanIds), [])
      : [];
   const reviewsByLoanId = new Map(reviews.map((review) => [review.loan_id, mapReview(review)]));

   return rows.map((row) => ({
      ...mapLoan(row, usersById),
      hold: row.on_hold_since ? (row.on_hold_reason ?? 'on_hold') : null,
      review: reviewsByLoanId.get(row.id) ?? null
   }));
}

/** The team's Telegram post about a request, built again from today's facts. Reading only: nothing is sent. */
export async function getLoanRequestPost(loanId: string): Promise<string> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('loan-request-telegram-notification', {
      body: { loanId, dryRun: true }
   });
   const post = (data as { adminMessage?: unknown } | null)?.adminMessage;
   if (error || typeof post !== 'string') throw new Error(error?.message || 'No post came back.');
   return post;
}

// Loan explorer — every loan, filterable by lifecycle state.
export type LoanExplorerStatus = 'all' | 'requested' | 'active' | 'overdue' | 'repaid';

export async function listAdminLoans(
   status: LoanExplorerStatus = 'all',
   { includeTest = false, limit = 500 }: { includeTest?: boolean; limit?: number } = {}
): Promise<AdminLoanRecord[]> {
   const supabase = getSupabaseBrowserClient();
   const makeQuery = (extra: string) => {
      let query = supabase
         .from('loans')
         .select(
            `id,tracking_id,borrower_user_id,lender_user_id,borrower_wallet,lender_wallet,loan_amount,total_repayment_amount,repaid_amount,due_date,due_timezone,repayment_schedule,reason,coin,loan_status,repayment_status,is_test,created_at,funded_at,refunded_at,offplatform_settled_at${extra}`
         );

      if (!includeTest) query = query.eq('is_test', false);

      if (status === 'requested') {
         query = query.eq('loan_status', 'Requested');
      } else if (status === 'active' || status === 'overdue') {
         // Split below: overdue only once the due day has ended in the borrower's zone.
         query = query.eq('loan_status', 'Lent').in('repayment_status', ['Unpaid', 'Partial']);
      } else if (status === 'repaid') {
         query = query.eq('loan_status', 'Lent').eq('repayment_status', 'Paid');
      }
      return query.order('created_at', { ascending: false }).limit(limit);
   };

   const rows = await requireOkWithExtraColumns<AnyRow[]>(makeQuery, ',market');
   const userIds = rows.flatMap((loan) => [loan.borrower_user_id, loan.lender_user_id].filter(Boolean));
   const usersById = await fetchUsersByIds(userIds);
   const loans = rows.map((row) => mapLoan(row, usersById));
   if (status !== 'active' && status !== 'overdue') return loans;
   return loans.filter((loan) => isAdminLoanOverdue(loan) === (status === 'overdue'));
}

/** Overdue once the due day of what they must pay next has ended in the borrower's zone (lateRule.ts). */
export const isAdminLoanOverdue = (loan: LateLoan): boolean => isLoanLate(loan);

// Mark a user or loan as test / real (admin-only, via the gated RPC). Lets admins fix
// misclassifications or flag new test data straight from the panel.
export async function setEntityTest(entity: 'user' | 'loan', id: string, isTest: boolean): Promise<void> {
   const supabase = getSupabaseBrowserClient();
   const { error } = await supabase.rpc('admin_set_entity_test', { p_entity: entity, p_id: id, p_is_test: isTest });
   if (error) throw error;
}

// ---------------------------------------------------------------------------
// Coming due — active loans ordered by due date, with a per-loan countdown and
// the borrower's / lender's contact info so the team can nudge before default.
// ---------------------------------------------------------------------------
export interface ComingDueParty {
   id: string;
   username: string | null;
   email: string | null;
   telegram_username: string | null;
   wallet_address: string | null;
   /** How to reach them: WhatsApp number as saved, and their Facebook name / profile link. */
   whatsapp_number?: string | null;
   facebook_name?: string | null;
   facebook_profile_url?: string | null;
   /** When they signed up. */
   created_at?: string | null;
}

export interface ComingDueLoan {
   id: string;
   tracking_id: string;
   loan_amount: number;
   total_repayment_amount: number;
   repaid_amount: number | null;
   interest: number; // total_repayment_amount - loan_amount
   interest_rate: number | null; // interest / loan_amount, null when loan_amount is 0
   outstanding: number;
   funded_at: string | null;
   due_date: string;
   /** What they must pay next: the next part's day for a loan in parts, else due_date. */
   next_due_date: string;
   /** "Part 2 of 6: $20"; null for a loan with one payment. */
   part: string | null;
   tenor_days: number | null; // whole days between funded_at and due_date
   due_timezone: string | null;
   days_until_due: number; // 0 = due today, negative = overdue, positive = upcoming (borrower's calendar)
   reason: string | null;
   coin: string | null;
   repayment_status: 'Unpaid' | 'Partial' | 'Paid' | null;
   is_test: boolean;
   // 'ID' = an Indonesia-track loan (loans.market); shown with the 🇮🇩 badge.
   market: 'ID' | null;
   borrower: ComingDueParty | null;
   lender: ComingDueParty | null;
   /** The wallet the loan was funded from: where a refund must go (what admin-refund-loan checks). */
   lender_wallet: string | null;
}

// Whole calendar days between today and the due date ON THE BORROWER'S CALENDAR, so a loan due later
// today reads as "due today" (0), tomorrow as 1, and yesterday as -1, wherever the admin is.
function calendarDaysUntil(dueDate: string, dueTimezone: string | null): number {
   if (Number.isNaN(new Date(dueDate).getTime())) return 0;
   return getDaysUntilDueDay(dueDate, getLoanTimezone({ dueTimezone }, DEFAULT_LOAN_TIMEZONE));
}

// Whole-day loan term: funding date to due date. Null when either end is missing/invalid.
function calendarTenorDays(fundedAt: string | null, dueDate: string | null): number | null {
   if (!fundedAt || !dueDate) return null;
   const start = new Date(fundedAt).getTime();
   const end = new Date(dueDate).getTime();
   if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
   return Math.round((end - start) / 86_400_000);
}

export async function listComingDueLoans({ includeTest = false, limit = 500 }: { includeTest?: boolean; limit?: number } = {}): Promise<
   ComingDueLoan[]
> {
   const supabase = getSupabaseBrowserClient();
   const makeQuery = (extra: string) => {
      let query = supabase
         .from('loans')
         .select(
            `id,tracking_id,borrower_user_id,lender_user_id,lender_wallet,loan_amount,total_repayment_amount,repaid_amount,due_date,due_timezone,repayment_schedule,funded_at,created_at,reason,coin,repayment_status,is_test${extra}`
         )
         .eq('loan_status', 'Lent')
         .in('repayment_status', ['Unpaid', 'Partial'])
         .not('due_date', 'is', null);

      if (!includeTest) query = query.eq('is_test', false);
      return query.order('due_date', { ascending: true }).limit(limit);
   };

   const rows = await requireOkWithExtraColumns<AnyRow[]>(makeQuery, ',market');

   const userIds = [...new Set(rows.flatMap((row) => [row.borrower_user_id, row.lender_user_id]).filter(Boolean))] as string[];
   const contactsById = new Map<string, ComingDueParty>();
   if (userIds.length) {
      const contacts = await requireOk<AnyRow[]>(
         supabase
            .from('users')
            .select('id,username,email,telegram_username,wallet_address,whatsapp_number,facebook_name,facebook_profile_url,created_at')
            .in('id', userIds)
      );
      for (const contact of contacts) {
         contactsById.set(contact.id, {
            id: contact.id,
            username: contact.username ?? null,
            email: contact.email ?? null,
            telegram_username: contact.telegram_username ?? null,
            wallet_address: contact.wallet_address ?? null,
            whatsapp_number: contact.whatsapp_number ?? null,
            facebook_name: contact.facebook_name ?? null,
            facebook_profile_url: contact.facebook_profile_url ?? null,
            created_at: contact.created_at ?? null
         });
      }
   }

   const loans = rows.map((row) => {
      const nextDue = dueNow(row) ?? row.due_date;
      const loanAmount = toNumber(row.loan_amount);
      const totalRepayment = toNumber(row.total_repayment_amount);
      const interest = totalRepayment - loanAmount;
      const fundedAt = row.funded_at ?? row.created_at ?? null;
      return {
         id: row.id,
         tracking_id: row.tracking_id,
         loan_amount: loanAmount,
         total_repayment_amount: totalRepayment,
         repaid_amount: row.repaid_amount == null ? null : toNumber(row.repaid_amount),
         interest,
         interest_rate: loanAmount > 0 ? interest / loanAmount : null,
         outstanding: outstandingDue({ total_repayment_amount: row.total_repayment_amount, repaid_amount: row.repaid_amount }),
         funded_at: fundedAt,
         due_date: row.due_date,
         due_timezone: row.due_timezone ?? null,
         tenor_days: calendarTenorDays(fundedAt, row.due_date),
         next_due_date: nextDue,
         part: partText(row),
         days_until_due: calendarDaysUntil(nextDue, row.due_timezone ?? null),
         reason: row.reason ?? null,
         coin: row.coin ?? null,
         repayment_status: row.repayment_status ?? null,
         is_test: Boolean(row.is_test),
         market: row.market === 'ID' ? ('ID' as const) : null,
         borrower: row.borrower_user_id ? (contactsById.get(row.borrower_user_id) ?? null) : null,
         lender_wallet: row.lender_wallet ?? null,
         lender: row.lender_user_id ? (contactsById.get(row.lender_user_id) ?? null) : null
      };
   });
   // The list came by last due date; a loan in parts belongs where its next part is.
   return loans.sort((a, b) => Date.parse(a.next_due_date) - Date.parse(b.next_due_date));
}

// Delivery result shared by the nudge + extension notifications (email + Telegram to the
// borrower, plus the team Telegram channel). Lenders are intentionally never notified.
export interface LoanNotifyResult {
   borrowerEmailSent: boolean;
   borrowerTelegramSent: boolean;
   teamNotified: boolean;
   teamConfigured: boolean;
   errors: string[];
}

async function invokeLoanNotify(body: Record<string, unknown>): Promise<LoanNotifyResult> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-loan-notify', { body });
   if (error) throw new Error(error.message || 'Notification failed.');
   return data as LoanNotifyResult;
}

// Nudge a borrower about a loan coming due (or already overdue) — email + Telegram, and a
// heads-up to the team channel.
export async function nudgeBorrower(loan: ComingDueLoan): Promise<LoanNotifyResult> {
   if (!loan.borrower?.id) throw new Error('This loan has no borrower profile to notify.');
   return invokeLoanNotify({ kind: 'nudge', loanId: loan.id });
}

// Connect with a borrower — a warm, no-pressure check-in (NOT a repayment reminder): offers a
// Telegram DM, a free 30-min call, and the referral/feedback-video earn offer. Use this instead
// of repeating Nudge when a reminder has gone unanswered, so outreach escalates to something
// human rather than the same "pay up" message on a loop.
export async function connectBorrower(loan: ComingDueLoan): Promise<LoanNotifyResult> {
   if (!loan.borrower?.id) throw new Error('This loan has no borrower profile to notify.');
   return invokeLoanNotify({ kind: 'connect', loanId: loan.id });
}

// ---------------------------------------------------------------------------
// Loan extension — move a funded loan's due date out and notify both parties.
// ---------------------------------------------------------------------------
export interface ExtendLoanResult {
   extension_id: string;
   loan_id: string;
   tracking_id: string;
   borrower_user_id: string | null;
   lender_user_id: string | null;
   previous_due_date: string;
   new_due_date: string;
   days_extended: number;
}

export async function extendLoan(input: {
   loanId: string;
   newDueDate: string; // ISO
   reason?: string | null;
   actorUserId?: string | null;
}): Promise<{ result: ExtendLoanResult; notify: LoanNotifyResult | null; notifyError: string | null }> {
   const supabase = getSupabaseBrowserClient();
   // Step 1: move the due date (admin-gated RPC that bypasses the money-columns lock).
   const result = await requireOk<ExtendLoanResult>(
      supabase.rpc('admin_extend_loan', {
         p_loan_id: input.loanId,
         p_new_due_date: input.newDueDate,
         p_reason: input.reason ?? null
      })
   );

   // Step 2: notify the borrower (email + Telegram) and the team channel. Best-effort — the
   // extension already succeeded, so a delivery failure is surfaced, not thrown.
   let notify: LoanNotifyResult | null = null;
   let notifyError: string | null = null;
   try {
      notify = await invokeLoanNotify({
         kind: 'extension',
         loanId: result.loan_id,
         previousDueDate: result.previous_due_date,
         newDueDate: result.new_due_date,
         daysExtended: result.days_extended,
         reason: input.reason ?? null
      });
   } catch (err) {
      notifyError = err instanceof Error ? err.message : 'Notification failed.';
   }

   await logAdminAction({
      action: 'extend_loan',
      target_table: 'loans',
      target_id: result.loan_id,
      target_user_id: result.borrower_user_id,
      metadata: {
         source: 'admin_loan_extension',
         tracking_id: result.tracking_id,
         previous_due_date: result.previous_due_date,
         new_due_date: result.new_due_date,
         days_extended: result.days_extended,
         borrower_email_sent: notify?.borrowerEmailSent ?? false,
         borrower_telegram_sent: notify?.borrowerTelegramSent ?? false,
         team_notified: notify?.teamNotified ?? false
      }
   }).catch(() => undefined);

   return { result, notify, notifyError };
}

export interface ExtendLoanPaidResult extends ExtendLoanResult {
   kind: PaidExtensionKind;
   fee: number;
   total_before: number;
   total_after: number;
}

/** What "Paid week" / "Paid month" would do now (admin_paid_extension_quote; the numbers come from the paid_extension_* settings). */
export async function quotePaidExtension(loanId: string): Promise<PaidExtensionQuote> {
   const supabase = getSupabaseBrowserClient();
   return requireOk<PaidExtensionQuote>(supabase.rpc('admin_paid_extension_quote' as never, { p_loan_id: loanId } as never));
}

/**
 * "Paid week" / "Paid month": more time for a fee (admin_extend_loan_paid: the due date moves, the fee is added to what
 * they pay). fee null = the rule. Then the borrower is told as for any extension, with the fee in the message.
 */
export async function extendLoanPaid(input: {
   loanId: string;
   kind: PaidExtensionKind;
   fee: number | null;
   reason?: string | null;
   repaid?: number;
}): Promise<{ result: ExtendLoanPaidResult; notify: LoanNotifyResult | null; notifyError: string | null }> {
   const supabase = getSupabaseBrowserClient();
   const result = await requireOk<ExtendLoanPaidResult>(
      supabase.rpc(
         'admin_extend_loan_paid' as never,
         { p_loan_id: input.loanId, p_kind: input.kind, p_fee: input.fee, p_reason: input.reason ?? null } as never
      )
   );
   const notice = paidExtensionNotice(input.reason ?? null, Number(result.fee), Number(result.total_after), input.repaid ?? 0);
   let notify: LoanNotifyResult | null = null;
   let notifyError: string | null = null;
   try {
      notify = await invokeLoanNotify({
         kind: 'extension',
         loanId: result.loan_id,
         previousDueDate: result.previous_due_date,
         newDueDate: result.new_due_date,
         daysExtended: result.days_extended,
         reason: notice
      });
   } catch (err) {
      notifyError = err instanceof Error ? err.message : 'Notification failed.';
   }
   await logAdminAction({
      action: 'extend_loan_paid',
      target_table: 'loans',
      target_id: result.loan_id,
      target_user_id: result.borrower_user_id,
      metadata: {
         source: 'admin_loan_extension',
         tracking_id: result.tracking_id,
         previous_due_date: result.previous_due_date,
         new_due_date: result.new_due_date,
         days_extended: result.days_extended,
         kind: result.kind,
         fee: result.fee,
         total_after: result.total_after,
         borrower_email_sent: notify?.borrowerEmailSent ?? false,
         borrower_telegram_sent: notify?.borrowerTelegramSent ?? false,
         team_notified: notify?.teamNotified ?? false
      }
   }).catch(() => undefined);
   return { result, notify, notifyError };
}

// Growth analytics — current-state breakdowns plus a weekly registration trend. Computed
// client-side from lightweight row sets (small user/loan tables); no aggregation RPC needed.
// Category keys that a stat card can drill into. `null` means the card has no
// underlying list to show (e.g. the volume totals).
export type AnalyticsUserCategory =
   | 'totalUsers'
   | 'borrowers'
   | 'lenders'
   | 'unsetRole'
   | 'blockedUsers'
   | 'worldIdVerified'
   | 'diditVerified'
   | 'anyVerified';
export type AnalyticsLoanCategory = 'totalLoans' | 'requestedLoans' | 'activeLoans' | 'overdueLoans' | 'repaidLoans';

export interface AnalyticsUserRow {
   id: string;
   username: string;
   wallet: string | null;
   role: string | null;
   status: string | null;
   world: boolean;
   didit: boolean;
   createdAt: string | null;
}

export interface AnalyticsLoanRow {
   id: string;
   trackingId: string | null;
   amount: number; // principal
   repaid: number;
   owed: number; // remaining owed incl. interest (0 once paid)
   bucket: 'requested' | 'active' | 'overdue' | 'repaid' | 'other';
   status: string | null;
   repaymentStatus: string | null;
}

// Acquisition funnel — each stage is a subset of the one before it. The last two
// count *distinct borrowers* who reached that stage, not loans.
export interface AnalyticsFunnel {
   signedUp: number;
   roleSet: number; // picked borrower or lender
   verified: number; // World ID or Didit
   borrowedOut: number; // distinct borrowers with at least one funded loan
   repaid: number; // distinct borrowers who fully repaid at least one loan
}

// One borrower cohort keyed by the month of their FIRST funded loan. `retention[k]`
// is the count of the cohort's borrowers who took a loan k months after their first
// (retention[0] === size). UI renders these as % of `size`.
export interface AnalyticsCohort {
   cohortMonth: string;
   label: string;
   size: number;
   retention: number[];
}

// One growth period's activity, used for period-over-period growth targets and the
// milestone tracker. A period runs from the 15th of one month to the 15th of the
// next (Moodeng launched mid-month, so calendar months split the launch in half).
// `monthKey` is the UTC ISO date of the period's opening 15th, e.g. `2026-07-15`;
// `label` is a human "Jul 15 – Aug 15" and `shortLabel` a compact "Jul 15".
export interface AnalyticsMonth {
   monthKey: string;
   label: string;
   shortLabel: string;
   newUsers: number;
   newBorrowers: number;
   newLenders: number;
   loansOut: number; // loans funded (funded_at) that month
   loansRepaid: number; // loans marked Paid (repaid_at) that month
   volumeOut: number; // principal disbursed that month
   volumeRepaid: number; // cash repaid that month
}

export interface GrowthAnalytics {
   totalUsers: number;
   borrowers: number;
   lenders: number;
   unsetRole: number;
   blockedUsers: number;
   worldIdVerified: number;
   diditVerified: number;
   anyVerified: number;
   verifiedRate: number; // 0..1 of all users with at least one verification
   registrationsByWeek: Array<{ weekStart: string; count: number; cumulative: number }>;
   // Calendar-month activity (continuous, chronological) driving the doubling
   // targets and milestone tracker in the growth dashboard.
   monthly: AnalyticsMonth[];
   // Acquisition funnel + borrower cohort-retention grid.
   funnel: AnalyticsFunnel;
   cohorts: AnalyticsCohort[];
   totalLoans: number;
   requestedLoans: number;
   activeLoans: number;
   overdueLoans: number;
   repaidLoans: number;
   volumeLent: number;
   volumeRepaid: number;
   volumeOutstanding: number;
   repaymentRate: number; // repaid loans / (funded loans)
   // Underlying rows so stat cards can drill into the exact records they count.
   // Already-fetched here, so drill-downs need no extra query.
   userRows: AnalyticsUserRow[];
   loanRows: AnalyticsLoanRow[];
}

function isoWeekStart(dateStr: string): string {
   const d = new Date(dateStr);
   const day = (d.getUTCDay() + 6) % 7; // Monday = 0
   d.setUTCDate(d.getUTCDate() - day);
   d.setUTCHours(0, 0, 0, 0);
   return d.toISOString().slice(0, 10);
}

// Period bucket key for a timestamp: the ISO date of the opening 15th of the
// 15th-to-15th period the timestamp falls in (null when missing/invalid). A date
// before the 15th belongs to the period that opened on the previous month's 15th.
function monthKeyOf(dateStr: string | null | undefined): string | null {
   if (!dateStr) return null;
   const d = new Date(dateStr);
   if (Number.isNaN(d.getTime())) return null;
   let y = d.getUTCFullYear();
   let m = d.getUTCMonth(); // 0-based
   if (d.getUTCDate() < 15) {
      m -= 1;
      if (m < 0) {
         m = 11;
         y -= 1;
      }
   }
   return `${y}-${String(m + 1).padStart(2, '0')}-15`;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Jul 15 – Aug 15" for a period key of `2026-07-15`.
function monthLabelOf(monthKey: string): string {
   const [, m] = monthKey.split('-').map(Number);
   const startM = (m || 1) - 1;
   const endM = (startM + 1) % 12;
   return `${MONTH_NAMES[startM]} 15 – ${MONTH_NAMES[endM]} 15`;
}
// Compact "Jul 15" for chart axes.
function monthShortLabelOf(monthKey: string): string {
   const [, m] = monthKey.split('-').map(Number);
   return `${MONTH_NAMES[(m || 1) - 1]} 15`;
}

// Team + internal test accounts to keep out of growth stats. Active admins
// (admin_users) are excluded automatically; this list catches the founders'
// throwaway borrower/lender test accounts, which are NOT admins. Match is a
// case-insensitive substring against both email and username — edit freely.
const GROWTH_EXCLUDED_MATCHERS = ['emmadawg', 'atomicmail'];

function isExcludedByMatcher(user: AnyRow): boolean {
   const hay = `${String(user.email ?? '')} ${String(user.username ?? '')}`.toLowerCase();
   return GROWTH_EXCLUDED_MATCHERS.some((needle) => needle && hay.includes(needle.toLowerCase()));
}

export async function getGrowthAnalytics({ includeTest = false }: { includeTest?: boolean } = {}): Promise<GrowthAnalytics> {
   const supabase = getSupabaseBrowserClient();
   const now = Date.now();

   let usersQuery = supabase
      .from('users')
      .select('id,username,email,wallet_address,created_at,user_role,is_world_id,is_didit,account_status')
      .limit(5000);
   let loansQuery = supabase
      .from('loans')
      .select(
         'id,tracking_id,borrower_user_id,lender_user_id,loan_amount,total_repayment_amount,repaid_amount,loan_status,repayment_status,due_date,due_timezone,repayment_schedule,created_at,funded_at,repaid_at,refunded_at'
      )
      .limit(5000);
   if (!includeTest) {
      usersQuery = usersQuery.eq('is_test', false);
      loansQuery = loansQuery.eq('is_test', false);
   }

   const [allUsers, allLoans, adminRows] = await Promise.all([
      requireOk<AnyRow[]>(usersQuery),
      requireOk<AnyRow[]>(loansQuery),
      // Best-effort: if the admin roster can't be read we still exclude by matcher.
      optionalOk<AnyRow[]>(supabase.from('admin_users').select('user_id').eq('active', true), [])
   ]);

   // Build the excluded-user set: every active admin, plus anyone matching the
   // internal/test-account patterns. Their loans are dropped too (either side).
   const excludedUserIds = new Set<string>();
   for (const a of adminRows) if (a.user_id) excludedUserIds.add(String(a.user_id));
   for (const u of allUsers) if (isExcludedByMatcher(u)) excludedUserIds.add(String(u.id));

   const users = allUsers.filter((u) => !excludedUserIds.has(String(u.id)));
   const loans = allLoans.filter(
      (l) => !excludedUserIds.has(String(l.borrower_user_id ?? '')) && !excludedUserIds.has(String(l.lender_user_id ?? ''))
   );

   const isActive = (v: unknown) => String(v ?? '').toUpperCase() === 'ACTIVE';
   let borrowers = 0;
   let lenders = 0;
   let unsetRole = 0;
   let blockedUsers = 0;
   let worldIdVerified = 0;
   let diditVerified = 0;
   let anyVerified = 0;
   const userRows: AnalyticsUserRow[] = [];

   for (const u of users) {
      if (u.user_role === 'borrower') borrowers += 1;
      else if (u.user_role === 'lender') lenders += 1;
      else unsetRole += 1;
      const status = String(u.account_status ?? '').toLowerCase();
      if (status === 'blocked' || status === 'banned') blockedUsers += 1;
      const world = isActive(u.is_world_id);
      const didit = isActive(u.is_didit);
      if (world) worldIdVerified += 1;
      if (didit) diditVerified += 1;
      if (world || didit) anyVerified += 1;
      userRows.push({
         id: String(u.id),
         username: (u.username as string) ?? 'Unnamed user',
         wallet: (u.wallet_address as string) ?? null,
         role: (u.user_role as string) ?? null,
         status: (u.account_status as string) ?? null,
         world,
         didit,
         createdAt: (u.created_at as string) ?? null
      });
   }

   // Weekly registration buckets, chronological, with a running cumulative total.
   const weekCounts = new Map<string, number>();
   for (const u of users) {
      if (!u.created_at) continue;
      const wk = isoWeekStart(u.created_at);
      weekCounts.set(wk, (weekCounts.get(wk) ?? 0) + 1);
   }
   const sortedWeeks = [...weekCounts.keys()].sort();
   let running = 0;
   const registrationsByWeek = sortedWeeks.map((weekStart) => {
      const count = weekCounts.get(weekStart) ?? 0;
      running += count;
      return { weekStart, count, cumulative: running };
   });

   let requestedLoans = 0;
   let activeLoans = 0;
   let overdueLoans = 0;
   let repaidLoans = 0;
   let volumeLent = 0;
   let volumeRepaid = 0;
   let volumeOutstanding = 0;
   const loanRows: AnalyticsLoanRow[] = [];

   for (const l of loans) {
      const amount = toNumber(l.loan_amount);
      const repaid = l.repaid_amount == null ? 0 : toNumber(l.repaid_amount);
      // What the borrower actually owes is the total repayment (principal + interest),
      // falling back to principal when a loan has no interest schedule recorded.
      const totalOwed = l.total_repayment_amount == null ? amount : toNumber(l.total_repayment_amount);
      let bucket: AnalyticsLoanRow['bucket'] = 'other';
      let owed = 0;
      if (l.loan_status === 'Requested') {
         requestedLoans += 1;
         bucket = 'requested';
      } else if (l.loan_status === 'Lent') {
         volumeLent += amount;
         volumeRepaid += repaid;
         if (l.repayment_status === 'Paid') {
            repaidLoans += 1;
            bucket = 'repaid';
         } else {
            // Outstanding now reflects interest still owed, not just remaining principal.
            owed = Math.max(totalOwed - repaid, 0);
            volumeOutstanding += owed;
            if (isLoanLate(l, now)) {
               overdueLoans += 1;
               bucket = 'overdue';
            } else {
               activeLoans += 1;
               bucket = 'active';
            }
         }
      }
      loanRows.push({
         id: String(l.id),
         trackingId: (l.tracking_id as string) ?? null,
         amount,
         repaid,
         owed,
         bucket,
         status: (l.loan_status as string) ?? null,
         repaymentStatus: (l.repayment_status as string) ?? null
      });
   }

   const fundedLoans = activeLoans + overdueLoans + repaidLoans;

   // Monthly activity for the doubling targets + milestone tracker. Users are
   // bucketed by sign-up month; a loan counts as "out" in its funding month and
   // "repaid" in its repayment month, so the two can fall in different months.
   const monthMap = new Map<string, AnalyticsMonth>();
   const monthFor = (key: string): AnalyticsMonth => {
      let m = monthMap.get(key);
      if (!m) {
         m = {
            monthKey: key,
            label: monthLabelOf(key),
            shortLabel: monthShortLabelOf(key),
            newUsers: 0,
            newBorrowers: 0,
            newLenders: 0,
            loansOut: 0,
            loansRepaid: 0,
            volumeOut: 0,
            volumeRepaid: 0
         };
         monthMap.set(key, m);
      }
      return m;
   };
   for (const u of users) {
      const key = monthKeyOf(u.created_at);
      if (!key) continue;
      const m = monthFor(key);
      m.newUsers += 1;
      if (u.user_role === 'borrower') m.newBorrowers += 1;
      else if (u.user_role === 'lender') m.newLenders += 1;
   }
   for (const l of loans) {
      if (l.loan_status === 'Lent') {
         const outKey = monthKeyOf(l.funded_at ?? l.created_at);
         if (outKey) {
            const m = monthFor(outKey);
            m.loansOut += 1;
            m.volumeOut += toNumber(l.loan_amount);
         }
         if (l.repayment_status === 'Paid' && !l.refunded_at) {
            const paidKey = monthKeyOf(l.repaid_at ?? l.funded_at ?? l.created_at);
            if (paidKey) {
               const m = monthFor(paidKey);
               m.loansRepaid += 1;
               m.volumeRepaid += l.repaid_amount == null ? toNumber(l.loan_amount) : toNumber(l.repaid_amount);
            }
         }
      }
   }
   // Emit a continuous period range from earliest activity through the current
   // period, so gaps read as zeros and "this period" is always the last bucket.
   const monthly: AnalyticsMonth[] = [];
   if (monthMap.size) {
      const keys = [...monthMap.keys()].sort();
      const [startY, startM] = keys[0].split('-').map(Number);
      const cursor = new Date(Date.UTC(startY, startM - 1, 15));
      const nowKey = monthKeyOf(new Date().toISOString()) ?? keys[keys.length - 1];
      const [endY, endM] = nowKey.split('-').map(Number);
      const endBound = Date.UTC(endY, endM - 1, 15);
      while (cursor.getTime() <= endBound) {
         const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}-15`;
         monthly.push(monthMap.get(key) ?? monthFor(key));
         cursor.setUTCMonth(cursor.getUTCMonth() + 1);
      }
   }
   const monthIndex = new Map(monthly.map((m, i) => [m.monthKey, i]));

   // Per-borrower loan activity, used for both the funnel (distinct borrowers who
   // borrowed / repaid) and the cohort grid (retention by first-loan month).
   const borrowerActiveMonths = new Map<string, Set<number>>();
   const borrowersWhoRepaid = new Set<string>();
   for (const l of loans) {
      if (l.loan_status !== 'Lent') continue;
      const uid = l.borrower_user_id ? String(l.borrower_user_id) : null;
      if (!uid) continue;
      const idx = monthIndex.get(monthKeyOf(l.funded_at ?? l.created_at) ?? '');
      if (idx != null) {
         let set = borrowerActiveMonths.get(uid);
         if (!set) borrowerActiveMonths.set(uid, (set = new Set<number>()));
         set.add(idx);
      }
      if (l.repayment_status === 'Paid' && !l.refunded_at) borrowersWhoRepaid.add(uid);
   }

   const funnel: AnalyticsFunnel = {
      signedUp: users.length,
      roleSet: borrowers + lenders,
      verified: anyVerified,
      borrowedOut: borrowerActiveMonths.size,
      repaid: borrowersWhoRepaid.size
   };

   // Cohort retention: bucket each borrower by the month of their first loan, then
   // count how many of that cohort took a loan k months later.
   const cohortBuckets = new Map<number, { size: number; retained: Map<number, number> }>();
   for (const [, monthsActive] of borrowerActiveMonths) {
      const sorted = [...monthsActive].sort((a, b) => a - b);
      const first = sorted[0];
      let bucket = cohortBuckets.get(first);
      if (!bucket) cohortBuckets.set(first, (bucket = { size: 0, retained: new Map() }));
      bucket.size += 1;
      for (const idx of sorted) {
         const offset = idx - first;
         bucket.retained.set(offset, (bucket.retained.get(offset) ?? 0) + 1);
      }
   }
   const cohorts: AnalyticsCohort[] = [...cohortBuckets.keys()]
      .sort((a, b) => a - b)
      .map((firstIdx) => {
         const bucket = cohortBuckets.get(firstIdx)!;
         const span = monthly.length - firstIdx; // months observable for this cohort
         const retention = Array.from({ length: span }, (_, k) => bucket.retained.get(k) ?? 0);
         return { cohortMonth: monthly[firstIdx].monthKey, label: monthly[firstIdx].label, size: bucket.size, retention };
      });

   return {
      totalUsers: users.length,
      borrowers,
      lenders,
      unsetRole,
      blockedUsers,
      worldIdVerified,
      diditVerified,
      anyVerified,
      verifiedRate: users.length ? anyVerified / users.length : 0,
      registrationsByWeek,
      monthly,
      funnel,
      cohorts,
      totalLoans: loans.length,
      requestedLoans,
      activeLoans,
      overdueLoans,
      repaidLoans,
      volumeLent,
      volumeRepaid,
      volumeOutstanding,
      repaymentRate: fundedLoans ? repaidLoans / fundedLoans : 0,
      userRows,
      loanRows
   };
}

export async function listAdminDefaultCases(): Promise<AdminDefaultCase[]> {
   const supabase = getSupabaseBrowserClient();
   const now = Date.now();

   const [dueLoans, recoveryCases, recoveryCaseLoans, leftOut] = await Promise.all([
      requireOk<AnyRow[]>(
         supabase
            .from('loans')
            .select(
               'id,tracking_id,borrower_user_id,lender_user_id,borrower_wallet,lender_wallet,loan_amount,total_repayment_amount,repaid_amount,due_date,due_timezone,repayment_schedule,reason,coin,loan_status,repayment_status,created_at,funded_at'
            )
            .eq('loan_status', 'Lent')
            .in('repayment_status', ['Unpaid', 'Partial'])
            .or(`due_date.lt.${new Date(now + 86_400_000).toISOString()},repayment_schedule.not.is.null`)
            .order('due_date', { ascending: true })
            .limit(100)
      ),
      optionalOk<AnyRow[]>(supabase.from('default_recovery_cases').select('*').in('status', ['needs_review', 'active']), []),
      optionalOk<AnyRow[]>(supabase.from('default_recovery_case_loans').select('*').in('status', ['unresolved', 'in_recovery']), []),
      leftOutLoanIds()
   ]);

   // Due is not late yet: only loans whose due day (or next part's day) is over where the borrower lives. A loan the team
   // left out of the late numbers is not listed, so this list matches its count; one with a recovery case still is.
   const overdueLoans = dueLoans.filter((loan) => isLoanLate(loan, now) && !leftOut.has(loan.id));
   const userIds = [
      ...overdueLoans.flatMap((loan) => [loan.borrower_user_id, loan.lender_user_id]),
      ...recoveryCases.flatMap((row) => [row.borrower_user_id, row.case_manager_user_id]),
      ...recoveryCaseLoans.flatMap((row) => [row.borrower_user_id, row.original_lender_user_id])
   ].filter(Boolean);
   const usersById = await fetchUsersByIds(userIds);
   const recoveryById = new Map(recoveryCases.map((row) => [row.id, row]));
   const loanIdsInRecovery = new Set(recoveryCaseLoans.map((row) => row.loan_id).filter(Boolean));

   const fromRecovery = recoveryCaseLoans.map((row) => {
      const recovery = recoveryById.get(row.case_id) ?? {};
      const borrower = row.borrower_user_id ? usersById.get(row.borrower_user_id) : null;
      const lender = row.original_lender_user_id ? usersById.get(row.original_lender_user_id) : null;

      return {
         id: row.id,
         source: 'recovery_case' as const,
         case_id: row.case_id ?? null,
         loan_id: row.loan_id ?? null,
         borrower_user_id: row.borrower_user_id ?? recovery.borrower_user_id ?? null,
         lender_user_id: row.original_lender_user_id ?? null,
         borrower: borrower?.username ?? 'Unknown borrower',
         lender: lender?.username ?? 'No lender on file',
         amount_due: toNumber(row.amount_due),
         due_date: row.due_date ?? null,
         days_late: daysLate(row.due_date),
         status: recovery.status ?? row.status ?? 'needs_review',
         recovery_path: recovery.recovery_path ?? null,
         borrower_explanation: recovery.borrower_explanation ?? null,
         evidence_summary: recovery.evidence_summary ?? null,
         admin_note: recovery.admin_note ?? null,
         created_at: recovery.created_at ?? row.created_at ?? null,
         updated_at: recovery.updated_at ?? null
      };
   });

   const fromOverdueLoans = overdueLoans
      .filter((loan) => !loanIdsInRecovery.has(loan.id))
      .map((loan) => {
         const borrower = loan.borrower_user_id ? usersById.get(loan.borrower_user_id) : null;
         const lender = loan.lender_user_id ? usersById.get(loan.lender_user_id) : null;

         return {
            id: `loan:${loan.id}`,
            source: 'overdue_loan' as const,
            case_id: null,
            loan_id: loan.id,
            borrower_user_id: loan.borrower_user_id ?? null,
            lender_user_id: loan.lender_user_id ?? null,
            borrower: borrower?.username ?? 'Unknown borrower',
            lender: lender?.username ?? 'No lender on file',
            amount_due: lateOwed(loan, now),
            due_date: dueNow(loan),
            days_late: daysLate(dueNow(loan), loan.due_timezone),
            status: 'needs_review',
            recovery_path: null,
            borrower_explanation: loan.reason ?? null,
            evidence_summary: partText(loan)
               ? `Live overdue loan ${loan.tracking_id}, paid back in parts. ${partText(loan)}, and $${outstandingDue(mapLoan(loan, usersById)).toFixed(2)} left on the whole loan.`
               : `Live overdue loan ${loan.tracking_id}`,
            admin_note: null,
            created_at: loan.created_at ?? null,
            updated_at: loan.updated_at ?? null
         };
      });

   return [...fromRecovery, ...fromOverdueLoans].sort((a, b) => b.days_late - a.days_late);
}

export async function logAdminAction(input: {
   action: string;
   target_table?: string | null;
   target_id?: string | null;
   target_user_id?: string | null;
   metadata?: Record<string, unknown>;
}) {
   const supabase = getSupabaseBrowserClient();
   const { data: auth } = await supabase.auth.getUser();

   return requireOk(
      supabase
         .from('admin_audit_logs')
         .insert({
            actor_user_id: auth.user?.id ?? null,
            action: input.action,
            target_table: input.target_table ?? null,
            target_id: input.target_id ?? null,
            target_user_id: input.target_user_id ?? null,
            metadata: input.metadata ?? {}
         })
         .select()
         .single()
   );
}

export async function upsertLoanRequestReview(input: {
   loan_id: string;
   borrower_user_id?: string | null;
   status: 'needs_review' | 'reported' | 'duplicate' | 'kept' | 'deleted';
   reason: 'spam' | 'duplicate' | 'unsafe' | 'bad_data' | 'manual';
   risk_level: RiskLevel;
   evidence_summary?: string | null;
   admin_note?: string | null;
   reviewed_by?: string | null;
}) {
   return requireOk(
      getSupabaseBrowserClient()
         .from('admin_loan_request_reviews')
         .upsert(
            {
               loan_id: input.loan_id,
               borrower_user_id: input.borrower_user_id ?? null,
               status: input.status,
               reason: input.reason,
               risk_level: input.risk_level,
               evidence_summary: input.evidence_summary ?? null,
               admin_note: input.admin_note ?? null,
               reviewed_by: input.reviewed_by ?? null,
               reviewed_at: new Date().toISOString()
            },
            { onConflict: 'loan_id' }
         )
         .select()
         .single()
   );
}

// Removed by mistake in #2116 while still used by the two ...ByUsername writes below.
async function findUserByUsername(username: string): Promise<AdminDirectoryUser | null> {
   const normalizedUsername = username.trim();
   if (!normalizedUsername) return null;

   const rows = await listAdminDirectoryUsers(normalizedUsername);
   return rows.find((row) => row.username.toLowerCase() === normalizedUsername.toLowerCase()) ?? null;
}

export async function upsertRiskProfileByUsername(input: {
   username: string;
   score: number;
   risk_level: RiskLevel;
   status: 'active' | 'watchlist' | 'blocked';
   algorithm_note?: string | null;
   override_reason?: string | null;
   override_by?: string | null;
}) {
   const user = await findUserByUsername(input.username);
   if (!user) throw new Error(`Could not find user "${input.username}".`);

   return requireOk(
      getSupabaseBrowserClient()
         .from('admin_risk_profiles')
         .upsert(
            {
               user_id: user.id,
               score: input.score,
               risk_level: input.risk_level,
               status: input.status,
               algorithm_version: 'admin_manual_review_v1',
               algorithm_note: input.algorithm_note ?? null,
               override_score: input.score,
               override_reason: input.override_reason ?? null,
               override_by: input.override_by ?? null,
               override_at: new Date().toISOString()
            },
            { onConflict: 'user_id' }
         )
         .select()
         .single()
   );
}

export async function upsertAccountRestrictionByUserId(input: {
   user_id: string;
   status: RestrictionStatus;
   reason: 'spam' | 'default' | 'duplicate' | 'abuse' | 'manual';
   risk_level: RiskLevel;
   admin_note?: string | null;
   evidence_summary?: string | null;
   updated_by?: string | null;
}) {
   return requireOk(
      getSupabaseBrowserClient()
         .from('admin_account_restrictions')
         .upsert(
            {
               user_id: input.user_id,
               status: input.status,
               reason: input.reason,
               risk_level: input.risk_level,
               admin_note: input.admin_note ?? null,
               evidence_summary: input.evidence_summary ?? null,
               restricted_at: input.status === 'banned' || input.status === 'watchlist' ? new Date().toISOString() : null,
               unrestricted_at: input.status === 'active' ? new Date().toISOString() : null,
               updated_by: input.updated_by ?? null
            },
            { onConflict: 'user_id' }
         )
         .select()
         .single()
   );
}

export async function upsertAccountRestrictionByUsername(input: {
   username: string;
   status: RestrictionStatus;
   reason: 'spam' | 'default' | 'duplicate' | 'abuse' | 'manual';
   risk_level: RiskLevel;
   admin_note?: string | null;
   evidence_summary?: string | null;
   updated_by?: string | null;
}) {
   const user = await findUserByUsername(input.username);
   if (!user) throw new Error(`Could not find user "${input.username}".`);
   return upsertAccountRestrictionByUserId({ ...input, user_id: user.id });
}

export async function saveDefaultRecoveryPlan(input: {
   item: AdminDefaultCase;
   recovery_path: RecoveryPath;
   note: string;
   actor_user_id?: string | null;
   payload?: Record<string, unknown>;
}) {
   const supabase = getSupabaseBrowserClient();
   let caseId = input.item.case_id;

   if (!caseId) {
      if (!input.item.borrower_user_id) throw new Error('This overdue loan has no borrower profile attached.');

      const createdCase = await requireOk<AnyRow>(
         supabase
            .from('default_recovery_cases')
            .insert({
               borrower_user_id: input.item.borrower_user_id,
               case_manager_user_id: input.actor_user_id ?? null,
               status: 'active',
               recovery_path: input.recovery_path,
               borrower_explanation: input.item.borrower_explanation ?? null,
               evidence_summary: input.item.evidence_summary ?? null,
               admin_note: input.note || null
            })
            .select()
            .single()
      );

      caseId = createdCase.id;
      await requireOk(
         supabase
            .from('default_recovery_case_loans')
            .insert({
               case_id: caseId,
               loan_id: input.item.loan_id,
               borrower_user_id: input.item.borrower_user_id,
               original_lender_user_id: input.item.lender_user_id,
               amount_due: input.item.amount_due,
               due_date: input.item.due_date,
               status: 'in_recovery'
            })
            .select()
            .single()
      );
   } else {
      await requireOk(
         supabase
            .from('default_recovery_cases')
            .update({
               case_manager_user_id: input.actor_user_id ?? null,
               status: 'active',
               recovery_path: input.recovery_path,
               admin_note: input.note || null
            })
            .eq('id', caseId)
            .select()
            .single()
      );
   }

   return requireOk(
      supabase
         .from('default_recovery_actions')
         .insert({
            case_id: caseId,
            admin_user_id: input.actor_user_id ?? null,
            action_type:
               input.recovery_path === 'extension'
                  ? 'extend_loan'
                  : input.recovery_path === 'payment_plan'
                    ? 'create_payment_plan'
                    : input.recovery_path === 'bridge_loan'
                      ? 'create_bridge_loan'
                      : input.recovery_path === 'manual'
                        ? 'manual_resolution'
                        : 'approve_recovery',
            payload: input.payload ?? {},
            note: input.note || null
         })
         .select()
         .single()
   );
}

// ---------------------------------------------------------------------------
// Self-lending / detection overview (admin_get_detection_overview RPC)
// ---------------------------------------------------------------------------
export type DetectionLinkType = 'same_wallet_on_loan' | 'shared_wallet' | 'shared_email' | 'shared_ip' | 'shared_subnet';

export interface DetectionAccount {
   user_id: string;
   username: string | null;
   email?: string | null;
   role?: UserRole | null;
   whitelisted?: boolean;
}

export interface SelfLendingLoan {
   loan_id: string;
   tracking_id: string | null;
   loan_amount: number | null;
   coin: string | null;
   loan_status: string | null;
   created_at: string | null;
   borrower: DetectionAccount;
   lender: DetectionAccount;
   links: DetectionLinkType[];
   strongest: 'strong' | 'circumstantial';
}

export interface SharedWalletCluster {
   wallet_address: string;
   account_count: number;
   all_whitelisted: boolean;
   has_borrower: boolean;
   has_lender: boolean;
   accounts: DetectionAccount[];
}

export interface SharedIpCluster {
   ip_hash_short: string;
   account_count: number;
   all_whitelisted: boolean;
   country?: string | null;
   city?: string | null;
   asn_org?: string | null;
   is_hosting?: boolean;
   accounts: DetectionAccount[];
}

export interface SubnetCluster {
   subnet_hash_short: string;
   account_count: number;
   all_whitelisted: boolean;
   asn_org?: string | null;
   country?: string | null;
   accounts: DetectionAccount[];
}

export interface EmailCollision {
   canonical_email: string;
   account_count: number;
   accounts: DetectionAccount[];
}

export interface HostingIp {
   user_id: string;
   username: string | null;
   email: string | null;
   asn_org: string | null;
   country: string | null;
   login_count: number;
   whitelisted: boolean;
}

export interface DetectionOverview {
   generated_at: string;
   shared_wallets: SharedWalletCluster[];
   shared_ips: SharedIpCluster[];
   hosting_ips: HostingIp[];
   subnet_clusters: SubnetCluster[];
   email_collisions: EmailCollision[];
   self_lending_loans: SelfLendingLoan[];
}

export async function getDetectionOverview(): Promise<DetectionOverview> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase.rpc('admin_get_detection_overview');
   if (error) throw error;
   const o = (data ?? {}) as Partial<DetectionOverview>;
   return {
      generated_at: o.generated_at ?? new Date().toISOString(),
      shared_wallets: o.shared_wallets ?? [],
      shared_ips: o.shared_ips ?? [],
      hosting_ips: o.hosting_ips ?? [],
      subnet_clusters: o.subnet_clusters ?? [],
      email_collisions: o.email_collisions ?? [],
      self_lending_loans: o.self_lending_loans ?? []
   };
}

// ---------------------------------------------------------------------------
// Fraud alert review queue (fraud_signal_alerts + review_status)
// ---------------------------------------------------------------------------
export type FraudAlertStatus = 'open' | 'ignored' | 'confirmed';

export interface FraudAlert {
   id: string;
   signal_type: string;
   subject_key: string;
   details: Record<string, unknown>;
   review_status: FraudAlertStatus;
   reviewed_at: string | null;
   reviewed_note: string | null;
   created_at: string;
}

export async function listFraudAlerts(): Promise<FraudAlert[]> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase
      .from('fraud_signal_alerts')
      .select('id, signal_type, subject_key, details, review_status, reviewed_at, reviewed_note, created_at')
      .order('created_at', { ascending: false });
   if (error) throw error;
   return (data ?? []) as FraudAlert[];
}

export async function setFraudAlertStatus(alertId: string, status: FraudAlertStatus, note?: string | null) {
   const supabase = getSupabaseBrowserClient();
   const { error } = await supabase.rpc('admin_set_fraud_alert_status', {
      p_alert_id: alertId,
      p_status: status,
      p_note: note ?? null
   });
   if (error) throw error;
}

// ---------------------------------------------------------------------------
// Referral codes (referral_codes) — RLS allows admin full CRUD.
// ---------------------------------------------------------------------------
export interface AdminReferralCode {
   id: string;
   code: string;
   boost_amount: number;
   /** What the owner earns per referred friend who takes a loan and repays it. */
   payout_amount: number;
   is_active: boolean;
   max_uses: number | null;
   current_uses: number;
   expires_at: string | null;
   created_at: string;
   owner_user_id: string | null;
   owner: { id: string; username: string | null; email: string | null } | null;
}

const REFERRAL_CODE_SELECT =
   'id, code, boost_amount, payout_amount, is_active, max_uses, current_uses, expires_at, created_at, owner_user_id, owner:users!referral_codes_owner_user_id_fkey(id, username, email)';

export async function listReferralCodes(): Promise<AdminReferralCode[]> {
   const supabase = getSupabaseBrowserClient();
   const data = (await requireOk(
      supabase.from('referral_codes').select(REFERRAL_CODE_SELECT).order('created_at', { ascending: false })
   )) as AnyRow[] | null;
   return (data ?? []).map((row) => ({
      ...row,
      boost_amount: toNumber(row.boost_amount),
      payout_amount: toNumber(row.payout_amount)
   })) as AdminReferralCode[];
}

export async function createReferralCode(input: {
   code: string;
   max_uses?: number | null;
   expires_at?: string | null;
}): Promise<AdminReferralCode> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase
         .from('referral_codes')
         .insert({
            code: input.code.trim().toUpperCase(),
            max_uses: input.max_uses ?? null,
            expires_at: input.expires_at ?? null
         })
         .select(REFERRAL_CODE_SELECT)
         .single()
   );
   return {
      ...(data as AnyRow),
      boost_amount: toNumber((data as AnyRow).boost_amount),
      payout_amount: toNumber((data as AnyRow).payout_amount)
   } as AdminReferralCode;
}

export async function setReferralCodeActive(id: string, isActive: boolean): Promise<AdminReferralCode> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase.from('referral_codes').update({ is_active: isActive }).eq('id', id).select(REFERRAL_CODE_SELECT).single()
   );
   return {
      ...(data as AnyRow),
      boost_amount: toNumber((data as AnyRow).boost_amount),
      payout_amount: toNumber((data as AnyRow).payout_amount)
   } as AdminReferralCode;
}

// Edit a live code's terms (payout, usage cap, expiry) without recreating it. The code string
// itself is immutable — loans/users reference it — so it is not editable here.
export async function updateReferralCode(
   id: string,
   changes: {
      payout_amount?: number;
      max_uses?: number | null;
      expires_at?: string | null;
   }
): Promise<AdminReferralCode> {
   const supabase = getSupabaseBrowserClient();
   const patch: Record<string, unknown> = {};
   if (changes.payout_amount !== undefined) patch.payout_amount = changes.payout_amount;
   if (changes.max_uses !== undefined) patch.max_uses = changes.max_uses;
   if (changes.expires_at !== undefined) patch.expires_at = changes.expires_at;
   const data = await requireOk(supabase.from('referral_codes').update(patch).eq('id', id).select(REFERRAL_CODE_SELECT).single());
   return {
      ...(data as AnyRow),
      boost_amount: toNumber((data as AnyRow).boost_amount),
      payout_amount: toNumber((data as AnyRow).payout_amount)
   } as AdminReferralCode;
}

// Link (or unlink with null) the person behind a code.
export async function setReferralCodeOwner(id: string, ownerUserId: string | null): Promise<AdminReferralCode> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase.from('referral_codes').update({ owner_user_id: ownerUserId }).eq('id', id).select(REFERRAL_CODE_SELECT).single()
   );
   return {
      ...(data as AnyRow),
      boost_amount: toNumber((data as AnyRow).boost_amount),
      payout_amount: toNumber((data as AnyRow).payout_amount)
   } as AdminReferralCode;
}

// Referral code owner payouts (referral_code_payouts) — one row per redemption of an owned code.
export interface AdminReferralPayout {
   id: string;
   referral_code_id: string;
   code: string;
   status: 'unpaid' | 'paid';
   paid_at: string | null;
   paid_by: string | null;
   created_at: string;
   owner: { id: string; username: string | null; display_name: string | null; email: string | null } | null;
   referred: { id: string; username: string | null; display_name: string | null; email: string | null } | null;
}

const REFERRAL_PAYOUT_SELECT =
   'id, referral_code_id, code, status, paid_at, paid_by, created_at, owner:users!referral_code_payouts_owner_user_id_fkey(id, username, display_name, email), referred:users!referral_code_payouts_referred_user_id_fkey(id, username, display_name, email)';

export async function listReferralPayouts(): Promise<AdminReferralPayout[]> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase.from('referral_code_payouts').select(REFERRAL_PAYOUT_SELECT).order('created_at', { ascending: false }).limit(200)
   );
   return (data ?? []) as unknown as AdminReferralPayout[];
}

export async function setReferralPayoutStatus(id: string, status: 'unpaid' | 'paid', paidBy: string | null): Promise<AdminReferralPayout> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase
         .from('referral_code_payouts')
         .update(
            status === 'paid' ? { status, paid_at: new Date().toISOString(), paid_by: paidBy } : { status, paid_at: null, paid_by: null }
         )
         .eq('id', id)
         .select(REFERRAL_PAYOUT_SELECT)
         .single()
   );
   return data as unknown as AdminReferralPayout;
}

/** Affiliate payouts ($5 per friend) and old "Pay zero interest" refunds owed to inviters (migration 20261101120000_referral_interest_refunds). */
export interface AdminInterestRefund {
   id: string;
   /** voucher = they took a food/Grab voucher instead of USDC (see Vouchers). */
   status: 'pending' | 'sent' | 'voucher';
   interest_usd: number;
   amount_usd: number;
   /** 'cash' = personal-code reward per friend ($2 since 2026-11-22); 'bonus' = Shark Fighter full card; 'interest' = old refund. */
   kind?: 'interest' | 'cash' | 'bonus' | null;
   tx_hash: string | null;
   sent_at: string | null;
   sent_by: string | null;
   created_at: string;
   user: { id: string; username: string | null; display_name: string | null; email: string | null; wallet_address: string | null } | null;
   loan: { id: string; loan_amount: number; total_repayment_amount: number } | null;
   friend: { referred: { id: string; username: string | null; display_name: string | null } | null } | null;
}

const INTEREST_REFUND_SELECT =
   'id, status, interest_usd, amount_usd, kind, tx_hash, sent_at, sent_by, created_at, user:users!interest_refunds_user_id_fkey(id, username, display_name, email, wallet_address), loan:loans!interest_refunds_loan_id_fkey(id, loan_amount, total_repayment_amount), friend:friend_referrals!interest_refunds_friend_referral_id_fkey(referred:users!friend_referrals_referred_user_id_fkey(id, username, display_name))';

export async function listInterestRefunds(): Promise<AdminInterestRefund[]> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase.from('interest_refunds').select(INTEREST_REFUND_SELECT).order('created_at', { ascending: false }).limit(200)
   );
   return (data ?? []) as unknown as AdminInterestRefund[];
}

export async function setInterestRefundSent(id: string, txHash: string | null, sentBy: string): Promise<AdminInterestRefund> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase
         .from('interest_refunds')
         .update({ status: 'sent', tx_hash: txHash, sent_at: new Date().toISOString(), sent_by: sentBy })
         .eq('id', id)
         // Never over a row the borrower turned into a voucher meanwhile (that would pay twice).
         .eq('status', 'pending')
         .select(INTEREST_REFUND_SELECT)
         .single()
   );
   return data as unknown as AdminInterestRefund;
}

// Affiliate claims: friends a borrower added by name on /affiliate. On a team-made code (code set) it's
// tracking only; on a personal code (code null) approving links the friend and can pay the $5.
export interface AdminReferralClaim {
   id: string;
   friend_name: string;
   friend_contact: string | null;
   friend_facebook_url: string | null;
   /** The one account whose Facebook link or phone matched, if any. */
   suggested: { id: string; username: string | null; display_name: string | null } | null;
   status: 'pending' | 'approved' | 'rejected';
   created_at: string;
   decided_at: string | null;
   decided_by: string | null;
   code: { code: string } | null;
   owner: { username: string | null; display_name: string | null } | null;
   matched: { username: string | null; display_name: string | null } | null;
}

export async function listReferralClaims(): Promise<AdminReferralClaim[]> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase
         .from('referral_claims')
         .select(
            'id, friend_name, friend_contact, friend_facebook_url, status, created_at, decided_at, decided_by, code:referral_codes(code), owner:users!referral_claims_owner_user_id_fkey(username, display_name), matched:users!referral_claims_matched_user_id_fkey(username, display_name), suggested:users!referral_claims_suggested_user_id_fkey(id, username, display_name)'
         )
         .order('created_at', { ascending: false })
         .limit(200)
   );
   return (data ?? []) as unknown as AdminReferralClaim[];
}

export async function decideReferralClaim(claimId: string, approve: boolean, userId?: string): Promise<void> {
   const supabase = getSupabaseBrowserClient();
   const { error } = await supabase.rpc('admin_decide_referral_claim', {
      p_claim_id: claimId,
      p_approve: approve,
      p_user_id: userId ?? null
   });
   if (error) throw error;
}

export interface AdminUserOption {
   id: string;
   username: string | null;
   email: string | null;
}

// Username/email substring search for the owner picker.
export async function searchUsersForPicker(search: string, limit = 20): Promise<AdminUserOption[]> {
   const supabase = getSupabaseBrowserClient();
   const term = search.trim().replace(/[%,()]/g, '');
   let query = supabase.from('users').select('id, username, email').order('username', { ascending: true }).limit(limit);
   if (term) query = query.or(`username.ilike.%${term}%,email.ilike.%${term}%`);
   const data = (await requireOk(query)) as AdminUserOption[] | null;
   return data ?? [];
}

// Only for codes with current_uses === 0 — FK refs from users/loans block redeemed codes.
export async function deleteReferralCode(id: string): Promise<void> {
   const supabase = getSupabaseBrowserClient();
   const { error } = await supabase.from('referral_codes').delete().eq('id', id);
   if (error) throw error;
}

// ---------------------------------------------------------------------------
// Friend-referral voucher claims (voucher_claims) — admins read all and update fulfilment only.
// ---------------------------------------------------------------------------

export type AdminVoucherClaimStatus = 'pending' | 'sent' | 'rejected';

export type AdminVoucherReward =
   | 'first_on_time_repayment'
   | 'referral_inviter'
   | 'referral_invitee'
   | 'tier_rising'
   | 'tier_prime'
   | 'tier_apex'
   | 'streak_3'
   | 'streak_5'
   | 'affiliate_payout'
   | 'spin_win';

export interface AdminVoucherClaim {
   id: string;
   user_id: string;
   username: string | null;
   reward: AdminVoucherReward;
   amount_php: number;
   full_name: string;
   mobile: string;
   email: string | null;
   // The borrower's account email — a fallback when they left the claim's email blank.
   account_email: string | null;
   status: AdminVoucherClaimStatus;
   admin_note: string | null;
   sent_at: string | null;
   // Moo-Menu pick, and the borrower's "I got it" / "Didn't get it".
   brand: 'food' | 'grabmart';
   received_at: string | null;
   receipt_issue_at: string | null;
   created_at: string;
   // The Xoxo links / Bitrefill codes this claim got (who got what).
   links: string[];
}

// Vouchers a borrower has earned but not claimed yet (admin_unclaimed_vouchers RPC).
export interface AdminUnclaimedVoucher {
   user_id: string;
   username: string | null;
   display_name: string | null;
   email: string | null;
   reward: AdminVoucherReward;
   friend_referral_id: string | null;
   amount_php: number;
}

// Where a voucher borrower is (KYC + recent logins) and their Facebook (admin_voucher_contacts RPC).
// A GrabFood PH voucher is useless outside the Philippines, so the tab flags anyone logging in abroad.
export interface AdminVoucherContact {
   user_id: string;
   kyc_country: string | null;
   kyc_area: string | null;
   login_city: string | null;
   login_country: string | null;
   login_at: string | null;
   login_countries: string[];
   facebook_name: string | null;
   facebook_contact: string | null;
   messenger_verified: boolean;
}

// Food voucher link stock (voucher_codes). Links are never read back to the browser: admins add them
// and see counts; voucher-claim-telegram-notification hands them to claims and emails them.
export interface VoucherCodeStock {
   amount_php: number;
   available: number;
   used: number;
}

// ---------------------------------------------------------------------------
// Whitelist management (fraud_detection_whitelist) — RLS allows admin write.
// ---------------------------------------------------------------------------
export async function addToWhitelist(userId: string, reason?: string | null) {
   const supabase = getSupabaseBrowserClient();
   const { error } = await supabase
      .from('fraud_detection_whitelist')
      .upsert({ user_id: userId, reason: reason ?? 'muted from admin panel' }, { onConflict: 'user_id' });
   if (error) throw error;
}

export async function removeFromWhitelist(userId: string) {
   const supabase = getSupabaseBrowserClient();
   const { error } = await supabase.from('fraud_detection_whitelist').delete().eq('user_id', userId);
   if (error) throw error;
}

// ---------------------------------------------------------------------------
// Login geo points for the hotspot map (admin_get_login_geo RPC)
// ---------------------------------------------------------------------------
export interface LoginGeoPoint {
   lat: number;
   lon: number;
   city: string | null;
   country: string | null;
   is_hosting: boolean;
   account_count: number;
   accounts: Array<{ user_id: string; username: string | null; role?: UserRole | null }>;
}

export async function getLoginGeo(): Promise<LoginGeoPoint[]> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase.rpc('admin_get_login_geo');
   if (error) throw error;
   return (data ?? []) as LoginGeoPoint[];
}

// ---------------------------------------------------------------------------
// Mule risk — per-borrower 0..100 score over the on-chain loan_fund_flow graph
// (MULE_HUNTER-style 2-hop fraud density). Read-only RPC; each row carries the
// human-readable reasons behind its score for explainability.
// ---------------------------------------------------------------------------
export interface MuleRiskRow {
   user_id: string;
   username: string | null;
   account_status: string | null;
   score: number;
   reasons: string[];
   max_co_borrowers: number;
   destinations: string[];
}

// `notDeployed` lets the UI show a "run the migration" hint instead of a scary
// error while the prototype RPC hasn't been applied to this project yet.
export async function getMuleRiskScores(topN = 50): Promise<{ rows: MuleRiskRow[]; notDeployed: boolean }> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase.rpc('score_borrower_mule_risk', { top_n: topN });
   if (error) {
      // 42883 = undefined_function (RPC not applied yet); surface it softly.
      const missing = /score_borrower_mule_risk|function.*does not exist|42883/i.test(error.message);
      if (missing) return { rows: [], notDeployed: true };
      throw error;
   }
   const rows = ((data ?? []) as AnyRow[]).map((r) => ({
      user_id: String(r.user_id),
      username: (r.username as string) ?? null,
      account_status: (r.account_status as string) ?? null,
      score: toNumber(r.score),
      reasons: Array.isArray(r.reasons) ? (r.reasons as string[]) : [],
      max_co_borrowers: toNumber(r.max_co_borrowers),
      destinations: Array.isArray(r.destinations) ? (r.destinations as string[]) : []
   }));
   return { rows, notDeployed: false };
}

// ---------------------------------------------------------------------------
// UX Health — friction metrics pulled from PostHog via the admin-ux-metrics
// edge function (last 30 days). Aggregate numbers only; the PostHog personal
// API key stays server-side.
// ---------------------------------------------------------------------------
export interface UxFunnelStep {
   name: string;
   count: number;
}

export interface UxDeviceSplit {
   landed: number;
   reached: number;
}

export interface UxMetrics {
   configured: boolean;
   reason?: string;
   windowDays: number;
   generatedAt: string;
   dashboardUrl: string;
   signin: { steps: UxFunnelStep[]; byDevice?: { mobile: UxDeviceSplit; desktop: UxDeviceSplit } };
   onboarding: { steps: UxFunnelStep[] };
   rageClicks: number;
   deadClicks: number;
   errors: { total: number; sessions: number };
}

export async function getUxMetrics(): Promise<UxMetrics> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-ux-metrics', { body: {} });
   if (error) throw new Error(error.message || 'Could not load UX metrics.');
   const result = data as Partial<UxMetrics> & { error?: string };
   if (result?.error) throw new Error(result.error);
   return result as UxMetrics;
}

// Admin search bar's AI answer: DeepSeek (server-side, in admin-ux-metrics) picks the tabs that answer a
// plain-words question, each with a short reason.
export interface AdminSearchAiPick {
   id: string;
   why: string;
}

export async function askAdminSearchAi(
   query: string,
   pages: Array<{ id: string; label: string; group: string; hint?: string }>
): Promise<AdminSearchAiPick[]> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-ux-metrics', {
      body: { action: 'search', query, pages }
   });
   if (error) throw new Error(error.message || 'AI search failed.');
   const result = data as { results?: AdminSearchAiPick[]; error?: string };
   if (result?.error) throw new Error(result.error);
   return result?.results ?? [];
}

// ---------------------------------------------------------------------------
// Loan request removal — delete a pending request and tell the borrower why.
// ---------------------------------------------------------------------------

// Codes must match the REASONS map in supabase/functions/admin-loan-request-removed/index.ts.
// The labels here are what the admin picks from; the borrower-facing copy lives in the function.
export const LOAN_REMOVAL_REASONS = [
   { code: 'speculative_investment', label: 'Speculative / investment use' },
   { code: 'prohibited_use', label: 'Prohibited use (gambling, lending on, etc.)' },
   { code: 'unclear_reason', label: 'Reason unclear or incomplete' },
   { code: 'duplicate_request', label: 'Duplicate of an open request' },
   { code: 'not_eligible_yet', label: 'Not eligible yet' },
   { code: 'needs_verification', label: 'Needs verification before we can list it' },
   { code: 'test_request', label: 'Test / non-genuine request' },
   { code: 'other', label: 'Other (write your own message)' }
] as const;

export type LoanRemovalReasonCode = (typeof LOAN_REMOVAL_REASONS)[number]['code'];

export const LOAN_REMOVAL_MESSAGE_LIMIT = 1000;

export interface RemoveLoanRequestInput {
   loanId: string;
   borrowerUserId: string | null;
   reasonCode: LoanRemovalReasonCode;
   personalMessage?: string | null;
   canReapply?: boolean;
   channels?: { email?: boolean; telegram?: boolean };
}

export interface RemoveLoanRequestResult {
   removed: boolean;
   alreadyRemoved: boolean;
   emailSent: boolean;
   telegramSent: boolean;
   subject: string;
   errors: string[];
}

// The function returns its refusals (funded loan, missing borrower) as JSON on a non-2xx, which
// supabase-js hides behind a generic message — dig the real one out so the admin sees it.
async function readFunctionError(error: unknown): Promise<string | null> {
   const context = (error as { context?: { json?: () => Promise<{ error?: string }> } }).context;
   if (!context?.json) return null;
   const body = await context.json().catch(() => null);
   return body?.error ?? null;
}

async function invokeLoanRequestRemoval(body: Record<string, unknown>) {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-loan-request-removed', { body });
   if (error) {
      throw new Error((await readFunctionError(error)) || error.message || 'Could not remove the request.');
   }
   const result = data as { error?: string } | null;
   if (result?.error) throw new Error(result.error);
   return result;
}

// Render the borrower-facing message without removing anything — the panel's preview step.
export async function previewLoanRequestRemoval(input: RemoveLoanRequestInput): Promise<string> {
   const result = (await invokeLoanRequestRemoval({
      loanId: input.loanId,
      borrowerUserId: input.borrowerUserId,
      reasonCode: input.reasonCode,
      personalMessage: input.personalMessage?.trim() || undefined,
      canReapply: input.canReapply ?? true,
      dryRun: true
   })) as { preview?: { text?: string } } | null;
   return result?.preview?.text ?? '';
}

// Remove the request and notify the borrower. The function refuses to touch a funded loan.
export async function removeLoanRequest(input: RemoveLoanRequestInput): Promise<RemoveLoanRequestResult> {
   const result = (await invokeLoanRequestRemoval({
      loanId: input.loanId,
      borrowerUserId: input.borrowerUserId,
      reasonCode: input.reasonCode,
      personalMessage: input.personalMessage?.trim() || undefined,
      canReapply: input.canReapply ?? true,
      channels: input.channels ?? { email: true, telegram: true }
   })) as RemoveLoanRequestResult;
   return result;
}

// ---------------------------------------------------------------------------
// Admin loan refund — repay a lender out of the admin's own wallet for an
// outstanding loan, cancel the loan, and ban + KYC-blacklist the borrower.
// ---------------------------------------------------------------------------
/**
 * 'refund' (default): pay the lender their principal and tell them transparently it was a refund (the
 * reason is shown to them). 'platform_settlement': pay the lender the FULL repayment and present it to
 * them as an ordinary repayment — no refund wording, no reason. The reason is always kept internally.
 */
export type SettlementMode = 'refund' | 'platform_settlement' | 'rollover';

export interface RefundLoanInput {
   loanId: string;
   /** The on-chain hash of the refund the admin ALREADY sent to the lender's wallet. */
   hash: string;
   method: 'wallet' | 'base';
   /** Admin's reason. Shown to the lender for 'refund'; kept internal-only for 'platform_settlement'. */
   reason: string;
   /** Defaults to 'refund' when omitted. */
   settlementMode?: SettlementMode;
   /** 'rollover' only: when the first payment of the new payment-plan loan is due (ISO). */
   rolloverDueDate?: string;
}

export interface RefundLoanResult {
   ok: boolean;
   refund: { amount: number; coin: string; txHash: string };
   /** 'rollover' only: the new Moodeng → borrower payment-plan loan (null if it could not be created). */
   rolloverLoan?: { id: string; trackingId: string; dueDate: string; amount: number } | null;
   borrowerBanned: boolean;
   kycBlacklisted: boolean;
   diditPushed: boolean;
   lender: { noticeStored: boolean; emailSent: boolean; telegramSent: boolean };
   errors: string[];
}

// Live re-check of a loan's settlement state, used as a pre-send guard so a stale row can't send a
// second on-chain refund for a loan that's already been refunded/repaid. A refunded loan reads back
// as repayment_status='Paid'; treat anything not still-owed as "already handled".
export async function getLoanRefundState(loanId: string): Promise<{ alreadyHandled: boolean; repaymentStatus: string | null }> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('loans')
      .select('repayment_status, loan_status')
      .eq('id', loanId)
      .maybeSingle();
   if (error) throw new Error(error.message);
   const repaymentStatus = (data?.repayment_status ?? null) as string | null;
   const outstanding = data?.loan_status === 'Lent' && (repaymentStatus === 'Unpaid' || repaymentStatus === 'Partial');
   return { alreadyHandled: !outstanding, repaymentStatus };
}
// The refund USDC transfer must ALREADY have been sent (pass its hash). The admin-refund-loan Edge
// Function verifies it on-chain before writing anything, then cancels the loan (repayment_status →
// 'Paid' + refunded_at stamp), records the ledger, bans + KYC-blacklists the borrower, and notifies
// the lender. A 202 (not yet confirmed on-chain) surfaces as a retryable error.
export async function refundLoan(input: RefundLoanInput): Promise<RefundLoanResult> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-refund-loan', {
      body: {
         loanId: input.loanId,
         hash: input.hash,
         method: input.method,
         reason: input.reason.trim(),
         settlementMode: input.settlementMode ?? 'refund',
         ...(input.rolloverDueDate ? { rolloverDueDate: input.rolloverDueDate } : {})
      }
   });
   if (error) {
      throw new Error((await readFunctionError(error)) || error.message || 'Refund failed.');
   }
   const result = data as (RefundLoanResult & { error?: string; retry?: boolean }) | null;
   if (result?.retry) {
      throw new Error(result.error || 'Refund payment is not confirmed on-chain yet — wait a moment and try again.');
   }
   if (result?.error) throw new Error(result.error);
   if (!result?.ok) throw new Error('Refund failed.');
   return result;
}

// ---------------------------------------------------------------------------
// Admin 2FA reset — recovery path for a user locked out of their own account
// after enabling optional TOTP/passkey 2FA and losing the device. There is no
// user-facing recovery-code flow, so this admin action is the only way back in.
// ---------------------------------------------------------------------------
export interface ResetUserMfaResult {
   ok: boolean;
   removedCount: number;
   removedFactorTypes: string[];
   errors: string[];
}

export async function resetUserMfa(userId: string): Promise<ResetUserMfaResult> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-reset-mfa', {
      body: { userId }
   });
   if (error) {
      throw new Error((await readFunctionError(error)) || error.message || 'Could not reset 2FA for this user.');
   }
   const result = data as ResetUserMfaResult | null;
   if (!result) throw new Error('Could not reset 2FA for this user.');
   return result;
}

// ---------------------------------------------------------------------------
// One-step ban — bans the account, revokes KYC + blacklists it, deletes open
// unfunded requests, and emails/Telegrams the user. The Didit BLOCKED status
// follows automatically from the account_status change (DB trigger).
// ---------------------------------------------------------------------------
export interface BanUserResult {
   ok: boolean;
   banned: boolean;
   removedRequests: number;
   emailSent: boolean;
   telegramSent: boolean;
   errors: string[];
}

export async function banUser(input: {
   userId: string;
   note: string;
   reason?: 'spam' | 'default' | 'duplicate' | 'abuse' | 'manual';
   notify?: boolean;
}): Promise<BanUserResult> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-ban-user', { body: input });
   if (error) {
      throw new Error((await readFunctionError(error)) || error.message || 'Could not ban this user.');
   }
   const result = data as BanUserResult | null;
   if (!result) throw new Error('Could not ban this user.');
   return result;
}

// ---- Borrower contacts ------------------------------------------------------------------------
// Every way we can reach each borrower, gathered in one place: the verified Messenger line
// (ContactsStep), any Facebook / WhatsApp / LINE / Telegram details on their profile, and the
// legal name from KYC — plus their repayment record, so late payers without Facebook stand out.

export interface BorrowerContactRow {
   id: string;
   username: string;
   displayName: string | null;
   kycName: string | null;
   email: string | null;
   messengerVerifiedAt: string | null;
   // Facebook profile name SendPulse reported (users.facebook_name).
   facebookName: string | null;
   // Every time they messaged the Page, newest first (messenger_contact_events).
   messengerContactDates: string[];
   facebookContact: string | null;
   whatsappNumber: string | null;
   whatsappVerifiedAt: string | null;
   telegramUsername: string | null;
   lineId: string | null;
   fundedLoanCount: number;
   repaidLateCount: number;
   overdueNowCount: number;
   createdAt: string | null;
   accountStatus: string | null;
   // How due-date reminders reach them (admin_reminder_reach); undefined until loaded.
   reminders?: AdminReminderReach;
   // Did they read our last Messenger message (admin_messenger_read_states); undefined when not known.
   messengerRead?: MessengerReadState;
}

export interface AdminReminderReach {
   pushDevices: number;
   pushOff: boolean;
   messenger: boolean;
   whatsappOn: boolean;
   whatsappStopped: boolean;
   viberNumber: string | null;
   viberOn: boolean;
   telegramOn: boolean;
   emailOk: boolean;
}

/** Reminders that arrive any day: phone notifications, WhatsApp, Viber or Telegram (not Messenger's 24h, not email). */
export const canRemind = (r: AdminReminderReach | undefined) =>
   Boolean(r && ((r.pushDevices > 0 && !r.pushOff) || r.whatsappOn || r.viberOn || r.telegramOn));

const clean = (value: unknown): string | null => {
   const text = typeof value === 'string' ? value.trim() : '';
   return text ? text : null;
};

export function buildBorrowerContactRows(users: AnyRow[], loans: AnyRow[], kyc: AnyRow[], now = Date.now()): BorrowerContactRow[] {
   const kycName = new Map<string, string>();
   for (const row of kyc) {
      const name = clean(row.full_name) ?? clean([row.first_name, row.last_name].filter(Boolean).join(' '));
      if (row.user_id && name && !kycName.has(row.user_id)) kycName.set(row.user_id, name);
   }
   const stats = new Map<string, { funded: number; late: number; overdue: number }>();
   for (const loan of loans) {
      if (!loan.borrower_user_id || !loan.funded_at || loan.is_test) continue;
      const s = stats.get(loan.borrower_user_id) ?? { funded: 0, late: 0, overdue: 0 };
      s.funded += 1;
      const closed = Boolean(loan.repaid_at || loan.refunded_at || loan.offplatform_settled_at);
      if (loan.repaid_at && isLateAt(loan.due_date, loan.due_timezone, Date.parse(loan.repaid_at))) s.late += 1;
      if (!closed && isLoanLate(loan, now)) s.overdue += 1;
      stats.set(loan.borrower_user_id, s);
   }
   return users.map((u) => {
      const s = stats.get(u.id) ?? { funded: 0, late: 0, overdue: 0 };
      return {
         id: u.id,
         username: u.username,
         displayName: clean(u.display_name),
         kycName: kycName.get(u.id) ?? null,
         email: clean(u.email),
         messengerVerifiedAt: u.messenger_verified_at ?? null,
         facebookName: clean(u.facebook_name),
         messengerContactDates: [],
         facebookContact: clean(u.facebook_contact),
         whatsappNumber: clean(u.whatsapp_number),
         whatsappVerifiedAt: u.whatsapp_verified_at ?? null,
         telegramUsername: clean(u.telegram_username),
         lineId: clean(u.line_id),
         fundedLoanCount: s.funded,
         repaidLateCount: s.late,
         overdueNowCount: s.overdue,
         createdAt: u.created_at ?? null,
         accountStatus: u.account_status ?? null
      };
   });
}

export async function listBorrowerContacts(): Promise<BorrowerContactRow[]> {
   const supabase = getSupabaseBrowserClient();
   const users = await requireOk<AnyRow[]>(
      supabase
         .from('users')
         .select(
            'id,username,display_name,email,messenger_verified_at,facebook_name,facebook_contact,whatsapp_number,whatsapp_verified_at,telegram_username,line_id,created_at,account_status,is_test'
         )
         .eq('user_role', 'borrower')
         .order('created_at', { ascending: false })
         .limit(5000)
   );
   const borrowers = users.filter((u) => !u.is_test);
   const ids = borrowers.map((u) => u.id);
   const [loans, kyc, contacts, reach, readStates] = await Promise.all([
      queryByIdChunks(ids, (chunk) =>
         requireOk<AnyRow[]>(
            supabase
               .from('loans')
               .select(
                  'id,borrower_user_id,funded_at,due_date,due_timezone,repaid_amount,repayment_schedule,repaid_at,refunded_at,offplatform_settled_at,is_test'
               )
               .in('borrower_user_id', chunk)
         )
      ),
      queryByIdChunks(ids, (chunk) =>
         optionalOk<AnyRow[]>(supabase.from('kyc_identities').select('user_id,full_name,first_name,last_name').in('user_id', chunk), [])
      ),
      queryByIdChunks(ids, (chunk) =>
         optionalOk<AnyRow[]>(
            supabase
               .from('messenger_contact_events')
               .select('user_id,occurred_at')
               .in('user_id', chunk)
               .order('occurred_at', { ascending: false })
               .limit(5000),
            []
         )
      ),
      optionalOk<AnyRow[]>(supabase.rpc('admin_reminder_reach'), []),
      // Empty until the read-state migration is applied; the list works without it.
      optionalOk<AnyRow[]>(supabase.rpc('admin_messenger_read_states'), [])
   ]);
   const readByUser = messengerReadByUser(readStates);
   const reachByUser = new Map<string, AdminReminderReach>();
   for (const x of reach) {
      reachByUser.set(x.user_id, {
         pushDevices: Number(x.push_devices ?? 0),
         pushOff: Boolean(x.push_off),
         messenger: Boolean(x.messenger),
         whatsappOn: Boolean(x.whatsapp_on),
         whatsappStopped: Boolean(x.whatsapp_stopped),
         viberNumber: x.viber_number ?? null,
         viberOn: Boolean(x.viber_on),
         telegramOn: Boolean(x.telegram_on),
         emailOk: Boolean(x.email_ok)
      });
   }
   const datesByUser = new Map<string, string[]>();
   for (const c of contacts) datesByUser.set(c.user_id, [...(datesByUser.get(c.user_id) ?? []), c.occurred_at]);
   return buildBorrowerContactRows(borrowers, loans, kyc).map((r) => ({
      ...r,
      messengerContactDates: datesByUser.get(r.id) ?? [],
      reminders: reachByUser.get(r.id),
      messengerRead: readByUser.get(r.id)
   }));
}

export interface MessengerProfile {
   userId: string;
   name: string | null;
   // Inside Messenger's 24h window — a message sent now will be delivered.
   canMessageNow: boolean;
   lastActivityAt: string | null;
   found: boolean;
}

// Facebook names (and whether we can message right now) for verified borrowers, via SendPulse.
export async function getMessengerProfiles(userIds: string[]): Promise<MessengerProfile[]> {
   if (!userIds.length) return [];
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-messenger', {
      body: { action: 'profiles', userIds }
   });
   if (error) throw error;
   return ((data as { profiles?: MessengerProfile[] } | null)?.profiles ?? []) as MessengerProfile[];
}

export async function sendMessengerToBorrower(userId: string, text: string): Promise<{ ok: boolean; reason?: string }> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-messenger', {
      body: { action: 'send', userId, text }
   });
   if (error) {
      const ctx = (error as { context?: Response }).context;
      const payload = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
      return { ok: false, reason: (payload as { reason?: string; error?: string } | null)?.reason ?? 'request_failed' };
   }
   return (data as { ok: boolean; reason?: string }) ?? { ok: false, reason: 'request_failed' };
}

// ---------------------------------------------------------------------------
// WhatsApp inbox — the business number's chats via SendPulse (admin-messenger wa_* actions).
// ---------------------------------------------------------------------------

export interface WhatsAppChatRow {
   contactId: string;
   name: string | null;
   phone: string | null;
   lastActivityAt: string | null;
   unread: number;
   lastText: string;
   lastDirection: number | null;
   lastAt: string | null;
   user: { userId: string; username: string | null; displayName: string | null } | null;
   // Full "who is this" card when the chat matches a Moodeng user (by WhatsApp contact or phone).
   person: PersonCard | null;
   matchedBy: 'whatsapp' | 'phone' | null;
}

export interface PersonCard {
   userId: string;
   username: string | null;
   displayName: string | null;
   kycName: string | null;
   facebookName: string | null;
   email: string | null;
   phone: string | null;
   market: string | null;
   role: string | null;
   accountStatus: string | null;
   loanAccess: string | null;
   riskBand: string | null;
   kycStatus: string | null;
   signedUpAt: string | null;
   lastSignInAt: string | null;
   whatsappContactId: string | null;
   // From the ID check (Didit).
   identity?: {
      gender: string | null;
      birthDate: string | null;
      age: number | null;
      city: string | null;
      province: string | null;
      region: string | null;
      country: string | null;
   };
   // What they wrote in the loan application.
   application?: {
      profession: string | null;
      incomeType: string | null;
      incomeDescription: string | null;
      monthlyIncome: string | null;
      monthlyExpenses: string | null;
      otherIncome: string | null;
      paydayType: string | null;
      paydayStart: number | null;
      paydayEnd: number | null;
      location: string | null;
   };
   // Latest screening call answers.
   call?: { role: string | null; loanUse: string | null; referral: string | null; notes: string | null; at: string | null } | null;
   loans: { repaid: number; repaidLate: number; totalBorrowed: number; requested: number; lastLoanAt: string | null };
   activeLoan: {
      amount: number;
      owed: number;
      dueDate: string | null;
      dueTimezone?: string | null;
      repaidAmount?: number | null;
      schedule?: unknown;
      fundedAt: string | null;
      status: string;
   } | null;
}

export interface WhatsAppMessageRow {
   id: string;
   // 1 = from them, 2 = from us (bot, template or a teammate)
   direction: number;
   type: string;
   text: string;
   status: number | null;
   createdAt: string | null;
}

export interface WhatsAppTemplateRow {
   name: string;
   language: string;
   category: string;
   content: string;
   params: number;
}

export type WhatsAppResult<T = object> = ({ ok: true } & T) | { ok: false; reason: string; detail?: string };

async function invokeWhatsApp<T>(body: Record<string, unknown>): Promise<WhatsAppResult<T>> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-messenger', { body });
   if (error) {
      const ctx = (error as { context?: Response }).context;
      const payload = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
      const p = payload as { reason?: string; error?: string } | null;
      return { ok: false, reason: p?.reason ?? p?.error ?? 'request_failed' };
   }
   return (data as WhatsAppResult<T>) ?? { ok: false, reason: 'request_failed' };
}

export const getWhatsAppChats = () => invokeWhatsApp<{ chats: WhatsAppChatRow[] }>({ action: 'wa_chats' });

export const getWhatsAppMessages = (contactId: string, opts: { markRead?: boolean } = {}) =>
   invokeWhatsApp<{ messages: WhatsAppMessageRow[]; lastInboundAt: string | null; canFreeText: boolean }>({
      action: 'wa_messages',
      contactId,
      markRead: opts.markRead === true
   });

export const sendWhatsAppReply = (contactId: string, text: string) => invokeWhatsApp({ action: 'wa_send', contactId, text });

export const searchPeople = (query: string) => invokeWhatsApp<{ people: PersonCard[] }>({ action: 'wa_people_search', query });

export const getWhatsAppTemplates = () => invokeWhatsApp<{ templates: WhatsAppTemplateRow[] }>({ action: 'wa_templates' });

export const sendWhatsAppTemplateMessage = (input: {
   contactId?: string;
   phone?: string;
   name: string;
   language: string;
   params: string[];
}) => invokeWhatsApp({ action: 'wa_send_template', ...input });

// ---------------------------------------------------------------------------
// Email users — write once, tick people, each gets it by name (admin-send-email edge function).
// ---------------------------------------------------------------------------

export interface EmailableUserRow {
   id: string;
   username: string | null;
   email: string;
   role: string | null;
   verified: boolean;
   accountStatus: string | null;
   createdAt: string | null;
   kycName: string | null;
   // What {first_name} becomes unless the admin types a different name — same rule as the function.
   firstName: string;
}

// KYC names come off the document, often in capitals ("JOAN MAE").
export const titleCaseName = (value: string) =>
   value
      .toLowerCase()
      .replace(/(^|[\s'-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase())
      .trim();

export async function listEmailableUsers(): Promise<EmailableUserRow[]> {
   const supabase = getSupabaseBrowserClient();
   const users = await requireOk<AnyRow[]>(
      supabase
         .from('users')
         .select('id,username,display_name,email,user_role,is_didit,account_status,created_at,is_test')
         .not('email', 'is', null)
         .order('created_at', { ascending: false })
         .limit(5000)
   );
   const real = users.filter((u) => !u.is_test && String(u.email ?? '').trim());
   const kyc = await queryByIdChunks(
      real.map((u) => u.id),
      (chunk) =>
         optionalOk<AnyRow[]>(
            supabase
               .from('kyc_identities')
               .select('user_id,full_name,first_name,session_created_at')
               .in('user_id', chunk)
               .order('session_created_at', { ascending: false }),
            []
         )
   );
   const kycByUser = new Map<string, AnyRow>();
   for (const row of kyc) if (!kycByUser.has(row.user_id)) kycByUser.set(row.user_id, row);

   return real.map((u) => {
      const k = kycByUser.get(u.id);
      const kycFirst = k?.first_name ? titleCaseName(String(k.first_name)) : '';
      return {
         id: u.id,
         username: u.username ?? null,
         email: String(u.email).trim(),
         role: u.user_role ?? null,
         verified: u.is_didit === 'ACTIVE',
         accountStatus: u.account_status ?? null,
         createdAt: u.created_at ?? null,
         kycName: k?.full_name ? titleCaseName(String(k.full_name)) : null,
         firstName: kycFirst || String(u.display_name ?? '').trim() || 'there'
      };
   });
}

export interface AdminEmailResult {
   userId: string;
   email: string | null;
   name: string;
   status: 'sent' | 'skipped' | 'failed';
   reason?: string;
}

export async function sendAdminEmail(input: {
   recipients: Array<{ userId: string; name?: string }>;
   subject: string;
   message: string;
   dedupeKey?: string;
   // Default true on the server: each copy cc's Emma + George.
   ccTeam?: boolean;
}): Promise<{ sent: number; skipped: number; failed: number; results: AdminEmailResult[] }> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-send-email', {
      body: { action: 'send', ...input }
   });
   if (error) throw new Error((await readFunctionError(error)) || error.message || 'Could not send the email.');
   return data as { sent: number; skipped: number; failed: number; results: AdminEmailResult[] };
}

// ---------------------------------------------------------------------------
// Campaigns — re-engagement messages to ready-made audiences (admin-campaigns edge function).
// Messenger when their 24h window is open, otherwise email (unless unsubscribed) + app push.
// ---------------------------------------------------------------------------

export type CampaignAudience = 'past_idle' | 'fb_not_borrowing';
export type CampaignChannel = 'messenger' | 'email' | 'push';

export interface CampaignPerson {
   userId: string;
   firstName: string;
   displayName: string | null;
   username: string | null;
   email: string | null;
   hasMessenger: boolean;
   messengerOpen: boolean;
   unsubscribed: boolean;
   channels: CampaignChannel[];
   fundedLoans: number;
   lastFundedAt: string | null;
   lastRepaidAt: string | null;
   lastContactedAt: string | null;
}

export interface CampaignSendResult {
   campaignId: string;
   reached: number;
   messenger: number;
   email: number;
   push: number;
   failed: number;
   outcomes: Array<{ userId: string; channel: CampaignChannel | null; status: 'sent' | 'failed' | 'skipped'; detail?: string }>;
}

export interface CampaignSummary {
   id: string;
   name: string;
   audience: CampaignAudience;
   audience_params: { idleDays?: number } | null;
   subject: string;
   created_at: string;
   reached: number;
   messenger: number;
   email: number;
   push: number;
   failed: number;
}

export interface CampaignRecipient {
   user_id: string;
   channel: CampaignChannel;
   status: 'pending' | 'sent' | 'failed' | 'skipped';
   detail: string | null;
   created_at: string;
   users: { username: string | null; email: string | null; display_name: string | null } | null;
}

async function invokeCampaigns<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-campaigns', { body });
   if (error) throw new Error((await readFunctionError(error)) || error.message || fallback);
   return data as T;
}

export const getCampaignAudience = (audience: CampaignAudience, idleDays: number) =>
   invokeCampaigns<{ people: CampaignPerson[] }>({ action: 'audience', audience, idleDays }, 'Could not load the audience.');

export const sendCampaign = (input: {
   campaignId: string;
   name: string;
   audience: CampaignAudience;
   idleDays: number;
   subject: string;
   message: string;
   userIds: string[];
}) => invokeCampaigns<CampaignSendResult>({ action: 'send', ...input }, 'Could not send the campaign.');

export const listCampaigns = () => invokeCampaigns<{ campaigns: CampaignSummary[] }>({ action: 'history' }, 'Could not load campaigns.');

export const listCampaignRecipients = (campaignId: string) =>
   invokeCampaigns<{ sends: CampaignRecipient[] }>({ action: 'recipients', campaignId }, 'Could not load recipients.');

// Automatic journeys (campaign-automations runs them daily; admin-campaigns shows and edits them).
export interface AutomationStep {
   step: number;
   delay_days: number;
   subject: string;
   message: string;
}

export interface AutomationPersonDue {
   userId: string;
   name: string;
   step: number;
   daysSinceRepaid: number;
}

export interface Automation {
   id: string;
   name: string;
   enabled: boolean;
   updated_at: string;
   stepWindowDays: number;
   capDays: number;
   steps: AutomationStep[];
   dueToday: AutomationPersonDue[];
   waitingForLimit: AutomationPersonDue[];
   recentSends: Array<{
      user_id: string;
      step: number;
      channel: CampaignChannel;
      status: 'pending' | 'sent' | 'failed' | 'skipped';
      detail: string | null;
      created_at: string;
      users: { username: string | null; email: string | null; display_name: string | null } | null;
   }>;
}

export const listAutomations = () =>
   invokeCampaigns<{ automations: Automation[] }>({ action: 'automations' }, 'Could not load automations.');

export const saveAutomation = (input: {
   id: string;
   enabled?: boolean;
   steps?: Array<{ step: number; delayDays: number; subject: string; message: string }>;
}) => invokeCampaigns<{ automations: Automation[] }>({ action: 'save_automation', ...input }, 'Could not save the automation.');

// ---------------------------------------------------------------------------
// Calendar — the team's Cal.com availability and bookings (admin-calendar edge function).
// ---------------------------------------------------------------------------

export interface AdminCalendarBooking {
   uid: string;
   title: string;
   start: string;
   end: string;
   status: string;
   location: string | null;
   eventSlug: string | null;
   attendees: Array<{ name: string; email: string; timeZone: string | null }>;
}

export interface AdminCalendarHost {
   id: string;
   schedules: CalSchedule[];
   bookings: AdminCalendarBooking[];
   error?: string;
}

async function invokeAdminCalendar<T>(body: Record<string, unknown>): Promise<T> {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-calendar', { body });
   if (error) {
      const ctx = (error as { context?: Response }).context;
      const payload = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
      throw new Error((payload as { error?: string } | null)?.error ?? error.message ?? 'Calendar request failed.');
   }
   const result = data as T & { error?: string };
   if (result?.error) throw new Error(result.error);
   return result;
}

export async function getAdminCalendar(from: Date, to: Date): Promise<AdminCalendarHost[]> {
   const result = await invokeAdminCalendar<{ hosts: AdminCalendarHost[] }>({
      action: 'overview',
      from: from.toISOString(),
      to: to.toISOString()
   });
   return result.hosts ?? [];
}

export async function updateAdminCalendarSchedule(input: {
   host: string;
   scheduleId: number;
   timeZone: string;
   availability: CalAvailability[];
   overrides: CalOverride[];
}): Promise<CalSchedule | null> {
   const result = await invokeAdminCalendar<{ schedule: CalSchedule | null }>({ action: 'update_schedule', ...input });
   return result.schedule;
}

// ---- Call approvals (admin-call-approvals edge function) ------------------------------------------

export interface AdminCallApprovalRow {
   userId: string;
   name: string;
   username: string | null;
   /** Their Facebook name (users.facebook_name, from Messenger). */
   facebookName?: string | null;
   loanAccessStatus: string | null;
   callStartsAt: string | null;
   host: string | null;
   joinUrl: string | null;
   attendance: string | null;
   /** When the "add Emma + join the group" message went out for this call (null = not yet). */
   fbStepsSentAt?: string | null;
   outcome: 'attended' | 'no_show' | null;
   outcomeAt: string | null;
   request: { id: string; kind: string; reason: string | null; createdAt: string } | null;
}

export type AdminCallDecision =
   | { userId: string; decision: 'attended' | 'no_show' }
   | { requestId: string; decision: 'approved' | 'rejected' };

// The list is shown in up to three places at once (Calls tab, the "waiting" card on Requests, the tab
// badge), and each reloads on the same live change. One request serves them all: callers share the
// request in flight and reuse a result younger than `maxAgeMs`. Any decision clears it.
let callApprovalsCache: { at: number; rows: Promise<AdminCallApprovalRow[]> } | null = null;

async function invokeAdminCallApprovals<T>(body: Record<string, unknown>): Promise<T> {
   if (!['list', 'faces', 'brief', 'followups', 'risk_checks', 'ask_papers_draft'].includes(String(body.action))) callApprovalsCache = null;
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('admin-call-approvals', { body });
   if (error) {
      const ctx = (error as { context?: Response }).context;
      const payload = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
      throw new Error((payload as { error?: string } | null)?.error ?? error.message ?? 'Call approvals request failed.');
   }
   const result = data as T & { error?: string };
   if (result?.error) throw new Error(result.error);
   return result;
}

/** One of the risk check's 12 checks (supabase/functions/_shared/riskVerdict.ts). */
export interface AdminRiskCheck {
   key: string;
   title: string;
   status: 'ok' | 'watch' | 'stop' | 'none';
   lines: string[];
}
export interface AdminRiskChecks {
   checks: AdminRiskCheck[];
   rule_verdict: 'go' | 'careful' | 'stop' | null;
   /** The last verdict posted to the team (call post, request card or Fund window). */
   last: {
      stage: 'pre_call' | 'pre_fund' | 'manual';
      /** The request it was made for. Missing on an older server. */
      loan_id?: string | null;
      verdict: 'go' | 'careful' | 'stop';
      rule_verdict: string;
      ai: { summary?: string; worries?: string[]; ask_on_call?: string[]; error?: string } | null;
      created_at: string;
   } | null;
}

/** The risk check's rules run live for one person (no AI, nothing saved): the truth funnel's layers. */
export async function getRiskChecks(userId: string): Promise<AdminRiskChecks> {
   return invokeAdminCallApprovals<AdminRiskChecks>({ action: 'risk_checks', userId });
}

export async function getAdminCallApprovals({ maxAgeMs = 2000 }: { maxAgeMs?: number } = {}): Promise<AdminCallApprovalRow[]> {
   const cached = callApprovalsCache;
   if (cached && Date.now() - cached.at < maxAgeMs) return cached.rows;
   const rows = invokeAdminCallApprovals<{ rows: AdminCallApprovalRow[] }>({ action: 'list' }).then((result) => result.rows ?? []);
   const entry = { at: Date.now(), rows };
   callApprovalsCache = entry;
   // A failed load is not reused.
   rows.catch(() => {
      if (callApprovalsCache === entry) callApprovalsCache = null;
   });
   return rows;
}

/** What a borrower looks like: sign-in profile picture, pre-screening intro video, photos they took. */
export interface AdminCallFace {
   avatar: string | null;
   clip: string | null;
   photos: { label: string; url: string }[];
   /** Proof of income they sent (payslips, statements); image=false for PDFs and other files. */
   proof?: { label: string; url: string; image: boolean }[];
}

// Storage links are signed for an hour; keep each person's for 25 min so pictures don't reload on
// every list refresh, and only ask the server for people we don't have yet. Screens ask again every
// 26 min (CallFaces), so a link on screen is never older than about 51 min.
const FACE_TTL_MS = 25 * 60_000;
const callFaceCache = new Map<string, { at: number; face: AdminCallFace }>();

export async function getAdminCallFaces(userIds: string[]): Promise<Record<string, AdminCallFace>> {
   const now = Date.now();
   const out: Record<string, AdminCallFace> = {};
   const missing: string[] = [];
   for (const id of new Set(userIds)) {
      const hit = callFaceCache.get(id);
      if (hit && now - hit.at < FACE_TTL_MS) out[id] = hit.face;
      else missing.push(id);
   }
   for (let i = 0; i < missing.length; i += 40) {
      const { faces } = await invokeAdminCallApprovals<{ faces: Record<string, AdminCallFace> }>({
         action: 'faces',
         userIds: missing.slice(i, i + 40)
      });
      for (const [id, face] of Object.entries(faces ?? {})) {
         callFaceCache.set(id, { at: now, face });
         out[id] = face;
      }
   }
   return out;
}

/** The AI's read-back for the host: what the borrower told us, as sentences to confirm on the call. */
export interface AdminCallBrief {
   headline: string;
   say_back: string[];
   ask: string[];
   watch: string[];
}

// 'peek' returns the saved brief or null without writing one; 'refresh' writes a new one.
export async function getAdminCallBrief(
   userId: string,
   mode: 'make' | 'peek' | 'refresh' = 'make'
): Promise<{ brief: AdminCallBrief; createdAt: string } | null> {
   const result = await invokeAdminCallApprovals<{ brief: AdminCallBrief | null; createdAt?: string }>({
      action: 'brief',
      userId,
      ...(mode === 'peek' ? { peek: true } : mode === 'refresh' ? { refresh: true } : {})
   });
   return result.brief ? { brief: result.brief, createdAt: result.createdAt ?? '' } : null;
}

export async function decideAdminCall(input: AdminCallDecision): Promise<{ ok: boolean; summary: string }> {
   return invokeAdminCallApprovals<{ ok: boolean; summary: string }>({ action: 'decide', ...input });
}

// Move a borrower's credit limit one ladder step up or down (fix a mistake / an early repay level-up).
export async function shiftAdminCreditLevel(
   userId: string,
   direction: 'up' | 'down'
): Promise<{ ok: boolean; summary: string; cs?: number | null }> {
   return invokeAdminCallApprovals<{ ok: boolean; summary: string; cs?: number | null }>({ action: 'credit_level', userId, direction });
}

// Approve from the Directory, with or without a call (decides a pending request if there is one).
export async function approveAdminUser(userId: string): Promise<{ ok: boolean; summary: string }> {
   return invokeAdminCallApprovals<{ ok: boolean; summary: string }>({ action: 'approve_user', userId });
}

// Reject from the call sheet ("Lend to them?" = 1): same as Telegram's Reject — their request is
// closed, they get the rejected message, and any booked call is cancelled.
export async function rejectAdminUser(userId: string): Promise<{ ok: boolean; summary: string }> {
   return invokeAdminCallApprovals<{ ok: boolean; summary: string }>({ action: 'reject_user', userId });
}

/** Reject from "Started, not sent": the kind "we can't offer you another loan" message, and no new requests. */
export async function turnDownRequest(userId: string): Promise<{ ok: boolean; summary: string; owing?: boolean }> {
   return invokeAdminCallApprovals<{ ok: boolean; summary: string; owing?: boolean }>({ action: 'turn_down_request', userId });
}

// Re-run the AI form check on the borrower's latest call transcript (after the host edits the sheet).
export async function recheckAdminCallForm(userId: string): Promise<FormCheck> {
   const result = await invokeAdminCallApprovals<{ ok: boolean; check: FormCheck }>({ action: 'check_form', userId });
   return result.check;
}

// Call sheet Done: what to ask them for next. Only Emma's fixed menu (bank statement always; whole-month
// payslips, GScore, the bill when needed) plus the host's own "ask:" lines — the AI never writes questions.
export type CallFollowupSuggestion = {
   item: ProofItem;
   ask: boolean;
   why: string;
   from: 'always' | 'ai' | 'guess' | 'host' | 'skipped';
};
export async function getCallFollowups(
   userId: string,
   notes: string,
   redFlags: string
): Promise<{ suggestions: CallFollowupSuggestion[]; unknownSkips: string[]; ai: boolean }> {
   return invokeAdminCallApprovals({ action: 'followups', userId, notes, redFlags });
}

// Send the "add Emma + join the group" message now (Messenger, else Telegram). Throws with a plain
// reason when it can't reach the borrower.
export async function sendAdminCallFacebookSteps(userId: string): Promise<{ channel: 'messenger' | 'telegram'; sentAt: string }> {
   return invokeAdminCallApprovals<{ ok: boolean; channel: 'messenger' | 'telegram'; sentAt: string }>({ action: 'send_fb_steps', userId });
}

// Proof of income sent from /documents. The AI read + checks run in kyc-cross-check
// (_shared/incomeDocs.ts); this lists the results, opens the files and approves / declines a send.
export interface AdminIncomeDocFlag {
   code: string;
   severity: 'red' | 'orange' | 'info';
   detail: string;
}

export interface AdminIncomeDocRow {
   date: string;
   description: string;
   amount: number;
   balance: number | null;
   page: number;
   source_text: string;
}

export interface AdminIncomeDocument {
   id: string;
   files: Array<{ path: string; name?: string; mime?: string; size?: number }>;
   note: string | null;
   status: 'pending' | 'processing' | 'done' | 'failed' | 'skipped';
   doc_type: string | null;
   risk: 'green' | 'orange' | 'red' | null;
   score: number | null;
   memo: string | null;
   ai_note: string | null;
   /** The AI's 0–100 chance they repay this loan on time, and its 1–2 reasons. */
   repay_chance?: number | null;
   repay_reasons?: string[] | null;
   flags: AdminIncomeDocFlag[];
   extracted: {
      institution?: string | null;
      currency?: string | null;
      transactions?: AdminIncomeDocRow[];
      /** Other bank or wallet accounts in the same send, each read on its own (docAccounts.ts). */
      accounts?: Array<{ institution?: string | null; currency?: string | null; transactions?: AdminIncomeDocRow[] }>;
   } | null;
   error: string | null;
   created_at: string;
   decision: 'approved' | 'declined' | null;
   decision_reason: string | null;
   decided_at: string | null;
   decided_by: string | null;
   notified_at: string | null;
   requested_amount: number | null;
   tier: { min: number; months: number; fresh: boolean; autoApprove: boolean; maxShare: number | null; liveCall: boolean } | null;
   verdict: 'resend' | 'needs_review' | 'looks_good' | null;
   resend_reason: string | null;
   checks: Array<{ key: string; label: string; status: 'pass' | 'warn' | 'fail' | 'skip'; notes: string[] }> | null;
   // What the server worked out on the paper itself, such as the loans a payslip takes (kyc-cross-check).
   doc_checks: Record<string, unknown> | null;
   // The AI's questions as the borrower saw them, and their answers (page or Messenger).
   questions: Array<{ id: string; team: string; en: string; local: string | null; kind: 'text' | 'file' }> | null;
   answers: Array<{ id: string; a: string; at: string; via: 'page' | 'messenger' }> | null;
   messenger_confirmed_at: string | null;
   /** The loan that was open when it was read (null when they had none), and the files' hashes (same picture = same hash). */
   loan_id?: string | null;
   file_hashes?: string[] | null;
   user: {
      id: string;
      username: string | null;
      display_name: string | null;
      monthly_income: string | null;
      loan_access_status?: string | null;
   } | null;
}

const INCOME_DOC_SELECT =
   'id, files, note, status, doc_type, risk, score, memo, ai_note, repay_chance, repay_reasons, flags, extracted, error, created_at, decision, decision_reason, decided_at, decided_by, notified_at, verdict, resend_reason, checks, doc_checks, requested_amount, tier, questions, answers, messenger_confirmed_at, loan_id, file_hashes, user:users!income_documents_user_id_fkey(id, username, display_name, monthly_income, loan_access_status)';

export async function listIncomeDocuments(): Promise<AdminIncomeDocument[]> {
   const supabase = getSupabaseBrowserClient();
   const data = await requireOk(
      supabase.from('income_documents').select(INCOME_DOC_SELECT).order('created_at', { ascending: false }).limit(100)
   );
   return (data ?? []) as unknown as AdminIncomeDocument[];
}

/** Approve or decline a send; the database then tells the borrower (push, Messenger, Telegram). */
/** Every proof-of-income send from one borrower (page or Messenger), newest first: call sheet + account. */
export async function listIncomeDocumentsForUser(userId: string): Promise<AdminIncomeDocument[]> {
   const { data, error } = await getSupabaseBrowserClient()
      .from('income_documents')
      .select(INCOME_DOC_SELECT)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);
   if (error) throw error;
   return (data ?? []) as unknown as AdminIncomeDocument[];
}

/**
 * What these people sent back since `since` (ISO): asked-for proof links sent back, and proof of income from the
 * page or Messenger. One small read each, for the calls list "📥 new" badge.
 */
export async function listSentBackSince(userIds: string[], since: string): Promise<Array<{ userId: string; at: string }>> {
   if (!userIds.length) return [];
   const supabase = getSupabaseBrowserClient();
   const [links, docs] = await Promise.all([
      requireOk(
         supabase.from('proof_requests').select('user_id, submitted_at').in('user_id', userIds).gte('submitted_at', since).limit(500)
      ),
      requireOk(supabase.from('income_documents').select('user_id, created_at').in('user_id', userIds).gte('created_at', since).limit(500))
   ]);
   return [
      ...((links ?? []) as Array<{ user_id: string; submitted_at: string }>).map((r) => ({ userId: r.user_id, at: r.submitted_at })),
      ...((docs ?? []) as Array<{ user_id: string; created_at: string }>).map((r) => ({ userId: r.user_id, at: r.created_at }))
   ];
}

export async function decideIncomeDocument(id: string, decision: 'approved' | 'declined', reason: string | null): Promise<void> {
   await requireOk(getSupabaseBrowserClient().rpc('decide_income_document', { p_id: id, p_decision: decision, p_reason: reason }));
}

/** A 10-minute link to one uploaded file (private bucket; admins can read it). */
export async function incomeDocumentUrl(storagePath: string): Promise<string> {
   // A history sent at sign-up lives with the pre-screening files (a 32-hex folder), not with the income documents.
   const bucket = /^[0-9a-f]{32}\//.test(storagePath) ? 'pre-screenings' : 'income-docs';
   const { data, error } = await getSupabaseBrowserClient()
      .storage.from(bucket)
      .createSignedUrl(await openPdfCopy(bucket, storagePath), 600);
   if (error || !data?.signedUrl) throw error ?? new Error('No link');
   return data.signedUrl;
}

// Loan requests a borrower started but never sent (public.loan_request_drafts, 2026-11-15): what they
// typed and the screen they stopped on, mirrored from the request board. A new loan marks a row sent
// in the database; rows from someone with a loan created since are dropped here too, as a backstop.
export interface AdminLoanRequestDraft {
   user_id: string;
   amount: number | null;
   repay: number | null;
   reason: string | null;
   due_date: string | null;
   stopped_at: string | null;
   started_at: string;
   updated_at: string;
   user: { id: string; username: string | null; display_name: string | null } | null;
}

export async function listUnsentLoanRequestDrafts(days = 7, userId?: string): Promise<AdminLoanRequestDraft[]> {
   const supabase = getSupabaseBrowserClient();
   const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
   let query = supabase
      .from('loan_request_drafts')
      .select(
         'user_id, amount, repay, reason, due_date, stopped_at, started_at, updated_at, user:users!loan_request_drafts_user_id_fkey(id, username, display_name)'
      )
      .is('sent_at', null)
      .gte('updated_at', since);
   if (userId) query = query.eq('user_id', userId);
   const drafts = ((await requireOk(query.order('updated_at', { ascending: false }).limit(200))) ??
      []) as unknown as AdminLoanRequestDraft[];
   if (!drafts.length) return drafts;
   const loans = ((await requireOk(
      supabase
         .from('loans')
         .select('borrower_user_id, created_at')
         .in(
            'borrower_user_id',
            drafts.map((d) => d.user_id)
         )
         .gte('created_at', since)
   )) ?? []) as Array<{ borrower_user_id: string; created_at: string }>;
   return drafts.filter(
      (d) => !loans.some((l) => l.borrower_user_id === d.user_id && new Date(l.created_at).getTime() >= new Date(d.updated_at).getTime())
   );
}

/** Why each person has not sent (or what happened to what they sent): public.admin_unsent_why. user id → facts. */
export async function adminUnsentWhy(userIds: string[]): Promise<Record<string, UnsentWhy>> {
   if (!userIds.length) return {};
   const [data, checks] = await Promise.all([
      requireOk(getSupabaseBrowserClient().rpc('admin_unsent_why' as never, { p_users: userIds } as never)),
      adminPaperChecks(userIds)
   ]);
   const rows = ((data as Record<string, UnsentWhy> | null) ?? {}) as Record<string, UnsentWhy>;
   return Object.fromEntries(Object.entries(rows).map(([id, w]) => [id, withPaperChecks(w, id, checks)]));
}

/**
 * What the paper checks found on each person's papers, and what nobody checked (public.admin_paper_checks). An extra: the
 * page works without it, but a read that failed is said on every card (`failed`), never shown as "nothing found".
 */
export async function adminPaperChecks(userIds: string[]): Promise<PaperChecksLoad> {
   try {
      const data = (await requireOk(
         getSupabaseBrowserClient().rpc('admin_paper_checks' as never, { p_users: userIds } as never)
      )) as Partial<PaperChecksLoad> | null;
      return { people: data?.people ?? {}, not_checked: data?.not_checked ?? {}, at: data?.at ?? null };
   } catch (err) {
      console.warn('paper checks not loaded', err);
      return { people: {}, not_checked: {}, failed: true };
   }
}

/** Approve from "Started, not sent": the team's papers pass (public.papers_pass_set, one loan, 7 days). A request parked
 * for papers goes on the board at once; an unsent one may be sent without more papers. The borrower is not told. */
export async function giveRequestPass(userId: string, reason: string, seenAt?: string | null): Promise<void> {
   await adminRequestApprove(userId, reason, seenAt);
}

/** Every request in motion, one row per person (public.admin_request_pipeline). */
export async function listRequestPipeline(days = 7): Promise<PipelineFacts[]> {
   const data = await requireOk(getSupabaseBrowserClient().rpc('admin_request_pipeline' as never, { p_days: days } as never));
   const rows = ((data as PipelineFacts[] | null) ?? []) as PipelineFacts[];
   if (!rows.length) return rows;
   const checks = await adminPaperChecks(rows.map((r) => r.user_id));
   return rows.map((r) => withPaperChecks(r, r.user_id, checks));
}

export type RequestApproveResult = {
   ok: boolean;
   pass_given: boolean;
   links_ok: number;
   request: { id: string; hold: string | null } | null;
};
/** Approve (public.admin_request_approve): the papers pass when a paper is still not done, "Looks good" on every team
 * link still waiting, then the hold is checked again. A parked request goes on the board unless something else holds it.
 * `seenAt` = when the warnings on the screen were read (PaperWarnings.tsx): the approval settles only what came before. */
export async function adminRequestApprove(userId: string, reason: string, seenAt?: string | null): Promise<RequestApproveResult> {
   const data = await requireOk(
      getSupabaseBrowserClient().rpc(
         'admin_request_approve' as never,
         { p_user: userId, p_reason: reason, ...(seenAt ? { p_seen_at: seenAt } : {}) } as never
      )
   );
   return data as RequestApproveResult;
}

// Proof requests: after a call, ask a new applicant to back up what they said with one link
// (moodeng.app/proof/<token>). No automatic checks — the team reads the answers and files here.
export interface AdminProofRequest {
   id: string;
   token: string;
   items: ProofItem[];
   message: string | null;
   status: 'open' | 'submitted' | 'reviewed';
   answers: ProofAnswers;
   files: Array<{ item: string; path: string; name?: string; mime?: string; size?: number }>;
   created_by: string | null;
   created_at: string;
   expires_at: string;
   sent_at: string | null;
   sent_via: string[] | null;
   opened_at: string | null;
   submitted_at: string | null;
   submit_count: number;
   review: 'ok' | 'ask_again' | null;
   review_note: string | null;
   reviewed_at: string | null;
   reviewed_by: string | null;
   /** Call follow-ups only: the AI's read of what they sent (never a decision). */
   ai_read?: {
      lines: string[];
      worry: 'none' | 'some' | 'serious';
      at?: string;
      /** The backup AI's name when it wrote this read; not set = Gemini. */
      by?: string;
      /** The sums and the payday match, worked out by code (edge proofChecks.ts), not by the AI. */
      checks?: Array<{ tone: 'good' | 'warn' | 'note'; text: string; ask?: string }>;
   } | null;
   /** Betting found in the files (edge proofBets.ts); read it with _shared/betFind.ts. */
   bet_find?: unknown;
   /** The AI's questions about what they sent, and their answers (edge proofQuestions.ts). `past` = earlier sends. */
   ai_ask?: (ProofAskRound & { past?: ProofAskRound[] }) | null;
   /** Links of the papers rule: every paper checked. `file` (income-docs) = sent on the loan form, our AI could not read it. */
   papers?: Array<{ id: string; label?: string; file?: string | null }> | null;
   user: { id: string; username: string | null; display_name: string | null } | null;
}

export type ProofAskRound = {
   list?: Array<{ id: string; en: string; team?: string }>;
   answers?: Array<{ id: string; a?: string; files?: number }>;
   done_at?: string;
};

const PROOF_REQUEST_SELECT =
   'id, token, items, message, status, answers, files, created_by, created_at, expires_at, sent_at, sent_via, opened_at, submitted_at, submit_count, review, review_note, reviewed_at, reviewed_by, ai_read, bet_find, ai_ask, papers, user:users!proof_requests_user_id_fkey(id, username, display_name)';

export async function listProofRequests(userId?: string): Promise<AdminProofRequest[]> {
   let query = getSupabaseBrowserClient()
      .from('proof_requests')
      .select(PROOF_REQUEST_SELECT)
      .order('created_at', { ascending: false })
      .limit(150);
   if (userId) query = query.eq('user_id', userId);
   return ((await requireOk(query)) ?? []) as unknown as AdminProofRequest[];
}

/** Loan requests kept off the board until the info comes in (on_hold_reason 'awaiting_proof'): borrower id → amount. */
export async function listParkedForInfo(): Promise<Record<string, number>> {
   const rows = (await requireOk(
      getSupabaseBrowserClient()
         .from('loans')
         .select('borrower_user_id, loan_amount')
         .eq('loan_status', 'Requested')
         .eq('on_hold_reason', 'awaiting_proof')
         .limit(200)
   )) as Array<{ borrower_user_id: string | null; loan_amount: number | string }> | null;
   return Object.fromEntries((rows ?? []).map((l) => [l.borrower_user_id ?? '', Number(l.loan_amount)]));
}

/** Their newest link that still works (open, not expired), so the admin can copy it again instead of making a new one. */
export async function latestOpenProofLink(userId: string): Promise<OpenProofLink | null> {
   const rows = await requireOk(
      getSupabaseBrowserClient()
         .from('proof_requests')
         .select('id, token, created_at, sent_at, sent_via, opened_at, expires_at')
         .eq('user_id', userId)
         .eq('status', 'open')
         .gt('expires_at', new Date().toISOString())
         .order('created_at', { ascending: false })
         .limit(1)
   );
   return ((rows ?? []) as OpenProofLink[])[0] ?? null;
}

/** Make the link; with send = true it also goes to them on push / Messenger / Telegram right away. */
export async function createProofRequest(input: {
   userId: string;
   items: ProofItem[];
   message: string | null;
   send: boolean;
}): Promise<{ id: string; token: string }> {
   const data = await requireOk(
      getSupabaseBrowserClient().rpc('create_proof_request', {
         p_user_id: input.userId,
         p_items: input.items,
         p_message: input.message,
         p_send: input.send
      })
   );
   return data as { id: string; token: string };
}

export type AskDraft = {
   /** false = the AI did not answer: plain words, and nothing said about their files. */
   ai: boolean;
   message: string;
   notes: Array<{ paper: string; kind: 'sent' | 'said'; file?: number; words: string }>;
};
/** DeepSeek's draft for "Ask for what's missing": a note for them, and files that may already be the paper. Sends nothing. */
export const draftAskPapers = (facts: unknown): Promise<AskDraft> => invokeAdminCallApprovals({ action: 'ask_papers_draft', facts });

/** Ask for the ticked papers on one link, and tell them. The server checks again what is really missing. */
export async function askForPapers(
   userId: string,
   papers: string[],
   message: string
): Promise<{ asked: string; remove_at: string | null }> {
   const data = await requireOk(
      getSupabaseBrowserClient().rpc(
         'admin_ask_papers' as never,
         { p_user: userId, p_papers: papers, p_message: message.trim() || null } as never
      )
   );
   return data as { asked: string; remove_at: string | null };
}

export async function resendProofRequest(id: string): Promise<void> {
   await requireOk(getSupabaseBrowserClient().rpc('send_proof_request', { p_id: id }));
}

/** "Looks good" closes it; "Ask again" opens the link again with what's missing and tells them. */
export async function reviewProofRequest(id: string, review: 'ok' | 'ask_again', note: string | null): Promise<void> {
   await requireOk(getSupabaseBrowserClient().rpc('review_proof_request', { p_id: id, p_review: review, p_note: note }));
}

export async function proofFileUrl(storagePath: string): Promise<string> {
   const { data, error } = await getSupabaseBrowserClient()
      .storage.from('proof-requests')
      .createSignedUrl(await openPdfCopy('proof-requests', storagePath), 600);
   if (error || !data?.signedUrl) throw error ?? new Error('No link');
   return data.signedUrl;
}

// ---------------------------------------------------------------------------
// Audience — who our users are, in groups (Admin → Growth → Audience; SQL admin_audience_summary).
// ---------------------------------------------------------------------------

export interface AudienceRow {
   key: string;
   parent: string | null;
   users: number;
   borrowers: number;
   repaid: number;
   late: number;
   new30d: number;
   idChecked: number;
}

export interface AudienceSummary {
   generatedAt: string;
   totals: {
      users: number;
      idChecked: number;
      withPlace: number;
      withAge: number;
      withIpCity: number;
      borrowers: number;
      repaid: number;
      late: number;
      new30d: number;
   };
   groups: Partial<
      Record<'country' | 'region' | 'province' | 'ipCity' | 'age' | 'gender' | 'ageGender' | 'work' | 'income', AudienceRow[]>
   >;
}

export async function getAudienceSummary(): Promise<AudienceSummary | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('admin_audience_summary');
   if (error) throw error;
   return (data as AudienceSummary | null) ?? null;
}

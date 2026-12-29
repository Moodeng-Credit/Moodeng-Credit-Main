import { type AdminStatus, deriveAccessRequestStatus, deriveLoanStatus, isClosedOldLoan } from '@/app/admin/adminStatus';
import { paperWorries } from '@/app/admin/proof/paperWorries';
import { DEFAULT_LOAN_TIMEZONE, getLoanTimezone, isPastDueDay } from '@/lib/loanDeadline';
import { currentDueDate, parseRepaymentSchedule } from '@/lib/repaymentSchedule';
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

// Read-only history for the admin panel: per-borrower timeline and the "Recent changes" feed.
// Built only from data that already exists (users timestamps, loan_access_requests, loans,
// admin_audit_logs, account_status_audit_logs) — nothing here writes.

export interface AdminHistoryEvent {
   key: string;
   /** '' = it happened, but no date was saved (shown last, "date not saved"). */
   at: string;
   label: string;
   status: AdminStatus | null;
   userId: string | null;
   username: string | null;
   /** Their own name, when we know it. */
   name?: string | null;
   actorId: string | null;
   actorName: string | null;
   detail: string | null;
}

type Row = Record<string, unknown>;

const str = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Who did it, from a "decided by" column. Most hold words ("@host", "cron", "Emma (admin panel)"), not an account
 * id, and one word in the id lookup makes Postgres refuse the whole lookup, so every name on the page was lost.
 */
const actorOf = (by: unknown): Pick<AdminHistoryEvent, 'actorId' | 'actorName'> => {
   const who = str(by);
   if (!who) return { actorId: null, actorName: null };
   if (UUID.test(who)) return { actorId: who, actorName: null };
   return { actorId: null, actorName: who === 'cron' ? 'the system' : who };
};

/** Audit rows the system writes on its own all day (98% of the log): never something a person did. */
const NOISE_TABLE = 'admin_risk_profiles';

const humanize = (action: string) => action.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** The log's own names in plain words. Anything else is shown as it was saved. */
const AUDIT_LABEL: Record<string, string> = {
   account_banned: 'Account banned',
   account_blocked: 'Account blocked',
   admin_email_sent: 'Email sent to them',
   borrower_scammed: 'Marked as scammed by someone',
   credit_level_shift: 'Credit level changed',
   credit_limit_raised_manual: 'Limit raised by hand',
   fund_without_proof: 'Funded without the proof',
   limit_ceiling_set: 'Highest limit set',
   limit_corrected: 'Limit corrected',
   loan_not_counted: 'Loan marked “not counted”',
   loan_request_posted_for_borrower: 'Loan request posted for them',
   'insert admin_account_restrictions': 'Account restricted',
   'insert admin_user_notices': 'Notice shown in their app'
};

const ACCESS_LABEL: Partial<Record<AdminStatus, string>> = {
   approved: 'Approved',
   declined: 'Declined',
   expired: 'Request expired',
   pending_call: 'Asked for access'
};

// Rows → timeline events. Exported for tests; usernames are filled in afterwards.
export function buildUserEvents(user: Row): AdminHistoryEvent[] {
   const userId = str(user.id);
   const out: AdminHistoryEvent[] = [];
   const push = (at: unknown, label: string, status: AdminStatus | null, detail: string | null = null) => {
      const when = str(at);
      if (when)
         out.push({
            key: `user:${userId}:${label}`,
            at: when,
            label,
            status,
            userId,
            username: null,
            actorId: null,
            actorName: null,
            detail
         });
   };
   push(user.created_at, 'Joined', 'new');
   push(user.messenger_verified_at, 'Facebook linked', null);
   push(user.video_call_scheduled_at, 'Call booked', 'call_booked');
   push(
      user.video_call_outcome_at,
      user.video_call_outcome === 'no_show' ? 'Missed the call' : 'Showed up to the call',
      user.video_call_outcome === 'no_show' ? 'declined' : null
   );
   push(user.loan_access_approved_at, 'Approved', 'approved');
   push(user.didit_submitted_at, 'Sent ID to Didit', 'in_review', str(user.didit_id_status));
   return out;
}

export function buildAccessRequestEvents(requests: Row[]): AdminHistoryEvent[] {
   return requests.flatMap((r) => {
      const status = deriveAccessRequestStatus({ status: str(r.status), expires_at: str(r.expires_at) });
      const userId = str(r.user_id);
      const events: AdminHistoryEvent[] = [];
      const created = str(r.created_at);
      if (created)
         events.push({
            key: `lar:${r.id}:created`,
            at: created,
            label: 'Asked for access',
            status: 'pending_call',
            userId,
            username: null,
            actorId: null,
            actorName: null,
            detail: str(r.kind)
         });
      const decided = str(r.decided_at);
      const missed = r.status === 'no_show';
      const released = r.decided_by === 'unconfirmed-slot-released';
      if (decided && (missed || status !== 'pending_call'))
         events.push({
            key: `lar:${r.id}:decided`,
            at: decided,
            label: missed
               ? 'Missed the call'
               : released
                 ? 'Call slot released, never confirmed'
                 : (ACCESS_LABEL[status] ?? humanize(String(r.status))),
            status: missed ? null : status,
            userId,
            username: null,
            ...(released ? { actorId: null, actorName: null } : actorOf(r.decided_by)),
            detail: null
         });
      return events;
   });
}

export function buildLoanEvents(loans: Row[]): AdminHistoryEvent[] {
   return loans.flatMap((l) => {
      const userId = str(l.borrower_user_id);
      const amount = `$${Number(l.loan_amount ?? 0)}`;
      const base = { userId, username: null, actorId: null, actorName: null };
      const events: AdminHistoryEvent[] = [];
      const add = (at: unknown, key: string, label: string, status: AdminStatus, actorId: unknown = null) => {
         const when = str(at);
         if (when) events.push({ ...base, key: `loan:${l.id}:${key}`, at: when, label, status, ...actorOf(actorId), detail: amount });
      };
      add(l.created_at, 'requested', 'Requested a loan', 'requested');
      add(l.funded_at, 'funded', 'Funded', 'funded');
      // A part loan is due part by part: while it is open, the part that matters is the next unpaid one.
      const schedule = parseRepaymentSchedule(l.repayment_schedule);
      const finalDue = str(l.due_date);
      const due = finalDue
         ? currentDueDate({ dueDate: finalDue, repaidAmount: l.repaid_amount as number, repaymentSchedule: schedule })
         : null;
      const repaidAt = str(l.repaid_at);
      const late =
         !!repaidAt &&
         !!finalDue &&
         isPastDueDay(finalDue, getLoanTimezone({ dueTimezone: str(l.due_timezone) }, DEFAULT_LOAN_TIMEZONE), Date.parse(repaidAt));
      add(l.repaid_at, 'repaid', late ? 'Repaid late' : 'Repaid', 'repaid');
      if (isClosedOldLoan(l)) add(l.refunded_at, 'closed', 'Old loan closed, still to repay', 'closed_owing', l.refunded_by);
      else add(l.refunded_at, 'refunded', 'Refunded', 'refunded', l.refunded_by);
      if (!l.repaid_at && deriveLoanStatus({ ...l, due_date: due } as never) === 'overdue')
         add(due, 'overdue', schedule ? 'A part went overdue' : 'Went overdue', 'overdue');
      return events;
   });
}

const auditName = (a: Row) =>
   /^(insert|update|delete)$/.test(String(a.action ?? '')) ? `${a.action} ${a.target_table}` : String(a.action ?? '');
/** The log has one action for setting and clearing these two marks; `after` is empty when it was taken off. */
const MARK_OFF: Record<string, string> = { loan_not_counted: 'Loan counted again', borrower_scammed: 'No longer marked as scammed' };
const auditLabel = (a: Row): string | undefined => (a.after ? undefined : MARK_OFF[String(a.action ?? '')]) ?? AUDIT_LABEL[auditName(a)];

export function buildAuditEvents(adminLogs: Row[], statusLogs: Row[]): AdminHistoryEvent[] {
   const fromAdmin = adminLogs
      .filter((a) => a.target_table !== NOISE_TABLE && a.target_table !== 'admin_integrity_runs')
      .map<AdminHistoryEvent>((a) => ({
         key: `audit:${a.id}`,
         at: String(a.created_at),
         label: auditLabel(a) ?? humanize(String(a.action ?? 'admin action')),
         status: null,
         userId: str(a.target_user_id),
         username: null,
         actorId: str(a.actor_user_id),
         actorName: null,
         // "update" alone says nothing, so it keeps the table; a named action speaks for itself.
         detail:
            AUDIT_LABEL[auditName(a)] || !/^(insert|update|delete)$/.test(String(a.action ?? ''))
               ? null
               : (str(a.target_table)?.replace(/_/g, ' ') ?? null)
      }));
   const fromStatus = statusLogs.map<AdminHistoryEvent>((s) => ({
      key: `status:${s.id}`,
      at: String(s.created_at),
      label: `Account ${String(s.previous_status ?? '?')} → ${String(s.new_status ?? '?')}`,
      status: s.new_status === 'banned' ? 'banned' : s.new_status === 'blocked' ? 'watchlist' : null,
      userId: str(s.target_user_id),
      username: null,
      actorId: str(s.actor_user_id),
      actorName: null,
      detail: str(s.reason)
   }));
   return [...fromAdmin, ...fromStatus];
}

const REJECT_REASON: Record<string, string> = {
   missed_calls: 'missed their calls',
   linked_account: 'linked to another account',
   gambling: 'gambling',
   too_many_reschedules: 'moved the call too many times',
   income_costs: 'income and costs',
   no_papers: 'sent no papers in 7 days',
   sample_paper: 'sent a made-up paper'
};

/**
 * A rejected person whose rejection left no access-request row (turned down at pre-screening, by the linked
 * account rule, blocked, ghosted): half of all rejected people. Uses the best saved date; none = at ''. Pure.
 */
export function buildRejectionEvent(
   user: Row,
   events: AdminHistoryEvent[],
   prescreens: Row[],
   linkedRejectedAt: string | null
): AdminHistoryEvent[] {
   if (user.loan_access_status !== 'rejected') return [];
   const lastApproved = events.filter((e) => e.label === 'Approved').reduce((max, e) => (e.at > max ? e.at : max), '');
   if (events.some((e) => e.label === 'Declined' && e.at > lastApproved)) return [];
   const notFit = prescreens.filter((p) => p.team_decision === 'not_fit' && str(p.team_decided_at));
   const found = [
      ...notFit.map((p) => ({
         at: String(p.team_decided_at),
         why: str(p.team_reason) ?? 'not a fit at pre-screening',
         by: p.team_decided_by
      })),
      { at: linkedRejectedAt, why: 'linked to another account', by: 'the system' },
      { at: str(user.blocked_for_good_at), why: 'blocked for good', by: null },
      { at: str(user.ghosted_at), why: 'ghosted', by: user.ghosted_by }
   ]
      .filter((x): x is { at: string; why: string; by: unknown } => !!x.at && Date.parse(x.at) >= (Date.parse(lastApproved) || 0))
      .sort((a, b) => a.at.localeCompare(b.at))[0];
   const reason = str(user.loan_access_reject_reason);
   return [
      {
         key: `user:${user.id}:rejected`,
         at: found?.at ?? '',
         label: 'Rejected',
         status: 'declined',
         userId: str(user.id),
         username: null,
         ...actorOf(found?.by),
         detail: reason ? (REJECT_REASON[reason] ?? reason.replace(/_/g, ' ')) : (found?.why ?? null)
      }
   ];
}

/** "Approved" and "Missed the call" are saved on the person and on the request: keep the request's (it says who). Pure. */
export function dropDoubles(events: AdminHistoryEvent[]): AdminHistoryEvent[] {
   const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) < 10 * 60_000;
   return events.filter(
      (e) => !(e.key.startsWith('user:') && events.some((o) => o.key.startsWith('lar:') && o.label === e.label && near(o.at, e.at)))
   );
}

export const sortNewestFirst = (events: AdminHistoryEvent[]) => [...events].sort((a, b) => b.at.localeCompare(a.at));

async function attachNames(events: AdminHistoryEvent[]): Promise<AdminHistoryEvent[]> {
   const ids = [...new Set(events.flatMap((e) => [e.userId, e.actorId]).filter((id): id is string => Boolean(id)))];
   if (!ids.length) return events;
   const { data } = await getSupabaseBrowserClient().from('users').select('id,username,display_name').in('id', ids);
   const people = (data ?? []) as Array<{ id: string; username: string | null; display_name: string | null }>;
   const names = new Map(people.map((u) => [u.id, u.username]));
   const real = new Map(people.map((u) => [u.id, u.display_name?.trim() || null]));
   return events.map((e) => ({
      ...e,
      name: e.userId ? (real.get(e.userId) ?? null) : null,
      username: e.userId ? (names.get(e.userId) ?? null) : null,
      actorName: e.actorId && names.get(e.actorId) ? `@${names.get(e.actorId)}` : e.actorName
   }));
}

const INCOME_VERDICT: Record<string, string> = {
   looks_good: 'looks good',
   needs_review: 'needs review',
   resend: 'asked to resend'
};

/** Proof-of-income sends (page or Messenger) and the team's decision on each, with the AI's read. Team only. */
export function buildIncomeDocEvents(docs: Row[]): AdminHistoryEvent[] {
   return docs.flatMap((d) => {
      const userId = str(d.user_id);
      const events: AdminHistoryEvent[] = [];
      const created = str(d.created_at);
      const viaMessenger = typeof d.note === 'string' && d.note.startsWith('Sent on Messenger');
      const parts = [
         viaMessenger ? 'via Messenger' : str(d.note),
         str(d.doc_type)?.replace(/_/g, ' ') ?? null,
         str(d.verdict) ? (INCOME_VERDICT[String(d.verdict)] ?? String(d.verdict)) : null,
         typeof d.score === 'number' ? `${d.score}/100` : null,
         ...(str(d.risk) === 'red' ? paperWorries({ flags: d.flags }).map((w) => w.title) : []),
         str(d.ai_note)
      ].filter(Boolean);
      if (created)
         events.push({
            key: `income:${d.id}:sent`,
            at: created,
            label: 'Sent proof of income',
            status: 'in_review',
            userId,
            username: null,
            actorId: null,
            actorName: null,
            detail: parts.join(' · ') || null
         });
      const decided = str(d.decided_at);
      if (decided && (d.decision === 'approved' || d.decision === 'declined'))
         events.push({
            key: `income:${d.id}:decided`,
            at: decided,
            label: d.decision === 'approved' ? 'Proof of income approved' : 'Proof of income declined',
            status: d.decision === 'approved' ? 'approved' : 'declined',
            userId,
            username: null,
            ...actorOf(d.decided_by),
            detail: str(d.decision_reason)
         });
      return events;
   });
}

/**
 * Everything that happened to one borrower, oldest first. `linkedRejectedAt` = linked_account_alerts.auto_rejected_at,
 * from the page's own data: the browser may not read that table.
 */
export async function getBorrowerHistory(userId: string, linkedRejectedAt: string | null = null): Promise<AdminHistoryEvent[]> {
   if (!isSupabaseBrowserConfigured()) return [];
   const supabase = getSupabaseBrowserClient();
   const [user, requests, loans, adminLogs, statusLogs, incomeDocs, prescreens] = await Promise.all([
      supabase
         .from('users')
         .select(
            'id,created_at,messenger_verified_at,video_call_scheduled_at,video_call_outcome,video_call_outcome_at,loan_access_approved_at,didit_submitted_at,didit_id_status,loan_access_status,loan_access_reject_reason,blocked_for_good_at,ghosted_at,ghosted_by'
         )
         .eq('id', userId)
         .maybeSingle(),
      supabase
         .from('loan_access_requests')
         .select('id,user_id,kind,status,created_at,expires_at,decided_at,decided_by')
         .eq('user_id', userId),
      supabase
         .from('loans')
         .select(
            'id,borrower_user_id,loan_amount,loan_status,repayment_status,due_date,due_timezone,created_at,funded_at,repaid_at,refunded_at,refunded_by,offplatform_settled_at,repaid_amount,repayment_schedule'
         )
         .eq('borrower_user_id', userId),
      supabase
         .from('admin_audit_logs')
         .select('id,actor_user_id,action,target_table,target_user_id,created_at,after:metadata->>after')
         .eq('target_user_id', userId)
         .neq('target_table', NOISE_TABLE)
         .order('created_at', { ascending: false })
         .limit(100),
      supabase.from('account_status_audit_logs').select('*').eq('target_user_id', userId).limit(50),
      supabase
         .from('income_documents')
         .select(
            'id,user_id,created_at,note,doc_type,verdict,score,risk,flags,repay_chance,ai_note,decision,decision_reason,decided_at,decided_by'
         )
         .eq('user_id', userId)
         .limit(50),
      supabase
         .from('pre_screenings')
         .select('team_decision,team_decided_at,team_decided_by,team_reason')
         .eq('user_id', userId)
         .not('team_decision', 'is', null)
   ]);
   const events = dropDoubles([
      ...(user.data ? buildUserEvents(user.data as Row) : []),
      ...buildIncomeDocEvents((incomeDocs.data ?? []) as Row[]),
      ...buildAccessRequestEvents((requests.data ?? []) as Row[]),
      ...buildLoanEvents((loans.data ?? []) as Row[]),
      ...buildAuditEvents((adminLogs.data ?? []) as Row[], (statusLogs.data ?? []) as Row[])
   ]);
   const rejected = user.data ? buildRejectionEvent(user.data as Row, events, (prescreens.data ?? []) as Row[], linkedRejectedAt) : [];
   const named = await attachNames([...events, ...rejected]);
   // Oldest first; a step with no saved date goes last, next to what is true now.
   return [...sortNewestFirst(named.filter((e) => e.at)).reverse(), ...named.filter((e) => !e.at)];
}

/** Latest state changes across the platform, newest first. */
export async function getRecentStateChanges(limit = 20): Promise<AdminHistoryEvent[]> {
   if (!isSupabaseBrowserConfigured()) return [];
   const supabase = getSupabaseBrowserClient();
   const [requests, loans, adminLogs, statusLogs] = await Promise.all([
      supabase
         .from('loan_access_requests')
         .select('id,user_id,kind,status,created_at,expires_at,decided_at,decided_by')
         .order('created_at', { ascending: false })
         .limit(limit),
      supabase
         .from('loans')
         .select(
            'id,borrower_user_id,loan_amount,loan_status,repayment_status,due_date,due_timezone,created_at,funded_at,repaid_at,refunded_at,refunded_by,offplatform_settled_at'
         )
         .eq('is_test', false)
         .order('updated_at', { ascending: false })
         .limit(limit),
      supabase
         .from('admin_audit_logs')
         .select('id,actor_user_id,action,target_table,target_user_id,created_at,after:metadata->>after')
         .neq('target_table', NOISE_TABLE)
         .order('created_at', { ascending: false })
         .limit(limit),
      supabase.from('account_status_audit_logs').select('*').order('created_at', { ascending: false }).limit(limit)
   ]);
   const events = sortNewestFirst([
      ...buildAccessRequestEvents((requests.data ?? []) as Row[]),
      // A loan's "Went overdue" is derived, not a change someone made — keep it out of the feed.
      ...buildLoanEvents((loans.data ?? []) as Row[]).filter((e) => e.status !== 'overdue'),
      ...buildAuditEvents((adminLogs.data ?? []) as Row[], (statusLogs.data ?? []) as Row[])
   ]).slice(0, limit);
   return attachNames(events);
}

/** Look up a username, for "Approved by @x" on realtime highlights. */
export async function getUsername(userId: string): Promise<string | null> {
   // "decided by" is sometimes words, not a user id ("call-cancelled by George"): nothing to look up, and
   // asking the database for a non-uuid id is an error it logs every time.
   if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return null;
   const { data } = await getSupabaseBrowserClient().from('users').select('username').eq('id', userId).maybeSingle();
   return (data as { username?: string | null } | null)?.username ?? null;
}

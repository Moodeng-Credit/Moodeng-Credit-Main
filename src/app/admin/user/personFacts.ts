import type { Dossier, DossierLoan, DossierUser } from '@/app/admin/user/userDossierModel';
import { formatMilestoneDay, type NextMilestone, nextMilestone, parseRepaymentSchedule } from '@/lib/repaymentSchedule';

// Which of the saved answers the person page shows, when the same thing is saved in more than one place. The page
// used to read only one place each time, so it showed blanks, old answers and codes for things we know.
// All pure; display only, nothing here decides anything.

type Kyc = Dossier['kyc'][number];

/** The ID check that holds their ID: newest approved one with a name, else newest with a name, else the newest. */
export function bestKyc<T extends Pick<Kyc, 'session_status' | 'full_name'>>(kyc: T[]): T | null {
   return kyc.find((k) => k.session_status === 'Approved' && k.full_name) ?? kyc.find((k) => k.full_name) ?? kyc[0] ?? null;
}

const same = (s: string) =>
   s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();

/** Two ID checks that read different names or birth dates: worth a person's look. null = they agree. */
export function kycConflict(kyc: Kyc[]): string | null {
   const names = new Map(kyc.filter((k) => k.full_name).map((k) => [same(k.full_name as string), k.full_name as string]));
   const born = new Set(kyc.map((k) => k.date_of_birth?.slice(0, 10)).filter(Boolean));
   if (names.size > 1) return `Their ID checks show different names: ${[...names.values()].join(' / ')}`;
   return born.size > 1 ? `Their ID checks show different birth dates: ${[...born].join(' / ')}` : null;
}

/** Our "verified" mark and the saved ID checks say different things. We do not know which is right. */
export function verifiedConflict(u: Pick<DossierUser, 'is_didit'>, kyc: Kyc[]): string | null {
   if (!kyc.length) return null;
   const approved = kyc.some((k) => k.session_status === 'Approved');
   if (u.is_didit === 'ACTIVE' && !approved) return 'Marked verified, but no saved ID check was approved. Check it in Didit.';
   if (u.is_didit !== 'ACTIVE' && kyc[0].session_status === 'Approved') {
      return 'Marked not verified, but their newest saved ID check was approved. Check it in Didit.';
   }
   return null;
}

const PRESCREEN_PAYDAY: Record<string, string> = {
   d1530: '15th and 30th',
   end: 'End of the month',
   week: 'Every week',
   day: 'Every day',
   changes: 'It changes'
};

const ordinal = (n: number) => {
   if (n >= 31) return 'last day of the month';
   const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
   return `${n}${tail}`;
};

/** Their payday, from the newest kind of answer we have: exact days, then pre-screening, then the sign-up range. */
export function paydayText(d: Pick<Dossier, 'user' | 'prescreens'>): string | null {
   const u = d.user;
   if (u.payday_days?.length) return `${u.payday_days.map(ordinal).join(' and ')} (the day they gave us)`;
   const asked = d.prescreens.find((p) => p.payday)?.payday;
   if (asked) return `${PRESCREEN_PAYDAY[asked] ?? asked} (from pre-screening)`;
   if (!u.payday_type && !u.payday_start) return null;
   const range = u.payday_start
      ? `day ${u.payday_start}${u.payday_end && u.payday_end !== u.payday_start ? ` to ${u.payday_end}` : ''}`
      : null;
   return `${[u.payday_type?.replace(/-/g, ' '), range].filter(Boolean).join(', ')} (from sign-up)`;
}

/** Sign-up, the call sheet, else what they typed at pre-screening. */
export function jobText(d: Pick<Dossier, 'user' | 'prescreens' | 'call_screenings'>): string | null {
   const role = d.call_screenings[0]?.answers?.role;
   const known = [...new Set([d.user.profession, typeof role === 'string' ? role : null].filter(Boolean))].join(' · ');
   if (known) return known;
   const typed = d.prescreens.find((p) => p.job?.trim())?.job?.trim();
   return typed ? `${typed} (from pre-screening)` : null;
}

const money = (n: number, market: string | null) =>
   market?.toLowerCase() === 'id' ? `Rp${Math.round(n).toLocaleString('en-US')}` : `₱${Math.round(n).toLocaleString('en-US')}`;

/** What their payslips add up to. Half a month is never called a month. */
export function payslipText(d: Pick<Dossier, 'user' | 'prescreens'>): string | null {
   const m = d.prescreens.find((p) => p.payslip_month)?.payslip_month;
   if (!m || (m.gross == null && m.net == null)) return null;
   const sums = [
      m.gross != null ? `${money(m.gross, d.user.market)} before deductions` : null,
      m.net != null ? `${money(m.net, d.user.market)} after` : null
   ]
      .filter(Boolean)
      .join(', ');
   if (m.status === 'full') return `${sums}, a month`;
   return m.status === 'part' ? `${sums}, for only part of a month` : `${sums} (how long it covers was not clear)`;
}

/** Who decided: a person's name, or that nobody did (the AI or a rule). */
export function deciderText(by: string | null | undefined): string {
   const who = by?.trim();
   if (!who) return 'team';
   if (/^AI\b/.test(who)) return 'AI';
   if (/^(auto|cron|system)\b/i.test(who)) return 'automatic';
   return who.replace(/\s*\(admin panel\)$/, '');
}

const REJECT_REASON: Record<string, string> = {
   missed_calls: 'missed their calls',
   linked_account: 'linked to another account',
   gambling: 'gambling',
   too_many_reschedules: 'moved the call too many times',
   income_costs: 'income and costs',
   no_papers: 'sent no papers in 7 days',
   sample_paper: 'sent a made-up paper',
   team_request: 'team turned down their loan request'
};
/** "QR_NOT_DETECTED" and "critical_band" as words. */
export const plainCode = (v: string) => (/^[A-Za-z]+(_[A-Za-z]+)+$/.test(v) ? v.replace(/_/g, ' ').toLowerCase() : v);

export const rejectReasonText = (r: string | null | undefined) => (r ? (REJECT_REASON[r] ?? r.replace(/_/g, ' ')) : null);

/** When they were rejected: half of them have no date on the request, but it is saved somewhere else. */
export function rejectedAt(d: Pick<Dossier, 'user' | 'prescreens' | 'access_requests' | 'linked_alert'>): string | null {
   const asked = d.access_requests.find((r) => r.status === 'rejected')?.decided_at;
   const others = [
      d.prescreens.find((p) => p.team_decision === 'not_fit')?.team_decided_at,
      d.linked_alert?.auto_rejected_at,
      d.user.blocked_for_good_at,
      d.user.ghosted_at
   ]
      .filter((x): x is string => Boolean(x))
      .sort();
   return asked ?? others[0] ?? null;
}

/**
 * 80 accounts got one and the same "approved" moment when approvals were added (2026-09-24). Several of them had a
 * loan before it, so it is not the day they were approved.
 */
export const approvedByBackfill = (at: string | null | undefined) => Boolean(at?.startsWith('2026-09-24T17:07:08'));

/** A part loan's next unpaid part; null for a one-payment loan or when all parts are paid. */
export function nextPart(loan: Pick<DossierLoan, 'schedule' | 'repaid'>): NextMilestone | null {
   const parts = parseRepaymentSchedule(loan.schedule);
   return parts ? nextMilestone(parts, Number(loan.repaid ?? 0)) : null;
}

const dollars = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: n % 1 ? 2 : 0 })}`;

/** "Part 2 of 6: $20 due Dec 11". */
export function nextPartText(loan: Pick<DossierLoan, 'schedule' | 'repaid'>): string | null {
   const p = nextPart(loan);
   return p ? `Part ${p.index + 1} of ${p.count}: ${dollars(p.amountLeft)} due ${formatMilestoneDay(p.due)}` : null;
}

/** Minutes really spent on the call: from the later of the start time and joining, never the wait before it. */
export function callMinutes(u: Pick<DossierUser, 'video_call_starts_at' | 'video_call_joined_at' | 'video_call_left_at'>): number | null {
   if (!u.video_call_joined_at || !u.video_call_left_at) return null;
   const from = Math.max(Date.parse(u.video_call_joined_at), u.video_call_starts_at ? Date.parse(u.video_call_starts_at) : 0);
   const minutes = Math.round((Date.parse(u.video_call_left_at) - from) / 60_000);
   return Number.isFinite(minutes) ? Math.max(0, minutes) : null;
}

export type SummaryGroup = 'ai' | 'screen' | 'calls' | 'alerts' | 'other';

/** Which tab a team Telegram post belongs under, from its first line. Alerts first: they mention calls and proof too. */
export function teamPostGroup(title: string): SummaryGroup {
   if (
      /same person|already has an account|share details|shared? (a )?(device|wallet|phone)|tried to connect messenger|blocked automatically|\balert\b|\brisk\b|linked|\bflag/i.test(
         title
      )
   )
      return 'alerts';
   if (/didit|id check|identity/i.test(title)) return 'other';
   if (/book[- ]your[- ]call|slot|may not show/i.test(title)) return 'calls';
   if (/pre-?screen|good fit|proof|income|payslip|document|statement/i.test(title)) return 'screen';
   if (/\bcalls?\b|showed up|no-?show|booked|can borrow|approved|rejected/i.test(title)) return 'calls';
   return 'other';
}

interface LinkedRow {
   user_id?: string;
   username?: string;
   via?: string[];
   why?: string;
   status?: string;
   bad?: boolean;
   late?: number;
   overdue?: number;
   funded?: number;
   on_time?: number;
}

/** The linked-accounts alert as people with a reason, instead of raw saved data (or the word "null"). */
export function linkedPeople(raw: unknown): Array<{ id: string; name: string; text: string }> {
   if (!Array.isArray(raw)) return [];
   return (raw as LinkedRow[])
      .filter((r) => r && typeof r === 'object' && r.user_id)
      .map((r) => ({
         id: r.user_id as string,
         name: `@${r.username ?? (r.user_id as string).slice(0, 8)}`,
         text: [
            r.via?.length ? r.via.join(', ') : null,
            r.status === 'none' ? 'not approved' : r.status,
            r.funded ? `${r.funded} loan${r.funded === 1 ? '' : 's'}` : null,
            r.overdue ? `${r.overdue} overdue` : null,
            r.late ? `${r.late} late` : null,
            r.why
         ]
            .filter(Boolean)
            .join(' · ')
      }));
}

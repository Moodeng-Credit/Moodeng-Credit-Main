import type { FunnelFacts, FunnelLoan, FunnelPerson } from '@/app/admin/charts/approvalFunnelModel';
import { DAY_MS } from '@/app/admin/charts/peopleChartsModel';
import { REQUEST_DAYS, type RequestFacts, type RequestLoan } from '@/app/admin/charts/requestsFlowModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Small reads for the people charts: only the columns they draw, never the whole directory. Admins only (row access
// rules). Every read throws when it fails, so a chart never shows a failed read as zero.

export const PEOPLE_CAP = 2000;

/** `capped` = there was more than we loaded, so the chart must say it only covers the newest. */
export type Loaded<T> = T & { capped: boolean };

type Page = PromiseLike<{ data: unknown; error: unknown; count: number | null }>;
async function rowsOf<T>(request: Page): Promise<{ rows: T[]; capped: boolean }> {
   const { data, error, count } = await request;
   if (error) throw error;
   const rows = (data ?? []) as T[];
   return { rows, capped: (count ?? rows.length) > rows.length };
}

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
const exact = { count: 'exact' } as const;

/** Everyone who signed up in the last 90 days and what they did since. */
export async function loadApprovalFunnel(): Promise<Loaded<FunnelFacts>> {
   const db = getSupabaseBrowserClient();
   const since = daysAgo(90);
   type Who = { user_id: string | null };
   const [people, screens, events, requests, loans] = await Promise.all([
      rowsOf<FunnelPerson>(
         db
            .from('users')
            .select(
               'id, created_at, user_role, is_test, loan_access_status, loan_access_approved_at, video_call_starts_at, video_call_outcome, video_call_joined_at, video_call_arrived_at',
               exact
            )
            .eq('is_test', false)
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(PEOPLE_CAP)
      ),
      // By when it was sent: a pre-screening can be started before the account exists.
      rowsOf<Who>(
         db
            .from('pre_screenings')
            .select('user_id', exact)
            .not('user_id', 'is', null)
            .gte('sent_at', daysAgo(120))
            .order('sent_at', { ascending: false })
            .limit(PEOPLE_CAP)
      ),
      rowsOf<Who>(
         db
            .from('call_events')
            .select('user_id', exact)
            .in('kind', ['booked', 'moved', 'team_moved'])
            .gte('recorded_at', since)
            .order('recorded_at', { ascending: false })
            .limit(PEOPLE_CAP)
      ),
      // Bookings were not logged before 19 Nov 2026: until then the call request is the booking (callStrikes.ts).
      rowsOf<Who>(
         db
            .from('loan_access_requests')
            .select('user_id', exact)
            .eq('kind', 'call')
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(PEOPLE_CAP)
      ),
      rowsOf<FunnelLoan>(
         db
            .from('loans')
            .select(
               'borrower_user_id, funded_at, due_date, due_timezone, total_repayment_amount, repaid_amount, repayment_schedule, repayment_status, offplatform_settled_at',
               exact
            )
            .eq('is_test', false)
            .is('refunded_at', null)
            .gte('funded_at', since)
            .order('funded_at', { ascending: false })
            .limit(PEOPLE_CAP)
      )
   ]);
   const ids = (rows: Who[]) => rows.flatMap((r) => (r.user_id ? [r.user_id] : []));
   return {
      people: people.rows,
      screened: ids(screens.rows),
      booked: [...ids(events.rows), ...ids(requests.rows)],
      loans: loans.rows,
      capped: [people, screens, events, requests, loans].some((r) => r.capped)
   };
}

/** Loan requests of the last 30 days: the ones still there, and the removed ones from the changes log. */
export async function loadRequestsFlow(): Promise<Loaded<RequestFacts>> {
   const db = getSupabaseBrowserClient();
   const since = daysAgo(REQUEST_DAYS);
   const [loans, gone] = await Promise.all([
      rowsOf<RequestLoan>(
         db
            .from('loans')
            .select('borrower_user_id, created_at, funded_at, borrower:users!loans_borrower_user_id_fkey(is_test)', exact)
            .eq('is_test', false)
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(PEOPLE_CAP)
      ),
      rowsOf<{ user_id: string | null; meta: { tracking_id?: string | null } | null }>(
         db
            .from('state_events' as never)
            .select('user_id, meta', exact)
            .eq('kind', 'loan')
            .eq('from_state', 'requested')
            .eq('to_state', 'deleted')
            .gte('created_at', since)
            .order('created_at', { ascending: false })
            .limit(500)
      )
   ]);
   // The log has no link to the account, so ask which of these people are test accounts.
   const ids = [...new Set(gone.rows.flatMap((r) => (r.user_id ? [r.user_id] : [])))];
   const test = new Map<string, boolean>();
   for (let i = 0; i < ids.length; i += 100) {
      const { rows } = await rowsOf<{ id: string; is_test: boolean | null }>(
         db
            .from('users')
            .select('id, is_test', exact)
            .in('id', ids.slice(i, i + 100))
      );
      for (const u of rows) test.set(u.id, Boolean(u.is_test));
   }
   return {
      loans: loans.rows,
      removed: gone.rows.map((r) => ({
         user_id: r.user_id,
         tracking_id: r.meta?.tracking_id ?? null,
         is_test: r.user_id ? (test.get(r.user_id) ?? false) : null
      })),
      capped: loans.capped || gone.capped
   };
}

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * Follow-up page (/follow-up) for a team helper: who to message, with their contacts.
 * From public.my_followup_board() (migration 20261220030000_followup_board). Only people with a row in
 * app_private.followup_helpers (added by hand) and admins get `allowed: true`; everyone else gets nothing.
 *
 * Lists are computed live on the server, so rows close by themselves: a repaid loan leaves Overdue / Due soon,
 * a cash-out (or a repayment) leaves New.
 */

export type FollowUpKind = 'overdue' | 'soon' | 'new';

export interface FollowUpRow {
   /** Opaque, stable per person (not their user id): only for React keys. */
   key: string;
   first_name: string;
   full_name: string | null;
   username: string | null;
   facebook_name: string | null;
   facebook_url: string | null;
   /** Digits only (e.g. 639170000001), or null when they gave none. */
   whatsapp: string | null;
   /** They confirmed this number is theirs. If not, the prefilled message never names the loan. */
   whatsapp_verified: boolean;
   /** The payment due on `due_date`, USD (one part of a two-part loan). */
   owed: number;
   /** Everything they still owe on these loans, USD. More than `owed` only on a two-part loan. */
   total_left: number;
   loans: number;
   /** Last day they can (or could) pay on time, YYYY-MM-DD in the loan's own timezone. */
   due_date: string;
   /** Overdue only: 1 = one day late… */
   days_late: number;
   /** Due soon and New: 0 = due today, 1 = tomorrow… */
   days_left: number;
   /** New only: the day the loan was funded (YYYY-MM-DD). */
   funded_date: string;
   /** New only: what was lent, USD. */
   amount: number;
}

export interface FollowUpDoneCounts {
   on_time: number;
   late: number;
}

export interface FollowUpBoard {
   allowed: boolean;
   overdue: FollowUpRow[];
   due_soon: FollowUpRow[];
   new_funded: FollowUpRow[];
   /** Loans repaid since the helper started, by month (Manila). Null when the server sent none. */
   done: { this_month: FollowUpDoneCounts; last_month: FollowUpDoneCounts } | null;
}

export const NOT_ALLOWED: FollowUpBoard = { allowed: false, overdue: [], due_soon: [], new_funded: [], done: null };

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number => {
   const n = Number(v);
   return Number.isFinite(n) ? n : 0;
};
const ymd = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');

function parseRows(data: unknown): FollowUpRow[] {
   if (!Array.isArray(data)) return [];
   return data
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r))
      .map((r, i) => {
         const digits = typeof r.whatsapp === 'string' ? r.whatsapp.replace(/\D/g, '') : '';
         return {
            key: str(r.key) ?? `row-${i}`,
            first_name: str(r.first_name) ?? 'Friend',
            full_name: str(r.full_name),
            username: str(r.username),
            facebook_name: str(r.facebook_name),
            facebook_url: typeof r.facebook_url === 'string' && /^https?:\/\//i.test(r.facebook_url) ? r.facebook_url : null,
            whatsapp: digits.length >= 8 ? digits : null,
            whatsapp_verified: digits.length >= 8 && r.whatsapp_verified === true,
            owed: Math.max(0, num(r.owed)),
            total_left: Math.max(0, num(r.total_left), num(r.owed)),
            loans: Math.max(1, Math.floor(num(r.loans)) || 1),
            due_date: ymd(r.due_date),
            days_late: Math.max(1, Math.floor(num(r.days_late)) || 1),
            days_left: Math.max(0, Math.floor(num(r.days_left))),
            funded_date: ymd(r.funded_date),
            amount: Math.max(0, num(r.amount))
         };
      });
}

function parseCounts(v: unknown): FollowUpDoneCounts | null {
   if (!v || typeof v !== 'object') return null;
   const o = v as Record<string, unknown>;
   return { on_time: Math.max(0, Math.floor(num(o.on_time))), late: Math.max(0, Math.floor(num(o.late))) };
}

/** Tolerant: anything that isn't an allowed board comes back as NOT_ALLOWED (no lists). */
export function parseFollowUpBoard(data: unknown): FollowUpBoard {
   if (!data || typeof data !== 'object' || Array.isArray(data)) return NOT_ALLOWED;
   const o = data as Record<string, unknown>;
   if (o.allowed !== true) return NOT_ALLOWED;
   const d = o.done && typeof o.done === 'object' ? (o.done as Record<string, unknown>) : null;
   const thisMonth = d ? parseCounts(d.this_month) : null;
   const lastMonth = d ? parseCounts(d.last_month) : null;
   return {
      allowed: true,
      overdue: parseRows(o.overdue),
      due_soon: parseRows(o.due_soon),
      new_funded: parseRows(o.new_funded),
      done: thisMonth && lastMonth ? { this_month: thisMonth, last_month: lastMonth } : null
   };
}

export async function fetchFollowUpBoard(): Promise<FollowUpBoard> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase.rpc('my_followup_board');
   if (error) throw error;
   return parseFollowUpBoard(data);
}

/** $22.00 */
export const usd = (n: number) => `$${n.toFixed(2)}`;

/** "Dec 22" from YYYY-MM-DD (read as a calendar day, so no time zone shift). */
export function shortDay(day: string): string {
   if (!day) return '';
   return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** The prefilled WhatsApp message for each tab. Plain: never a limit, a raise or a threat. */
export function followUpMessage(row: FollowUpRow, kind: FollowUpKind): string {
   const name = row.first_name || 'there';
   // A number nobody confirmed could belong to someone else: say nothing about a loan or money.
   if (!row.whatsapp_verified) return `Hi ${name}, this is the Moodeng team. Can we talk about your Moodeng account?`;
   if (kind === 'overdue') {
      return `Hi ${name}, this is the Moodeng team. Your payment of ${usd(row.owed)} was due on ${shortDay(row.due_date)}. Can you pay today? You can pay at moodeng.app`;
   }
   if (kind === 'soon') {
      return `Hi ${name}, this is the Moodeng team. A reminder: your payment of ${usd(row.owed)} is due on ${shortDay(row.due_date)}. You can pay at moodeng.app`;
   }
   return `Hi ${name}, this is the Moodeng team. Your loan is ready in your Moodeng wallet. Do you need help to cash it out?`;
}

/** https://wa.me/<digits>?text=… or null when there is no number. */
export function whatsAppLink(row: FollowUpRow, kind: FollowUpKind): string | null {
   const digits = (row.whatsapp ?? '').replace(/\D/g, '');
   if (digits.length < 8) return null;
   return `https://wa.me/${digits}?text=${encodeURIComponent(followUpMessage(row, kind))}`;
}

/** The main fact on a card, in plain words. */
export function rowFact(row: FollowUpRow, kind: FollowUpKind): string {
   if (kind === 'overdue') {
      return `${row.days_late} ${row.days_late === 1 ? 'day' : 'days'} late · ${usd(row.owed)}`;
   }
   if (kind === 'soon') {
      const when = row.days_left <= 0 ? 'Due today' : row.days_left === 1 ? 'Due tomorrow' : `Due in ${row.days_left} days`;
      return `${when} (${shortDay(row.due_date)}) · ${usd(row.owed)}`;
   }
   return `Funded ${fundedAgo(row.funded_date)} · ${usd(row.amount)}, not cashed out yet`;
}

/** "$74.00 left in all" when the payment due is only one part of what they owe; else null. */
export function leftInAll(row: FollowUpRow): string | null {
   return row.total_left > row.owed + 0.005 ? `${usd(row.total_left)} left in all` : null;
}

/** "today" / "1 day ago" / "3 days ago", counted in calendar days. */
export function fundedAgo(day: string, now: Date = new Date()): string {
   if (!day) return 'recently';
   const funded = Date.parse(`${day}T00:00:00Z`);
   const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
   const days = Math.max(0, Math.round((today - funded) / 86_400_000));
   if (days === 0) return 'today';
   return days === 1 ? '1 day ago' : `${days} days ago`;
}

/** Made-up people for /follow-up-preview (dev only). Nobody here is real. */
const sampleRow = (r: Partial<FollowUpRow> & Pick<FollowUpRow, 'key' | 'first_name'>): FollowUpRow => ({
   full_name: null,
   username: null,
   facebook_name: null,
   facebook_url: null,
   whatsapp: null,
   whatsapp_verified: false,
   owed: 0,
   total_left: 0,
   loans: 1,
   due_date: '',
   days_late: 1,
   days_left: 0,
   funded_date: '',
   amount: 0,
   ...r
});

export const FOLLOW_UP_SAMPLE: FollowUpBoard = {
   allowed: true,
   overdue: [
      sampleRow({
         key: 's-o1',
         first_name: 'Testa',
         full_name: 'Testa Sampleton',
         username: 'testa.sample',
         facebook_name: 'Testa Sampleton',
         facebook_url: 'https://www.facebook.com/example.testa',
         whatsapp: '639170000001',
         whatsapp_verified: true,
         owed: 22,
         due_date: '2026-12-17',
         days_late: 3
      }),
      sampleRow({
         key: 's-o2',
         first_name: 'Mocky',
         full_name: 'Mocky Placeholder-Delacruz',
         username: 'mockyplaceholderdelacruz',
         facebook_name: 'Mocky Placeholder',
         owed: 16.5,
         due_date: '2026-12-19',
         days_late: 1
      }),
      sampleRow({
         key: 's-o3',
         first_name: 'Nemo',
         full_name: 'Nemo Nocontact',
         username: 'nemo.nc',
         owed: 33,
         due_date: '2026-12-10',
         days_late: 10
      })
   ],
   due_soon: [
      sampleRow({
         key: 's-s1',
         first_name: 'Fakey',
         full_name: 'Fakey McExample',
         username: 'fakey',
         whatsapp: '639170000002',
         whatsapp_verified: true,
         owed: 17,
         due_date: '2026-12-22',
         days_left: 2
      }),
      sampleRow({
         key: 's-s2',
         first_name: 'Dummy',
         full_name: 'Dummy Demo',
         facebook_url: 'https://www.facebook.com/example.dummy',
         whatsapp: '639170000003',
         owed: 16.5,
         due_date: '2026-12-21',
         days_left: 1
      }),
      sampleRow({
         key: 's-s3',
         first_name: 'Twopart',
         full_name: 'Twopart Tester',
         username: 'twopart.t',
         whatsapp: '639170000005',
         whatsapp_verified: true,
         owed: 40,
         total_left: 84,
         due_date: '2026-12-26',
         days_left: 6
      })
   ],
   new_funded: [
      sampleRow({
         key: 's-n1',
         first_name: 'Pretend',
         full_name: 'Pretend Person',
         username: 'pretend.p',
         whatsapp: '639170000004',
         whatsapp_verified: true,
         amount: 20,
         owed: 22,
         funded_date: '2026-12-19',
         due_date: '2027-01-18',
         days_left: 29
      })
   ],
   done: { this_month: { on_time: 5, late: 2 }, last_month: { on_time: 8, late: 1 } }
};

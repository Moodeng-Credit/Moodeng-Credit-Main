// The team's side of the agency flow (Admin → Agencies): companies and their private links, who confirmed
// whom, each pay day's list with what was sent and what landed, every moved due date, and the late-pay log per
// company. Team only: every function here refuses anyone who is not an admin (42501).
//
// Server: migrations 20261223040000_agency_flow.sql and 20261223050000_agency_limit_and_pesos.sql. The shapes below are the server's own (snake_case), as
// public.admin_agency_board() returns them.
import type { ListCurrency, PayRail, StaffStatus } from '@/lib/agency/company';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type AgencyMode = 'off' | 'test' | 'on';

export type AgencyContact = {
   id: string;
   name: string;
   email: string | null;
   /** none = no link made yet | live | off = turned off by the team | expired (180 days). */
   link: 'none' | 'live' | 'off' | 'expired';
   link_made_at: string | null;
   expires_at: string | null;
   last_seen_at: string | null;
};

export type AgencyEmployer = {
   id: string;
   name: string;
   /** 8 characters; staff type it in the app. */
   staff_code: string;
   pay_rail: PayRail;
   /** The company's usual pay days (days of the month, 31 = the last day). */
   payday_days: number[] | null;
   /** A test company takes test people only. */
   is_test: boolean;
   active: boolean;
   /** The team's own note. */
   note: string | null;
   /** Shown to the company under each list: how to send the total. */
   pay_note: string | null;
   /** The money its lists are in. */
   currency: ListCurrency;
   /** The most that comes out of one person's pay on one pay day, in `currency`. Null = no limit. */
   limit: number | null;
   created_at: string;
   asked: number;
   confirmed: number;
   contacts: AgencyContact[];
};

export type AgencyWorker = {
   id: string;
   employer_id: string;
   employer: string;
   user_id: string;
   name: string;
   username: string | null;
   status: StaffStatus;
   asked_at: string;
   decided_at: string | null;
   /** A contact's name, or 'team'. */
   decided_by: string | null;
   /** What the company confirmed. */
   payday_days: number[] | null;
   /** What the person had told us before the company answered. */
   said_before: number[] | null;
   /** Confirmed, and the company's pay days are not the ones the person told us. */
   payday_differs: boolean;
   consent_at: string | null;
   consent_off_at: string | null;
};

export type AgencyPaydayRow = {
   loan_id: string | number;
   tracking_id: string | null;
   user_id: string;
   name: string;
   state: 'listed' | 'not_taken' | 'self';
   reason: string | null;
   /** All that is left to pay, in dollars. */
   amount: number;
   /** What the list takes from pay, in the list's money. Null = nothing on the list, or no peso rate yet. */
   take: number | null;
   take_usd: number | null;
   /** What the company's limit leaves for the person, in dollars. */
   rest: number | null;
   paid: boolean;
   paid_on: string | null;
   due_on: string | null;
   late: boolean;
   vault: boolean;
};

export type AgencyPayday = {
   id: string;
   employer_id: string;
   employer: string;
   pay_rail: PayRail;
   /** The planned pay day. */
   pay_on: string;
   moved_to: string | null;
   moved_at: string | null;
   /** The company said so before the pay day. */
   moved_in_time: boolean | null;
   moved_by: string | null;
   sent_at: string | null;
   sent_on: string | null;
   sent_ref: string | null;
   /** This list's money. sent, landed, expected and to_take are all in it. */
   currency: ListCurrency;
   /** Pesos to 1 dollar, fixed for this list, and the day of the price. */
   rate: number | null;
   rate_on: string | null;
   /** A peso list with no rate yet: the company sees no amounts. */
   waiting: boolean;
   sent_amount: number | null;
   landed_on: string | null;
   landed_amount: number | null;
   expected_amount: number | null;
   landed_note: string | null;
   no_pay_at: string | null;
   no_pay_note: string | null;
   /** Still to take from pay on this list. */
   to_take: number;
   to_take_usd: number;
   open_count: number;
   paid_count: number;
   last_paid_on: string | null;
   /** The late-pay log: days after the planned day that the pay landed, or how late it is so far. */
   days_late: number | null;
   /** yes = the team marked it | paid = every loan on the list is paid | no = the pay did not come | not yet. */
   landed: 'yes' | 'paid' | 'no' | 'not yet';
   rows: AgencyPaydayRow[];
};

export type AgencySelfLoan = {
   loan_id: string | number;
   tracking_id: string | null;
   user_id: string;
   name: string;
   employer: string;
   /** self = they pay it themselves | not_taken = the company could not take it (or the pay did not come). */
   state: 'self' | 'not_taken';
   /** before_payday | list_closed | consent_off | left | no_pay | other. */
   reason: string | null;
   /** The pay day list the loan sits on. Null = it was never on one (due before the next pay day). */
   pay_on: string | null;
   amount: number;
   due_on: string | null;
};

export type AgencyMove = {
   created_at: string;
   /** pay_late = the company said pay is late | in_transit = "sent" | team = the team moved it. */
   kind: 'pay_late' | 'in_transit' | 'team';
   days: number;
   previous_due_date: string;
   new_due_date: string;
   loan_id: string | number;
   tracking_id: string | null;
   user_id: string;
   name: string;
   employer: string | null;
   moved_by: string | null;
};

export type AgencyEvent = {
   created_at: string;
   kind: string;
   detail: Record<string, unknown> | null;
   employer: string | null;
   name: string | null;
   /** 'team', a contact's name, or 'the person'. */
   actor: string | null;
};

export type AgencyBoard = {
   mode: AgencyMode;
   /** Today in Manila, 'YYYY-MM-DD'. */
   today: string;
   /** Null = that rule's setting is unusable, so the action is refused. */
   rules: { move_max_days: number | null; sent_days: number | null; max_total_days: number | null; team_max_total_days: number | null };
   employers: AgencyEmployer[];
   workers: AgencyWorker[];
   paydays: AgencyPayday[];
   /** Open loans of confirmed staff that are on no list: the person pays them. */
   self_loans: AgencySelfLoan[];
   moves: AgencyMove[];
   events: AgencyEvent[];
};

export const AGENCY_BOARD_QUERY_KEY = ['admin-agency-board'] as const;

const rpc = async <T>(name: string, args?: Record<string, unknown>): Promise<T> => {
   const { data, error } = await getSupabaseBrowserClient().rpc(name as never, (args ?? {}) as never);
   if (error) throw new Error(error.message || `${name} failed`);
   return data as T;
};

/** Everything the tab shows. Throws when the read failed (the tab says so). */
export const fetchAgencyBoard = async (): Promise<AgencyBoard> => {
   const board = await rpc<AgencyBoard | null>('admin_agency_board');
   if (!board || typeof board !== 'object' || !Array.isArray(board.employers)) throw new Error('admin_agency_board gave nothing');
   return board;
};

export type EmployerInput = {
   /** Null = a new company. */
   id: string | null;
   name: string;
   payRail: PayRail;
   paydayDays: number[];
   isTest: boolean;
   active: boolean;
   note: string;
   payNote: string;
   currency: ListCurrency;
   limit: number | null;
};

/** Add or change a company. A new one gets its staff code here. */
export const saveAgencyEmployer = (input: EmployerInput): Promise<{ id: string; staff_code: string }> =>
   rpc('admin_agency_save_employer', {
      p_id: input.id,
      p_name: input.name,
      p_pay_rail: input.payRail,
      p_payday_days: input.paydayDays.length ? input.paydayDays : null,
      p_is_test: input.isTest,
      p_active: input.active,
      p_note: input.note,
      p_pay_note: input.payNote,
      p_currency: input.currency,
      p_limit: input.limit
   });

/** A new private link for a contact (a new contact when contactId is null). The secret comes back ONCE: the
 *  database keeps only its hash. Making a new link for a contact turns their old one off. */
export const newAgencyLink = (input: {
   employerId: string;
   contactId: string | null;
   name: string;
   email: string;
}): Promise<{ contact_id: string; token: string }> =>
   rpc('admin_agency_new_link', {
      p_employer: input.employerId,
      p_contact: input.contactId,
      p_name: input.name,
      p_email: input.email || null
   });

export const revokeAgencyLink = (contactId: string): Promise<boolean> => rpc('admin_agency_revoke_link', { p_contact: contactId });

/** The team answers for the company: confirmed (with pay days) or declined for someone who asked; left for a confirmed one. */
export const decideAgencyWorker = (
   workerId: string,
   status: 'confirmed' | 'declined' | 'left',
   paydayDays: number[] | null
): Promise<{ status: 'confirmed' | 'declined' | 'left' | 'already'; now?: StaffStatus }> =>
   rpc('admin_agency_decide_worker', { p_worker: workerId, p_status: status, p_payday_days: paydayDays?.length ? paydayDays : null });

export type MoveReply =
   | { status: 'moved'; pay_on: string; moved: number; late: number; capped: number }
   | { status: 'too_far'; from: string; to: string }
   | { status: 'off' | 'closed' };

/** The team moves a pay day (up to 30 days from the planned day). Every listed loan's due date moves with it. */
export const moveAgencyPayday = (paydayId: string, newDate: string, note: string): Promise<MoveReply> =>
   rpc('admin_agency_move_payday', { p_payday: paydayId, p_new_date: newDate, p_note: note || null });

export type LandedReply = {
   status: 'landed';
   currency: ListCurrency;
   expected: number;
   received: number | null;
   diff: number | null;
   match: 'matched' | 'short' | 'over' | 'none';
   days_late: number;
};

/** The team says the company's transfer landed (and how much). This marks NO loan as paid. */
export const markAgencyLanded = (paydayId: string, landedOn: string, amount: number | null, note: string): Promise<LandedReply> =>
   rpc('admin_agency_landed', { p_payday: paydayId, p_landed_on: landedOn, p_amount: amount, p_note: note || null });

/** The pay did not come: the list closes and every person on it pays Moodeng themselves. */
export const markAgencyNoPay = (paydayId: string, note: string): Promise<{ status: 'no_pay' | 'closed' }> =>
   rpc('admin_agency_no_pay', { p_payday: paydayId, p_note: note || null });

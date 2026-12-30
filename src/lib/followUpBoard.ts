import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * Follow-up page (/follow-up) for a team helper: who to contact, with their contacts, what she logged and her pay.
 * From public.my_followup_board() (migration 20261220030000_followup_board). Only people with a row in
 * app_private.followup_helpers (added by hand) and admins get `allowed: true`; everyone else gets nothing.
 * Admins can view a helper's board read-only with public.admin_followup_board(who). An admin's own page shows
 * everyone's contacts, with who made each one (public.team_followup_updates()).
 *
 * Lists are computed live on the server, so rows close by themselves: a repaid loan leaves Overdue / Due soon,
 * a cash-out (or a repayment) leaves New. For a helper, contact fields on a row are HER OWN contacts only.
 */

export type FollowUpKind = 'overdue' | 'soon' | 'new';
export type FollowUpChannel = 'whatsapp' | 'call' | 'facebook' | 'logged';
export type FollowUpResult = 'no_answer' | 'will_pay' | 'cant_pay' | 'wrong_number' | 'talked';

export const FOLLOW_UP_RESULTS: { value: FollowUpResult; label: string }[] = [
   { value: 'no_answer', label: 'No answer' },
   { value: 'will_pay', label: 'Will pay' },
   { value: 'cant_pay', label: "Can't pay" },
   { value: 'wrong_number', label: 'Wrong number' },
   { value: 'talked', label: 'Talked' }
];

const CHANNELS: readonly FollowUpChannel[] = ['whatsapp', 'call', 'facebook', 'logged'];
const RESULTS: readonly FollowUpResult[] = ['no_answer', 'will_pay', 'cant_pay', 'wrong_number', 'talked'];
const KINDS: readonly FollowUpKind[] = ['overdue', 'soon', 'new'];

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
   /** The number she dials (same digits as `whatsapp`), or null. */
   phone: string | null;
   /** Her latest contact with this person (ISO time), or null when she never contacted them. */
   last_contact_at: string | null;
   last_channel: FollowUpChannel | null;
   /** What happened on that contact, or null when she has not said yet. */
   last_result: FollowUpResult | null;
   /** Will pay: the day they said (YYYY-MM-DD), else null. */
   last_promise_date: string | null;
   /** The id of that contact, so a result can be added later. */
   last_contact_id: number | null;
   /** Her contacts with this person in the last 30 days. */
   contacts: number;
   /** Manila days on which she contacted this person in the last 30 days (two calls on one day = one try). */
   tries: number;
   /** She contacted this person today (Manila). */
   contacted_today: boolean;
   /** Their earlier loans that are fully repaid (test and refunded loans not counted). */
   loans_repaid: number;
   /** Of those, how many were repaid late. */
   loans_repaid_late: number;
   /** The day the loan that sets this row was funded (YYYY-MM-DD, loan's zone), or ''. */
   borrowed_date: string;
   /** What that loan lent, USD. */
   borrowed_amount: number;
   /** Paid back so far on the open loans in this row, USD. */
   paid_so_far: number;
   /** How many times the due day was moved on those loans. */
   extensions: number;
   /** Her newest note about this person (never another helper's), or null. */
   my_last_note: string | null;
   /** When she logged the contact with that note (ISO time), or null. */
   my_last_note_at: string | null;
   /** A helper marked this number as not theirs and it was not confirmed again since. Stays true after later contacts. */
   wrong_number: boolean;
   /** A short note the team set on this person (shown on the card), or null. Never sent to the borrower. */
   team_note?: string | null;
   /** Signed up with Mahjid's code (true) or not (false). Unset when the server did not say. */
   by_mahjid?: boolean;
   /** Missed earlier today: one more call this evening (the server decides, app_private.followup_call_again). */
   call_again?: boolean;
   /** The viewer's own call today that has no result yet (its contact id), even when they sent a message after it. */
   open_call_id?: number | null;
   /** Days with no answer (by anyone's calls) since they last answered, from 3 up: the team takes over for a week. */
   stuck_days?: number;
   /** They can tap "Extend my due date" in the app now: what it costs. Unset when they can't. */
   extend?: FollowUpExtend | null;
   /** What they wrote to Moodeng on Messenger about paying this loan back (the day, never the words). Unset = nothing. */
   said?: FollowUpSaid | null;
   /** Admin's own page only: who made the latest contact ("You" or a name). Unset on a helper's page. */
   last_by?: string | null;
   /** Admin's own page only: who wrote `my_last_note` ("You" or a name). */
   note_by?: string | null;
}

/** Read from the Page's chat by itself (supabase/functions/_shared/chatPromises.ts). Not a contact of hers: no pay changes. */
export interface FollowUpSaid {
   kind: 'will_pay' | 'cant_yet' | 'says_paid';
   /** The day they will pay (YYYY-MM-DD), or null when they did not say one. */
   day: string | null;
   said_at: string;
}

/** One paid choice: the fee, the new due day and what they pay then (USD). */
export interface FollowUpExtendChoice {
   fee: number;
   newDueOn: string;
   owedAfter: number;
}
export interface FollowUpExtend {
   week: FollowUpExtendChoice | null;
   month: FollowUpExtendChoice | null;
}

export interface FollowUpDoneCounts {
   on_time: number;
   late: number;
   /** Of those, repaid after her contact (the ones her pay counts). */
   contacted_on_time: number;
   contacted_late: number;
}

/** Her pay for one Manila month (USD). this_month is "so far". */
export interface FollowUpPayMonth {
   fixed: number;
   per_loan_rate: number;
   loans: number;
   per_loan_total: number;
   /** 0-100, null when no loan fell due yet. */
   on_time_pct: number | null;
   on_time_target: number;
   bonus_rate: number;
   bonus_on_track: boolean;
   /** The bonus is added to the total only when the month is over. */
   bonus_counted: boolean;
   bonus: number;
   backlog_pct: number;
   backlog_recovered: number;
   backlog_total: number;
   total: number;
   /** 0 = no cap. */
   cap: number;
   payable: number;
}

export interface FollowUpPay {
   enabled: boolean;
   this_month: FollowUpPayMonth;
   last_month: FollowUpPayMonth;
}

export interface FollowUpLogEntry {
   id: number;
   name: string;
   channel: FollowUpChannel;
   list: FollowUpKind;
   result: FollowUpResult | null;
   promise_date: string | null;
   note: string | null;
   created_at: string;
   /** A loan of that person was fully repaid within 10 days after this contact. */
   repaid_after: boolean;
   /** Admin's own page only: who made this contact ("You" or a name). */
   by?: string | null;
}

/** The helper's contract, shown in /follow-up. `signed` false = she still has to sign this text. */
export interface FollowUpContract {
   version: number;
   title: string;
   /** Plain text with "# " part titles, "## " section titles and "- " list items (see contractBlocks). */
   body: string;
   /** Hash of the unsigned text; sent back when she signs so she can only sign what she read. */
   sha256: string | null;
   /** Who signs for the company, as written under the text. */
   company_signer: string;
   signed: boolean;
   signed_name: string | null;
   signed_at: string | null;
}

export interface FollowUpBoard {
   allowed: boolean;
   /** True when she must sign the contract first: the server then sends no lists, pay or log. */
   contract_needed: boolean;
   /** Null when there is no contract for this person (none published, or an admin's own board). */
   contract: FollowUpContract | null;
   overdue: FollowUpRow[];
   due_soon: FollowUpRow[];
   new_funded: FollowUpRow[];
   /** Loans repaid since the helper started, by month (Manila). Null when the server sent none. */
   done: { this_month: FollowUpDoneCounts; last_month: FollowUpDoneCounts } | null;
   /** Her 30 latest contacts, newest first. */
   log: FollowUpLogEntry[];
   /** Her pay. Null when the server sent none. */
   pay: FollowUpPay | null;
   /** Set when an admin views someone else's board (read-only): their username. */
   viewing: string | null;
   /** Admin's own page: 'all' = everyone's contacts are shown; 'failed' = they could not load, only the admin's own are. */
   team?: 'all' | 'failed';
}

export const NOT_ALLOWED: FollowUpBoard = {
   allowed: false,
   contract_needed: false,
   contract: null,
   overdue: [],
   due_soon: [],
   new_funded: [],
   done: null,
   log: [],
   pay: null,
   viewing: null
};

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number => {
   const n = Number(v);
   return Number.isFinite(n) ? n : 0;
};
const ymd = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
const ymdOrNull = (v: unknown): string | null => ymd(v) || null;
const isoOrNull = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null =>
   typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;
const idOrNull = (v: unknown): number | null => {
   const n = Number(v);
   return v !== null && v !== '' && Number.isInteger(n) && n > 0 ? n : null;
};
const count = (v: unknown): number => Math.max(0, Math.floor(num(v)));
const money = (v: unknown): number => Math.round(num(v) * 100) / 100;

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
            amount: Math.max(0, num(r.amount)),
            phone: digits.length >= 8 ? digits : null,
            last_contact_at: isoOrNull(r.last_contact_at),
            last_channel: oneOf(r.last_channel, CHANNELS),
            last_result: oneOf(r.last_result, RESULTS),
            last_promise_date: ymdOrNull(r.last_promise_date),
            last_contact_id: idOrNull(r.last_contact_id),
            contacts: count(r.contacts),
            tries: count(r.tries),
            contacted_today: r.contacted_today === true,
            loans_repaid: count(r.loans_repaid),
            loans_repaid_late: Math.min(count(r.loans_repaid_late), count(r.loans_repaid)),
            borrowed_date: ymd(r.borrowed_date),
            borrowed_amount: Math.max(0, num(r.borrowed_amount)),
            paid_so_far: Math.max(0, num(r.paid_so_far)),
            extensions: count(r.extensions),
            my_last_note: str(r.my_last_note),
            my_last_note_at: isoOrNull(r.my_last_note_at),
            wrong_number: r.wrong_number === true,
            team_note: str(r.team_note)
         };
      });
}

function parseExtendChoice(v: unknown): FollowUpExtendChoice | null {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
   const o = v as Record<string, unknown>;
   const choice = { fee: money(o.fee), newDueOn: ymd(o.new_due_on), owedAfter: money(o.owed_after) };
   return choice.fee > 0 && choice.newDueOn && choice.owedAfter > 0 ? choice : null;
}

/** The offer for this card, or null: another loan's offer, or several open loans, would not match what the card says. */
function parseExtend(v: unknown, row: FollowUpRow): FollowUpExtend | null {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
   const o = v as Record<string, unknown>;
   if (row.loans > 1 || !row.due_date || ymd(o.due_on) !== row.due_date) return null;
   const offer = { week: parseExtendChoice(o.week), month: parseExtendChoice(o.month) };
   return offer.week || offer.month ? offer : null;
}

function parseCounts(v: unknown): FollowUpDoneCounts | null {
   if (!v || typeof v !== 'object') return null;
   const o = v as Record<string, unknown>;
   return {
      on_time: count(o.on_time),
      late: count(o.late),
      contacted_on_time: count(o.contacted_on_time),
      contacted_late: count(o.contacted_late)
   };
}

function parsePayMonth(v: unknown): FollowUpPayMonth | null {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
   const o = v as Record<string, unknown>;
   const pct = o.on_time_pct === null || o.on_time_pct === undefined || o.on_time_pct === '' ? null : Number(o.on_time_pct);
   return {
      fixed: money(o.fixed),
      per_loan_rate: money(o.per_loan_rate),
      loans: count(o.loans),
      per_loan_total: money(o.per_loan_total),
      on_time_pct: pct !== null && Number.isFinite(pct) ? pct : null,
      on_time_target: num(o.on_time_target),
      bonus_rate: money(o.bonus_rate),
      bonus_on_track: o.bonus_on_track === true,
      bonus_counted: o.bonus_counted === true,
      bonus: money(o.bonus),
      backlog_pct: num(o.backlog_pct),
      backlog_recovered: money(o.backlog_recovered),
      backlog_total: money(o.backlog_total),
      total: money(o.total),
      cap: money(o.cap),
      payable: money(o.payable)
   };
}

function parsePay(v: unknown): FollowUpPay | null {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
   const o = v as Record<string, unknown>;
   const thisMonth = parsePayMonth(o.this_month);
   const lastMonth = parsePayMonth(o.last_month);
   if (!thisMonth || !lastMonth) return null;
   return { enabled: o.enabled === true, this_month: thisMonth, last_month: lastMonth };
}

/** "You" for the admin's own contacts, else the name the server sent. */
const byLabel = (name: unknown, mine: unknown): string => (mine === true ? 'You' : (str(name) ?? 'Team'));

function parseLog(v: unknown): FollowUpLogEntry[] {
   if (!Array.isArray(v)) return [];
   const out: FollowUpLogEntry[] = [];
   for (const r of v) {
      if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
      const o = r as Record<string, unknown>;
      const id = idOrNull(o.id);
      const created = isoOrNull(o.created_at);
      const channel = oneOf(o.channel, CHANNELS);
      if (id === null || !created || !channel) continue;
      out.push({
         id,
         name: str(o.name) ?? 'Friend',
         channel,
         list: oneOf(o.list, KINDS) ?? 'overdue',
         result: oneOf(o.result, RESULTS),
         promise_date: ymdOrNull(o.promise_date),
         note: str(o.note),
         created_at: created,
         repaid_after: o.repaid_after === true,
         ...(str(o.by) ? { by: byLabel(o.by, o.mine) } : {})
      });
   }
   return out;
}

/** Null unless the server sent a contract that is switched on and has a text. */
export function parseFollowUpContract(v: unknown): FollowUpContract | null {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
   const o = v as Record<string, unknown>;
   const version = idOrNull(o.version);
   const body = typeof o.body === 'string' ? o.body : '';
   if (o.enabled !== true || version === null || !body.trim()) return null;
   const signedName = str(o.signed_name);
   const signedAt = isoOrNull(o.signed_at);
   // Signed only when the server says so AND sent the name and time: anything less still asks her to sign.
   const signed = o.signed === true && signedName !== null && signedAt !== null;
   return {
      version,
      title: str(o.title) ?? 'Agreement',
      body,
      sha256: str(o.sha256),
      company_signer: str(o.company_signer) ?? '',
      signed,
      signed_name: signed ? signedName : null,
      signed_at: signed ? signedAt : null
   };
}

function parseSaid(v: unknown): FollowUpSaid | null {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
   const o = v as Record<string, unknown>;
   const kind = oneOf(o.kind, ['will_pay', 'cant_yet', 'says_paid'] as const);
   const saidAt = isoOrNull(o.said_at);
   return kind && saidAt ? { kind, day: kind === 'will_pay' ? ymdOrNull(o.day) : null, said_at: saidAt } : null;
}

/** Tolerant: anything that isn't an allowed board comes back as NOT_ALLOWED (no lists). */
export function parseFollowUpBoard(data: unknown): FollowUpBoard {
   if (!data || typeof data !== 'object' || Array.isArray(data)) return NOT_ALLOWED;
   const o = data as Record<string, unknown>;
   if (o.allowed !== true) return NOT_ALLOWED;
   const d = o.done && typeof o.done === 'object' ? (o.done as Record<string, unknown>) : null;
   const thisMonth = d ? parseCounts(d.this_month) : null;
   const lastMonth = d ? parseCounts(d.last_month) : null;
   const contract = parseFollowUpContract(o.contract);
   const again = new Set(Array.isArray(o.call_again) ? o.call_again : []);
   const openCalls = o.open_calls && typeof o.open_calls === 'object' ? (o.open_calls as Record<string, unknown>) : {};
   const stuck = o.stuck && typeof o.stuck === 'object' ? (o.stuck as Record<string, unknown>) : {};
   const extend = o.extend && typeof o.extend === 'object' ? (o.extend as Record<string, unknown>) : {};
   const promises = o.promises && typeof o.promises === 'object' ? (o.promises as Record<string, unknown>) : {};
   const mahjid = Array.isArray(o.mahjid) ? new Set(o.mahjid) : null;
   const withOrigin = (rows: FollowUpRow[]) => (mahjid ? rows.map((r) => ({ ...r, by_mahjid: mahjid.has(r.key) })) : rows);
   const mark = (rows: FollowUpRow[]) =>
      withOrigin(rows).map((row) => {
         const openCall = idOrNull(openCalls[row.key]);
         const stuckDays = count(stuck[row.key]);
         const offer = parseExtend(extend[row.key], row);
         const said = parseSaid(promises[row.key]);
         if (!again.has(row.key) && openCall === null && !stuckDays && !offer && !said) return row;
         return { ...row, call_again: again.has(row.key), open_call_id: openCall, stuck_days: stuckDays, extend: offer, said };
      });
   return {
      allowed: true,
      // The server decides. A contract it marks as waiting stays waiting even if its text did not parse:
      // the page then says it could not load, and never shows lists by mistake (the server sent none anyway).
      contract_needed: o.contract_needed === true || (contract !== null && !contract.signed && !str(o.viewing)),
      contract,
      overdue: mark(parseRows(o.overdue)),
      due_soon: mark(parseRows(o.due_soon)),
      new_funded: withOrigin(parseRows(o.new_funded)),
      done: thisMonth && lastMonth ? { this_month: thisMonth, last_month: lastMonth } : null,
      log: parseLog(o.log),
      pay: parsePay(o.pay),
      viewing: str(o.viewing)
   };
}

/**
 * An admin's own board with everyone's contacts put in: each row gets its newest contact and note by anyone, and
 * the log is everyone's. Not an admin (`allowed` false) = the board as it was.
 */
export function withTeamUpdates(board: FollowUpBoard, data: unknown): FollowUpBoard {
   const o = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
   if (!board.allowed || board.contract_needed || o?.allowed !== true) return board;
   const people = o.people && typeof o.people === 'object' ? (o.people as Record<string, unknown>) : {};
   const merge = (rows: FollowUpRow[]): FollowUpRow[] =>
      rows.map((row) => {
         const p = people[row.key] as Record<string, unknown> | undefined;
         const at = p ? isoOrNull(p.last_contact_at) : null;
         if (!p || !at) return row;
         const note = str(p.note);
         return {
            ...row,
            last_contact_at: at,
            last_channel: oneOf(p.last_channel, CHANNELS),
            last_result: oneOf(p.last_result, RESULTS),
            last_promise_date: ymdOrNull(p.last_promise_date),
            // The server takes a result only from the person who made the contact.
            last_contact_id: p.last_mine === true ? idOrNull(p.last_contact_id) : null,
            contacts: count(p.contacts),
            tries: count(p.tries),
            contacted_today: p.contacted_today === true,
            last_by: byLabel(p.last_by, p.last_mine),
            my_last_note: note,
            my_last_note_at: isoOrNull(p.note_at),
            note_by: note ? byLabel(p.note_by, p.note_mine) : null
         };
      });
   return {
      ...board,
      overdue: merge(board.overdue),
      due_soon: merge(board.due_soon),
      new_funded: merge(board.new_funded),
      log: parseLog(o.log),
      team: 'all'
   };
}

/**
 * Her own board, or (`who` given, admins only) that helper's board, read-only. A non-admin who adds ?as= to the
 * address just gets her own board. An admin's own board comes with everyone's contacts.
 */
export async function fetchFollowUpBoard(who?: string | null): Promise<FollowUpBoard> {
   const supabase = getSupabaseBrowserClient();
   const target = who?.trim();
   if (target) {
      const { data, error } = await supabase.rpc('admin_followup_board', { p_who: target });
      if (!error) return parseFollowUpBoard(data);
      if (error.code !== '42501') throw error;
   }
   const { data, error } = await supabase.rpc('my_followup_board');
   if (error) throw error;
   const board = parseFollowUpBoard(data);
   // A helper is paid from this page; an admin is not. Only an admin's page asks for everyone's contacts
   // (the server checks again and sends nothing to anyone else).
   if (!board.allowed || board.contract_needed || board.contract || board.pay?.enabled) return board;
   const team = await supabase.rpc('team_followup_updates');
   return team.error ? { ...board, team: 'failed' } : withTeamUpdates(board, team.data);
}

/** She tapped WhatsApp / Call / Facebook or "Log a contact" on a card. Returns the contact id. */
export async function logFollowUpContact(key: string, channel: FollowUpChannel, list: FollowUpKind): Promise<number> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase.rpc('log_followup_contact', { p_key: key, p_channel: channel, p_list: list });
   if (error) throw error;
   const id = idOrNull((data as Record<string, unknown> | null)?.id);
   if (id === null) throw new Error('No contact id');
   return id;
}

/**
 * Why a contact could not be logged. 'gone' = the person is no longer on her lists (they paid, or the page was
 * old); 'other' = anything else, usually no internet.
 */
export function followUpErrorKind(error: unknown): 'gone' | 'other' {
   const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : null;
   return code === 'P0002' ? 'gone' : 'other';
}

/** "What happened?" for one of her contacts. */
export async function saveFollowUpResult(
   contactId: number,
   result: FollowUpResult,
   promiseDate: string | null = null,
   note: string | null = null
): Promise<void> {
   const supabase = getSupabaseBrowserClient();
   const { error } = await supabase.rpc('save_followup_result', {
      p_contact_id: contactId,
      p_result: result,
      p_promise_date: result === 'will_pay' && promiseDate ? promiseDate : null,
      p_note: note?.trim() ? note.trim().slice(0, 500) : null
   });
   if (error) throw error;
}

/** tel:+<digits> for the Call button, or null without a number. */
/** She signs the contract she just read. Returns the signed contract. */
export async function signFollowUpContract(contract: FollowUpContract, name: string): Promise<FollowUpContract> {
   const supabase = getSupabaseBrowserClient();
   const { data, error } = await supabase.rpc('sign_followup_contract', {
      p_version: contract.version,
      p_sha256: contract.sha256 ?? '',
      p_name: name,
      p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 400) : null
   });
   if (error) throw error;
   const signed = parseFollowUpContract(data);
   if (!signed?.signed) throw new Error('Not signed');
   return signed;
}

/**
 * Why signing failed. 'changed' = the text changed since she opened it (read it again); 'name' = the server did
 * not take the name as a full name; 'other' = anything else, usually no internet.
 */
export function signErrorKind(error: unknown): 'changed' | 'name' | 'other' {
   const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : null;
   if (code === 'P0002') return 'changed';
   if (code === '22023') return 'name';
   return 'other';
}

/** The typed name with single spaces, as it is saved. */
export const tidyName = (name: string): string => name.trim().replace(/\s+/g, ' ');

/**
 * What is wrong with a typed signature name, or null when it is fine. The same rule as the server: 5 to 80
 * characters, at least two words of two letters or more, no digits or symbols (. ' - are fine inside).
 */
export function signNameProblem(name: string): string | null {
   const n = tidyName(name);
   if (!n) return 'Type your full name';
   if (/[0-9<>@#$%^&*()_+=[\]{}|\\/:;",?!~`]/.test(n)) return 'Use letters only, no numbers or symbols';
   const words = n.split(' ').filter((w) => w.replace(/[.'-]/g, '').length >= 2);
   if (n.length < 5 || words.length < 2 || /^[.'-]/.test(n) || /['-]$/.test(n)) return 'Type your first name and last name';
   if (n.length > 80) return 'That name is too long';
   return null;
}

export type ContractBlock =
   | { kind: 'part'; text: string }
   | { kind: 'section'; text: string }
   | { kind: 'text'; text: string }
   | { kind: 'list'; items: string[] };

/**
 * The contract text as blocks to draw: "# " a part title, "## " a section title, "- " list items (lines in a row
 * make one list), anything else a paragraph; a blank line ends a paragraph. Nothing in the text is ever treated
 * as HTML.
 */
export function contractBlocks(body: string): ContractBlock[] {
   const blocks: ContractBlock[] = [];
   let para: string[] = [];
   const endPara = () => {
      if (para.length) blocks.push({ kind: 'text', text: para.join(' ') });
      para = [];
   };
   for (const raw of body.replace(/\r/g, '').split('\n')) {
      const line = raw.trim();
      if (!line) {
         endPara();
      } else if (line.startsWith('## ')) {
         endPara();
         blocks.push({ kind: 'section', text: line.slice(3).trim() });
      } else if (line.startsWith('# ')) {
         endPara();
         blocks.push({ kind: 'part', text: line.slice(2).trim() });
      } else if (line.startsWith('- ')) {
         endPara();
         const last = blocks[blocks.length - 1];
         if (last?.kind === 'list') last.items.push(line.slice(2).trim());
         else blocks.push({ kind: 'list', items: [line.slice(2).trim()] });
      } else {
         para.push(line);
      }
   }
   endPara();
   return blocks;
}

/** "20 Dec 2026, 6:24 PM" in Philippine time, for "Signed on …". */
export function signedWhen(iso: string): string {
   const at = new Date(iso);
   if (Number.isNaN(at.getTime())) return '';
   const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', day: 'numeric', month: 'short', year: 'numeric' }).format(at);
   const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(at);
   return `${day}, ${time}`;
}

/** Sample mode: the board after she signed (taps change local state only). */
export function applyLocalSignature(board: FollowUpBoard, name: string, now: Date = new Date()): FollowUpBoard {
   if (!board.contract) return board;
   return {
      ...board,
      contract_needed: false,
      contract: { ...board.contract, signed: true, signed_name: tidyName(name), signed_at: now.toISOString(), sha256: null }
   };
}

export function callLink(row: Pick<FollowUpRow, 'phone' | 'whatsapp'>): string | null {
   const digits = (row.phone ?? row.whatsapp ?? '').replace(/\D/g, '');
   return digits.length >= 8 ? `tel:+${digits}` : null;
}

/** $22.00 */
export const usd = (n: number) => `$${n.toFixed(2)}`;

/** "Dec 22" from YYYY-MM-DD (read as a calendar day, so no time zone shift). */
export function shortDay(day: string): string {
   if (!day) return '';
   return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export interface FollowUpMessageOption {
   id: string;
   label: string;
   text: string;
}

/**
 * The number may not be theirs: not confirmed, or she found it was wrong. Then nothing may name a loan or money.
 */
export function numberIsSafe(row: Pick<FollowUpRow, 'whatsapp_verified' | 'last_result' | 'wrong_number'>): boolean {
   return row.whatsapp_verified && !row.wrong_number && row.last_result !== 'wrong_number';
}

/** "today" / "tomorrow" / "in 3 days" from days_left. */
export function dueWhen(daysLeft: number): string {
   if (daysLeft <= 0) return 'today';
   return daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`;
}

const dollars = (n: number) => (Number.isInteger(n) ? `$${n}` : usd(n));

/** "Referred by Mahjid" / "Not from Mahjid", or null when the server did not say. Team only, never in a message. */
export const mahjidLabel = (byMahjid: boolean | undefined): string | null =>
   byMahjid === undefined ? null : byMahjid ? 'Referred by Mahjid' : 'Not from Mahjid';

/** "1 week for $1 or 1 month for $3", or null when they can't extend now. */
export function extendChoices(row: Pick<FollowUpRow, 'extend'>): string | null {
   const { week, month } = row.extend ?? { week: null, month: null };
   const parts = [week && `1 week for ${dollars(week.fee)}`, month && `1 month for ${dollars(month.fee)}`].filter(Boolean);
   return parts.length ? parts.join(' or ') : null;
}

/** What each choice means, for her: "1 week: +$1, pays $17.50 by Jan 2". */
export function extendDetails(row: Pick<FollowUpRow, 'extend'>): string[] {
   const line = (name: string, c: FollowUpExtendChoice | null | undefined) =>
      c ? [`${name}: +${dollars(c.fee)}, pays ${usd(c.owedAfter)} by ${shortDay(c.newDueOn)}`] : [];
   return [...line('1 week', row.extend?.week), ...line('1 month', row.extend?.month)];
}

/**
 * Ready messages she can send or copy, for each tab. Plain: never a limit, a raise or a threat. The first one is
 * what the main WhatsApp button sends. A number that may not be theirs gets only the neutral hello.
 * The Taglish wording is kept exactly as written (not checked by a native speaker yet).
 */
export function followUpMessages(row: FollowUpRow, kind: FollowUpKind): FollowUpMessageOption[] {
   const name = row.first_name || 'there';
   if (!numberIsSafe(row)) {
      return [{ id: 'hello', label: 'Hello', text: `Hi ${name}, this is the Moodeng team. Can we talk about your Moodeng account?` }];
   }
   const owed = usd(row.owed);
   const date = shortDay(row.due_date);
   if (kind === 'overdue') {
      return [
         {
            id: 'reminder',
            label: 'Reminder',
            text: `Hi ${name}, this is the Moodeng team. Your payment of ${owed} was due on ${date}. Can you pay today at moodeng.app?`
         },
         {
            id: 'ask_day',
            label: 'Ask what day',
            text: `Hi ${name}, this is the Moodeng team. Your payment of ${owed} is late. Is everything okay? Tell me what day you can pay and I will note it.`
         },
         {
            id: 'taglish',
            label: 'Taglish',
            text: `Hi ${name}, Moodeng team po ito. Due na po yung ${owed} ninyo noong ${date}. Kailan po kayo makakabayad? Pwede po magbayad sa moodeng.app. Salamat po!`
         }
      ];
   }
   if (kind === 'soon') {
      const choices = extendChoices(row);
      return [
         {
            id: 'reminder',
            label: 'Reminder',
            text: `Hi ${name}, this is the Moodeng team. A reminder: your payment of ${owed} is due on ${date}. You can pay at moodeng.app`
         },
         {
            id: 'offer_help',
            label: 'Offer help',
            text: `Hi ${name}, this is the Moodeng team. Your payment of ${owed} is due ${dueWhen(row.days_left)}. Do you need help with how to pay?`
         },
         {
            id: 'taglish',
            label: 'Taglish',
            text: `Hi ${name}, Moodeng team po ito. Paalala lang po: due po yung ${owed} ninyo sa ${date}. Pwede po magbayad sa moodeng.app. Salamat po!`
         },
         ...(choices
            ? [
                 {
                    id: 'extend',
                    label: "If they can't pay on time",
                    text: `Hi ${name}, this is the Moodeng team. If you can't pay by ${date}, you can extend: ${choices}. Open moodeng.app, find "Can't pay on time?" and tap "Extend my due date". Please do it by ${date}.`
                 }
              ]
            : [])
      ];
   }
   return [
      {
         id: 'welcome',
         label: 'Welcome',
         text: `Hi ${name}, this is the Moodeng team. Your loan is ready in your Moodeng wallet. Do you need help to cash it out?`
      },
      {
         id: 'offer_help',
         label: 'Offer help',
         text: `Hi ${name}, this is the Moodeng team. Your loan is in your Moodeng wallet. Do you need help to cash out?`
      },
      {
         id: 'taglish',
         label: 'Taglish',
         text: `Hi ${name}, Moodeng team po ito. Nasa Moodeng wallet na po yung loan ninyo. Kailangan niyo po ba ng tulong mag-cash out?`
      }
   ];
}

/** The message the main WhatsApp button sends (the first ready message). */
export function followUpMessage(row: FollowUpRow, kind: FollowUpKind): string {
   return followUpMessages(row, kind)[0].text;
}

/**
 * What she can read out on a call, or null when the number may not be theirs (then she checks who it is first and
 * says nothing about money).
 */
export function callLines(row: FollowUpRow, kind: FollowUpKind): string[] | null {
   if (!numberIsSafe(row)) return null;
   const name = row.first_name || 'there';
   const lines = [`Hi, am I talking to ${name}? This is the Moodeng team.`];
   if (kind === 'overdue') {
      lines.push(`Your payment of ${usd(row.owed)} was due on ${shortDay(row.due_date)}.`, 'What day can you pay?');
   } else if (kind === 'soon') {
      lines.push(`Your payment of ${usd(row.owed)} is due ${dueWhen(row.days_left)}.`, 'What day can you pay?');
      const choices = extendChoices(row);
      if (choices) lines.push(`If they can't pay on time: You can extend in the app, ${choices}.`);
   } else {
      lines.push('Your loan is in your Moodeng wallet. Do you need help to cash out?');
   }
   return lines;
}

/** https://wa.me/<digits>?text=<text>, or null when there is no number. */
export function whatsAppTextLink(row: Pick<FollowUpRow, 'whatsapp'>, text: string): string | null {
   const digits = (row.whatsapp ?? '').replace(/\D/g, '');
   if (digits.length < 8) return null;
   return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** https://wa.me/<digits>?text=… with the first ready message, or null when there is no number. */
export function whatsAppLink(row: FollowUpRow, kind: FollowUpKind): string | null {
   return whatsAppTextLink(row, followUpMessage(row, kind));
}

/** "+63 917 000 0011" for a Philippine number; any other number as "+<digits>". */
export function prettyPhone(digits: string): string {
   const d = digits.replace(/\D/g, '');
   const ph = /^63(\d{3})(\d{3})(\d{4})$/.exec(d);
   if (ph) return `+63 ${ph[1]} ${ph[2]} ${ph[3]}`;
   return `+${d}`;
}

const NOTE_MAX = 120;

/**
 * The short summary under the fact line: "Repaid 3 loans before, 1 late · Borrowed $15.00 on Dec 5 · Paid $5.00
 * so far · Due day moved once", then her own last note when she has one. New cards skip "Borrowed" (the fact line
 * already says when they were funded).
 */
export function summaryFacts(row: FollowUpRow, kind: FollowUpKind): string | null {
   const parts: string[] = [];
   // With several open loans at once, "First loan" and one "Borrowed" amount would not match the card.
   const one = row.loans <= 1;
   if (row.loans_repaid <= 0) {
      if (one) parts.push('First loan');
   } else {
      const n = row.loans_repaid;
      const late = row.loans_repaid_late > 0 ? `, ${row.loans_repaid_late} late` : '';
      parts.push(`Repaid ${n} ${n === 1 ? 'loan' : 'loans'} before${late}`);
   }
   if (one && kind !== 'new' && row.borrowed_date && row.borrowed_amount > 0) {
      parts.push(`Borrowed ${usd(row.borrowed_amount)} on ${shortDay(row.borrowed_date)}`);
   }
   if (row.paid_so_far > 0.005) parts.push(`Paid ${usd(row.paid_so_far)} so far`);
   if (row.extensions > 0) parts.push(row.extensions === 1 ? 'Due day moved once' : `Due day moved ${row.extensions} times`);
   return parts.length ? parts.join(' · ') : null;
}

/** The last note about this person: "Your note (Dec 26): …", or null. */
export function noteLine(row: FollowUpRow): string | null {
   const note = row.my_last_note?.replace(/\s+/g, ' ').trim();
   if (!note) return null;
   // Cut by whole characters, so an emoji is never split in half.
   const chars = Array.from(note);
   const cut = chars.length > NOTE_MAX ? `${chars.slice(0, NOTE_MAX).join('').trimEnd()}…` : note;
   const day = row.my_last_note_at ? ` (${shortDay(manilaDay(new Date(row.my_last_note_at)))})` : '';
   return `${row.note_by && row.note_by !== 'You' ? `${row.note_by}'s` : 'Your'} note${day}: ${cut}`;
}

/** Both together, in the order they were always shown. */
export const summaryLines = (row: FollowUpRow, kind: FollowUpKind): string[] =>
   [summaryFacts(row, kind), noteLine(row)].filter((l): l is string => l !== null);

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

/**
 * The same fact in parts, for a row with the amount on the right (the /affiliate look): the amount, a short "when"
 * for the pill, and a small line under the name.
 */
export function rowParts(row: FollowUpRow, kind: FollowUpKind): { amount: string; when: string; sub: string | null } {
   if (kind === 'overdue') {
      return {
         amount: usd(row.owed),
         when: `${row.days_late} ${row.days_late === 1 ? 'day' : 'days'} late`,
         sub: row.due_date ? `Was due ${shortDay(row.due_date)}` : null
      };
   }
   if (kind === 'soon') {
      const when = row.days_left <= 0 ? 'Due today' : row.days_left === 1 ? 'Due tomorrow' : `Due in ${row.days_left} days`;
      return { amount: usd(row.owed), when, sub: row.due_date ? `Due ${shortDay(row.due_date)}` : null };
   }
   return { amount: usd(row.amount), when: `Funded ${fundedAgo(row.funded_date)}`, sub: 'Not cashed out yet' };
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

/** Today in Manila, YYYY-MM-DD (the server counts days, tries and promise days in Manila). */
export function manilaDay(at: Date = new Date()): string {
   return at.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
}

/** YYYY-MM-DD plus n calendar days. */
export function addDays(day: string, n: number): string {
   const t = Date.parse(`${day}T00:00:00Z`);
   if (Number.isNaN(t)) return '';
   return new Date(t + n * 86_400_000).toISOString().slice(0, 10);
}

/** Calendar days from `from` to `to` (both YYYY-MM-DD). */
function dayDiff(from: string, to: string): number {
   return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** "today" / "yesterday" / "3 days ago" for an ISO time, in Manila days. */
export function contactAgo(iso: string, now: Date = new Date()): string {
   const days = Math.max(0, dayDiff(manilaDay(new Date(iso)), manilaDay(now)));
   if (days === 0) return 'today';
   return days === 1 ? 'yesterday' : `${days} days ago`;
}

/** "10:15 AM" in Manila (UTC+8, no summer time). */
export function manilaTime(iso: string): string {
   const at = new Date(iso);
   const h = manilaHour(at);
   return `${h % 12 || 12}:${String(at.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const RESULT_WORDS: Record<FollowUpResult, string> = {
   no_answer: 'No answer',
   will_pay: 'Will pay',
   cant_pay: "Can't pay",
   wrong_number: 'Wrong number',
   talked: 'Talked'
};

/** "Will pay Dec 24", "No answer", ... */
export function resultWords(result: FollowUpResult, promiseDate: string | null = null): string {
   if (result === 'will_pay' && promiseDate) return `Will pay ${shortDay(promiseDate)}`;
   return RESULT_WORDS[result];
}

// "Log a contact" (logged) may be a message sent another way, so it is "Contacted"; only a Call tap is "Called".
const channelVerb = (c: FollowUpChannel | null): string => {
   if (c === 'whatsapp' || c === 'facebook') return 'Messaged';
   return c === 'logged' ? 'Contacted' : 'Called';
};

export interface FollowUpContactLine {
   /** The main line, e.g. "Called today · Will pay Dec 24". */
   text: string;
   /** Overdue colour: they said a day that has passed and are still on the list, or the number is wrong. */
   warn: boolean;
   /** She has not said what happened yet. */
   needsResult: boolean;
   /** The server still takes a result for that contact (within 7 days): show "Add what happened". */
   canAddResult: boolean;
   /** A second small line (several days with no answer), or null. */
   hint: string | null;
}

/** What the card says about her contacts with this person; null when she never contacted them. */
export function contactLine(row: FollowUpRow, now: Date = new Date()): FollowUpContactLine | null {
   if (!row.last_contact_at) return null;
   const today = manilaDay(now);
   const ago = contactAgo(row.last_contact_at, now);
   // Calling again this evening: the hour of the first try helps.
   const when = row.call_again && ago === 'today' ? `today at ${manilaTime(row.last_contact_at)}` : ago;
   const result = row.last_result;
   if (result === 'wrong_number' || row.wrong_number) {
      return { text: 'Wrong number: tell the team', warn: true, needsResult: false, canAddResult: false, hint: null };
   }
   if (result === 'will_pay' && row.last_promise_date && row.last_promise_date < today) {
      return {
         text: `Said ${shortDay(row.last_promise_date)}, not paid yet`,
         warn: true,
         needsResult: false,
         canAddResult: false,
         hint: null
      };
   }
   let text: string;
   if (row.tries >= 2) {
      // Only the first letter goes down ("Will pay Dec 24" → "will pay Dec 24"): the month keeps its capital.
      const words = result ? resultWords(result, row.last_promise_date) : channelVerb(row.last_channel);
      const last = words.charAt(0).toLowerCase() + words.slice(1);
      text = `Tried ${row.tries} times · last: ${last} (${when})`;
   } else {
      text = `${channelVerb(row.last_channel)} ${when}${result ? ` · ${resultWords(result, row.last_promise_date)}` : ''}`;
   }
   let hint: string | null = null;
   if (result === 'no_answer' && row.stuck_days) {
      const hasFacebook = !!(row.facebook_url || row.facebook_name);
      hint = `No answer on ${row.stuck_days} days.${hasFacebook ? ' Try a Facebook message.' : ''}`;
   }
   // The server takes a result for 7 days after the contact (a little margin for a slow phone clock).
   const canAddResult = !result && now.getTime() - Date.parse(row.last_contact_at) < 7 * 86_400_000 - 600_000;
   return { text, warn: false, needsResult: !result, canAddResult, hint };
}

/** What they said on Messenger, unless somebody here heard from them about paying after that. */
export function saidNow(row: FollowUpRow): FollowUpSaid | null {
   if (!row.said) return null;
   const heard = row.last_result === 'will_pay' || row.last_result === 'talked';
   return heard && row.last_contact_at && Date.parse(row.last_contact_at) >= Date.parse(row.said.said_at) ? null : row.said;
}

/** The pay day that counts now: the newest one they gave, on Messenger or to the helper. Null = none. */
export function promiseDay(row: FollowUpRow): string | null {
   const said = saidNow(row);
   if (said && said.kind !== 'will_pay') return null;
   return said?.day ?? (row.last_result === 'will_pay' ? row.last_promise_date : null);
}

/** The line on the card for what they said on Messenger, or null. */
export function saidLine(row: FollowUpRow, now: Date = new Date()): { text: string; warn: boolean } | null {
   const said = saidNow(row);
   if (!said) return null;
   if (said.kind === 'says_paid') return { text: 'Says on Messenger: already paid. The team checks it', warn: false };
   if (said.kind === 'cant_yet') return { text: 'Said on Messenger: can’t pay yet', warn: false };
   if (!said.day) return { text: 'Said on Messenger: will pay, no day', warn: false };
   const today = manilaDay(now);
   if (said.day < today) return { text: `Said on Messenger: will pay ${shortDay(said.day)}. Not paid yet`, warn: true };
   return { text: `Said on Messenger: will pay ${said.day === today ? 'today' : shortDay(said.day)}`, warn: false };
}

/** "by Ana" / "by you" for the contact line on an admin's page; null on a helper's page. */
export function contactBy(row: FollowUpRow): string | null {
   if (!row.last_by || !row.last_contact_at) return null;
   // The wrong-number line can come from an older contact by someone else: name nobody then.
   if (row.wrong_number && row.last_result !== 'wrong_number') return null;
   return row.last_by === 'You' ? 'by you' : `by ${row.last_by}`;
}

/** The second call of the day: from 5 PM, and never after 8 PM (Manila). */
const CALLS_FROM = 8;
const EVENING_FROM = 17;
const EVENING_UNTIL = 20;
const manilaHour = (at: Date): number => (at.getUTCHours() + 8) % 24;

/** It is evening-call time in Manila, so "Call again this evening" goes first. */
export function isEveningCallTime(now: Date = new Date()): boolean {
   const h = manilaHour(now);
   return h >= EVENING_FROM && h < EVENING_UNTIL;
}

/** A call missed before 3 PM (Manila) comes back in the evening (as in app_private.followup_call_again). */
export const missedCallComesBack = (now: Date = new Date()): boolean => manilaHour(now) < 15;

/** Calls start at 8 AM at the earliest and stop at 8 PM (Manila). Null when it is fine to call. */
export function badCallTime(now: Date = new Date()): 'late' | 'early' | null {
   const h = manilaHour(now);
   if (h >= EVENING_UNTIL) return 'late';
   return h < CALLS_FROM ? 'early' : null;
}

export type FollowUpSection = 'unsaved' | 'broken' | 'top' | 'team' | 'evening' | 'waiting' | 'done_today';

/**
 * Where a card sits in its tab. Recomputed on every load, nothing is stored:
 * - unsaved: called today, no result saved yet
 * - waiting: they said a pay day that is today or ahead (to a helper, or on Messenger)
 * - evening: a call was missed earlier today (until 8 PM)
 * - done_today: contacted today
 * - team: a wrong number, or no answer on 3 days (the server puts them back after a week)
 * - broken: the pay day they said has passed
 * - top: everyone else
 */
export function cardSection(row: FollowUpRow, now: Date = new Date()): FollowUpSection {
   const today = manilaDay(now);
   if (row.open_call_id && row.contacted_today && !row.last_result && !row.wrong_number) return 'unsaved';
   const promised = promiseDay(row);
   if (promised && promised >= today) return 'waiting';
   if (row.call_again && row.contacted_today && !row.wrong_number && manilaHour(now) < EVENING_UNTIL) return 'evening';
   if (row.contacted_today) return 'done_today';
   if (row.wrong_number || row.stuck_days) return 'team';
   if (promised) return 'broken';
   return 'top';
}

/** The tab's rows split by section, each keeping the server's order. */
export function splitRows(rows: FollowUpRow[], now: Date = new Date()): Record<FollowUpSection, FollowUpRow[]> {
   const out: Record<FollowUpSection, FollowUpRow[]> = {
      unsaved: [],
      broken: [],
      top: [],
      team: [],
      evening: [],
      waiting: [],
      done_today: []
   };
   for (const r of rows) out[cardSection(r, now)].push(r);
   return out;
}

/** People due soon are contacted from this many days before their due day (George 2026-12-22). Earlier can wait. */
export const SOON_CONTACT_DAYS = 3;
export const canWait = (row: Pick<FollowUpRow, 'days_left'>, kind: FollowUpKind): boolean =>
   kind === 'soon' && row.days_left > SOON_CONTACT_DAYS;

/** What is left today on one list: people to contact now (not the ones who can wait), and people already contacted. */
export function todayCounts(rows: FollowUpRow[], kind: FollowUpKind, now: Date = new Date()): { left: number; done: number } {
   const s = splitRows(rows, now);
   const dueNow = s.top.filter((r) => !canWait(r, kind)).length;
   return { left: s.unsaved.length + s.broken.length + dueNow + s.evening.length, done: s.done_today.length };
}

/**
 * Her whole day: the three lists together. Drives the ring on top of the page. Done = contacted today and nothing left
 * to do now: also who gave a day (they wait for it) and who goes to the team after today's try.
 */
export function dayTotals(
   board: Pick<FollowUpBoard, 'overdue' | 'due_soon' | 'new_funded'>,
   now: Date = new Date()
): { left: number; done: number } {
   const lists: [FollowUpRow[], FollowUpKind][] = [
      [board.overdue, 'overdue'],
      [board.due_soon, 'soon'],
      [board.new_funded, 'new']
   ];
   let left = 0;
   let done = 0;
   for (const [rows, kind] of lists) {
      left += todayCounts(rows, kind, now).left;
      const s = splitRows(rows, now);
      done += s.done_today.length + [...s.waiting, ...s.team].filter((r) => r.contacted_today).length;
   }
   return { left, done };
}

/** One-tap days for "Will pay": today, tomorrow, and the next two pay days (the 15th and the 30th). */
export function quickPayDays(today: string): { day: string; label: string }[] {
   const days = [
      { day: today, label: 'Today' },
      { day: addDays(today, 1), label: 'Tomorrow' }
   ];
   for (let i = 2; i <= 40 && days.length < 4; i++) {
      const day = addDays(today, i);
      // February has no 30th: its last day is the pay day.
      const lastOfFebruary = day.slice(5, 7) === '02' && addDays(day, 1).endsWith('-01');
      if (day.endsWith('-15') || day.endsWith('-30') || lastOfFebruary) days.push({ day, label: shortDay(day) });
   }
   return days;
}

/** Finds people by any part of a name, @username or number ("0917…" and "+63 917…" both work). Under 2 letters: nobody. */
export function findRows(rows: FollowUpRow[], query: string): FollowUpRow[] {
   const q = query.trim().toLowerCase().replace(/^@/, '');
   if (q.length < 2) return [];
   const digits = /^[\d\s()+-]+$/.test(q) ? q.replace(/\D/g, '').replace(/^0+/, '') : '';
   return rows.filter(
      (r) =>
         [r.full_name, r.first_name, r.username, r.facebook_name].some((t) => t?.toLowerCase().includes(q)) ||
         (digits.length >= 3 && [r.phone, r.whatsapp].some((t) => t?.includes(digits)))
   );
}

/** 95 → "95%", 90.5 → "90.5%". */
const pctText = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

/** The pay box for one month: a headline and the small lines (each only when that part is on). */
export function payLines(m: FollowUpPayMonth, finished = false): { headline: string; lines: string[] } {
   const headline = finished
      ? `Last month: ${usd(m.payable)}`
      : `This month so far: ${usd(m.payable)}${m.cap > 0 ? ` of ${usd(m.cap)}` : ''}`;
   const lines: string[] = [];
   if (m.fixed > 0) lines.push(`Fixed: ${usd(m.fixed)}`);
   if (m.per_loan_rate > 0) {
      lines.push(`Repaid after your contact: ${m.loans} × ${usd(m.per_loan_rate)} = ${usd(m.per_loan_total)}`);
   }
   if (m.bonus_rate > 0) {
      let state: string;
      if (m.on_time_pct === null) state = finished ? 'no loans were due' : 'no loans due yet';
      else if (m.bonus_on_track)
         state = finished ? `earned (${pctText(m.on_time_pct)})` : `on track (${pctText(m.on_time_pct)}), added when the month ends`;
      else
         state = `${finished ? 'missed' : 'not yet'} (${pctText(m.on_time_pct)}, ${finished ? 'needed' : 'needs'} ${pctText(m.on_time_target)})`;
      lines.push(`On-time bonus ${usd(m.bonus_rate)}: ${state}`);
   }
   if (m.backlog_pct > 0) {
      lines.push(`Old overdue loans: ${pctText(m.backlog_pct)} of ${usd(m.backlog_recovered)} = ${usd(m.backlog_total)}`);
   }
   if (m.cap > 0 && m.total > m.cap + 0.005) lines.push(`Capped at ${usd(m.cap)}`);
   return { headline, lines };
}

/** When pay is off: only counts. */
export function doneCountsLine(c: FollowUpDoneCounts): string {
   const n = c.contacted_on_time + c.contacted_late;
   return `Repaid after your contact this month: ${n} (${c.contacted_on_time} on time, ${c.contacted_late} late)`;
}

/** "Called · Dec 20, 3:15 PM" for the Log tab (Manila time). */
export function logWhen(e: FollowUpLogEntry): string {
   const at = new Date(e.created_at).toLocaleString('en-US', {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
   });
   return `${channelVerb(e.channel)} · ${at}`;
}

/* Sample mode (/follow-up-preview): taps and Save change local state only. */

/** A contact logged on the page, applied to the local board (sample mode). */
export function applyLocalContact(
   board: FollowUpBoard,
   key: string,
   channel: FollowUpChannel,
   list: FollowUpKind,
   id: number,
   now: Date = new Date()
): FollowUpBoard {
   const iso = now.toISOString();
   let name = 'Friend';
   const touch = (r: FollowUpRow): FollowUpRow => {
      if (r.key !== key) return r;
      name = r.full_name || r.first_name;
      return {
         ...r,
         last_contact_at: iso,
         last_channel: channel,
         last_result: null,
         last_promise_date: null,
         last_contact_id: id,
         contacts: r.contacts + 1,
         tries: r.contacted_today ? r.tries : r.tries + 1,
         contacted_today: true,
         call_again: r.call_again && channel !== 'call',
         open_call_id: channel === 'call' ? id : r.open_call_id
      };
   };
   const next = {
      ...board,
      overdue: board.overdue.map(touch),
      due_soon: board.due_soon.map(touch),
      new_funded: board.new_funded.map(touch)
   };
   const entry: FollowUpLogEntry = {
      id,
      name,
      channel,
      list,
      result: null,
      promise_date: null,
      note: null,
      created_at: iso,
      repaid_after: false
   };
   return { ...next, log: [entry, ...board.log].slice(0, 30) };
}

/** A result saved on the page, applied to the local board (sample mode). */
export function applyLocalResult(
   board: FollowUpBoard,
   id: number,
   result: FollowUpResult,
   promiseDate: string | null,
   note: string | null,
   now: Date = new Date()
): FollowUpBoard {
   const promise = result === 'will_pay' ? promiseDate : null;
   const kept = note?.trim() || null;
   const touch = (r: FollowUpRow): FollowUpRow => {
      if (r.last_contact_id !== id && r.open_call_id !== id) return r;
      const next = {
         ...r,
         open_call_id: null,
         last_result: result,
         last_promise_date: promise,
         wrong_number: r.wrong_number || result === 'wrong_number'
      };
      return kept ? { ...next, my_last_note: kept, my_last_note_at: r.last_contact_at ?? now.toISOString() } : next;
   };
   return {
      ...board,
      overdue: board.overdue.map(touch),
      due_soon: board.due_soon.map(touch),
      new_funded: board.new_funded.map(touch),
      log: board.log.map((e) => (e.id === id ? { ...e, result, promise_date: promise, note: note?.trim() || null } : e))
   };
}

/**
 * Live mode, right after she saves "Wrong number": mark the card at once, before the fresh list arrives, so the
 * open Messages panel stops offering texts that name the debt.
 */
export function markWrongNumber(board: FollowUpBoard, key: string): FollowUpBoard {
   const touch = (r: FollowUpRow): FollowUpRow => (r.key === key ? { ...r, wrong_number: true, last_result: 'wrong_number' } : r);
   return { ...board, overdue: board.overdue.map(touch), due_soon: board.due_soon.map(touch), new_funded: board.new_funded.map(touch) };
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
   phone: r.whatsapp ?? null,
   last_contact_at: null,
   last_channel: null,
   last_result: null,
   last_promise_date: null,
   last_contact_id: null,
   contacts: 0,
   tries: 0,
   contacted_today: false,
   loans_repaid: 0,
   loans_repaid_late: 0,
   borrowed_date: '',
   borrowed_amount: 0,
   paid_so_far: 0,
   extensions: 0,
   my_last_note: null,
   my_last_note_at: null,
   wrong_number: false,
   ...r
});

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const sampleToday = manilaDay();

/** A made-up agreement for /follow-up-preview. The real text lives in the database, not here. */
export const FOLLOW_UP_SAMPLE_CONTRACT: FollowUpContract = {
   version: 1,
   title: 'Work and confidentiality agreement',
   body: [
      'This agreement is between Sample Company LLC ("we") and you, the person who signs below with the account @sample.helper. It starts on 1 January 2030.',
      '# Part A: The work',
      '## 1. What you do',
      'You help borrowers pay on time. You use the Follow-ups page, which shows three lists:',
      '- Overdue: people whose payment day has passed.',
      '- Due soon: people whose payment is due in the next 10 days.',
      '- New: people who were just funded and have not cashed out yet.',
      '## 2. Pay',
      'Your pay for a month is made of the parts below. Together they are never more than US$ 100 in one month.',
      '- Fixed pay: US$ 40 a month.',
      '- Per repaid loan: US$ 0.75.',
      '# Part B: Confidentiality',
      '## 3. What is confidential',
      'Everything you see or learn through this work that is not public.'
   ].join('\n\n'),
   sha256: 'sample',
   company_signer: 'Sam Sample, Director, Sample Company LLC',
   signed: true,
   signed_name: 'Hana Sample Helper',
   signed_at: hoursAgo(26)
};

export const FOLLOW_UP_SAMPLE: FollowUpBoard = {
   allowed: true,
   contract_needed: false,
   contract: FOLLOW_UP_SAMPLE_CONTRACT,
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
         days_late: 3,
         // Tried 3 days, no answer.
         last_contact_at: hoursAgo(24),
         last_channel: 'call',
         last_result: 'no_answer',
         last_contact_id: 9001,
         contacts: 4,
         tries: 3,
         stuck_days: 3,
         by_mahjid: true,
         loans_repaid: 3,
         loans_repaid_late: 1,
         borrowed_date: '2026-11-17',
         borrowed_amount: 20,
         my_last_note: 'Rang twice',
         my_last_note_at: hoursAgo(24)
      }),
      sampleRow({
         key: 's-o2',
         first_name: 'Mocky',
         full_name: 'Mocky Placeholder-Delacruz',
         username: 'mockyplaceholderdelacruz',
         facebook_name: 'Mocky Placeholder',
         owed: 16.5,
         due_date: '2026-12-19',
         days_late: 1,
         by_mahjid: false,
         borrowed_date: '2026-11-19',
         borrowed_amount: 15,
         // Wrote it on Messenger; the day is over.
         said: { kind: 'will_pay', day: addDays(sampleToday, -1), said_at: hoursAgo(40) }
      }),
      sampleRow({
         key: 's-o3',
         first_name: 'Nemo',
         full_name: 'Nemo Nocontact',
         username: 'nemo.nc',
         owed: 33,
         due_date: '2026-12-10',
         days_late: 10,
         loans_repaid: 1,
         borrowed_date: '2026-11-10',
         borrowed_amount: 35,
         paid_so_far: 5,
         extensions: 1,
         team_note: 'Asked for more days until the 22nd, no reply since.'
      }),
      sampleRow({
         key: 's-o4',
         first_name: 'Promisa',
         full_name: 'Promisa Pastday',
         whatsapp: '639170000006',
         whatsapp_verified: true,
         owed: 16.5,
         due_date: '2026-12-15',
         days_late: 5,
         // Said a day that has passed.
         last_contact_at: hoursAgo(72),
         last_channel: 'call',
         last_result: 'will_pay',
         last_promise_date: addDays(sampleToday, -1),
         last_contact_id: 9002,
         contacts: 1,
         tries: 1,
         loans_repaid: 2,
         borrowed_date: '2026-11-15',
         borrowed_amount: 15,
         extensions: 2,
         my_last_note: 'Gets paid on the 15th and the 30th. Asked us to message, not call, during work hours.',
         my_last_note_at: hoursAgo(72)
      }),
      sampleRow({
         key: 's-o5',
         first_name: 'Wronga',
         full_name: 'Wronga Numberly',
         whatsapp: '639170000007',
         whatsapp_verified: true,
         owed: 22,
         due_date: '2026-12-16',
         days_late: 4,
         last_contact_at: hoursAgo(48),
         last_channel: 'call',
         wrong_number: true,
         last_result: 'wrong_number',
         last_contact_id: 9003,
         contacts: 1,
         tries: 1,
         loans_repaid: 1,
         borrowed_date: '2026-11-16',
         borrowed_amount: 20
      })
   ],
   due_soon: [
      sampleRow({
         key: 's-s0',
         first_name: 'Todaya',
         full_name: 'Todaya Trialname',
         username: 'todaya.t',
         whatsapp: '639170000009',
         whatsapp_verified: true,
         owed: 29,
         due_date: '2026-12-20',
         days_left: 0,
         extend: {
            week: { fee: 1, newDueOn: '2026-12-27', owedAfter: 30 },
            month: { fee: 4, newDueOn: '2027-01-19', owedAfter: 33 }
         },
         loans_repaid: 1,
         borrowed_date: '2026-11-20',
         borrowed_amount: 25
      }),
      sampleRow({
         key: 's-s1',
         first_name: 'Fakey',
         full_name: 'Fakey McExample',
         username: 'fakey',
         whatsapp: '639170000002',
         whatsapp_verified: true,
         owed: 17,
         due_date: '2026-12-22',
         days_left: 2,
         // Contacted today, no result yet.
         last_contact_at: hoursAgo(0.5),
         last_channel: 'whatsapp',
         last_contact_id: 9004,
         contacts: 1,
         tries: 1,
         contacted_today: true,
         loans_repaid: 5,
         borrowed_date: '2026-11-22',
         borrowed_amount: 15
      }),
      sampleRow({
         key: 's-s2',
         first_name: 'Dummy',
         full_name: 'Dummy Demo',
         facebook_url: 'https://www.facebook.com/example.dummy',
         whatsapp: '639170000003',
         owed: 16.5,
         due_date: '2026-12-21',
         days_left: 1,
         // Waiting for their pay day.
         last_contact_at: hoursAgo(26),
         last_channel: 'call',
         last_result: 'will_pay',
         last_promise_date: addDays(sampleToday, 2),
         // Then wrote on Messenger that they pay a day sooner.
         said: { kind: 'will_pay', day: addDays(sampleToday, 1), said_at: hoursAgo(3) },
         last_contact_id: 9005,
         contacts: 1,
         tries: 1,
         loans_repaid: 2,
         loans_repaid_late: 2,
         borrowed_date: '2026-11-21',
         borrowed_amount: 15,
         my_last_note: 'Pay day is Friday',
         my_last_note_at: hoursAgo(26)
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
         days_left: 6,
         loans_repaid: 4,
         borrowed_date: '2026-11-26',
         borrowed_amount: 80,
         paid_so_far: 4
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
         days_left: 29,
         borrowed_date: '2026-12-19',
         borrowed_amount: 20
      })
   ],
   done: {
      this_month: { on_time: 5, late: 2, contacted_on_time: 4, contacted_late: 2 },
      last_month: { on_time: 8, late: 1, contacted_on_time: 7, contacted_late: 1 }
   },
   log: [
      {
         id: 9004,
         name: 'Fakey McExample',
         channel: 'whatsapp',
         list: 'soon',
         result: null,
         promise_date: null,
         note: null,
         created_at: hoursAgo(0.5),
         repaid_after: false
      },
      {
         id: 9001,
         name: 'Testa Sampleton',
         channel: 'call',
         list: 'overdue',
         result: 'no_answer',
         promise_date: null,
         note: 'Rang twice',
         created_at: hoursAgo(24),
         repaid_after: false
      },
      {
         id: 9005,
         name: 'Dummy Demo',
         channel: 'call',
         list: 'soon',
         result: 'will_pay',
         promise_date: addDays(sampleToday, 2),
         note: 'Pay day is Friday',
         created_at: hoursAgo(26),
         repaid_after: false
      },
      {
         id: 9000,
         name: 'Sample Repaidperson',
         channel: 'call',
         list: 'overdue',
         result: 'will_pay',
         promise_date: null,
         note: null,
         created_at: hoursAgo(120),
         repaid_after: true
      }
   ],
   pay: {
      enabled: true,
      this_month: {
         fixed: 40,
         per_loan_rate: 0.75,
         loans: 6,
         per_loan_total: 4.5,
         on_time_pct: 92.3,
         on_time_target: 95,
         bonus_rate: 15,
         bonus_on_track: false,
         bonus_counted: false,
         bonus: 0,
         backlog_pct: 10,
         backlog_recovered: 120,
         backlog_total: 12,
         total: 56.5,
         cap: 100,
         payable: 56.5
      },
      last_month: {
         fixed: 40,
         per_loan_rate: 0.75,
         loans: 8,
         per_loan_total: 6,
         on_time_pct: 96,
         on_time_target: 95,
         bonus_rate: 15,
         bonus_on_track: true,
         bonus_counted: true,
         bonus: 15,
         backlog_pct: 10,
         backlog_recovered: 215,
         backlog_total: 21.5,
         total: 82.5,
         cap: 100,
         payable: 82.5
      }
   },
   viewing: null
};

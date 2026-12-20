// "Call today" page (/admin/call-today; switch telegram_bot_settings.call_queue = off | on, default off; George
// 2026-12-20: a Telegram list is easy to ignore). One row per borrower to call today, the number as one big tap-to-call
// button, and after the call one tap: Reached (with "will pay on" + a note) · No answer · Wrong number. Server:
// call_queue_list() / call_queue_mark() (migration 20261220140000_call_queue.sql), which checks who may use it and
// everything else again. Nothing here messages a borrower or moves a due date.
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type CallKind = 'asked' | 'promised' | 'silent';
export type CallLine = 'messenger' | 'whatsapp' | 'call';
export type CallOutcome = 'reached' | 'no_answer' | 'wrong_number';

export type CallRow = {
   kind: CallKind;
   loan_id: string;
   user_id: string;
   /** First name + last initial ("Ana R."). */
   name: string;
   username: string | null;
   owed: number;
   /** Negative before the due day ("asked for a call" can come before it). */
   days_late: number;
   /** +63…, or null = "No number". */
   phone: string | null;
   night: boolean;
   /** The line they check most (the reach card), or null. */
   prefer: CallLine | null;
   messenger: boolean;
   whatsapp: boolean;
   tried: number;
   /** "promised" rows: the day they promised on the earlier call. */
   promised_on: string | null;
};
export type CallQueueState = { allowed: boolean; on: boolean; rows: CallRow[] };
export const CALL_QUEUE_CLOSED: CallQueueState = { allowed: false, on: false, rows: [] };

const KINDS: readonly CallKind[] = ['asked', 'promised', 'silent'];
const LINES: readonly CallLine[] = ['messenger', 'whatsapp', 'call'];
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const num = (v: unknown) =>
   typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null;

/** Pure: a server reply as the page's state; anything odd = closed. */
export const callQueueStateFrom = (v: unknown): CallQueueState => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
   if (!o || o.allowed !== true) return CALL_QUEUE_CLOSED;
   if (o.on !== true) return { allowed: true, on: false, rows: [] };
   const rows = Array.isArray(o.rows)
      ? (o.rows as Array<Record<string, unknown>>).flatMap((r): CallRow[] => {
           const loan = str(r?.loan_id);
           const user = str(r?.user_id);
           const kind = (KINDS as readonly unknown[]).includes(r?.kind) ? (r.kind as CallKind) : null;
           if (!loan || !user || !kind) return [];
           return [
              {
                 kind,
                 loan_id: loan,
                 user_id: user,
                 name: str(r.name) ?? 'Someone',
                 username: str(r.username),
                 owed: num(r.owed) ?? 0,
                 days_late: num(r.days_late) ?? 0,
                 phone: typeof r.phone === 'string' && /^\+[0-9]{8,15}$/.test(r.phone) ? r.phone : null,
                 night: r.night === true,
                 prefer: (LINES as readonly unknown[]).includes(r.prefer) ? (r.prefer as CallLine) : null,
                 messenger: r.messenger === true,
                 whatsapp: r.whatsapp === true,
                 tried: Math.max(0, Math.trunc(num(r.tried) ?? 0)),
                 promised_on: str(r.promised_on)
              }
           ];
        })
      : [];
   return { allowed: true, on: true, rows };
};

/** Never throws: any failure = closed (the page says it could not load). */
export async function loadCallQueue(): Promise<CallQueueState | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('call_queue_list' as never);
      return error ? null : callQueueStateFrom(data);
   } catch {
      return null;
   }
}

export type MarkStatus = 'saved' | 'off' | 'closed' | 'error';
/** Never throws. */
export async function markCall(
   loanId: string,
   outcome: CallOutcome,
   promisedOn?: string | null,
   note?: string | null
): Promise<MarkStatus> {
   if (outcome === 'reached' && !promisedOn) return 'error';
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'call_queue_mark' as never,
         {
            p_loan: loanId,
            p_outcome: outcome,
            p_promised_on: outcome === 'reached' ? promisedOn : null,
            p_note: note?.trim() || null
         } as never
      );
      if (error) return 'error';
      return data === 'saved' || data === 'off' || data === 'closed' ? data : 'error';
   } catch {
      return 'error';
   }
}

// ---- Pure helpers for the page ----

const LINE_NAME: Record<CallLine, string> = { messenger: 'Messenger', whatsapp: 'WhatsApp', call: 'Phone' };
/** The Page inbox (the same link as the noon "send by hand" list). Facebook can't open one person's thread by link. */
export const MESSENGER_INBOX_URL =
   'https://business.facebook.com/latest/inbox/messenger?asset_id=1148756028310286&business_id=1338534870504694';

/** "16 Dec" from a yyyy-mm-dd day. Pure. */
export const shortDay = (day: string): string => {
   const d = new Date(`${day}T00:00:00Z`);
   return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

/** The tag on the row. Pure. */
export const rowTag = (r: CallRow): string =>
   r.kind === 'asked'
      ? 'asked for a call'
      : r.kind === 'promised' && r.promised_on
        ? `promised ${shortDay(r.promised_on)}`
        : 'late, no reply';

/** "5 days late" / "due today" / "due in 2 days". Pure. */
export const lateText = (days: number): string =>
   days > 0 ? `${days} day${days === 1 ? '' : 's'} late` : days === 0 ? 'due today' : `due in ${-days} day${days === -1 ? '' : 's'}`;

/** "Checks WhatsApp most", or null when we don't know. Pure. */
export const lineText = (r: CallRow): string | null => (r.prefer ? `checks ${LINE_NAME[r.prefer]} most` : null);

/** "tried 2 times", or "not tried yet". Pure. */
export const triedText = (n: number): string => (n > 0 ? `tried ${n} time${n === 1 ? '' : 's'}` : 'not tried yet');

/** "$30" / "$12.50". Pure. */
export const usd = (n: number): string => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** "+63 917 000 0011" for reading; the tel: link keeps the plain digits. Pure. */
export const phoneText = (e164: string): string => {
   const m = /^\+63(9\d{2})(\d{3})(\d{4})$/.exec(e164);
   return m ? `+63 ${m[1]} ${m[2]} ${m[3]}` : e164;
};

/**
 * No number: where to write instead. Their line if it is Messenger or WhatsApp, else the first one connected. Null =
 * no line at all (the page then opens their account). Pure.
 */
export const messageTarget = (r: CallRow): { line: 'messenger' | 'whatsapp'; label: string; href: string } | null => {
   const line: 'messenger' | 'whatsapp' | null =
      r.prefer === 'messenger' || r.prefer === 'whatsapp' ? r.prefer : r.messenger ? 'messenger' : r.whatsapp ? 'whatsapp' : null;
   if (!line) return null;
   return line === 'messenger'
      ? { line, label: 'Message on Messenger', href: MESSENGER_INBOX_URL }
      : { line, label: 'Message on WhatsApp', href: `/admin/whatsapp?q=${encodeURIComponent(r.username ? `@${r.username}` : r.name)}` };
};

/** Today in Manila as yyyy-mm-dd. Pure. */
export const manilaToday = (now: Date): string =>
   new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** yyyy-mm-dd plus n days. Pure. */
export const addDays = (day: string, n: number): string => {
   const d = new Date(`${day}T00:00:00Z`);
   d.setUTCDate(d.getUTCDate() + n);
   return d.toISOString().slice(0, 10);
};

export type PromiseChoice = 'today' | 'tomorrow' | 'in3' | 'pick';
/** The "Will pay on" chip as a day (Manila). 'pick' = the date typed, if it is from today to 60 days ahead. Pure. */
export const promiseDay = (choice: PromiseChoice | null, today: string, picked: string | null): string | null => {
   if (choice === 'today') return today;
   if (choice === 'tomorrow') return addDays(today, 1);
   if (choice === 'in3') return addDays(today, 3);
   if (choice === 'pick' && picked && /^\d{4}-\d{2}-\d{2}$/.test(picked) && picked >= today && picked <= addDays(today, 60)) return picked;
   return null;
};

// ---- Dev preview: made-up people only ----

const DAY = (n: number, now: Date) => addDays(manilaToday(now), n);
export const previewCallRows = (now: Date): CallRow[] => [
   {
      kind: 'asked',
      loan_id: 'p-1',
      user_id: 'u-1',
      name: 'Ana R.',
      username: 'ana_r',
      owed: 60,
      days_late: -1,
      phone: '+639170000011',
      night: true,
      prefer: 'whatsapp',
      messenger: true,
      whatsapp: true,
      tried: 0,
      promised_on: null
   },
   {
      kind: 'promised',
      loan_id: 'p-2',
      user_id: 'u-2',
      name: 'Dan C.',
      username: 'dan',
      owed: 45,
      days_late: 6,
      phone: '+639180000022',
      night: false,
      prefer: 'messenger',
      messenger: true,
      whatsapp: false,
      tried: 1,
      promised_on: DAY(-1, now)
   },
   {
      kind: 'silent',
      loan_id: 'p-3',
      user_id: 'u-3',
      name: 'Ben T.',
      username: 'ben',
      owed: 30,
      days_late: 5,
      phone: '+639170000055',
      night: false,
      prefer: 'call',
      messenger: false,
      whatsapp: true,
      tried: 2,
      promised_on: null
   },
   {
      kind: 'silent',
      loan_id: 'p-4',
      user_id: 'u-4',
      name: 'Jo L.',
      username: 'jo',
      owed: 12.5,
      days_late: 4,
      phone: null,
      night: false,
      prefer: 'messenger',
      messenger: true,
      whatsapp: false,
      tried: 0,
      promised_on: null
   }
];

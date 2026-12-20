// Credit record (George + Emma, 2026-12-20; design in docs/CREDIT_RECORD.md): a page that shows how a worker
// repays her Moodeng loans. She turns sharing on herself and sends the link (moodeng.app/r/7KQ2-M4XD).
// It is Moodeng's own record. Always "credit record", never "credit score"; nothing is reported to a bureau.
//
// Switch: telegram_bot_settings 'credit_record' (off | test | on), off by default. While it is off the server
// answers {on: false} and null, so nothing here renders and every link shows the one neutral line.
//
// Server: migration 20261220220000_credit_record.sql.
//   my_credit_record()             the signed-in owner: numbers, her names, whether she can share, her live link
//   credit_record_by_code(code)    anyone: only the fields of the page, or null
//   credit_record_share_on/set/off turn sharing on (the consent), change the two switches, turn the link off
//
// The numbers come from the server (one strict rule, app_private.is_loan_repaid_on_time). Nothing in this file
// works out "on time": it only reads what the server counted and puts the fixed words around it.
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

export type RecordStamp = { kind: 'on_time' | 'late'; day: string; daysLate?: number };

export type RecordNumbers = {
   loansRepaid: number;
   onTime: number;
   late: number;
   notPaid: number;
   openNow: number;
   overdueNow: number;
   /** Days after the date, one per late loan, oldest first. */
   lateDays: number[];
   /** Days past the date, one per overdue loan, most days first. */
   overdueDays: number[];
   /** One per repaid loan, oldest first, newest last. */
   stamps: RecordStamp[];
   /** 'YYYY-MM' of the first funded loan, or null. */
   buildingSince: string | null;
};

/** What the shared page may show. Nothing else comes back from the server. */
export type SharedRecord = RecordNumbers & {
   name: string;
   firstName: string;
   idVerified: boolean;
   payslipChecked: boolean;
   job: string | null;
   sharedOn: string;
   code: string;
   asOf: string;
};

/** Her own pick, from a fixed list: no free text, so no employer name can reach the page. Twin of
 *  app_private.credit_record_job_label (creditRecord.test.ts checks both lists are the same). */
export const RECORD_JOBS = [
   { key: 'va', label: 'Virtual assistant' },
   { key: 'call_center', label: 'Call center agent' },
   { key: 'bpo', label: 'BPO worker' },
   { key: 'freelancer', label: 'Freelancer' },
   { key: 'employee', label: 'Employee' }
] as const;
export type RecordJob = (typeof RECORD_JOBS)[number]['key'];
export const isRecordJob = (v: unknown): v is RecordJob => RECORD_JOBS.some((job) => job.key === v);
export const jobLabel = (job: RecordJob | null | undefined): string | null => RECORD_JOBS.find((j) => j.key === job)?.label ?? null;

export type RecordShare = { code: string; showFullName: boolean; showJob: boolean; job: RecordJob | null; createdOn: string };

export type MyRecord = {
   record: RecordNumbers;
   firstName: string | null;
   nameShort: string | null;
   nameFull: string | null;
   idVerified: boolean;
   payslipChecked: boolean;
   canShare: boolean;
   /** Why "Share my record" is not offered yet. */
   whyNot: 'no_repayment' | 'no_id' | null;
   /** Which wording of "what shows" this app must send back when she turns sharing on. */
   consentVersion: string;
   share: RecordShare | null;
};

// ── The fixed words (docs/CREDIT_RECORD.md). Do not reword without George. ───────────────────────────────
export const RECORD_COPY = {
   myRecord: 'My record',
   seeAll: 'See all',
   share: 'Share my record',
   creditRecord: 'Credit record',
   sample: 'Sample',
   idVerified: 'ID verified',
   payslipChecked: 'Payslip checked',
   loansRepaid: 'Loans repaid',
   onTime: 'On time',
   late: 'Late',
   notPaid: 'Not paid',
   openNow: 'Open now',
   notDueYet: 'Not due yet',
   overdueNow: 'Overdue now',
   buildingSince: 'Building since',
   howToRead: 'How to read this',
   meanings: [
      { key: 'on_time', title: 'On time.', text: 'Paid in full by the end of the day it was due.' },
      { key: 'late', title: 'Late.', text: 'Paid in full, but after the day it was due.' },
      { key: 'not_paid', title: 'Not paid.', text: 'A loan that was never paid back.' }
   ],
   // Before the first repayment.
   startsTitle: 'Your record starts with your first repayment.',
   startsBody: 'Pay back by your date and you get your first stamp.',
   shareAfterFirst: 'Share after your first repayment',
   // After a late payment.
   lateStays: 'It is on your record and it stays there. Anyone you share it with will see it.',
   // The sharing screen.
   shareBody: 'Anyone with the link can see the page. It never shows amounts, your pay or your papers.',
   showFullName: 'Show my full name',
   showJob: 'Show my job',
   copyLink: 'Copy link',
   savePdf: 'Save as PDF',
   turnOff: 'Turn this link off',
   // Words this build had to add (not in the design): see the PR.
   turnOn: 'Turn sharing on',
   shareAfterId: 'Share after your ID check',
   copied: 'Copied',
   failed: 'That did not work. Try again.',
   tooMany: 'Too many new links today. Try again tomorrow.',
   nothingHere: 'There is no credit record at this link.',
   tryAgain: 'Try again',
   back: 'Back',
   pageShows: 'The page shows',
   stampEach: 'A stamp and the date for each repayment.',
   pickJob: 'Pick your job',
   offAsk: 'This link will stop working for everyone.',
   offYes: 'Turn it off',
   offNo: 'Keep it',
   close: 'Close',
   linkIsOn: 'Your record link is on.',
   newHere: 'New to Moodeng?',
   whatIs: 'What Moodeng Credit is'
} as const;

/** The stamp's outline (viewBox -3 -3 54 54) and its tick (viewBox 0 0 24 24): one object on the page, in the app and in the PDF. */
export const SEAL_PATH =
   'M24.00 3.40Q29.83 -1.54 32.94 5.44Q40.34 3.52 40.11 11.16Q47.61 12.63 44.08 19.42Q50.20 24.00 44.08 28.58Q47.61 35.37 40.11 36.84Q40.34 44.48 32.94 42.56Q29.83 49.54 24.00 44.60Q18.17 49.54 15.06 42.56Q7.66 44.48 7.89 36.84Q0.39 35.37 3.92 28.58Q-2.20 24.00 3.92 19.42Q0.39 12.63 7.89 11.16Q7.66 3.52 15.06 5.44Q18.17 -1.54 24.00 3.40Z';
export const TICK_PATH = 'M5 12.6l4.6 4.6L19 7.4';
/** A slight turn per position (degrees), so a row reads as stamped by hand. */
const SEAL_TILTS = [-7, 5, -3, 8, -5, 4];
export const sealTilt = (index: number): number => SEAL_TILTS[index % SEAL_TILTS.length];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const dayParts = (isoDay: string): { y: number; m: number; d: number } | null => {
   const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
   if (!match) return null;
   const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
   return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { y, m, d } : null;
};

/** '2026-09-30' → 'Sep 30' (under a stamp). */
export const formatStampDay = (isoDay: string): string => {
   const p = dayParts(isoDay);
   return p ? `${MONTHS[p.m - 1].slice(0, 3)} ${p.d}` : '';
};

/** '2026-12-20' → '20 December 2026'. */
export const formatLongDay = (isoDay: string): string => {
   const p = dayParts(isoDay);
   return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : '';
};

/** '2026-09' → 'September 2026'. */
export const formatSince = (isoMonth: string | null): string => {
   const match = /^(\d{4})-(\d{2})$/.exec(isoMonth ?? '');
   const m = match ? Number(match[2]) : 0;
   return match && m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${match[1]}` : '';
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "6 loans repaid." + "5 on time." (the second half is the marked part on the page). */
export const recordSentence = (n: Pick<RecordNumbers, 'loansRepaid' | 'onTime'>): { lead: string; mark: string } => ({
   lead: `${plural(n.loansRepaid, 'loan', 'loans')} repaid.`,
   mark: `${n.onTime} on time.`
});

const daysRange = (days: number[]): string => {
   const clean = days.filter((d) => Number.isFinite(d) && d >= 1);
   if (!clean.length) return '';
   const [low, high] = [Math.min(...clean), Math.max(...clean)];
   return low === high ? plural(low, 'day', 'days') : `${low} to ${plural(high, 'day', 'days')}`;
};

/** Under "Late": "Paid 4 days after the date". Several late loans: "Paid 1 to 4 days after the date". */
export const lateLine = (lateDays: number[]): string | null => {
   const range = daysRange(lateDays);
   return range ? `Paid ${range} after the date` : null;
};

/** Under "Overdue now": "5 days past the date". */
export const overdueLine = (overdueDays: number[]): string | null => {
   const range = daysRange(overdueDays);
   return range ? `${range} past the date` : null;
};

/** The sharing screen's "what shows" line: "6 loans repaid. 5 on time. 1 late." Late, not paid and overdue are
 *  always said when there are any: she agrees to share knowing they show. */
export const recordSummaryLine = (n: Pick<RecordNumbers, 'loansRepaid' | 'onTime' | 'late' | 'notPaid' | 'overdueNow'>): string => {
   const say = recordSentence(n);
   const parts = [say.lead];
   if (n.loansRepaid > 0) parts.push(say.mark);
   if (n.late > 0) parts.push(`${n.late} late.`);
   if (n.notPaid > 0) parts.push(`${n.notPaid} not paid.`);
   if (n.overdueNow > 0) parts.push(`${n.overdueNow} overdue now.`);
   return parts.join(' ');
};

/** After a late payment (the newest repayment was late): "This payment was 4 days late." Null otherwise. */
export const latePaymentTitle = (stamps: RecordStamp[]): string | null => {
   const last = stamps[stamps.length - 1];
   if (!last || last.kind !== 'late') return null;
   return `This payment was ${plural(Math.max(1, last.daysLate ?? 1), 'day', 'days')} late.`;
};

/** The home card's row: the newest `size` stamps, oldest first, padded with empty slots. */
export const stampSlots = (stamps: RecordStamp[], size = 6): Array<RecordStamp | null> => {
   const shown: Array<RecordStamp | null> = stamps.slice(-size);
   while (shown.length < size) shown.push(null);
   return shown;
};

/** For screen readers: "6 repayments, oldest first: 5 on time, 1 late". */
export const stampsLabel = (stamps: RecordStamp[]): string => {
   if (!stamps.length) return 'No repayments yet';
   const late = stamps.filter((s) => s.kind === 'late').length;
   return `${plural(stamps.length, 'repayment', 'repayments')}, oldest first: ${stamps.length - late} on time, ${late} late`;
};

/** '7kq2m4xd' / '7KQ2-M4XD' → '7KQ2-M4XD', or null when it is not a code. */
export const cleanRecordCode = (raw: string | null | undefined): string | null => {
   const code = (raw ?? '').replace(/[^0-9a-z]/gi, '').toUpperCase();
   return /^[2-9A-HJ-NP-Z]{8}$/.test(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : null;
};

export const RECORD_HOST = 'moodeng.app';
/** What the page and the PDF print: moodeng.app/r/7KQ2-M4XD. */
export const recordLinkText = (code: string): string => `${RECORD_HOST}/r/${code}`;
/** What Copy link and the QR code carry. */
export const recordLink = (code: string): string => `https://${recordLinkText(code)}`;

// ── Reading the server's answers (anything unreadable = nothing shown) ───────────────────────────────────
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const dayList = (v: unknown): number[] => (Array.isArray(v) ? v.filter((d): d is number => typeof d === 'number' && d >= 1) : []);
const isoDay = (v: unknown): string | null => (typeof v === 'string' && dayParts(v) ? v : null);

const parseStamps = (v: unknown): RecordStamp[] => {
   if (!Array.isArray(v)) return [];
   const stamps: RecordStamp[] = [];
   for (const raw of v) {
      const s = raw && typeof raw === 'object' ? (raw as { kind?: unknown; day?: unknown; days_late?: unknown }) : {};
      const day = isoDay(s.day);
      if (!day) continue;
      if (s.kind === 'late') stamps.push({ kind: 'late', day, daysLate: Math.max(1, count(s.days_late)) });
      else if (s.kind === 'on_time') stamps.push({ kind: 'on_time', day });
   }
   return stamps;
};

export const parseRecordNumbers = (raw: unknown): RecordNumbers => {
   const v = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
   return {
      loansRepaid: count(v.loans_repaid),
      onTime: count(v.on_time),
      late: count(v.late),
      notPaid: count(v.not_paid),
      openNow: count(v.open_now),
      overdueNow: count(v.overdue_now),
      lateDays: dayList(v.late_days),
      overdueDays: dayList(v.overdue_days),
      stamps: parseStamps(v.stamps),
      buildingSince: /^\d{4}-\d{2}$/.test(String(v.building_since ?? '')) ? String(v.building_since) : null
   };
};

/** credit_record_by_code() → the page, or null (the neutral line). */
export const parseSharedRecord = (raw: unknown): SharedRecord | null => {
   if (!raw || typeof raw !== 'object') return null;
   const v = raw as Record<string, unknown>;
   const [name, firstName, code, sharedOn, asOf] = [
      text(v.name),
      text(v.first_name),
      cleanRecordCode(text(v.code)),
      isoDay(v.shared_on),
      isoDay(v.as_of)
   ];
   if (!name || !firstName || !code || !sharedOn || !asOf) return null;
   return {
      ...parseRecordNumbers(v),
      name,
      firstName,
      idVerified: v.id_verified === true,
      payslipChecked: v.payslip_checked === true,
      job: text(v.job),
      sharedOn,
      code,
      asOf
   };
};

const parseShare = (raw: unknown): RecordShare | null => {
   if (!raw || typeof raw !== 'object') return null;
   const v = raw as Record<string, unknown>;
   const code = cleanRecordCode(text(v.code));
   if (!code) return null;
   const job = isRecordJob(v.job) ? v.job : null;
   return {
      code,
      showFullName: v.show_full_name === true,
      showJob: v.show_job === true && job !== null,
      job,
      createdOn: isoDay(v.created_on) ?? ''
   };
};

/** my_credit_record() → her record, or null when the switch is off for her (nothing renders). */
export const parseMyRecord = (raw: unknown): MyRecord | null => {
   if (!raw || typeof raw !== 'object') return null;
   const v = raw as Record<string, unknown>;
   if (v.on !== true) return null;
   const whyNot = v.why_not === 'no_repayment' || v.why_not === 'no_id' ? v.why_not : null;
   return {
      record: parseRecordNumbers(v.record),
      firstName: text(v.first_name),
      nameShort: text(v.name_short),
      nameFull: text(v.name_full),
      idVerified: v.id_verified === true,
      payslipChecked: v.payslip_checked === true,
      canShare: v.can_share === true && whyNot === null,
      whyNot,
      consentVersion: text(v.consent_version) ?? '',
      share: parseShare(v.share)
   };
};

/** Her own record as the page would show it (the "See all" view, and the PDF). */
export const toSharedRecord = (mine: MyRecord, today: string): SharedRecord | null => {
   if (!mine.nameShort || !mine.firstName) return null;
   const share = mine.share;
   return {
      ...mine.record,
      name: share?.showFullName && mine.nameFull ? mine.nameFull : mine.nameShort,
      firstName: mine.firstName,
      idVerified: mine.idVerified,
      payslipChecked: mine.payslipChecked,
      job: share?.showJob ? jobLabel(share.job) : null,
      sharedOn: share?.createdOn || today,
      code: share?.code ?? '',
      asOf: today
   };
};

/** Today in Manila as 'YYYY-MM-DD' (the day printed on the page). */
export const manilaToday = (now: Date = new Date()): string => {
   const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000);
   return shifted.toISOString().slice(0, 10);
};

// ── Calls ────────────────────────────────────────────────────────────────────────────────────────────────
export const MY_RECORD_QUERY_KEY = ['my-credit-record'] as const;

/** Her own record, or null: switch off, signed out, a failed read, or a database without the functions yet.
 *  It never throws, so the card renders nothing and the read is not tried again. */
export const fetchMyRecord = async (): Promise<MyRecord | null> => {
   if (!isSupabaseBrowserConfigured()) return null;
   const { data, error } = await getSupabaseBrowserClient().rpc('my_credit_record' as never);
   return error ? null : parseMyRecord(data);
};

/** The database does not have the record's functions yet (the app shipped before the migration was applied).
 *  That is the same as the switch being off: nothing to show, and nothing to try again. */
const isNotThere = (error: unknown, status?: number): boolean =>
   status === 404 || (error as { code?: unknown } | null)?.code === 'PGRST202';

/** The page for a code, or null (unknown, turned off, switch off). Throws when the read itself failed, so the
 *  page can say "try again" and never the neutral line for what is only a bad connection. */
export const fetchSharedRecord = async (code: string | null | undefined): Promise<SharedRecord | null> => {
   const clean = cleanRecordCode(code);
   if (!clean) return null;
   const { data, error, status } = await getSupabaseBrowserClient().rpc('credit_record_by_code' as never, { p_code: clean } as never);
   if (error && isNotThere(error, status)) return null;
   if (error) throw new Error('credit_record_by_code failed');
   return parseSharedRecord(data);
};

export type ShareSwitches = { showFullName: boolean; showJob: boolean; job: RecordJob | null };
export type ShareReply = { ok: true; share: RecordShare } | { ok: false; reason: string };

const parseShareReply = (data: unknown, error: unknown): ShareReply => {
   const v = !error && data && typeof data === 'object' ? (data as { ok?: unknown; reason?: unknown; share?: unknown }) : {};
   const share = v.ok === true ? parseShare(v.share) : null;
   return share ? { ok: true, share } : { ok: false, reason: typeof v.reason === 'string' ? v.reason : 'failed' };
};

/** She turns sharing on herself, after reading what shows: this call is the consent. */
export const turnSharingOn = async (switches: ShareSwitches, consentVersion: string): Promise<ShareReply> => {
   const { data, error } = await getSupabaseBrowserClient().rpc(
      'credit_record_share_on' as never,
      {
         p_show_full_name: switches.showFullName,
         p_show_job: switches.showJob && switches.job !== null,
         p_job: switches.job,
         p_version: consentVersion
      } as never
   );
   return parseShareReply(data, error);
};

export const saveShareSwitches = async (switches: ShareSwitches): Promise<ShareReply> => {
   const { data, error } = await getSupabaseBrowserClient().rpc(
      'credit_record_share_set' as never,
      { p_show_full_name: switches.showFullName, p_show_job: switches.showJob && switches.job !== null, p_job: switches.job } as never
   );
   return parseShareReply(data, error);
};

export const turnSharingOff = async (): Promise<boolean> => {
   const { data, error } = await getSupabaseBrowserClient().rpc('credit_record_share_off' as never);
   return !error && Boolean(data && typeof data === 'object' && (data as { ok?: unknown }).ok === true);
};

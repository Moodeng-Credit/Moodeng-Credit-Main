// Daily team ping (09:00 Bangkok): unpaid loans due in the next 7 days and the ones still overdue,
// posted once a day to the Telegram chat in telegram_bot_settings.loans_due_chat_id. Runs from
// loan-weekly-digest ({ event: 'team_due' }). Two-payment loans show their next unpaid part.
import { adminProfileUrl } from './adminProfile.ts';
import { cutRich, type RichPart, type RichText, richText } from './teamText.ts';

// Same as PAGE_INBOX_URL in voucherClaims.ts; not imported, so uploading this file's functions pulls in no other files.
const PAGE_INBOX_URL = 'https://business.facebook.com/latest/inbox/all?asset_id=1148756028310286';
// Same as CALL_PAGE_URL in callQueue.ts, for the same reason. It opens Money → Collect, "calls".
const CALL_TODAY_URL = 'https://moodeng.app/admin/call-today';
const LOANS_URL = 'https://moodeng.app/admin/loans';

const BANGKOK_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const UPCOMING_DAYS = 7;

/** Monday 00:00 Bangkok of the week holding `at`, as a UTC instant, plus the next Monday. */
export const bangkokWeek = (at: Date) => {
   const local = new Date(at.getTime() + BANGKOK_MS);
   const sinceMonday = (local.getUTCDay() + 6) % 7;
   const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday);
   const start = new Date(mondayLocal - BANGKOK_MS);
   return { start, end: new Date(start.getTime() + 7 * DAY_MS), key: new Date(mondayLocal).toISOString().slice(0, 10) };
};

/** 00:00 Bangkok of the day holding `at`, as a UTC instant, plus its YYYY-MM-DD key. */
export const bangkokDay = (at: Date) => {
   const local = new Date(at.getTime() + BANGKOK_MS);
   const midnightLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
   return { start: new Date(midnightLocal - BANGKOK_MS), key: new Date(midnightLocal).toISOString().slice(0, 10) };
};

export type TeamDueLoan = {
   dueDate: string;
   owedUsd: number;
   name: string;
   /** Makes the name a link to their Admin page (their WhatsApp number is there). */
   userId?: string | null;
   facebookName: string | null;
   messengerContactId: string | null;
   onHold: boolean;
   /** Two-payment loans: which part is next, e.g. "part 1 of 2", and what the whole loan still owes. */
   part?: string | null;
   loanLeftUsd?: number | null;
   /** Fee discount: the reserve's side, e.g. " + $1.00 fee-discount top-up". */
   note?: string | null;
   /** What they said or got since (public.loans_due_said), while telegram_bot_settings.loans_due_promises is on. */
   said?: DueSaid | null;
};
/** Days are 'YYYY-MM-DD'. */
export type DueSaid = { promised_on?: string | null; extended_to?: string | null; asked_days?: boolean | null; no_answer?: boolean | null };

const dayWords = (at: Date, options: Intl.DateTimeFormatOptions) =>
   at.toLocaleDateString('en-GB', { timeZone: 'Asia/Bangkok', ...options }).replace(',', '');
const usd = (value: number) => `$${value.toFixed(2)}`;
const total = (loans: TeamDueLoan[]) => `$${Math.round(loans.reduce((sum, loan) => sum + loan.owedUsd, 0))}`;
const loansWord = (n: number) => `${n} loan${n === 1 ? '' : 's'}`;

/** Whole Bangkok days from today to the loan's due day (0 = today, negative = late). */
const daysUntil = (loan: TeamDueLoan, now: Date) =>
   Math.round((bangkokDay(new Date(loan.dueDate)).start.getTime() - bangkokDay(now).start.getTime()) / DAY_MS);

const person = (name: string, userId: string | null | undefined): RichPart => (userId ? { text: name, url: adminProfileUrl(userId) } : name);
/** "Ana Cruz" = "ana.cruz" = "AnaCruz". */
const bare = (name: string) => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

const dayOf = (day: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => dayWords(new Date(`${day}T00:00:00Z`), options);
/** One short tail, the most important first: a broken promise, a promise, more days, asked for days, called. '' = nothing. Pure. */
export const saidTail = (said: DueSaid | null | undefined, now: Date): string => {
   if (!said) return '';
   const today = bangkokDay(now).key;
   if (said.promised_on) return said.promised_on < today ? ` · broke a promise of ${dayOf(said.promised_on)}` : ` · promised ${dayOf(said.promised_on)}`;
   // A day that is over again is no news: the line says how late they are.
   if (said.extended_to && said.extended_to >= today) return ` · extended to ${dayOf(said.extended_to, { day: 'numeric', month: 'short' })}`;
   if (said.asked_days) return ' · asked for more days';
   return said.no_answer ? ' · called, no answer' : '';
};

/** One loan: when, who, how much, and only what changes how you collect. */
const line = (loan: TeamDueLoan, when: string, now: Date): RichPart[] => {
   const facebook = loan.facebookName?.trim() ?? '';
   // The extra in `note` is not theirs to pay, so "left" says which number is.
   const owed = `${usd(loan.owedUsd)}${loan.note ? ` left${loan.note}` : ''}`;
   const part = loan.part ? ` · ${loan.part}${loan.loanLeftUsd != null ? ` (${usd(loan.loanLeftUsd)} on the whole loan)` : ''}` : '';
   return [
      when ? `\n${when} · ` : '\n',
      person(loan.name, loan.userId),
      facebook && bare(facebook) !== bare(loan.name) ? ` (FB: ${facebook})` : '',
      ` · ${owed}${part}`,
      !facebook && !loan.messengerContactId ? ' · no FB' : '',
      loan.onHold ? ' · on hold' : '',
      saidTail(loan.said, now)
   ];
};

/** The loans the list shows: late ones and those due in the next 7 days, the longest late first. */
const listed = (loans: TeamDueLoan[], now: Date) =>
   loans.filter((loan) => daysUntil(loan, now) < UPCOMING_DAYS).sort((a, b) => Date.parse(a.dueDate) - Date.parse(b.dueDate));

export type TeamLoansDuePost = RichText & { keyboard: Array<Array<{ text: string; url: string }>> };

/** The daily list: late first, then today, then the rest of the 7 days. A name opens the person's Admin page. */
export const buildTeamLoansDue = (loans: TeamDueLoan[], now: Date): TeamLoansDuePost => {
   const shown = listed(loans, now);
   const title = `💰 Loans due · ${dayWords(now, { weekday: 'short', day: 'numeric', month: 'short' })}`;
   if (!shown.length) return { ...richText([{ text: title, bold: true }, ' · nothing due 🎉']), keyboard: [] };

   const section = (heading: string, group: TeamDueLoan[], when: (loan: TeamDueLoan) => string): RichPart[] =>
      group.length
         ? ['\n\n', { text: `${heading} · ${group.length} · ${total(group)}`, bold: true }, ...group.flatMap((loan) => line(loan, when(loan), now))]
         : [];
   const parts: RichPart[] = [
      { text: title, bold: true },
      ` · ${loansWord(shown.length)} · ${total(shown)}`,
      ...section('🔴 LATE', shown.filter((loan) => daysUntil(loan, now) < 0), (loan) => `${-daysUntil(loan, now)}d`),
      ...section('🟡 TODAY', shown.filter((loan) => daysUntil(loan, now) === 0), () => ''),
      ...section('🟢 THIS WEEK', shown.filter((loan) => daysUntil(loan, now) > 0), (loan) => dayWords(new Date(loan.dueDate), { weekday: 'short' }))
   ];
   const buttons = [
      { text: '📞 Call today', url: CALL_TODAY_URL },
      ...(shown.some((loan) => loan.messengerContactId) ? [{ text: '📥 Page inbox', url: PAGE_INBOX_URL }] : []),
      { text: '📋 Loans in admin', url: LOANS_URL }
   ];
   return { ...cutRich(richText(parts), 4000), keyboard: [buttons] };
};

/** After a full repayment, one line: who paid, and what is left on the list. */
export const buildRepaidLine = (who: { name: string; userId?: string | null; paidUsd: number }, loans: TeamDueLoan[], now: Date): RichText => {
   const left = listed(loans, now);
   return richText([
      '✅ ',
      person(who.name, who.userId),
      ` repaid${who.paidUsd > 0 ? ` ${usd(who.paidUsd)}` : ''} · `,
      left.length ? `${loansWord(left.length)} left, ${total(left)}` : 'no loans left on the list 🎉'
   ]);
};

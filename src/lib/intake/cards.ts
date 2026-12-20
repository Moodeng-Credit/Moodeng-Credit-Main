// Income questions ("intake"): the card list as DATA (docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md
// section 3, card map 3.6). After every answer the list is worked out again from the top, so going Back and
// changing an answer re-routes with no special cases. Pure: no browser, no Deno; its imports are the business
// branch's table (src/lib/intake/business.ts) and the pay card's checks (src/lib/intake/payroll.ts), both import-free.
//
// The server keeps a copy (supabase/functions/_shared/intakeCards.ts) that must stay identical apart from
// the import lines; src/test/intakeSync.test.ts checks both the text and the results.
import { BIZ_PHOTO_CARDS, BIZ_TYPE_IDS, BIZ_TYPES, bizAnswerOk, bizAskFor, bizPhotoFor, type BizSlotCard, type BizType, PERMIT_OPTIONS } from '@/lib/intake/business';
import { accountName, companyKey, companyReadable, hasLinkText, hasNameLeft, isPayerName, nameText, payPhrase, type PayRoute, payRouteMonth, sameCompany, validPayRoute } from '@/lib/intake/payroll';

export type BandId = 'u10' | 'b10' | 'b14' | 'b20' | 'b25';
export type WorkId = 'job' | 'sell' | 'family' | 'student' | 'none';
export type GroupId = 'g1' | 'g2' | 'g3' | 'g4' | 'g5';
export type CardKind = 'choice' | 'multi' | 'amount' | 'upload' | 'compound';
export type Lang = 'en' | 'fil';
export type Text = Record<Lang, string>;

export type UploadFile = { path: string; name: string; mime: string; size: number };
/** skipped: they could not add a file (e.g. Messenger blocks the photo picker) — never a dead end; no read → a person checks. */
export type UploadValue = { files: UploadFile[]; skipped?: boolean };

/** Every answer, keyed by card id. Missing = not answered yet. */
export type IntakeAnswers = {
   work?: WorkId;
   famwho?: 'children' | 'partner' | 'parents' | 'relatives';
   famoften?: 'month' | 'weeks' | 'changes';
   famwhen?: 'start' | 'd15' | 'end' | 'changes';
   payday?: 'd1530' | 'end' | 'week' | 'day' | 'changes';
   /** hours: hours a day (1–24), asked only with the full list (rules.full_list); absent on older answers. */
   worktime?: { type: 'full' | 'part' | 'call'; days: number | null; hours?: number | null };
   band?: BandId;
   /** Sells / freelances: sales coming in each month (spec 3.8). Recorded only; the band card is what they keep. */
   sales?: number;
   /** Spec 3.8 "help us understand": what they said is well above what the proof shows (or it shows nothing). */
   mismatch?: { v: 'proof_right' | 'sales' | 'cash' | 'other_account'; kept?: number | null; files?: UploadFile[] };
   /** The same card once more, after the other account was read (no further upload). */
   mismatch2?: { v: 'proof_right' | 'sales' | 'cash'; kept?: number | null };
   side?: { has: 'yes' | 'no'; from: string[]; amount: number | null };
   proof?: UploadValue;
   rent?: { mode: 'none' | 'pay' | 'share'; amount: number | null };
   bills?: { none: boolean; amount: number | null };
   billsby?: { who: 'family' | 'partner' | 'rent' | 'employer' | 'other'; other?: string };
   late?: { v: 'no' | 'little' | 'more2'; amount: number | null };
   debts?: { has: 'yes' | 'no'; who: string[]; monthly: number | null; late: 'no' | 'yes' | null };
   /** gscore: their GScore in GCash (0–1000), null = "I don't know"; asked only with the full list, absent otherwise. */
   appdebt?: { total: number | null; why: string | null; gscore?: number | null };
   /**
    * FULL LIST (rules.full_list): borrowed from a lending app before (asked of people who do not owe one now). used 'no'
    * → why and gscore are null; used 'yes' → why one of OPTIONS.apphistwhy, gscore 0–1000 or null ("I don't know").
    */
   apphist?: { used: 'yes' | 'no'; why: string | null; gscore: number | null };
   bill?: UploadValue;
   gcash?: UploadValue;
   g1?: 'low' | 'mid' | 'high';
   g2?: 'no' | 'some' | 'often';
   people?: 'me' | 'few' | 'many';
   purpose?: { v: string; forWho?: 'me' | 'family' | null; other?: string };
   payback?: 'payday' | 'side' | 'family' | 'unsure';
   backup?: 'wait' | 'family' | 'app' | 'pawn' | 'dunno';
   // EVIDENCE (switch evidence_signup; shown only when the phone sets rules.evidence, see evidenceOn): kept in
   // public.borrower_evidence (public.evidence_signup_save), never in the saved answers, so the server never sees them
   // and no rule, limit or decision reads them. "Under 4 months" is recorded only.
   /**
    * Q-START: how long in this job (or running what they sell). With the full list (rules.full_list) it is a SAVED answer
    * (intake.jobstart, see evidenceOnly); with only evidence_signup on it stays in the evidence record as before.
    */
   jobstart?: 'lt4' | '4to12' | 'gt12';
   /** Q-LANDS: where the pay lands; it picks the history the proof card asks for. */
   lands?: 'gcash' | 'maya' | 'bank' | 'cash';
   /** Q-GCREDIT (pay lands in GCash). */
   gcredit?: 'no' | 'yes';
   /** S-GSCORE: read = a GScore screen was read (the server keeps the read); cant / call = a person sees it in the call. */
   gscore?: { status: 'read' | 'cant' | 'call' };
   // EVIDENCE business branch (switch evidence_business, with evidence_signup; rules.business, see bizOn). Kept like the
   // cards above (public.evidence_business_save, and the photo reads by the server); never in the saved answers.
   /** Q-BIZ: what kind of business. */
   biztype?: BizType;
   /**
    * A photo card for that kind of business (src/lib/intake/business.ts), one at a time: read = the photo was read and
    * shows what was asked (the server keeps the read); sent = the video is on file (no read); skip = "I don't keep one";
    * call = "I can't" or 3 reads that failed (a person sees it in the call). `type` = the kind it was for.
    */
   biz0?: BizPhotoAnswer;
   biz1?: BizPhotoAnswer;
   biz2?: BizPhotoAnswer;
   biz3?: BizPhotoAnswer;
   /** The table's questions after the photos: a tap (v, and their words for "Something else") or a number (n). */
   bizq0?: BizAskAnswer;
   bizq1?: BizAskAnswer;
   /** "Do you have a permit?" and, unless none, its photo. */
   permit?: 'barangay' | 'dti' | 'mayor' | 'none';
   bizp?: BizPhotoAnswer;
   /** Pay lands in cash: the sales notebook or receipts photo (always marked for a person). */
   bizc?: BizPhotoAnswer;
   // EVIDENCE apps recording (switch evidence_apps_recording, with evidence_signup; rules.apps, see appsOn). Kept like the
   // cards above; the reads by the server (public.evidence_apps_save for "in the call"); never in the saved answers.
   /**
    * S-APPS "Record your phone screen": read = the recording was read; shots = the screenshots were read; sent = sent,
    * still being read when the phone stopped waiting (the server keeps the read); call = "Show us in your call".
    */
   apps?: { status: 'read' | 'shots' | 'sent' | 'call' };
   // PAYROLL PATH (switch signup_payroll_path, George 2026-12-20; rules.payroll stamped at the start, see payrollPath):
   // asked only of people with a job. Saved answers like any card (pre_screening_intake_save takes them on a stamped row).
   /** What kind of job, and the company's name (refused like the pay card's sender name: "ok", "company", "n/a"). */
   jobkind?: { v: 'bpo' | 'va' | 'other'; company: string };
   /**
    * "How do you get paid?": the loan form's card (src/lib/intake/payroll.ts PayRoute), who = employer and from = the
    * company on jobkind. The payday and band cards are not asked on this path: payrollDerived works them out from it.
    */
   payroute?: PayRoute;
   /**
    * "Who pays you?" (one step before "How do you get paid?"): here = a company here, the pay card as built; abroad = a
    * client abroad, asked on its own card (abroad). Not answered = here (rows started before this card).
    */
   payer?: 'here' | 'abroad';
   /**
    * A CLIENT ABROAD: how it reaches them, the client's name and the pay card's own questions (where it lands, how
    * often, the days, pesos each time). Kept in the sign-up answers only: never users.pay_route (no who/from here, and
    * the save drops "How do you get paid?" when they pick abroad). Always waits for a person (payCheckState 'abroad').
    */
   abroad?: AbroadRoute;
   /** "Your pay" after the history was read: path = the history read it was shown for; anyway = "Continue anyway". */
   paymatch?: { v: 'ok' | 'anyway'; path: string };
   /** Money sent to family each month ('no' → amount null). */
   famsend?: { has: 'yes' | 'no'; amount: number | null };
   /** SIGN-UP PAYROLL PATH, family money: the first name of the person who sends it (checked like the pay card's name). */
   famname?: string;
};
export type BizPhotoAnswer = { type: BizType; status: 'read' | 'sent' | 'skip' | 'call' };
export type BizAskAnswer = { type: BizType; v?: string; n?: number; text?: string };
export type CardId = keyof IntakeAnswers;

/** What the AI read from one upload (check-loan-input kind prescreen_intake_read). Tied to the file it read. */
export type IntakeRead = {
   path: string;
   status: 'read' | 'unreadable' | 'timeout' | 'failed';
   readable: boolean;
   doc_type: string | null;
   monthly_php: number | null;
   period_days: number | null;
   /**
    * A history: the days its files really show, when that is not period_days (first date to last). Two photos a year
    * apart do not show a year: the days between them that no photo shows are left out. A statement-step read always has
    * it (borrower_statements.days_covered). Absent = nothing is left out; historyDays() reads it.
    */
   shown_days?: number;
   currency: string | null;
   warnings: string[];
   // WHAT'S MISSING (supabase/functions/_shared/proofGaps.ts): the facts it asks from. Absent on older reads.
   /** The document's own period, YYYY-MM-DD (a payslip's cut-off dates). */
   period_start?: string | null;
   period_end?: string | null;
   /** A history: money in by bank / wallet account (bank + last digits), largest first, at most 3. */
   bank_in?: Array<{ source: string; ending: string | null; php: number; count: number }>;
   /** A history: the longest stretch of 7+ days with no line, inside the dates it covers. */
   history_hole?: { from: string; to: string; days: number } | null;
   /**
    * A payslip (intakeRead.ts payslipCard, from the AI's list of every payslip on the pages): got = the payslips
    * received by their dates ("Nov 1–15"), oldest first; full = together they make a month (monthly_php is then
    * the month added up); need = the other cut-off still to send ("Nov 16–30"; '' = one cut-off, dates not
    * printed). Absent: not a payslip, or a read from before 2026-12-03.
    */
   pay_halves?: { got: string[]; full: boolean; need?: string };
   /**
    * A payslip: the take-home (net) pay for the same stretch monthly_php counts (one half-month payslip is half a
    * month; both halves are the month), from the payslips' own net lines (server intakeRead.ts). Only "left over"
    * reads it, and only with the full list (netPayPhp); the tier stays on monthly_php. Absent on older reads.
    */
   net_monthly_php?: number | null;
   /**
    * A history: monthly pay from the deposits on each payday answer ('d1530' = 15th and 30th, 'end' = month's end),
    * worked out on the server (supabase/functions/_shared/paydayPay.ts). Absent on reads from before 2026-12-04.
    */
   payday_php?: Partial<Record<'d1530' | 'end', number>>;
   /** A history: monthly_php is a pay line found in the rows, or only the money coming in. Absent on older reads. */
   pay_source?: 'pay_line' | 'money_in';
   /**
    * TURNOVER IS NOT INCOME (2026-12-13), for the TEAM only: what is left of the money in (monthly_php, when it is the
    * money in) after taking out what plainly is not income: their own accounts, loans, reversals, money going back and
    * forth with the same wallet numbers. Absent = nothing was taken out. It is shown and asked about; it never sets a
    * tier or a hold (monthly_php does, as before). `wallet` = how the wallet is used (counts and totals only, never a
    * number or a name).
    */
   clean_php?: number;
   wallet?: {
      days: number;
      payments_in: number;
      senders: number;
      two_way: number;
      in_php: number;
      out_php: number;
      back_forth_php: number;
      business: boolean;
      passing: boolean;
      /**
       * Read since the income interview learned to ask about it (2026-12-13). A read saved before has none, so an
       * interview already under way is never given a new question in the middle of its saved answers.
       */
      interview?: boolean;
   } | null;
   // money-in history (family proof, GCash)
   monthly_in?: number | null;
   betting?: { total_php: number; count: number } | null;
   senders?: Array<{ label: string; months: number }>;
   regular?: boolean | null;
   // a bill
   amount_due?: number | null;
   due_date?: string | null;
   months_late?: number | null;
   // INTERVIEW (spec 3.10 / 3.11): worked out in code from the extracted lines (supabase/functions/_shared/intakeHistory.ts).
   holder_name?: string | null;
   /**
    * STATEMENT STEP (spec 3.11 update): true = this GCash-card read came from the statement step (it can stand in
    * for the income proof when it shows money coming in); 'none' = they could not give one, a person decides
    * (never asked for the history again).
    */
   statement?: true | 'none';
   /**
    * STATEMENT STEP (2026-12-13): this statement is too thin to stand in for the income proof: 'short' = it covers
    * `days` days (under two weeks), 'old' = its last row is `days` days before the day it was read. It is still the
    * history (betting, lenders). Stamped when it is read (statementCoverage.thinStatement); absent = fine, or a read
    * from before this rule (unchanged).
    */
   thin?: { why: 'short' | 'old'; days: number };
   /** Whole months between the document's last date and the day it was read (0 = this month). */
   age_months?: number | null;
   history?: {
      lines: number;
      from: string | null;
      to: string | null;
      span_days: number;
      active_days: number;
      longest_gap_days: number;
      stops_early: boolean;
      missing: boolean;
      short: boolean;
      largest_in: Array<{ php: number; date: string; text: string }>;
      money_in: number;
      bet: {
         total: number;
         shareOfIn: number | null;
         days: number;
         count: number;
         names: string[];
         patterns: { cashin_then_bet: number; late_night: number; after_loan: number };
         lenderOut: number;
         lenders: string[];
         hold: boolean;
         holdWhy: string[];
      };
      /** Round unnamed payments between midnight and 6 AM, when it is a habit: a question for the call only. */
      night_pays?: { count: number; total: number; nights: number };
   } | null;
   /**
    * EVIDENCE: the GScore screenshot read (supabase/functions/_shared/gscoreRead.ts). Never shown to the borrower; the
    * server writes it to the evidence record itself.
    */
   gscore?: {
      is_gscore_screen: boolean;
      score: number | null;
      has_gcredit: boolean | null;
      gcredit_limit: number | null;
      gcredit_used: number | null;
   } | null;
   /**
    * EVIDENCE business branch: one business photo's small read (supabase/functions/_shared/bizRead.ts). The server
    * writes it to the evidence record itself; the phone only uses matches_ask and, for online selling, the orders figure.
    */
   biz?: {
      photo: string;
      matches_ask: boolean;
      what_it_shows: string | null;
      numbers: Partial<Record<'prices' | 'orders_total' | 'earnings_total' | 'receipt_date' | 'receipt_total' | 'plate_seen', unknown>>;
   } | null;
   /**
    * EVIDENCE apps recording (supabase/functions/_shared/appsRead.ts): ONLY how readable the recording was. What it
    * showed is written by the server to the team's evidence record and never comes back to the phone.
    */
   apps?: { quality: 'ok' | 'too_fast' | 'looks_edited' | 'not_home_screen' | null } | null;
   /**
    * PAYROLL PATH: a payslip's employer as printed (written on the read only on a stamped row, by the server's reader).
    * Only the "company said" flag reads it.
    */
   employer?: string | null;
   /**
    * PAYROLL PATH: the newest payslip on this read, as printed (written only on a stamped row, by the server's reader):
    * its take-home pay for that pay period (never made monthly), gross, all deductions, the period and the pay date when
    * printed. Only unnamed pay is checked against it (unnamedPayState).
    */
   slip?: PayslipFacts;
   /**
    * PAYROLL PATH (review P3): the paper checks for fake or edited papers, done on the payslip when it was read (the
    * file's own tags, the paper's math, what the reader saw, the name and age: paperChecks.ts). ok = none of them failed.
    * Absent = not checked: unnamed pay is never counted by such a payslip.
    */
   slip_check?: { ok: boolean; why: string[] };
   /**
    * PAYROLL PATH: this history against their "How do you get paid?" answer (supabase/functions/_shared/payRoute.ts
    * payRouteCheck), worked out by the server when it read the history card on a stamped row. Tied to this read (a new
    * history is checked again) and to the answer it was checked against (route: payrollRouteKey).
    */
   payroll_check?: PayrollCheck;
   /**
    * A CLIENT ABROAD: the money in near the days they said (the server, intakeAbroadCheck.ts), for the person deciding.
    * Information only, never a rule: this route always waits for a person. Review P6: kept in pre_screenings.intake_pay
    * (never in intake_reads, never sent to the phone); the server puts it back on this very read (abroad_key).
    */
   abroad_check?: AbroadCheck;
   /** Review P6: filesKey of this read's files, when a client abroad's history lines were made for it (kept apart). */
   abroad_key?: string;
   /**
    * PAYROLL PATH, review R5: what the phone may know of the pay check, worked out by the server: the "Your pay" card's
    * view and whether the AI chat is skipped, for the answers it was worked out with (their pay answer, the history's
    * files and the payslip's files). The check itself (lines, the AI's notes, which part failed) and the payslip's
    * paper check are kept in pre_screenings.intake_pay, which no borrower-callable function returns.
    */
   pay_view?: PayView;
   /** In the reply to a payslip upload only: the history card's pay_view again, with this payslip (never saved). */
   gcash_view?: PayView;
   /** Review R5: filesKey of this read's files, so its private pay check is put back only on this very read. */
   pay_key?: string;
};
/** PAYROLL PATH, review R5: the pay check as the phone sees it (see IntakeRead.pay_view). */
export type PayView = {
   route: string;
   files: string;
   proof: string;
   view: 'found' | 'not_seen' | 'ask_period' | 'neutral' | null;
   /** ask_period only: the payday to show the history of (the payslip's pay date, else its period's end). */
   day?: string | null;
   skip: boolean;
};
/** A CLIENT ABROAD: how the money reaches them. */
export type AbroadVia = 'wise' | 'paypal' | 'payoneer' | 'upwork' | 'remit' | 'bank';
/** A CLIENT ABROAD: their answer (the pay card's questions, plus how it reaches them and the client's name). */
export type AbroadRoute = Pick<PayRoute, 'where' | 'account' | 'when' | 'days' | 'amount'> & { via: AbroadVia; client: string };
/**
 * A CLIENT ABROAD: up to 2 money-in lines near the days they said, as printed (day, amount, sender, currency), each
 * marked when it names the service they picked, is in a foreign currency, or names the client. near = false: no fixed
 * days (every week, days that change), the biggest money in instead. route = abroadRouteKey of the answer it was made for.
 */
export type AbroadCheck = {
   route: string;
   near: boolean;
   rows: Array<{ date: string; amount: number; sender: string | null; currency: string; marks: Array<'service' | 'foreign' | 'client'> }>;
};
/** PAYROLL PATH: what the history showed against the pay card. Facts only: the words are the team's (intakePlacement.ts). */
/** PAYROLL PATH: one payslip's figures as printed (see IntakeRead.slip). */
export type PayslipFacts = {
   net: number | null;
   gross: number | null;
   deductions: number | null;
   start: string | null;
   end: string | null;
   pay_date: string | null;
};
/**
 * PAYROLL PATH, unnamed pay (a line on the day and the amount they said with no usable sender printed: a number, a
 * masked name, "Instapay transfer"): how it stands against the payslip read on the row. payslip_ok = the line is the
 * payslip's take-home pay (within ₱100 or 1%) on its pay date (3 days before to 5 after; no pay date printed: the
 * period's end to 7 days after) and the company they typed is the payslip's employer. other_period = the history does
 * not reach the payslip's payday, so it cannot be told.
 */
export type UnnamedState = 'payslip_ok' | 'no_payslip' | 'company_off' | 'amount_off' | 'day_off' | 'other_period' | 'newer_off';
/** The AI's sense check of unnamed pay: wait = not back in time; failed = down or out of credit; off = switch off. */
export type PayAiVerdict = 'salary' | 'not_salary' | 'unsure' | 'wait' | 'failed' | 'off';
export type UnnamedPay = {
   date: string;
   amount: number;
   /** What the server saw when it checked (the evaluation checks again against the payslip on the row now). */
   state: UnnamedState;
   net: number | null;
   pay_date: string | null;
   period: { start: string | null; end: string | null } | null;
   /** The days the history covers (first and last money line). */
   cover: { from: string; to: string } | null;
   /** The one "add the history that shows …" ask was already made for this history (asked once, never again). */
   asked?: boolean;
   /** key = payAiKey of the facts it judged (review P5): another key = no verdict (asked again). */
   ai?: { verdict: PayAiVerdict; why: string | null; key?: string };
};
export type PayrollCheck = {
   status: 'matched' | 'mismatch' | 'not_found' | 'no_history' | 'cash';
   /** The pay seen, as printed: at most 2 lines (day, pesos, the sender's name as the history shows it). */
   rows: Array<{ date: string; amount: number; sender: string | null }>;
   /** The money seen came under their own name or from their own number: never their pay (status is then not 'matched'). */
   from_self: boolean;
   /** payrollRouteKey of the answer it was checked against: another answer makes it stale. */
   route: string;
   /** For the team: the payday looked at, and whether the day, the amount and the sender agreed (null = can't tell). */
   payday?: string | null;
   day_ok?: boolean | null;
   amount_ok?: boolean | null;
   sender_ok?: boolean | null;
   /** PAYROLL PATH: matched by the payslip (unnamed pay that is the payslip's take-home and the AI read as wages). */
   by?: 'payslip';
   /** PAYROLL PATH: unnamed pay, checked against the payslip (absent: a named sender, or a read from before). */
   unnamed?: UnnamedPay;
   /** Review P1: older paydays the history covers with no pay on them, while the newest has it (the paymatch hold). */
   missed?: string[];
   /** Not found: the last pay seen on a covered payday before the one with nothing ("Last seen"). */
   last_seen?: { date: string; amount: number } | null;
   /** Review P3: pay on a payday from a person's name, a masked name or a phone number (shown masked: "JO*** RA***"). */
   person_line?: { date: string; amount: number; shown: string } | null;
   /** A payday before the day it was sent, after the history's last day: the history stops before it (ends_early). */
   ends_before?: string | null;
   /** Review P1: a payday before the day it was sent that the history shows, but it stops before the pay could land. */
   not_yet?: { payday: string; ends: string } | null;
   /** Review P2: weekly pay, the rhythm the pay lines show (7 or 14 days); null = no steady rhythm. */
   every_days?: 7 | 14 | null;
   /** Review P2: weekly pay with lines like it, but no rhythm to check the last paydays by (paycheck). */
   weekly_unchecked?: boolean;
   /**
    * Round Q1: the payday before the sending day the history shows paid, the one the ✅ rests on. A 'matched' check
    * without it (a read from before) never lets the ✅ through.
    */
   judged?: string;
   /** Round Q1: no payday was judged; why, in the team's words ("Paydays not checked: they said the payday changes"). */
   unchecked?: string;
   /** Round Q3: Manila's day the history was read: its paydays were judged as of this day. */
   read_day?: string;
   /** The days the history shows (first to last printed day or money line). */
   span?: { from: string; to: string } | null;
   /** Review P5: which files this history read is (filesKey of every path, not only the first). */
   files_key?: string;
   /** Review P12: the "add the history that shows …" ask was made on this row once (never again, whatever history comes). */
   asked?: boolean;
   /** Review P7: the pay candidates (about the amount they said), newest first; kind = who sent it (payLines.ts). */
   lines?: PayLine[];
   /** Review R3: the pay on each payday that has it (newest first), the payday the check matched and older. */
   paid?: PaidLine[];
   /** Review P2: the money lines around the candidates as tokens only (never the words as printed), for the AI. */
   ctx?: PayCtxLine[];
};
/** PAYROLL PATH: a pay candidate line of a history (payLines.ts senderKind). */
export type PayLine = {
   date: string;
   amount: number;
   kind: 'company' | 'none' | 'person' | 'masked' | 'phone' | 'number';
   /** Review R3: the sender token and the bank's own type words (payLines.ts), to compare unnamed lines with each other. */
   sender?: string;
   words?: string[];
};
/** Review R3: the pay on one payday of the history (the line, or the parts' total), as the check placed it. */
export type PaidLine = PayLine & { payday: string };
/** PAYROLL PATH: one money line for the AI: a sender token ("[no sender printed]") and fixed type words, nothing else. */
export type PayCtxLine = { date: string; amount: number; sender: string; words: string[] };
/** extra = the other account sent on the "help us understand" card. */
/**
 * Rules stamped on the pre-screening when it starts (pre_screening_start, migration 20261129200000 section 8),
 * kept with the reads so the phone and the server see the same cards. history30 = the 30-day statement from
 * every applicant (spec "3.11 update"; switch prescreen_config.history_all).
 */
export type IntakeRules = {
   history30?: boolean;
   /**
    * EMMA'S LIST (switch signup_full_list, migration 20261215210000): stamped on the pre-screening at its start, like
    * history30, so people mid-way and older rows keep the cards they had. On: hours a day, how long in this job, extra
    * income, rent, bills and the backup plan for everyone working; lending apps used before; the GScore; the bill photo
    * only for a loan for bills or school; "left over" from the take-home pay, the costs hold in every band.
    */
   full_list?: boolean;
   /**
    * EVIDENCE: the evidence_signup switch is on for this person. Set ONLY on the phone (never stamped on the server),
    * so the server's cards and its end are the same with the switch on or off.
    */
   evidence?: boolean;
   /** EVIDENCE business branch: evidence_business is on too (set ONLY on the phone, with `evidence`). */
   business?: boolean;
   /** EVIDENCE apps recording: evidence_apps_recording is on too (set ONLY on the phone, with `evidence`). */
   apps?: boolean;
   /**
    * PAYROLL PATH (switch signup_payroll_path, migration 20261220180000): stamped at the start like full_list. For a job:
    * job kind + company, "How do you get paid?" (payday and band worked out from it), the payslip, that account's history
    * checked against the pay, a bill from everyone, money sent to family. It implies the full list (fullList).
    */
   payroll?: boolean;
};
export type IntakeReads = Partial<Record<'proof' | 'bill' | 'gcash' | 'extra' | 'gscore' | BizSlotCard | 'apps' | 'appsshots', IntakeRead>> & {
   rules?: IntakeRules;
   /**
    * SIGN-UP PAYROLL PATH, server only: the kind of job they typed at "What is your job?" (jobkindGuess of the row's own
    * job question, intakePlacement.ts serverReads). Never saved and never taken from the saved reads; the phone has none.
    */
   job_typed?: 'bpo' | 'va' | 'other' | null;
   /**
    * SIGN-UP PAYROLL PATH, server only: the company pairs the team marked "Same company" on the pre-screening page
    * (intake_company_pairs), as companyKey keys, never the pair made from this row itself. Never saved and never taken
    * from the saved reads (intakePlacement.ts serverReads); the phone has none, so the server's result wins.
    */
   company_pairs?: CompanyPair[];
   /**
    * SIGN-UP PAYROLL PATH, server only (round Q3): Manila's day the pre-screening was Sent (intakePlacement.ts
    * serverReads). Never saved and never taken from the saved reads; the phone has none.
    */
   send_day?: string | null;
};
/** Two names the team said are one company (companyKey of each: the name they typed, the employer on the payslip). */
export type CompanyPair = { said: string; seen: string };

// The bands follow the five tiers (George, 2026-11-30; spec 1d): under 10,000 / 10,000 to 14,000 / over
// 14,000 to 20,000 / over 20,000 to 25,000 / over 25,000. The upper edges are inclusive (exactly 14,000 is
// the second band), the same as app_private.ladder_group_for_php. `lo` is the round figure the band starts
// from, as it is said back to them ("You told us ₱20,000 ...").
export const BAND_IDS: readonly BandId[] = ['u10', 'b10', 'b14', 'b20', 'b25'];
export const BANDS: Record<BandId, { label: Text; short: string; lo: number; hi: number | null; mid: number; slug: string }> = {
   u10: {
      label: { en: 'Under ₱10,000', fil: 'Mas mababa sa ₱10,000' },
      short: 'under ₱10k',
      lo: 0,
      hi: 10_000,
      mid: 7_500,
      slug: 'under_10k'
   },
   b10: {
      label: { en: '₱10,000 – 14,000', fil: '₱10,000 – 14,000' },
      short: '₱10–14k',
      lo: 10_000,
      hi: 14_000,
      mid: 12_000,
      slug: '10_14k'
   },
   b14: {
      label: { en: '₱14,001 – 20,000', fil: '₱14,001 – 20,000' },
      short: '₱14–20k',
      lo: 14_000,
      hi: 20_000,
      mid: 17_000,
      slug: '14_20k'
   },
   b20: {
      label: { en: '₱20,001 – 25,000', fil: '₱20,001 – 25,000' },
      short: '₱20–25k',
      lo: 20_000,
      hi: 25_000,
      mid: 22_500,
      slug: '20_25k'
   },
   b25: { label: { en: 'More than ₱25,000', fil: 'Higit sa ₱25,000' }, short: '₱25k+', lo: 25_000, hi: null, mid: 25_000, slug: '25k_plus' }
};
export const bandOfPhp = (php: number): BandId =>
   php < 10_000 ? 'u10' : php <= 14_000 ? 'b10' : php <= 20_000 ? 'b14' : php <= 25_000 ? 'b20' : 'b25';
/** The lower of two bands (evidence can only shrink the start). */
export const lowerBand = (a: BandId, b: BandId): BandId => (BAND_IDS.indexOf(a) <= BAND_IDS.indexOf(b) ? a : b);

type Opt = { id: string; label: Text };
const o = (id: string, en: string, fil: string): Opt => ({ id, label: { en, fil } });

export const OPTIONS = {
   work: [
      o('job', 'I have a job', 'May trabaho ako'),
      o('sell', 'I sell or freelance', 'Nagbebenta o freelance ako'),
      o('family', 'I get money from family', 'Pamilya ang nagbibigay ng pera'),
      o('student', 'I’m a student', 'Estudyante ako'),
      o('none', 'Nothing right now', 'Wala pa ngayon')
   ],
   famwho: [
      o('children', 'My children', 'Mga anak ko'),
      o('partner', 'My partner', 'Partner ko'),
      o('parents', 'My parents', 'Mga magulang ko'),
      o('relatives', 'Other relatives', 'Ibang kamag-anak')
   ],
   famoften: [
      o('month', 'Every month', 'Buwan-buwan'),
      o('weeks', 'Every few weeks', 'Kada ilang linggo'),
      o('changes', 'It changes', 'Pabago-bago')
   ],
   famwhen: [
      o('start', 'Start of the month', 'Simula ng buwan'),
      o('d15', 'Around the 15th', 'Mga ika-15'),
      o('end', 'End of the month', 'Katapusan ng buwan'),
      o('changes', 'It changes', 'Pabago-bago')
   ],
   payday: [
      o('d1530', '15th and 30th', 'Kinsenas at katapusan'),
      o('end', 'End of the month', 'Katapusan ng buwan'),
      o('week', 'Every week', 'Linggo-linggo'),
      o('day', 'Every day', 'Araw-araw'),
      o('changes', 'It changes', 'Pabago-bago')
   ],
   worktime: [o('full', 'Full-time', 'Full-time'), o('part', 'Part-time', 'Part-time'), o('call', 'On call', 'On call')],
   yesno: [o('no', 'No', 'Wala'), o('yes', 'Yes', 'Meron')],
   sidefrom: [
      o('sell', 'Selling things', 'Pagbebenta'),
      o('ride', 'Delivery or rides', 'Delivery o rides'),
      o('family', 'Family sends money', 'Padala ng pamilya'),
      o('other', 'Something else', 'Iba pa')
   ],
   late: [
      o('no', 'No', 'Wala'),
      o('little', 'Yes, under 2 months', 'Oo, wala pang 2 buwan'),
      o('more2', 'Yes, more than 2 months', 'Oo, higit sa 2 buwan')
   ],
   billsby: [
      o('family', 'My parents or family', 'Magulang o pamilya ko'),
      o('partner', 'My partner', 'Partner ko'),
      o('rent', 'They’re included in my rent', 'Kasama na sa renta ko'), // FIL: native check
      o('employer', 'My employer (I live where I work)', 'Amo ko (doon ako nakatira)'),
      o('other', 'Someone else', 'Iba')
   ],
   owe: [
      o('app', 'A lending app', 'Lending app'),
      o('bank', 'A bank or motorcycle loan', 'Bangko o motor loan'),
      o('p56', '5-6 or a private lender', '5-6 o private lender'),
      o('family', 'Family or friends', 'Pamilya o kaibigan'),
      o('store', 'A store or employer', 'Tindahan o amo')
   ],
   ontime: [o('no', 'On time', 'On time'), o('yes', 'Late', 'Late')],
   // Spec 3.7: said ₱20,000+ → "Why add Moodeng?" (having options / lower interest are neutral).
   appwhyRich: [
      o('options', 'I like having options', 'Gusto ko ng maraming pagpipilian'),
      o('lower', 'Lower interest here', 'Mas mababa ang interes dito'),
      o('limit', 'My limit there is used up', 'Ubos na ang limit ko doon'),
      o('no', 'They said no', 'Hindi sila pumayag'),
      o('late', 'I’m late with them', 'Late ako sa kanila'),
      o('rather', 'I’d rather not', 'Ayoko na lang')
   ],
   appwhy: [
      o('limit', 'My limit is used up', 'Ubos na ang limit ko'),
      o('interest', 'The interest is too high', 'Masyadong mataas ang interes'),
      o('no', 'They said no', 'Hindi sila pumayag'),
      o('late', 'I’m late with them', 'Late ako sa kanila'),
      o('rather', 'I’d rather not', 'Ayoko na lang')
   ],
   g1: [
      o('low', 'Under ₱500', 'Mas mababa sa ₱500'),
      o('mid', '₱500 – 2,000', '₱500 – 2,000'),
      o('high', 'More than ₱2,000', 'Higit sa ₱2,000')
   ],
   g2: [o('no', 'No', 'Hindi'), o('some', 'Once or twice', 'Isa o dalawang beses'), o('often', 'Often', 'Madalas')],
   people: [o('me', 'Just me', 'Ako lang'), o('few', '1–2 people', '1–2 tao'), o('many', '3 or more', '3 o higit pa')],
   purpose: [
      o('bills', 'Bills', 'Bills'),
      o('food', 'Food', 'Pagkain'),
      o('transport', 'Transport or work costs', 'Pamasahe o gastos sa trabaho'),
      o('school', 'School', 'Eskwela'),
      o('stock', 'Stock for selling', 'Paninda'),
      o('health', 'Health', 'Kalusugan'),
      o('loan', 'To pay another loan', 'Pambayad sa ibang utang'),
      o('other', 'Something else', 'Iba pa')
   ],
   forwho: [o('me', 'For me', 'Para sa akin'), o('family', 'For a family member', 'Para sa kapamilya')],
   rentmode: [o('none', 'I don’t pay rent', 'Walang renta'), o('share', 'I share it', 'Hati kami')], // FIL: native check
   mismatch: [
      o('proof_right', 'The proof is right', 'Tama ang proof'),
      o('sales', 'That was sales, not what I keep', 'Benta iyon, hindi ang natitira sa akin'),
      o('cash', 'I get the rest in cash', 'Cash ko nakukuha ang iba'),
      o('other_account', 'It’s in another account', 'Nasa ibang account')
   ],
   // EVIDENCE cards (evidence spec 2026-12-07, phase 2).
   jobstart: [
      o('lt4', 'Less than 4 months', 'Wala pang 4 na buwan'), // FIL: native check
      o('4to12', '4 to 12 months', '4 hanggang 12 buwan'), // FIL: native check
      o('gt12', 'More than a year', 'Higit isang taon') // FIL: native check
   ],
   lands: [
      o('gcash', 'GCash', 'GCash'),
      o('maya', 'Maya', 'Maya'),
      o('bank', 'Bank', 'Bangko'), // FIL: native check
      o('cash', 'Cash', 'Cash')
   ],
   gcredit: [
      o('no', 'No', 'Hindi'), // FIL: native check
      o('yes', 'Yes', 'Oo') // FIL: native check
   ],
   // FULL LIST (rules.full_list): hours a day, stored as the number (4 = "4 or less", 12 = "12 or more").
   hours: [
      o('4', '4 or less', '4 pababa'), // FIL: native check
      o('6', '6', '6'),
      o('8', '8', '8'),
      o('10', '10', '10'),
      o('12', '12 or more', '12 pataas') // FIL: native check
   ],
   // FULL LIST: "Have you borrowed from a lending app before?"
   apphist: [
      o('no', 'No', 'Hindi pa'), // FIL: native check
      o('yes', 'Yes', 'Oo') // FIL: native check
   ],
   // PAYROLL PATH: "What kind of job?"
   jobkind: [
      o('bpo', 'Call center or BPO', 'Call center o BPO'), // FIL: NEEDS A NATIVE SPEAKER CHECK
      o('va', 'Virtual assistant', 'Virtual assistant'), // FIL: NEEDS A NATIVE SPEAKER CHECK
      o('other', 'Another job', 'Ibang trabaho') // FIL: NEEDS A NATIVE SPEAKER CHECK
   ],
   // PAYROLL PATH: "Who pays you?" (one step before "How do you get paid?").
   payer: [
      o('here', 'A company here', 'Kumpanya dito'), // FIL: NEEDS A NATIVE SPEAKER CHECK
      o('abroad', 'A client abroad', 'Client sa abroad') // FIL: NEEDS A NATIVE SPEAKER CHECK
   ],
   // PAYROLL PATH, a client abroad: "How does your client pay you?"
   abroadvia: [
      o('wise', 'Wise', 'Wise'),
      o('paypal', 'PayPal', 'PayPal'),
      o('payoneer', 'Payoneer', 'Payoneer'),
      o('upwork', 'Upwork', 'Upwork'),
      o('remit', 'Remittance center', 'Remittance center'), // FIL: NEEDS A NATIVE SPEAKER CHECK
      o('bank', 'Bank transfer', 'Bank transfer') // FIL: NEEDS A NATIVE SPEAKER CHECK
   ],
   // FULL LIST: "Why not borrow there now?" on the lending-apps-before card.
   apphistwhy: [
      o('limit', 'Limit used up', 'Sagad na ang limit'), // FIL: native check
      o('interest', 'Interest too high', 'Mataas ang interes'), // FIL: native check
      o('no', 'They said no', 'Hindi na-approve'), // FIL: native check
      o('late', 'I’m late with them', 'May delay ako sa kanila'), // FIL: native check
      o('options', 'I like options', 'Gusto ko ng options'), // FIL: native check
      o('rather', 'Rather not say', 'Ayokong sabihin') // FIL: native check
   ]
} as const;

const ids = (list: readonly Opt[]) => list.map((x) => x.id);
const has = (list: readonly Opt[], v: unknown) => typeof v === 'string' && ids(list).includes(v);

/** The most a peso box takes (7 digits). */
export const MAX_PESO = 9_999_999;
const peso = (v: unknown, min = 1) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= MAX_PESO;
/** FULL LIST: a GScore box: a whole number 0–1000, or null for "I don't know" (the key must be there). */
export const MAX_GSCORE = 1000;
const gscoreOk = (x: Record<string, unknown> | null | undefined) =>
   Boolean(x) && 'gscore' in (x as object) && (x?.gscore === null || (typeof x?.gscore === 'number' && Number.isInteger(x.gscore) && x.gscore >= 0 && x.gscore <= MAX_GSCORE));
/** FULL LIST: hours a day (1–24). */
const hoursOk = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 24;
const shortText = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length <= 60;
/** Files per upload card. Send takes them all, + 2 from another account: 12 (pre_screening_submit, migration 20261217020000). */
// INTERVIEW (3.11): a 30-day history is several scrolling screenshots (was 2; the database takes 6 from migration 20261130100000).
export const MAX_FILES: Record<'proof' | 'bill' | 'gcash', number> = { proof: 3, bill: 1, gcash: 6 };
const uploadOk = (card: 'proof' | 'bill' | 'gcash') => (v: unknown) => {
   const files = (v as UploadValue | null)?.files;
   if ((v as UploadValue | null)?.skipped === true) return Array.isArray(files) && files.length === 0;
   return (
      Array.isArray(files) &&
      files.length >= 1 &&
      files.length <= MAX_FILES[card] &&
      files.every((f) => f && typeof f.path === 'string' && f.path.length > 0 && f.path.length <= 200 && typeof f.mime === 'string')
   );
};

// ── Facts the "show when" rules use ─────────────────────────────────────────────────────────────────
export const usable = (r: IntakeRead | undefined) => Boolean(r && r.status === 'read' && r.readable);
/** A read counts only for the file the answer still points at (a new upload makes an old read stale). */
export const readFor = (a: IntakeAnswers, reads: IntakeReads, card: 'proof' | 'bill' | 'gcash'): IntakeRead | undefined => {
   const r = reads[card];
   const files = a[card]?.files ?? [];
   return r && files.some((f) => f.path === r.path) ? r : undefined;
};
const withAmount = (r: IntakeRead | undefined) => (usable(r) && typeof r?.monthly_php === 'number' && r.monthly_php > 0 ? r : undefined);
/**
 * STATEMENT STEP (spec 3.11 update, "one upload can serve as both"): the 30-day statement's own read, when it
 * shows money coming in (a figure, and incoming lines over the period). It then counts as the income proof:
 * the proof card is not asked and its figure is the shown income (the lower of said and shown still applies).
 * Only reads made by the statement step (statement: true); anything else is unchanged.
 */
export const statementIncomeRead = (a: IntakeAnswers, reads: IntakeReads): IntakeRead | undefined => {
   const r = statementCandidate(a, reads);
   if (!r) return undefined;
   const shown = statementShownPhp(a, r);
   // DOESN'T ADD UP (2026-12-04): a figure far below both the money coming in and what they said is a misread, not
   // their income: the statement is then not the proof (the proof card is asked; a person decides at the end).
   if (statementLooksOff(a, r, shown)) return undefined;
   return withAmount({ ...r, monthly_php: shown });
};
/** The statement read that could stand in for the proof (before its figure is checked). */
const statementCandidate = (a: IntakeAnswers, reads: IntakeReads): IntakeRead | undefined => {
   // Hotfix 2026-12-01: a proof already read with a figure stays the proof (the statement is then the 30-day
   // history only): a statement given after it never hides the answered proof card nor lowers what it shows.
   if (withAmount(readFor(a, reads, 'proof'))) return undefined;
   const r = readFor(a, reads, 'gcash');
   if (r?.statement !== true || (r.history?.money_in ?? 0) <= 0 || !(r.history?.largest_in?.length ?? 0)) return undefined;
   // TOO THIN (2026-12-13): a few days of money in, or a history that ended weeks ago, is not a month of income.
   if (r.thin) return undefined;
   return r;
};
/** A statement stamped too thin to be the proof is still their history, also once a real proof is in (betting, lenders). */
const thinKept = (a: IntakeAnswers, reads: IntakeReads): boolean => {
   const r = readFor(a, reads, 'gcash');
   return r?.statement === true && Boolean(r.thin);
};
/** For the team: the statement that was not used as the income proof because it is too thin, and why. */
export const statementThin = (a: IntakeAnswers, reads: IntakeReads): { why: 'short' | 'old'; days: number; inPhp: number } | null => {
   if (withAmount(readFor(a, reads, 'proof'))) return null;
   const r = readFor(a, reads, 'gcash');
   return r?.statement === true && r.thin ? { ...r.thin, inPhp: r.history?.money_in ?? 0 } : null;
};
/**
 * PAYDAY PAY (2026-12-04): what the statement shows they earn. A job paid on the 15th and 30th or at the month's
 * end: the deposits on those days (payday_php), not all the money coming in (friends, family, their own other
 * account); a pay line found in the rows still counts when it is more. Anyone else, or an older read: the read's
 * own figure. Pure.
 */
export const statementShownPhp = (a: IntakeAnswers, r: IntakeRead): number | null => {
   const own = typeof r.monthly_php === 'number' && r.monthly_php > 0 ? r.monthly_php : null;
   // PAYROLL PATH: the pay card's own days decide (payday_php only knows the 15th/30th and the month's end).
   const route = a.work === 'job' ? bandRouteOf(a) : null;
   const key = route ? payrollPaydayKey(route) : a.work === 'job' && (a.payday === 'd1530' || a.payday === 'end') ? a.payday : null;
   const payday = key ? (r.payday_php?.[key] ?? null) : null;
   if (payday == null || payday <= 0) return own;
   return r.pay_source === 'pay_line' && own != null ? Math.max(own, payday) : payday;
};
/** Money coming in per month on a history (its days, at least 28, as a month). Null without a history. */
export const monthlyInOf = (r: IntakeRead | undefined): number | null => {
   const h = r?.history;
   if (!h || !(h.money_in > 0)) return null;
   return Math.round((h.money_in * 30.4) / Math.max(h.span_days || 0, 28));
};
/** Under this share of the money coming in, a statement's figure needs a second look (when they said 2x more too). */
export const OFF_SHARE_OF_IN = 0.25;
/**
 * DOESN'T ADD UP: the statement's figure is under a quarter of the money coming in (₱10k+ a month), and they said at
 * least twice the figure. Pure.
 */
export const statementLooksOff = (a: IntakeAnswers, r: IntakeRead, shown: number | null): boolean => {
   const inMonth = monthlyInOf(r);
   const said = saidLowPhp(a);
   return shown != null && shown > 0 && inMonth != null && inMonth >= 10_000 && shown < OFF_SHARE_OF_IN * inMonth && said != null && said >= 2 * shown;
};
/** For the team: the statement figure that was not used because it doesn't add up, and the money in beside it. */
export const statementOff = (a: IntakeAnswers, reads: IntakeReads): { shownPhp: number; inPhp: number } | null => {
   const r = statementCandidate(a, reads);
   if (!r) return null;
   const shown = statementShownPhp(a, r);
   return statementLooksOff(a, r, shown) ? { shownPhp: shown as number, inPhp: monthlyInOf(r) as number } : null;
};
/** STATEMENT STEP: they could not give a statement ("I can't do any of these"): a person decides; never asked again. */
export const statementToPerson = (reads: IntakeReads) => reads.gcash?.statement === 'none';
/** The other account sent on the "help us understand" card, read and tied to the file still on the answer. */
export const extraRead = (a: IntakeAnswers, reads: IntakeReads): IntakeRead | undefined => {
   const r = reads.extra;
   if (a.mismatch?.v !== 'other_account' || !r || !(a.mismatch.files ?? []).some((f) => f.path === r.path)) return undefined;
   return r;
};
/** The proof card's own figure (before any other account). */
export const proofOnlyPhp = (a: IntakeAnswers, reads: IntakeReads): number | null =>
   (withAmount(readFor(a, reads, 'proof'))?.monthly_php as number) ?? null;
/**
 * The usable proof read with a monthly peso figure, if any. Its monthly_php is the PROVEN total: the proof
 * plus the other account when they sent one (spec 3.8: only proven money counts).
 */
export const proofRead = (a: IntakeAnswers, reads: IntakeReads): IntakeRead | undefined => {
   const base = withAmount(readFor(a, reads, 'proof')) ?? statementIncomeRead(a, reads);
   const extra = withAmount(extraRead(a, reads));
   if (!base && !extra) return undefined;
   return { ...((base ?? extra) as IntakeRead), monthly_php: (base?.monthly_php ?? 0) + (extra?.monthly_php ?? 0) };
};
/**
 * FULL LIST: the take-home pay a month when the income proof is a payslip that shows it (net_monthly_php), plus another
 * account they sent. Null otherwise, and always without the full list: the costs then come off the income figure as
 * before. Pure.
 */
export const netPayPhp = (a: IntakeAnswers, reads: IntakeReads): number | null => {
   if (!fullList(reads)) return null;
   const r = withAmount(readFor(a, reads, 'proof'));
   if (!r || r.doc_type !== 'payslip' || !(typeof r.net_monthly_php === 'number' && r.net_monthly_php > 0)) return null;
   return r.net_monthly_php + ((withAmount(extraRead(a, reads))?.monthly_php as number | undefined) ?? 0);
};
/**
 * FULL LIST: the only payslip read covers one of two pay days (the other half was not sent). Half a month's pay must not
 * be set against a month's rent and bills, so "left over" is not worked out until the month is in. Pure.
 */
export const halfMonthPay = (a: IntakeAnswers, reads: IntakeReads): boolean => {
   if (!fullList(reads)) return false;
   const r = readFor(a, reads, 'proof');
   if (!r || r.doc_type !== 'payslip') return false;
   return r.pay_halves ? !r.pay_halves.full : typeof r.period_days === 'number' && r.period_days <= 20;
};
/** What they said, as pesos: the bottom of their band (the least they claimed). */
export const saidLowPhp = (a: IntakeAnswers): number | null => (a.band ? BANDS[a.band].lo : null);
/** Spec 3.8: said more than 1.5× what the proof shows, or the proof shows no usable figure. */
export const MISMATCH_RATIO = 1.5;
/** Spec 3.8: said at least 2× what is proven after the card → a person decides. */
export const HOLD_RATIO = 2;
export const doesNotAddUp = (said: number | null, shown: number | null) => said != null && (shown == null || said > MISMATCH_RATIO * shown);
/** The amount they keep, when they said the figure was sales (the later card wins). */
export const keptPhp = (a: IntakeAnswers): number | null =>
   (a.mismatch2?.v === 'sales' ? a.mismatch2.kept : a.mismatch?.v === 'sales' ? a.mismatch.kept : null) ?? null;
/** `shown`: the band of the amount the AI read from the proof (null until one is read). */
export const shownBand = (a: IntakeAnswers, reads: IntakeReads): BandId | null => {
   const r = proofRead(a, reads);
   return r ? bandOfPhp(r.monthly_php as number) : null;
};
/**
 * `tier`: the LOWER of what they said (and what they keep, if they said it was sales) and what the proof
 * shows; what they said until a proof is read. Unproven income never raises it.
 */
export const tierOf = (a: IntakeAnswers, reads: IntakeReads): BandId | null => {
   if (!a.band) return null;
   const kept = keptPhp(a);
   const said = kept && kept > 0 ? lowerBand(a.band, bandOfPhp(kept)) : a.band;
   const shown = shownBand(a, reads);
   return shown ? lowerBand(said, shown) : said;
};
export const isFamily = (a: IntakeAnswers) => a.work === 'family';
/** The band the questions follow: family money always takes the longest set (lowest group). */
export const routeBand = (a: IntakeAnswers, reads: IntakeReads): BandId | null =>
   isFamily(a) ? (a.band ? 'u10' : null) : tierOf(a, reads);
const shortRoute = (a: IntakeAnswers, reads: IntakeReads) => {
   const b = routeBand(a, reads);
   return b === 'u10' || b === 'b10';
};
/** The 30-day statement rule is on for this pre-screening (stamped at its start; spec "3.11 update"). */
export const history30 = (reads: IntakeReads) => reads.rules?.history30 === true;
/**
 * EMMA'S LIST is on for this pre-screening (switch signup_full_list, stamped at its start like history30). The payroll
 * path (rules.payroll) implies it: hours, the take-home pay for "left over", the costs hold in every band.
 */
export const fullList = (reads: IntakeReads | null | undefined) => reads?.rules?.full_list === true || payrollPath(reads);
/** PAYROLL PATH is on for this pre-screening (switch signup_payroll_path, stamped at its start like full_list). */
export const payrollPath = (reads: IntakeReads | null | undefined) => reads?.rules?.payroll === true;
/** The payroll path's cards are this person's: the rule is stamped and they have a job (sellers, family money: as before). */
export const onPayroll = (a: IntakeAnswers, reads: IntakeReads | null | undefined) => payrollPath(reads) && a.work === 'job';
/**
 * The same rule for people who sell and people living on family money: where the money comes in, that account's history,
 * a bill, the extra "left over" lines (no pay card, no "Your pay", the AI chat stays). Students and nothing: as before.
 */
export const onMoneyIn = (a: IntakeAnswers, reads: IntakeReads | null | undefined) => payrollPath(reads) && (a.work === 'sell' || a.work === 'family');
/** A job, selling or family money on a stamped pre-screening: the path's shared parts (bill, left over, team lines). */
export const onMoneyPath = (a: IntakeAnswers, reads: IntakeReads | null | undefined) => onPayroll(a, reads) || onMoneyIn(a, reads);
/** FAMILY MONEY: the name they typed, 2–40 characters and a real name (the pay card's check: not "mama", "family", "ok"). */
export const famnameOk = (v: unknown): v is string => typeof v === 'string' && nameText(v).length >= 2 && v.length <= 40 && isPayerName(v) && !hasLinkText(v);
/** FAMILY MONEY: which answer a history was checked against (another name or account makes it stale). Pure. */
export const familyRouteKey = (name: string, lands: string | null | undefined) => `fam:${name.trim().toLowerCase().replace(/\s+/g, ' ')}:${lands ?? ''}`;
/** FAMILY MONEY: the check of their history for money from the name they typed, when it is of the answers now. Pure. */
export const familyCheckOf = (a: IntakeAnswers, reads: IntakeReads | null | undefined): PayrollCheck | null => {
   if (!onMoneyIn(a, reads) || a.work !== 'family' || !famnameOk(a.famname)) return null;
   const c = readFor(a, reads ?? {}, 'gcash')?.payroll_check;
   return c && c.route === familyRouteKey(a.famname, a.lands) ? c : null;
};
/**
 * PAYROLL PATH: the payday_php key the pay card's real days are (the 15th and the last day: d1530; once a month from the
 * 28th: end); null for any other days (then the read's own figure). Pure.
 */
export const payrollPaydayKey = (r: Pick<PayRoute, 'when' | 'days'>): 'd1530' | 'end' | null =>
   r.when === 'twice' && r.days[0] === 15 && (r.days[1] ?? 0) >= 30 ? 'd1530' : r.when === 'once' && (r.days[0] ?? 0) >= 28 ? 'end' : null;
/** PAYROLL PATH: the payday card's answer for each "How often?" (once a month: the month's end from the 25th, else "it changes"). For older readers only. */
export const payrollPayday = (r: Pick<PayRoute, 'when' | 'days'>): NonNullable<IntakeAnswers['payday']> =>
   r.when === 'twice' ? 'd1530' : r.when === 'weekly' ? 'week' : r.when === 'once' && (r.days[0] ?? 0) >= 25 ? 'end' : 'changes';
/**
 * PAYROLL PATH: the payslip's month as the tiers count it over its take-home pay (1–2), when a readable payslip shows
 * both; null otherwise. The payslip's monthly_php is its COUNTED pay (incomeLadder.ts countedPay: gross less only the
 * deductions past 20%, never below take-home), not plain gross. The pay card asks what they receive, so what they said
 * is scaled by this before it is set against the payslip. Pure.
 */
export const payslipGrossRatio = (a: IntakeAnswers, reads: IntakeReads | null | undefined): number | null => {
   const p = reads ? readFor(a, reads, 'proof') : undefined;
   if (!p || !usable(p) || p.doc_type !== 'payslip') return null;
   const gross = p.monthly_php;
   const net = p.net_monthly_php;
   if (typeof gross !== 'number' || typeof net !== 'number' || !(gross > 0) || !(net > 0) || net > gross) return null;
   const k = gross / net;
   return k <= 2 ? k : null;
};
/**
 * PAYROLL PATH: the payday and band cards' answers, worked out from "How do you get paid?" (its month: payRouteMonth, the
 * take-home pay they said; with a payslip that shows gross and take-home, that month as gross: payslipGrossRatio). The
 * payday is only for older readers: every sentence on the path uses the card's own days (payroll.ts payDaysText). Null
 * without a whole answer. Pure.
 */
export const payrollDerived = (v: unknown, ratio: number | null = null): { payday: NonNullable<IntakeAnswers['payday']>; band: BandId } | null =>
   validPayRoute(v as Partial<PayRoute> | null)
      ? { payday: payrollPayday(v as PayRoute), band: bandOfPhp(Math.round(payRouteMonth(v as PayRoute) * (ratio ?? 1))) }
      : null;
/**
 * The answers the cards are worked out from: on the payroll path the payday and band are the ones payrollDerived gives
 * (none until the pay card is answered); anywhere else the answers as they are. Pure.
 */
export const payrollAnswers = (a: IntakeAnswers, reads: IntakeReads | null | undefined): IntakeAnswers => {
   if (!onPayroll(a, reads)) return a;
   const out: IntakeAnswers = { ...a };
   delete out.payday;
   delete out.band;
   const d = payrollDerived(bandRouteOf(a), payslipGrossRatio(a, reads));
   return d ? { ...out, ...d } : out;
};
/** A CLIENT ABROAD: picked "A client abroad" at "Who pays you?" (not answered = a company here). Pure. */
export const isAbroad = (a: IntakeAnswers): boolean => a.payer === 'abroad';
/**
 * "Who pays you?" answered on a stamped row: a client abroad has no "How do you get paid?" nor "Your pay"; a company here
 * has no client-abroad answer. Changed (no answer = a company here), the history and "Your pay" go too, as for a changed
 * pay answer: the history card is asked again and the next history is checked for this answer (review A3; the save
 * drops the same on the server, pre_screening_intake_save 20261220190000). Other rows: as given. Pure.
 */
export const afterPayerAnswer = (prev: IntakeAnswers, next: IntakeAnswers, reads: IntakeReads): { next: IntakeAnswers; dropHistory: boolean } => {
   if (!payrollPath(reads)) return { next, dropHistory: false };
   const out = { ...next };
   if (out.payer === 'abroad') {
      delete out.payroute;
      delete out.paymatch;
   } else delete out.abroad;
   const dropHistory = (prev.payer ?? 'here') !== (out.payer ?? 'here') && Boolean(out.gcash || out.paymatch || reads.gcash);
   if (dropHistory) {
      delete out.gcash;
      delete out.paymatch;
   }
   return { next: out, dropHistory };
};
/**
 * A CLIENT ABROAD: their answer as a pay card answer for working out the band and the payday only (who = customers,
 * no sender: never a pay check, never users.pay_route). Null when it is not whole. Pure.
 */
export const abroadAsRoute = (r: AbroadRoute | null | undefined): PayRoute | null => {
   if (!r || typeof r !== 'object') return null;
   const route = {
      where: r.where,
      account: r.account ?? null,
      when: r.when,
      days: r.days,
      amount: r.amount,
      who: 'customers' as const,
      from: null
   };
   return validPayRoute(route) ? route : null;
};
const ABROAD_KEYS = ['via', 'client', 'where', 'account', 'when', 'days', 'amount'];
/** A CLIENT ABROAD: a whole answer (the pay card's checks, a service from the list, the client's name refused like a company's). Pure. */
export const validAbroad = (v: unknown): v is AbroadRoute => {
   const x = v as AbroadRoute | null;
   return (
      Boolean(x) &&
      typeof x === 'object' &&
      Object.keys(x as object).every((k) => ABROAD_KEYS.includes(k)) &&
      has(OPTIONS.abroadvia, x?.via) &&
      companyOk(x?.client) &&
      !hasLinkText(x?.account) &&
      abroadAsRoute(x) !== null
   );
};
/** A CLIENT ABROAD: the answer as its history lines keep it (another answer makes them stale). Pure. */
export const abroadRouteKey = (r: AbroadRoute): string =>
   [r.via, r.where, r.account ?? '', r.when, r.days.join('+'), r.amount, r.client.trim().toLowerCase()].join('|');
/**
 * PAYROLL PATH: the answer the band, the payday and the history card's words come from: "How do you get paid?" for a
 * company here, the client-abroad card's answer (as a route) for a client abroad. Pure.
 */
export const bandRouteOf = (a: IntakeAnswers): PayRoute | null =>
   isAbroad(a) ? abroadAsRoute(a.abroad) : validPayRoute(a.payroute) ? a.payroute : null;
/**
 * PAYROLL PATH: the two names are one company: sameCompany, or a pair the team marked "Same company" (the server's
 * reads.company_pairs, by companyKey; the phone has none). Pure.
 */
export const sameCompanyFor = (
   said: string | null | undefined,
   seen: string | null | undefined,
   reads: IntakeReads | null | undefined
): boolean => {
   if (sameCompany(said, seen)) return true;
   const x = companyKey(said);
   const y = companyKey(seen);
   return Boolean(x && y) && (reads?.company_pairs ?? []).some((p) => (p.said === x && p.seen === y) || (p.said === y && p.seen === x));
};
/** The pay card's answer as the check keeps it: another account, day, amount or company makes an old check stale. Pure. */
export const payrollRouteKey = (r: Pick<PayRoute, 'where' | 'account' | 'when' | 'days' | 'amount' | 'from'>): string =>
   [r.where, r.account ?? '', r.when, r.days.join('+'), r.amount, (r.from ?? '').trim().toLowerCase()].join('|');
/** PAYROLL PATH: the check of the history on the card now, against the pay card now; null when there is none (or it is stale). */
export const payrollCheckOf = (a: IntakeAnswers, reads: IntakeReads): PayrollCheck | null => {
   const c = readFor(a, reads, 'gcash')?.payroll_check;
   return c && !isAbroad(a) && validPayRoute(a.payroute) && c.route === payrollRouteKey(a.payroute) ? c : null;
};
/** PAYROLL PATH: "We found your pay" / "We can't see your pay here" is shown for these (no history or cash: no card). */
export const paymatchShown = (a: IntakeAnswers, reads: IntakeReads): boolean => payMatchView(a, reads) !== null;
/**
 * PAYROLL PATH: the AI chat after the cards adds nothing only when the pay is proven on paper: their pay was found in
 * the history as they said (this pay answer's check), under the sender's own name (never "Instapay transfer" with the
 * name unknown), next to a readable payslip whose employer is the company they named (a friend's name typed as the
 * company never matches a payslip). Anything less: the chat runs as before. Pure (the phone and the server ask the same).
 */
export const payrollSkipsInterview = (a: IntakeAnswers, reads: IntakeReads): boolean => {
   if (!onPayroll(a, reads)) return false;
   const c = payrollCheckOf(a, reads);
   // The phone (review R5): only the server's answer, for these very answers.
   if (!c) return payViewFor(a, reads)?.skip === true;
   const proof = readFor(a, reads, 'proof');
   return (
      c?.status === 'matched' &&
      !c.from_self &&
      c.sender_ok === true &&
      payCheckState(a, reads)?.hold === null &&
      usable(proof) &&
      proof?.doc_type === 'payslip' &&
      sameCompanyFor(a.jobkind?.company, proof.employer, reads)
   );
};
/**
 * PAYROLL PATH: where the pay check stands, for the hold and the team (null off the path: not stamped, or no job).
 * The automatic ✅ is possible ONLY at 'matched': this pay answer's check found the pay on the day, the amount and under
 * the sender's own name (not their own money), and the pay card's sender is the company on the job card.
 * paymatch = the pay was looked for and is not as they said; paycheck = it could not be checked, or not well enough.
 * Never a reject. Pure.
 */
export type PayCheckWhy =
   | 'matched'
   | 'mismatch'
   | 'not_found'
   | 'from_self'
   | 'cash'
   | 'stale'
   | 'no_history'
   | 'no_upload'
   | 'not_read'
   | 'no_answer'
   | 'from_other'
   | 'no_sender'
   | 'by_payslip'
   | 'unnamed_off'
   | 'ai_no'
   | 'ai_wait'
   | 'missed'
   | 'from_person'
   | 'ends_early'
   | 'not_yet'
   | 'weekly_unchecked'
   | 'slip_unchecked'
   | 'slip_flagged'
   | 'unnamed_newer'
   | 'abroad'
   | 'unchecked'
   | 'since_read';
/** A company name as the pay card and the job card both hold it: case, spaces at the ends and in between left out. */
const sameText = (x: string | null | undefined, y: string | null | undefined) => {
   // The database's twin compares lower(app_private.intake_name_text(...)) (review P9: one rule).
   const norm = (t: string | null | undefined) => nameText(t).toLowerCase();
   return norm(x) !== '' && norm(x) === norm(y);
};
export const payCheckState = (a: IntakeAnswers, reads: IntakeReads): { hold: 'paymatch' | 'paycheck' | null; why: PayCheckWhy } | null => {
   if (!onPayroll(a, reads)) return null;
   // A CLIENT ABROAD: no payslip and no employer to look for in the history. A person looks, every time, this round.
   if (isAbroad(a)) return { hold: 'paycheck', why: 'abroad' };
   // A job on the path and no whole pay answer: nothing to check the pay against (never the ✅ on the score alone).
   if (!validPayRoute(a.payroute)) return { hold: 'paycheck', why: 'no_answer' };
   // The pay card's sender is the company on the job card, word for word (the phone copies it; the save refuses any
   // other). Anything else: the check looked for someone else's money.
   if (!sameText(a.payroute.from, a.jobkind?.company)) return { hold: 'paycheck', why: 'from_other' };
   if (a.payroute.where === 'cash') return { hold: 'paycheck', why: 'cash' };
   const read = readFor(a, reads, 'gcash');
   if (!read) return { hold: 'paycheck', why: 'no_upload' };
   const c = read.payroll_check;
   if (!c) return { hold: 'paycheck', why: 'not_read' };
   if (c.route !== payrollRouteKey(a.payroute)) return { hold: 'paycheck', why: 'stale' };
   if (c.from_self) return { hold: 'paymatch', why: 'from_self' };
   // Round Q1, FAIL CLOSED: no payday was judged against the history (the payday changes, no dates, nothing due yet, a
   // payday it does not reach back to), or a 'matched' check that does not say which payday it rests on: a person looks.
   if (c.unchecked || (c.status === 'matched' && !c.judged)) return { hold: 'paycheck', why: 'unchecked' };
   // Round Q3: a payday they said fell between the day the history was read and the day they Sent: not shown, a person looks.
   if (paydaySinceRead(a.payroute, c, reads.send_day)) return { hold: 'paycheck', why: 'since_read' };
   // Review P1: every payday the history covers must show the pay; an older one with nothing is looked at by a person.
   if (c.status === 'matched' && c.missed?.length) return { hold: 'paymatch', why: 'missed' };
   // Review P1: a payday before the day it was sent that the history shows, but stops before the pay could land, with
   // nothing yet: a person looks (never an older payday instead). Review P2: weekly pay with no rhythm to check by.
   if ((c.status === 'matched' || c.status === 'no_history') && c.not_yet) return { hold: 'paycheck', why: 'not_yet' };
   if (c.weekly_unchecked) return { hold: 'paycheck', why: 'weekly_unchecked' };
   // Review P3: pay from a person's name, a masked name or a phone number never counts by itself: a person looks.
   if (c.status === 'matched' && c.person_line) return { hold: 'paycheck', why: 'from_person' };
   // The history stops before a payday that was due when it was sent: a person looks.
   if (c.status === 'matched' && c.ends_before) return { hold: 'paycheck', why: 'ends_early' };
   // Found on the day and the amount, but no name printed (a number, a masked name, "Instapay transfer"): they chose
   // the amount and the days, so any unnamed money could fit. A person looks.
   if (c.status === 'matched') {
      if (c.sender_ok === true) return { hold: null, why: 'matched' };
      // UNNAMED PAY: it counts only as the payslip's take-home pay on its payday, for the company they typed (checked
      // again here against the row as it is now: any line with no sender printed in the payslip's window, review P7),
      // on a payslip that passed the paper checks (P3), and only when the AI read THESE facts as wages (P5: its key).
      // The rules come before the switch (P10): a line failing them is paymatch whatever the AI switch says.
      const u = unnamedOf(c, a, reads);
      if (!u) return { hold: 'paycheck', why: 'no_sender' };
      // Review R3: a newer payday's unnamed line unlike the one the payslip matched: a person looks.
      if (u.state === 'newer_off') return { hold: 'paycheck', why: 'unnamed_newer' };
      if (u.state !== 'payslip_ok') return { hold: 'paymatch', why: 'unnamed_off' };
      const check = readFor(a, reads, 'proof')?.slip_check;
      if (!check) return { hold: 'paycheck', why: 'slip_unchecked' };
      if (!check.ok) return { hold: 'paycheck', why: 'slip_flagged' };
      const ai = c.unnamed?.ai;
      // Not the facts it judged (another history, line, payslip or pay answer): as if it never answered.
      if (!ai || ai.key !== payAiKey(c, a, reads, u.line, u.also)) return { hold: 'paycheck', why: 'ai_wait' };
      if (ai.verdict === 'off') return { hold: 'paycheck', why: 'no_sender' };
      if (ai.verdict === 'salary') return { hold: null, why: 'by_payslip' };
      if (ai.verdict === 'not_salary') return { hold: 'paymatch', why: 'ai_no' };
      return { hold: 'paycheck', why: 'ai_wait' };
   }
   if (c.status === 'mismatch' || c.status === 'not_found') return { hold: 'paymatch', why: c.status };
   return { hold: 'paycheck', why: c.status === 'cash' ? 'cash' : 'no_history' };
};
/**
 * PAYROLL PATH: a readable payslip names its employer, and it is not the company they typed. A friend's name typed as
 * the company would match that friend's transfers in the history; the payslip says who really pays them. A person looks
 * (the paycheck hold), never a reject. No payslip read, or no readable employer on it: nothing (as before). Pure.
 */
export const payslipEmployerOff = (a: IntakeAnswers, reads: IntakeReads): boolean => {
   if (!onPayroll(a, reads)) return false;
   const proof = readFor(a, reads, 'proof');
   if (!usable(proof) || proof?.doc_type !== 'payslip' || !companyReadable(proof.employer)) return false;
   return !sameCompanyFor(a.jobkind?.company, proof.employer, reads);
};
export const PAYSLIP_EMPLOYER_OFF = 'Pay check: the company they typed is not the employer on the payslip';
/**
 * PAYROLL PATH: they typed an employed job at "What is your job?" (a call center, a virtual assistant: the server's
 * reads.job_typed), then answered the cards as a seller, which skips the pay card. A person looks (the paycheck hold),
 * never a reject. Anyone whose typed job is not such a job, and the phone (it has no job_typed): nothing. Pure.
 */
export const typedJobThenSeller = (a: IntakeAnswers, reads: IntakeReads): boolean =>
   payrollPath(reads) && a.work === 'sell' && (reads.job_typed === 'bpo' || reads.job_typed === 'va');
export const TYPED_JOB_SELLER = 'Pay check: typed a job, then answered as a seller';
/** PAYROLL PATH: the pay check's state in the team's words (the hold's reason on the card). */
export const PAY_CHECK_WHY: Record<PayCheckWhy, string> = {
   matched: 'Pay seen in the history as they said',
   mismatch: 'Pay seen in the history, but on another day, another amount or from another sender',
   not_found: 'No pay like that in the history',
   from_self: 'The money came under their own name or number: not their pay',
   cash: 'Paid in cash: no history to check the pay against',
   stale: 'They changed the pay answer after the history was read',
   no_history: 'The history is another account, too short, or shows no money in',
   no_upload: 'No history of the pay account was sent',
   not_read: 'The history could not be read',
   no_answer: 'No pay answer',
   from_other: 'The pay card names someone other than the company on the job card',
   no_sender: 'Pay seen on the day, but the history does not say who sent it',
   by_payslip: 'Found by the payslip: no sender printed, the payslip’s take-home pay on its payday',
   unnamed_off: 'Pay seen on the day with no sender printed, and it is not the payslip’s take-home pay on its payday',
   ai_no: 'Pay seen on the day with no sender printed, and the AI says it does not read like wages',
   ai_wait: 'Not checked by the AI yet',
   missed: 'Pay seen, but not on every payday the history shows',
   from_person: 'Pay came from a person’s account: a person looks',
   ends_early: 'The history stops before their last payday',
   not_yet: 'Pay for their last payday not seen yet: the history ends before it could land',
   weekly_unchecked: 'Weekly pay: could not check the last paydays',
   slip_unchecked: 'The payslip has not been checked for edits yet',
   slip_flagged: 'The payslip failed a paper check',
   unnamed_newer: 'Pay with no sender printed on a newer payday is not like the line the payslip matched',
   abroad: 'Paid by a client abroad: a person looks',
   unchecked: 'Paydays not checked',
   since_read: 'A payday came after the history was sent'
};
/** A CLIENT ABROAD: the history lines for the answer on the card now; null when none were made (or they are stale). Pure. */
export const abroadCheckOf = (a: IntakeAnswers, reads: IntakeReads): AbroadCheck | null => {
   const c = readFor(a, reads, 'gcash')?.abroad_check;
   return c && isAbroad(a) && validAbroad(a.abroad) && c.route === abroadRouteKey(a.abroad) ? c : null;
};
const JOB_WORDS: Record<'bpo' | 'va' | 'other', string> = { bpo: 'Call center or BPO', va: 'Virtual assistant', other: 'A job' };
const VIA_WORDS: Record<AbroadVia, string> = {
   wise: 'Wise',
   paypal: 'PayPal',
   payoneer: 'Payoneer',
   upwork: 'Upwork',
   remit: 'a remittance center',
   bank: 'a bank transfer'
};
const MARK_WORDS: Record<'service' | 'foreign' | 'client', string> = {
   service: 'names the service',
   foreign: 'foreign currency',
   client: 'names the client'
};
/**
 * The mark in words. A remittance or cash-in center (Palawan, Cebuana, LBC, M Lhuillier…) also takes money in from
 * anyone here, so its line is only "from a remittance or cash-in service", never a sign of a client abroad (review A10).
 */
const markWords = (m: 'service' | 'foreign' | 'client', via: AbroadVia | undefined) =>
   m === 'service' && via === 'remit' ? 'from a remittance or cash-in service' : MARK_WORDS[m];
const MONTH_ABBR = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const dayWords = (iso: string) => {
   const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
   return m ? `${MONTH_ABBR[Number(m[2]) - 1]} ${Number(m[3])}` : iso;
};
/**
 * A CLIENT ABROAD, for the team (Telegram card and the admin page): "Job + pay: Virtual assistant for Brightline LLC
 * (client abroad, pays by Wise) · ₱27,000 on the 15th, taken out to GCash". Null without a whole answer. Pure.
 */
export const abroadJobLine = (kind: 'bpo' | 'va' | 'other' | null | undefined, r: AbroadRoute | null | undefined): string | null => {
   if (!validAbroad(r)) return null;
   const route = abroadAsRoute(r) as PayRoute;
   const into = accountName(route);
   return `Job + pay: ${JOB_WORDS[kind ?? 'other']} for ${r.client.trim()} (client abroad, pays by ${VIA_WORDS[r.via]}) · ${payPhrase(route)}${into ? `, taken out to ${into}` : ', taken out in cash'}`;
};
/**
 * A CLIENT ABROAD, for the team: "Pay in history: Dec 15 USD 480 from WISE PAYMENTS (names the service, foreign
 * currency) · …", "Pay in history: nothing near those days", or why there is none. Information, not a rule. Pure.
 */
export const abroadHistoryLine = (a: IntakeAnswers, reads: IntakeReads): string => {
   const read = readFor(a, reads, 'gcash');
   // What really happened (review B4): skipped (the photo picker failed them), never sent, a check for another answer,
   // a read made for the company-here answer, a history that could not be read, or a readable one read without this
   // check (the statement step runs it too since B4; an older read may not have it).
   if (!read) return a.gcash?.skipped === true ? 'Pay in history: they could not add the history (skipped)' : 'Pay in history: no history sent';
   const c = abroadCheckOf(a, reads);
   if (!c) {
      if (read.abroad_check) return 'Pay in history: they changed the pay answer after the history was read';
      if (read.pay_key || read.payroll_check) return 'Pay in history: read when they said a company here pays them, not looked at for the client abroad';
      return read.readable ? 'Pay in history: not looked at (this history was read without the client-abroad check)' : 'Pay in history: the history could not be read';
   }
   if (!c.rows.length) return c.near ? 'Pay in history: nothing near those days' : 'Pay in history: no money in';
   const lines = c.rows.map((x) => {
      const cur = (x.currency || 'PHP').toUpperCase();
      const amt = cur === 'PHP' ? `₱${Math.round(x.amount).toLocaleString('en-US')}` : `${cur} ${x.amount.toLocaleString('en-US')}`;
      const marks = x.marks.length ? ` (${x.marks.map((m) => markWords(m, a.abroad?.via)).join(', ')})` : '';
      return `${dayWords(x.date)} ${amt}${x.sender ? ` from ${x.sender}` : ', no sender printed'}${marks}`;
   });
   return `Pay in history: ${c.near ? '' : 'no fixed days, the biggest money in: '}${lines.join(' · ')}`;
};
/** The flag for a pay check state: "Pay check: not checked by the AI yet". */
export const payCheckFlag = (why: PayCheckWhy) => `Pay check: ${PAY_CHECK_WHY[why].charAt(0).toLowerCase()}${PAY_CHECK_WHY[why].slice(1)}`;
const DAY_MS_ = 86_400_000;
const isoDay = (d: string | null | undefined) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null);
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS_).toISOString().slice(0, 10);
/**
 * PAYROLL PATH, round Q3: the first payday they said that falls on or after the day the history was read and before the
 * day they Sent (the history could not show it). Once or twice a month: their days (a day past the month's end is its
 * last day); weekly: the rhythm the check found, from the payday it judged. Null: none, or no Send day (the phone). Pure.
 */
export const paydaySinceRead = (route: Pick<PayRoute, 'when' | 'days'> | null | undefined, c: Pick<PayrollCheck, 'read_day' | 'every_days' | 'judged'>, sendDay: string | null | undefined): string | null => {
   const from = isoDay(c.read_day);
   const to = isoDay(sendDay);
   if (!route || !from || !to || to <= from) return null;
   if (route.when === 'weekly') {
      const every = c.every_days;
      const anchor = isoDay(c.judged);
      if (!every || !anchor) return null;
      for (let d = anchor; d < to; d = plusDays(d, every)) if (d >= from) return d;
      return null;
   }
   if (route.when !== 'once' && route.when !== 'twice') return null;
   const out: string[] = [];
   for (let m = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, 1); ; ) {
      const y = new Date(m).getUTCFullYear();
      const mo = new Date(m).getUTCMonth();
      if (new Date(Date.UTC(y, mo, 1)).toISOString().slice(0, 10) >= to) break;
      const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
      for (const day of route.days) out.push(new Date(Date.UTC(y, mo, Math.min(day, last))).toISOString().slice(0, 10));
      m = Date.UTC(y, mo + 1, 1);
   }
   return out.filter((d) => d >= from && d < to).sort()[0] ?? null;
};
/** The days the payslip's pay lands in: its pay date (3 days before to 5 after), else its period end to 7 days after. Pure. */
export const payslipWindow = (slip: Pick<PayslipFacts, 'pay_date' | 'end'> | null | undefined): { from: string; to: string } | null => {
   const pay = isoDay(slip?.pay_date);
   if (pay) return { from: plusDays(pay, -3), to: plusDays(pay, 5) };
   const end = isoDay(slip?.end);
   return end ? { from: end, to: plusDays(end, 7) } : null;
};
/** The payslip's take-home pay and a line agree: within ₱100 or 1%, whichever is larger (what lands is the net). Pure. */
export const netMatches = (amount: number, net: number) => Math.abs(amount - net) <= Math.max(100, net * 0.01);
/**
 * UNNAMED PAY against the payslip on the row now (see UnnamedState). cover = the days the history shows. The company
 * check is the stricter sameCompany. Pure.
 */
export const unnamedPayState = (
   line: { date: string; amount: number },
   a: IntakeAnswers,
   reads: IntakeReads,
   cover: { from: string; to: string } | null | undefined
): UnnamedState => {
   const proof = readFor(a, reads, 'proof');
   const net = proof?.slip?.net;
   const win = payslipWindow(proof?.slip);
   if (!usable(proof) || proof?.doc_type !== 'payslip' || !(typeof net === 'number' && net > 0) || !win) return 'no_payslip';
   if (!sameCompanyFor(a.jobkind?.company, proof.employer, reads)) return 'company_off';
   const day = isoDay(line.date);
   // Not on the payslip's payday: the history shows that payday (so the pay is not there), or it does not reach it.
   const anchor = isoDay(proof.slip?.pay_date) ?? isoDay(proof.slip?.end) ?? win.from;
   if (!day || day < win.from || day > win.to) return cover && cover.from <= anchor && cover.to >= anchor ? 'day_off' : 'other_period';
   return netMatches(line.amount, net) ? 'payslip_ok' : 'amount_off';
};
/**
 * PAYROLL PATH, review P7 / R3: unnamed pay against the payslip, over the pay with no sender printed on EVERY payday the
 * check placed (its `paid` lines; a read from before: its candidate lines): payslip_ok when one of them, inside the
 * payslip's own window, is its take-home pay. An unnamed line on a NEWER payday than that one counts only when it has the
 * same sender token, the same type words and the same amount band (15%, at least ₱500) as the line the payslip matched,
 * and then it goes to the AI with it (`also`, and in the AI's key); else newer_off (a person looks). Not payslip_ok: the
 * state of the line in the window, else of the newest. Missed paydays, a history that stops early, a person's line: null
 * (their own hold comes first, and the AI is never asked, review R13). Null = nothing unnamed to check. Pure.
 */
export const unnamedOf = (
   c: PayrollCheck,
   a: IntakeAnswers,
   reads: IntakeReads
): { line: { date: string; amount: number }; state: UnnamedState; also?: Array<{ date: string; amount: number }> } | null => {
   if (c.status !== 'matched' || c.sender_ok === true || c.from_self || c.person_line || c.missed?.length || c.ends_before || c.not_yet || c.weekly_unchecked) return null;
   // A read from before the candidate lines: only when it was checked against a payslip then (its first row).
   const lines: Array<{ date: string; amount: number; sender?: string | null; words?: string[] }> = c.paid
      ? c.paid.filter((l) => l.kind === 'none')
      : c.lines
        ? c.lines.filter((l) => l.kind === 'none')
        : c.unnamed && c.rows[0]
          ? [c.rows[0]]
          : [];
   if (!lines.length) return null;
   const cover = c.span ?? c.unnamed?.cover ?? null;
   const all = lines.map((l) => ({ src: l, line: { date: l.date, amount: l.amount }, state: unnamedPayState(l, a, reads, cover) }));
   const ok = all.find((x) => x.state === 'payslip_ok');
   if (ok) {
      const newer = all.filter((x) => x.line.date > ok.line.date);
      const words = (w: string[] | undefined) => [...(w ?? [])].sort().join(',');
      const alike = (x: (typeof all)[number]) =>
         (x.src.sender ?? '') === (ok.src.sender ?? '') && words(x.src.words) === words(ok.src.words) && Math.abs(x.line.amount - ok.line.amount) <= Math.max(500, ok.line.amount * 0.15);
      const off = newer.find((x) => !alike(x));
      if (off) return { line: off.line, state: 'newer_off' };
      return newer.length ? { line: ok.line, state: 'payslip_ok', also: newer.map((x) => x.line) } : { line: ok.line, state: 'payslip_ok' };
   }
   const win = payslipWindow(readFor(a, reads, 'proof')?.slip);
   const inWin = (d: string) => Boolean(win && d >= win.from && d <= win.to);
   const pick = all.find((x) => inWin(x.line.date)) ?? all[0];
   return { line: pick.line, state: pick.state };
};
/** A short, steady name for a list of files (FNV-1a), so a history with a page added is another history. Pure. */
export const filesKey = (paths: readonly string[]): string => {
   let h = 0x811c9dc5;
   for (const ch of paths.join('|')) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 0x01000193) >>> 0;
   }
   return `${paths.length}-${h.toString(16)}`;
};
/**
 * Review P5 / R9: the facts the AI judged, as one key: the history's files ON THE ANSWER NOW, the line's day and amount
 * (and the newer paydays' lines it judged with it, R3), the payslip's files on the answer now, its take-home pay, period
 * and pay date, whether it passed the paper checks, and the pay answer. A verdict counts only while the row still has
 * these. Hashed (filesKey), so it never outgrows the save. Pure.
 */
export const payAiKey = (
   c: PayrollCheck,
   a: IntakeAnswers,
   reads: IntakeReads,
   line: { date: string; amount: number },
   also: ReadonlyArray<{ date: string; amount: number }> = []
): string => {
   const proof = readFor(a, reads, 'proof');
   const slip = proof?.slip;
   return filesKey([
      filesOf(a.gcash) || (c.files_key ?? reads.gcash?.path ?? ''),
      `${line.date}:${line.amount}`,
      also.map((l) => `${l.date}:${l.amount}`).join('+'),
      filesOf(a.proof) || (proof?.path ?? ''),
      String(slip?.net ?? ''),
      String(slip?.start ?? ''),
      String(slip?.end ?? ''),
      String(slip?.pay_date ?? ''),
      proof?.slip_check ? String(proof.slip_check.ok) : '',
      validPayRoute(a.payroute) ? payrollRouteKey(a.payroute) : ''
   ]);
};
/** filesKey of an upload answer's files ('' = none). Pure. */
export const filesOf = (v: unknown): string => {
   const files = (v as { files?: unknown } | null | undefined)?.files;
   const paths = Array.isArray(files) ? files.map((f) => String((f as { path?: unknown } | null)?.path ?? '')).filter(Boolean) : [];
   return paths.length ? filesKey(paths) : '';
};
/**
 * PAYROLL PATH, review R5: the server's pay_view for the history card now, when it was worked out for this pay answer
 * and these history files (and, unless anyProof, this payslip). Null otherwise. Pure.
 */
export const payViewFor = (a: IntakeAnswers, reads: IntakeReads, anyProof = false): PayView | null => {
   const v = readFor(a, reads, 'gcash')?.pay_view;
   if (!v || !validPayRoute(a.payroute) || v.route !== payrollRouteKey(a.payroute) || v.files !== filesOf(a.gcash)) return null;
   return anyProof || v.proof === filesOf(a.proof) ? v : null;
};
/** PAYROLL PATH: the payday the "show us that day" ask names: from the check (server) or the server's view (phone). Pure. */
export const askPeriodDay = (a: IntakeAnswers, reads: IntakeReads): string | null => {
   const u = payrollCheckOf(a, reads)?.unnamed;
   if (u) return u.pay_date ?? u.period?.end ?? null;
   return payViewFor(a, reads, true)?.day ?? null;
};
/** PAYROLL PATH, review R5: the server's pay_view, from the whole check (null off the path or with no check). Pure. */
export const payViewOf = (a: IntakeAnswers, reads: IntakeReads): PayView | null => {
   if (!onPayroll(a, reads) || !validPayRoute(a.payroute) || !payrollCheckOf(a, reads)) return null;
   const view = payMatchView(a, reads);
   const u = view === 'ask_period' ? payrollCheckOf(a, reads)?.unnamed : null;
   const day = u ? (u.pay_date ?? u.period?.end ?? null) : null;
   return { route: payrollRouteKey(a.payroute), files: filesOf(a.gcash), proof: filesOf(a.proof), view, ...(day ? { day } : {}), skip: payrollSkipsInterview(a, reads) };
};
/**
 * PAYROLL PATH, the "Your pay" card the borrower sees for the history on the card now. found = their pay was found
 * (named, or the payslip's pay that the AI read as wages); not_seen = nothing like it on the day ("We can't see your pay
 * here", as built); ask_period = the payslip's payday is not on the history: one ask for it, once; neutral = anything
 * that waits for a person (they are told nothing is wrong and asked nothing). Pure.
 */
export const payMatchView = (a: IntakeAnswers, reads: IntakeReads): 'found' | 'not_seen' | 'ask_period' | 'neutral' | null => {
   // A CLIENT ABROAD: no "Your pay" card (nothing is checked; a person looks).
   if (!onPayroll(a, reads) || isAbroad(a)) return null;
   const c = payrollCheckOf(a, reads);
   if (!c) {
      // The phone (review R5): the server's view for this pay answer and this history; with another payslip since,
      // anything but "not seen" waits for a person.
      const v = payViewFor(a, reads, true);
      if (v) return v.proof === filesOf(a.proof) || v.view === 'not_seen' || v.view === null ? v.view : 'neutral';
      return readFor(a, reads, 'gcash')?.status === 'timeout' && validPayRoute(a.payroute) ? 'neutral' : null;
   }
   // Round Q1: no payday judged (it would have said "found"): they are told nothing is wrong, a person looks.
   if (c.unchecked && !c.from_self) return 'neutral';
   if (c.status !== 'matched' || c.from_self) return c.status === 'mismatch' || c.status === 'not_found' || c.from_self ? 'not_seen' : null;
   // Review P1: a covered payday with nothing on it: a person looks (never "found").
   if (c.missed?.length || c.person_line || c.ends_before || c.not_yet || c.weekly_unchecked || !c.judged) return 'neutral';
   if (c.sender_ok === true) return 'found';
   if (payCheckState(a, reads)?.why === 'by_payslip') return 'found';
   return unnamedOf(c, a, reads)?.state === 'other_period' && !c.asked && !c.unnamed?.asked ? 'ask_period' : 'neutral';
};
/** Everyone the money questions go on for: working (a job, selling, family money), not "Not yet", a band picked. */
const moneyAsked = (a: IntakeAnswers) => working(a) && !notYetReason(a) && Boolean(a.band);
/** Rent, bills and who pays them: the two lowest bands; with the full list everyone the money questions go on for. */
const costsAsked = (a: IntakeAnswers, r: IntakeReads) => (fullList(r) ? moneyAsked(a) : shortRoute(a, r));
/**
 * The bill photo: the two lowest bands; with the full list only for a loan for bills or school (then it is asked
 * after "What is this loan for?", see ALL_CARDS_FULL).
 */
export const billAsked = (a: IntakeAnswers, r: IntakeReads) =>
   // PAYROLL PATH: a bill from everyone.
   onMoneyPath(a, r) ? moneyAsked(a) : fullList(r) ? moneyAsked(a) && (a.purpose?.v === 'bills' || a.purpose?.v === 'school') : shortRoute(a, r);
/** How many days a bank / e-wallet history must cover to count as "the last 30 days" (dates of its first and last line). */
export const HISTORY_MIN_DAYS = 28;
/** How many days a history shows: what its files really show when that was worked out, else its first to last date. Pure. */
export const historyDays = (r: Pick<IntakeRead, 'shown_days' | 'period_days' | 'history'>): number =>
   r.shown_days ?? Math.max(r.history?.span_days ?? 0, r.period_days ?? 0);
/**
 * Spec "3.11 update": the income proof is itself a bank / e-wallet history of about a month that shows the
 * income, so one upload serves as both the proof and the 30-day history.
 */
export const proofIsHistory = (a: IntakeAnswers, reads: IntakeReads) => {
   const r = readFor(a, reads, 'proof');
   if (!usable(r) || !r || r.doc_type === 'payslip' || !(typeof r.monthly_php === 'number' && r.monthly_php > 0)) return false;
   return historyDays(r) >= HISTORY_MIN_DAYS;
};
/**
 * Who shows the 30-day history and is asked about the betting it shows. With the statement rule (history30):
 * every band, the history card itself skipped when the proof already is one. Without it: the lowest band
 * only, exactly as before.
 */
export const historyRoute = (a: IntakeAnswers, reads: IntakeReads) => {
   const b = routeBand(a, reads);
   return history30(reads) ? b !== null : b === 'u10';
};
export const hasApp = (a: IntakeAnswers) => a.debts?.has === 'yes' && (a.debts.who ?? []).includes('app');
/** Spec 3.7: the lending-app card asked of people who SAID more than ₱20,000 (the "Other lending apps" version). */
export const richAppCard = (a: IntakeAnswers) => a.band === 'b20' || a.band === 'b25';
export const appWhyOptions = (a: IntakeAnswers) => (richAppCard(a) ? OPTIONS.appwhyRich : OPTIONS.appwhy);
export const appLate = (a: IntakeAnswers) => hasApp(a) && a.appdebt?.why === 'late';
/** The stricter of the two "late" answers. */
export const debtLate = (a: IntakeAnswers) => a.debts?.has === 'yes' && (a.debts.late === 'yes' || appLate(a));
export const sideAsked = (a: IntakeAnswers) =>
   (a.work === 'job' || a.work === 'sell') && (a.band === 'u10' || a.band === 'b10' || a.band === 'b14');
/** "Any other money coming in?": as sideAsked; with the full list everyone the money questions go on for. */
export const sideOn = (a: IntakeAnswers, reads?: IntakeReads) => (fullList(reads) ? moneyAsked(a) : sideAsked(a));
export const sideNamed = (a: IntakeAnswers, reads?: IntakeReads) => sideOn(a, reads) && a.side?.has === 'yes';
/** Betting seen in money-in history: the family proof, or the GCash screenshot. */
export const bettingRead = (a: IntakeAnswers, reads: IntakeReads) => {
   // The family proof is a history; with the statement rule, so is a proof that serves as the 30-day history.
   const r = isFamily(a) || (history30(reads) && proofIsHistory(a, reads)) ? readFor(a, reads, 'proof') : readFor(a, reads, 'gcash');
   // INTERVIEW (3.11): the code-computed read of the lines (history.bet) when there is one.
   if (usable(r) && r?.history && r.history.bet.total > 0) return { total_php: r.history.bet.total, count: r.history.bet.count };
   return usable(r) && r?.betting && r.betting.count > 0 ? r.betting : null;
};

/** Why the questions stop early with "Not yet" (spec 3.4 / 3.5), else null. */
export type NotYetReason = 'student' | 'nothing' | 'allowance' | 'relatives_irregular';
export const notYetReason = (a: IntakeAnswers): NotYetReason | null => {
   if (a.work === 'student') return 'student';
   if (a.work === 'none') return 'nothing';
   if (a.work === 'family' && a.famwho === 'parents') return 'allowance';
   if (a.work === 'family' && a.famwho === 'relatives' && a.famoften === 'changes') return 'relatives_irregular';
   return null;
};

// ── Options that depend on earlier answers ──────────────────────────────────────────────────────────
const PAY_MAIN: Record<string, Text> = {
   job: { en: 'From my next payday', fil: 'Sa susunod kong sweldo' },
   sell: { en: 'From my sales', fil: 'Sa benta ko' },
   family: { en: 'When my family sends money', fil: 'Pag nagpadala ang pamilya ko' }
};
/** "How will you pay it back?": their own money first; side income only if they named it (reads: the full-list rule). */
export const paybackOptions = (a: IntakeAnswers, reads?: IntakeReads): Opt[] => [
   { id: 'payday', label: PAY_MAIN[a.work ?? 'job'] ?? PAY_MAIN.job },
   ...(sideNamed(a, reads) ? [o('side', 'From my side income', 'Sa sideline ko')] : []),
   ...(a.work !== 'family' ? [o('family', 'Family will help', 'Tutulong ang pamilya')] : []),
   o('unsure', 'Not sure yet', 'Hindi pa sigurado')
];
const WAIT_FOR: Record<string, Text> = {
   job: { en: 'Wait for payday', fil: 'Hintayin ang sweldo' },
   sell: { en: 'Wait for my next sales', fil: 'Hintayin ang susunod na benta' },
   family: { en: 'Wait for the next money from family', fil: 'Hintayin ang susunod na padala' }
};
export const backupOptions = (a: IntakeAnswers): Opt[] => [
   { id: 'wait', label: WAIT_FOR[a.work ?? 'job'] ?? WAIT_FOR.job },
   o('family', 'Ask family or friends', 'Hihingi sa pamilya o kaibigan'),
   o('app', 'Borrow from another app', 'Uutang sa ibang app'),
   o('pawn', 'Sell or pawn something', 'Magbebenta o magsasangla'),
   o('dunno', 'I don’t know', 'Hindi ko alam')
];

// ── The cards ───────────────────────────────────────────────────────────────────────────────────────
export type ProofTitleKey = 'job' | 'sell' | 'family';
export type CardDef = {
   id: CardId;
   kind: CardKind;
   /** The "show when" rule over the answers (and AI reads) so far. */
   showWhen: (a: IntakeAnswers, reads: IntakeReads) => boolean;
   /**
    * Is this value a complete, valid answer for this card (given the other answers)? reads: the rules stamped on the
    * pre-screening (the full list asks a little more on some cards); left out = as without the full list.
    */
   valid: (v: unknown, a: IntakeAnswers, reads?: IntakeReads) => boolean;
   /** Choice cards: the options (some are built from earlier answers). */
   options?: (a: IntakeAnswers, reads?: IntakeReads) => readonly Opt[];
};

const always = () => true;
const working = (a: IntakeAnswers) => a.work === 'job' || a.work === 'sell' || a.work === 'family';
const choice = (id: CardId, list: readonly Opt[], showWhen: CardDef['showWhen']): CardDef => ({
   id,
   kind: 'choice',
   showWhen,
   valid: (v) => has(list, v),
   options: () => list
});

export const CARDS: readonly CardDef[] = [
   choice('work', OPTIONS.work, always),
   choice('famwho', OPTIONS.famwho, isFamily),
   choice('famoften', OPTIONS.famoften, (a) => isFamily(a) && a.famwho !== 'parents'),
   choice('famwhen', OPTIONS.famwhen, (a) => isFamily(a) && !notYetReason(a)),
   choice('payday', OPTIONS.payday, (a) => a.work === 'job'),
   {
      id: 'worktime',
      kind: 'compound',
      showWhen: (a) => a.work === 'job',
      valid: (v, _a, r) => {
         const x = v as IntakeAnswers['worktime'];
         return (
            has(OPTIONS.worktime, x?.type) &&
            typeof x?.days === 'number' &&
            Number.isInteger(x.days) &&
            x.days >= 1 &&
            x.days <= 7 &&
            // FULL LIST: hours a day too.
            (!fullList(r) || hoursOk(x.hours))
         );
      }
   },
   {
      id: 'sales',
      kind: 'amount',
      showWhen: (a) => a.work === 'sell',
      valid: (v) => peso(v)
   },
   {
      id: 'band',
      kind: 'choice',
      showWhen: (a) => working(a) && !notYetReason(a),
      valid: (v) => typeof v === 'string' && (BAND_IDS as readonly string[]).includes(v),
      options: () => BAND_IDS.map((b) => ({ id: b, label: BANDS[b].label }))
   },
   {
      id: 'side',
      kind: 'compound',
      showWhen: sideOn,
      valid: (v) => {
         const x = v as IntakeAnswers['side'];
         if (x?.has === 'no') return true;
         return (
            x?.has === 'yes' &&
            Array.isArray(x.from) &&
            x.from.length > 0 &&
            x.from.every((f) => has(OPTIONS.sidefrom, f)) &&
            peso(x.amount)
         );
      }
   },
   // STATEMENT STEP: a statement that shows money coming in is the proof; the card is then not asked.
   { id: 'proof', kind: 'upload', showWhen: (a, r) => working(a) && !notYetReason(a) && Boolean(a.band) && !statementIncomeRead(a, r), valid: uploadOk('proof') },
   {
      id: 'mismatch',
      kind: 'compound',
      showWhen: (a, r) =>
         working(a) &&
         !notYetReason(a) &&
         Boolean(a.band) &&
         (a.proof?.files?.length ?? 0) > 0 &&
         Boolean(readFor(a, r, 'proof')) &&
         doesNotAddUp(saidLowPhp(a), proofOnlyPhp(a, r)) &&
         // PAYROLL PATH, a client abroad: a contract or invoice in dollars has no peso figure for us to compare. Not
         // asked "what doesn't add up" about it: a person looks at every client abroad anyway (a peso figure lower than
         // they said still asks, as today).
         !(onPayroll(a, r) && isAbroad(a) && proofOnlyPhp(a, r) == null),
      valid: (v) => {
         const x = v as IntakeAnswers['mismatch'];
         if (!has(OPTIONS.mismatch, x?.v)) return false;
         if (x?.v === 'sales') return peso(x.kept);
         if (x?.v === 'other_account') return uploadOk('proof')({ files: x.files }) && (x.files?.length ?? 0) <= 2;
         return true;
      },
      options: () => OPTIONS.mismatch
   },
   {
      id: 'mismatch2',
      kind: 'compound',
      showWhen: (a, r) =>
         working(a) &&
         a.mismatch?.v === 'other_account' &&
         Boolean(extraRead(a, r)) &&
         doesNotAddUp(saidLowPhp(a), (proofRead(a, r)?.monthly_php as number) ?? null),
      valid: (v) => {
         const x = v as IntakeAnswers['mismatch2'];
         if (!has(OPTIONS.mismatch.slice(0, 3), x?.v)) return false;
         return x?.v === 'sales' ? peso(x.kept) : true;
      },
      options: () => OPTIONS.mismatch.slice(0, 3)
   },
   {
      id: 'rent',
      kind: 'compound',
      showWhen: costsAsked,
      valid: (v) => {
         const x = v as IntakeAnswers['rent'];
         return x?.mode === 'none' || ((x?.mode === 'pay' || x?.mode === 'share') && peso(x.amount));
      }
   },
   {
      id: 'bills',
      kind: 'amount',
      showWhen: costsAsked,
      valid: (v) => {
         const x = v as IntakeAnswers['bills'];
         return x?.none === true || (x?.none === false && peso(x.amount));
      }
   },
   {
      id: 'billsby',
      kind: 'compound',
      showWhen: (a, r) => costsAsked(a, r) && a.bills?.none === true,
      valid: (v) => {
         const x = v as IntakeAnswers['billsby'];
         return has(OPTIONS.billsby, x?.who) && (x?.who !== 'other' || shortText(x.other));
      },
      options: () => OPTIONS.billsby
   },
   {
      id: 'late',
      kind: 'compound',
      showWhen: shortRoute,
      valid: (v) => {
         const x = v as IntakeAnswers['late'];
         return x?.v === 'no' || ((x?.v === 'little' || x?.v === 'more2') && peso(x.amount));
      }
   },
   {
      id: 'debts',
      kind: 'compound',
      showWhen: (a) => working(a) && !notYetReason(a) && Boolean(a.band),
      valid: (v) => {
         const x = v as IntakeAnswers['debts'];
         if (x?.has === 'no') return true;
         return (
            x?.has === 'yes' &&
            Array.isArray(x.who) &&
            x.who.length > 0 &&
            x.who.every((w) => has(OPTIONS.owe, w)) &&
            peso(x.monthly) &&
            (x.late === 'no' || x.late === 'yes')
         );
      }
   },
   {
      id: 'appdebt',
      kind: 'compound',
      showWhen: hasApp,
      valid: (v, a, r) => {
         const x = v as IntakeAnswers['appdebt'];
         // FULL LIST: the GScore too (a number, or "I don't know").
         return peso(x?.total) && has(appWhyOptions(a), x?.why) && (!fullList(r) || gscoreOk(x));
      },
      options: appWhyOptions
   },
   {
      // FULL LIST: "Have you borrowed from a lending app before?" for everyone who does not owe one now.
      id: 'apphist',
      kind: 'compound',
      showWhen: (a, r) => fullList(r) && moneyAsked(a) && !hasApp(a),
      valid: (v) => {
         const x = v as IntakeAnswers['apphist'];
         if (!x || typeof x !== 'object' || !Object.keys(x).every((k) => k === 'used' || k === 'why' || k === 'gscore')) return false;
         if (x.used === 'no') return x.why === null && x.gscore === null;
         return x.used === 'yes' && has(OPTIONS.apphistwhy, x.why) && gscoreOk(x);
      },
      options: () => OPTIONS.apphistwhy
   },
   { id: 'bill', kind: 'upload', showWhen: billAsked, valid: uploadOk('bill') },
   // Evidence (spec "3.11 update"): historyRoute — with the statement rule the 30-day history in every band
   // (not when the proof already is one); without it the lowest band only, as before. The interview asks it too
   // when it is still missing (interview.ts limitsOf / photoDue), saved as this card's answer.
   // A statement that stands in for the income proof is always kept, whatever the band, the work or the
   // statement rule (hotfix 2026-12-01: dropped from the answers, the proof card came back unanswered and the
   // evaluator held them as incomplete for giving MORE evidence). history30 only decides whether it is REQUIRED.
   {
      id: 'gcash',
      kind: 'upload',
      showWhen: (a, r) =>
         // A statement whose figure was set aside (statementLooksOff) is kept too: it is still their 30-day history.
         // (a statement too thin to be the proof is still their history: kept, never dropped)
         Boolean(statementCandidate(a, r)) ||
         thinKept(a, r) ||
         (historyRoute(a, r) && !isFamily(a) && !(history30(r) && proofIsHistory(a, r))) ||
         // PAYROLL PATH: the history of the account the pay lands in, from everyone the money questions go on for.
         (onPayroll(a, r) && moneyAsked(a)) ||
         // Sellers and family money: the account the money comes in (cash: today's rules above, a person checks).
         (onMoneyIn(a, r) && moneyAsked(a) && Boolean(a.lands) && a.lands !== 'cash'),
      valid: uploadOk('gcash')
   },
   choice('g1', OPTIONS.g1, (a, r) => (historyRoute(a, r) || onMoneyPath(a, r)) && Boolean(bettingRead(a, r))),
   choice('g2', OPTIONS.g2, (a, r) => (historyRoute(a, r) || onMoneyPath(a, r)) && Boolean(bettingRead(a, r))),
   choice('people', OPTIONS.people, (a, r) => routeBand(a, r) === 'u10'),
   {
      id: 'purpose',
      kind: 'compound',
      showWhen: (a) => working(a) && !notYetReason(a) && Boolean(a.band),
      valid: (v) => {
         const x = v as IntakeAnswers['purpose'];
         if (!has(OPTIONS.purpose, x?.v)) return false;
         if (x?.v === 'health') return has(OPTIONS.forwho, x.forWho);
         if (x?.v === 'other') return shortText(x.other);
         return true;
      }
   },
   {
      id: 'payback',
      kind: 'choice',
      showWhen: (a) => working(a) && !notYetReason(a) && Boolean(a.band),
      valid: (v, a, r) => has(paybackOptions(a, r), v),
      options: paybackOptions
   },
   {
      id: 'backup',
      kind: 'choice',
      // FULL LIST: everyone the money questions go on for.
      showWhen: (a, r) => working(a) && !notYetReason(a) && Boolean(a.band) && (shortRoute(a, r) || hasApp(a) || fullList(r)),
      valid: (v, a) => has(backupOptions(a), v),
      options: backupOptions
   }
];
export const CARD_IDS: readonly CardId[] = CARDS.map((c) => c.id);

// ── EVIDENCE cards (switch evidence_signup) ─────────────────────────────────────────────────────────
/** The evidence cards are asked only when the phone set rules.evidence (the server never does). */
export const evidenceOn = (reads: IntakeReads) => reads.rules?.evidence === true;
const landsAsked = (a: IntakeAnswers, r: IntakeReads) => evidenceOn(r) && working(a) && !notYetReason(a) && Boolean(a.band);
const GSCORE_STATUS = ['read', 'cant', 'call'];
/** Kept out of CARDS (and CARD_IDS, the database's card whitelist): their answers never go to the saved answers. */
export const EVIDENCE_CARDS: readonly CardDef[] = [
   // Q-START: a job, or what they sell. No document is read before it, so it is always asked on this route.
   // FULL LIST: the same card, asked once, and then a saved answer (evidenceOnly).
   choice('jobstart', OPTIONS.jobstart, (a, r) => (evidenceOn(r) || fullList(r)) && (a.work === 'job' || a.work === 'sell')),
   // Q-LANDS: right after "how much comes in / do you keep" (the band card).
   // PAYROLL PATH, sellers and family money: asked of them too, and a saved answer there (evidenceOnly).
   choice('lands', OPTIONS.lands, (a, r) => landsAsked(a, r) || (onMoneyIn(a, r) && moneyAsked(a))),
   choice('gcredit', OPTIONS.gcredit, (a, r) => landsAsked(a, r) && a.lands === 'gcash'),
   {
      id: 'gscore',
      kind: 'upload',
      showWhen: (a, r) => landsAsked(a, r) && a.lands === 'gcash',
      valid: (v) => {
         const x = v as IntakeAnswers['gscore'];
         return Boolean(x) && typeof x === 'object' && GSCORE_STATUS.includes(x?.status as string) && Object.keys(x as object).length === 1;
      }
   }
];

// ── EVIDENCE business branch (switch evidence_business, asked only with evidence_signup on too) ─────────────────
/** The business cards are asked only when the phone set rules.business (with rules.evidence; the server never does). */
export const bizOn = (reads: IntakeReads) => evidenceOn(reads) && reads.rules?.business === true;
/**
 * Who gets the business branch: they sell or freelance, or they named side income from selling, rides / delivery or
 * something else (side income that is only family sending money is not a business). Q-START is already asked of
 * sellers (and of a job, when the business is on the side): it is not asked twice.
 */
export const bizAsked = (a: IntakeAnswers, r: IntakeReads) =>
   bizOn(r) &&
   !notYetReason(a) &&
   Boolean(a.band) &&
   (a.work === 'sell' || (sideNamed(a, r) && (a.side?.from ?? []).some((f) => f === 'sell' || f === 'ride' || f === 'other')));
const BIZ_PHOTO_STATUS = ['read', 'sent', 'skip', 'call'];
const bizPhotoValid = (card: BizSlotCard) => (v: unknown, a: IntakeAnswers) => {
   const x = v as IntakeAnswers['biz0'];
   if (!x || typeof x !== 'object' || Object.keys(x).length !== 2 || !BIZ_PHOTO_STATUS.includes(x.status as string)) return false;
   // A photo card answer counts only for the kind of business it was for (another kind asks its own photos).
   return card === 'bizp' || card === 'bizc' ? (BIZ_TYPE_IDS as readonly string[]).includes(x.type) : x.type === a.biztype;
};
const bizPhotoCard = (card: BizSlotCard, showWhen: CardDef['showWhen']): CardDef => ({ id: card, kind: 'upload', showWhen, valid: bizPhotoValid(card) });
const bizAskCard = (card: 'bizq0' | 'bizq1'): CardDef => ({
   id: card,
   kind: 'compound',
   showWhen: (a, r) => bizAsked(a, r) && Boolean(bizAskFor(card, a.biztype)),
   valid: (v, a) => {
      const ask = bizAskFor(card, a.biztype);
      const x = v as IntakeAnswers['bizq0'];
      if (!ask || !x || typeof x !== 'object' || x.type !== a.biztype) return false;
      const keys = ask.kind === 'tap' ? ['type', 'v', 'text'] : ['type', 'n'];
      return Object.keys(x).every((k) => keys.includes(k)) && bizAnswerOk(ask, { v: x.v, n: x.n, text: x.text });
   }
});
/** Kept out of CARDS too: the business branch, in order (after "Any other money coming in?"). */
export const BUSINESS_CARDS: readonly CardDef[] = [
   {
      id: 'biztype',
      kind: 'choice',
      showWhen: bizAsked,
      valid: (v) => typeof v === 'string' && (BIZ_TYPE_IDS as readonly string[]).includes(v),
      options: () => BIZ_TYPES
   },
   // Up to 4 photo cards for that kind of business, one at a time (the table decides how many).
   ...(BIZ_PHOTO_CARDS.slice(0, 4) as BizSlotCard[]).map((card) =>
      bizPhotoCard(card, (a, r) => bizAsked(a, r) && Boolean(bizPhotoFor(card, a.biztype)))
   ),
   bizAskCard('bizq0'),
   bizAskCard('bizq1'),
   {
      id: 'permit',
      kind: 'choice',
      showWhen: (a, r) => bizAsked(a, r) && Boolean(a.biztype),
      valid: (v) => typeof v === 'string' && PERMIT_OPTIONS.some((x) => x.id === v),
      options: () => PERMIT_OPTIONS
   },
   bizPhotoCard('bizp', (a, r) => bizAsked(a, r) && Boolean(a.biztype) && Boolean(a.permit) && a.permit !== 'none'),
   // Pay lands in cash: no money history to send for the sales, so their own record of them (a person checks it).
   bizPhotoCard('bizc', (a, r) => bizAsked(a, r) && Boolean(a.biztype) && a.lands === 'cash')
];
export const BUSINESS_CARD_IDS: readonly CardId[] = BUSINESS_CARDS.map((c) => c.id);
export const isBusinessCard = (id: unknown): boolean => typeof id === 'string' && (BUSINESS_CARD_IDS as readonly string[]).includes(id);

// ── EVIDENCE apps recording (switch evidence_apps_recording, asked only with evidence_signup on too) ───────────────
/** The apps card is asked only when the phone set rules.apps (with rules.evidence; the server never does). */
export const appsOn = (reads: IntakeReads) => evidenceOn(reads) && reads.rules?.apps === true;
const APPS_STATUS = ['read', 'shots', 'sent', 'call'];
/**
 * S-APPS "Record your phone screen": required when the switch is on, for everyone who goes on to the money questions.
 * Late, after the money documents (and the betting questions a history can bring). Only its fallbacks lead past it:
 * screenshots, then "Show us in your call".
 */
export const APPS_CARD: CardDef = {
   id: 'apps',
   kind: 'upload',
   showWhen: (a, r) => appsOn(r) && working(a) && !notYetReason(a) && Boolean(a.band),
   valid: (v) => {
      const x = v as IntakeAnswers['apps'];
      return Boolean(x) && typeof x === 'object' && APPS_STATUS.includes(x?.status as string) && Object.keys(x as object).length === 1;
   }
};
export const EVIDENCE_CARD_IDS: readonly CardId[] = [...EVIDENCE_CARDS, ...BUSINESS_CARDS, APPS_CARD].map((c) => c.id);
export const isEvidenceCard = (id: unknown): boolean => typeof id === 'string' && (EVIDENCE_CARD_IDS as readonly string[]).includes(id);
/**
 * An evidence card whose answer never goes to the saved answers. With the full list, "How long in this job?" (jobstart)
 * is a saved answer like any card (and counts for "incomplete"); every other evidence card stays evidence only.
 */
export const evidenceOnly = (id: unknown, reads: IntakeReads | null | undefined): boolean =>
   isEvidenceCard(id) && !(id === 'jobstart' && fullList(reads)) && !(id === 'lands' && payrollPath(reads));
const evidenceCard = (id: CardId) => EVIDENCE_CARDS.find((c) => c.id === id) as CardDef;
/**
 * Every card in order: Q-START just before the band card; where pay lands (and the GCash cards) just after it; the
 * business branch just after "Any other money coming in?"; the apps recording after the money documents and the
 * betting questions (just before "Who do you support?").
 */
const ALL_CARDS: readonly CardDef[] = CARDS.flatMap((c) =>
   c.id === 'band'
      ? [evidenceCard('jobstart'), c, evidenceCard('lands'), evidenceCard('gcredit'), evidenceCard('gscore')]
      : c.id === 'side'
        ? [c, ...BUSINESS_CARDS]
        : c.id === 'g2'
          ? [c, APPS_CARD]
          : [c]
);
/** FULL LIST: the same cards, with the bill photo after "What is this loan for?" (it is asked only for bills or school). */
const ALL_CARDS_FULL: readonly CardDef[] = (() => {
   const bill = ALL_CARDS.find((c) => c.id === 'bill') as CardDef;
   const rest = ALL_CARDS.filter((c) => c !== bill);
   const at = rest.findIndex((c) => c.id === 'purpose') + 1;
   return [...rest.slice(0, at), bill, ...rest.slice(at)];
})();
// ── PAYROLL PATH cards (switch signup_payroll_path; rules.payroll) ───────────────────────────────────────────────
/** A company's name: 2–60 characters and a real name (the pay card's isPayerName: not "ok", "company", "n/a"). */
// The company on the job card and the client abroad's name: also more than a legal form (review A8, corrected: "Inc",
// "Philippines Inc" refused; "Global Services", "Cebu Pacific" are names); the database's twin is
// app_private.intake_name_left_ok.
const companyOk = (v: unknown) => typeof v === 'string' && nameText(v).length >= 2 && v.length <= 60 && isPayerName(v) && !hasLinkText(v) && hasNameLeft(v);
/**
 * PAYROLL PATH, the job asked once: what they typed at "What is your job?" before the cards (the job question's text,
 * the category our reader gave it, and their answers to its follow-ups), read for the job card. Their own words only.
 */
export type JobSaid = { typedJob: string | null; category: string | null; followups: ReadonlyArray<{ q: string; a: string }> };
// The call center words of the job reader's fallback (supabase/functions/_shared/prescreenV2.ts), without "virtual
// assist" / "va" (those are their own kind here, checked first: the reader files virtual assistants under bpo).
const CALL_CENTER = /call ?cent|bpo|csr|customer service|chat support|tech(nical)? support|customer care/i;
const VIRTUAL_ASSISTANT = /virtual assist|\bva\b|freelance.*(assistant|admin)/i;
// The follow-up that asks for the company or client account ("Which company or account do you work for?").
const COMPANY_ASK = /\b(company|account|client|employer|kumpanya|kompanya)\b/i;
/**
 * The job card's guess from what they typed: the kind (null = nothing typed) and the company when their answer to the
 * "which company" follow-up is a real name (the pay card's check), else null. Pure.
 */
export const jobkindGuess = (
   typedJob: string | null | undefined,
   category: string | null | undefined,
   followups: ReadonlyArray<{ q: string; a: string }> = []
): { v: 'bpo' | 'va' | 'other' | null; company: string | null } => {
   const job = (typedJob ?? '').trim();
   const v = VIRTUAL_ASSISTANT.test(job) ? 'va' : category === 'bpo' || CALL_CENTER.test(job) ? 'bpo' : job || category ? 'other' : null;
   const said = followups.find((f) => COMPANY_ASK.test(f.q))?.a ?? '';
   const company = said
      .trim()
      .replace(/^(at|sa|for|in)\s+/i, '')
      .replace(/!+$/, '')
      .replace(/\s+/g, ' ');
   return { v, company: v && companyOk(company) ? company : null };
};
const PAYROUTE_KEYS = ['where', 'account', 'when', 'days', 'amount', 'who', 'from', 'was'];
/** Kept out of CARDS (the unstamped rows' whitelist): asked only on the payroll path. */
export const PAYROLL_CARDS: readonly CardDef[] = [
   {
      id: 'jobkind',
      kind: 'compound',
      showWhen: onPayroll,
      valid: (v) => {
         const x = v as IntakeAnswers['jobkind'];
         return Boolean(x) && typeof x === 'object' && Object.keys(x as object).every((k) => k === 'v' || k === 'company') && has(OPTIONS.jobkind, x?.v) && companyOk(x?.company);
      },
      options: () => OPTIONS.jobkind
   },
   {
      // "Who pays you?": a company here (the pay card as built) or a client abroad (its own card, always a person looks).
      id: 'payer',
      kind: 'choice',
      // Not asked once "How do you get paid?" is answered without it (a row from before this card: a company here).
      showWhen: (a, r) => onPayroll(a, r) && !(a.payer == null && validPayRoute(a.payroute)),
      valid: (v) => has(OPTIONS.payer, v),
      options: () => OPTIONS.payer
   },
   {
      // The loan form's card, the same checks; the employer sends it (no second typing of the company).
      id: 'payroute',
      kind: 'compound',
      showWhen: (a, r) => onPayroll(a, r) && !isAbroad(a),
      valid: (v) => {
         const x = v as PayRoute | null;
         return (
            validPayRoute(x) &&
            x.who === 'employer' &&
            Object.keys(x).every((k) => PAYROUTE_KEYS.includes(k)) &&
            // Never from the phone: the team's "named first" is not typed text that reaches the loan message.
            x.was == null &&
            !hasLinkText(x.from) &&
            !hasLinkText(x.account)
         );
      }
   },
   {
      // A CLIENT ABROAD: how it reaches them, the client's name, then the pay card's questions. Sign-up answers only.
      id: 'abroad',
      kind: 'compound',
      showWhen: (a, r) => onPayroll(a, r) && isAbroad(a),
      valid: validAbroad
   },
   {
      // After the history was read, when the check found the pay or says it is not there (not for no history or cash).
      id: 'paymatch',
      kind: 'compound',
      showWhen: (a, r) => onPayroll(a, r) && paymatchShown(a, r),
      valid: (v, a, r) => {
         const x = v as IntakeAnswers['paymatch'];
         return Boolean(x) && (x?.v === 'ok' || x?.v === 'anyway') && typeof x?.path === 'string' && x.path === readFor(a, r ?? {}, 'gcash')?.path;
      }
   },
   {
      // FAMILY MONEY: who sends it, by first name (their history is looked at for money from that name).
      id: 'famname',
      kind: 'compound',
      showWhen: (a, r) => onMoneyIn(a, r) && a.work === 'family',
      valid: famnameOk
   },
   {
      id: 'famsend',
      kind: 'compound',
      // Sellers too; never family money.
      showWhen: (a, r) => (onPayroll(a, r) || (onMoneyIn(a, r) && a.work === 'sell')) && moneyAsked(a),
      valid: (v) => {
         const x = v as IntakeAnswers['famsend'];
         return (x?.has === 'no' && x.amount === null) || (x?.has === 'yes' && peso(x.amount));
      }
   }
];
export const PAYROLL_CARD_IDS: readonly CardId[] = PAYROLL_CARDS.map((c) => c.id);
export const isPayrollCard = (id: unknown): boolean => typeof id === 'string' && (PAYROLL_CARD_IDS as readonly string[]).includes(id);
/**
 * PAYROLL PATH order: job kind and company, how long in this job, how they get paid (no payday, band, hours, where pay
 * lands or who they support), extra income, the papers (payslip, that account's history, "Your pay", a bill), the costs,
 * money sent to family, betting when the history showed it, then the loan.
 */
const PAYROLL_ORDER: readonly CardId[] = [
   'work',
   'jobkind',
   'jobstart',
   'payer',
   'payroute',
   'abroad',
   'side',
   ...BUSINESS_CARD_IDS,
   'proof',
   'mismatch',
   'mismatch2',
   'gcash',
   'paymatch',
   'bill',
   'rent',
   'bills',
   'billsby',
   'late',
   'debts',
   'appdebt',
   'apphist',
   'famsend',
   'g1',
   'g2',
   'apps',
   'purpose',
   'payback',
   'backup'
];
const ALL_CARDS_PAYROLL: readonly CardDef[] = PAYROLL_ORDER.map((id) => [...ALL_CARDS, ...PAYROLL_CARDS].find((c) => c.id === id) as CardDef);
const payrollCard = (id: CardId) => PAYROLL_CARDS.find((c) => c.id === id) as CardDef;
/** SELLERS AND FAMILY MONEY on the path: the full list, with the sender's first name after "Who sends it?" and money to family after the lending apps. */
const ALL_CARDS_MONEYIN: readonly CardDef[] = ALL_CARDS_FULL.flatMap((c) =>
   c.id === 'famwho' ? [c, payrollCard('famname')] : c.id === 'apphist' ? [c, payrollCard('famsend')] : [c]
);
export const cardById = (id: string): CardDef | undefined => ALL_CARDS.find((c) => c.id === id) ?? PAYROLL_CARDS.find((c) => c.id === id);
/** The whitelist the database also keeps (app_private.intake_card_ok). */
export const isCardId = (id: unknown): id is CardId => typeof id === 'string' && (CARD_IDS as readonly string[]).includes(id);
/** The saved answers' cards in the order they are asked with the full list (CARD_IDS plus "How long in this job?"). */
export const SAVED_CARD_IDS: readonly CardId[] = ALL_CARDS_FULL.map((c) => c.id).filter((id) => isCardId(id) || id === 'jobstart');
/** PAYROLL PATH: the saved answers' cards in the order they are asked (for the team's list). */
export const PAYROLL_SAVED_CARD_IDS: readonly CardId[] = PAYROLL_ORDER.filter((id) => isCardId(id) || id === 'jobstart' || isPayrollCard(id));
/** SELLERS AND FAMILY MONEY on the path: the saved answers' cards in the order they are asked (where the money comes in too). */
export const MONEYIN_SAVED_CARD_IDS: readonly CardId[] = ALL_CARDS_MONEYIN.map((c) => c.id).filter((id) => isCardId(id) || id === 'jobstart' || id === 'lands' || isPayrollCard(id));

/**
 * The cards this person sees, in order, for the answers so far. Stops at the card that decides "Not yet".
 * Recomputed after every answer.
 */
export const visibleCards = (all: IntakeAnswers, reads: IntakeReads = {}): CardDef[] => {
   const out: CardDef[] = [];
   // PAYROLL PATH: the payday and band come from the pay card (payrollAnswers); off it, the answers as they are.
   const a = payrollAnswers(all, reads);
   const why = notYetReason(a);
   const endsAt: CardId | null = why === 'student' || why === 'nothing' ? 'work' : why === 'allowance' ? 'famwho' : why ? 'famoften' : null;
   for (const c of onPayroll(a, reads) ? ALL_CARDS_PAYROLL : onMoneyIn(a, reads) ? ALL_CARDS_MONEYIN : fullList(reads) ? ALL_CARDS_FULL : ALL_CARDS) {
      if (!c.showWhen(a, reads)) continue;
      out.push(c);
      // The answer on this card ends the questions.
      if (c.id === endsAt) break;
   }
   return out;
};
export const isAnswered = (c: CardDef, a: IntakeAnswers, reads?: IntakeReads) => c.valid(a[c.id], a, reads);
/** Only the answers on cards they see now: an answer left behind on a card the route no longer shows never counts. */
export const visibleAnswers = (all: IntakeAnswers, reads: IntakeReads = {}): IntakeAnswers => {
   const a = payrollAnswers(all, reads);
   const out: Record<string, unknown> = {};
   for (const c of visibleCards(a, reads)) if (a[c.id] !== undefined) out[c.id] = a[c.id];
   // PAYROLL PATH: the payday and band worked out from the pay card count as their answers (those cards are not shown).
   if (onPayroll(a, reads)) {
      if (a.payday) out.payday = a.payday;
      if (a.band) out.band = a.band;
   }
   return out as IntakeAnswers;
};
/** The first card still to answer, or null when every visible card has an answer. */
export const firstOpenCard = (a: IntakeAnswers, reads: IntakeReads = {}): CardDef | null =>
   visibleCards(a, reads).find((c) => !isAnswered(c, a, reads)) ?? null;

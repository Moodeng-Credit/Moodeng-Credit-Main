import {
   type AnswerCheck,
   type CheckDoc,
   historiesToCheck,
   jobCheck,
   payslipEmployers,
   payslipNets,
   rentCheck,
   sideCheck
} from '@/app/admin/scorecard/answerChecks';
import { householdMoney as php, sendMonthOf, slipsPerMonth } from '@/app/admin/scorecard/householdBudget';
import type { IncomePicture } from '@/app/admin/scorecard/incomePicture';
import { idNameOf, profileBand } from '@/app/admin/user/evidenceInput';
import type { Dossier } from '@/app/admin/user/userDossierModel';
import { type ClaimsEvidenceRow, EVIDENCE_KEYS, JOB_START_BANDS, type JobStartBand } from '@/lib/evidence/claims';
import { docMeaningOf } from '@/lib/evidence/docMeaning';
import type { ScanRow } from '@/lib/evidence/teamView';
import { type BandId, BANDS, OPTIONS } from '@/lib/intake/cards';
import { type CheckinAnswers, checkinBackupOptions, checkinPaybackOptions } from '@/lib/loanCheckin';
import { payAnswersFrom, paySaid } from '@/lib/payAnswers';
import { ILLNESS, papersReason, SCHOOL_OR_JOB } from '@/lib/sickReason';

import { othersPaper } from '../../../../supabase/functions/_shared/notAddingUp';

// Emma's list (2026-12-15): the 13 answers and 4 papers the team needs for every borrower's call, each with what we
// have in plain words, or "Missing". Sources, strongest first: the "Your pay" card, a payslip, their exact paydays, the
// "Your money now" answer (loan_checkin: the check-in shape, or what they said at sign-up), the call sheet, and last
// the first profile (labelled so). A range (a pay band) counts as answered but reads as a range. An unknown is never
// counted as answered; "I don't know my GScore" is not a GScore. Team only, display only. Pure: no I/O, no clock.

/** unknown = not checked: the read it rests on is missing (an older server, a failed check), so it is neither held nor asked. */
export type ChecklistStatus = 'ok' | 'missing' | 'not_needed' | 'unknown';
export type ChecklistItem = {
   key: string;
   /** The question or paper, as the team says it. */
   label: string;
   status: ChecklistStatus;
   /** What we have (or what is missing, or why it is not needed). */
   text: string;
   /** Where it comes from, when that matters ("from first profile", "at sign-up"). */
   source?: string;
   /** For a paper: a second line (does the pay land in the history). */
   note?: { text: string; warn: boolean };
   /** For time in the job, side income and rent: what the papers on file say about the answer (answerChecks.ts). */
   check?: AnswerCheck;
   /** Missing: the question or request to paste in chat, in plain English. */
   ask?: string;
};
export type EmmaChecklist = {
   answers: ChecklistItem[];
   papers: ChecklistItem[];
   /** Answers we have, of 13: a question that does not apply to them (never used a lending app) counts as answered. */
   answered: number;
   /** Papers we have, of the papers they need (a paper they do not need is left out of both numbers). */
   papersHave: number;
   papersNeeded: number;
   /** Answers and papers that could not be checked (counted as neither held nor missing). */
   unknown: number;
   header: string;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const label = (opts: ReadonlyArray<{ id: string; label: { en: string } }>, id: unknown) =>
   typeof id === 'string' ? (opts.find((o) => o.id === id)?.label.en ?? id) : null;
const lower = (s: string | null) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

const APP_WHY: Record<string, string> = {
   limit: 'Limit used up',
   interest: 'Interest too high',
   no: 'They said no',
   late: 'Late with them',
   options: 'Likes having options',
   lower: 'Lower interest here',
   rather: 'Rather not say'
};
const ordinal = (n: number) => {
   if (n >= 31) return 'last day of the month';
   const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
   return `${n}${tail}`;
};
// A loan for a bill, rent, school fees, medicine or another fee needs the bill (the papers rule's own test of the
// reason). Twin of app_private.papers_reason_text / papers_reason_is_medical / papers_reason_is_bill
// (20261215250000_papers_gaps.sql), word for word; both are tested on src/test/fixtures/papersBillReasons.json.
// When it is not clear, nothing is asked:
//  * medical = something that costs money there (medicine, a check-up, a hospital bill). "Sick", "hospital" or "doctor" on
//    its own counts only when the reason names no job and nothing else the money is for ("food, my husband is sick").
//  * someone who works at a hospital or clinic, or an exam for a job, is not asked for a prescription.
//  * a processing, transfer or delivery fee is no bill, unless it is for an official paper or a school; nor is any fee
//    of a business. "School" counts only when they pay or enrol for it, never an allowance, baon, the school bus.
/** A hospital or clinic that is where they WORK (Tagalog too): not illness. */
const WORK_PLACE = new RegExp(
   [
      String.raw`\b(?:nagtatrabaho|nagwowork|nagduduty|trabaho|works)\s+(?:ako\s+)?(?:sa|in|at)\s+(?:an?\s+|the\s+|isang\s+)?(?:hospital|ospital|clinics?|doctors?|medical)\b`,
      String.raw`\b(?:hospital|ospital|clinics?|doctors?|medical)\s+(?:kung\s+saan|where)\s+(?:ako\s+|i\s+)?(?:nagtatrabaho|nagwowork|nagduduty|work|works|working|duty)\b`,
      String.raw`\b(?:nurse|caregiver|med\s?tech|staff|empleyado|employee|janitor|guard|cashier)\s+(?:ako\s+)?(?:sa|in|at|of)\s+(?:an?\s+|the\s+|isang\s+)?(?:hospital|ospital|clinics?|doctors?|medical)\b`
   ].join('|'),
   'g'
);
/** An exam or certificate for a job or a requirement: not a medical bill. */
const JOB_EXAM = /\b(?:pre-?\s?employment|new\s+job|job\s+(?:requirements?|application)|requirements?|for\s+(?:my\s+)?(?:work|job))\b/;
const EXAM_WORDS = /\b(?:medical(?:\s+(?:certificates?|exams?|tests?))?|check-?\s?ups?|laborator(?:y|ies)|lab\s?tests?)\b/g;
const MEDICAL_COST = new RegExp(
   [
      String.raw`\b(?:gamot|medicines?|medications?|medisina|meds|prescri\w+|reseta|check-?\s?ups?|laborator(?:y|ies)|lab\s?tests?|surger(?:y|ies)|operasyon|pampa-?opera\w*|dialysis|chemo\w*|confine\w*|panganganak|manganganak|nanganak|(?:give|giving|gave)\s+birth|maternity|pampagamot|pagpapagamot|magpagamot|ipagamot|na-?ospital|hospitali[sz]\w*|dental|dentists?)\b`,
      String.raw`\b(?:hospital|ospital|clinic|doctor'?s?|doktor|medical)\s+(?:bills?|fees?|expenses?|costs?|gastos|gastusin|payment|bayarin|consultation)\b`,
      String.raw`\b(?:pay|paying|payment|pambayad|pangbayad|bayad|bayaran|babayaran)\W+(?:\w+\W+){0,2}(?:hospital|ospital|clinic|doctors?|doktor)\b`
   ].join('|')
);
const WORKS =
   /\b(?:works?|working|nagtatrabaho|nagwowork|nagduduty|trabaho|job|duty|ojt|intern(?:ship)?|employ(?:ed|ee|er|ment)|empleyado|nurse|nars|caregiver|aide|staff|janitor|guard|cashier|secretary|technologist|technician|med\s?tech|therapist|receptionist|agent|encoder|pharmacist|midwife)\b/;
const OTHER_NEED =
   /\b(?:foods?|pagkain|ulam|bigas|gatas|diapers?|grocer(?:y|ies)|allowance|baon|school|eskwela|projects?|rent|rental|upa|renta|load|pamasahe|fare)\b/;
const BUSINESS = /\b(?:puhunan|capital|negosyo|business|paninda|sell|selling|nagtitinda|nagbebenta|resell\w*)\b/;
const BILL_WORDS = new RegExp(
   [
      String.raw`\b(?:bills?|bayarin|billing|electric(?:ity)?|meralco|water|internet|wifi|wi-fi|rent|rental|miscellaneous\s+fee|fees?)\b`,
      String.raw`\b(?:pang-?|pam-?)?(?:kuryente|tubig|upa|renta|tuition|enroll?(?:ment)?|matrikula)\b`
   ].join('|')
);
const NOT_A_BILL = new RegExp(
   [
      String.raw`\b(?:school|eskwela|paaralan)\s+(?:bus|service|van|shuttle|transpo\w*)\b`,
      String.raw`\bwater\s+(?:refill\w*|pumps?|station|business|tank|dispenser)\b`,
      String.raw`\binternet\s+(?:cafe|shop)\b`,
      String.raw`\b(?:do|doing|in|as|medical)\s+billing\b`,
      String.raw`\bbilling\s+(?:for|at|sa|job|work|agent|staff|clerk|specialist|assistant|officer)\b`
   ].join('|'),
   'g'
);
const SERVICE_FEE =
   /\b(?:processing|transfer|delivery|shipping|transaction|remittance|cash-?\s?in|cash-?\s?out|entrance|platform|listing|convenience|handling|franchise)\s+fees?\b/g;
const OFFICIAL = /\b(?:visa|passport|licen[sc]e|permit|nbi|psa|birth\s+certificate|documents?|papers|school|college|university|enrol\w*)\b/;
const SCHOOL_PAID = new RegExp(
   [
      String.raw`\b(?:pay|payment|pambayad|pangbayad|bayad|bayaran|babayaran|enrol\w*)\b(?:\W+\w+){0,4}\W+(?:school|eskwela|paaralan)\b`,
      String.raw`\b(?:school|eskwela|paaralan)\b(?:\W+\w+){0,2}\W+(?:payment|bayad|bayarin|enrol\w*)\b`
   ].join('|')
);
/** Lower case, with the hospitals that are a school or a job and the exams for a job taken out (papers_reason_text). Pure. */
const reasonText = (reason: string | null | undefined): string => {
   const t = (reason ?? '').normalize('NFKC').toLowerCase().replace(SCHOOL_OR_JOB, ' ').replace(WORK_PLACE, ' ');
   return JOB_EXAM.test(t) ? t.replace(EXAM_WORDS, ' ') : t;
};
/** The loan is for medicine, a doctor or a hospital: the paper is the prescription or the hospital bill. Pure. */
export const isMedicalReason = (reason: string | null | undefined): boolean => {
   const t = reasonText(reason);
   if ((reason ?? '').trim().toLowerCase() === 'health') return true;
   if (BUSINESS.test(t)) return false;
   return MEDICAL_COST.test(t) || ((ILLNESS.test(t) || /\bdoktor\b/.test(t)) && !WORKS.test(t) && !OTHER_NEED.test(t));
};
/** The loan is for a bill (the papers rule asks for it). Pure. */
export const isBillReason = (reason: string | null | undefined): boolean => {
   let r = reasonText(reason).replace(NOT_A_BILL, ' ');
   if (!OFFICIAL.test(r)) r = r.replace(SERVICE_FEE, ' ');
   if (BUSINESS.test(r)) r = r.replace(/\bfees?\b/g, ' ');
   return (
      ['school', 'bills'].includes((reason ?? '').trim().toLowerCase()) ||
      BILL_WORDS.test(r) ||
      isMedicalReason(reason) ||
      (!/\b(allowance|baon)\b/.test(r) && SCHOOL_PAID.test(r))
   );
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-12-15' → '15 Dec' (no clock). */
const dayMonth = (iso: string | null): string | null => {
   const m = iso ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
   return m && MONTHS[Number(m[2]) - 1] ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : null;
};
const namesText = (names: string[]) =>
   names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export type ChecklistInput = {
   dossier: (Pick<Dossier, 'user' | 'prescreens' | 'loans' | 'call_screenings'> & Partial<Pick<Dossier, 'kyc'>>) | null | undefined;
   /** What they tapped on "What happened?" when their newest request only says "Emergency" (loan_sick_answers). */
   whatHappened?: string | null;
   income: IncomePicture | null | undefined;
   evidenceRows?: readonly ClaimsEvidenceRow[] | null;
   /** The call sheet's live "How long in this job?" tap: undefined = what was saved, null = cleared. */
   jobTimeOverride?: JobStartBand | null;
   /** What the answers are checked against (answerChecks.ts). Left out or docs null (not loaded) = no marks at all. */
   checks?: { docs: readonly CheckDoc[] | null; scans?: readonly ScanRow[] | null; now: number } | null;
};

/** What the borrower told us, from loan_checkin: the newest answer here (check-in shape) and their sign-up answers. */
function readAnswers(raw: unknown) {
   const lc = obj(raw);
   const answers = obj(lc?.answers) ?? {};
   const signUp = obj(lc?.sign_up) ?? (lc?.from === 'sign_up' ? answers : {});
   const fromLoan = lc?.from === 'loan';
   /** The newest answer to one question, and where it came from. */
   const get = (k: string): { v: unknown; src: string } | null => {
      if (answers[k] != null) return { v: answers[k], src: fromLoan ? 'before a loan' : 'at sign-up' };
      if (signUp[k] != null) return { v: signUp[k], src: 'at sign-up' };
      return null;
   };
   return { answers, signUp, fromLoan, get };
}

/**
 * What they picked on "What is this loan for?" (the interview, or "Your money now"), to stand beside the reason they wrote on the
 * loan form: for 4 of 15 people the two were not the same. null = never asked. Pure.
 */
export function pickedPurpose(user: { loan_checkin?: unknown } | null | undefined): { text: string; src: string } | null {
   const said = readAnswers(user?.loan_checkin).get('purpose');
   const v = obj(said?.v);
   const text = v ? [label(OPTIONS.purpose, v.v), str(v.other)].filter(Boolean).join(': ') : '';
   return said && text ? { text, src: said.src === 'at sign-up' ? 'In the interview' : 'Before a loan' } : null;
}

/** Lending apps, from either shape: used, why not there now, GScore (undefined = never asked), still owed there. */
function appOf(r: ReturnType<typeof readAnswers>) {
   const app = obj(r.answers.app);
   if (app)
      return {
         used: str(app.used),
         why: str(app.why),
         gscore: 'gscore' in app ? num(app.gscore) : undefined,
         total: num(app.total),
         src: 'before a loan'
      };
   const s = r.fromLoan ? r.signUp : r.answers;
   const debts = obj(s.debts);
   const debt = obj(s.appdebt);
   const hist = obj(s.apphist);
   const owes = debts?.has === 'yes' && list(debts.who).includes('app');
   if (owes)
      return {
         used: 'yes',
         why: str(debt?.why),
         gscore: debt && 'gscore' in debt ? num(debt.gscore) : undefined,
         total: num(debt?.total),
         src: 'at sign-up'
      };
   if (hist) {
      const used = str(hist.used);
      return {
         used,
         why: str(hist.why),
         gscore: 'gscore' in hist ? num(hist.gscore) : undefined,
         total: used === 'yes' ? (num(debt?.total) ?? 0) : null,
         src: 'at sign-up'
      };
   }
   return { used: null, why: null, gscore: undefined, total: null, src: '' };
}

const ok = (key: string, lbl: string, text: string, source?: string): ChecklistItem => ({ key, label: lbl, status: 'ok', text, source });
const notChecked = (item: ChecklistItem, why: string): ChecklistItem => ({
   ...item,
   status: 'unknown',
   text: why,
   ask: undefined,
   source: undefined
});
const missing = (key: string, lbl: string, ask: string, text = 'Missing'): ChecklistItem => ({
   key,
   label: lbl,
   status: 'missing',
   text,
   ask
});
const notNeeded = (key: string, lbl: string, text: string): ChecklistItem => ({ key, label: lbl, status: 'not_needed', text });

/** The only payslips on file are in somebody else's name, and no other paper says the pay. Pure. */
function othersPayslipOnly(docs: readonly CheckDoc[] | null | undefined, idName: string | null): boolean {
   const says = (docs ?? []).filter((x) => x && x.decision !== 'declined' && docMeaningOf(x.doc_type ?? 'other').role === 'says');
   return says.some((x) => x.doc_type === 'payslip') && says.every((x) => othersPaper(x, idName));
}

/** Pure: the 13 answers and the papers, each with what we have. */
export function buildEmmaChecklist(input: ChecklistInput): EmmaChecklist {
   const d = input.dossier;
   const u = d?.user;
   const r = readAnswers(u?.loan_checkin);
   const papersRaw = obj(u?.screening_papers);
   const rows = input.evidenceRows ?? [];
   const row = (key: string) => obj(rows.find((x) => x.key === key)?.value);

   const work = str(r.get('work')?.v);
   const job = work === 'job';
   const worksForPay = work === 'job' || work === 'sell';
   const workWords: Record<string, string> = {
      sell: 'Sells things (no employer)',
      family: 'Family sends money',
      student: 'Student',
      none: 'No work now'
   };

   // 1. Monthly pay
   const pay = payAnswersFrom(u?.pay_answers);
   const slip = input.income?.payslip ?? null;
   const perMonth = slip ? slipsPerMonth(slip.periodDays) : null;
   const sendMonth = sendMonthOf(input.income);
   const band = str(r.get('band')?.v) as BandId | null;
   const profile = d ? profileBand(d as unknown as Parameters<typeof profileBand>[0]) : null;
   const q1 = pay
      ? ok('pay', 'Monthly pay', `${paySaid(pay, 'gross')} pay, ${paySaid(pay, 'net')} received`, 'their pay card')
      : slip && (input.income?.currency ?? 'PHP') === 'PHP'
        ? ok(
             'pay',
             'Monthly pay',
             `${
                sendMonth
                   ? `${php(sendMonth.net)} after deductions a month${sendMonth.count > 1 ? ` (${sendMonth.count} payslips added up)` : ''}`
                   : perMonth === 1
                     ? `${php(slip.net)} after deductions`
                     : perMonth != null
                       ? `${php(slip.net)} after deductions per payslip (${slip.periodDays} days)`
                       : `${php(slip.net)} after deductions on one payslip`
             }${!sendMonth && slip.oneTime ? `, ${php(slip.oneTime.php)} of it 13th-month or bonus pay` : ''}`,
             'payslip'
          )
        : band && BANDS[band]
          ? ok('pay', 'Monthly pay', `${BANDS[band].label.en} (a range)`, 'at sign-up')
          : profile
            ? ok('pay', 'Monthly pay', `${profile} (a range)`, 'from first profile')
            : missing('pay', 'Monthly pay', 'How much is your pay in a month, before and after deductions?');

   // 2. Payday
   const days = u?.payday_days?.filter((n) => Number.isInteger(n) && n >= 1 && n <= 31) ?? [];
   const signPayday = label(OPTIONS.payday, r.get('payday')?.v);
   const preScreenPayday = label(OPTIONS.payday, d?.prescreens.find((p) => p.payday)?.payday);
   const profilePayday =
      u && (u.payday_type || u.payday_start)
         ? [
              u.payday_type?.replace(/[-_]/g, ' '),
              u.payday_start ? `day ${u.payday_start}${u.payday_end && u.payday_end !== u.payday_start ? ` to ${u.payday_end}` : ''}` : null
           ]
              .filter(Boolean)
              .join(', ')
         : null;
   const q2 = days.length
      ? ok('payday', 'Payday', days.map(ordinal).join(' and '), 'the days they gave us')
      : signPayday
        ? ok('payday', 'Payday', signPayday, 'at sign-up')
        : preScreenPayday
          ? ok('payday', 'Payday', preScreenPayday, 'pre-screening')
          : profilePayday
            ? ok('payday', 'Payday', profilePayday, 'from first profile')
            : missing('payday', 'Payday', 'Which days of the month do you get paid?');

   // 3 and 4. Full or part time; days and hours (a job only)
   const wt = obj(r.get('worktime')?.v);
   const wtType = label(OPTIONS.worktime, wt?.type);
   const wtDays = num(wt?.days);
   const wtHours = num(wt?.hours);
   const workSrc = r.get('worktime')?.src;
   const q3 = !work
      ? missing('worktype', 'Full or part time', 'Do you work full-time, part-time or on call?')
      : !job
        ? notNeeded('worktype', 'Full or part time', `Not a job: ${lower(workWords[work] ?? work)}`)
        : wtType
          ? ok('worktype', 'Full or part time', wtType, workSrc)
          : missing('worktype', 'Full or part time', 'Do you work full-time, part-time or on call?');
   const daysText = wtDays ? `${wtDays} day${wtDays === 1 ? '' : 's'} a week` : null;
   const q4 = !work
      ? missing('hours', 'Days and hours', 'How many days a week and how many hours a day do you work?')
      : !job
        ? notNeeded('hours', 'Days and hours', `Not a job: ${lower(workWords[work] ?? work)}`)
        : daysText && wtHours
          ? ok(
               'hours',
               'Days and hours',
               `${daysText}, ${wtHours <= 4 ? '4 hours or less' : wtHours >= 12 ? '12 hours or more' : `${wtHours} hours`} a day`,
               workSrc
            )
          : missing(
               'hours',
               'Days and hours',
               daysText ? 'How many hours a day do you work?' : 'How many days a week and how many hours a day do you work?',
               daysText ? `${daysText} · hours missing` : 'Missing'
            );

   // 5. Time with the company (or selling)
   const band5 = (v: unknown) => ((JOB_START_BANDS as readonly unknown[]).includes(v) ? (v as JobStartBand) : null);
   const callTap = band5(input.jobTimeOverride !== undefined ? input.jobTimeOverride : obj(d?.call_screenings?.[0]?.answers)?.jobTime);
   const said5 = band5(r.get('jobstart')?.v);
   const ev5 = band5(row(EVIDENCE_KEYS.jobStart)?.band);
   const q5Label = work === 'sell' ? 'Time selling' : 'Time with the company';
   const q5 =
      work && !worksForPay
         ? notNeeded('jobstart', q5Label, `Not a job: ${lower(workWords[work] ?? work)}`)
         : said5
           ? ok('jobstart', q5Label, label(OPTIONS.jobstart, said5) as string, r.get('jobstart')?.src)
           : ev5
             ? ok('jobstart', q5Label, label(OPTIONS.jobstart, ev5) as string, 'at sign-up')
             : callTap
               ? ok('jobstart', q5Label, label(OPTIONS.jobstart, callTap) as string, 'from the call')
               : missing('jobstart', q5Label, work === 'sell' ? 'How long have you been selling?' : 'How long have you been in this job?');

   // 6. Side income and how much
   const side = obj(r.get('side')?.v);
   const otherIncome = str(u?.other_income);
   const q6 =
      side?.has === 'no'
         ? ok('side', 'Side income', 'None', r.get('side')?.src)
         : side?.has === 'yes' && num(side.amount)
           ? ok(
                'side',
                'Side income',
                [
                   `${php(num(side.amount) as number)} a month`,
                   list(side.from)
                      .map((f) => label(OPTIONS.sidefrom, f))
                      .join(', ')
                ]
                   .filter(Boolean)
                   .join(' · '),
                r.get('side')?.src
             )
           : otherIncome
             ? ok('side', 'Side income', otherIncome, 'from first profile')
             : missing('side', 'Side income', 'Do you have any extra income? From what, and how much a month?');

   // 7. Rent, water and electricity
   const rent = obj(r.get('rent')?.v);
   const bills = obj(r.get('bills')?.v);
   const billsBy = label(OPTIONS.billsby, obj(r.get('billsby')?.v)?.who);
   const rentText =
      rent?.mode === 'none'
         ? 'No rent'
         : (rent?.mode === 'pay' || rent?.mode === 'share') && num(rent.amount)
           ? `Rent ${php(num(rent.amount) as number)}${rent.mode === 'share' ? ' (shared)' : ''}`
           : null;
   const billsText =
      bills?.none === true
         ? `Someone else pays water and electricity${billsBy ? ` (${lower(billsBy)})` : ''}`
         : bills?.none === false && num(bills.amount)
           ? `Water and electricity ${php(num(bills.amount) as number)}`
           : null;
   const q7 =
      rentText && billsText
         ? ok('home', 'Rent, water, electricity', `${rentText} · ${billsText}`, r.get('rent')?.src)
         : missing(
              'home',
              'Rent, water, electricity',
              !rentText && !billsText
                 ? 'How much do you pay a month for rent, and for water and electricity?'
                 : !rentText
                   ? 'How much is your rent a month?'
                   : 'How much do you pay a month for water and electricity?',
              rentText ? `${rentText} · water and electricity missing` : billsText ? `${billsText} · rent missing` : 'Missing'
           );

   // 8. Why the loan
   const reason = str(d?.loans?.find((l) => str(l.reason))?.reason);
   const purpose = obj(r.get('purpose')?.v);
   const picked = pickedPurpose(u);
   const purposeText = picked?.text ?? null;
   const q8 = reason
      ? // Two answers to one question: both, never one as if it were the other.
        ok('reason', 'Why the loan', picked ? `They wrote “${reason}”. ${picked.src} they picked: ${picked.text}` : reason, 'newest request')
      : purposeText
        ? ok('reason', 'Why the loan', purposeText, 'at sign-up')
        : missing('reason', 'Why the loan', 'What is this loan for?');

   // 9 to 11. Lending apps, why not there now, GScore and what is still owed. A lending app in their own history
   // (screening_papers.apps_seen) means they did use one, whatever they said: q10, q11 and the GScore are needed.
   const app = appOf(r);
   const seen = list(papersRaw?.apps_seen).slice(0, 6);
   const seenText = seen.length ? `${namesText(seen)} ${seen.length === 1 ? 'is' : 'are'} in their history` : null;
   const never = app.used === 'no' && !seen.length;
   const askFirst = app.used == null && !seen.length;
   const gsRow = row(EVIDENCE_KEYS.gscore);
   const gsShot = gsRow?.status === 'read' ? num(gsRow.score) : null;
   const q9 =
      app.used === 'no' && seenText
         ? {
              ...ok('apps', 'Other lending apps', 'Said never used one', app.src),
              note: { text: `Said never, but ${seenText}`, warn: true }
           }
         : app.used === 'no'
           ? ok('apps', 'Other lending apps', 'Never used one', app.src)
           : app.used === 'yes'
             ? ok('apps', 'Other lending apps', app.total ? 'Yes, still owes one' : 'Yes, before', app.src)
             : seen.length
               ? ok('apps', 'Other lending apps', `${namesText(seen)} seen in their history`, 'their papers')
               : missing('apps', 'Other lending apps', 'Have you ever borrowed from a lending app?');
   const q10 = never
      ? notNeeded('appwhy', 'Why not that app', 'Never used one')
      : app.used === 'yes' && app.why
        ? ok('appwhy', 'Why not that app', APP_WHY[app.why] ?? app.why, app.src)
        : missing(
             'appwhy',
             'Why not that app',
             app.used === 'no'
                ? 'Have you borrowed from a lending app before? If yes, why not borrow from it now?'
                : `${askFirst ? 'If yes: ' : ''}Why not borrow from that lending app now?`
          );
   const gscore = gsShot ?? app.gscore;
   const owedText = app.total != null ? (app.total > 0 ? `owes ${php(app.total)} there` : 'paid off') : null;
   const q11 = never
      ? notNeeded('gscore', 'GScore and what they owe', 'Never used a lending app')
      : app.used === 'yes' && gscore != null && owedText
        ? ok('gscore', 'GScore and what they owe', `GScore ${gscore} · ${owedText}`, gsShot != null ? 'GScore screenshot' : app.src)
        : missing(
             'gscore',
             'GScore and what they owe',
             `${askFirst ? 'If yes: ' : ''}${gscore == null ? 'What is your GScore in GCash? And how much do you still owe on lending apps?' : 'How much do you still owe on lending apps?'}`,
             [
                gscore != null
                   ? `GScore ${gscore}`
                   : app.gscore === null
                     ? 'Said they don’t know their GScore'
                     : owedText
                       ? 'GScore missing'
                       : null,
                owedText
             ]
                .filter(Boolean)
                .join(' · ') || 'Missing'
          );

   // 12 and 13. If we can't lend; how they pay back (the words follow their work)
   const opts = { work: work ?? undefined, side: side ?? undefined } as Partial<CheckinAnswers>;
   const backup = r.get('backup');
   const payback = r.get('payback');
   const q12 = backup
      ? ok('backup', 'If not funded', checkinBackupOptions(opts).find((o) => o.id === backup.v)?.label.en ?? String(backup.v), backup.src)
      : missing('backup', 'If not funded', 'If we can’t lend now, what will you do?');
   const q13 = payback
      ? ok(
           'payback',
           'How they pay back',
           checkinPaybackOptions(opts).find((o) => o.id === payback.v)?.label.en ?? String(payback.v),
           payback.src
        )
      : missing('payback', 'How they pay back', 'How will you pay this loan back?');

   // What the papers on file say about 5, 6 and 7 (answerChecks.ts): a mark under an answer we have, nothing else. No
   // status, count, header or question to paste changes with it, and a surprise in it never takes the list down.
   const marks = answerMarks();
   const checked = (item: ChecklistItem, check: AnswerCheck | null | undefined): ChecklistItem =>
      check && item.status === 'ok' ? { ...item, check } : item;
   function answerMarks(): { job?: AnswerCheck | null; side?: AnswerCheck | null; rent?: AnswerCheck | null } {
      const c = input.checks;
      if (!c?.docs) return {};
      try {
         const idName = idNameOf(d);
         const ownName = [str(u?.display_name), str(u?.username)].filter(Boolean).join(' ') || null;
         // Whose paper it is: the name on an approved ID check decides (a nickname on the profile is not another person, a
         // relative with their surname is). Not for the money in it: their middle name is a relative's surname.
         const paperName = idName ? { idName } : ownName;
         const histories = historiesToCheck(c.docs, c.now, paperName);
         const lc = obj(u?.loan_checkin);
         const saidAt = r.get('jobstart')?.src === 'at sign-up' ? lc?.sign_up_at : lc?.at;
         return {
            job: jobCheck({
               band: said5 ?? ev5 ?? callTap,
               work,
               answeredAt: said5 ? str(saidAt) : null,
               docs: c.docs,
               scans: c.scans,
               paperRow: row(EVIDENCE_KEYS.jobStartPaper),
               ownName: paperName,
               now: c.now
            }),
            side: sideCheck({
               side,
               histories,
               work,
               payslipNets: payslipNets(c.docs, paperName),
               employers: payslipEmployers(c.docs, paperName),
               ownName
            }),
            rent: rentCheck({
               rent,
               via: str(row(EVIDENCE_KEYS.rentVia)?.via),
               paper: row(EVIDENCE_KEYS.rentPaper),
               histories,
               ownName,
               paperName,
               now: c.now
            })
         };
      } catch {
         return {};
      }
   }

   // An older server sends no loan_checkin at all: what it would answer cannot be checked, so it is not asked either.
   const checkinAbsent = !u || !('loan_checkin' in u);
   const answers = [
      q1,
      q2,
      q3,
      q4,
      checked(q5, marks.job),
      checked(q6, marks.side),
      checked(q7, marks.rent),
      q8,
      q9,
      q10,
      q11,
      q12,
      q13
   ].map((a) => (a.status === 'missing' && checkinAbsent ? notChecked(a, 'Not checked (answers not loaded)') : a));

   // Papers. raise_proof_parts / pay_landing_for_team via the dossier; a part not known is "not checked": never "on
   // file", and never asked for again.
   const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);
   // Where each paper stands on the borrower's own form (screening_papers_for_team papers_states, the papers rule's
   // paper_states): sent and waiting for a person = neither "on file" nor asked again.
   const formStates = obj(papersRaw?.papers_states);
   const waitingFor = (k: 'history' | 'payslips' | 'bill' | 'medical' | 'electric') =>
      ['waiting_team', 'reading'].includes(str(formStates?.[k]) ?? '');
   const waiting = (key: string, lbl: string): ChecklistItem => ({
      key,
      label: lbl,
      status: 'unknown',
      text: 'Sent: waiting for the team to look'
   });
   // The papers rule's payslips row is the whole month already (or an agreed COE).
   const payMonthRule = papersRaw?.pay_month_rule === true;
   const history = bool(papersRaw?.history);
   const historyDays = num(papersRaw?.history_days);
   const payPaper = bool(papersRaw?.pay_paper);
   const billOnFile = bool(papersRaw?.bill);
   // A medical loan's paper (prescription or hospital bill, need:loan_paper): an electricity bill is not it.
   const medicalOnFile = bool(papersRaw?.medical_paper);
   const earnings = str(papersRaw?.income_kind) === 'earnings' || work === 'sell';
   const p1Raw =
      history === true
         ? ok('history', 'A month of GCash or bank history', historyDays ? `${historyDays} days on file` : 'On file')
         : missing(
              'history',
              'A month of GCash or bank history',
              'Please send your GCash or bank history for the last month.',
              history === false ? (historyDays ? `Only ${historyDays} days` : 'None in the last 90 days') : 'Missing'
           );
   const p1 = waitingFor('history')
      ? waiting('history', 'A month of GCash or bank history')
      : history == null
        ? notChecked(p1Raw, 'Not checked')
        : p1Raw;

   const landing = obj(papersRaw?.landing);
   const landStatus = str(landing?.status ?? landing?.result);
   const landDate = str(landing?.landed_on ?? landing?.date_landed ?? landing?.landed_at ?? landing?.date);
   // They tapped "I'm paid in cash" on the loan form (say_paid_in_cash, 90 days): the team confirms it.
   const cashDay = dayMonth(str(papersRaw?.paid_in_cash));
   const landNote: ChecklistItem['note'] =
      cashDay && landStatus !== 'landed'
         ? { text: `Says paid in cash (${cashDay}): confirm with the employer`, warn: true }
         : landStatus === 'landed'
           ? { text: `Pay seen landing in the history${landDate ? ` on ${landDate}` : ''}`, warn: false }
           : landStatus === 'not_landed'
             ? { text: 'Pay not seen in the history on payday: ask where it arrives', warn: true }
             : landStatus === 'no_history'
               ? { text: 'No history covering a payday yet, so the pay cannot be checked', warn: false }
               : landStatus === 'unclear'
                 ? { text: 'Could not tell if the pay lands', warn: false }
                 : undefined;
   // Emma's rule is the WHOLE month: a payslip read as a month, or payslips that add up to one. pay_paper alone is any
   // pay paper in 90 days (one half-month slip too), so a payslip person gets a tick only with a whole month shown.
   const inOtherName = othersPayslipOnly(input.checks?.docs, idNameOf(d));
   const wholeMonth =
      payMonthRule || perMonth === 1 || slip?.month != null || (d?.prescreens ?? []).some((p) => p.payslip_month?.status === 'full');
   const p2Label = earnings ? 'Earnings papers for the whole month' : 'Payslips for the whole month';
   const p2 =
      work === 'family' || work === 'none' || work === 'student'
         ? notNeeded('payslips', p2Label, `Not needed: ${lower(workWords[work] ?? work)}`)
         : waitingFor('payslips')
           ? waiting('payslips', p2Label)
           : payPaper == null
             ? { ...notChecked(missing('payslips', p2Label, ''), 'Not checked'), note: landNote }
             : inOtherName
               ? missing(
                    'payslips',
                    p2Label,
                    'Please send your own payslips for the whole month (both cut-offs).',
                    'The payslip on file is in another person’s name'
                 )
               : payPaper === true && (earnings || wholeMonth)
                 ? { ...ok('payslips', p2Label, 'On file'), note: landNote }
                 : {
                      ...missing(
                         'payslips',
                         p2Label,
                         earnings
                            ? 'Please send your earnings for the whole month.'
                            : 'Please send your payslips for the whole month (both cut-offs).',
                         payPaper
                            ? slip?.periodDays != null && slip.periodDays < 20
                               ? `On file, whole month not confirmed: the one we read covers ${slip.periodDays} days`
                               : 'On file, whole month not confirmed'
                            : 'Missing'
                      ),
                      note: landNote
                   };

   const p3 = never
      ? notNeeded('gscore_shot', 'GScore screenshot', 'Not needed: never used a lending app')
      : input.evidenceRows == null
        ? notChecked(missing('gscore_shot', 'GScore screenshot', ''), 'Not checked')
        : gsShot != null || gsRow?.status === 'read'
          ? ok('gscore_shot', 'GScore screenshot', gsShot != null ? `Read: GScore ${gsShot}` : 'On file')
          : missing(
               'gscore_shot',
               'GScore screenshot',
               'Please send a screenshot of your GScore in GCash.',
               askFirst ? 'Missing (ask first if they used a lending app)' : 'Missing'
            );

   // The newest request's reason decides, as on the loan form (papers_check); before any request, the sign-up purpose
   // read the way papers_for_prescreen reads it ("school" = school fees, "health" = medicine).
   const purposeV = str(purpose?.v);
   const purposeReason = [purposeV === 'school' ? 'school fees' : purposeV === 'health' ? 'medicine' : purposeV, str(purpose?.other)]
      .filter(Boolean)
      .join(' ');
   const billReason = reason ? papersReason(reason, { what_happened: input.whatHappened }) : purposeReason;
   const forBill = isBillReason(billReason);
   const medical = isMedicalReason(billReason);
   const billLabel = medical ? 'The prescription or hospital bill' : 'The bill';
   const p4 = !forBill
      ? notNeeded(
           'bill',
           'The bill',
           reason || purposeText ? 'Not needed: the loan is not for a bill' : 'Not needed unless the loan is for a bill'
        )
      : waitingFor(medical ? 'medical' : 'bill')
        ? waiting('bill', billLabel)
        : (medical ? medicalOnFile : billOnFile) == null
          ? notChecked(missing('bill', billLabel, ''), 'Not checked')
          : (medical ? medicalOnFile : billOnFile) === true
            ? ok('bill', billLabel, 'On file')
            : missing(
                 'bill',
                 billLabel,
                 medical
                    ? 'Please send a photo of the prescription or hospital bill this loan is for.'
                    : 'Please send a photo of the bill this loan is for.'
              );
   // Their electric bill, asked on every request (20261217220000). No state = not asked: the switch is off, they are not
   // approved yet, or their request was open before it was switched on.
   const electric = str(formStates?.electric);
   const noBillDay = dayMonth(str(papersRaw?.no_electric_bill));
   const electricLabel = 'Electric bill';
   const p5: ChecklistItem | null = !electric
      ? null
      : electric === 'done'
        ? ok('electric_bill', electricLabel, 'On file')
        : waitingFor('electric')
          ? {
               ...waiting('electric_bill', electricLabel),
               ...(noBillDay
                  ? {
                       text: `Says they have none (${noBillDay})`,
                       note: { text: 'Read how they pay for it in their note, then decide', warn: true }
                    }
                  : {})
            }
          : missing('electric_bill', electricLabel, 'Please send a photo of your newest electric bill.');
   const papers = [p1, p2, p3, p4, ...(p5 ? [p5] : [])];

   const answered = answers.filter((a) => a.status === 'ok' || a.status === 'not_needed').length;
   const needed = papers.filter((p) => p.status !== 'not_needed');
   const papersHave = needed.filter((p) => p.status === 'ok').length;
   const unknown = [...answers, ...papers].filter((x) => x.status === 'unknown').length;
   return {
      answers,
      papers,
      answered,
      papersHave,
      papersNeeded: needed.length,
      unknown,
      header: `Emma's list: ${answered} of ${answers.length} answers, ${papersHave} of ${needed.length} paper${needed.length === 1 ? '' : 's'}${
         unknown ? ` (${unknown} not checked)` : ''
      }`
   };
}

/** Pure: the missing questions and papers as plain text to paste in chat; null = nothing missing. */
export function missingText(c: EmmaChecklist): string | null {
   const qs = c.answers.filter((a) => a.status === 'missing' && a.ask).map((a, i) => `${i + 1}. ${a.ask}`);
   const ps = c.papers.filter((p) => p.status === 'missing' && p.ask).map((p) => `- ${p.ask}`);
   if (!qs.length && !ps.length) return null;
   return [...(qs.length ? qs : []), ...(qs.length && ps.length ? [''] : []), ...ps].join('\n');
}

import { toBase64 } from './base64.ts';
import { REQUEST_ID_IN } from './intakeInterviewSignals.ts';
import { LOAN_IN, loansIn, OWN_POCKET } from './loanIn.ts';
import { extractText, getDocumentProxy } from 'npm:unpdf@1.8.1';
import { betDays, BETS_SETTING_KEY, type BetSize, betWords, isSmallBetting, smallBetNote, smallBetsUnder } from './betSize.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { chatPasswords, noteLockedPdfsLater, onePagePdfs, openPathOf } from './lockedPdfs.ts';
import { loadPasswordAccount, opensWith, unlockLockedPdfs, unlockTeamLine, withTypedPassword } from './pdfUnlock.ts';

import { postDiscord } from './discord.ts';
import { isJapanesePay, PER_USD } from './foreignPay.ts';
import { adminProfileUrl } from './adminProfile.ts';
import { answersPost, incomePost } from './incomePost.ts';
import { stampIncomePost } from './teamPostStamp.ts';
import { safeCard, type TeamCard, toDiscord } from './teamCard.ts';
import { WHOLE_MONTH_RULE } from './wholeMonthProof.ts';
import { sendEmail } from './email.ts';
import { CANNOT_REQUEST_LINE, incomeDocKeyboard, incomeDocLinkRows, incomeDocUrl, postIncomeDocDiscordCard, reachLine } from './incomeDocCards.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { askOnMessengerIfWaiting, langOf } from './messengerIncomeDocReply.ts';
import { nextTimeLine, sendLinkFor } from './sendLink.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { photoKindOf, photoWhyReply, tellsWhy } from './photoNotProofWhy.ts';
import { lessonFor, loadWordingLessons, logRefusal } from './uploadLessons.ts';
import { saveFileChecks } from './fileChecks.ts';
import { ENHANCER_NOTE, fileMarkers, gcashRefIssues, type ImageInfo, imageInfo, isAiSize, rowKeys, rowOverlap } from './fileForensics.ts';
import { sendTelegramFiles, sendTelegramMessage, type TelegramInlineKeyboard, type TelegramUpload } from './telegram.ts';
import { idLocaleOf, idResendReason, isIdTrackUser, loadIdStatus, notifyIdNextStep, sendIdTelegram } from './idTrack.ts';
import { withToday } from './aiToday.ts';
import { CLAUDE_MODEL, waitsForClaude } from './claudeLine.ts';
import { INCOME_DEFINITIONS_KEY, incomeDefinitionsOnValue, loadIncomeDefinitions, readerKeepsItsPrompt, withTeamScoringIncomeDefinitions } from './incomeDefinitions.ts';
import {
   type CardEvidence,
   checkLines,
   type HistoryOnFile,
   honestChecks,
   missingProof,
   onFileLines,
   oneAnswer,
   payAccountGap,
   type StatementOnFile,
   withMoneyOut,
   withPayAccountGap
} from './incomeCard.ts';
import { docMonthlyPhp, incomeLadderLine, saidIncome } from './incomeLadder.ts';
import { isPlacedBand, saidPay, saidPayCode } from './saidPay.ts';
import { loadSignUpPay } from './saidPayLoad.ts';
import { isName, nameLevel } from './nameLevel.ts';
import { loanWords, PAPER_CHECKS_SWITCH, type NameRead, type PaperChecks, paperChecks } from './paperChecks.ts';
import { PAPER_CUT_OFF_KEY, paperCutOffOn } from './paperCutOff.ts';
import {
   GARBLED_BEFORE_FLAG,
   GARBLED_FLAG,
   GARBLED_LOOK_FLAG,
   GARBLED_WORDS_KEY,
   garbledIn,
   garbledWordsOn,
   type WordsPhoto
} from './garbledWords.ts';
import { isTestName, MADE_UP_FLAG, madeUpFlag, madeUpSigns, manilaDay } from './paperFake.ts';
import { type PrintPhoto, SAMPLE_FLAG, SAMPLE_LOOK_FLAG, SAMPLE_PAPERS_KEY, sampleFlag, sampleIn, sampleModeFrom } from './samplePaper.ts';
import { closedForSample, rejectForSample, SAMPLE_DECIDED_BY } from './samplePaperReject.ts';
import { type LeftOut, leftOutLine, photoUnread, UNREAD_PHOTOS_KEY, unreadPhotosOn, unreadReason } from './unreadPhotos.ts';
import { fetchStillNeeded } from './stillNeeded.ts';
import { splitAsks, wantedLine, withWanted } from './paperAskWords.ts';
import { DecidedMeanwhile, GAVE_UP_LINE, KILLED_AFTER_MS, PAPER_RETRY_KEY, paperRetryOn, TEAM_ONLY_LINE, WAIT_LINE, waitAfter, waitingError } from './paperWait.ts';
import { readNameAgain, withSecondName } from './secondName.ts';
import { cutoffLabel, manilaToday, namesMatch } from './proofGaps.ts';
import { otherNameOn } from './notAddingUp.ts';
import { notTheirOwn, ownAccountFlag } from './ownAccounts.ts';
import { UNNAMED_ASK, UNNAMED_PAYS, unnamedRuns, unnamedText } from './unnamedPays.ts';
import { webMaybeDetail, webRuns } from './webPays.ts';
import { askOnPaper, withoutSameAsk } from './payslipLoanAsk.ts';
import { OTHER_PAYSLIP_FLAG, payslipSumQuestion, sameOff, slipsOff, type SumOff, sumOffLine } from './payslipSum.ts';
import { whoseBusinessQuestion, whosePaperQuestion, withWhosePaper } from './whosePaper.ts';
import { loadBorrowerPapers, missingFor, restateSends } from './borrowerPapers.ts';
import { answeredBefore, FIXED_ASK_DAYS, listAsks, listAsksForPay, loadOnFile, paydayHistoryHeld, payPaperHeld, withoutThisSend } from './fileAsks.ts';
import { loadPaperLessons, withPaperLessons } from './checkMisses.ts';
import { aboutHelp, againstPapers, ASK_ROUNDS_SWITCH, askRounds, followUps, nextRound, REQUEST_QUESTIONS_SWITCH, requestQuestions, requestQuestionsOn, roundOf } from './askMore.ts';
import { loadDoubts } from './notAddingUpLoad.ts';
import { type NudgePaper, paperLines } from './paperNudge.ts';
import { type NoNameOut, noNameOut } from './noNameTransfers.ts';
import { rowsToPutBack } from './rowsPutBack.ts';
import { asksForMorePay, holdLend, missingPaperFlag, missingPaperName, missingPaperQuestion, saidBefore, type MissingPaper, waitsForPerson } from './moreAsks.ts';
import { frequencyOf, type HalfAsk, halfAskOf, payMonth, type PayMonth, type Slip, slipsOnce } from './payslipMonth.ts';
import { normalPay, oneTimeLines } from './oneTimePay.ts';
import { cameBack } from './cameBack.ts';
import { chatTokens, logAiUsage } from './aiUsage.ts';
// documentScans.ts imports this file too: its names are only used inside functions here, never at load time.
import { DOCUMENT_SCANS_KEY, keepDocumentScan, loadAccountHolderName, scansFromRows } from './documentScans.ts';
import { isTaxBlock, type Payslip, payslipAddsUp, reconcilePayslip, slipOf, slipPeriod } from './payslipMath.ts';
import { alonePaperPages, geminiKeyOf, hasUsablePaper, paperCandidatePages, papersBudgetMs, paperTeamLine, type PayPaper, payPapersInSend, usablePaper } from './incomeDocPapers.ts';
// statementGambling.ts imports this file too (pdfText): its names are only used inside functions here, never at load time.
import { checkPhotosForGambling, cleanLine, gamblingMerchantsFrom, gamblingName, type PhotoCheck } from './statementGambling.ts';
// The photos of a history, read line by line for betting (2026-12-16): what the read means for the send.
import { flagsForOpinion, GAMBLING_HOLD_FLAGS, GAMBLING_MAYBE_FLAG, gamblingHeld, isSaidBet, keepBackupFinds, photoFindings, PHOTOS_OPEN_LINE, photosLeftUnchecked, saidBetFlag, within, withPhotoNotes, withWebPayNote } from './incomeDocPhotos.ts';
import { photoBackup } from './gamblingBackupRead.ts';
// incomeDocGambling.ts → loanAccess.ts: only called inside functions here, never at load time.
import { closedForGambling, GAMBLING_DECIDED_BY, rejectForGambling } from './incomeDocGambling.ts';
import { receiptFind, type ReceiptRead, tellReceiptBets } from './receiptBets.ts';
import { oldLoanLeft } from './loanAccess.ts';
import { closedLoanForAi, earlierOpinions, OLD_LOAN_RULE } from './oldLoanForAi.ts';
import { walletLines, walletNotable, walletParty, type WalletRead, walletRead } from './businessWallet.ts';
import { moneyReason, type MoneyReason, moneyReasonLine, oddMoney } from './moneyReason.ts';
// docAccounts.ts imports this file too: its names are only used inside functions here, never at load time.
import { type AccountRead, ACCOUNTS_NOTE, accountLabel, accountsLine, allRows, otherAccounts, type PageAccount, pageGroups, pagesInSend, type ReadPart, splitAccounts } from './docAccounts.ts';
import { datesOf, photoGaps, tailCut, unseenDays } from './photoGaps.ts';
import { anyUnsure, dateDoubt, dateLinesNote, dateLookPrompt, type DateMark, doubtLine, markDates, settleDates } from './historyDates.ts';
import { type PagePhoto, PHOTO_NOTE, PHOTO_READER_KEY, type PhotoReader, photoReaderFor, photoReaderIf, photoReaderOnValue } from './photoReader.ts';
import type { Range } from './statementCoverage.ts';
import { aiName, chatFetch, geminiOnly } from './mainAi.ts';
import { GEMINI_MODEL } from './geminiModel.ts';

// Proof of income sent from moodeng.app/documents (see the income_documents migration).
//   0. ping     Telegram admin chat + Discord #kyc right away: who sent what, open it in Admin
//   1. read     DeepSeek Flash turns the screenshots/photos (as images) and PDFs (as their text
//               layer — DeepSeek can't open PDFs) into rows, each with the page + exact text
//   2. numbers  plain code: money in/out per month, balances, regular deposits + their payday
//   3. checks   edits (balance math, payslip math, PDF editor/dates, same file on another account),
//               identity (name vs Didit ID) and ability to repay (repayment vs monthly money in,
//               2+ months of history, balance vs repayment, due date vs payday)
//   4. score    0–100 from the checks, rule-based — NOT a calibrated default probability until we
//               have enough repaid/late loans above $60 to test it on
//   5. note     a second, text-only DeepSeek call writes a 3-line lend / maybe / decline note
// Results land on the row (Admin → Risk → Income docs) and as a reply under the ping.

// Flash is DeepSeek's only model that reads images, and costs about a cent per send.
// Reads the pages (it sees images). Thinking off: it's copying rows, and with thinking on (DeepSeek's
// default) the hidden reasoning used up the answer's room — 5 screenshots "too long to read", Nov 11.
const MODEL = 'deepseek-flash';
/** The reader's model, for the stored copy of a read (documentScans.ts). */
export const READER_MODEL = MODEL;
// Writes the lending opinion from the document + the borrower's history. Text only, so the bigger
// model with thinking on is cheap (one call per send).
export const OPINION_MODEL = 'deepseek-v4-pro';
const TOO_LONG = 'document too long to read in one pass';
// The rates (rough, for comparing sizes) are in foreignPay.ts. A currency that is not there is "not compared".
export { PER_USD };
/** What the borrower types as their income is in one of these, so only these are held against it. */
const STATED_IN = new Set(['PHP', 'IDR', 'THB']);

export const parseStatedIncome = (text: string | null | undefined) => {
   const m = (text ?? '').toLowerCase().replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k)?/);
   if (!m) return null;
   const n = Number(m[1]) * (m[2] ? 1000 : 1);
   return n > 0 ? n : null;
};

type Nullable<T> = T | null;

export type ExtractedField = { key: string; label: string; value: string; page: number; source_text: string };
export type ExtractedTransaction = {
   date: string;
   description: string;
   amount: number;
   balance: Nullable<number>;
   page: number;
   source_text: string;
   /** Only when true: the day is not printed where the reader took it from (historyDates.ts). Never say it as a fact. */
   date_unsure?: DateMark;
   /** Only while reading: no date line above this row on its picture (markDates takes it off). Never saved. */
   no_line?: true;
};
export type { Payslip };
export { payslipAddsUp, reconcilePayslip };
export type Extracted = {
   readable: boolean;
   unreadable_reason: Nullable<string>;
   doc_type: 'gcash_history' | 'maya_history' | 'bank_statement' | 'payslip' | 'remittance' | 'business_permit' | 'gig_earnings' | 'seller_payout' | 'freelance_earnings' | 'sss_contributions' | 'other';
   holder_name: Nullable<string>;
   institution: Nullable<string>;
   /**
    * The bank a photo looks like, when no page prints its name (`institution` is null then). Only keeps the pages of two
    * banks apart: never said to anyone, and never the bank we ask for. Absent = printed, or an older read.
    */
   institution_guess?: string;
   currency: Nullable<string>;
   period_start: Nullable<string>;
   period_end: Nullable<string>;
   opening_balance: Nullable<number>;
   closing_balance: Nullable<number>;
   payslip: Nullable<Payslip>;
   fields: ExtractedField[];
   transactions: ExtractedTransaction[];
   visual_anomalies: string[];
   /**
    * Government ID numbers printed on a payslip / SSS record (SSS, PhilHealth, Pag-IBIG, TIN). Only ever
    * held in memory: hashed into income_documents.id_hashes (idKeys) and emptied before anything is saved.
    */
   id_numbers?: Array<{ type: string; value: string }>;
   /** Every separate payslip on the pages (payslipMonth.ts adds them up to a month). Absent on older reads. */
   slips?: Slip[];
   /** Payslips of this send whose own numbers don't add up, the same in two reads (payslipSum.ts). Absent = none. */
   sums_off?: SumOff[];
   /** Other bank or wallet accounts in the same send (docAccounts.ts). Absent with one account. */
   accounts?: AccountRead[];
   /** A payslip with a history in the same send: the history's own name and dates (the rows above are its rows). */
   history_in?: Pick<Extracted, 'doc_type' | 'institution' | 'institution_guess' | 'currency' | 'period_start' | 'period_end'>;
   /** The stretches between two photos that no photo shows (photoGaps.ts): not days of history. Absent = none. */
   unseen?: Range[];
   /** Only next to `accounts`: the rows above were read from photos. */
   from_photos?: boolean;
   /** Only while reading: which account each photo page shows. Never saved. */
   page_accounts?: PageAccount[];
   /** The name was read a second time (secondName.ts): what the first read said, and what came of it. */
   name_read?: NameRead;
   /** The model that read the photos, when it was not the usual reader (photoReader.ts). Absent = READER_MODEL. */
   read_by?: string;
   /** Only when true: a money list with its amount / balance columns cut off (moneyCutOff). Refused only with the switch on (cutOffRefused). */
   money_cut_off?: true;
   /** Same-looking rows first taken for copies and put back, because the balance proves they are real (rowsPutBack.ts). Absent = none. */
   rows_put_back?: number;
   /** The page of a photo nobody could read (unreadPhotos.ts): the whole send is refused for it. Absent = none. */
   photo_unread?: number;
   /** Clear photos in the send that were not counted (not proof, or only part of a paper): said to the team. Absent = none. */
   left_out?: LeftOut[];
};

export type Flag = {
   code: string;
   severity: 'red' | 'orange' | 'info';
   detail: string;
   /** Only on the 'gambling' flag: how much was bet (betSize.ts). Pesos only; another currency counts as not read. */
   bet?: BetSize;
};

export type Metrics = {
   months_covered: number;
   transaction_count: number;
   total_in: number;
   total_out: number;
   monthly_in: number;
   monthly_out: number;
   average_balance: Nullable<number>;
   lowest_balance: Nullable<number>;
   regular_deposits: Array<{ amount: number; months: number; description: string; refs: string[]; payday: Nullable<number> }>;
   /**
    * The regular deposit that looks like their pay (monthly = per month, so a 15th/30th salary counts twice),
    * or null when none does. Absent on rows saved before 2026-12-01 (see monthlyIncome).
    */
   pay?: Nullable<{ monthly: number; amount: number; description: string; refs: string[]; payday: Nullable<number> }>;
   largest_in: Nullable<{ amount: number; share: number; ref: string }>;
   net_pay: Nullable<number>;
   /** Payslips: pay before deductions. Absent on rows saved before 2026-12-03 (backfilled by migration). */
   gross_pay?: Nullable<number>;
   /** 13th month and bonuses on the payslip, left out of net_pay and gross_pay here (oneTimePay.ts). Absent = none. */
   one_time_pay?: number;
   /**
    * Money in per month after taking out what is plainly not income (notIncomeRows): what stands in for income
    * when there is no payslip and no pay deposit. Null = the read can't be trusted, so no figure at all. Absent
    * on rows saved before 2026-12-12 (those keep monthly_in). SQL: app_private.income_doc_monthly_php.
    */
   income_in?: Nullable<number>;
   /** The money in that was not counted as income, by kind (2026-12-12). */
   not_income?: NotIncome[];
   /** How the wallet is used: a business wallet, money passing through (businessWallet.ts, 2026-12-13). */
   wallet?: Nullable<WalletRead>;
   /** Payslips: how many were added up to the month, and whether they cover one (payslipMonth.ts). */
   /**
    * `ask` = "We have your payslip for …, we still need the one for …" when the list asks for it instead of question p0: the links
    * say it in these words (app_private.payslip_half_words).
    */
   pay_month?: { status: PayMonth['status']; count: number; ask?: string };
   /**
    * Pay papers found among the unused pages of a history send (incomeDocPapers.ts, 2026-12-14). Only on the SAVED row:
    * never on the metrics the score, checks, verdict, risk or AI opinion read, and no SQL limit reads it. Absent when none.
    */
   pay_papers?: PayPaper[];
};

/** Their open request or loan, in USD. */
export type LoanContext = { amount: number; total_repayment: number; due_date: Nullable<string> };

type OpenLoan = { loan_amount: unknown; total_repayment_amount: unknown; due_date?: string | null; loan_status?: string | null; created_at?: string | null; funded_at?: string | null; on_hold_reason?: string | null };
/** A request nobody funded closes after 7 days, as in the app (borrowerCreditUsage.ts) and confirm-loan-payment. */
const REQUEST_OPEN_MS = 7 * 24 * 60 * 60 * 1000;
/** Still a request of theirs: not funded, not turned down ('not_sent'), not past its 7 days. As loadApprovedFacts (loanAccess.ts). */
const stillAsked = (l: OpenLoan, now: number): boolean =>
   l.loan_status === 'Requested' && !l.funded_at && l.on_hold_reason !== 'not_sent' && !(l.created_at && Date.parse(l.created_at) + REQUEST_OPEN_MS <= now);
/**
 * The amount, repayment and due date a paper is judged against: what they were asking for when they sent it (loan form),
 * else their newest unpaid loan. With a request still open (stillAsked), the larger of the two counts, and
 * the request's due date with it; of several open requests, the largest. A repayment is never below its own amount.
 * `loans`: their unpaid loans, newest first. Pure.
 */
export const judgedAsk = (
   sent: { requested_amount?: unknown; requested_repay?: unknown },
   loans: OpenLoan[] | null | undefined,
   now = Date.now()
): { amount: number | null; repay: number | null; due_date: string | null } => {
   const read = (v: unknown) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
   const atLeast = (amount: number | null, repay: number | null) => (amount != null && repay != null ? Math.max(amount, repay) : repay);
   const amount = read(sent.requested_amount);
   const repay = atLeast(amount, read(sent.requested_repay));
   const request = (loans ?? [])
      .filter((l) => stillAsked(l, now))
      .reduce<OpenLoan | null>((top, l) => (top && (read(top.loan_amount) ?? 0) >= (read(l.loan_amount) ?? 0) ? top : l), null);
   const loan = request ?? loans?.[0] ?? null;
   const [loanAmount, loanRepay, due] = [read(loan?.loan_amount), read(loan?.total_repayment_amount), loan?.due_date ?? null];
   if (!request) {
      if (amount != null) return { amount, repay, due_date: null };
      return { amount: loanAmount, repay: atLeast(loanAmount, repay ?? loanRepay), due_date: due };
   }
   const larger = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.max(a, b));
   const judged = larger(amount, loanAmount);
   const requestWins = amount == null || (loanAmount ?? 0) > amount || (loanAmount === amount && (loanRepay ?? 0) > (repay ?? 0));
   return { amount: judged, repay: atLeast(judged, larger(repay, loanRepay)), due_date: requestWins ? due : null };
};

// DeepSeek's JSON mode has no schema, so the prompt carries an example of the exact shape and
// normalizeExtracted() fills anything it leaves out.
const EXAMPLE_JSON = {
   readable: true,
   unreadable_reason: null,
   doc_type: 'gcash_history',
   holder_name: 'Juan Dela Cruz',
   institution: 'GCash',
   currency: 'PHP',
   period_start: '2026-08-01',
   period_end: '2026-10-15',
   opening_balance: 1000,
   closing_balance: 13500,
   payslip: null,
   fields: [{ key: 'account_last4', label: 'Account', value: '1234', page: 1, source_text: '0917 *** 1234' }],
   transactions: [{ date: '2026-08-15', description: 'Received from ACME Trading', amount: 12000, balance: 13000, page: 1, source_text: 'Aug 15 Received from ACME Trading +12,000.00 13,000.00' }],
   visual_anomalies: [],
   money_cut_off: false,
   id_numbers: []
};

const SYSTEM = `You read proof-of-income documents for a small lender in the Philippines, Indonesia and Thailand: GCash, Maya, DANA, OVO or PromptPay/bank-app transaction history (PDF export or app screenshots), bank statements (often bilingual, e.g. Thai + English — read the English labels and the numbers), payslips, remittance receipts, business permits, and proof of the work itself: a rider's or driver's earnings screen (Grab, Lalamove, foodpanda, Angkas, Gojek), an online shop's income or payout screen (Shopee, Lazada, TikTok Shop, Tokopedia), a freelancer's earnings or payout history (Upwork, OnlineJobs, PayPal, Wise, Payoneer), or an SSS contributions record (My.SSS). Several files from one person are usually screenshots of the SAME history: read them as one document, merge the rows, and drop rows that appear twice because screenshots overlap. Payslips are the exception: two payslips (another pay period or pay date) are two separate papers, never one.

Copy what the document says. Never guess or fill in a number that is not printed.
- transactions: every row, oldest first. amount is positive for money in, negative for money out. balance is the running balance printed on that row, or null. date as YYYY-MM-DD.
- PDF text keeps the page layout: each number sits under its column header. When money in and money out are separate columns (Incoming / Outgoing, Credit / Debit, Deposit / Withdrawal, Money in / Money out), decide each row's sign by which column its amount is under, never by the description (a transfer with the holder's own name can go either way). If the document prints total incoming / outgoing, your rows must add up to them; if they don't, re-check the columns.
- A bank statement may also print a separate interest table after the transactions (one line per day: the day's balance, interest earned, tax withheld). Those lines are NOT transactions: leave them out. The interest actually paid is already a row in the transaction list.
- source_text: the exact characters printed for that row or field, so a person can find it. Include the reference number (e.g. "Ref No. 1234 567 890123") when the row shows one. page: 1-based, counting files in the order given (a screenshot is one page).
- fields: other key facts printed (account number last 4 digits only, employer, pay period, permit number, address). Never copy a full account or ID number.
- period_start / period_end: the statement or pay period as printed, or the first and last transaction dates, YYYY-MM-DD.
- visual_anomalies: only things you can actually see that suggest editing: mixed fonts or sizes within one column, misaligned digits, numbers pasted over a different background, blurred amounts next to sharp text, a layout that does not match the institution's real format. Empty if none. Never put arithmetic or order here: a running balance that does not follow, balances that repeat (a charge and its reversal), rows listed newest first or out of date order. Code checks the balances itself. A screenshot that is cut off, cropped, or partly covered by a button or pop-up is not editing either.
- money_cut_off: an extra mark, only for a GCash, Maya or bank transaction history. True when its amount, debit, credit or balance columns are cut off, cropped, hidden or only partly showing (for example the page ends right after the reference number, or only a digit or two of each amount shows at the edge), so how much each row was can't be read. Then still list every row with its date and description, and set amount null: never take the digit or two left at the cut edge as the amount. False when the amounts show: a page that is only one part of a longer list, a last screen with a few rows, a first or last row cut by the top or bottom of the screen, or an app that prints no balance is normal. Always false for any other paper (payslip, bill, receipt, ID). This mark changes nothing else: decide readable the way you would without it.
- Before you call a total wrong, do the math the way payroll does. Rows like Late, Tardiness, Undertime, Absence, Cash advance or Loan are SUBTRACTED from pay even when the template lists them under Earnings without a minus sign (e.g. Basic 6,600 + Overtime 546.56 − Late 426.65 + COLA 500 = 7,219.91, printed as 7,220). Totals rounded to the whole peso are fine. Only report a total that is off by more than 1 after trying that.
- A payslip from a small branch often shows a franchise brand's logo (Generika, Mercury Drug, 7-Eleven, Jollibee…) next to the owner's own company name (e.g. "ALIOA DRUGSTORE OPC"): that is one employer, not a mismatch. Put the company name in employer and mention the brand in institution.
- If you cannot read it (blank, not a financial document, password-protected, too blurry), set readable false, say why in unreadable_reason, and leave the lists empty.
- Not proof of income: set readable false, doc_type other, and start unreadable_reason with what it is (e.g. "GCrypto home screen, ₱0 balance, no history"). This covers: an app's home or wallet screen that shows only a balance, buttons or ads and no list of money received (GCash/Maya home, GCrypto, GSave, a crypto or stock app); a loan app or lending screen; a receipt or bill for something they paid or bought; a single "Sent" transfer; an ID, selfie, job photo or chat screenshot; an error page, a loading or "something went wrong" screen, a Moodeng (moodeng.app) screen or a step of cashing out a loan (a wallet's receive address or QR code, a USDC/crypto send or cash-out screen). A GCash or Maya transaction list counts as history even if most rows are money out.
- doc_type is one of: gcash_history, maya_history, bank_statement, payslip, remittance, business_permit, gig_earnings (rider/driver app earnings), seller_payout (online shop income), freelance_earnings (freelance platform or PayPal/Wise/Payoneer payouts), sss_contributions, other. Use other only when it is none of these.
- gig_earnings, seller_payout, freelance_earnings: each day, week or payout shown is one transaction with a positive amount (what they earned or were paid), dated at the end of that day or week; balance is null. institution is the app.
- sss_contributions: put the employer and each month's contribution in fields, leave transactions empty (a contribution is not money in), and set period_start / period_end to the first and last month shown.
- payslip is null unless it is a payslip, else {"employer", "gross_pay", "total_deductions", "net_pay", "deduction_sections", "pay_date", "paid_to", "one_time_pay"}. deduction_sections lists EVERY block of money taken out, each with its printed subtotal: [{"label": "Government Deductions", "amount": 1800}, {"label": "Other Deductions", "amount": 1000}, {"label": "Loan Deductions", "amount": 0}]. Many payslips have two or three such blocks side by side or one under another (government contributions, other deductions, loans or amortization, tax): read them all. total_deductions is ALL money taken out (the sum of every block), not the first subtotal you see. Then check: gross_pay − total_deductions = net_pay; if not, look again for a block you missed. If it still does not fit, copy the numbers as printed: never change one, or work one out, to make the sum fit. When there are several payslips, "payslip" is ONE of them, the newest: gross_pay, total_deductions, net_pay and every deduction all come from that one paper, never added up or mixed with another payslip's. pay_date: the pay date, payout date or date credited printed on the payslip, as YYYY-MM-DD; null when none is printed (never the period end unless it is printed as the pay date). paid_to: the name of the bank or e-wallet the pay goes into when the payslip prints it (e.g. "BDO", "GCash"), the name only, never an account number; null when not printed. one_time_pay: the pay lines on that payslip that do not come every payday: 13th or 14th month pay, a year-end, mid-year, Christmas or anniversary bonus, a cash gift, unused leave paid out in cash, signing or loyalty pay: [{"label": "13th Month Pay", "amount": 12000}], each copied as printed, with the amount of this pay period only (never a year-to-date, accrued or balance column). They stay inside gross_pay and net_pay: never take them out yourself. [] when there is none. Basic pay, overtime, night differential, holiday pay, allowances, commission, incentives and attendance or performance bonuses are normal pay: leave those out.
- id_numbers: only on a payslip or SSS record, the worker's government ID numbers exactly as printed, as [{"type": "sss" | "philhealth" | "pagibig" | "tin", "value": "05-1234567-8"}]. (They are only used to check one person isn't on several accounts and are never shown or stored; the "never copy a full ID number" rule is for fields.) Empty for other documents.

Reply with ONLY a json object in exactly this shape (values here are just an example):
${JSON.stringify(EXAMPLE_JSON)}`;

const round2 = (n: number) => Math.round(n * 100) / 100;
const monthKey = (date: string) => (/^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : null);
const dayOf = (date: string) => (/^\d{4}-\d{2}-\d{2}/.test(date) ? Number(date.slice(8, 10)) : null);
const median = (xs: number[]) => {
   if (!xs.length) return null;
   const s = [...xs].sort((a, b) => a - b);
   return s[Math.floor(s.length / 2)];
};

/** The shortest part of a month a document's money is spread over when made monthly (half a month). */
export const MIN_MONTH_SHARE = 0.5;

// When a regular deposit stands in for income (2026-12-01). A 29-day GCash history can
// touch two calendar months, so a small transfer seen twice was "regular" and became a store owner's
// income, against many times more coming in. Pay has to show up ~a month apart (25+ days: Jan 31 →
// Feb 28, or a Friday payday moving a few days) AND be a real part of the money in, unless it says salary/payroll.
const PAY_MIN_SPAN_DAYS = 25;
const PAY_MIN_SHARE_OF_IN = 0.25;
// A deposit that says payroll/salary needs a smaller share, but still a real one (2026-12-03): a small transfer
// read as "payroll" on a statement with far more coming in (most of it on their paydays) became the whole income and put
// a good earner on tier 1. Under a tenth of the money in, a payroll line is not the income: money in counts instead.
const PAYROLL_MIN_SHARE_OF_IN = 0.1;
// Pay lands at most about weekly; dozens of similar store sales in a month are sales, not a salary.
const PAY_MAX_PER_MONTH = 5;
const PAYROLL_WORD = /\b(payroll|salary|sahod|gaji)\b/i;
const isPayroll = (text: string) => PAYROLL_WORD.test(text) || isJapanesePay(text);
/** A money-in line that itself says payroll or salary, and is not a salary loan or advance. Pure. */
export const saysPay = (text: string): boolean => isPayroll(text) && !LOAN_IN.test(text) && !/\badvance\b/i.test(text);

// ---- Money in that is not income (George 2026-12-12: turnover is not income) ----------------------
// With no payslip and no pay deposit, ALL money in stood in for income: a wallet that a lot of money passed through in
// four weeks (most of it sent on to a bank the same day) read as all income, and the opinion called a
// loan a tiny share of it. Only what can be told from the rows is taken out; the rest stays, and is
// named "money in, no pay pattern" for the team and the opinion (incomeBasis).
export const NO_INCOME_LEFT = 'no_income_left';
export type NotIncome = { kind: 'own_account' | 'loan' | 'reversal' | 'in_and_out' | 'back_and_forth'; total: number; refs: string[] };
const ACCOUNT_ENDING = /(?:from|to)\s+(.{2,60}?)\s+(?:with\s+)?account ending in\s+(\d{3,6})/i;
const accountKey = (description: string) => {
   const m = description.match(ACCOUNT_ENDING);
   if (m) return `${m[1].toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}|${m[2]}`;
   return description.match(OWN_POCKET)?.[1].toLowerCase() ?? null;
};
/** Under this an equal amount in and out on the same day is everyday spending, not money passing through. */
const IN_AND_OUT_MIN = 1000;
/**
 * The money-in rows that are not income, by kind: a reversal or refund; a loan paid out to them; money that
 * went round with an account of their own (the same bank account or savings pocket both sends money here and
 * receives it from here: only what came BACK is taken out, so a salary moved over from their bank still
 * counts, 2026-12-03); and money that left again for the same amount (give or take a fee) the same or the
 * next day; and money that went back and forth with the same wallet number (2026-12-13: most of a busy month
 * came from GCash numbers the holder also sent money to — per number, only what was not sent back stays).
 * No peso of a row is taken out twice. Pure.
 */
export const notIncomeRows = (tx: ExtractedTransaction[]): NotIncome[] => {
   // Per own account: how much this statement sent there, still to be set against what came from it.
   const sentTo = new Map<string, number>();
   // Per wallet number: the same, for "Transfer from 09… to 09…" rows.
   const sentToNumber = new Map<string, number>();
   for (const t of tx) {
      if (!(t.amount < 0)) continue;
      const key = accountKey(t.description);
      if (key) sentTo.set(key, (sentTo.get(key) ?? 0) - t.amount);
      const number = key ? null : walletParty(t);
      if (number) sentToNumber.set(number, (sentToNumber.get(number) ?? 0) - t.amount);
   }
   // Money in from each own account / wallet number: a payment out to one that also pays in is set against ITS
   // money in above, so it can't also be the "out again" half of someone else's deposit (one payment out, one use).
   const paysIn = new Set<string>();
   for (const t of tx) {
      if (!(t.amount > 0)) continue;
      const key = accountKey(t.description) ?? walletParty(t);
      if (key) paysIn.add(key);
   }
   const debits = tx
      .map((t, i) => ({ i, amount: -t.amount, day: Date.parse(t.date.slice(0, 10)), key: t.amount < 0 ? (accountKey(t.description) ?? walletParty(t)) : null }))
      .filter((d) => d.amount > 0 && Number.isFinite(d.day) && !(d.key && paysIn.has(d.key)));
   const used = new Set<number>();
   const loans = loansIn(tx);
   const out = new Map<NotIncome['kind'], NotIncome>();
   const add = (kind: NotIncome['kind'], amount: number, ref: string) => {
      const row = out.get(kind) ?? { kind, total: 0, refs: [] };
      row.total = round2(row.total + amount);
      row.refs.push(ref);
      out.set(kind, row);
   };
   tx.forEach((t, i) => {
      if (!(t.amount > 0)) return;
      const ref = `T${i + 1}`;
      if (cameBack(t)) return add('reversal', t.amount, ref);
      if (loans.has(t)) return add('loan', t.amount, ref);
      const key = accountKey(t.description);
      let back = key ? Math.min(t.amount, sentTo.get(key) ?? 0) : 0;
      if (key && back > 0) {
         sentTo.set(key, (sentTo.get(key) as number) - back);
         add('own_account', back, ref);
         if (back >= t.amount) return;
      }
      const number = key ? null : walletParty(t);
      const round = number ? Math.min(t.amount, sentToNumber.get(number) ?? 0) : 0;
      if (number && round > 0) {
         sentToNumber.set(number, (sentToNumber.get(number) as number) - round);
         add('back_and_forth', round, ref);
         back += round;
         if (back >= t.amount) return;
      }
      // A deposit that says payroll/salary is pay even when it is cashed out the same day.
      if (t.amount < IN_AND_OUT_MIN || isPayroll(t.description)) return;
      const day = Date.parse(t.date.slice(0, 10));
      const slack = Math.max(30, t.amount * 0.005);
      const pair = debits.find((d) => !used.has(d.i) && d.day >= day && d.day - day <= 86_400_000 && d.amount >= t.amount - 1 && d.amount <= t.amount + slack);
      if (pair) {
         used.add(pair.i);
         // Only the part not already taken out above (no peso twice).
         add('in_and_out', round2(t.amount - back), ref);
      }
   });
   return [...out.values()];
};
/**
 * The rows that can never be pay: a loan paid out to them, or their own payment coming back (2026-12-27: the same loan
 * taken twice, a month apart, was "Not counted as income" and "Looks like pay" on one paper). Same two kinds as
 * payRoute.moneyIn. The other kinds stay in: pay cashed out the same day is still pay (tried on saved papers), and money
 * from their own account or a number they also pay is often only partly taken out. Pure.
 */
const NEVER_PAY: ReadonlySet<NotIncome['kind']> = new Set(['loan', 'reversal']);
export const neverPayRefs = (notIncome: readonly NotIncome[]): Set<string> =>
   new Set(notIncome.filter((x) => NEVER_PAY.has(x.kind)).flatMap((x) => x.refs));
/** The rows that are a loan paid out to them. Give it every row there is: some loans show only by the payment back to the lender. Pure. */
export const loanRows = (tx: ExtractedTransaction[]): Set<ExtractedTransaction> => {
   const refs = new Set(notIncomeRows(tx).filter((x) => x.kind === 'loan').flatMap((x) => x.refs));
   return new Set(tx.filter((_, i) => refs.has(`T${i + 1}`)));
};
/** The part of a month's money in (`monthlyIn`, else the metrics' own) that is loans paid out to them (0 = none). Pure. */
export const loansMonthly = (metrics: Pick<Metrics, 'monthly_in' | 'total_in' | 'not_income'>, monthlyIn: number = metrics.monthly_in): number => {
   const loans = (metrics.not_income ?? []).filter((x) => x.kind === 'loan').reduce((s, x) => s + x.total, 0);
   return metrics.total_in > 0 ? round2(monthlyIn * Math.min(1, loans / metrics.total_in)) : 0;
};
const NOT_INCOME_LABEL: Record<NotIncome['kind'], string> = {
   own_account: 'went round with their own accounts',
   loan: 'loans paid out to them',
   reversal: 'reversals and refunds',
   in_and_out: 'in and out again for the same amount within a day',
   back_and_forth: 'went back and forth with the same wallet numbers'
};
/** What the monthly income figure stands on, in words (for the team card and the opinion). Pure. */
export const incomeBasis = (doc: Pick<Extracted, 'payslip'>, metrics: Metrics): string => {
   if (doc.payslip?.net_pay) return 'a payslip';
   if (metrics.pay) return 'a deposit that looks like pay';
   if (metrics.pay === undefined && metrics.regular_deposits.length) return 'a repeating deposit';
   if (!metrics.transaction_count) return 'nothing on this document';
   if (metrics.income_in === null) return 'nothing: the read cannot be trusted';
   return 'money in with NO pay pattern: this is turnover and may be money passing through, not what they earn';
};

// Pay that says payroll but is not the same amount every time (2026-12-28): half a month with days off next to a full one was
// "no regular pay". Amounts within 10% are how pay WITHOUT a name is found; a line that says payroll needs the dates only.
const PAYROLL_TOO_SOON_DAYS = 10;
const PAYROLL_HALF_MONTH_DAYS = 20;
const PAYROLL_MAX_GAP_DAYS = 45;
const payrollRows = (credits: ReadonlyArray<ExtractedTransaction & { ref: string }>, monthlyIn: number): NonNullable<Metrics['pay']> | null => {
   const at = (t: ExtractedTransaction) => Date.parse(t.date.slice(0, 10)) / 86_400_000;
   const rows = credits.filter((t) => t.amount >= 100 && saysPay(t.description) && Number.isFinite(at(t))).sort((a, b) => at(a) - at(b));
   // Paid twice a month or once: a payroll line days after the last one is the 13th month, a bonus or a correction. Paid
   // every week has such gaps all the time, and stays with the rule above.
   const paydays: typeof rows = [];
   for (const t of rows) if (!paydays.length || at(t) - at(paydays[paydays.length - 1]) >= PAYROLL_TOO_SOON_DAYS) paydays.push(t);
   if (paydays.length < 2 || rows.length - paydays.length > 1) return null;
   const gaps = paydays.slice(1).map((t, i) => at(t) - at(paydays[i]));
   const amounts = paydays.map((t) => t.amount);
   if (Math.max(...gaps) > PAYROLL_MAX_GAP_DAYS || Math.max(...amounts) > 2 * Math.min(...amounts)) return null;
   const amount = round2(amounts.reduce((s, a) => s + a, 0) / amounts.length);
   // Never more than all the money that came in.
   const monthly = Math.min(monthlyIn, round2(median(gaps)! <= PAYROLL_HALF_MONTH_DAYS ? amount * 2 : amount));
   if (monthly < monthlyIn * PAYROLL_MIN_SHARE_OF_IN) return null;
   return { monthly, amount, description: paydays[0].description, refs: paydays.map((t) => t.ref), payday: median(paydays.map((t) => dayOf(t.date)).filter((d): d is number => !!d)) };
};

/** Money in/out, balances and regular deposits (with their usual day of the month), from the rows. Pure. */
export const computeMetrics = (doc: Extracted): Metrics => {
   const tx = doc.transactions;
   const months = new Set(tx.map((t) => monthKey(t.date)).filter(Boolean));
   const spanMonths = (() => {
      if (doc.period_start && doc.period_end) {
         // Inclusive: Nov 1–15 is 15 days (exclusive read ~8% high and could cross a ladder line). One date
         // only (start == end, e.g. a payslip's pay date) is no period at all: fall through to one month.
         const span = (Date.parse(doc.period_end) - Date.parse(doc.period_start)) / 86_400_000;
         if (Number.isFinite(span) && span > 0) return Math.max(0.25, (span + 1) / 30.4);
      }
      return Math.max(1, months.size);
   })();
   const credits = tx.map((t, i) => ({ ...t, ref: `T${i + 1}` })).filter((t) => t.amount > 0);
   const totalIn = credits.reduce((s, t) => s + t.amount, 0);
   const totalOut = tx.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0);
   const balances = tx.map((t) => t.balance).filter((b): b is number => typeof b === 'number');
   const notIncome = notIncomeRows(tx);
   const neverPay = neverPayRefs(notIncome);

   // Regular deposits: credits within 10% of each other landing in 2+ different months. Never a loan or a payment back.
   const groups: Array<{ amount: number; months: Set<string>; description: string; refs: string[]; days: number[]; times: number[] }> = [];
   for (const c of credits) {
      const m = monthKey(c.date);
      if (!m || c.amount < 100 || neverPay.has(c.ref)) continue;
      const day = dayOf(c.date);
      const time = Date.parse(c.date.slice(0, 10));
      const g = groups.find((x) => Math.abs(x.amount - c.amount) <= x.amount * 0.1);
      if (g) {
         g.months.add(m);
         g.refs.push(c.ref);
         if (day) g.days.push(day);
         if (Number.isFinite(time)) g.times.push(time);
      } else groups.push({ amount: c.amount, months: new Set([m]), description: c.description, refs: [c.ref], days: day ? [day] : [], times: Number.isFinite(time) ? [time] : [] });
   }
   const regular = groups
      .filter((g) => g.months.size >= 2)
      .map((g) => ({ amount: round2(g.amount), months: g.months.size, description: g.description, refs: g.refs, payday: median(g.days) }))
      .sort((a, b) => b.amount * b.months - a.amount * a.months)
      .slice(0, 5);

   // Pay: from the rows' own dates (period dates can be missing, and then a 29-day history counts as 2 months).
   const monthlyIn = round2(totalIn / Math.max(MIN_MONTH_SHARE, spanMonths));
   const pay =
      groups
         .filter((g) => g.months.size >= 2 && g.refs.length / g.months.size <= PAY_MAX_PER_MONTH)
         .map((g) => ({
            monthly: round2((g.amount * g.refs.length) / g.months.size),
            amount: round2(g.amount),
            description: g.description,
            refs: g.refs,
            payday: median(g.days),
            spanDays: g.times.length ? (Math.max(...g.times) - Math.min(...g.times)) / 86_400_000 : 0
         }))
         .filter((g) => g.spanDays >= PAY_MIN_SPAN_DAYS && g.monthly >= monthlyIn * (isPayroll(g.description) ? PAYROLL_MIN_SHARE_OF_IN : PAY_MIN_SHARE_OF_IN))
         .sort((a, b) => b.monthly - a.monthly)
         .map(({ spanDays: _span, ...g }) => g)[0] ?? null;

   const payroll = pay ? null : payrollRows(credits.filter((c) => !neverPay.has(c.ref)), monthlyIn);

   // A month of pay, so without the 13th month and one-time bonuses. The payslip itself keeps its printed numbers.
   const slip = doc.payslip ? normalPay(doc.payslip) : null;
   const largest = credits.reduce<(typeof credits)[number] | null>((best, t) => (!best || t.amount > best.amount ? t : best), null);
   const incomeIn = round2(Math.max(0, totalIn - notIncome.reduce((s, x) => s + x.total, 0)) / Math.max(MIN_MONTH_SHARE, spanMonths));

   return {
      months_covered: round2(spanMonths),
      transaction_count: tx.length,
      total_in: round2(totalIn),
      total_out: round2(totalOut),
      // Per month: a shorter document is scaled up to a month, but never more than 2x (two weeks):
      // a 2-week remittance of ₱15k was read as ₱15k/month against a ₱20k salary and declined
      // (2026-11-30); a few days of deposits must not be blown up into a big monthly income either.
      monthly_in: monthlyIn,
      income_in: incomeIn,
      not_income: notIncome,
      wallet: walletRead(tx, !!(pay ?? payroll)),
      monthly_out: round2(totalOut / Math.max(MIN_MONTH_SHARE, spanMonths)),
      average_balance: balances.length ? round2(balances.reduce((s, b) => s + b, 0) / balances.length) : null,
      lowest_balance: balances.length ? Math.min(...balances) : null,
      regular_deposits: regular,
      pay: pay ?? payroll,
      largest_in: largest && totalIn > 0 ? { amount: largest.amount, share: round2(largest.amount / totalIn), ref: largest.ref } : null,
      net_pay: slip?.net ?? null,
      gross_pay: slip?.gross ?? null,
      ...(slip?.one_time ? { one_time_pay: slip.one_time } : {})
   };
};

/**
 * What the name on a paper says next to their ID (nameLevel.ts): somebody else's (red), a letter or two away, or two reads
 * that do not agree (orange: a person looks, nobody is asked), or put right by the second read (secondName.ts). Pure.
 */
export const nameFlags = (doc: { doc_type?: string | null; holder_name?: string | null; name_read?: NameRead }, kycName: string | null | undefined): Flag[] => {
   const read = doc.name_read;
   if (read?.says === 'theirs') {
      return [{ code: 'name_read_again', severity: 'info', detail: `First read as “${read.first}”. Read again: it says “${read.second}”, their own name.` }];
   }
   const level = nameLevel(doc.holder_name, kycName);
   if (doc.doc_type === 'business_permit' ? level === 'close' || level === 'different' : level === 'different' && read?.says !== 'unsure') {
      return [nameMismatchFlag(doc.doc_type, doc.holder_name, kycName)];
   }
   if (level !== 'close' && level !== 'different') return [];
   const again = read?.second && read.second !== doc.holder_name ? ` A second read says “${read.second}”.` : read ? ' A second read did not settle it.' : '';
   return [{ code: 'name_unsure', severity: 'orange', detail: `The name on it reads “${doc.holder_name}”, their ID says “${kycName}”.${again} Look at the paper.` }];
};
/**
 * A business permit is in the BUSINESS's name ("Sample Lifestyle Corporation"), which can never match
 * a person's ID, so "someone else's document" (red, score capped at 30) was wrong by construction (2026-12-12).
 * What it really leaves open is whether the business is theirs: the team's question, not a fake sign.
 */
export const BUSINESS_NAME_FLAG = 'business_name_only';
export const nameMismatchFlag = (
   docType: string | null | undefined,
   holder: string | null | undefined,
   kycName: string | null | undefined,
   after = ''
): Flag =>
   docType === 'business_permit'
      ? {
           code: BUSINESS_NAME_FLAG,
           severity: 'orange',
           detail: `The permit is in the business's name “${holder}”. Nothing on it shows that ${kycName} owns it or works there${after}.`
        }
      : after
        ? {
             code: 'name_mismatch_after_id',
             severity: 'red',
             detail: `Name on document “${holder}” doesn't match their ID name “${kycName}”${after}.`
          }
        : { code: 'name_mismatch', severity: 'red', detail: `Name on document "${holder}" doesn't match the ID name "${kycName}".` };

/** The last 10 digits of a phone number ("+63 927…", "0927…" and "927…" are one number), or null. */
export const phoneKey = (phone: string | null | undefined) => {
   const digits = String(phone ?? '').replace(/\D/g, '');
   return digits.length >= 10 ? digits.slice(-10) : null;
};
/**
 * The mobile number a GCash / Maya history belongs to: the one number that is in (nearly) every
 * "Transfer from 09… to 09…" row, on one side or the other. Null when there are too few such rows to tell. Pure.
 */
export const statementNumber = (tx: Array<{ description: string }>): string | null => {
   const counts = new Map<string, number>();
   let rows = 0;
   for (const t of tx) {
      const m = t.description.match(/Transfer from\s+(\+?\d[\d ]{9,13})\s+to\s+(\+?\d[\d ]{9,13})/i);
      if (!m) continue;
      const a = phoneKey(m[1]);
      const b = phoneKey(m[2]);
      if (!a || !b) continue;
      rows++;
      for (const k of new Set([a, b])) counts.set(k, (counts.get(k) ?? 0) + 1);
   }
   if (rows < 3) return null;
   const [best, n] = [...counts.entries()].sort((x, y) => y[1] - x[1])[0];
   return n >= rows * 0.9 ? best : null;
};

export { namesMatch };
const sameFileFlag = (others: number): Flag => ({
   code: 'same_file_other_account',
   severity: 'red',
   detail: `The exact same file was sent by ${others} other account(s).`
});

export type PdfInfo = { encrypted: boolean; producer: string | null; creator: string | null; created: string | null; modified: string | null };

/** Best-effort read of the PDF info dictionary (plain-text trailer only; compressed ones read as null). */
export const readPdfInfo = (bytes: Uint8Array): PdfInfo => {
   const text = new TextDecoder('latin1').decode(bytes);
   const pick = (key: string) => text.match(new RegExp(`/${key}\\s*\\(([^)]{0,200})\\)`))?.[1]?.trim() ?? null;
   return {
      encrypted: /\/Encrypt\s/.test(text),
      producer: pick('Producer'),
      creator: pick('Creator'),
      created: pick('CreationDate'),
      modified: pick('ModDate')
   };
};

const EDITOR_RE = /photoshop|canva|illustrator|gimp|ilovepdf|smallpdf|sejda|pdfescape|pdf-?xchange|foxit phantom|word|wps|libreoffice|google docs|inkscape|affinity|pixelmator|picsart/i;

export type FileFacts = { name: string; image: ImageInfo | null; markers: ReturnType<typeof fileMarkers> };

// ---- Steps (credit ladder) --------------------------------------------------------------------
// The more someone asks for, the more we need. Same rules as src/lib/incomeDocSteps.ts (the loan
// form); the list lives in telegram_bot_settings.income_doc_tiers.
export type IncomeDocStep = {
   min: number;
   months: number;
   fresh: boolean;
   autoApprove: boolean;
   maxShare: number | null;
   balance: boolean;
   liveCall: boolean;
};

export const parseSteps = (raw: unknown): IncomeDocStep[] =>
   (Array.isArray(raw) ? raw : [])
      .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && Number((x as Record<string, unknown>).min) > 0)
      .map((x) => ({
         min: Number(x.min),
         months: Number(x.months) || 0,
         fresh: x.fresh === true,
         autoApprove: x.autoApprove === true,
         maxShare: typeof x.maxShare === 'number' ? x.maxShare : null,
         balance: x.balance === true,
         liveCall: x.liveCall === true
      }))
      .sort((a, b) => a.min - b.min);

/**
 * Above the auto-approve steps: approve without the team only when the AI is confident. Off unless
 * telegram_bot_settings.income_doc_ai_auto is set, e.g. {"maxUsd":60,"minScore":80}. Every check must
 * pass (looks_good), every AI opinion must say lend (at least 2 of them), the score must reach minScore and
 * the amount asked must be known and at most maxUsd. The score is NOT calibrated yet: keep this strict.
 */
export type AiAutoRule = { maxUsd: number; minScore: number };
export const parseAiAutoRule = (raw: string | null | undefined): AiAutoRule | null => {
   try {
      const x = JSON.parse(String(raw ?? '')) as Record<string, unknown>;
      const maxUsd = Number(x?.maxUsd);
      const minScore = Number(x?.minScore);
      return maxUsd > 0 && minScore > 0 && minScore <= 100 ? { maxUsd, minScore } : null;
   } catch {
      return null;
   }
};
export const aiAutoApproves = (
   rule: AiAutoRule | null,
   o: { verdict: Verdict; votes: string[] | null; score: number; askedAmount: number | null }
): boolean =>
   !!rule &&
   o.verdict === 'looks_good' &&
   !!o.votes &&
   o.votes.length >= 2 &&
   o.votes.every((v) => v === 'lend') &&
   o.score >= rule.minScore &&
   o.askedAmount != null &&
   Number.isFinite(o.askedAmount) &&
   o.askedAmount <= rule.maxUsd;

/**
 * George 2026-12-03: the AI's combined direction LEAN LEND or LEND approves the document by itself, at any
 * amount, on the first read and again after their answers. Never on fraud signs (risk red) or a resend ask.
 * Switch: telegram_bot_settings.income_doc_auto_lean_lend ('off' turns it off; missing = on).
 */
export const LEAN_LEND_SWITCH = 'income_doc_auto_lean_lend';
export const leanLendAutoApproves = (
   switchValue: string | null | undefined,
   o: { direction: AiDirection['direction'] | null | undefined; risk: 'green' | 'orange' | 'red'; verdict: Verdict | null | undefined }
): boolean =>
   String(switchValue ?? '').trim().toLowerCase() !== 'off' &&
   (o.direction === 'LEND' || o.direction === 'LEAN LEND') &&
   o.risk !== 'red' &&
   o.verdict !== 'resend';

export const stepFor = (amount: number | null, steps: IncomeDocStep[]) =>
   amount != null && Number.isFinite(amount) ? ([...steps].reverse().find((x) => amount >= x.min) ?? null) : null;

export type CheckContext = {
   /** The step for the amount they’re asking (null: no amount known or below the lowest step — a short history is only a note). */
   step?: IncomeDocStep | null;
   pdfs: PdfInfo[];
   /** Per file: image size and hidden tags (fileForensics.ts). */
   files?: FileFacts[];
   /** Other accounts' documents sharing this history's rows: share of our rows they also have. */
   rowMatches?: Array<{ user_id: string; share: number }>;
   duplicateOf: Array<{ user_id: string }>;
   /** How many other accounts sent a document with one of the same government ID numbers (id_hashes). */
   idMatches?: number;
   /** Their own other recent sends (a payslip checks their histories, a history checks their payslips). */
   otherDocs?: Array<Pick<Extracted, 'doc_type' | 'institution' | 'currency' | 'period_start' | 'period_end' | 'payslip' | 'transactions'>>;
   kycName: string | null;
   statedMonthlyIncome: number | null;
   loan: LoanContext | null;
   now?: number;
   /** Every file is a photo or screenshot (no PDF text): the rows are the reader's reading, digit by digit. */
   photoRead?: boolean;
   /** The phone numbers on their account (WhatsApp, Viber), to tie a GCash history with no name on it to them. */
   phones?: Array<string | null | undefined>;
};

/**
 * What the document shows coming in per month, in its own currency: net pay, else the regular deposit that
 * looks like pay (metrics.pay), else money in less what is plainly not income (metrics.income_in). Rows saved before `pay` existed keep the old rule (the
 * first regular deposit). Pure.
 */
export const monthlyIncome = (metrics: Metrics) => {
   if (metrics.net_pay != null) return metrics.net_pay;
   if (metrics.pay === undefined) return metrics.regular_deposits[0]?.amount || metrics.monthly_in;
   // No pay deposit: money in, less what is plainly not income (rows saved before 2026-12-12: all money in).
   return metrics.pay?.monthly || (metrics.income_in !== undefined ? (metrics.income_in ?? 0) : metrics.monthly_in);
};

/** A payslip's take-home pay without the 13th month and one-time bonuses; null = no payslip, or nothing else on it. Pure. */
const slipPay = (doc: Pick<Extracted, 'payslip'>): number | null => (doc.payslip ? normalPay(doc.payslip).net : null);

/**
 * Regular pay is shown: a payslip's net pay, or the deposit that looks like pay (metrics.pay: about a month
 * apart, a real share of the money in). Until 2026-12-12 ANY amount seen in two calendar months counted
 * (regular_deposits), so small top-ups from the borrower's own bank made a seller's statement read
 * "Regular income ✅" and earned the 20 points. Rows saved before `pay` existed keep the old rule. Pure.
 */
export const hasRegularPay = (doc: Pick<Extracted, 'payslip'>, metrics: Metrics) =>
   !!slipPay(doc) || (metrics.pay === undefined ? metrics.regular_deposits.length > 0 : !!metrics.pay);

/** monthlyIncome in USD. */
export const monthlyIncomeUsd = (doc: Extracted, metrics: Metrics) => {
   const rate = PER_USD[(doc.currency ?? 'PHP').toUpperCase()];
   if (!rate) return null;
   const monthly = monthlyIncome(metrics);
   return monthly > 0 ? round2(monthly / rate) : null;
};

// ---- Leftover pay + job stability (George 2026-11-30) ---------------------------------------------
// A public school teacher's payslip can be mostly deductions (salary loans), with a small net pay. The
// opinion only saw the net pay, read the gap to what they said as a lie and leaned decline. What
// they repay us from is the leftover (net pay, plus any side income they told us about); the deductions
// are debts already paid before payday: a reason for a small loan, not for a no. How stable the job is
// comes from what the document proves (employer, government pay items), never the job they typed.

export type JobStability = { kind: 'government' | 'regular_payroll' | 'other'; why: string };

const GOV_EMPLOYER =
   /\b(department of|dept\.? of|dep\.? ?ed|city government|city of|municipal(ity)?|provincial government|province of|barangay|bureau of|armed forces|philippine (national police|army|navy|air force|coast guard)|lgu|state (university|college)|national high school|elementary school|integrated school|pemerintah|kementerian|dinas)\b/i;
// Pay items only government payslips carry (private payslips show SSS, not GSIS; PERA is a government allowance).
const GOV_PAY_ITEM = /\b(p\.?\s?e\.?\s?r\.?\s?a\.?|gsis|salary grade|plantilla)(?![a-z])|\bgrade\W{0,3}\d{1,2}\W{1,3}step\b/i;
/** How stable their pay looks, from the document alone. Never a minus: informal work is normal here. Pure. */
export const jobStability = (doc: Extracted, metrics: Metrics): JobStability => {
   const employer = doc.payslip?.employer ?? (doc.doc_type === 'payslip' ? doc.institution : null);
   const fieldText = (doc.fields ?? []).map((f) => `${f.label} ${f.value} ${f.source_text}`).join(' \n');
   if (doc.doc_type === 'payslip' && employer && GOV_EMPLOYER.test(employer)) return { kind: 'government', why: `government payroll (${employer})` };
   if (doc.doc_type === 'payslip' && GOV_PAY_ITEM.test(fieldText)) return { kind: 'government', why: `government pay items on the payslip${employer ? ` (${employer})` : ''}` };
   if (doc.doc_type === 'payslip' && employer && (doc.payslip?.gross_pay ?? 0) > 0) return { kind: 'regular_payroll', why: `payslip from ${employer}` };
   const salary = metrics.regular_deposits.find((r) => r.months >= 2 && isPayroll(r.description));
   if (salary) return { kind: 'regular_payroll', why: `salary deposit every month ("${salary.description}")` };
   return { kind: 'other', why: 'no payroll shown' };
};

// "Says more than the payslip's net pay" fired on half of all sends and had nothing to do with who the team
// approved (2026-11-30 review): mostly gross vs net, side income, or a short period. An amount gap is
// measured by income_below_stated (against gross too); the AI's story flag stays orange only when
// something besides the amount doesn't fit (names, job, employer, photo).
const AMOUNT_WORDS = /(income|salary|sahod|pay|earn|net|gross|monthly|\/month|a month|per month|₱|php|\bk\b|\d)/i;
const STORY_WORDS = /(name|\bid\b|photo|selfie|video|age|kid|child|employer|company|job|work|business|store|shop|teacher|nurse|student|address|account|gcash|bank|different person)/i;
/** Orange when a mismatch is about more than the amount; info when every one is only about how much. Pure. */
export const storyMismatchSeverity = (mismatches: string[]): Flag['severity'] =>
   mismatches.length && mismatches.every((m) => AMOUNT_WORDS.test(m) && !STORY_WORDS.test(m)) ? 'info' : 'orange';

// What a first loan looks like when nothing has been asked yet (pre-screening, Messenger photos).
export const FIRST_LOAN_USD = { amount: 20, repay: 22 };

/**
 * The payslip's money picture for the team and the opinion: gross, deductions and their share, the
 * leftover (net pay) in USD, how much of the leftover the repayment takes, and how stable the job is.
 * Pure.
 */
export const payPicture = (doc: Extracted, metrics: Metrics, loan: Pick<LoanContext, 'total_repayment'> | null) => {
   const p = doc.payslip;
   const normal = p ? normalPay(p) : null;
   const gross = normal?.gross && normal.gross > 0 ? normal.gross : null;
   const deductions = p?.total_deductions != null && p.total_deductions >= 0 ? p.total_deductions : null;
   const leftoverUsd = monthlyIncomeUsd(doc, metrics);
   const repay = loan?.total_repayment ?? FIRST_LOAN_USD.repay;
   return {
      employer: p?.employer ?? null,
      position: (doc.fields ?? []).find((f) => /position|designation|job title|rank/i.test(`${f.key} ${f.label}`))?.value ?? null,
      gross_pay: gross,
      deductions,
      deduction_share: gross && deductions != null ? Math.round((deductions / gross) * 100) / 100 : null,
      leftover_monthly: normal?.net ?? null,
      // Said to the opinion, so that it does not take the bonus for a second, higher pay.
      ...(normal?.one_time ? { one_time_pay_not_counted: normal.one_time } : {}),
      leftover_usd: leftoverUsd,
      repay_share_of_leftover: leftoverUsd ? Math.round((repay / leftoverUsd) * 100) / 100 : null,
      repay_judged: loan ? 'their loan' : `a first loan (repay $${FIRST_LOAN_USD.repay}), nothing asked yet`,
      job: jobStability(doc, metrics)
   };
};

// ---- Cross-checks across their own sends and other accounts --------------------------------------

const HISTORY_TYPES = new Set<Extracted['doc_type']>(['gcash_history', 'maya_history', 'bank_statement']);
const ID_TYPES: Record<string, string> = { sss: 'sss', philhealth: 'philhealth', pagibig: 'pagibig', 'pag-ibig': 'pagibig', hdmf: 'pagibig', tin: 'tin' };

/** Government ID numbers → hashes to compare across accounts (the numbers themselves are never kept). */
export const idKeys = async (ids: Array<{ type: string; value: string }>) => {
   const keys = new Set<string>();
   for (const id of ids) {
      const type = ID_TYPES[id.type.toLowerCase().replace(/\s+/g, '')];
      const digits = id.value.replace(/\D/g, '');
      if (!type || digits.length < 8 || /^(\d)\1+$/.test(digits)) continue;
      const bytes = new TextEncoder().encode(`moodeng-id:${type}:${digits}`);
      keys.add([...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join(''));
   }
   return [...keys];
};

type SalaryDoc = NonNullable<CheckContext['otherDocs']>[number];
const dayMs = (date: string | null) => (date && /^\d{4}-\d{2}-\d{2}/.test(date) ? Date.parse(date.slice(0, 10)) : NaN);

/**
 * Did the payslip's net pay land in a wallet or bank history around payday (3 days before the period
 * ends to 10 days after, within 2%)? Some employers pay inside the period (a Nov 1–30 payslip paid on Nov 10):
 * a deposit from the period's start on counts too, but only for the same amount to the peso, so an ordinary
 * transfer of about that size doesn't pass as pay. "Not landed" is only said when the history covers the days
 * around the period's end. Pure.
 */
export const salaryCheck = (payslip: SalaryDoc, history: SalaryDoc): Flag | null => {
   const net = payslip.payslip?.net_pay;
   const end = dayMs(payslip.period_end);
   if (!net || net <= 0 || !Number.isFinite(end)) return null;
   if (payslip.currency && history.currency && payslip.currency.toUpperCase() !== history.currency.toUpperCase()) return null;
   const from = end - 3 * 86_400_000;
   const to = end + 10 * 86_400_000;
   const start = dayMs(payslip.period_start);
   // At most a month back: one file can hold several months' payslips.
   const early = Number.isFinite(start) && start <= end ? Math.max(start, end - 31 * 86_400_000) : from;
   const covers = dayMs(history.period_start) <= from + 3 * 86_400_000 && dayMs(history.period_end) >= end + 7 * 86_400_000;
   const hit = history.transactions.find((t) => {
      const d = dayMs(t.date);
      if (!(t.amount > 0) || !(d <= to)) return false;
      const off = Math.abs(t.amount - net);
      return (d >= from && off <= Math.max(net * 0.02, 1)) || (d >= early && off <= 1);
   });
   const where = history.institution ?? 'their history';
   if (hit) return { code: 'salary_landed', severity: 'info', detail: `Payslip net pay ${net} landed on ${hit.date} in ${where} ✅` };
   if (!covers) return null;
   return {
      code: 'salary_not_landed',
      severity: 'orange',
      detail: `Payslip net pay ${net} (period ending ${payslip.period_end}) doesn't show up in ${where} around payday — paid in cash, or the payslip isn't theirs.`
   };
};

/** The salary check between this send and their other recent sends, whichever way round. Pure. */
export const salaryFlags = (doc: SalaryDoc, others: SalaryDoc[]): Flag[] => {
   const pairs: Array<[SalaryDoc, SalaryDoc]> =
      doc.doc_type === 'payslip'
         ? others.filter((o) => HISTORY_TYPES.has(o.doc_type)).map((h) => [doc, h])
         : HISTORY_TYPES.has(doc.doc_type)
           ? others.filter((o) => o.doc_type === 'payslip').map((p) => [p, doc])
           : [];
   // A net pay that doesn't fit its own payslip is a misread or a wrong payslip: not finding it in the bank says nothing
   // (2026-12-15: a net read as twice the gross was "not landed" on two good statements). Finding it still counts.
   const trusted = (p: SalaryDoc) => payslipAddsUp(p.payslip && reconcilePayslip(p.payslip)) !== false;
   const found = pairs
      .map(([p, h]) => ({ p, f: salaryCheck(p, h) }))
      .flatMap(({ p, f }) => (f && (f.code === 'salary_landed' || trusted(p)) ? [f] : []));
   // One landing anywhere is enough; otherwise report each history that should have shown it.
   const landed = found.find((f) => f.code === 'salary_landed');
   return landed ? [landed] : found.slice(0, 2);
};

/** Does any of their histories cover this payslip's payday? (If not, we ask for one.) Pure. */
export const hasHistoryForPayday = (payslip: SalaryDoc, others: SalaryDoc[]) =>
   others.some((h) => HISTORY_TYPES.has(h.doc_type) && salaryCheck(payslip, h) !== null);

/** Rule checks: edits, identity, and ability to repay. Pure. */
// ---- Running balance (2026-12-12) ------------------------------------------------------------------
// A statement can list rows out of order and still be honest. GCash prints a payment one row BEFORE the
// bank cash-in that funded it a minute later (−300 → 50, then +300 → 350): row to row that is two
// "breaks", and a second pair made three, which turned a clean statement red ("edited") and capped
// its score at 30 — though opening + rows = closing to the centavo. So a break is first tried as a
// reordering: can this row and the next few (same day or the next) be put in an order where every balance
// follows from the one before, and does the row after them still follow? Only what stays unexplained counts.
// An edit can't hide behind this: changing an amount still leaves a balance that follows from nothing.
const REORDER_WINDOW = 6;
const BALANCE_SLACK = 1;
type BalRow = { amount: number; balance: number };
/** The balance the rows end on when some order of them chains from `state` (null = any start), else null. */
const chainEnd = (rows: BalRow[], state: number | null, forward: boolean): number | null => {
   if (!rows.length) return state;
   for (let k = 0; k < rows.length; k++) {
      const r = rows[k];
      // Oldest first: this row's balance is the one before plus its amount. Newest first: this row's balance is
      // what the row above started from (its balance minus its amount).
      const fits = state == null || Math.abs(forward ? state + r.amount - r.balance : r.balance - state) <= BALANCE_SLACK;
      if (!fits) continue;
      const end = chainEnd([...rows.slice(0, k), ...rows.slice(k + 1)], forward ? r.balance : r.balance - r.amount, forward);
      if (end != null) return end;
   }
   return null;
};
const dayNumber = (date: string) => Math.floor(Date.parse(date.slice(0, 10)) / 86_400_000);
/** Last index of the shortest run of rows starting at `from` that is only out of order, or null. */
const reorderedUntil = (tx: ExtractedTransaction[], from: number): number | null => {
   const before = from > 0 ? tx[from - 1] : null;
   const day = dayNumber(tx[from].date);
   for (let end = from + 1; end < tx.length && end < from + REORDER_WINDOW; end++) {
      const rows = tx.slice(from, end + 1);
      if (rows.some((r) => r.balance == null || !(Math.abs(dayNumber(r.date) - day) <= 1))) return null;
      const next = tx[end + 1];
      for (const forward of [true, false]) {
         const start = before?.balance == null ? null : forward ? before.balance : before.balance - before.amount;
         const last = chainEnd(rows as BalRow[], start, forward);
         if (last == null) continue;
         if (!next || next.balance == null) return end;
         if (Math.abs(forward ? last + next.amount - next.balance : next.balance - last) <= BALANCE_SLACK) return end;
      }
   }
   return null;
};
/**
 * Each row's sign taken from the printed running balance (2026-12-12). On statement PHOTOS the reader often gets the
 * sign wrong: "Transfer from <their number> to <another>" read as +40 while the printed balance falls 41.11 → 1.11
 * (one real statement: 47 of 191 rows). The balance is printed on the paper, the sign is the reader's guess, so
 * when the balance moved by exactly the row's amount the balance decides. A row whose amount doesn't fit the move
 * is left alone (that is a break, not a sign). Pure.
 */
export const signsFromBalance = (tx: ExtractedTransaction[]): { transactions: ExtractedTransaction[]; flipped: number } => {
   const near = (a: number, b: number) => Math.abs(Math.abs(a) - Math.abs(b)) <= BALANCE_SLACK;
   let oldestFirst = 0;
   let newestFirst = 0;
   for (let i = 1; i < tx.length; i++) {
      const prev = tx[i - 1].balance;
      const cur = tx[i].balance;
      if (prev == null || cur == null || cur === prev) continue;
      if (near(cur - prev, tx[i].amount)) oldestFirst++;
      if (near(cur - prev, tx[i - 1].amount)) newestFirst++;
   }
   if (!oldestFirst && !newestFirst) return { transactions: tx, flipped: 0 };
   const forward = oldestFirst >= newestFirst;
   let flipped = 0;
   const transactions = tx.map((t, i) => {
      const before = forward ? tx[i - 1] : tx[i + 1];
      if (!before || before.balance == null || t.balance == null || !t.amount) return t;
      const change = t.balance - before.balance;
      if (!change || !near(change, t.amount) || Math.sign(change) === Math.sign(t.amount)) return t;
      flipped++;
      return { ...t, amount: -t.amount };
   });
   return { transactions, flipped };
};

// ---- Can the read be trusted? (2026-12-12) ----------------------------------------------------------
// Until now every running-balance break meant "edited": red, score capped at 30, "Fraud signs". Measured on the
// 41 statements sent so far: 33 were photos, and 10 of those 33 were red for balances; the worst eight were all
// Messenger photos, where the reader drops digits, flips signs and skips rows (the 2026-12-07 test: 58 breaks on a
// made-up statement that adds up). A photo read that doesn't add up says OUR READ is wrong, not that the borrower
// changed anything — so it is named that, carries no score and no AI opinion (the numbers can't be judged), and
// goes to a person. A PDF's text is exact, so there a break still counts against the document.
export const READ_UNRELIABLE = 'read_unreliable';
export const READ_FLAGS = new Set([READ_UNRELIABLE, 'read_slips', 'rows_incomplete']);
/** More unexplained breaks than this and a photo read is not trusted (a PDF turns red). */
export const MAX_SLIPS = 2;
export const readUnreliable = (flags: Flag[]) => flags.some((f) => f.code === READ_UNRELIABLE);
/** The numbers are not the whole picture (untrusted read, or rows missing): nothing approves itself on them. */
export const readIncomplete = (flags: Flag[] | null | undefined) => (flags ?? []).some((f) => f.code === READ_UNRELIABLE || f.code === 'rows_incomplete');

// ---- "Looks edited" is for what the reader SAW (2026-12-13) ------------------------------------------
// The reader also wrote its own sums into visual_anomalies: rows out of date order, balances that
// repeat, on an honest bank history, listed newest first, where
// a ride charge was reversed several times and every balance follows. Each such note became "looks edited": a
// very low income score for an honest statement. Also: an app button over the
// page, or rows cut off at the edge, which are a bad screenshot, not an edit. Balances are checked
// by code (balanceBreakRefs, which allows rows out of order, and on a photo a break means OUR read is wrong), so
// the reader's opinion on them is dropped. A note that also names something seen (fonts, pasted numbers) stays.
const ANOMALY_SEEN =
   /\b(fonts?|typeface|sizes?|bold\w*|dark\w*|light\w*|thick\w*|misalign\w*|aligned|pasted|typed|inserted|background|blurr?\w*|sharp\w*|pixel\w*|layout|template|logo|colou?rs?|spacing|photoshop\w*|retouch\w*|eras\w*|overwrit\w*|whited?|rectangle|patch\w*|smudg\w*|tamper\w*|manipulat\w*)\b/i;
// The claim, not the noun: a note that only mentions the balance column is kept.
const ANOMALY_NOT_SEEN =
   /\b(reconcil\w*|continuous\w*|continuity|add(s|ed)? up|arithmetic|not in (date |time |chronological )?order|out of (date |time )?order|interleav\w*|chronolog\w*|repeated balances?|obscur\w*|overlay\w*|cut off|cropp\w*|truncat\w*|wrapp\w*)\b/i;
/** The reader's notes that are about something it saw, not its own arithmetic or a bad screenshot. Pure. */
export const seenAnomalies = (notes: string[]): string[] => notes.filter((n) => ANOMALY_SEEN.test(n) || !ANOMALY_NOT_SEEN.test(n));

/** Rows ("T5") whose running balance follows from nothing, even after allowing rows listed out of order. Pure. */
export const balanceBreakRefs = (tx: ExtractedTransaction[]): string[] => {
   const breaks: string[] = [];
   let i = 1;
   while (i < tx.length) {
      const prev = tx[i - 1].balance;
      const cur = tx[i].balance;
      if (prev == null || cur == null) {
         i++;
         continue;
      }
      // Newest-first exports (GCash) run the other way; accept either direction.
      const forward = Math.abs(prev + tx[i].amount - cur) <= BALANCE_SLACK;
      const backward = Math.abs(cur + tx[i - 1].amount - prev) <= BALANCE_SLACK;
      if (forward || backward) {
         i++;
         continue;
      }
      // The run may start a row or two above: a swapped pair's first row can follow from the row before it by
      // chance (same balance before and after), so the pair that fails is the next one.
      const end = reorderedUntil(tx, i) ?? reorderedUntil(tx, i - 1) ?? (i >= 2 ? reorderedUntil(tx, i - 2) : null);
      if (end != null && end >= i) {
         i = end + 2; // the row after the run was checked against it above
         continue;
      }
      breaks.push(`T${i + 1}`);
      i++;
   }
   return breaks;
};

/** Do this account's rows follow from its own balances? On a photo a break is our misread, never an edit sign. Pure. */
export const balanceFlags = (doc: Pick<Extracted, 'transactions' | 'opening_balance' | 'closing_balance'>, photoRead: boolean): Flag[] => {
   const flags: Flag[] = [];
   const tx = doc.transactions;
   // When the opening and closing balances are just the first and last rows' (a long history read in
   // batches), this sum is the running-balance check below counted twice, so it's skipped.
   const endsFromRows =
      tx.length > 0 &&
      tx[0].balance != null &&
      tx[tx.length - 1].balance != null &&
      doc.opening_balance === round2((tx[0].balance as number) - tx[0].amount) &&
      doc.closing_balance === tx[tx.length - 1].balance;
   const expectedClose = doc.opening_balance != null && doc.closing_balance != null && tx.length && !endsFromRows ? doc.opening_balance + tx.reduce((s, t) => s + t.amount, 0) : null;
   const mathOff = expectedClose != null && Math.abs(expectedClose - (doc.closing_balance as number)) > 1;
   const breaks = balanceBreakRefs(tx);
   const breakList = `${breaks.slice(0, 6).join(', ')}${breaks.length > 6 ? '…' : ''}`;
   if (photoRead) {
      // A photo: what doesn't add up is our read (see "Can the read be trusted?"), never an edit sign.
      const checked = tx.filter((t) => t.balance != null).length;
      if (breaks.length > MAX_SLIPS) {
         flags.push({
            code: READ_UNRELIABLE,
            severity: 'orange',
            detail: `Our read of these photos can't be trusted: ${breaks.length} of ${checked} rows don't follow from the row before (${breakList}). That is how a misread looks (dropped digits, skipped rows), not an edit. No score or AI opinion was made from it: open the files, or ask for the PDF.`
         });
      } else if (breaks.length) {
         flags.push({ code: 'read_slips', severity: 'orange', detail: `${breaks.length === 1 ? 'One row doesn’t' : `${breaks.length} rows don’t`} follow from the row before (${breakList}): most likely a misread digit in a photo.` });
      }
      if (mathOff && breaks.length <= MAX_SLIPS) {
         flags.push({
            code: 'rows_incomplete',
            severity: 'orange',
            detail: `Opening ${doc.opening_balance} + the rows read = ${round2(expectedClose as number)}, but the closing balance says ${doc.closing_balance}: the photos don't show every row (or a row was misread), so money in and out are not the whole picture.`
         });
      }
   } else {
      if (mathOff) {
         flags.push({
            code: 'balance_math',
            severity: 'red',
            detail: `Opening ${doc.opening_balance} + rows = ${round2(expectedClose as number)}, but closing balance says ${doc.closing_balance}.`
         });
      }
      if (breaks.length) {
         flags.push({
            code: 'running_balance',
            severity: breaks.length > MAX_SLIPS ? 'red' : 'orange',
            detail: `Running balance doesn't add up at ${breakList}.`
         });
      }
   }
   return flags;
};

export const runChecks = (doc: Extracted, metrics: Metrics, ctx: CheckContext): Flag[] => {
   const flags: Flag[] = [];
   const tx = doc.transactions;
   const now = ctx.now ?? Date.now();
   const rate = PER_USD[(doc.currency ?? 'PHP').toUpperCase()] ?? null;

   // --- Edits -------------------------------------------------------------------------------------
   if (ctx.duplicateOf.length) {
      flags.push(sameFileFlag(ctx.duplicateOf.length));
   }
   flags.push(...balanceFlags(doc, ctx.photoRead === true));
   if (doc.rows_put_back)
      flags.push({
         code: 'rows_put_back',
         severity: 'info',
         detail: `${doc.rows_put_back} row${doc.rows_put_back === 1 ? '' : 's'} that looked like a copy from another photo ${doc.rows_put_back === 1 ? 'is' : 'are'} counted, because the closing balance does not fit without ${doc.rows_put_back === 1 ? 'it' : 'them'}. More money may have gone out than we count.`
      });
   const p = doc.payslip;
   if (p?.gross_pay != null && p.total_deductions != null && p.net_pay != null && Math.abs(p.gross_pay - p.total_deductions - p.net_pay) > 1) {
      flags.push({
         code: 'payslip_math',
         severity: 'red',
         detail: `Gross ${p.gross_pay} − deductions ${p.total_deductions} = ${round2(p.gross_pay - p.total_deductions)}, but net pay says ${p.net_pay}${p.rechecked ? ' (read twice, same result)' : ''}.`
      });
   }
   // An older payslip of the same send: a person looks, and the borrower is asked why (payslipSum.ts).
   const older = (doc.sums_off ?? []).filter((o) => !(p?.net_pay != null && Math.abs(o.net - p.net_pay) <= 1 && Math.abs(o.gross - (p.gross_pay ?? 0)) <= 1));
   if (older.length) flags.push({ code: OTHER_PAYSLIP_FLAG, severity: 'orange', detail: older.map((o) => sumOffLine(o, doc.currency)).join(' ') });
   for (const pdf of ctx.pdfs) {
      const tool = [pdf.producer, pdf.creator].filter(Boolean).join(' / ');
      if (tool && EDITOR_RE.test(tool)) {
         flags.push({ code: 'made_in_editor', severity: 'orange', detail: `PDF was made with ${tool}, not exported by a bank or e-wallet.` });
      }
      // Phone scans (iPhone "Scan Document", Android/scanner apps) are re-saved whenever they're renamed
      // or shared, so a later change date means nothing there; it matters for a bank's own export.
      const phoneScan = /\b(iOS|iPadOS|Android|CamScanner|Adobe Scan|Genius Scan|Microsoft Lens|Scanner)\b/i.test(tool);
      if (pdf.created && pdf.modified && pdf.created.slice(2, 16) !== pdf.modified.slice(2, 16)) {
         flags.push({
            code: 'edited_after_creation',
            severity: phoneScan ? 'info' : 'orange',
            detail: phoneScan
               ? `Phone scan re-saved after it was made (${tool}) — normal for scans.`
               : `PDF was changed after it was made (${pdf.created} → ${pdf.modified}).`
         });
      }
   }
   for (const note of doc.visual_anomalies) flags.push({ code: 'visual_anomaly', severity: 'orange', detail: note });

   // --- Fakes, read from the file itself (no AI) ----------------------------------------------------
   for (const f of ctx.files ?? []) {
      if (f.markers.aiLabel) flags.push({ code: 'ai_label', severity: 'red', detail: `${f.name} is ${f.markers.aiLabel}. ${ENHANCER_NOTE}.` });
      if (f.markers.generator) flags.push({ code: 'ai_generator', severity: 'red', detail: `${f.name} carries a ${f.markers.generator} tag — made with an AI image tool.` });
      if (f.markers.editor) flags.push({ code: 'edited_image', severity: 'orange', detail: `${f.name} was saved by ${f.markers.editor}, not straight from the phone.` });
      if (isAiSize(f.image)) {
         flags.push({
            code: 'ai_image_size',
            severity: 'orange',
            detail: `${f.name} is ${f.image!.width}×${f.image!.height}, a standard AI-image size — no phone screenshot is that size.`
         });
      }
   }
   const copied = (ctx.rowMatches ?? []).filter((m) => m.share >= 0.6);
   if (copied.length && allRows(doc).length >= 5) {
      flags.push({
         code: 'same_rows_other_account',
         severity: 'red',
         detail: `${Math.round(Math.max(...copied.map((m) => m.share)) * 100)}% of these transactions also appear in a document from ${copied.length} other account(s) — likely the same history or a reused template.`
      });
   }
   for (const a of [doc, ...otherAccounts(doc)].filter((x) => x.doc_type === 'gcash_history')) {
      const refs = gcashRefIssues(a.transactions);
      if (refs.repeated.length) {
         flags.push({ code: 'gcash_ref_repeated', severity: 'red', detail: `GCash reference number repeats on different rows (${refs.repeated.slice(0, 2).join(', ')}) — real ones never do.` });
      }
      if (refs.wrongLength.length) {
         flags.push({
            code: 'gcash_ref_format',
            severity: 'orange',
            detail: `${refs.wrongLength.length} of ${refs.found} GCash reference numbers aren't 13 digits (e.g. ${refs.wrongLength[0]}).`
         });
      }
   }

   if (ctx.idMatches) {
      flags.push({
         code: 'same_id_other_account',
         severity: 'red',
         detail: `The same SSS / PhilHealth / Pag-IBIG / TIN number is on a document from ${ctx.idMatches} other account(s) — a shared payslip template or one person on several accounts.`
      });
   }
   flags.push(...salaryFlags(doc, ctx.otherDocs ?? []));

   // --- Identity ----------------------------------------------------------------------------------
   // No ID check yet (proof of income comes before Didit): say so, instead of a ✅ for a name nothing
   // was compared with. recheckIncomeNamesAfterId compares it once Didit has their name.
   if (!ctx.kycName?.trim() && doc.holder_name?.trim()) {
      flags.push({ code: 'name_not_checked', severity: 'info', detail: 'No ID check yet — the name is compared automatically when they finish Didit.' });
   }
   // Nothing printed to compare: say so, instead of a ✅ "Name matches ID" for a comparison that never ran
   // (a GCash export carries a phone number, not a name).
   const ownNumber = statementNumber(tx);
   const numberIsTheirs = !!ownNumber && (ctx.phones ?? []).some((ph) => phoneKey(ph) === phoneKey(ownNumber));
   if (numberIsTheirs) {
      flags.push({ code: 'number_matches_account', severity: 'info', detail: `The number this history belongs to (…${ownNumber!.slice(-4)}) is a phone number on their account.` });
   } else if (ctx.kycName?.trim() && !doc.holder_name?.trim()) {
      flags.push({ code: 'name_not_on_document', severity: 'info', detail: 'No name is printed on this document, so nothing was compared with their ID.' });
   } else if (ctx.kycName?.trim() && nameLevel(doc.holder_name, ctx.kycName) === null) {
      // One word that is not theirs (a nickname they gave the account?), or only a form's own label: no ✅ for that either.
      flags.push({ code: 'name_not_on_document', severity: 'info', detail: `The only name on it is “${doc.holder_name!.trim()}”, so it could not be compared with their ID.` });
   }
   flags.push(...nameFlags(doc, ctx.kycName));

   // --- Ability to repay --------------------------------------------------------------------------
   const detectedMonthly = monthlyIncome(metrics);
   const incomeUsd = monthlyIncomeUsd(doc, metrics);
   // People often say their gross salary: a stated figure near the payslip's gross pay fits.
   const grossPay = p ? normalPay(p).gross : null;
   const grossFits = grossPay != null && grossPay > 0 && ctx.statedMonthlyIncome != null && ctx.statedMonthlyIncome <= grossPay * 1.15;
   if (ctx.statedMonthlyIncome && STATED_IN.has((doc.currency ?? 'PHP').toUpperCase()) && detectedMonthly > 0 && ctx.statedMonthlyIncome > detectedMonthly * 2 && !grossFits) {
      flags.push({
         code: 'income_below_stated',
         severity: 'orange',
         detail: `Said ${ctx.statedMonthlyIncome}/month in their bio; this document shows about ${round2(detectedMonthly)}.`
      });
   }
   // A business or pass-through wallet: said out loud, never a reason by itself (info: no points, no hold).
   if (walletNotable(metrics.wallet)) {
      flags.push({ code: 'business_wallet', severity: 'info', detail: walletLines(metrics.wallet, doc.currency && doc.currency.toUpperCase() !== 'PHP' ? `${doc.currency} ` : '₱').map((l) => l.replace(/^\S+\s/, '')).join(' ') });
   }
   const money = oddMoneyReason(doc, metrics);
   // The same round amount to QR codes with no name on them: a question for the team and for them, no points and no hold.
   const pesoHistory = (doc.currency ?? 'PHP').toUpperCase() === 'PHP' && countsForGambling(doc);
   const unnamed = pesoHistory ? unnamedRuns(doc.transactions) : [];
   if (unnamed.length) flags.push({ code: UNNAMED_PAYS, severity: 'info', detail: `${unnamedText(unnamed)} ${UNNAMED_ASK}` });
   // "Web Pay" with no name, three times or more on one day or in one week (webPays.ts): may be betting, so a person looks. No points off.
   const web = pesoHistory ? webRuns(doc.transactions) : [];
   if (web.length) flags.push({ code: GAMBLING_MAYBE_FLAG, severity: 'orange', detail: webMaybeDetail(web) });
   if (money) flags.push({ code: 'money_pattern', severity: 'info', detail: `${moneyReasonLine(money)}${money.ask ? ` Ask: ${money.ask}` : ''}` });
   // Money came in, but none of it counts as income (it all went round with their own accounts, was a loan, or
   // left again the same day): until 2026-12-12 "no income figure" meant no affordability flag at all, so a
   // statement of pure pass-through passed "Can afford the repayment" and earned its points.
   if (!p?.net_pay && metrics.pay === null && metrics.total_in > 0 && metrics.income_in !== undefined && !(detectedMonthly > 0)) {
      flags.push({
         code: NO_INCOME_LEFT,
         severity: 'orange',
         detail: 'Money came in, but none of it counts as income: it went round with their own accounts, was a loan or a reversal, or left again for the same amount within a day.'
      });
   }
   // The step sets how much of their monthly income the repayment may take (no step: 30%).
   const maxShare = ctx.step ? ctx.step.maxShare : 0.3;
   if (ctx.loan && incomeUsd && maxShare != null) {
      const share = ctx.loan.total_repayment / incomeUsd;
      if (share > maxShare) {
         flags.push({
            code: 'repayment_vs_income',
            severity: share > Math.max(0.5, maxShare + 0.2) ? 'red' : 'orange',
            detail: `Repayment $${ctx.loan.total_repayment} is ${Math.round(share * 100)}% of ~$${incomeUsd} coming in a month (aim: under ${Math.round(maxShare * 100)}%).`
         });
      }
   }
   // No step = no amount asked yet (pre-screening, Messenger photos) or below the lowest step: a first
   // loan, so a short history is a note for the team, never a resend. A good 4-week statement
   // was once bounced as "not enough history for the amount you're asking"
   // when the borrower hadn't asked for anything.
   const monthsNeeded = ctx.step ? ctx.step.months : 2;
   // Two accounts in one send: the one that goes back furthest, and the one that is newest, count (the main account is
   // only the one with the most income).
   const others = otherAccounts(doc);
   const months = Math.max(metrics.months_covered, ...others.map((a) => computeMetrics(a).months_covered));
   const newestEnd = [doc.period_end, ...others.map((a) => a.period_end)].filter((d): d is string => !!d).sort().pop() ?? null;
   if (!tx.length && !p?.net_pay && doc.doc_type !== 'business_permit' && doc.doc_type !== 'sss_contributions') {
      flags.push({ code: 'no_income_rows', severity: 'orange', detail: 'No transactions or pay figures could be read.' });
   } else if (tx.length && monthsNeeded > 0 && months < monthsNeeded - 0.25) {
      const weeks = Math.round(months * 4.3);
      flags.push({
         code: 'short_history',
         severity: ctx.step ? 'orange' : 'info',
         detail: ctx.step ? `Only ~${weeks} weeks of history — this loan needs ${monthsNeeded}+ months.` : `Only ~${weeks} weeks of history — fine for now; $60+ loans need 2 months.`
      });
   }
   if (tx.length && !hasRegularPay(doc, metrics)) {
      flags.push({
         code: 'no_regular_income',
         severity: 'orange',
         detail: 'No deposit that looks like regular pay (about the same amount, about a month apart, a real share of the money in).'
      });
   }
   if (ctx.loan && rate && metrics.average_balance != null) {
      const avgUsd = metrics.average_balance / rate;
      if (avgUsd < ctx.loan.total_repayment) {
         flags.push({
            code: 'balance_below_repayment',
            // From the $100 step the balance has to cover it; below that it's just a note.
            severity: ctx.step?.balance ? 'orange' : 'info',
            detail: `Average balance ~$${round2(avgUsd)} is below the $${ctx.loan.total_repayment} repayment — repayment depends on the next deposit.`
         });
      }
   }
   if (ctx.step?.liveCall) {
      flags.push({ code: 'live_call', severity: 'info', detail: `$${ctx.step.min}+ step: ask them to open GCash and scroll their history live on the call.` });
   }
   const payday = (metrics.pay === undefined ? metrics.regular_deposits[0]?.payday : metrics.pay?.payday) ?? null;
   if (payday && ctx.loan?.due_date) {
      const dueDay = dayOf(ctx.loan.due_date);
      // Days from payday to the due date, wrapping the month. Due 0–5 days after payday is ideal.
      const gap = dueDay ? (dueDay - payday + 31) % 31 : null;
      if (gap != null && gap > 5) {
         flags.push({
            code: 'due_far_from_payday',
            severity: 'info',
            detail: `Usually paid around the ${payday}th; loan is due on the ${dueDay}th (${gap} days later). A due date of the ${Math.min(28, payday + 1)}th fits better.`
         });
      }
   }
   if (metrics.largest_in && metrics.largest_in.share > 0.6 && metrics.transaction_count > 3) {
      flags.push({
         code: 'one_big_deposit',
         severity: 'info',
         detail: `${Math.round(metrics.largest_in.share * 100)}% of money in is one deposit [${metrics.largest_in.ref}] — could be a loan or a top-up, not income.`
      });
   }
   if (newestEnd) {
      const ageDays = (now - Date.parse(newestEnd)) / 86_400_000;
      if (Number.isFinite(ageDays) && ageDays > 75) {
         flags.push({ code: 'old_document', severity: 'orange', detail: `Period ends ${newestEnd}, ${Math.round(ageDays)} days ago.` });
      }
   }

   return flags;
};

/**
 * 0–100: how well this document supports repaying. Rule-based starting weights, following Kita's
 * published ranking (regular income on statements > cash flow & balances > payslip > ID). Re-weight
 * once ~30 loans above $60 have come due and we can compare scores with what actually happened.
 */
export type ScorePart = { label: string; points: number };
/** The score, as the list of things that made it (so the card can say why). Pure. */
/** Papers where someone other than the borrower states what they earn (docMeaning.ts role "says"). */
const SAYS_TYPES: ReadonlySet<string> = new Set(['payslip', 'gig_earnings', 'seller_payout', 'freelance_earnings']);
/** Flags that only say a part of the proof is missing. The part earns no points; taking points off as well would count it twice. */
const MISSING_PART = new Set(['no_regular_income', 'no_income_rows', NO_INCOME_LEFT]);
/**
 * The score, since 2026-12-12 built from George's four-part definition of income proof (2026-12-07): a paper
 * that SAYS the pay, money seen LANDING, the two AGREEING, and the numbers adding up. Points are earned for
 * each part that is shown; nothing is given for free.
 *
 * Before, every document started at 50 (the pass mark for a loan request) and got +15 whenever there was no
 * "repayment too big" flag, even with no income to compare it with. So a payslip with no pay figure read
 * scored 65, a clean payslip alone always scored 85 (the mark that counts as evidence for a higher limit)
 * while a history where pay is seen landing started lower, and the same flag raised five times took off 50.
 *
 * The marks other code compares with keep their meaning: 50 opens a loan request (income_doc_min_score),
 * 60 passes onboarding by itself (journey_income_check, riskVerdict), 85 counts toward a higher limit
 * (limit_ai_evidence). What reaches them now:
 *  - a clean payslip alone: 60 (says only: enough to go on, not evidence for a higher limit);
 *  - a payslip whose net pay is seen landing in their history: 85+ (whichever of the two is sent second gets
 *    the points: the first was scored before the other existed);
 *  - a history with regular pay: 70, +5 for each full month shown up to 3 (85 at three months);
 *  - a history with money in but nothing regular: 50 to 60 (as before);
 *  - a permit or a paper with no pay figure: under 50.
 * The sizes are not fitted to repayments: on 2026-12-12, among borrowers with a scored document, no loan had
 * been paid late (one was due that day and still unpaid), so there is nothing to fit them to.
 * FLAG_ONLY flags still never move it. Pure.
 */
export const scoreParts = (doc: Extracted, metrics: Metrics, all: Flag[]): { parts: ScorePart[]; cap: number | null; score: number } => {
   const flags = gating(all);
   const has = (code: string) => flags.find((f) => f.code === code);
   const history = HISTORY_TYPES.has(doc.doc_type);
   const income = monthlyIncome(metrics);
   const parts: ScorePart[] = [{ label: 'a money paper we could read', points: 20 }];
   // 1. A paper that says the pay.
   const says = !!slipPay(doc) || (SAYS_TYPES.has(doc.doc_type) && income > 0);
   if (says) parts.push({ label: doc.payslip?.net_pay ? 'a payslip says the pay' : 'the platform says the earnings', points: 30 });
   else if (doc.doc_type === 'business_permit') parts.push({ label: 'a record of the business (says no income)', points: 20 });
   // 2. Money seen landing: judged from the deposits alone (a payslip sent in the same send says, it does not land).
   const lands = history && (metrics.pay === undefined ? metrics.regular_deposits.length > 0 : !!metrics.pay);
   const moneyIn = metrics.income_in !== undefined ? (metrics.income_in ?? 0) : metrics.monthly_in;
   if (lands) parts.push({ label: 'regular pay lands', points: 35 });
   else if ((history || doc.doc_type === 'remittance') && moneyIn > 0 && metrics.transaction_count > 0) parts.push({ label: 'money comes in, nothing regular', points: 20 });
   // 3. The two agree: this payslip's net pay is in their history, or this history holds their payslip's net pay.
   if (all.some((f) => f.code === 'salary_landed')) parts.push({ label: 'the payslip’s pay is seen landing', points: 25 });
   // How long it shows. A permit's validity period is not history.
   const months = doc.doc_type === 'business_permit' || !(says || history) ? 0 : Math.min(3, Math.floor(metrics.months_covered + 0.05));
   if (months >= 1) parts.push({ label: months >= 3 ? '3+ months shown' : `${months} month${months > 1 ? 's' : ''} shown`, points: months * 5 });
   // 4. The numbers add up against the loan: only when there is an income figure to hold the repayment against.
   const afford = has('repayment_vs_income');
   if (afford?.severity === 'red') parts.push({ label: 'the repayment is too big for the income shown', points: -15 });
   else if (!afford && income > 0 && !has(NO_INCOME_LEFT)) parts.push({ label: 'no repayment too big for the income shown', points: 10 });
   if (!has('balance_below_repayment') && metrics.average_balance != null) parts.push({ label: 'the balance covers the repayment', points: 5 });
   // Signs that something is wrong. Each kind counts once; an orange raised more than once (five odd-looking
   // spots in one picture) takes 5 more, not 10 each.
   const kinds = new Map<string, { severity: Flag['severity']; times: number }>();
   for (const f of flags) {
      if (f.code === 'repayment_vs_income' || MISSING_PART.has(f.code) || GAMBLING_HOLD_FLAGS.has(f.code) || (f.severity !== 'red' && f.severity !== 'orange')) continue;
      const k = kinds.get(f.code);
      if (k) {
         k.times++;
         if (f.severity === 'red') k.severity = 'red';
      } else kinds.set(f.code, { severity: f.severity, times: 1 });
   }
   for (const [code, k] of kinds) {
      const name = code.replace(/_/g, ' ');
      if (k.severity === 'red') parts.push({ label: `🔴 ${name}`, points: -35 });
      else parts.push({ label: `🟠 ${name}${k.times > 1 ? ` ×${k.times}` : ''}`, points: k.times > 1 ? -15 : -10 });
   }
   // An edited file or someone else's document can't be outweighed by good-looking numbers in it.
   const cap = flags.some((f) => f.severity === 'red' && f.code !== 'repayment_vs_income') ? 30 : null;
   const sum = parts.reduce((s, x) => s + x.points, 0);
   return { parts, cap, score: Math.max(0, Math.min(100, cap == null ? sum : Math.min(sum, cap))) };
};
export const scoreOf = (doc: Extracted, metrics: Metrics, all: Flag[]) => scoreParts(doc, metrics, all).score;
/** "Score 60 = 20 a money paper we could read, +30 a payslip says the pay…": why the number is what it is. No score on a read we can't trust. Pure. */
export const scoreLine = (doc: Extracted, metrics: Metrics, all: Flag[]): string => {
   if (readUnreliable(all)) return 'No score: the numbers read from these photos can’t be trusted.';
   const { parts, cap, score } = scoreParts(doc, metrics, all);
   const list = parts.map((x, i) => (i === 0 ? `${x.points} ${x.label}` : `${x.points > 0 ? '+' : '−'}${Math.abs(x.points)} ${x.label}`)).join(', ');
   return `Score ${score} = ${list}${cap != null && score === cap ? `; held at ${cap} because of a 🔴` : ''}.`;
};

const money = (n: number | null | undefined, currency: string) => (n == null ? '—' : `${currency} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`);

/** Short underwriter memo. Every figure names its source row ([T4]) or field. Pure. */
export const buildMemo = (doc: Extracted, metrics: Metrics, flags: Flag[]): string => {
   const cur = (doc.currency ?? 'PHP').toUpperCase();
   const lines: string[] = [];
   const period = doc.period_start || doc.period_end ? ` · ${doc.period_start ?? '?'} → ${doc.period_end ?? '?'}` : '';
   lines.push(`${doc.doc_type.replace(/_/g, ' ')}${doc.institution ? ` (${doc.institution})` : ''} for ${doc.holder_name ?? 'unknown name'}${period}`);
   if (doc.payslip?.net_pay != null) {
      lines.push(
         `Net pay ${money(doc.payslip.net_pay, cur)} (gross ${money(doc.payslip.gross_pay, cur)}, deductions ${money(doc.payslip.total_deductions, cur)})${doc.payslip.employer ? ` from ${doc.payslip.employer}` : ''}.`
      );
      const normal = normalPay(doc.payslip);
      if (normal.one_time > 0) {
         const names = oneTimeLines(doc.payslip.one_time_pay).map((l) => `"${l.label.slice(0, 60)}"`).join(', ');
         lines.push(`🎁 ${money(normal.one_time, cur)} of it is 13th-month or one-time bonus pay (${names}), not counted${normal.net != null ? `: a normal payday is ${money(normal.net, cur)}` : ''}.`);
      }
      const pay = payPicture(doc, metrics, null);
      if (pay.deduction_share != null && pay.deduction_share >= 0.5) {
         lines.push(`💸 Deductions take ${Math.round(pay.deduction_share * 100)}% of gross (likely salary loans, already paid before payday). Leftover ${money(pay.leftover_monthly ?? doc.payslip.net_pay, cur)}/month is what repays us.`);
      }
   }
   const job = jobStability(doc, metrics);
   if (job.kind !== 'other') lines.push(`${job.kind === 'government' ? '🏛️ Government job' : '💼 Regular payroll'}: ${job.why}.`);
   if (metrics.transaction_count) {
      lines.push(`${metrics.transaction_count} transactions over ~${metrics.months_covered} months: ${money(metrics.monthly_in, cur)}/month in, ${money(metrics.monthly_out, cur)}/month out.`);
      if (metrics.average_balance != null) lines.push(`Average balance ${money(metrics.average_balance, cur)}, lowest ${money(metrics.lowest_balance, cur)}.`);
      if (metrics.not_income?.length) {
         lines.push(`Not counted as income: ${metrics.not_income.map((x) => `${money(x.total, cur)} ${NOT_INCOME_LABEL[x.kind]} [${x.refs.slice(0, 3).join(', ')}${x.refs.length > 3 ? '…' : ''}]`).join('; ')}.`);
      }
      if (!doc.payslip?.net_pay && metrics.pay === null && metrics.income_in != null && !readUnreliable(flags)) {
         lines.push(`⚠️ No pay pattern: the ${money(metrics.income_in, cur)}/month left is money in from others (turnover), not proven earnings.`);
      }
      // Only what counts as pay is called regular; other repeating amounts are named as what they are.
      const payRefs = metrics.pay?.refs.join();
      if (metrics.pay) lines.push(`Looks like pay: ~${money(metrics.pay.monthly, cur)} a month${metrics.pay.payday ? `, around the ${metrics.pay.payday}th` : ''} ("${metrics.pay.description}") [${metrics.pay.refs.slice(0, 4).join(', ')}].`);
      for (const r of metrics.regular_deposits.filter((x) => x.refs.join() !== payRefs).slice(0, metrics.pay ? 1 : 2)) {
         const label = metrics.pay === undefined ? 'Regular deposit' : 'Same amount again (not counted as pay)';
         lines.push(`${label} ~${money(r.amount, cur)} in ${r.months} months${r.payday ? `, around the ${r.payday}th` : ''} ("${r.description}") [${r.refs.slice(0, 4).join(', ')}].`);
      }
   }
   const shown = flags.filter((f) => f.severity !== 'info');
   lines.push(shown.length ? shown.map((f) => `${f.severity === 'red' ? '🔴' : '🟠'} ${f.detail}`).join('\n') : '✅ Math, file, name and affordability checks passed.');
   for (const f of flags.filter((x) => x.severity === 'info')) lines.push(`ℹ️ ${f.detail}`);
   lines.push(scoreLine(doc, metrics, flags));
   return lines.join('\n');
};

/**
 * Flags the team sees but that never hold the borrower (George 2026-11-20: "dont block them just give us
 * a flag"). They show on the named checks and in the posts, but don't change risk, score or verdict —
 * those decide whether onboarding goes on by itself (journey_income_check) or auto-approves. Pure.
 */
export const FLAG_ONLY = new Set(['payslip_sent_before_period_end', 'salary_not_landed', 'same_id_other_account', 'name_mismatch_after_id', 'story_mismatch']);
const gating = (flags: Flag[]) => flags.filter((f) => !FLAG_ONLY.has(f.code));

export const riskOf = (all: Flag[]): 'green' | 'orange' | 'red' => {
   const flags = gating(all);
   return flags.some((f) => f.severity === 'red') ? 'red' : flags.some((f) => f.severity === 'orange') ? 'orange' : 'green';
};

/**
 * Gambling in the document's own rows, as a red flag (George's pre-screening rule of 2026-12-03, now for proof of
 * income too: every line checked, gambling never approves by itself). A GCash history with
 * casino payments and casino money in once got past the grader and the AI read.
 * Every row's description (else its printed text) goes through the team's merchant list
 * (telegram_bot_settings.gambling_merchants, statementGambling.gamblingName: "Casino" that is the borrower's own
 * surname doesn't count). Only the rows already read: no extra AI call. The detail carries no account or
 * reference numbers: names from the list, line counts and totals. Pure.
 */
export const GAMBLING_FLAG = 'gambling';
export const gamblingFlag = (
   doc: Pick<Extracted, 'transactions' | 'currency'>,
   merchants: readonly string[],
   ownNames: ReadonlyArray<string | null | undefined> = []
): Flag | null => {
   const own = ownNames.filter((n): n is string => typeof n === 'string' && n.trim().length > 0);
   const byName = new Map<string, number>();
   let count = 0;
   let out = 0;
   let moneyIn = 0;
   let open = 0;
   const dated: Array<{ d: string; php: number }> = [];
   for (const t of doc.transactions ?? []) {
      const line = cleanLine(typeof t.description === 'string' && t.description.trim() ? t.description : String(t.source_text ?? ''));
      if (!line) continue;
      const name = gamblingName(line, merchants, own);
      if (!name) continue;
      count += 1;
      byName.set(name, (byName.get(name) ?? 0) + 1);
      const amount = Number(t.amount);
      if (Number.isFinite(amount) && amount !== 0) {
         if (amount < 0) {
            out += -amount;
            dated.push({ d: String(t.date ?? ''), php: -amount });
         } else moneyIn += amount;
      } else open += 1;
   }
   if (!count) return null;
   const cur = (doc.currency ?? 'PHP').toUpperCase();
   const names = [...byName.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, n]) => `${name} ${n}`)
      .join(', ');
   const days = betDays(dated);
   const totals = [out ? `${money(round2(out), cur)} out` : null, moneyIn ? `${money(round2(moneyIn), cur)} in` : null].filter(Boolean).join(', ');
   return {
      code: GAMBLING_FLAG,
      severity: 'red',
      bet: cur === 'PHP' ? { php: round2(out), open, ...(days.length ? { days } : {}) } : { php: 0, open: count },
      detail: `🎰 Gambling in the history: ${count} line${count === 1 ? '' : 's'} (${names}${byName.size > 3 ? ', …' : ''})${totals ? `. ${totals}` : ''}.`
   };
};
/** The same over every account in the send: a casino line in the second account counts like one in the first. Pure. */
export const gamblingInSend = (doc: Extracted, merchants: readonly string[], ownNames: ReadonlyArray<string | null | undefined> = []): Flag | null => {
   const found = [doc, ...otherAccounts(doc)].flatMap((a) => {
      const f = gamblingFlag(a, merchants, [...ownNames, a.holder_name]);
      return f ? [{ ...f, detail: doc.accounts?.length ? f.detail.replace('in the history', `in ${accountLabel(a)}`) : f.detail }] : [];
   });
   if (!found.length) return null;
   // Two accounts are two histories: what was bet from each is added up.
   const days = betDays(found.flatMap((f) => f.bet?.days ?? []));
   const bet = { php: round2(found.reduce((s, f) => s + (f.bet?.php ?? 0), 0)), open: found.reduce((s, f) => s + (f.bet?.open ?? 0), 0), ...(days.length ? { days } : {}) };
   return { ...found[0], bet, detail: found.map((f) => f.detail).join(' ') };
};
/**
 * The flag as this send gets it: under the line (₱1,000 in all, betSize.ts) it is an orange warning for a person, never a
 * turn-down; at or over it, red as before. A flag with no amount on it (saved before 2026-12-22) stays as it is. Pure.
 */
export const sizedGambling = <T extends Flag | null>(flag: T, under: number): T =>
   flag?.bet && flag.severity === 'red' && isSmallBetting(flag.bet, under)
      ? { ...flag, severity: 'orange' as const, detail: `${flag.detail} Bet: ${betWords(flag.bet)}. ${smallBetNote(under)}` }
      : flag;
/**
 * The other accounts in one send (docAccounts.ts): each one's own balances and the name on it, and one line that says
 * how many there are. A misread photo of a second account is an orange note: the main account's figures still stand. Pure.
 */
export const otherAccountFlags = (doc: Extracted, kycName: string | null): Flag[] => {
   const line = accountsLine(doc);
   if (!line) return [];
   return [
      { code: 'several_accounts', severity: 'info', detail: line },
      ...otherAccounts(doc).flatMap((a) => {
         const from = accountLabel(a);
         const balances = balanceFlags(a, a.from_photos).map((f) => ({ ...f, ...(f.code === READ_UNRELIABLE ? { code: 'read_slips' } : {}), detail: `${from}: ${f.detail}` }));
         if (namesMatch(a.holder_name, kycName)) return balances;
         const name = nameMismatchFlag(a.doc_type, a.holder_name, kycName);
         return [...balances, { ...name, detail: `${from}: ${name.detail}` }];
      })
   ];
};
/** A second account as the AI opinion gets it: its own currency and its own month. Pure. */
const accountForOpinion = (a: Extracted) => {
   const m = computeMetrics(a);
   return { institution: a.institution, currency: a.currency, period: [a.period_start, a.period_end], rows: m.transaction_count, in_per_month: m.monthly_in, real_income_per_month: m.income_in, out_per_month: m.monthly_out };
};
/** Is this send a money history, so its photos are checked for betting too? A payslip alone is not. Pure. */
const countsForGambling = (doc: Extracted | null): boolean =>
   !!doc && (HISTORY_TYPES.has(doc.doc_type) || (Array.isArray(doc.transactions) && allRows(doc).length > 0));
/** The team's named check for it (only on a send with rows: a payslip alone wasn't checked). Pure. */
export const gamblingCheck = (flag: Flag | null): CheckSection => ({
   key: GAMBLING_FLAG,
   label: 'No gambling',
   status: !flag ? 'pass' : flag.severity === 'red' ? 'fail' : 'warn',
   notes: flag ? [flag.detail] : []
});

// ---- Verdict (Didit-style) ---------------------------------------------------------------------
// Every send ends with one verdict, plus a list of named checks that each pass, warn or fail:
//   resend        a problem the borrower can fix (blurry, locked PDF, wrong document, too old, too
//                 short, no money in). They're told right away what to send instead; no team decision.
//   needs_review  anything that could be a fake, someone else's document or a repayment risk. Never
//                 explained to the borrower — the team decides.
//   looks_good    every check passed. The team's call, unless a step or income_doc_ai_auto approves it.

export type Verdict = 'resend' | 'needs_review' | 'looks_good';
export type ResendReason =
   | 'password_protected'
   | 'scanned_pdf'
   | 'unsupported_file'
   | 'unreadable'
   | 'cut_off'
   | 'garbled_print'
   | 'not_financial'
   | 'old_document'
   | 'short_history'
   | 'no_income';

/** What the borrower is told to fix, in their words. */
export const RESEND_TEXT: Record<ResendReason, string> = {
   password_protected:
      'Your PDF is locked with a password, so we can’t open it. Tap the button and type the PDF’s password on the Moodeng website. Please don’t send the password in chat. Don’t know it? Send screenshots of your history instead.',
   scanned_pdf: 'We couldn’t read your PDF. Please send screenshots of your history instead.',
   unsupported_file: 'We couldn’t open that photo type. Please send a screenshot or a JPG/PNG photo instead.',
   unreadable: 'We couldn’t read it clearly. Please retake it in good light with all 4 corners showing and the numbers sharp.',
   // A history with the amount / balance columns cut off (moneyCutOff): the photo is clear, the amounts are missing.
   cut_off: 'The amounts are cut off on this. Please send the PDF file from your app itself, not a screenshot of it. No PDF? Send the whole page, with the amount and balance showing on every line.',
   // Printed words came out wrong (garbledWords.ts). Never which ones: that would teach how to fix a fake.
   garbled_print: 'We can’t use this photo: some printed words on it came out wrong.',
   not_financial: 'This doesn’t look like proof of income. Please send a payslip, your earnings screen, or your GCash or Maya history.',
   old_document: 'This is more than 2 months old. Please send your latest one.',
   short_history: 'This doesn’t show enough history for the amount you’re asking. Please send your last 2–3 months.',
   no_income: 'We couldn’t see money coming in. Please send a history or statement that shows the money you receive.'
};

/** A printed field the reader kept, by any of the names it uses for it ("account_last4"). */
const fieldOf = (doc: Extracted, ...keys: string[]) => {
   const value = keys.map((key) => doc.fields?.find((f) => f.key === key)?.value).find((v) => v != null);
   return value == null ? null : String(value).trim() || null;
};

/** A bank / wallet history as the card names it; null for any other paper. Pure. */
export const historyOnCard = (doc: Extracted | null, metrics: Metrics | null): HistoryOnFile | null =>
   doc && metrics && HISTORY_TYPES.has(doc.doc_type)
      ? {
           name: doc.institution ?? doc.doc_type.replace(/_/g, ' '),
           from: doc.period_start,
           to: doc.period_end,
           currency: (doc.currency ?? 'PHP').toUpperCase(),
           moneyIn: Number(metrics.total_in ?? 0),
           moneyOut: Number(metrics.total_out ?? 0),
           lowest: metrics.lowest_balance ?? null,
           accountLast4: fieldOf(doc, 'account_last4'),
           deposits: (doc.transactions ?? []).filter((t) => t.amount > 0).map((t) => ({ amount: t.amount, text: t.description ?? '' }))
        }
      : null;

/** The newest history-step sends, and whether a locked PDF in them was opened. Never throws: no lines instead. */
const statementsOnCard = async (supabase: SupabaseClient, userId: string): Promise<StatementOnFile[]> => {
   try {
      const { data } = await supabase
         .from('borrower_statements')
         .select('source_app, date_from, date_to, unlock, problems, files_count')
         .eq('user_id', userId)
         .gte('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString())
         .order('created_at', { ascending: false })
         .limit(2);
      return ((data ?? []) as Array<{ source_app: string | null; date_from: string | null; date_to: string | null; unlock: string | null; problems: string[] | null; files_count: number | null }>)
         .filter((r) => (r.files_count ?? 0) > 0 || r.unlock === 'failed')
         .map((r) => ({ app: r.source_app, from: r.date_from, to: r.date_to, unlock: r.unlock, locked: (r.problems ?? []).includes('locked') }));
   } catch {
      return [];
   }
};

export type CheckSection = {
   key: string;
   label: string;
   status: 'pass' | 'warn' | 'fail' | 'skip';
   notes: string[];
   /** The "No gambling" check only: were the history's photos read line by line for betting? Absent = none, or not asked. */
   photos?: 'checked' | 'not_checked';
};

// Which flag belongs to which named check. Anything that could mean a fake is in FAKE_SECTIONS.
const SECTIONS: Array<{ key: string; label: string; codes: string[] }> = [
   { key: 'authentic', label: 'Not edited', codes: ['balance_math', 'running_balance', 'payslip_math', OTHER_PAYSLIP_FLAG, 'made_in_editor', 'edited_after_creation', 'visual_anomaly', 'edited_image', 'payslip_sent_before_period_end'] },
   { key: 'not_ai', label: 'Not AI-made', codes: ['ai_label', 'ai_generator', 'ai_image_size', GARBLED_FLAG, GARBLED_LOOK_FLAG, GARBLED_BEFORE_FLAG, SAMPLE_FLAG, SAMPLE_LOOK_FLAG, MADE_UP_FLAG, 'gcash_ref_repeated', 'gcash_ref_format'] },
   { key: 'identity', label: 'Name matches ID', codes: ['name_mismatch', 'name_not_checked', 'name_not_on_document', 'number_matches_account', BUSINESS_NAME_FLAG, 'name_mismatch_after_id', 'name_matched_after_id', 'name_unsure', 'name_read_again'] },
   { key: 'unique', label: 'Not used by another account', codes: ['same_file_other_account', 'same_rows_other_account', 'same_id_other_account'] },
   { key: 'recent', label: 'Recent and 2+ months', codes: ['old_document', 'short_history'] },
   { key: 'income', label: 'Regular income', codes: ['no_income_rows', 'no_regular_income', NO_INCOME_LEFT, 'income_below_stated', 'one_big_deposit', 'salary_landed', 'salary_not_landed'] },
   { key: 'afford', label: 'Can afford the repayment', codes: ['repayment_vs_income', 'balance_below_repayment', 'due_far_from_payday', 'live_call', 'payslip_loans'] }
];
const FAKE_SECTIONS = new Set(['authentic', 'not_ai', 'identity', 'unique']);

/**
 * Named checks for the admin card, with the first one ("Readable") from the read itself. When the
 * document couldn't be read, checks that need its contents show 'skip' (not checked) instead of a
 * misleading pass; file-level findings (AI tags) still show. Pure.
 */
export const buildSections = (flags: Flag[], read: { ok: boolean; note?: string }): CheckSection[] => [
   {
      key: 'readable',
      label: 'Readable',
      status: !read.ok || readUnreliable(flags) ? 'fail' : flags.some((f) => f.code === 'rows_incomplete') ? 'warn' : 'pass',
      notes: [...(read.note ? [read.note] : []), ...flags.filter((f) => READ_FLAGS.has(f.code)).map((f) => f.detail)]
   },
   ...SECTIONS.map(({ key, label, codes }) => {
      const mine = flags.filter((f) => codes.includes(f.code));
      const status: CheckSection['status'] = mine.some((f) => f.severity === 'red')
         ? 'fail'
         : mine.some((f) => f.severity === 'orange')
           ? 'warn'
           : read.ok && !mine.some((f) => f.code === 'name_not_checked' || f.code === 'name_not_on_document')
             ? 'pass'
             : 'skip';
      return { key, label, status, notes: mine.map((f) => f.detail) };
   })
];

/** The verdict for a send that was read. Fake signs always win over a fixable problem. Pure. */
export const verdictOf = (flags: Flag[], docType: Extracted['doc_type']): { verdict: Verdict; reason: ResendReason | null } => {
   // Not a financial document at all (a cartoon, a selfie): telling them so gives nothing away, so
   // they're asked for a real one even if it also carries fake signs — the team still sees those.
   if (docType === 'other') return { verdict: 'resend', reason: 'not_financial' };
   const fakeCodes = new Set(SECTIONS.filter((x) => FAKE_SECTIONS.has(x.key)).flatMap((x) => x.codes));
   const serious = gating(flags).filter((f) => f.severity !== 'info');
   if (serious.some((f) => fakeCodes.has(f.code))) return { verdict: 'needs_review', reason: null };
   const has = (code: string) => serious.some((f) => f.code === code);
   if (has('no_income_rows')) return { verdict: 'resend', reason: 'no_income' };
   if (has('old_document')) return { verdict: 'resend', reason: 'old_document' };
   // A short history is the team's call, never an automatic "send again" (2026-11-23: a 4-week statement
   // was bounced twice by mistake). The card's Resend button asks them when the team agrees.
   if (has('short_history')) return { verdict: 'needs_review', reason: null };
   return { verdict: serious.length ? 'needs_review' : 'looks_good', reason: null };
};

/** What the file itself says it was made or changed with (the checks on the file, above). Pure. */
const MADE_WITH_FLAGS = new Set(['ai_label', 'ai_generator', 'edited_image', 'made_in_editor']);
const REUSED_FLAGS = new Set(['same_file_other_account', 'same_rows_other_account', 'same_id_other_account']);
export const madeWithOf = (flags: readonly Flag[]): string | null => flags.find((f) => MADE_WITH_FLAGS.has(f.code) && f.severity !== 'info')?.detail ?? null;
export const reusedIn = (flags: readonly Flag[]): boolean => flags.some((f) => REUSED_FLAGS.has(f.code));
const settingOf = (rows: unknown, key: string): string =>
   ((rows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === key)?.value?.trim().toLowerCase() ?? '';

const VERDICT_LINE: Record<Verdict, string> = {
   resend: '↩️ Asked them to resend',
   needs_review: '⚠️ Needs your review',
   looks_good: '✅ Looks good — approve?'
};

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
/** The printed text of the PDFs in a send (samplePaper.ts); a scanned or locked one has none. Never throws. */
export const pdfWords = async (files: ReadonlyArray<{ name: string; mime: string; bytes: Uint8Array }>, passwords: Record<string, string> = {}): Promise<string[]> =>
   await Promise.all(
      files
         .filter((f) => f.mime === 'application/pdf')
         .map((f) =>
            pdfText(new Uint8Array(f.bytes), passwords[f.name], 6)
               .then((pages) => pages.join('\n'))
               .catch(() => '')
         )
   );

/** What the garbled-print check looks at: the photos, and the page photos inside a scanned PDF (a small picture is a logo). Pure. */
const SCAN_PAGE_BYTES = 60_000;
export const photosForWords = (files: ReadonlyArray<{ mime: string; bytes: Uint8Array }>): WordsPhoto[] =>
   files.flatMap((f) =>
      IMAGE_TYPES.has(f.mime)
         ? [{ mime: f.mime, bytes: f.bytes }]
         : f.mime === 'application/pdf'
           ? pdfJpegs(f.bytes)
                .filter((b) => b.length >= SCAN_PAGE_BYTES)
                .map((bytes) => ({ mime: 'image/jpeg', bytes }))
           : []
   );

/**
 * What the "is this a sample" check looks at: the photos, and the PDFs whose words can't be searched because their text
 * layer is broken. `texts` = pdfWords(files), one for each PDF. Pure.
 */
export const photosForSample = <T extends { mime: string; bytes: Uint8Array }>(files: readonly T[], texts: readonly string[]): PrintPhoto[] => [
   ...files.flatMap((f, file) => photosForWords([f]).map((photo) => ({ ...photo, file }))),
   ...files.filter((f) => f.mime === 'application/pdf').filter((_f, i) => brokenPdfText([texts[i] ?? ''])).map((f) => ({ ...f, file: files.indexOf(f) }))
];

type LoadedFile = { name: string; mime: string; bytes: Uint8Array<ArrayBuffer>; password?: string };
/**
 * Statement step hook (_shared/statementRead.ts): a locked PDF's password for this one read (in memory only,
 * never stored, logged or sent to the AI) and a page cap for long statements. Absent = exactly as before.
 * (A file may also carry its own `password`, #1922's Messenger reply; the map wins when both are given.)
 */
export type PdfOpen = {
   passwords?: Record<string, string>;
   maxPages?: number;
   /** ai_usage label for the read (default income_read); never sent to the model. */
   feature?: string;
   /** income_definitions setting on (incomeDefinitions.ts): the reader's system prompt ends with the definitions. */
   definitions?: boolean;
   /**
    * Long statements (statementRead.ts): the longest one model call may take, and what to do when a batch of pages
    * fails or runs out of time: with onPagesFailed given, the batch is left out (the callback gets its page count)
    * and the rest is kept; only when every batch fails does the read throw. Absent = exactly as before.
    */
   batchTimeoutMs?: number;
   onPagesFailed?: (pages: number) => void;
   /** Two or more files: each bank or wallet account is read on its own (docAccounts.ts). Absent = exactly as before. */
   splitAccounts?: boolean;
   /** Picture pages are read with this instead of the usual reader (photoReader.ts). Absent = exactly as before. */
   photoReader?: PhotoReader;
   /** paper_cut_off setting on (paperCutOff.ts): a money history with its amounts cut off is refused. Absent = only marked. */
   refuseCutOff?: boolean;
   /** unread_photo_blocks setting on (unreadPhotos.ts): a photo or file that can't be read refuses the send. Absent = left out, as before. */
   refuseUnread?: boolean;
   /**
    * A PDF with no text and no JPEG page inside goes to the photo reader as it is, up to WHOLE_PDF_PAGES pages: Android's
    * "save photo as PDF" keeps the picture in a form pdfJpegs can't take out (2026-12-27: a clear electric bill refused
    * three times as "we can't read this", and no AI had seen it). For one-page papers only (evidenceCardRead.ts): a
    * history or a payslip is read page by page. Needs photoReader. Absent = exactly as before.
    */
   wholePdf?: boolean;
   /** Every answer as the reader gave it, and whether it read PDF text (incomeDocDry.ts). Absent = nobody looks. */
   onRaw?: (raw: Record<string, unknown>, text: boolean) => void;
   /**
    * Claude may read this send when it is the paper reader (claudeLine.ts): the read then fails with "waits for Claude"
    * until the batch has answered. Only for a flow where a paper can wait (paperWait.ts). The photo reader has its own
    * `line`. Absent = Gemini, exactly as before.
    */
   line?: boolean;
};

export type ChatPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail: 'high' } };

/** One DeepSeek chat call in JSON mode. Blank or broken JSON (their JSON mode blanks invalid output) is retried once. */
export const deepseekJson = async <T>(
   apiKey: string,
   system: string,
   content: string | ChatPart[],
   maxTokens: number,
   opts: { model?: string; thinking?: boolean; timeoutMs?: number; feature?: string; line?: boolean; onModel?: (model: string) => void } = {}
): Promise<T> => {
   for (let attempt = 0; attempt < 2; attempt++) {
      const res = await chatFetch({
         method: 'POST',
         headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
         ...(opts.timeoutMs ? { signal: AbortSignal.timeout(opts.timeoutMs) } : {}),
         body: JSON.stringify({
            model: opts.model ?? MODEL,
            thinking: { type: opts.thinking ? 'enabled' : 'disabled' },
            max_tokens: maxTokens,
            response_format: { type: 'json_object' },
            messages: [
               { role: 'system', content: withToday(system) },
               { role: 'user', content }
            ]
         })
      }, undefined, opts.line ? (opts.feature ?? 'income_doc') : undefined);
      if (!res.ok) throw new Error(`${aiName(res)} ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = (await res.json()) as { model?: string; choices?: Array<{ message?: { content?: string }; finish_reason?: string }> };
      if (typeof body.model === 'string') opts.onModel?.(body.model);
      logAiUsage(opts.feature ?? 'income_doc', opts.model ?? MODEL, chatTokens(body));
      const choice = body.choices?.[0];
      if (choice?.finish_reason === 'length') throw new Error(TOO_LONG);
      const text = choice?.message?.content?.trim();
      if (text) {
         try {
            return JSON.parse(text) as T;
         } catch {
            // fall through to the retry
         }
      }
   }
   throw new Error('model returned no usable json');
};

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v.replace(/,/g, ''))) ? Number(v.replace(/,/g, '')) : null);
const strOrNull = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const sectionsOf = (raw: unknown): Array<{ label: string; amount: number }> =>
   arr<Record<string, unknown>>(raw)
      .map((x) => ({ label: String(x?.label ?? '').slice(0, 60), amount: numOrNull(x?.amount) ?? NaN }))
      // A tax block printed with a minus is a refund: keep its size (reconcilePayslip works out the direction).
      .map((x) => (x.amount < 0 && isTaxBlock(x.label) ? { ...x, amount: -x.amount } : x))
      .filter((x) => Number.isFinite(x.amount) && x.amount >= 0);

// A payslip whose numbers didn't add up gets one more, payslip-only read before anyone calls it edited.
export const PAYSLIP_RECHECK_NOTE = `

SECOND LOOK AT THIS PAYSLIP: on the first read gross pay − deductions did not equal net pay. Usually a deductions block was missed (an "Other Deductions" or "Loan Deductions" column beside or under the government one), or an Earnings row like Tardy/Late/Absent is a minus, or the tax is printed under its own heading ("TAXES", "TOTAL TAXES", "Withholding Tax") and is not part of the printed TOTAL DEDUCTIONS. Read the payslip's money again, slowly: gross pay, EVERY deductions block with its subtotal in deduction_sections, total_deductions = all of them, and net pay.
- Tax under its own heading is its own entry in deduction_sections, {"label": "TAXES", "amount": this period's tax}, never counted under "before tax" or "after tax" (those are deductions taken before or after tax is worked out, not the tax). Keep a printed minus ("-1,234.56" is a tax refund: amount -1234.56). Take the Current column, never YTD or BALANCE.
- If a summary row repeats the totals ("GROSS TO NET": total gross, total taxes, total deductions, net pay), read that row and the net pay digit by digit.
Copy only what is printed: never change a number to make it add up; if it doesn't add up as printed, leave it so. transactions can be empty.`;

/**
 * The recheck's payslip replaces the first one only if it adds up and reads the same net pay (so a
 * changed net pay can't sneak past the check); otherwise the first read stays and the flag says it was
 * read twice. Pure.
 */
export const pickRecheckedPayslip = (first: Payslip, again: Nullable<Payslip>): Payslip => {
   if (again && payslipAddsUp(again) && first.net_pay != null && again.net_pay != null && Math.abs(again.net_pay - first.net_pay) <= 1) {
      return { ...keepScanExtras(first, again), employer: again.employer ?? first.employer, rechecked: true };
   }
   return { ...first, rechecked: true };
};

/**
 * The scan-only payslip keys (deduction_lines, hire_date, ytd_gross) the first read had and the recheck didn't
 * give, carried over. Adds nothing when the first read has none (setting off). Pure.
 */
const keepScanExtras = (first: Payslip, again: Payslip): Payslip => ({
   ...again,
   ...(first.deduction_lines !== undefined && again.deduction_lines === undefined ? { deduction_lines: first.deduction_lines } : {}),
   ...(first.undeducted !== undefined && again.undeducted === undefined ? { undeducted: first.undeducted } : {}),
   ...(first.hire_date !== undefined && again.hire_date === undefined ? { hire_date: first.hire_date } : {}),
   ...(first.ytd_gross !== undefined && again.ytd_gross === undefined ? { ytd_gross: first.ytd_gross } : {}),
   // Null too: the second look asks for the money only, and a pay date or bank it did not copy is not "not printed".
   ...(first.one_time_pay !== undefined && again.one_time_pay === undefined ? { one_time_pay: first.one_time_pay } : {}),
   ...(first.pay_date !== undefined && again.pay_date == null ? { pay_date: first.pay_date } : {}),
   ...(first.paid_to !== undefined && again.paid_to == null ? { paid_to: first.paid_to } : {})
});

/**
 * The read without the scan-only payslip keys (deduction_lines, hire_date, ytd_gross): what the Documents page
 * keeps in income_documents.extracted and checks, so the setting never changes the stored read, the team's
 * prompts that quote it (callBrief, callFollowups), the opinion or any decision. The full read goes to the copy
 * only (documentScans.ts). A read without them comes back as the same object. Pure.
 */
export const withoutScanExtras = (doc: Extracted): Extracted => {
   const p = doc.payslip;
   if (!p || (p.deduction_lines === undefined && p.hire_date === undefined && p.ytd_gross === undefined && p.undeducted === undefined)) return doc;
   const { deduction_lines: _l, hire_date: _h, ytd_gross: _y, undeducted: _u, ...rest } = p;
   return { ...doc, payslip: rest };
};

/**
 * The scan-only payslip keys, only when the model sent them (never added as empty, so a read without SCAN_NOTE
 * keeps exactly today's shape). Pure.
 */
const scanExtrasOf = (p: Record<string, unknown>): Pick<Payslip, 'deduction_lines' | 'hire_date' | 'ytd_gross' | 'undeducted'> => ({
   ...(Array.isArray(p.undeducted) ? { undeducted: sectionsOf(p.undeducted) } : {}),
   ...(Array.isArray(p.deduction_lines) ? { deduction_lines: sectionsOf(p.deduction_lines) } : {}),
   ...('hire_date' in p ? { hire_date: typeof p.hire_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.hire_date.trim()) ? p.hire_date.trim() : null } : {}),
   ...('ytd_gross' in p ? { ytd_gross: numOrNull(p.ytd_gross) } : {})
});

/** A printed pay date: YYYY-MM-DD that is a real day between 2000 and 2100, else null (never guessed). Pure. */
export const payDateOrNull = (v: unknown): string | null => {
   const t = typeof v === 'string' ? v.trim() : '';
   if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
   const d = new Date(`${t}T00:00:00Z`);
   const y = Number(t.slice(0, 4));
   return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t && y >= 2000 && y <= 2100 ? t : null;
};
/**
 * The bank or wallet a payslip pays into, the name only: digits, masks and account words dropped ("BDO SA ****1234"
 * → "BDO"), at most 40 characters; null when no name is left. Pure.
 */
export const paidToOrNull = (v: unknown): string | null => {
   const t = (typeof v === 'string' ? v : '')
      .replace(/[^A-Za-z&' -]+/g, ' ')
      .replace(/\b(savings|current|payroll|account|acct|no|number|sa|ca|atm|card|via|to)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
   return /[a-z]{2}/i.test(t) && !/^(null|none|n\/?a)$/i.test(t) ? t.slice(0, 40).trim() : null;
};
/**
 * The payslip's printed pay date and the bank it pays into (payLanding.ts uses both), only when the model sent the
 * key: a read from before 2026-12-15 keeps exactly its old shape. Pure.
 */
const payoutOf = (p: Record<string, unknown>): Pick<Payslip, 'pay_date' | 'paid_to'> => ({
   ...('pay_date' in p ? { pay_date: payDateOrNull(p.pay_date) } : {}),
   ...('paid_to' in p ? { paid_to: paidToOrNull(p.paid_to) } : {})
});

// A money list with the amounts cut off (George, 2026-12-21: a GCash history PDF shown so that only date, description and
// reference show, with "Payment to Play Zone" twice on it; we think it was cut to hide the betting). Nothing on it can be
// counted, so the paper is refused like an unreadable one and they are asked for the whole page
// (only with the switch paper_cut_off on, paperCutOff.ts; off = the mark alone). Its rows show it: 3+ rows, a quarter
// or more of them, with a date and a description but no amount; or the reader says so itself (money_cut_off) and not
// one row shows an amount. The reason starts "cut off" so the statement step calls it unreadable (statementRead BLUR), not a wrong paper.
export const MONEY_CUT_OFF_REASON = 'cut off: the amount and balance columns are cut off, so how much came in and went out cannot be seen. Not counted: ask for the whole page.';
const MONEY_LISTS = new Set(['gcash_history', 'maya_history', 'bank_statement']);
const MIN_CUT_ROWS = 3;
const MIN_CUT_SHARE = 0.25;
/** Is this read a money list with its amounts cut off? Pure. */
export const moneyCutOff = (raw: Record<string, unknown>): boolean => {
   if (!MONEY_LISTS.has(String(raw.doc_type))) return false;
   const rows = arr<Record<string, unknown>>(raw.transactions);
   const bare = rows.filter((t) => t && String(t.date ?? '').trim() && String(t.description ?? '').trim() && numOrNull(t.amount) == null).length;
   if (bare >= MIN_CUT_ROWS && bare >= rows.length * MIN_CUT_SHARE) return true;
   // The reader's own mark is not enough while rows still show their amounts (tried on 24 real photo histories,
   // 2026-12-22: a bank app list with a floating button over the cents of a few rows was marked, 4 rows of 23 bare).
   // It counts only when not one row shows an amount.
   return raw.money_cut_off === true && !rows.some((t) => t && numOrNull(t.amount) != null);
};

/** The 13th month and bonuses the reader copied, only when there are any: a payslip without them keeps its old shape. Pure. */
const oneTimeOf = (p: Record<string, unknown>): Pick<Payslip, 'one_time_pay'> => {
   const lines = oneTimeLines(sectionsOf(p.one_time_pay));
   return lines.length ? { one_time_pay: lines } : {};
};

const DOC_TYPES = new Set(['gcash_history', 'maya_history', 'bank_statement', 'payslip', 'remittance', 'business_permit', 'gig_earnings', 'seller_payout', 'freelance_earnings', 'sss_contributions', 'other']);

/** The mark on one answer: also when the reader calls the page unreadable, unless that is for a blurry or dark photo. Pure. */
const cutOffMark = (raw: Record<string, unknown>): boolean =>
   moneyCutOff(raw) && (raw.readable !== false || (raw.money_cut_off === true && !/blur|dark|glare|unclear|too small/i.test(String(raw.unreadable_reason ?? ''))));
/** Refused for its cut-off amounts: only a read made with the switch on (paperCutOff.ts) gives this reason with the mark. Pure. */
export const cutOffRefused = (doc: Pick<Extracted, 'readable' | 'unreadable_reason' | 'money_cut_off'> | null | undefined): boolean =>
   doc?.readable === false && doc.money_cut_off === true && doc.unreadable_reason === MONEY_CUT_OFF_REASON;

/**
 * "Outgoing transfer for request ID 123 PHP 800.00" is money that came IN: the words are the sender's (a payout company),
 * and the bank prints a minus on every payment out. Statements with a balance prove it: the balance goes up. The reader
 * believed the word "outgoing". Only when the line prints its amount without a minus; anything else stays as read. Pure.
 */
const PRINTS_AMOUNT = /(?:PHP|₱)\s*\d/i;
const PRINTS_MINUS = /[-\u2212\u2013]\s*(?:PHP|₱)|(?:PHP|₱)\s*[-\u2212\u2013]/i;
export const requestIdIn = (t: Pick<ExtractedTransaction, 'amount' | 'source_text'>): boolean =>
   t.amount < 0 && REQUEST_ID_IN.test(t.source_text) && PRINTS_AMOUNT.test(t.source_text) && !PRINTS_MINUS.test(t.source_text);

/**
 * The bank of a page. A bank history whose name does not show (photoReader.ts PHOTO_NOTE) can only be named from its look,
 * and then we ask the person for the history of a bank that is not theirs. Pure.
 */
const bankOnPage = (raw: Record<string, unknown>): Pick<Extracted, 'institution' | 'institution_guess'> => {
   const institution = strOrNull(raw.institution);
   const guessed = !!institution && raw.doc_type === 'bank_statement' && String(raw.institution_shown ?? '').trim().toLowerCase() === 'no';
   return guessed ? { institution: null, institution_guess: institution } : { institution };
};

/**
 * Make whatever came back match Extracted exactly (JSON mode has no schema). `text`: read from PDF text, where every
 * column is there, so it is never marked as cut off. Pure.
 */
export const normalizeExtracted = (raw: Record<string, unknown>, opts: { scan?: boolean; refuseCutOff?: boolean; text?: boolean } = {}): Extracted => {
   const p = raw.payslip as Record<string, unknown> | null | undefined;
   const cut = opts.text !== true && cutOffMark(raw);
   if (cut && opts.refuseCutOff) return { ...normalizeExtracted({ ...raw, money_cut_off: false, transactions: [] }, opts), readable: false, unreadable_reason: MONEY_CUT_OFF_REASON, money_cut_off: true };
   return {
      readable: raw.readable !== false,
      unreadable_reason: strOrNull(raw.unreadable_reason),
      doc_type: (DOC_TYPES.has(String(raw.doc_type)) ? raw.doc_type : 'other') as Extracted['doc_type'],
      holder_name: strOrNull(raw.holder_name),
      ...bankOnPage(raw),
      currency: strOrNull(raw.currency),
      period_start: strOrNull(raw.period_start),
      period_end: strOrNull(raw.period_end),
      opening_balance: numOrNull(raw.opening_balance),
      closing_balance: numOrNull(raw.closing_balance),
      payslip: p && typeof p === 'object' ? reconcilePayslip({ employer: strOrNull(p.employer), gross_pay: numOrNull(p.gross_pay), total_deductions: numOrNull(p.total_deductions), net_pay: numOrNull(p.net_pay), deduction_sections: sectionsOf(p.deduction_sections), ...payoutOf(p), ...oneTimeOf(p), ...(opts.scan === true ? scanExtrasOf(p) : {}) }) : null,
      fields: arr<Record<string, unknown>>(raw.fields).map((f) => ({
         key: String(f.key ?? ''),
         label: String(f.label ?? f.key ?? ''),
         value: String(f.value ?? ''),
         page: Number(f.page) || 1,
         source_text: String(f.source_text ?? '')
      })),
      transactions: arr<Record<string, unknown>>(raw.transactions)
         .map((t) => ({
            date: String(t.date ?? ''),
            description: String(t.description ?? ''),
            amount: numOrNull(t.amount) ?? NaN,
            balance: numOrNull(t.balance),
            page: Number(t.page) || 1,
            source_text: String(t.source_text ?? ''),
            ...(t.no_line === true ? { no_line: true as const } : {})
         }))
         .filter((t) => Number.isFinite(t.amount))
         .map((t) => (requestIdIn(t) ? { ...t, amount: -t.amount } : t)),
      visual_anomalies: seenAnomalies(arr<unknown>(raw.visual_anomalies).map(String).filter(Boolean)),
      id_numbers: arr<Record<string, unknown>>(raw.id_numbers).map((x) => ({ type: String(x.type ?? '').toLowerCase(), value: String(x.value ?? '') })),
      slips: arr<Record<string, unknown>>(raw.payslips).map((x) => ({
         period_start: strOrNull(x.period_start),
         period_end: strOrNull(x.period_end),
         gross_pay: numOrNull(x.gross_pay),
         net_pay: numOrNull(x.net_pay),
         employer: strOrNull(x.employer),
         frequency: frequencyOf(x.frequency),
         ...(numOrNull(x.total_deductions) != null ? { total_deductions: numOrNull(x.total_deductions) as number, deduction_sections: sectionsOf(x.deduction_sections) } : {}),
         ...oneTimeOf(x)
      })),
      // Only when the reader was asked for it and saw more than one account (ACCOUNTS_NOTE).
      ...(arr<unknown>(raw.page_accounts).length
         ? {
              page_accounts: arr<Record<string, unknown>>(raw.page_accounts)
                 .map((x) => ({ page: Number(x?.page) || 0, institution: strOrNull(x?.institution), currency: strOrNull(x?.currency), holder_name: strOrNull(x?.holder_name) }))
                 .filter((x) => x.page > 0)
           }
         : {}),
      ...(cut ? { money_cut_off: true as const } : {})
   };
};

export type PdfTextItem = { str: string; x: number; y: number; width: number };

/**
 * One page's text items → lines that keep the page layout: items on the same baseline form a line,
 * and each starts at a column proportional to where it sits on the page. Without this, statements
 * that print money in and money out in separate columns (MariBank "Incoming / Outgoing", bank
 * "Debit / Credit") lose which column a number was in, and the AI guessed the sign row by row
 * (the same PDF gave two very different totals, both wrong). Pure.
 */
export const layoutLines = (items: PdfTextItem[], ptPerChar = 4): string => {
   const rows: Array<{ y: number; items: PdfTextItem[] }> = [];
   for (const it of items) {
      if (!it.str.trim()) continue;
      const row = rows.find((r) => Math.abs(r.y - it.y) <= 2);
      if (row) row.items.push(it);
      else rows.push({ y: it.y, items: [it] });
   }
   rows.sort((a, b) => b.y - a.y); // PDF y grows upwards
   return rows
      .map((r) => {
         let line = '';
         for (const it of r.items.sort((a, b) => a.x - b.x)) {
            const col = Math.round(it.x / ptPerChar);
            line += (line ? ' '.repeat(Math.max(1, col - line.length)) : ' '.repeat(Math.max(0, col))) + it.str;
         }
         return line.trimEnd();
      })
      .join('\n');
};

/** PDF → its text layer, page by page, laid out like the page. Scanned PDFs have none; those come back empty. */
export const pdfText = async (bytes: Uint8Array<ArrayBuffer>, password?: string, maxPages?: number) => {
   const pdf = await getDocumentProxy(new Uint8Array(bytes), password ? { password } : undefined);
   try {
      const pages: string[] = [];
      for (let i = 1; i <= Math.min(pdf.numPages, maxPages ?? pdf.numPages); i++) {
         const content = await (await pdf.getPage(i)).getTextContent();
         const items = (content.items as Array<{ str?: string; transform?: number[]; width?: number }>)
            .filter((it) => typeof it.str === 'string' && Array.isArray(it.transform))
            .map((it) => ({ str: it.str as string, x: (it.transform as number[])[4], y: (it.transform as number[])[5], width: it.width ?? 0 }));
         pages.push(layoutLines(items));
      }
      // Leading indentation is the layout; only trim blank lines around the page.
      return pages.map((t) => t.replace(/^\s*\n|\n\s*$/g, ''));
   } catch {
      const { text } = await extractText(pdf, { mergePages: false });
      return (text as string[]).map((t) => t.trim());
   }
};

/** Signs that stand for no letter: control characters, "unknown" and private ones. */
const noLetter = (c: string): boolean => {
   const n = c.codePointAt(0) as number;
   return n < 32 || (n >= 127 && n < 160) || n === 0xfffd || (n >= 0xe000 && n <= 0xf8ff);
};
/**
 * Is a PDF's text layer broken: letters that do not say which letter they are (2026-12-29: a payslip printed with
 * Ghostscript, clear to the eye, its text one letter in five a control character and the others the wrong letters)? One
 * stray sign, or an icon on every line, is not that. A newer Ghostscript calls the same nameless letters little pictures
 * (✁✂✄, up to 60 different ones): many kinds of them, not the same few icons or table lines on every row. Pure.
 */
export const brokenPdfText = (pages: readonly string[]): boolean => {
   const signs = [...pages.join('')].filter((c) => !/[ \t\r\n\u00a0]/.test(c));
   const pictures = signs.filter((c) => /\p{So}/u.test(c));
   const over = (n: number) => signs.length > 40 && n > signs.length * 0.05;
   return over(signs.filter(noLetter).length) || (over(pictures.length) && new Set(pictures).size > 12);
};
/** Longer PDFs with a broken text layer are not looked at page by page: they go to the reader as text, as before. */
export const PICTURE_PDF_PAGES = 12;
export const BROKEN_TEXT_NOTE = 'The text layer inside this file is broken and gives wrong letters and numbers. Read only what you SEE on the page, as on a photo.';

/**
 * Which of these passwords opens this locked PDF (pdf.js checks it), else null. A wrong one throws
 * PasswordException; each try gets its own copy of the bytes (pdf.js may take the buffer).
 */
export const openLockedPdf = async (bytes: Uint8Array, passwords: string[]): Promise<string | null> => {
   for (const password of passwords) {
      try {
         await getDocumentProxy(new Uint8Array(bytes), { password });
         return password;
      } catch {
         // wrong password (or a broken file): try the next one
      }
   }
   return null;
};

/**
 * The page photos inside a scanned PDF (iPhone "Scan Document", scanner apps): each page is usually
 * one JPEG stored as-is (/Filter /DCTDecode), so its bytes can be taken out and read as an image.
 * Pure; returns [] when there are none (e.g. compressed object streams).
 */
export const pdfJpegs = (bytes: Uint8Array, max = 6): Uint8Array[] => {
   const text = new TextDecoder('latin1').decode(bytes);
   const found: Uint8Array[] = [];
   const re = /<<([^]*?)>>\s*stream\r?\n/g;
   for (let m = re.exec(text); m && found.length < max; m = re.exec(text)) {
      const dict = m[1];
      if (!/\/Subtype\s*\/Image/.test(dict) || !/\/Filter\s*\/DCTDecode/.test(dict)) continue;
      const start = m.index + m[0].length;
      const declared = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
      const end = declared ? start + Number(declared[1]) : text.indexOf('endstream', start);
      if (end <= start || end > bytes.length) continue;
      const jpeg = bytes.subarray(start, end);
      // Small images are logos and icons, not pages.
      if (jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg.length > 50_000) found.push(jpeg);
   }
   return found;
};

/** A photo's own full read of its payslip knows the deductions best: they go with it onto the list (payslipSum.ts). Pure. */
const withTotals = (doc: Extracted, slips: Slip[]): Slip[] => {
   const p = doc.payslip;
   const own = p && (p.total_deductions != null || p.one_time_pay?.length) ? slipOf(p, slips) : undefined;
   if (!p || !own) return slips;
   return slips.map((s) =>
      s !== own
         ? s
         : {
              ...s,
              ...(p.total_deductions != null ? { total_deductions: p.total_deductions, deduction_sections: p.deduction_sections ?? [] } : {}),
              ...(p.one_time_pay?.length ? { one_time_pay: p.one_time_pay } : {})
           }
   );
};

// ---- Joining the photos of one history (2026-12-27) ---------------------------------------------------
// Bank apps list the newest row first, and people send the newest screenshot first. Joined in the order they were sent,
// a day that runs over two photos came out back to front: a good row then broke the running balance, was taken for a
// misread copy and thrown away, and the paper was marked "our read can't be trusted" although every row had been read.
// So before joining: every read oldest row first, and the reads in the order of their days; reads of one and the same day
// go by their balances.
type Rows = ExtractedTransaction[];
const rowFollows = (before: ExtractedTransaction | undefined, t: ExtractedTransaction | undefined): boolean =>
   before?.balance != null && t?.balance != null && Math.abs(before.balance + t.amount - t.balance) <= BALANCE_SLACK;

/** One read's rows, turned round when its own balances and days say the newest row is on top. Pure. */
export const oldestRowFirst = (tx: Rows): Rows => {
   let down = 0;
   let up = 0;
   for (let i = 1; i < tx.length; i++) {
      if (tx[i].date > tx[i - 1].date && tx[i - 1].date) return tx;
      if (rowFollows(tx[i - 1], tx[i])) down++;
      if (rowFollows(tx[i], tx[i - 1])) up++;
   }
   return up > down ? [...tx].reverse() : tx;
};

/** Does read b go on where read a stops: its first row follows a's last one, or is a later row of a (an overlap)? Pure. */
const readFollows = (a: Rows, b: Rows): boolean =>
   rowFollows(a[a.length - 1], b[0]) || a.slice(1).some((t) => t.date === b[0]?.date && t.balance != null && t.balance === b[0].balance && t.amount === b[0].amount);

/** The reads of one history in the order things happened. Reads nothing can be said about keep the order they came in. Pure. */
export const readsInOrder = (reads: Rows[]): Rows[] => {
   const items = reads.map((rows) => {
      const tx = oldestRowFirst(rows);
      const days = tx.map((t) => t.date).filter(Boolean).sort();
      return { tx, from: days[0] ?? '', to: days[days.length - 1] ?? '' };
   });
   const sorted = items.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
   const out: Rows[] = [];
   for (let i = 0; i < sorted.length; ) {
      let end = i + 1;
      while (end < sorted.length && sorted[end].from === sorted[i].from && sorted[end].to === sorted[i].to) end++;
      const same = sorted.slice(i, end).map((x) => x.tx);
      while (same.length) {
         const last = out[out.length - 1];
         // What goes on from the read before it; else the one that goes on from none of the others.
         const next = last?.length ? same.findIndex((b) => readFollows(last, b)) : -1;
         const start = next >= 0 ? next : same.findIndex((b) => !same.some((a) => a !== b && readFollows(a, b)));
         out.push(...same.splice(Math.max(0, start), 1));
      }
      i = end;
   }
   return out;
};

/**
 * Several reads of one send (a long history split into batches of screenshots) → one document. Rows
 * that show up twice because screenshots overlap are kept once. Pure.
 */
export const mergeExtracted = (parts: Extracted[]): Extracted => {
   // One page with the amounts cut off refuses the whole send: the other pages must not carry it through (moneyCutOff).
   const cut = parts.find(cutOffRefused);
   if (cut) return cut;
   const read = parts.filter((p) => p.readable);
   if (!read.length) return parts[0];
   const first = <K extends keyof Extracted>(k: K) => read.map((p) => p[k]).find((v) => v !== null && v !== undefined) ?? null;
   const typed = read.map((p) => p.doc_type).filter((t) => t !== 'other');
   // Overlapping screenshots repeat rows, and two reads word a row differently, so a row with a running
   // balance is the same row when date, amount and balance match; without a balance, the wording decides.
   // Only a row ANOTHER page (or another read) already gave is a copy: an overlap repeats a row on the next
   // screenshot. Twice on one page is two real rows (two identical same-day rows on one
   // statement page were once kept once, and the missing row became a red "closing balance doesn't add up").
   const kept = new Map<string, number>();
   const readOf = new Map<ExtractedTransaction, number>();
   const copies: ExtractedTransaction[] = [];
   const joined = readsInOrder(read.map((p) => p.transactions))
      .flatMap((rows, from) => {
         const here = new Map<string, number>();
         return rows.filter((t) => {
            readOf.set(t, from);
            const key = t.balance != null ? `${t.date}|${t.amount}|${t.balance}` : `${t.date}|${t.amount}||${t.description.trim().toLowerCase()}`;
            const onPage = `${t.page}|${key}`;
            const n = (here.get(onPage) ?? 0) + 1;
            here.set(onPage, n);
            if (n <= (kept.get(key) ?? 0)) {
               copies.push(t);
               return false;
            }
            kept.set(key, n);
            return true;
         });
      })
      .sort((a, b) => a.date.localeCompare(b.date))
      // A row read twice from an overlap, with a wrong amount, breaks the running balance where the rows
      // either side of it join up exactly: that row is the misread copy, so it's dropped. Only a row that another read
      // has too (same day, same direction, and the same words, amount or balance) can be a copy.
      .filter((t, i, all) => {
         const prev = all[i - 1];
         const next = all[i + 1];
         if (!prev || !next || prev.balance == null || t.balance == null || next.balance == null) return true;
         const fits = Math.abs(prev.balance + t.amount - t.balance) <= 1;
         const joinsWithout = Math.abs(prev.balance + next.amount - next.balance) <= 1;
         if (fits || !joinsWithout) return true;
         const words = (x: ExtractedTransaction) => x.description.trim().toLowerCase();
         return !all.some(
            (o) =>
               readOf.get(o) !== readOf.get(t) &&
               o.date === t.date &&
               Math.sign(o.amount) === Math.sign(t.amount) &&
               (words(o) === words(t) || o.amount === t.amount || o.balance === t.balance)
         );
      });
   // The balance printed with the newest rows. Two reads of the last day that print different ones: neither is used.
   const lastDay = joined[joined.length - 1]?.date;
   const ends = [...new Set(read.filter((p) => p.closing_balance != null && lastDay && p.transactions.some((t) => t.date === lastDay)).map((p) => p.closing_balance as number))];
   const back = rowsToPutBack(joined, copies, ends.length === 1 ? ends[0] : null);
   const transactions = back.length ? [...joined, ...back].sort((a, b) => a.date.localeCompare(b.date)) : joined;
   // Balances at the ends come from the rows themselves (which read covered which end isn't known).
   const firstRow = transactions[0];
   const lastRow = transactions[transactions.length - 1];
   const dates = read.flatMap((p) => [p.period_start, p.period_end]).filter((d): d is string => Boolean(d)).sort();
   // Several payslips read one by one: the newest whole one, never the numbers of two.
   const withPayslip = read.filter((p) => p.payslip);
   const whole = withPayslip.filter((p) => !halfPayslip(p)).sort((a, b) => (b.period_end ?? '').localeCompare(a.period_end ?? ''));
   const payslip = (whole[0] ?? withPayslip[0])?.payslip ?? null;
   // A page whose payslip the AI did not list still counts as one, with its own days. Photographed twice, it is one.
   const slips = read.flatMap((p) => withTotals(p, p.slips?.length || halfPayslip(p) ? (p.slips ?? []) : slipsOf(p)));
   const institution = first('institution') as string | null;
   const guess = first('institution_guess') as string | null;
   return {
      readable: true,
      unreadable_reason: null,
      doc_type: typed[0] ?? 'other',
      holder_name: first('holder_name') as string | null,
      institution,
      ...(!institution && guess ? { institution_guess: guess } : {}),
      currency: first('currency') as string | null,
      period_start: dates[0] ?? null,
      period_end: dates[dates.length - 1] ?? null,
      opening_balance: firstRow?.balance != null ? round2(firstRow.balance - firstRow.amount) : read[0].opening_balance,
      closing_balance: lastRow?.balance != null ? lastRow.balance : read[read.length - 1].closing_balance,
      payslip,
      fields: read.flatMap((p) => p.fields),
      transactions,
      visual_anomalies: [...new Set(read.flatMap((p) => p.visual_anomalies))],
      id_numbers: read.flatMap((p) => p.id_numbers ?? []),
      slips: slipsOnce(slips, (s) => JSON.stringify([s.period_start, s.period_end, s.gross_pay, s.net_pay])),
      ...(back.length ? { rows_put_back: back.length } : {}),
      ...(parts.some((p) => p.money_cut_off) ? { money_cut_off: true as const } : {})
   };
};

// Income questions (intakeRead.ts): a bill is read for its amount and how late it is, not as proof of income.
export const BILL_NOTE = `

THIS UPLOAD IS A BILL (electricity, water, internet or phone), sent to show the person's monthly costs, not proof of income. For this upload only the "not proof of income" rule does not apply: read it (readable true when you can read it), doc_type other, transactions empty, and put these in fields (value as plain text, numbers without commas): {"key": "amount_due", "value": the total amount due}, {"key": "due_date", "value": the due date as YYYY-MM-DD}, {"key": "months_late", "value": how many months are unpaid or overdue as printed (a previous unpaid balance, arrears, a disconnection notice), 0 when none is shown}, {"key": "this_month", "value": only the charges of this bill's own month or period, when printed apart (Current Charges, Charges for this billing period)}, {"key": "unpaid_before", "value": what is still unpaid from older bills, when printed (Previous Balance, Arrears, Remaining Balance from previous bill), after payments already taken off, 0 when the bill shows none}, {"key": "account_name", "value": the name on the bill}. Leave this_month or unpaid_before out when the bill does not print it, never work it out yourself.`;

// document_scans setting on (documentScans.ts): payslips also give every deduction line, a printed hire date and the
// year-to-date gross, for the follow-up questions and the "4+ months in this job" check. Payslip keys only; the
// arithmetic checks never read them.
export const SCAN_NOTE = `

PAYSLIPS ONLY (skip this for any other document): inside "payslip" add four more keys. "deduction_lines": EVERY single deduction line exactly as printed, one entry per line, with its own amount: [{"label": "SSS Contribution", "amount": 450}, {"label": "SSS Loan", "amount": 1200}, {"label": "Withholding Tax", "amount": 300}]. List the lines themselves, not only the block subtotals (deduction_sections keeps the subtotals as before). "hire_date": the date hired / employment date / date started as YYYY-MM-DD when one is printed, else null. "ytd_gross": the year-to-date gross pay when printed, else null. "undeducted": some payslips have a separate list of loans or obligations that were due but NOT taken from this pay ("Undeducted Obligations", "Not Deducted", "Insufficient Net Pay"): every line of it in the same shape as deduction_lines, and never in deduction_lines, deduction_sections or total_deductions; [] when there is none. Copy what is printed, never guess.`;

/**
 * The extra system text for one read: the bill note, the caller's note, then SCAN_NOTE (only when scan is on).
 * With scan off this is exactly what was sent before document_scans existed. Pure.
 */
export const readerNote = (opts: { bill?: boolean; note?: string; scan?: boolean } = {}): string =>
   (opts.bill ? BILL_NOTE : '') + (opts.note ?? '') + (opts.scan === true ? SCAN_NOTE : '');

/**
 * The reader's whole system prompt: SYSTEM, the extra notes, then (income_definitions on) the definitions. Off is
 * exactly SYSTEM + extraSystem, as before. Pure.
 */
export const readerSystem = (extraSystem = '', definitions = false): string => readerKeepsItsPrompt(SYSTEM + extraSystem, definitions === true);

/**
 * A statement's daily interest table read as transactions (2026-12-13: a bank statement's "Interest (gross …,
 * withholding tax …)" lines from a table after the list, each carrying that day's balance, on a statement whose
 * transaction list prints no balance at all; they double-counted the interest and gave a made-up "running balance
 * doesn't add up"). The mark of the table: the ONLY rows with a balance are 3+ interest rows under one peso, while
 * the real rows have none. A wallet that posts daily interest as real rows (Maya) prints a balance on every row, so
 * it is left alone. Pure.
 */
export const dropInterestTable = (doc: Extracted): Extracted => {
   const withBalance = doc.transactions.filter((t) => t.balance != null);
   if (withBalance.length < 3 || withBalance.length === doc.transactions.length) return doc;
   const isTableLine = (t: ExtractedTransaction) => /^\s*(net |gross |daily )?interest\b/i.test(t.description) && Math.abs(t.amount) < 1;
   if (!withBalance.every(isTableLine)) return doc;
   return { ...doc, transactions: doc.transactions.filter((t) => t.balance == null) };
};

/** The payslips on the list that say how much. Pure. */
const paidSlips = (doc: Pick<Extracted, 'slips'>): Slip[] => (doc.slips ?? []).filter((s) => (s.net_pay ?? 0) > 0 || (s.gross_pay ?? 0) > 0);

/**
 * The payslip must be one of the papers sent (two half-month payslips once came back as one, with a take-home pay
 * printed on neither). The reader also lists every payslip by itself; when its
 * "payslip" is none of them, the newest on the list is used instead. That list has no deductions, so none are given
 * rather than the mixed ones. Pure.
 */
export const onePayslip = (doc: Extracted): Extracted => {
   const p = doc.payslip;
   const slips = paidSlips(doc);
   if (doc.doc_type !== 'payslip' || !p || slips.length < 2 || slipOf(p, slips)) return doc;
   const newest = slips.filter((s) => s.net_pay != null).sort((a, b) => (b.period_end ?? '').localeCompare(a.period_end ?? ''))[0];
   if (!newest) return doc;
   const { one_time_pay: _notIts, ...rest } = p;
   return {
      ...doc,
      payslip: {
         ...rest,
         ...(newest.one_time_pay?.length ? { one_time_pay: newest.one_time_pay } : {}),
         employer: newest.employer ?? p.employer,
         gross_pay: newest.gross_pay,
         net_pay: newest.net_pay,
         total_deductions: null,
         deduction_sections: [],
         ...(p.deduction_lines ? { deduction_lines: [] } : {}),
         ...(p.undeducted ? { undeducted: [] } : {}),
         ...(p.pay_date ? { pay_date: null } : {})
      }
   };
};

const extract = async (apiKey: string, files: LoadedFile[], extraSystem = '', open: PdfOpen = {}): Promise<Extracted> => {
   const { page_accounts: _pages, ...doc }: Extracted = onePayslip(dropInterestTable(await extractOnce(apiKey, files, extraSystem, open)));
   // Any payslip of the send, not only the newest (payslipSum.ts).
   const off = slipsOff(doc);
   if (doc.doc_type !== 'payslip' || !doc.payslip || !off.length) return doc;
   // Doesn't add up: one more read of the payslip alone before the team sees "edited?" (~1¢, rare).
   const again = await extractOnce(apiKey, files, extraSystem + PAYSLIP_RECHECK_NOTE, open).catch((err) => {
      // Waiting for Claude's batch is not a failed second look: the whole read waits for it (claudeLine.ts).
      if (waitsForClaude(err instanceof Error ? err.message : String(err))) throw err;
      console.error('payslip recheck failed', err instanceof Error ? err.message : err);
      return null;
   });
   const twice = again ? sameOff(off, slipsOff(again)) : [];
   return {
      ...doc,
      ...(payslipAddsUp(doc.payslip) === false ? { payslip: pickRecheckedPayslip(doc.payslip, again?.payslip ?? null) } : {}),
      ...(twice.length ? { sums_off: twice } : {})
   };
};

/**
 * A history with the days nobody can see on it, each account on its own (photoGaps.ts): the stretches its photos leave out
 * (`photos`: not when a PDF was read with them, its dates are not known apart), and a statement's missing end. None = the
 * same read. Pure.
 */
export const withUnseen = (doc: Extracted, dates?: ReadonlyMap<number, Range>, photos = true): Extracted => {
   const mark = <T extends Pick<Extracted, 'doc_type' | 'transactions'>>(d: T): T => {
      if (!HISTORY_TYPES.has(d.doc_type)) return d;
      const tail = tailCut(d);
      const unseen = [...(photos ? photoGaps(d.transactions, dates) : []), ...(tail ? [tail] : [])];
      return unseen.length ? { ...d, unseen } : d;
   };
   const main = mark(doc);
   return main.accounts?.length ? { ...main, accounts: main.accounts.map(mark) } : main;
};

/** The picture on a page, or null for a page of PDF text. Pure. */
const photoOn = (page: ChatPart[], name: string, note?: string): PagePhoto | null => {
   const url = page.flatMap((p) => (p.type === 'image_url' ? [p.image_url.url] : []))[0];
   const m = url?.match(/^data:([^;]+);base64,/);
   return url && m ? { name, mime: m[1], data: url.slice(m[0].length), ...(note ? { note } : {}) } : null;
};
/** A picture read alone is one page of the send, whatever number the model gave it. Pure. */
const onPage = (doc: Extracted, page: number): Extracted => ({
   ...doc,
   transactions: doc.transactions.map((t) => ({ ...t, page })),
   fields: doc.fields.map((f) => ({ ...f, page }))
});
/** A payslip whose other half may be on the next photo. */
const halfPayslip = (doc: Extracted): boolean => !!doc.payslip && (doc.payslip.gross_pay == null || doc.payslip.net_pay == null);

/** For the second look at a photo whose rows don't add up. */
export const BROKEN_ROWS_NOTE = `

THIS PICTURE WAS READ ONCE ALREADY and the running balance did not follow from row to row: a row was skipped or a digit was misread. Go through it again line by line from top to bottom. Rows that look the same (same name, same amount) are separate rows: list every one of them. Copy what is printed; never change a number to make it add up.`;
/** Rows of one photo that don't follow from the row before (either direction, signs repaired from the balance first). Pure. */
export const rowsBroken = (doc: Extracted): number =>
   doc.readable && HISTORY_TYPES.has(doc.doc_type) ? balanceBreakRefs(signsFromBalance(oldestRowFirst(doc.transactions)).transactions).length : 0;
/** The second read only when it adds up better and lost no row. Pure. */
export const betterRows = (first: Extracted, again: Extracted): Extracted =>
   again.readable && !cutOffRefused(again) && again.doc_type === first.doc_type && again.transactions.length >= first.transactions.length && rowsBroken(again) < rowsBroken(first) ? again : first;

/**
 * Neighbouring picture pages, read by the photo reader: each picture alone, as tested. A payslip can run over two
 * photos, so when one comes back half (or doesn't add up: the recheck) up to three are read together. Any picture not
 * read = the whole read throws; half a history is never handed on.
 */
const readPhotos = async (reader: PhotoReader, photos: PagePhoto[], from: number, extraSystem: string, open: PdfOpen, pdfPage: (page: number) => boolean): Promise<Extracted[]> => {
   // A second look that got no answer is given up, and the first read stands. Not when it waits for Claude's batch
   // (claudeLine.ts): then the whole read waits, so Claude's papers get the same second looks Gemini's do.
   const noAnswer = <T,>(instead: T) => (err: unknown): T => {
      if (waitsForClaude(err instanceof Error ? err.message : String(err))) throw err;
      return instead;
   };
   const today = manilaToday();
   const checkDates = (await reader.dates?.()) === true;
   const opts = { system: readerSystem(extraSystem + PHOTO_NOTE + (checkDates ? dateLinesNote(extraSystem) : ''), open.definitions), feature: open.feature ?? 'income_read' };
   const norm = (raw: Record<string, unknown>): Extracted => {
      open.onRaw?.(raw, false);
      const { page_accounts: _alone, ...doc } = normalizeExtracted(raw, { scan: extraSystem.includes(SCAN_NOTE), refuseCutOff: open.refuseCutOff });
      return checkDates && HISTORY_TYPES.has(doc.doc_type) ? { ...doc, transactions: markDates(doc.transactions, raw.date_lines, today) } : doc;
   };
   // A day that is not printed where the reader took it from: that picture is looked at once more, for its dates only
   // (historyDates.ts). No answer in time = the mark stays, and the read is kept as it is.
   const datesTwice = (docs: Extracted[]): Promise<Extracted[]> =>
      Promise.all(
         docs.map(async (doc, i) => {
            if (!anyUnsure(doc.transactions)) return doc;
            const look = await reader.read([photos[i]], { system: dateLookPrompt, feature: 'history_dates' }).then((r) => r[0]).catch(noAnswer(null));
            return { ...doc, transactions: settleDates(doc.transactions, look) };
         })
      );
   const few = photos.length > 1 && photos.length <= 3;
   const together = async () => [pagesInSend(norm((await reader.read(photos, { ...opts, together: true }))[0]), from, photos.length)];
   if (few && extraSystem.includes(PAYSLIP_RECHECK_NOTE)) return together();
   const first = (await reader.read(photos, opts)).map((raw, i) => onPage(norm(raw), from + i + 1));
   const unread = (doc: Extracted, i: number) => open.refuseUnread === true && !cutOffRefused(doc) && photoUnread(doc, pdfPage(from + i));
   // A clear photo that is not proof of income: nothing to count, but it goes on the read (left_out).
   const seen = (doc: Extracted, i: number): Extracted =>
      open.refuseUnread !== true || doc.readable || cutOffRefused(doc) || pdfPage(from + i) ? doc : { ...doc, left_out: [{ page: from + i + 1, what: doc.unreadable_reason ?? 'not proof of income', ...(doc.doc_type !== 'other' ? { paper: true as const } : {}) }] };
   // A photo it can't read is read once more before the send is refused for it. No second answer (no time left, AI down):
   // the first one stands.
   const alone = await Promise.all(
      first.map(async (doc, i) => {
         if (!unread(doc, i)) return seen(doc, i);
         const again = await reader.read([photos[i]], opts).then((raws) => onPage(norm(raws[0]), from + i + 1)).catch(noAnswer(doc));
         return unread(again, i) ? { ...again, photo_unread: from + i + 1 } : seen(again, i);
      })
   );
   // One photo whose own rows don't follow from each other: a row was skipped or misread, so it is read once more, and the
   // better of the two is kept. No answer in time: the first one stands, with its flag for the team.
   const settled = await Promise.all(
      alone.map(async (doc, i) => {
         if (!rowsBroken(doc)) return doc;
         const again = await reader.read([photos[i]], { ...opts, system: opts.system + BROKEN_ROWS_NOTE }).then((raws) => onPage(norm(raws[0]), from + i + 1)).catch(noAnswer(null));
         return again ? betterRows(doc, again) : doc;
      })
   );
   // A refused page is an answer about this send: a second read of all the photos as one payslip must not lose it.
   if (!few || alone.some((d) => cutOffRefused(d) || d.photo_unread) || !alone.some(halfPayslip)) return datesTwice(settled);
   const joined = await together();
   // Each photo read alone has said what take-home pay is printed on it: a joint read that gives another one mixed papers.
   const printed = alone.flatMap((d) => [d.payslip?.net_pay, ...(d.slips ?? []).map((s) => s.net_pay)]).filter((n): n is number => n != null);
   const net = joined[0].payslip?.net_pay;
   return net != null && printed.length && !printed.some((n) => Math.abs(n - net) <= 1) ? settled : joined;
};

/** The longest scanned PDF handed to the photo reader whole (PdfOpen.wholePdf): a bill is one or two pages. */
export const WHOLE_PDF_PAGES = 4;

const extractOnce = async (apiKey: string, files: LoadedFile[], extraSystem = '', open: PdfOpen = {}): Promise<Extracted> => {
   // One entry per page (a screenshot, a PDF page's text, a scanned page's photo), each already
   // labelled with its page number across the whole send.
   const pages: Array<{ parts: ChatPart[]; file: number; pdf: boolean; note?: string }> = [];
   const unreadable: string[] = [];
   for (const [file, f] of files.entries()) {
      if (f.mime === 'application/pdf') {
         const password = open.passwords?.[f.name] ?? f.password;
         const texts = await pdfText(f.bytes, password, open.maxPages).catch(() => [] as string[]);
         // A broken text layer: the photo reader looks at the pages, one at a time, before anybody is asked to send it again.
         const looks = open.photoReader && texts.length <= PICTURE_PDF_PAGES && brokenPdfText(texts) ? await onePagePdfs(f.bytes, password, texts.length) : null;
         if (looks) {
            for (const page of looks) {
               pages.push({
                  file,
                  pdf: true,
                  note: BROKEN_TEXT_NOTE,
                  parts: [
                     { type: 'text', text: `--- page ${pages.length + 1} (from ${f.name}, the page itself) ---` },
                     { type: 'image_url', image_url: { url: `data:application/pdf;base64,${toBase64(page)}`, detail: 'high' } }
                  ]
               });
            }
            continue;
         }
         if (texts.some((t) => t.length > 40)) {
            for (const t of texts) pages.push({ file, pdf: true, parts: [{ type: 'text', text: `--- page ${pages.length + 1} (from ${f.name}, PDF text) ---\n${t}` }] });
            continue;
         }
         // No text: a scan. Read the page photos inside it instead.
         const scans = pdfJpegs(f.bytes);
         if (!scans.length && open.wholePdf && open.photoReader && texts.length > 0 && texts.length <= WHOLE_PDF_PAGES) {
            pages.push({
               file,
               pdf: true,
               parts: [
                  { type: 'text', text: `--- page ${pages.length + 1} (from ${f.name}, scanned PDF) ---` },
                  { type: 'image_url', image_url: { url: `data:application/pdf;base64,${toBase64(f.bytes)}`, detail: 'high' } }
               ]
            });
            continue;
         }
         if (!scans.length) {
            unreadable.push(f.name);
            continue;
         }
         for (const jpeg of scans) {
            pages.push({
               file,
               pdf: true,
               parts: [
                  { type: 'text', text: `--- page ${pages.length + 1} (from ${f.name}, scanned page) ---` },
                  { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${toBase64(jpeg)}`, detail: 'high' } }
               ]
            });
         }
      } else {
         pages.push({
            file,
            pdf: false,
            parts: [
               { type: 'text', text: `--- page ${pages.length + 1} (${f.name}, image) ---` },
               { type: 'image_url', image_url: { url: `data:${f.mime};base64,${toBase64(f.bytes)}`, detail: 'high' } }
            ]
         });
      }
   }
   // Only throw when nothing at all could be read; one bad PDF shouldn't sink the others. With unread_photo_blocks on it
   // does: a file we can't read is asked for again, never left out.
   if (!pages.length || (open.refuseUnread && unreadable.length)) throw new Error(`${unreadable.join(', ')} is a scanned PDF with no text — ask for screenshots`);

   // Did Claude's batch read any page of this send (claudeLine.ts)?
   let claudeRead = false;
   const read = (batch: ChatPart[][], of: string, system: string) =>
      deepseekJson<Record<string, unknown>>(
         apiKey,
         readerSystem(system, open.definitions),
         [...batch.flat(), { type: 'text', text: `Read ${of} as one person's proof of income. Keep the page numbers printed above each page. Reply in json.` }],
         16000,
         {
            feature: open.feature ?? 'income_read',
            ...(open.batchTimeoutMs ? { timeoutMs: open.batchTimeoutMs } : {}),
            ...(open.line ? { line: true, onModel: (model: string) => void (model === CLAUDE_MODEL && (claudeRead = true)) } : {})
         }
      ).then((raw) => {
         const text = !batch.flat().some((p) => p.type === 'image_url');
         open.onRaw?.(raw, text);
         return normalizeExtracted(raw, { scan: extraSystem.includes(SCAN_NOTE), refuseCutOff: open.refuseCutOff, text });
      });

   const readBatch = async (from: number, batch: ChatPart[][], system: string): Promise<Extracted[]> => {
      try {
         const doc = await read(batch, `pages ${from + 1}–${from + batch.length} of ${pages.length} (the others are read separately)`, system);
         // The model may count pages from 1 again within a batch: put them back in the whole send's numbering.
         return [pagesInSend(doc, from, batch.length)];
      } catch (err) {
         if (err instanceof Error && err.message === TOO_LONG && batch.length >= 2) {
            return (await Promise.all(batch.map((page, j) => readBatch(from + j, [page], system)))).flat();
         }
         if (!open.onPagesFailed) throw err;
         console.warn('income read: pages left out', from + 1, batch.length, err instanceof Error ? err.message.slice(0, 120) : err);
         open.onPagesFailed(batch.length);
         return [];
      }
   };
   // Up to 3 pages: one read, so the model sees them together. More (a long history, many screenshots
   // full of rows) can run past one answer's length (Nov 11: 5 GoTyme screenshots), so read 2 pages
   // at a time, all at once, splitting a batch that is still too long; then merge the rows.
   const nameOn = (page: number) => files[pages[page].file].name;
   const photosOf = (from: number, run: ChatPart[][]) => run.map((parts, i) => (open.photoReader ? photoOn(parts, nameOn(from + i), pages[from + i].note) : null));
   const readRun = async (from: number, run: ChatPart[][], system: string): Promise<{ docs: Extracted[]; whole: boolean }> => {
      const photos = photosOf(from, run).filter((p): p is PagePhoto => p !== null);
      if (open.photoReader && photos.length === run.length) {
         const docs = await readPhotos(open.photoReader, photos, from, system, open, (page) => pages[page]?.pdf === true);
         return { docs, whole: docs.length === 1 };
      }
      if (run.length <= 3) {
         try {
            const alone = run.length === pages.length;
            const of = alone ? `these ${run.length} page(s)` : `pages ${from + 1}–${from + run.length} of ${pages.length} (the others are other files, read separately)`;
            return { docs: [pagesInSend(await read(run, of, system), from, run.length)], whole: true };
         } catch (err) {
            if (!(err instanceof Error) || err.message !== TOO_LONG || run.length < 2) throw err;
         }
      }
      const batches: Array<Promise<Extracted[]>> = [];
      for (let i = 0; i < run.length; i += 2) batches.push(readBatch(from + i, run.slice(i, i + 2), system));
      return { docs: (await Promise.all(batches)).flat(), whole: false };
   };

   const photoPages = photosOf(0, pages.map((p) => p.parts)).map((p) => p !== null);
   /** The send with the photo reader's name on it, when it read any of it. */
   const gemini = await geminiOnly();
   const signed = (doc: Extracted): Extracted =>
      claudeRead || open.photoReader?.model === CLAUDE_MODEL
         ? { ...doc, read_by: CLAUDE_MODEL }
         : gemini
           ? { ...doc, read_by: GEMINI_MODEL }
           : open.photoReader && photoPages.some(Boolean)
             ? { ...doc, read_by: open.photoReader.model }
             : doc;
   /** Pictures and PDF text in one send have different readers: each stretch of neighbours goes to its own. */
   const readAll = async (): Promise<{ docs: Extracted[]; whole: boolean }> => {
      const starts = photoPages.flatMap((photo, i) => (i === 0 || photo !== photoPages[i - 1] ? [i] : []));
      const runs = await Promise.all(starts.map((at, i) => readRun(at, pages.slice(at, starts[i + 1]).map((p) => p.parts), extraSystem)));
      return runs.length === 1 ? runs[0] : { docs: runs.flatMap((r) => r.docs), whole: false };
   };

   /** The send refused for a photo nobody could read, or null. Cut-off amounts have their own refusal (mergeExtracted). */
   const unreadSend = (docs: Extracted[]): Extracted | null => {
      const bad = docs.find((d) => d.photo_unread);
      if (!bad || docs.some(cutOffRefused)) return null;
      return signed({
         ...bad,
         readable: false,
         unreadable_reason: unreadReason(bad.photo_unread as number, pages.length, bad.unreadable_reason),
         // What the send is, from the photos that could be read.
         doc_type: docs.map((d) => d.doc_type).find((t) => t !== 'other') ?? bad.doc_type,
         transactions: [],
         payslip: null
      });
   };
   /** The clear photos that are not proof of income go on the read, so nobody has to wonder where they went. */
   const withLeftOut = (doc: Extracted, docs: Extracted[]): Extracted => {
      const left = docs.flatMap((d) => d.left_out ?? []);
      return left.length && doc.readable ? { ...doc, left_out: left } : doc;
   };

   if (!open.splitAccounts || files.length < 2) {
      const { docs, whole } = await readAll();
      if (!docs.length) throw new Error('no page could be read in time');
      const refused = unreadSend(docs);
      if (refused) return refused;
      const doc = whole ? docs[0] : mergeExtracted(docs);
      return signed(withLeftOut(withUnseen(doc, undefined, !pages.some((p) => p.pdf)), docs));
   }
   // Two accounts in one send must never be read as one history (docAccounts.ts): every PDF on its own, the photos
   // together in runs of neighbouring pages (the reader says which account each photo shows).
   const numbered = pages.map((p, i) => ({ ...p, at: i }));
   // The photo reader reads each photo alone, so its answers are one account each already.
   const photoNote = !open.photoReader && numbered.filter((p) => !p.pdf).length > 1 ? ACCOUNTS_NOTE : '';
   // The dates of every page read as a file of its own: a PDF, or a photo with no photo next to it.
   const dates = new Map<number, Range>();
   const reads = await Promise.all(
      pageGroups(numbered).flatMap((group) => {
         const runs: Array<typeof group> = [];
         for (const p of group) {
            const last = runs[runs.length - 1];
            if (last && last[last.length - 1].at === p.at - 1) last.push(p);
            else runs.push([p]);
         }
         return runs.map(async (run): Promise<ReadPart[]> => {
            const { docs } = await readRun(run[0].at, run.map((p) => p.parts), extraSystem + (run[0].pdf ? '' : photoNote));
            if (run[0].pdf || run.length === 1) {
               const range = datesOf(docs);
               if (range) for (const p of run) dates.set(p.at + 1, range);
            }
            return docs.map((doc) => ({ doc, file: run[0].pdf ? run[0].file : null }));
         });
      })
   );
   const parts = reads.flat();
   if (!parts.length) throw new Error('no page could be read in time');
   const refused = unreadSend(parts.map((p) => p.doc));
   if (refused) return refused;
   const joined = withUnseen(
         splitAccounts(
            parts,
            (docs) => dropInterestTable(mergeExtracted(docs)),
            (d) => monthlyIncomeUsd(d, computeMetrics(d))
         ),
         dates
   );
   return signed(withLeftOut(joined, parts.map((p) => p.doc)));
};

/** The most likely reason for money that is out of the ordinary, from the rows of one history in pesos. Pure. */
const oddMoneyReason = (doc: Extracted, m: Metrics): MoneyReason | null =>
   doc.doc_type !== 'payslip' && (doc.currency ?? 'PHP').toUpperCase() === 'PHP' && oddMoney(m.monthly_in, m.wallet)
      ? moneyReason(doc.transactions, { php: notIncomeRows(doc.transactions).find((n) => n.kind === 'own_account')?.total, holder: doc.holder_name })
      : null;

/** What the pre-screening (no account yet, _shared/preScreening.ts) keeps from a proof-of-income read. */
export type IncomeProofRead = {
   readable: boolean;
   /** Pre-screening (Gemini): 2 of the 3 reads say the file was made by an AI generator. */
   ai_made?: boolean;
   problem: string | null;
   doc_type: Extracted['doc_type'] | null;
   holder_name: string | null;
   institution: string | null;
   currency: string | null;
   period_start: string | null;
   period_end: string | null;
   months_covered: number | null;
   transactions: number;
   monthly_in: number | null;
   /** The part of monthly_in that is loans paid out to them: never income at sign-up (intakeRead.intakeMonthlyPhp). Absent = a payslip, or read before 2026-12-27. */
   loans_in?: number;
   monthly_income_usd: number | null;
   net_pay: number | null;
   /** Payslip only: pay before deductions, the deductions, and who pays them (2026-11-30). */
   gross_pay?: number | null;
   total_deductions?: number | null;
   /** 13th month and bonuses on it, already left out of net_pay and gross_pay. Absent = none. */
   one_time_pay?: number;
   employer?: string | null;
   /** How stable the pay looks, from the document only (jobStability). */
   job?: JobStability['kind'] | null;
   /** What the monthly income figure stands on, in words (incomeBasis), and the wallet's picture (2026-12-13). */
   income_basis?: string | null;
   wallet?: WalletRead | null;
   /** Money that does not look like pay: the most likely reason (moneyReason.ts, 2026-12-22). */
   money?: MoneyReason | null;
   /** Most of the money out goes in transfers with no name on them (noNameTransfers.ts, 2026-12-28). Absent = not so. */
   no_name_out?: NoNameOut;
   warnings: string[];
};

/**
 * Reads proof-of-income files the same way /documents does (images as images, PDFs by their text or
 * scanned pages), without an income_documents row, a user, or any message. Never throws: a file it
 * can't open comes back as readable=false with the reason.
 */
export const readIncomeProof = async (
   apiKey: string,
   files: Array<{ name: string; mime: string; bytes: Uint8Array<ArrayBuffer>; password?: string }>,
   opts: { definitions?: boolean; photoReader?: PhotoReader; refuseCutOff?: boolean; refuseUnread?: boolean } = {}
): Promise<IncomeProofRead> =>
   (
      await readIncomeDoc(apiKey, files, {
         ...(opts.definitions === true ? { definitions: true } : {}),
         ...(opts.photoReader ? { photoReader: opts.photoReader } : {}),
         ...(opts.refuseCutOff ? { refuseCutOff: true } : {}),
         ...(opts.refuseUnread ? { refuseUnread: true } : {})
      })
   ).read;

/**
 * readIncomeProof plus the rows it read (the income questions work out betting and senders from them). `failed`: the read
 * broke on our side (AI down, no credit, no answer), not their file; a PDF with nothing in it to read is their file.
 */
export const readIncomeDoc = async (
   apiKey: string,
   files: Array<{ name: string; mime: string; bytes: Uint8Array<ArrayBuffer>; password?: string }>,
   opts: { bill?: boolean; note?: string; scan?: boolean } & PdfOpen = {}
): Promise<{ read: IncomeProofRead; doc: Extracted | null; failed?: true }> => {
   const warnings: string[] = [];
   const loaded: LoadedFile[] = [];
   let cantOpen: string | null = null;
   for (const f of files) {
      const markers = fileMarkers(f.bytes);
      if (markers.aiLabel) warnings.push(`${f.name} is ${markers.aiLabel}`);
      if (markers.generator) warnings.push(`${f.name} carries a ${markers.generator} tag`);
      if (f.mime === 'application/pdf') {
         if (readPdfInfo(f.bytes).encrypted && !opts.passwords?.[f.name] && !f.password && !(await opensWith(f.bytes, ''))) {
            warnings.push(`${f.name} is a password-protected PDF`);
            continue;
         }
      } else if (!IMAGE_TYPES.has(f.mime)) {
         warnings.push(`${f.name}: file type the AI can’t open`);
         cantOpen ??= f.name;
         continue;
      }
      loaded.push(f);
   }
   const empty = (problem: string): IncomeProofRead => ({
      readable: false,
      problem,
      doc_type: null,
      holder_name: null,
      institution: null,
      currency: null,
      period_start: null,
      period_end: null,
      months_covered: null,
      transactions: 0,
      monthly_in: null,
      monthly_income_usd: null,
      net_pay: null,
      gross_pay: null,
      total_deductions: null,
      employer: null,
      job: null,
      warnings
   });
   if (!loaded.length) return { read: empty('no file the AI can open'), doc: null };
   if (cantOpen && opts.refuseUnread) return { read: empty(`${cantOpen} cannot be read: file type the AI can’t open`), doc: null };
   let doc: Extracted;
   try {
      // Every payslip is listed by itself, so two are never handed on as one (onePayslip). A note of its own keeps its own words.
      doc = await extract(apiKey, loaded, readerNote(opts.bill || opts.note !== undefined ? opts : { ...opts, note: PAYSLIP_LIST_NOTE }), {
         passwords: opts.passwords,
         maxPages: opts.maxPages,
         feature: opts.feature,
         ...(opts.batchTimeoutMs ? { batchTimeoutMs: opts.batchTimeoutMs } : {}),
         ...(opts.onPagesFailed ? { onPagesFailed: opts.onPagesFailed } : {}),
         ...(opts.splitAccounts ? { splitAccounts: true } : {}),
         ...(opts.photoReader ? { photoReader: opts.photoReader } : {}),
         ...(opts.wholePdf ? { wholePdf: true } : {}),
         ...(opts.refuseCutOff ? { refuseCutOff: true } : {}),
         ...(opts.refuseUnread ? { refuseUnread: true } : {}),
         ...(opts.onRaw ? { onRaw: opts.onRaw } : {}),
         ...(opts.definitions === true ? { definitions: true } : {})
      });
   } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      return { read: empty(why.slice(0, 200)), doc: null, ...(/is a scanned PDF with no text/.test(why) ? {} : { failed: true as const }) };
   }
   if (!doc.readable) return { read: empty(doc.unreadable_reason ?? 'could not read it'), doc };
   // Several payslips: a whole month is added up from them; until then only the newest counts, over its own days.
   const several = paidSlips(doc).length > 1;
   const month = several ? monthOfPay(doc, []) : null;
   const metrics = withPayMonth(computeMetrics(several ? { ...doc, ...slipPeriod(doc) } : doc), month);
   const added = month?.status === 'full' && month.count > 1 && month.gross != null && month.net != null ? month : null;
   const noName = noNameOut(doc);
   const read: IncomeProofRead = {
      readable: true,
      problem: null,
      doc_type: doc.doc_type,
      holder_name: doc.holder_name,
      institution: doc.institution,
      currency: doc.currency,
      period_start: doc.period_start,
      period_end: doc.period_end,
      months_covered: metrics.months_covered,
      transactions: metrics.transaction_count,
      monthly_in: round2(metrics.monthly_in),
      ...(doc.doc_type === 'payslip' ? {} : { loans_in: loansMonthly(metrics) }),
      monthly_income_usd: monthlyIncomeUsd(doc, metrics),
      net_pay: metrics.net_pay,
      gross_pay: metrics.gross_pay ?? null,
      ...(metrics.one_time_pay ? { one_time_pay: metrics.one_time_pay } : {}),
      total_deductions: added ? round2(added.gross! - added.net!) : (doc.payslip?.total_deductions ?? null),
      employer: doc.payslip?.employer ?? null,
      job: jobStability(doc, metrics).kind,
      income_basis: incomeBasis(doc, metrics),
      wallet: walletNotable(metrics.wallet) ? metrics.wallet : null,
      money: oddMoneyReason(doc, metrics),
      ...(noName ? { no_name_out: noName } : {}),
      warnings: [...warnings, ...doc.visual_anomalies.map((a) => `looks edited: ${a}`)].slice(0, 8)
   };
   return { read, doc };
};

// repayChance: the AI's 0–100 estimate that they repay this loan in full by the due date (George
// 2026-11-21: save a real prediction so the weekly report can check the AI against what happened).
export type AiOpinion = {
   verdict: 'lend' | 'maybe' | 'decline';
   note: string;
   ask: string[];
   repayChance?: number | null;
   reasons?: string[];
   /** Concrete things that don't fit across their sources (job typed, job photo, answers, call, document, ID). */
   mismatches?: string[];
};
/** Several opinions on the same send, combined into one direction. */
export type AiDirection = {
   direction: 'LEND' | 'LEAN LEND' | 'MAYBE' | 'LEAN DECLINE' | 'DECLINE';
   votes: AiOpinion['verdict'][];
   note: string;
   ask: string[];
   /** Average of the reads' chances (0–100), or null when none gave one. */
   repayChance: number | null;
   /** Up to 2 short reasons, from the read closest to that average. */
   reasons: string[];
   /** Story mismatches, only when most reads found some (one jumpy read can't flag anyone). */
   mismatches: string[];
};

const VOTE: Record<AiOpinion['verdict'], number> = { lend: 1, maybe: 0, decline: -1 };

/**
 * One reading of the evidence can swing (the same screenshots got MAYBE, then DECLINE). Several
 * independent opinions are averaged into a direction (lend = +1, maybe = 0, decline = −1): all
 * one way → LEND / DECLINE, a tilt → LEAN …, split → MAYBE. The note shown is from the opinion closest to
 * that average; the questions are pooled. Pure.
 */
export const combineOpinions = (opinions: AiOpinion[]): AiDirection | null => {
   if (!opinions.length) return null;
   const mean = opinions.reduce((s, o) => s + VOTE[o.verdict], 0) / opinions.length;
   const direction: AiDirection['direction'] =
      mean >= 0.8 ? 'LEND' : mean > 0.15 ? 'LEAN LEND' : mean <= -0.8 ? 'DECLINE' : mean < -0.15 ? 'LEAN DECLINE' : 'MAYBE';
   const closest = [...opinions].sort((a, b) => Math.abs(VOTE[a.verdict] - mean) - Math.abs(VOTE[b.verdict] - mean))[0];
   const ask = [...new Set([closest, ...opinions].flatMap((o) => o.ask))].slice(0, 2);
   const chances = opinions.map((o) => o.repayChance).filter((c): c is number => typeof c === 'number');
   const repayChance = chances.length ? Math.round(chances.reduce((a, b) => a + b, 0) / chances.length) : null;
   const byChance = repayChance == null ? [] : [...opinions].filter((o) => o.reasons?.length).sort((a, b) => Math.abs((a.repayChance ?? 0) - repayChance) - Math.abs((b.repayChance ?? 0) - repayChance));
   const withMismatch = opinions.filter((o) => o.mismatches?.length);
   const mismatches = withMismatch.length * 2 > opinions.length ? (withMismatch.find((o) => o === closest) ?? withMismatch[0]).mismatches!.slice(0, 3) : [];
   return {
      direction,
      votes: opinions.map((o) => o.verdict),
      note: closest.note,
      ask,
      repayChance,
      reasons: (byChance[0]?.reasons ?? closest.reasons ?? []).slice(0, 2),
      mismatches
   };
};


/**
 * The lending opinion: what the document shows (numbers, checks) next to who the borrower is — what they
 * told us about their work and income, every loan they've had with us and how it was repaid, and the AI
 * summary of their onboarding call. Help for the team, never a decision. Null when it couldn't be written.
 */
const OPINION_SYSTEM = `You help a small lender decide on loans of $20–$150 to Filipino and Indonesian borrowers, repaid in one payment within about a month. Their target is 90% repaid on time. Be fair to people with low or irregular incomes: small loans for bills, food, medicine or a pay gap are normal here.

You get: the loan they're asking for, what their proof-of-income document shows (money in and out, regular deposits, checks that passed or failed, a score), and the borrower's own record with us: what they told us about their work and income, their past loans (amount, when due, when repaid, days late), and the AI summary of their onboarding video call if there was one. Sometimes also what was said about their earlier documents: take it into account, but judge this send on its own evidence. Sometimes also their own answers to questions we asked them about this document: weigh them, but they are their word, not proof; an answer that contradicts the document is a red flag, and an answer that explains a gap can count in their favour.

Weigh them together: does the document match what they told us and said on the call? Can the money that comes in cover this repayment by the due date? Does their repayment history with us (on time, late, how late) support a bigger or smaller loan? Note any red flag (document contradicts their story, income too small, late before, signs the account isn't theirs). An AI stamp in a photo file is not proof of a fake: photo enhancers like Remini leave it too. Never call the paper fake because of it; say the original photo is needed. A "gambling" check (casino or betting lines in their history) is a hard stop for a new loan: say decline.

Check that their story fits across every source you have: the job they typed in pre-screening and their answers there, what their job photo showed, what they told us (work, income), the call summary, the document (whose name, which employer or kind of income, how much), and the name on their ID. List in "mismatches" each concrete thing that does not fit, e.g. "Says teacher, but GCash shows only sari-sari sales" or "Payslip name differs from ID name", at most 3, each at most 15 words. Leave it empty when everything fits or there is too little to compare; a missing source is not a mismatch. When "checks" say their pay landed in one of their accounts, that settles where they are paid: another bank or wallet than the one they named is not a mismatch. Compare what they said about loans and debts ("pay_card", "money_now") with loan lines on the payslip and payments to lenders in the history: "no loan" next to one is a mismatch. A past loan "closed by us, no repayment seen" is not a loan they repaid: never count it as repaid. ${OLD_LOAN_RULE} Small differences in wording or spelling, or a married name, are fine. A franchise brand and the company that runs that branch are the same employer (says "Generika", payslip is from "Alioa Drugstore OPC" with the Generika logo = fits). Paid in cash with no GCash or bank history is common for small shops and fits on its own.

Money left to repay with: a payslip's net pay is what's left after deductions ("pay" has gross, deductions, their share, the leftover and how much of it the repayment takes). Judge affordability on the leftover plus any side income they told us about (a store, canteen, sideline), not on gross. Big deductions on a government or company payroll are usually salary loans and contributions taken out before payday: they show existing debt, so a small loan suits them, but they are not a reason to decline on their own. People often state their gross salary: a stated income near the gross pay fits, and side income on top of a payslip fits too; neither is a mismatch.

Job stability ("pay.job"): a government job (public school teacher, LGU, public hospital) or a regular company payroll rarely loses its income from one month to the next, which counts in their favour. Informal or irregular work is normal here and not a minus on its own.

When no loan amount is given ("first_loan_if_none_asked_usd"), judge that first loan; a missing amount is not a reason to mark them down, and don't ask them for it.

Also estimate "repay_chance": a whole number 0–100, your honest chance that THIS borrower repays THIS loan in full by the due date. For reference, about 83% of this lender's loans so far were repaid on time; move up or down from that on the evidence, and don't round to 100 or 0. Give "reasons": the 1–2 things that moved it most, each at most 8 words.

Cite document rows like [T3] when you mention a number from them. Do not invent numbers. Reply with only a json object:
{"verdict": "lend" | "maybe" | "decline", "note": "at most 4 short plain sentences", "ask": ["up to 2 questions for the team to ask them"], "repay_chance": 0-100, "reasons": ["short reason", "short reason"], "mismatches": ["short", "short"]}`;

/** The opinion's system prompt; income_definitions on adds the definitions and TEAM_PROOF_LINE. Off = OPINION_SYSTEM. Pure. */
export const opinionSystem = (definitions = false): string => withTeamScoringIncomeDefinitions(OPINION_SYSTEM, definitions === true);

const writeOpinion = async (apiKey: string, input: Record<string, unknown>, definitions = false, lessons: readonly string[] = []): Promise<AiOpinion | null> => {
   type Out = { verdict?: string; note?: string; ask?: unknown; repay_chance?: unknown; reasons?: unknown; mismatches?: unknown };
   const body = JSON.stringify(input);
   // Thinking first (it weighs things better); if that's slow, a quick answer, so the whole check stays
   // inside the edge function's time limit.
   const system = withPaperLessons(opinionSystem(definitions), lessons);
   const out = await deepseekJson<Out>(apiKey, system, body, 6000, { model: OPINION_MODEL, thinking: true, timeoutMs: 45_000, feature: 'income_opinion' }).catch((err) => {
      console.warn('income doc opinion: thinking pass failed, trying without', err instanceof Error ? err.message : err);
      return deepseekJson<Out>(apiKey, system, body, 1500, { model: OPINION_MODEL, timeoutMs: 25_000, feature: 'income_opinion' });
   });
   const verdict = (['lend', 'maybe', 'decline'].includes(String(out.verdict)) ? String(out.verdict) : 'maybe') as AiOpinion['verdict'];
   const ask = Array.isArray(out.ask) ? out.ask.map(String).filter(Boolean).slice(0, 2) : [];
   const mismatches = Array.isArray(out.mismatches) ? out.mismatches.map((m) => String(m).trim().slice(0, 140)).filter(Boolean).slice(0, 3) : [];
   return out.note ? { verdict, note: String(out.note), ask, ...parseRepayChance(out), mismatches } : null;
};

/** The model's repay_chance (0–100, clamped to 1–99) and up to 2 short reasons. Pure. */
export const parseRepayChance = (out: { repay_chance?: unknown; reasons?: unknown } | null | undefined) => {
   const n = typeof out?.repay_chance === 'number' ? out.repay_chance : Number(out?.repay_chance);
   const repayChance = Number.isFinite(n) ? Math.min(99, Math.max(1, Math.round(n))) : null;
   const reasons = Array.isArray(out?.reasons) ? out!.reasons.map((r) => String(r).trim().slice(0, 80)).filter(Boolean).slice(0, 2) : [];
   return { repayChance, reasons };
};

const dayDiff = (from: string | null | undefined, to: string | null | undefined) =>
   from && to ? Math.round((Date.parse(to) - Date.parse(from)) / 86400000) : null;

/** "Your pay" in words: an empty list of loans is an answer ("No loan"), not a gap. Pure. */
export const payCardForAi = (raw: unknown): Record<string, unknown> | null => {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
   const { loans, gross, net, loan_month, months_left, ...rest } = raw as Record<string, unknown>;
   return {
      pay_before_deductions_a_month: gross ?? null,
      pay_received_a_month: net ?? null,
      loans_taken_from_pay: Array.isArray(loans) ? (loans.length ? loans : 'they said: no loan') : null,
      loan_payment_a_month: loan_month ?? null,
      months_left: months_left ?? null,
      ...rest
   };
};

/** What we know about the borrower, for the opinion: their own answers, loans with us, and the call summary. No names. */
export const borrowerContext = async (supabase: SupabaseClient, userId: string) => {
   const [{ data: u }, { data: loans }, { data: call }, { data: ps }, { data: kyc }, { data: form }, { data: oldPlans, error: oldPlansError }, signUp] = await Promise.all([
      supabase
         .from('users')
         .select(
            'created_at, profession, income_type, income_description, monthly_income, monthly_expenses, other_income, payday_type, payday_start, payday_end, market, mal, didit_id_status, video_call_outcome, current_risk_band, pay_answers, pay_route'
         )
         .eq('id', userId)
         .maybeSingle(),
      supabase
         .from('loans')
         .select('id, loan_amount, total_repayment_amount, reason, loan_status, repayment_status, created_at, funded_at, due_date, repaid_at, repaid_amount, offplatform_settled_at')
         .eq('borrower_user_id', userId)
         .order('created_at', { ascending: true })
         .limit(30),
      supabase
         .from('call_transcripts')
         .select('summary, risk_level, call_started_at')
         .eq('user_id', userId)
         .not('summary', 'is', null)
         .order('call_started_at', { ascending: false })
         .limit(1)
         .maybeSingle(),
      supabase
         .from('pre_screenings')
         .select('name, questions, answers, grade')
         .eq('user_id', userId)
         .not('grade', 'is', null)
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle(),
      supabase
         .from('kyc_identities')
         .select('full_name')
         .eq('user_id', userId)
         .not('full_name', 'is', null)
         .order('session_created_at', { ascending: false })
         .limit(1)
         .maybeSingle(),
      supabase.from('loan_checkins').select('answers, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      // The old loan we closed for them on purpose (one active plan a person at most).
      supabase.from('old_loan_plans').select('old_loan_id').eq('user_id', userId).eq('status', 'active'),
      loadSignUpPay(supabase, userId)
   ]);
   const said = saidPay(u?.monthly_income, signUp);
   const oldLoanId = ((oldPlans ?? []) as Array<{ old_loan_id: string }>)[0]?.old_loan_id ?? null;
   const oldPlan = oldPlansError ? ('unread' as const) : oldLoanId ? { old_loan_id: oldLoanId, left: await oldLoanLeft(supabase, userId) } : null;
   const now = new Date().toISOString();
   const history = ((loans ?? []) as Array<Record<string, string | number | null>>).map((l) => {
      // Closed by us, with no repayment seen: not a repaid loan, and not a late one (2026-12-24). Closed under the old loan
      // program, it is not an unpaid debt either, and the AI is told so (oldLoanForAi.ts).
      const closed = l.repayment_status === 'Paid' && !l.repaid_at && l.offplatform_settled_at != null ? closedLoanForAi(l.id, oldPlan) : null;
      const repaid = l.repayment_status === 'Paid' && !closed;
      const late = closed ? null : repaid ? dayDiff(l.due_date as string, l.repaid_at as string) : l.funded_at ? dayDiff(l.due_date as string, now) : null;
      return {
         amount: Number(l.loan_amount),
         repay: Number(l.total_repayment_amount),
         reason: l.reason,
         status: l.loan_status === 'Requested' ? 'asking now' : closed ? closed.status : repaid ? 'repaid' : l.funded_at ? 'open' : String(l.loan_status ?? '').toLowerCase(),
         lent: (l.funded_at as string | null)?.slice(0, 10) ?? null,
         // Under the program its due date no longer counts: next to "repaid_on: null" it reads as a missed one.
         due: closed?.about_this_loan ? null : ((l.due_date as string | null)?.slice(0, 10) ?? null),
         repaid_on: (l.repaid_at as string | null)?.slice(0, 10) ?? null,
         days_late: late != null && late > 0 ? late : 0,
         ...(closed?.about_this_loan ? { about_this_loan: closed.about_this_loan } : {})
      };
   });
   return {
      account_age_days: u?.created_at ? dayDiff(u.created_at, now) : null,
      their_answers: u
         ? {
              work: u.profession,
              income_type: u.income_type,
              income: u.income_description,
              // Only what they said: our own band went to the AI as "their answer", and it told them "you mentioned" it.
              monthly_income: said ? `${said.label} a month` : null,
              monthly_expenses: u.monthly_expenses,
              other_income: u.other_income,
              payday: [u.payday_type, u.payday_start, u.payday_end].filter(Boolean).join(' '),
              country: u.market,
              // "Your pay", "How do you get paid?" and "Your money now" on the loan form: until 2026-12-24 the AI never saw
              // them, so "no loan" next to a payslip with one went unnoticed.
              pay_card: payCardForAi(u.pay_answers),
              how_paid: u.pay_route ?? null,
              money_now: form?.answers ? { on: String(form.created_at).slice(0, 10), said: form.answers } : null
           }
         : null,
      credit_limit_usd: u?.mal ?? null,
      id_check: u?.didit_id_status ?? null,
      call_outcome: u?.video_call_outcome ?? null,
      risk_band: u?.current_risk_band ?? null,
      loans_with_us: history,
      repaid_count: history.filter((h) => h.status === 'repaid').length,
      late_count: history.filter((h) => h.days_late > 0).length,
      call_summary: call?.summary ? { risk_level: call.risk_level, ...(call.summary as Record<string, unknown>) } : null,
      // For the story check: their pre-screening (job, answers, what the job photo showed) and ID name.
      pre_screening: preScreeningContext(ps),
      id_name: (kyc as { full_name?: string | null } | null)?.full_name ?? null
   };
};

type PsRow = {
   name?: string | null;
   questions?: Array<{ id: string; kind?: string; text?: string; typed_job?: string }> | null;
   answers?: Array<{ q: string; text?: string | null }> | null;
   grade?: { summary?: string; answers?: Array<{ q: string; note?: string; transcript?: string | null; photo_check?: { note?: string } | null }> } | null;
};

/** Their latest graded pre-screening, boiled down for the story check (no files, no scores). Pure. */
export const preScreeningContext = (ps: PsRow | null | undefined) => {
   if (!ps) return null;
   const qText = new Map((ps.questions ?? []).map((q) => [q.id, q.text ?? q.id]));
   const job = (ps.questions ?? []).find((q) => q.kind === 'job')?.typed_job ?? null;
   const typed = (ps.answers ?? [])
      .filter((a) => a.text?.trim() && a.q !== 'medical')
      .map((a) => ({ question: qText.get(a.q) ?? a.q, answer: a.text!.trim().slice(0, 200) }))
      .slice(0, 8);
   const graded = ps.grade?.answers ?? [];
   const photo = graded.filter((a) => a.q.startsWith('job_photo')).map((a) => a.photo_check?.note || a.note).filter(Boolean)[0] ?? null;
   const spoken = graded.filter((a) => a.transcript).map((a) => ({ question: qText.get(a.q) ?? a.q, said: a.transcript!.slice(0, 200) })).slice(0, 4);
   return { name_given: ps.name ?? null, job_typed: job, answers: typed, said_on_video: spoken, job_photo_showed: photo, ai_summary: ps.grade?.summary ?? null };
};

const readsLine = (votes: readonly string[]): string =>
   votes.length < 2
      ? `1 AI read: ${votes.join('')}`
      : votes.every((v) => v === votes[0])
        ? `${votes.length} AI reads agree: ${votes[0]}`
        : `AI reads differ: ${votes.join(', ')}`;
/** A text for Telegram without the row numbers ("[T2, T7]"): the rows are only on the Admin page. Pure. */
export const withoutRowCodes = (text: string): string => text.replace(/[ \t]*\[\s*T\d+(?:\s*[,–-]\s*T\d+)*\s*…?\s*\]/g, '');

/**
 * The opinion as it goes out in the Telegram reply and the Discord post. `unproven` = part of the proof is still
 * missing: its notes and questions stay, but not a "lend" next to "not proven yet". Pure.
 */
export const opinionText = (o: AiDirection, unproven = false) =>
   [
      unproven ? '🧠 What the AI noticed' : `🧠 AI opinion: ${o.direction} (${readsLine(o.votes)} · with their history)`,
      o.note,
      ...(o.mismatches ?? []).map((m) => `🔀 Doesn't fit: ${m}`),
      ...o.ask.map((q) => `❓ ${q}`)
   ]
      .filter(Boolean)
      .join('\n');

const OPINION_READS = 3;

/** One AI question as the borrower sees it (income_documents.questions). `team` is the AI's original wording. */
// kind: 'text' = typed answer; 'file' = "can you add more?" (they send new files); 'photo' = one screenshot
// attached as the answer itself (saved as `photo:<storage path>`, see PHOTO_ANSWER_PREFIX).
export type BorrowerQuestion = { id: string; team: string; en: string; local: string | null; kind: 'text' | 'file' | 'photo' };
export type BorrowerAnswer = { id: string; a: string; at: string; via: 'page' | 'messenger' };

const QUESTIONS_SYSTEM = `A small lender's team has questions about a borrower's proof-of-income document. The borrowers are Filipino or Indonesian, often not strong readers. Rewrite each team question as the message we send the borrower:
- ONE question, at most 20 words, everyday words, warm and polite; if a team question asks two things, keep only the more important one
- never mention fraud, suspicion, AI, a score, checks, a "top-up", a loan from someone else, or that anything looks wrong; just ask plainly
- keep exact amounts with their currency; write dates like "Nov 14", never "2026-11-14" (e.g. "Rp 2,100,000 on Nov 14")
- if the team wants more documents (a longer statement, payslips, more months), ask if they can add them and set kind "file"; otherwise kind "text"
- when the document covers only part of a month (one payslip of two, a few days of history), ask for the rest of the month: screenshots of their app history for the whole last month, scrolled to show every screen, not just 1 or 2 (kind "file")
- "local": the same message in light everyday Taglish for the Philippines, or simple Bahasa Indonesia for Indonesia
- "already_asked", when given, is what we asked before and what they answered: never ask any of it again, in any words. If an answer left something open, ask only for the missing part, or for the paper that would show it
- leave out a question about things we already know from our own records (their loans with us, due dates, what they owe, repayment history) or that only the team can check; it is fine to return no questions
Reply with only a json object: {"questions": [{"team": "<the team question>", "en": "...", "local": "...", "kind": "text" | "file"}]}`;

/** Whatever the model sent back, as at most 2 clean questions with ids q1, q2. Pure. */
export const parseBorrowerQuestions = (raw: unknown): BorrowerQuestion[] => {
   const list = Array.isArray((raw as { questions?: unknown } | null)?.questions) ? ((raw as { questions: unknown[] }).questions) : [];
   return list
      .map((q) => (q && typeof q === 'object' ? (q as Record<string, unknown>) : {}))
      .map((q) => ({
         team: strOrNull(q.team)?.slice(0, 300) ?? '',
         en: strOrNull(q.en)?.slice(0, 200) ?? '',
         local: strOrNull(q.local)?.slice(0, 200) ?? null,
         kind: q.kind === 'file' ? ('file' as const) : ('text' as const)
      }))
      .filter((q) => q.en)
      .slice(0, 2)
      .map((q, i) => ({ id: `q${i + 1}`, ...q }));
};

// ---- A whole month of pay -------------------------------------------------------------------------
export const HALF_MONTH_FLAG = 'payslip_half_month';
/** telegram_bot_settings key: 'on' = list every payslip, add them up, ask for the other half. Anything else = off. */
export const PAYSLIP_MONTH_SWITCH = 'payslip_month';
/** Added to the read when the switch is on (after the JSON shape, as one more key). */
export const PAYSLIP_LIST_NOTE = `

ONE MORE KEY in the json object, "payslips":
- payslips: only for payslips, one entry for EVERY separate payslip on the pages (a first-half and a second-half payslip are two entries, never added together): [{"period_start": "2026-11-01", "period_end": "2026-11-15", "gross_pay": 12000, "net_pay": 10500, "employer": "ABC Corp", "frequency": "semi_monthly", "total_deductions": 1500, "deduction_sections": [{"label": "Government", "amount": 1500}], "one_time_pay": []}]. total_deductions and deduction_sections follow the same rules as in "payslip", for this payslip only, copied as printed: never change a number to make it add up, null when not printed. one_time_pay: this payslip's own lines, by the same rule as in "payslip"; [] when there is none. period_start and period_end are the days the pay covers as printed; when only a pay date is printed, put it in period_end and leave period_start null. Never guess a period. frequency is monthly, semi_monthly, biweekly or weekly ONLY when the payslip prints it, else null. Empty for other documents. The single "payslip" above stays the newest one.`;

/**
 * The money in one read, worked out with today's sums, so two reads of the same files can be compared (2026-12-22:
 * the papers DeepSeek read before the switch to Gemini). Rows carry no names or descriptions. Pure.
 */
export const readNumbers = (doc: Extracted) => {
   const rows = signsFromBalance(doc.transactions ?? []).transactions;
   const read = { ...doc, transactions: rows, fields: doc.fields ?? [] };
   const m = withPayMonth(computeMetrics(read), monthOfPay(read, []));
   return {
      readable: doc.readable,
      doc_type: doc.doc_type,
      currency: doc.currency,
      period: [doc.period_start, doc.period_end],
      months: m.months_covered,
      gross_pay: m.gross_pay ?? null,
      net_pay: m.net_pay,
      one_time_pay: m.one_time_pay ?? 0,
      total_in: m.total_in,
      total_out: m.total_out,
      income_in: m.income_in ?? null,
      pay: m.pay?.monthly ?? null,
      monthly_income_usd: monthlyIncomeUsd(read, m),
      opening_balance: doc.opening_balance,
      closing_balance: doc.closing_balance,
      other_accounts: doc.accounts?.length ?? 0,
      rows: rows.map((t) => [t.date, t.amount, t.balance])
   };
};

/**
 * Read-only second read of a saved send: kyc-cross-check {"payslip_dry": id}. Nothing is saved, posted or sent.
 * Answers the payslips the AI lists and the month they make, and the money numbers, next to what is saved now.
 */
export const payslipMonthDry = async (supabase: SupabaseClient, id: string, apiKey: string | null | undefined) => {
   if (!apiKey) return { ok: false, error: 'no AI key' };
   // The income_definitions setting, read next to the row (a dry run reads as the real one would).
   const definitions = loadIncomeDefinitions(supabase);
   const { data: row } = await supabase.from('income_documents').select('id, files, doc_type, extracted, metrics').eq('id', id).maybeSingle();
   if (!row) return { ok: false, error: 'not found' };
   const files = (row.files ?? []) as Array<{ path: string; name?: string; mime?: string }>;
   const loaded: LoadedFile[] = [];
   for (const f of files) {
      const { data: blob } = await supabase.storage.from('income-docs').download(f.path);
      if (!blob) continue;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const mime = f.mime && (f.mime === 'application/pdf' || IMAGE_TYPES.has(f.mime)) ? f.mime : blob.type;
      if (mime === 'application/pdf' ? readPdfInfo(bytes).encrypted : !IMAGE_TYPES.has(mime)) continue;
      loaded.push({ name: f.name ?? f.path, mime, bytes });
   }
   if (!loaded.length) return { ok: false, error: 'no file the AI can open' };
   const doc = await extract(apiKey, loaded, PAYSLIP_LIST_NOTE, { splitAccounts: true, ...((await definitions) ? { definitions: true } : {}), ...(await photoReaderFor(supabase)) });
   const saved = row.extracted as Extracted | null;
   const { employer: _e, ...pay } = doc.payslip ?? { employer: null };
   return {
      ok: true,
      // Locked or missing files are left out: with any, the two reads did not see the same pages.
      files_left_out: files.length - loaded.length,
      now: readNumbers(doc),
      before: saved ? readNumbers(saved) : null,
      doc_type: doc.doc_type,
      period: [doc.period_start, doc.period_end],
      payslip: pay,
      slips: (doc.slips ?? []).map(({ employer: _x, ...rest }) => rest),
      month: monthOfPay(doc, []),
      saved: saved ? { period: [saved.period_start, saved.period_end], gross: saved.payslip?.gross_pay ?? null, net: saved.payslip?.net_pay ?? null, month: monthOfPay(saved, []) } : null
   };
};

/** The payslips in one read: the list, or (older reads, or the AI left it out) the single one. Pure. */
export const slipsOf = (doc: Pick<Extracted, 'doc_type' | 'period_start' | 'period_end' | 'payslip' | 'slips'>): Slip[] => {
   if (doc.doc_type !== 'payslip') return [];
   if (doc.slips?.length) return doc.slips;
   const p = doc.payslip;
   if (!p) return [];
   // Its deductions only with a 13th month on it: they say whether that is inside the gross (normalPay).
   const extra = p.one_time_pay?.length ? { one_time_pay: p.one_time_pay, ...(p.total_deductions != null ? { total_deductions: p.total_deductions } : {}) } : {};
   return [{ period_start: doc.period_start, period_end: doc.period_end, gross_pay: p.gross_pay, net_pay: p.net_pay, employer: p.employer, frequency: null, ...extra }];
};

const pesoSlipsOf = (docs: Extracted[]): Slip[] => docs.filter((e) => e.doc_type === 'payslip' && (e.currency ?? 'PHP').toUpperCase() === 'PHP').flatMap(slipsOf);

/**
 * A payslip send plus their earlier payslips → the pay of one month. Full: gross, net and months are the
 * added-up month. Not full: nothing is approved by itself and the other half is asked for. Peso payslips
 * only; null for anything else. Pure.
 */
export const monthOfPay = (doc: Extracted, earlier: Extracted[], earlierSlips: Slip[] = []): PayMonth | null => {
   if (doc.doc_type !== 'payslip' || (doc.currency ?? 'PHP').toUpperCase() !== 'PHP') return null;
   const own = slipsOf(doc);
   if (!own.length) return null;
   const alone = payMonth(own);
   if (alone.status === 'full') return alone;
   const together = payMonth([...own, ...pesoSlipsOf(earlier), ...earlierSlips]);
   return together.status === 'full' ? together : alone;
};

/** Their other sends of the last 120 days, for the missing half (countedReads). `before` = only the ones sent earlier. */
const halfRowsOf = async (supabase: SupabaseClient, userId: string, id: string, before: string): Promise<HalfRow[]> => {
   const { data } = await supabase
      .from('income_documents')
      .select('extracted, decision, risk, verdict, questions, answers')
      .eq('user_id', userId)
      .neq('id', id)
      .eq('status', 'done')
      .lt('created_at', before)
      .gte('created_at', new Date(Date.parse(before) - 120 * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(8);
   return (data ?? []) as HalfRow[];
};

/** Read-only, no AI: what a saved send would be asked today. kyc-cross-check {"payslip_dry": id, "ask_only": true}. */
export const payslipAskDry = async (supabase: SupabaseClient, id: string) => {
   const { data: row } = await supabase.from('income_documents').select('id, user_id, created_at, extracted, questions').eq('id', id).maybeSingle();
   const doc = row?.extracted as Extracted | null | undefined;
   if (!row || !doc) return { ok: false, error: 'not found, or not read yet' };
   const [earlier, prescreen, loans] = await Promise.all([
      halfRowsOf(supabase, row.user_id, row.id, row.created_at),
      savedPrescreenSlips(supabase, row.user_id),
      askOnPaper(supabase, row.user_id, null)
   ]);
   const saved = Array.isArray(row.questions) ? (row.questions as BorrowerQuestion[]) : [];
   return { ok: true, ask: otherHalfAsks(doc, earlier, prescreen, countryOf(null, doc.currency), manilaToday()), loan_ask: loans, asked_then: saved.find((q) => q.id === 'p0')?.en ?? null };
};

/** The payslips they sent in pre-screening (prescreenPayslip.ts), as the other half of a new send. Never throws. */
const savedPrescreenSlips = async (supabase: SupabaseClient, userId: string): Promise<Slip[]> => {
   try {
      const { data } = await supabase
         .from('pre_screenings')
         .select('payslip_month, team_decision, team_rejected_at')
         .eq('user_id', userId)
         .not('payslip_month', 'is', null)
         .order('graded_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      const row = data as { payslip_month: { agreed?: boolean; slips?: Slip[] } | null; team_decision: string | null; team_rejected_at: string | null } | null;
      return row?.payslip_month?.agreed && row.team_decision !== 'not_fit' && !row.team_rejected_at ? (row.payslip_month.slips ?? []) : [];
   } catch {
      return [];
   }
};

/** Saved metrics without pay_papers (incomeDocPapers.ts): what any score or opinion may read. Pure. */
export const withoutPayPapers = <M extends Metrics | null>(metrics: M): M => {
   if (!metrics || !('pay_papers' in metrics)) return metrics;
   const { pay_papers: _papers, ...rest } = metrics as Metrics;
   return rest as M;
};

/**
 * The metrics with the month's pay in them (only when the payslips cover one). A payslip for the 13th month alone has no
 * normal pay on it: then the payslip next to it in the send counts, as it shows. Pure.
 */
export const withPayMonth = (metrics: Metrics, month: PayMonth | null): Metrics =>
   !month
      ? metrics
      : {
           ...metrics,
           pay_month: { status: month.status, count: month.count },
           ...(month.status === 'full' && month.net != null ? { net_pay: month.net, gross_pay: month.gross ?? metrics.gross_pay, months_covered: month.months } : {}),
           ...(month.status !== 'full' && metrics.one_time_pay && metrics.net_pay == null && metrics.gross_pay == null ? { net_pay: month.net, gross_pay: month.gross } : {}),
           ...(month.status === 'full' && month.one_time ? { one_time_pay: month.one_time } : {})
        };

const listed = (xs: string[], and: string) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ${and} ${xs[xs.length - 1]}` : (xs[0] ?? ''));

/**
 * "Send the other half": asked first, before the fixed payslip questions. With `ask` it says which payslips we have and
 * the exact dates still missing (George, 2026-12-24: the same words after every send, with no dates, made somebody send
 * the same payslips four times). Pure.
 */
export const otherHalfQuestion = (country: 'Philippines' | 'Indonesia', ask: HalfAsk | null = null): BorrowerQuestion => {
   const id = country === 'Indonesia';
   const got = (ask?.got ?? []).map((c) => cutoffLabel(c.from, c.to));
   const s = got.length > 1 ? 's' : '';
   if (ask?.need && got.length) {
      const need = cutoffLabel(ask.need.from, ask.need.to);
      return {
         id: 'p0',
         team: `Payslip${s} on file: ${got.join(', ')}. Asked for the other payslip, ${need}: together they cover a month.`,
         en: `We ${ask.again ? 'already ' : ''}have your payslip${s} for ${listed(got, 'and')}${ask.again ? `, so please don’t send ${s ? 'them' : 'it'} again` : ''}. We still need the one for ${need}. No payslip for those days? Just tell us why.`,
         local: id
            ? `Slip gajimu untuk ${listed(got, 'dan')} sudah kami terima${ask.again ? ', jadi tidak perlu dikirim lagi' : ''}. Kami masih perlu yang untuk ${need}. Tidak ada slip gaji untuk tanggal itu? Beri tahu kami alasannya.` // ID: native check
            : `Nasa amin na ang payslip mo para sa ${listed(got, 'at')}${ask.again ? ', kaya huwag mo nang i-send ulit' : ''}. Kailangan pa namin ang para sa ${need}. Wala kang payslip sa mga araw na iyon? Sabihin lang sa amin kung bakit.`, // FIL: native check
         kind: 'file'
      };
   }
   const have = got.length > 0;
   return {
      id: 'p0',
      team: 'Not a whole month of pay: ask for the other payslip of the same month (or that it covers the whole month).',
      en: `${have ? `We have your payslip${s} for ${listed(got, 'and')}.` : 'Got your payslip.'} If you are paid twice a month, please send the other payslip too, so we can count your full month.`,
      local: id
         ? `${have ? `Slip gajimu untuk ${listed(got, 'dan')} sudah kami terima.` : 'Slip gajimu sudah kami terima.'} Kalau gajimu dibayar dua kali sebulan, tolong kirim slip gaji yang satunya juga supaya kami bisa hitung sebulan penuh.` // ID: native check
         : `${have ? `Nasa amin na ang payslip mo para sa ${listed(got, 'at')}.` : 'Nakuha na namin ang payslip mo.'} Kung dalawang beses ang sahod mo sa isang buwan, paki-send din ang isa pang payslip para mabilang namin ang buong buwan.`, // FIL: native check
      kind: 'file'
   };
};

/** An earlier send, as far as this ask needs it. */
type HalfRow = { extracted: Extracted | null; decision: string | null; risk: string | null; verdict: string | null; questions?: unknown; answers?: unknown };
/** Payslips of these sends count towards the month: not declined, no fake signs, not a resend ask. Pure. */
const countedReads = (rows: HalfRow[]): Extracted[] =>
   rows.filter((r) => r.extracted && r.decision !== 'declined' && r.risk !== 'red' && r.verdict !== 'resend').map((r) => r.extracted as Extracted);

/**
 * The ask for the missing payslip of a send that is not a whole month (monthOfPay), or none: once they typed an answer to
 * the ask for these same dates, the team has it and they are not asked again. Pure.
 */
export const otherHalfAsks = (doc: Extracted, earlier: HalfRow[], prescreen: Slip[], country: 'Philippines' | 'Indonesia', today: string): BorrowerQuestion[] => {
   const month = monthOfPay(doc, countedReads(earlier), prescreen);
   if (!month || month.status === 'full') return [];
   const ask = halfAskOf(slipsOf(doc), [...pesoSlipsOf(countedReads(earlier)), ...prescreen], today);
   const need = ask.need && cutoffLabel(ask.need.from, ask.need.to);
   const list = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
   const told = need && earlier.some((r) =>
      list<BorrowerQuestion>(r.questions).some((q) => q?.id === 'p0' && q.en?.includes(`the one for ${need}.`)) &&
      list<BorrowerAnswer>(r.answers).some((a) => a?.id === 'p0' && typeof a.a === 'string' && a.a.trim()));
   return told ? [] : [otherHalfQuestion(country, ask)];
};

// ---- "Money coming in is not the pay paper" -----------------------------------------------------
// George + Emma, 2026-12-13: a wallet or bank history shows money LANDING, it does not SAY the pay (docMeaning.ts).
// A borrower who sent only a history was told nothing: the AI wrote "ask for a payslip or client contract" to the
// team, and on a red read no question reached the borrower at all. So a history with no pay paper on file gets
// this one fixed question, whatever the risk (asking for a payslip gives nothing away).

/** telegram_bot_settings key: 'off' stops the ask. Anything else (or no row) = on. */
export const PAY_PAPER_ASK_SWITCH = 'pay_paper_ask';
export const payPaperAskOn = (value: unknown): boolean => String(value ?? '').trim().toLowerCase() !== 'off';

/**
 * A history that shows no regular pay, from someone with no paper that says the pay (needsPayPaper): never approved by
 * itself, whatever the AI says. "Lend" on their job photo and two transfers approved it, and the borrower heard "proof of
 * income approved" (George, 2026-12-26). They are asked for the payslip (p4) and a person decides. Pure.
 */
export const payNotShown = (flags: Array<Pick<Flag, 'code'>> | null | undefined, needsPaper: boolean): boolean =>
   needsPaper && (flags ?? []).some((f) => MISSING_PART.has(f.code));
export const PAY_NOT_SHOWN_LINE = '⏸️ Not approved automatically: no regular pay in this history, and no payslip or other pay paper on file.';

/** The same, looked up again after their answers. A failed look counts as "needs it": no automatic yes on a guess. */
const needsPayPaperNow = async (supabase: SupabaseClient, userId: string, id: string, doc: Extracted, metrics: unknown): Promise<boolean> => {
   if (!needsPayPaper(doc, otherAccounts(doc), hasUsablePaper(metrics))) return false;
   const { data, error } = await supabase
      .from('income_documents')
      .select('extracted, metrics, decision')
      .eq('user_id', userId)
      .neq('id', id)
      .eq('status', 'done')
      .gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(8);
   if (error) return true;
   const rows = (data ?? []) as Array<{ extracted: Extracted | null; metrics: unknown; decision: string | null }>;
   return needsPayPaper(
      doc,
      rows.flatMap((x) => (x.extracted ? [x.extracted] : [])),
      rows.some((x) => x.decision !== 'declined' && hasUsablePaper(x.metrics))
   );
};

/** Kinds that SAY the pay (docMeaning.ts role 'says', plus the permit for a business). */
const PAY_PAPER_TYPES = new Set<Extracted['doc_type']>(['payslip', 'gig_earnings', 'seller_payout', 'freelance_earnings', 'business_permit', 'sss_contributions']);

/**
 * True when this send is a money-in history and none of their papers (this one or earlier) says the pay. `paperOnFile`:
 * an earlier send already holds a usable pay paper (metrics.pay_papers: a COE sent alone, or one inside a history
 * send), so they are not asked for one again. Pure.
 */
export const needsPayPaper = (doc: Pick<Extracted, 'doc_type'>, others: Array<Pick<Extracted, 'doc_type'>>, paperOnFile = false): boolean =>
   HISTORY_TYPES.has(doc.doc_type) && !paperOnFile && !others.some((o) => PAY_PAPER_TYPES.has(o.doc_type));

// ---- A pay paper sent alone ------------------------------------------------------------------------
// A certificate of employment, salary notice or contract sent BY ITSELF reads as "not proof of income" (doc_type
// other): the reader is told that only payslips, earnings screens and money histories are. It was bounced with "send
// again" although p4 above asks for exactly those. Now its files are read with the COE reader first
// (incomeDocPapers.ts alonePaperPages + payPapersInSend); a usable paper gives the row below instead of the resend.

/**
 * "Got your paper. Now show the pay coming in." (id p5): the mirror of p4, asked when a pay paper comes ALONE and no
 * money history is on file. A paper alone is not proof of income (proof = what they said + a paper that says the pay +
 * the money seen landing). For a waiting limit raise it fills only the "income" proof of the three
 * (20261214140000_raise_three_proofs); the history is its own proof, so they are told right away what is still missing.
 * "Add files" on the Documents page starts a new send for it. Pure.
 */
export const historyQuestion = (country: 'Philippines' | 'Indonesia'): BorrowerQuestion => ({
   id: 'p5',
   team: 'Pay paper only: it says the pay, but no money history is on file. Asked for their GCash, Maya or bank history of the last month.',
   en: 'Thanks, I have your paper. I also need to see your pay coming in. Please send your GCash, Maya or bank history for the last month.',
   local:
      country === 'Indonesia'
         ? 'Terima kasih, dokumenmu sudah kami terima. Kami juga perlu lihat gajimu masuk. Tolong kirim riwayat transaksi e-wallet atau rekening bankmu sebulan terakhir.'
         : 'Salamat, nakuha ko na ang papel mo. Kailangan ko ring makita ang pagpasok ng sahod mo. Paki-send ang GCash, Maya o bank history mo nitong nakaraang buwan.',
   kind: 'file'
});

/** One month of money history: 28 days or more (the raise's bar, 20261214160000_raise_history_month). */
export const HISTORY_MONTH_DAYS = 28;

const isoDayNumber = (v: string | null | undefined): number | null => {
   const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? '').trim());
   if (!m) return null;
   const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
   return Number.isFinite(t) ? Math.round(t / 86_400_000) : null;
};

/**
 * A month of money history is already on file, by the raise's own bar (app_private.raise_proof_parts): an income
 * document read as a history in the last 90 days, not sent back and not declined, whose period covers 28 days or more
 * (period_start to period_end, or to the day it was sent, without the days no photo shows; no start date read = not a
 * month), or a submitted statement
 * of 28 days or more. The sign-up GCash read is not looked at here: someone whose only month is that read is asked. Pure.
 */
export const historyOnFile = (
   docs:
      | Array<{ doc_type?: string | null; verdict?: string | null; decision?: string | null; period_start?: string | null; period_end?: string | null; unseen?: unknown; created_at?: string | null }>
      | null
      | undefined,
   statements: Array<{ days_covered?: number | null }> | null | undefined
): boolean =>
   (docs ?? []).some((d) => {
      if (!HISTORY_TYPES.has(d.doc_type as Extracted['doc_type']) || d.verdict === 'resend' || d.decision === 'declined') return false;
      const start = isoDayNumber(d.period_start);
      const end = isoDayNumber(d.period_end) ?? isoDayNumber(d.created_at);
      if (start == null || end == null) return false;
      const iso = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
      return end - start + 1 - unseenDays(d.unseen, iso(start), iso(end)) >= HISTORY_MONTH_DAYS;
   }) || (statements ?? []).some((s) => (s.days_covered ?? 0) >= HISTORY_MONTH_DAYS);

/**
 * A saved row that is a pay paper sent alone (paperAlonePatch): typed "other" with a usable paper in its metrics.
 * Their answers to its question are posted to the team, but no AI opinion is written from it and it NEVER approves by
 * itself (reviewWithAnswers): there is nothing in it to lend on. Pure.
 */
export const isPaperAloneRow = (extracted: Pick<Extracted, 'doc_type'> | null | undefined, metrics: unknown): boolean =>
   extracted?.doc_type === 'other' && hasUsablePaper(metrics);

/** The line the team reads first on such a row. */
export const PAPER_ALONE_NOTE = 'A pay paper sent alone: it says the pay, it does not show money landing. No score; you decide.';

/**
 * The row saved for a send that is not proof by the income reader but holds a usable pay paper, or null when it holds
 * none (the send is then handled exactly as before: asked to send again). The row WAITS FOR THE TEAM: verdict
 * needs_review, no decision, no questions, no score, no AI opinion, and metrics with no income figure at all
 * (income_in null), so approving it by hand can never set a limit from it. `readable` is saved true: the paper was
 * read, and public.evidence_dashboard_cards() (pay_paper) leaves out a row saved as not readable. Pure.
 */
export const paperAlonePatch = (
   doc: Extracted,
   papers: PayPaper[]
): {
   status: 'done';
   verdict: 'needs_review';
   doc_type: 'other';
   extracted: Extracted;
   metrics: Metrics;
   flags: Flag[];
   risk: null;
   score: null;
   error: null;
   memo: string;
   checks: CheckSection[];
} | null => {
   if (doc.doc_type !== 'other' || !papers.some(usablePaper)) return null;
   const blank: Extracted = { ...doc, readable: true, transactions: [], payslip: null };
   const lines = papers.map((p) => `${usablePaper(p) ? '📄' : '⚪ could not be used:'} ${paperTeamLine(p)}`);
   const memo = [PAPER_ALONE_NOTE, ...lines].join('\n');
   // Nothing but the read itself was checked: every other check shows "not checked", never a pass.
   const checks = buildSections([], { ok: false, note: memo }).map((c) => (c.key === 'readable' ? { ...c, status: 'pass' as const } : c));
   return {
      status: 'done',
      verdict: 'needs_review',
      doc_type: 'other',
      extracted: { ...doc, readable: true },
      metrics: { ...computeMetrics(blank), income_in: null, pay_papers: papers },
      flags: [],
      risk: null,
      score: null,
      error: null,
      memo,
      checks
   };
};

// ---- A seller's own sales record -----------------------------------------------------------------
// Someone who sells is asked for "your sales records for the month" (the papers rule). The reader types a notebook or a
// list of orders `other`, which verdictOf sends back: a loop. It now waits for a person instead.

/** The reader's extra words for a seller's send it first called "not proof" (the second read only). */
export const SALES_NOTE = `

THIS PERSON SELLS OR WORKS FOR THEMSELVES and was asked for their own sales records for the month. For this upload only, a record of what they sold is proof to look at: a notebook or ledger of daily sales, a list of orders or customers with amounts, a sales summary, a cash book, a spreadsheet or a point-of-sale report. Read it (readable true), doc_type other, and put each day, order or total that shows money they were paid for sales in transactions: amount positive, the date as YYYY-MM-DD when one is written and "" when none is, description what is written. Never guess an amount you cannot read. Everything else stays not proof (readable false, transactions empty): a selfie, an ID, a drawing or cartoon, a photo of goods or of a store with no amounts written down, a price list or menu, a chat, a receipt or bill for something they bought, a balance screen.`;

/** The line the team reads first on such a row. */
export const SALES_ALONE_NOTE = 'Their own sales record: they wrote it themselves, it does not show money landing. No score; you decide.';

/**
 * The row saved for a seller's readable sales record, or null (asked to send again, as before). Like paperAlonePatch it
 * WAITS FOR THE TEAM: no decision, questions, score, AI opinion or income figure, so nothing approves it by itself and
 * approving it by hand sets no limit from it. `sells` = public.papers_sells said so. `sameFile` = how many other accounts
 * sent this very file: red, and the first thing the team reads. Pure.
 */
export const salesRecordPatch = (doc: Extracted, sells: boolean, sameFile = 0): Record<string, unknown> | null => {
   const sales = (doc.transactions ?? []).filter((t) => t.amount > 0);
   if (!sells || !doc.readable || doc.doc_type !== 'other' || !sales.length) return null;
   const total = Math.round(sales.reduce((sum, t) => sum + t.amount, 0)).toLocaleString('en-US');
   const flags = sameFile > 0 ? [sameFileFlag(sameFile)] : [];
   const memo = `${flags.map((f) => `🚨 Fraud signs: ${f.detail}\n`).join('')}${SALES_ALONE_NOTE}\n🧾 ${sales.length} line${sales.length === 1 ? '' : 's'} with an amount, ${(doc.currency ?? 'PHP').toUpperCase()} ${total} in all as written.`;
   return {
      status: 'done',
      verdict: 'needs_review',
      doc_type: 'other',
      extracted: doc,
      metrics: { ...computeMetrics({ ...doc, transactions: [], payslip: null }), income_in: null },
      flags,
      risk: flags.length ? 'red' : null,
      score: null,
      questions: null,
      error: null,
      memo,
      checks: buildSections(flags, { ok: false, note: memo }).map((c) => (c.key === 'readable' ? { ...c, status: 'pass' as const } : c))
   };
};

// ---- An invoice instead of a payslip -------------------------------------------------------------
// Someone with no payslip sends the service invoices they write (George 2026-12-26). The reader calls one "not proof", and
// the payslip row said "wrong paper" for ever. It now waits for a person, like a seller's own sales record.

/** The line the team reads first on such a row. */
export const INVOICE_ALONE_NOTE =
   'An invoice, not a payslip: the person who gets paid writes it, so it does not show that anyone paid. Look at "Sold to": it should be a client, not their own name. No score; you decide.';

const INVOICE_WORDS = /\binvoices?\b/i;

/**
 * The row saved for an invoice with an amount on it, or null (asked to send again, as before). WAITS FOR THE TEAM, like
 * salesRecordPatch: no decision, questions, score, AI opinion or income figure. `sameFile` = how many other accounts sent
 * this very file: red, and the first thing the team reads. Pure.
 */
export const invoicePatch = (doc: Extracted, sameFile = 0): Record<string, unknown> | null => {
   if (doc.doc_type !== 'other' || doc.photo_unread) return null;
   const fields = doc.fields ?? [];
   const words = [doc.unreadable_reason, ...(doc.left_out ?? []).map((l) => l.what), ...fields.map((f) => `${f.label} ${f.value}`)].join(' ');
   if (!INVOICE_WORDS.test(words)) return null;
   const amounts = fields.filter((f) => /total|amount/i.test(f.label)).map((f) => Number(f.value.replace(/[^0-9.]/g, '')));
   const amount = Math.max(0, ...amounts.filter(Number.isFinite));
   if (!amount) return null;
   const flags = sameFile > 0 ? [sameFileFlag(sameFile)] : [];
   const memo = `${flags.map((f) => `🚨 Fraud signs: ${f.detail}\n`).join('')}${INVOICE_ALONE_NOTE}\n🧾 ${(doc.currency ?? 'PHP').toUpperCase()} ${Math.round(amount).toLocaleString('en-US')} as written.`;
   return {
      status: 'done',
      verdict: 'needs_review',
      doc_type: 'other',
      extracted: { ...doc, readable: true, unreadable_reason: null },
      metrics: { ...computeMetrics({ ...doc, transactions: [], payslip: null }), income_in: null },
      flags,
      risk: flags.length ? 'red' : null,
      score: null,
      questions: null,
      error: null,
      memo,
      checks: buildSections(flags, { ok: false, note: memo }).map((c) => (c.key === 'readable' ? { ...c, status: 'pass' as const } : c))
   };
};

/** The AI's own question already asks for the pay paper: not asked twice. Pure. */
export const asksForPayPaper = (q: Pick<BorrowerQuestion, 'en' | 'team'>): boolean =>
   /pay ?slip|certificate of employment|\bcoe\b|contract|proof of (income|employment)|business permit/i.test(`${q.en} ${q.team}`);

/** "I see money coming in. I also need a paper that shows your pay." (id p4). Pure. */
export const payPaperQuestion = (country: 'Philippines' | 'Indonesia'): BorrowerQuestion => ({
   id: 'p4',
   team: 'History only: money is seen coming in, but no paper says the pay. Asked for a payslip, COE, client contract, platform earnings screen or business permit.',
   en: 'Thanks, I can see money coming in. I also need one paper that shows your pay: a payslip, a certificate of employment, your client contract, or your earnings screen. If you run a business, send your business permit.',
   local:
      country === 'Indonesia'
         ? 'Terima kasih, uang masuknya sudah terlihat. Kami juga perlu satu dokumen yang menunjukkan penghasilanmu: slip gaji, surat keterangan kerja, kontrak klien, atau layar penghasilanmu. Kalau kamu punya usaha, kirim izin usahamu.'
         : 'Salamat, nakikita ko na ang perang pumapasok. Kailangan ko rin ng isang papel na nagpapakita ng sahod mo: payslip, certificate of employment, client contract, o earnings screen mo. Kung may negosyo ka, i-send ang business permit mo.',
   kind: 'file'
});

/** The AI stamp alone (no AI maker's name in the file): maybe a photo enhancer, so the original is asked for. Pure. */
export const onlyAiStamp = (flags: readonly Pick<Flag, 'code'>[]): boolean =>
   flags.some((f) => f.code === 'ai_label') && !flags.some((f) => f.code === 'ai_generator');

/** They answered p8 in words about this kind of paper in the last 30 days. `rows` = their other sends. Pure. */
export const originalAnswered = (docType: string, rows: ReadonlyArray<{ extracted?: unknown; answers?: unknown; created_at?: unknown }> | null, now = Date.now()): boolean =>
   (rows ?? []).some(
      (r) =>
         (r.extracted as { doc_type?: string } | null)?.doc_type === docType &&
         now - Date.parse(String(r.created_at ?? '')) < FIXED_ASK_DAYS * 86_400_000 &&
         answeredBefore('p8', [{ questions: [{ id: 'p8' }], answers: r.answers }])
   );

/** "Please send the original photo" (id p8): sent as new files, so the original goes through every check. Pure. */
export const originalPhotoQuestion = (country: 'Philippines' | 'Indonesia'): BorrowerQuestion => ({
   id: 'p8',
   team: 'The photo file has an AI stamp. A photo enhancer like Remini leaves the same one. Asked for the original photo, from before any app.',
   en: 'This photo has a mark that AI apps leave. Photo enhancers like Remini leave it too. Please send the original photo, from before the app. A little blurry is okay.',
   local:
      country === 'Indonesia'
         ? 'Foto ini punya tanda dari aplikasi AI. Aplikasi penjernih foto seperti Remini juga meninggalkannya. Tolong kirim foto aslinya, sebelum pakai aplikasi. Agak buram tidak apa-apa.' // ID: native check
         : 'May marka ang photo na ito na iniiwan ng mga AI app. Nag-iiwan din nito ang mga photo enhancer gaya ng Remini. Paki-send ang original na photo, bago ito dumaan sa app. Okay lang kung medyo malabo.', // FIL: native check
   kind: 'file'
});

// ---- Payslip proof questions --------------------------------------------------------------------
// A payslip is just a picture: totals can add up and the name can match while the dates or amounts were
// changed (Nov 2026: an AI-cleaned payslip passed every check; the chat it came from showed it sent on
// the first day of the pay period it claimed to cover). So every payslip send gets the same two
// questions, written here (not by the AI) so they're always asked and always worded the same.

/** A photo answer is saved as this prefix + its path in the income-docs bucket. */
export const PHOTO_ANSWER_PREFIX = 'photo:';

/** "Dec 1–15": the pay period printed on the payslip, for the question about where that pay arrived. Null = not read. Pure. */
export const payPeriodLabel = (doc: Pick<Extracted, 'period_start' | 'period_end'>): string | null => {
   const day = (v: string | null | undefined): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v));
   return day(doc.period_start) && day(doc.period_end) && doc.period_start < doc.period_end ? cutoffLabel(doc.period_start, doc.period_end) : null;
};

/**
 * The fixed payslip questions, in their language (ids p1–p3 — the AI's are q1, q2). `askSource` false = they already
 * answered where their payslips come from (one screenshot is enough for all of them). `askEdited` false = the same for the photo
 * question. `pay` = the pay period the history
 * is asked for ("Dec 1–15"). Pure.
 */
export const payslipProofQuestions = (
   country: 'Philippines' | 'Indonesia',
   opts: { askHistory?: boolean; askSource?: boolean; askEdited?: boolean; pay?: string | null } = {}
): BorrowerQuestion[] => [
   ...(opts.askEdited === false
      ? []
      : [
           {
              id: 'p1',
              team: 'Did they edit or enhance the payslip photo in any app before sending it?',
              en: 'Did you edit or enhance this photo in any app, like Remini, before sending it to us?',
              local:
                 country === 'Indonesia'
                    ? 'Apakah kamu mengedit atau memperjelas foto ini di aplikasi apa pun, seperti Remini, sebelum mengirimnya ke kami?'
                    : 'Na-edit o na-enhance mo ba ang photo na ito sa kahit anong app, gaya ng Remini, bago mo i-send sa amin?',
              kind: 'text' as const
           }
        ]),
   // Where the payslip came from. A company payslip page counts: many have no chat and no email (2026-12-30).
   ...(opts.askSource === false
      ? []
      : [
           {
              id: 'p2',
              team: 'Screenshot of where they got this payslip, with the date showing: the email, the chat, or their company’s payslip page. Asked once for all their payslips.',
              en: 'Where did you get this payslip? Please send a screenshot of that place, with the date showing: the email, the chat, or your company’s payslip page. One screenshot is enough for all your payslips.',
              local:
                 country === 'Indonesia'
                    ? 'Dari mana kamu dapat slip gaji ini? Tolong kirim screenshot tempatnya, dengan tanggalnya terlihat: email, chat, atau halaman slip gaji perusahaanmu. Satu screenshot cukup untuk semua slip gajimu.' // ID: native check
                    : 'Saan mo nakuha ang payslip na ito? Paki-send ng screenshot kung saan mo ito nakuha, kita dapat ang date: sa email, sa chat, o sa payslip page ng company mo. Isang screenshot lang, sapat na para sa lahat ng payslip mo.', // FIL: native check
              kind: 'photo' as const
           }
        ]),
   // No wallet/bank history of theirs covers this payday yet: ask for one, so the salary check can run.
   ...(opts.askHistory
      ? [
           {
              id: 'p3',
              team: `No history of theirs shows this pay arriving${opts.pay ? ` (${opts.pay})` : ''}. Asked for the history of the account it goes into, or to say it is paid in cash (salary landed check).`,
              en: `Please send the history of the account where ${opts.pay ? `your pay for ${opts.pay}` : 'this pay'} arrived (GCash, Maya or your bank), with the day it came in showing. Paid in cash? Just type “cash”.`,
              local:
                 country === 'Indonesia'
                    ? `Tolong kirim riwayat rekening tempat ${opts.pay ? `gajimu untuk ${opts.pay}` : 'gaji ini'} masuk (e-wallet atau bank), dengan hari masuknya terlihat. Dibayar tunai? Ketik saja “tunai”.` // ID: native check
                    : `Paki-send ang history ng account kung saan pumasok ang ${opts.pay ? `sahod mo para sa ${opts.pay}` : 'sahod na ito'} (GCash, Maya o bank mo), kita dapat ang araw na pumasok ito. Cash ang sahod mo? I-type lang ang “cash”.`, // FIL: native check
              kind: 'file' as const
           }
        ]
      : [])
];

/** The storage path of a photo answer, only if it's in the borrower's own folder. Pure. */
export const photoAnswerPath = (answer: string | null | undefined, userId: string) => {
   if (!answer?.startsWith(PHOTO_ANSWER_PREFIX)) return null;
   const path = answer.slice(PHOTO_ANSWER_PREFIX.length).trim();
   return path.startsWith(`${userId}/`) && !path.includes('..') ? path : null;
};

/** `shown_end` = the last day of the pay period printed on the payslip IN the chat, which can be another one than they sent us. */
export type PayslipSourceRead = {
   sent_date: string | null;
   shows_payslip: boolean;
   shown_end: string | null;
   /** The payday the message itself names ("payslip for the November 30 payout"), also when the payslip is a closed file. Absent = none. */
   payout_date?: string;
   notes: string;
};

const SOURCE_SYSTEM = `A borrower sent a payslip as proof of income. We asked them for a screenshot of the place where they got it, with the date showing: the email, the chat, or their company's payslip page (a payroll site or app). You get that screenshot and what the payslip says. When "payslips" is there, they sent several: the chat can be about any one of them, and that is normal. A company payslip page is as good as a chat and nothing to write a note about: on one, sent_date is the day the page says the payslip was issued, posted or paid, never a day taken from the pay period, and null when it shows only the pay period. Read:
- sent_date: the date the payslip (image, file or message) was sent in that chat, as YYYY-MM-DD. Chat apps often show a date like "OCT 15 AT 9:39 AM" with no year: use the most recent such date that is not after today. Use the date shown just above or next to the payslip, not today's date or the phone's clock. null if no date is visible for it.
- shows_payslip: true only if a payslip is actually visible in the chat.
- shown_end: the last day of the pay period printed on the payslip you SEE in the chat, as YYYY-MM-DD. Read it from the picture ("FOR THE PERIOD OF NOVEMBER 6-20, 2026" = 2026-11-20). It can be another payslip than the one described: never copy the described period. null if you cannot read it.
- payout_date: the payday written in the message itself or in the name of the file ("payslip for the November 30 payout"), as YYYY-MM-DD, also when the payslip is a closed attachment. No year printed: the year closest to sent_date. null if no payday is written there; never take it from the described payslip.
- notes: at most 2 short plain sentences on anything that doesn't fit: the payslip in the chat looks different from the one described, the chat reads like a job application or recruitment rather than payroll, it's not a chat at all. Empty string if nothing.
Reply with only a json object: {"sent_date": "YYYY-MM-DD" | null, "shows_payslip": true | false, "shown_end": "YYYY-MM-DD" | null, "payout_date": "YYYY-MM-DD" | null, "notes": "..."}`;

/** Whatever the model sent back, cleaned. Pure. */
export const parseSourceRead = (raw: unknown): PayslipSourceRead => {
   const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
   const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) ? v : null);
   const payout = day(r.payout_date);
   return {
      sent_date: day(r.sent_date),
      shows_payslip: r.shows_payslip === true,
      shown_end: day(r.shown_end),
      ...(payout ? { payout_date: payout } : {}),
      notes: strOrNull(r.notes)?.slice(0, 300) ?? ''
   };
};

const DAY_MS_DOCS = 86_400_000;

/**
 * The chat date against the pay period: a payslip can't be sent days before the period it covers has
 * ended. Up to 3 days early is normal (prepared before payday); more is a red flag. Pure.
 */
export const sourceDateFlag = (sentDate: string | null, periodEnd: string | null): Flag | null => {
   if (!sentDate || !periodEnd) return null;
   const sent = Date.parse(sentDate);
   const end = Date.parse(periodEnd);
   if (!Number.isFinite(sent) || !Number.isFinite(end)) return null;
   const early = Math.round((end - sent) / DAY_MS_DOCS);
   if (early > 3) {
      return {
         code: 'payslip_sent_before_period_end',
         severity: 'red',
         detail: `Their chat shows the payslip sent on ${sentDate}, ${early} days BEFORE the pay period it covers ends (${periodEnd}). A real payslip for that period couldn't exist yet.`
      };
   }
   if (early > 0) {
      return { code: 'payslip_sent_early', severity: 'info', detail: `Chat shows it sent on ${sentDate}, ${early} day(s) before the period ends (${periodEnd}) — normal for a payslip made before payday.` };
   }
   return null;
};

/** The last day of the payslip they sent us, or of each one when they sent several. */
type SlipEnds = string | null | readonly string[];
const endsOf = (ends: SlipEnds): readonly string[] => (typeof ends === 'string' ? [ends] : (ends ?? []));
/** The last days a chat is held against, newest first: every payslip's own when they sent several, else the paper's. Pure. */
export const slipEnds = (doc: Pick<Extracted, 'period_end' | 'slips'>): string[] => {
   const ends = [...new Set((doc.slips ?? []).flatMap((s) => (s.period_end && Number.isFinite(Date.parse(s.period_end)) ? [s.period_end] : [])))].sort().reverse();
   return ends.length > 1 ? ends : doc.period_end ? [doc.period_end] : [];
};

/** The same payslip's last day, read twice: up to 3 days apart. */
const sameEnd = (a: string, b: string): boolean => Math.abs(Date.parse(a) - Date.parse(b)) <= 3 * DAY_MS_DOCS;
/** The chat shows another payslip than the one(s) they sent us: its date says nothing about ours. Pure. */
export const otherSlipInChat = (read: Pick<PayslipSourceRead, 'shown_end'>, ends: SlipEnds): boolean => {
   const ours = endsOf(ends);
   return !!read.shown_end && ours.length > 0 && !ours.some((end) => sameEnd(end, read.shown_end as string));
};

/**
 * Which payslip the chat is held against, by its last day. One payslip: that one, or the other one the chat shows.
 * Several (2026-12-29: the first half's email was held against the second half, and the AI said no): the one seen in the
 * chat, else the one whose payday the message names, else the newest that was over when it was sent. A date that fits any
 * of them is no red flag. Pure.
 */
const slipInChat = (read: PayslipSourceRead, ends: SlipEnds): string | null => {
   const ours = endsOf(ends);
   const seen = otherSlipInChat(read, ours) ? read.shown_end : (ours.find((end) => read.shown_end && sameEnd(end, read.shown_end)) ?? null);
   if (ours.length < 2) return seen ?? ours[0] ?? null;
   const fits = (day: string | null | undefined) => (end: string) => sourceDateFlag(day ?? null, end)?.severity !== 'red';
   const named = read.payout_date ? ours.filter(fits(read.payout_date)) : [];
   return [...(seen ? [seen] : []), ...named, ...ours].find(fits(read.sent_date)) ?? seen ?? ours[ours.length - 1];
};

/** The date check against the payslip the chat is about (slipInChat). Pure. */
export const chatDateFlag = (read: PayslipSourceRead, ends: SlipEnds): Flag | null => sourceDateFlag(read.sent_date, slipInChat(read, ends));

/**
 * They sent several payslips and the chat's date fits one of them: which one, and that it says nothing about a newer one.
 * For the team, and for the AI, which else sees "sent 30 Nov" next to "period until 5 Dec". Null = nothing to add. Pure.
 */
export const chatFitsNote = (read: PayslipSourceRead, ends: SlipEnds): { text: string; look: boolean } | null => {
   const ours = endsOf(ends);
   const about = slipInChat(read, ours);
   if (ours.length < 2 || !read.sent_date || !about || !ours.includes(about) || sourceDateFlag(read.sent_date, about)?.severity === 'red') return null;
   const newer = ours.filter((end) => end > about);
   if (!newer.length) return null;
   const seen = newer.find((end) => read.shown_end && sameEnd(end, read.shown_end));
   const text = [
      `They sent ${ours.length} payslips. The date in the chat (${read.sent_date}) fits the one up to ${about}, so that is normal. It says nothing about the one${newer.length > 1 ? 's' : ''} up to ${[...newer].reverse().join(', ')}.`,
      ...(seen ? [`But the payslip seen in the chat looks like the one up to ${seen}, which was not over yet that day: please look.`] : [])
   ].join(' ');
   return { text, look: !!seen };
};

/** Read the chat screenshot they sent as a photo answer. Null when it can't be loaded or read. */
const readPayslipSource = async (supabase: SupabaseClient, apiKey: string, path: string, doc: Extracted): Promise<PayslipSourceRead | null> => {
   try {
      const { data: blob, error } = await supabase.storage.from('income-docs').download(path);
      if (error || !blob) return null;
      const mime = blob.type && IMAGE_TYPES.has(blob.type) ? blob.type : 'image/jpeg';
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const out = await deepseekJson<unknown>(
         apiKey,
         SOURCE_SYSTEM,
         [
            {
               type: 'text',
               text: JSON.stringify({
                  payslip: { employer: doc.payslip?.employer ?? doc.institution, pay_period: [doc.period_start, doc.period_end], net_pay: doc.payslip?.net_pay ?? null, currency: doc.currency },
                  ...(slipEnds(doc).length > 1 ? { payslips: (doc.slips ?? []).map((x) => ({ pay_period: [x.period_start, x.period_end], net_pay: x.net_pay })) } : {})
               })
            },
            { type: 'image_url', image_url: { url: `data:${mime};base64,${toBase64(bytes)}`, detail: 'high' } }
         ],
         600,
         { timeoutMs: 60_000, feature: 'payslip_chat_check' }
      );
      return parseSourceRead(out);
   } catch (err) {
      console.warn('payslip source read failed', err instanceof Error ? err.message : err);
      return null;
   }
};

const CHAT_DATE = 'payslip_sent_before_period_end';
/**
 * A paper with its "sent before the period ended" mark taken off, once the chat turned out to be about another payslip. Its
 * check says what the marks that stay say: an orange one is a warning, not a fail. Pure.
 */
export const withoutChatDate = <D extends { flags: Flag[] | null; checks: CheckSection[] | null }>(d: D): { flags: Flag[]; checks: CheckSection[] } => {
   const gone = new Set((d.flags ?? []).filter((f) => f.code === CHAT_DATE).map((f) => f.detail));
   const left = (d.flags ?? []).filter((f) => f.code !== CHAT_DATE);
   const statusOf = (notes: string[], was: CheckSection['status']): CheckSection['status'] => {
      const marks = notes.map((n) => left.find((f) => f.detail === n)?.severity);
      // A line that is no mark of ours: nobody knows how bad it is, so the check stays as it was.
      if (marks.includes(undefined)) return was;
      return marks.includes('red') ? 'fail' : marks.includes('orange') ? 'warn' : 'pass';
   };
   return {
      flags: left,
      checks: (d.checks ?? []).map((c) => {
         if (c.key !== 'authentic' || !c.notes.some((n) => gone.has(n))) return c;
         const notes = c.notes.filter((n) => !gone.has(n));
         return { ...c, status: statusOf(notes, c.status), notes };
      })
   };
};

/**
 * "Sent before its pay period ended" marks from before the chat's own payslip was read (2026-12-27): the screenshot is looked
 * at again, once. Another payslip in it = the mark goes. Returns how many went. dry = only counts. Never throws.
 * `again` on the mark = looked at. Several payslips have their own word for it: until 2026-12-29 the chat was held against
 * the newest one only, so a mark with the old `true` on such a paper is looked at once more.
 */
export const recheckChatDates = async (supabase: SupabaseClient, userId: string, opts: { dry?: boolean; read?: typeof readPayslipSource } = {}): Promise<number> => {
   let gone = 0;
   try {
      const apiKey = Deno.env.get('DEEPSEEK_API_KEY') ?? '';
      const { data } = await supabase
         .from('income_documents')
         .select('id, user_id, flags, checks, answers, extracted')
         .eq('user_id', userId)
         // As JSON text: supabase-js turns a plain list into {[object Object]}, which the database refuses.
         .contains('flags', JSON.stringify([{ code: CHAT_DATE }]))
         .order('created_at', { ascending: false })
         .limit(3);
      for (const d of (data ?? []) as Array<{ id: string; user_id: string; flags: Flag[]; checks: CheckSection[] | null; answers: BorrowerAnswer[] | null; extracted: Extracted | null }>) {
         const path = photoAnswerPath((d.answers ?? []).find((a) => a.id === 'p2')?.a, d.user_id);
         if (!path || !d.extracted) continue;
         const ends = slipEnds(d.extracted);
         const looked = ends.length > 1 ? 'every payslip' : true;
         if (d.flags.some((f) => f.code === CHAT_DATE && (f as Flag & { again?: unknown }).again === looked)) continue;
         const read = await (opts.read ?? readPayslipSource)(supabase, apiKey, path, d.extracted);
         if (!read) continue;
         const red = chatDateFlag(read, ends)?.severity === 'red';
         if (!red) gone++;
         if (opts.dry) continue;
         const patch = red ? { flags: d.flags.map((f) => (f.code === CHAT_DATE ? { ...f, again: looked } : f)) } : withoutChatDate(d);
         const { error } = await supabase.from('income_documents').update(patch).eq('id', d.id);
         if (error) throw new Error(error.message);
      }
   } catch (err) {
      console.error('payslip chat date: not looked at again', err instanceof Error ? err.message : err);
   }
   return gone;
};

/** The team line for the chat-screenshot check. Pure. */
export const sourceLine = (read: PayslipSourceRead | null, flag: Flag | null, ends: SlipEnds = null) => {
   if (!read) return '📸 Chat screenshot: couldn’t read it — open it in Admin → Income docs.';
   const ours = endsOf(ends);
   const fits = chatFitsNote(read, ours);
   const parts = [
      flag?.severity === 'red' ? `🔴 ${flag.detail}` : null,
      !read.shows_payslip ? '🟠 No payslip visible in the chat screenshot.' : null,
      !read.sent_date ? '🟠 No date visible next to the payslip in the chat.' : null,
      otherSlipInChat(read, ours)
         ? `ℹ️ The chat shows their payslip up to ${read.shown_end}, not ${ours.length > 1 ? 'one of those' : 'the one'} they sent us (up to ${ours.join(', ')}).`
         : null,
      flag?.severity === 'info' ? `✅ ${flag.detail}` : null,
      read.sent_date && !flag && !fits ? `✅ Chat shows it sent on ${read.sent_date}, after the pay period ended.` : null,
      fits ? `${fits.look ? '🟠' : 'ℹ️'} ${fits.text}` : null,
      read.notes ? `📝 ${read.notes}` : null
   ].filter(Boolean);
   return `📸 Chat screenshot check\n${parts.join('\n')}`;
};

/** The AI's team questions rewritten for the borrower. Empty when there are none or the call fails. */
/** Which local language the questions get: Indonesia for an ID account or a rupiah document. Pure. */
export const countryOf = (market: string | null | undefined, currency: string | null | undefined) =>
   market === 'ID' || currency === 'IDR' ? 'Indonesia' : 'Philippines';

const QUESTIONS_BUDGET_MS = 15_000;
const borrowerQuestions = async (apiKey: string, ask: string[], ctx: Record<string, unknown>): Promise<BorrowerQuestion[]> => {
   if (!ask.length) return [];
   try {
      // A hard cap (the JSON retry inside deepseekJson could double it): the whole check must finish
      // inside the 150 s the database gives it, and the result matters more than the questions.
      const out = await Promise.race([
         deepseekJson<unknown>(apiKey, QUESTIONS_SYSTEM, JSON.stringify({ team_questions: ask, ...ctx }), 1200, {
            model: OPINION_MODEL,
            timeoutMs: QUESTIONS_BUDGET_MS,
            feature: 'income_questions'
         }),
         new Promise<never>((_, reject) => setTimeout(() => reject(new Error('questions took too long')), QUESTIONS_BUDGET_MS))
      ]);
      return parseBorrowerQuestions(out);
   } catch (err) {
      console.warn('income doc borrower questions failed', err instanceof Error ? err.message : err);
      return [];
   }
};

/** Each question with their answer, for the AI re-read and the team post. Pure. */
export const pairAnswers = (questions: BorrowerQuestion[], answers: BorrowerAnswer[]) =>
   questions.map((q) => {
      const a = answers.find((x) => x.id === q.id);
      const answer = a?.a?.startsWith(PHOTO_ANSWER_PREFIX) ? '📸 sent a screenshot' : (a?.a ?? null);
      return { id: q.id, question: q.team || q.en, asked_them: q.en, answer, via: a?.via ?? null, at: a?.at ?? null };
   });

// ---- Name check once Didit has their name ---------------------------------------------------------

/**
 * A send whose name couldn't be checked (no Didit yet), now that Didit has their name: the new checks
 * and flags, or null when there's nothing to do (already checked, no name on the document). A mismatch
 * found this late only flags the team (FLAG_ONLY): they may already be through onboarding. A name that
 * can't be compared (one word that is not theirs, nameLevel null) is no match: a person looks. Pure.
 */
export const nameRecheck = (
   doc: {
      flags: Flag[] | null;
      checks: CheckSection[] | null;
      extracted: { holder_name?: string | null; doc_type?: string | null; name_read?: NameRead } | null;
   },
   kycName: string
): { flags: Flag[]; checks: CheckSection[]; matched: boolean; holder: string; unsure: boolean; tell: boolean } | null => {
   const flags = doc.flags ?? [];
   const holder = doc.extracted?.holder_name?.trim() ?? '';
   if (!holder || !kycName.trim() || !flags.some((f) => f.code === 'name_not_checked')) return null;
   // Only a form's own label ("Name of customer"): no name on it at all, nobody has to look.
   const noName: Flag | null = isName(holder)
      ? null
      : { code: 'name_not_on_document', severity: 'info', detail: 'No name is printed on this document, so nothing was compared with their ID.' };
   // One word that is not theirs ("Lunaria") can be a nickname they gave the account or somebody else. We can't tell, so
   // a person looks (paperChecks.ts has the same rule). Until 2026-12-27 it was written down as a match.
   // A business permit keeps its own note: the name on it is the business's.
   const cantTell = !noName && nameLevel(holder, kycName) === null;
   const permit = doc.extracted?.doc_type === 'business_permit';
   const oneWord: Flag | null =
      cantTell && !permit
         ? {
              code: 'name_unsure',
              severity: 'orange',
              detail: `The only name on it is “${holder}”, their ID says “${kycName}”. One word is not enough to tell if it is theirs. Look at the paper.`
           }
         : null;
   const unsure = noName ?? oneWord ?? nameFlags({ ...doc.extracted, holder_name: holder }, kycName).find((f) => f.code === 'name_unsure');
   const matched = !unsure && !cantTell && namesMatch(holder, kycName);
   const flag: Flag = unsure
      ? unsure
      : matched
      ? { code: 'name_matched_after_id', severity: 'info', detail: `Matches their ID name “${kycName}” (checked after Didit).` }
      : nameMismatchFlag(doc.extracted?.doc_type, holder, kycName, ' (checked after Didit)');
   const nextFlags = [...flags.filter((f) => f.code !== 'name_not_checked' && f.code !== flag.code), flag];
   const checks = (doc.checks ?? []).map((c) =>
      c.key === 'identity'
         ? { ...c, status: matched ? ('pass' as const) : noName ? ('skip' as const) : flag.severity === 'red' ? ('fail' as const) : ('warn' as const), notes: [flag.detail] }
         : c
   );
   return { flags: nextFlags, checks, matched, holder, unsure: !!unsure, tell: !matched && !noName };
};

/**
 * How old a paper may be for the borrower to be asked whose name is on it, once their ID is checked. The question reaches them on
 * Messenger too (paper_questions_to_tell goes by when it was asked, not by when the paper was sent), so an older paper goes to
 * the team only. The same 14 days as the questions in the app (my_income_doc_questions).
 */
export const ASK_NAME_DAYS = 14;

/**
 * kyc-cross-check, right after it stores Didit results: their proof-of-income sends from the last 120
 * days that said "name not checked yet" get compared with the ID name now. Matches update quietly; a
 * mismatch is posted to the KYC Telegram group + Discord, once: whoever saves the result posts it. The borrower is asked
 * about a recent paper only (ASK_NAME_DAYS). Never changes risk, score or a decision.
 * dry = only counts: nothing saved, nobody told.
 */
export const recheckIncomeNamesAfterId = async (supabase: SupabaseClient, userId: string, kycName: string, opts: { dry?: boolean } = {}) => {
   const { data: docs, error } = await supabase
      .from('income_documents')
      .select('id, created_at, flags, checks, extracted')
      .eq('user_id', userId)
      .eq('status', 'done')
      .gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString());
   if (error) throw new Error(`papers not read: ${error.message}`);
   const mismatches: Array<{ id: string; holder: string; old: boolean; unsure: boolean }> = [];
   let updated = 0;
   let failed = 0;
   for (const d of (docs ?? []) as Array<{ id: string; created_at: string; flags: Flag[] | null; checks: CheckSection[] | null; extracted: { holder_name?: string | null } | null }>) {
      const next = nameRecheck(d, kycName);
      if (!next) continue;
      const old = !(Date.parse(d.created_at) > Date.now() - ASK_NAME_DAYS * 86_400_000);
      if (opts.dry) {
         updated += 1;
         if (next.tell) mismatches.push({ id: d.id, holder: next.holder, old, unsure: next.unsure });
         continue;
      }
      // Only if it still says "not checked" (two runs at once don't both post). As JSON text: a plain list goes out as
      // {[object Object]}, the database refuses it, and until 2026-12-27 nothing was ever saved here.
      const { data: saved, error: saveError } = await supabase
         .from('income_documents')
         .update({ flags: next.flags, checks: next.checks })
         .eq('id', d.id)
         .contains('flags', JSON.stringify([{ code: 'name_not_checked' }]))
         .select('id')
         .maybeSingle();
      // One that failed never keeps the others, or their post, from going on.
      if (saveError) {
         failed += 1;
         console.error('income name recheck not saved', d.id, saveError.message);
         continue;
      }
      if (!saved) continue;
      updated += 1;
      if (!next.tell) continue;
      mismatches.push({ id: d.id, holder: next.holder, old, unsure: next.unsure });
      // Can't tell = a person looks first (nobody is asked about our own doubt).
      if (old || next.unsure) continue;
      const asked = await askWhosePaper(supabase, d.id, false).catch((err) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      if (!asked.ok) console.error('whose paper not asked', d.id, 'error' in asked ? asked.error : '');
   }
   if (mismatches.length && !opts.dry) {
      const [{ data: user }, { data: chat }] = await Promise.all([
         supabase.from('users').select('username, display_name').eq('id', userId).maybeSingle(),
         supabase.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle()
      ]);
      const who = personOf(user, userId);
      for (const { id: docId, holder, old, unsure } of mismatches) {
         const notAsked = old || unsure ? (unsure ? 'They were not asked about it.' : `They were not asked about it: the paper is more than ${ASK_NAME_DAYS} days old.`) : '';
         const text = `🪪 ${who}: name on their proof of income reads “${holder}”. ${unsure ? `We can't tell if that is their ID name` : 'That is not their ID name'} “${kycName}”.
Checked now that Didit is done. Nothing was blocked — look before funding.${notAsked ? `\n${notAsked}` : ''}`;
         if (chat?.value) await sendTelegramMessage(chat.value, text, { inlineKeyboard: incomeDocKeyboard(docId, true, userId) }).catch(() => undefined);
         await postDiscord(
            toDiscord({
               title: unsure ? `🪪 Can't tell if the name matches their ID: ${who}` : `🪪 Name doesn't match their ID: ${who}`,
               url: incomeDocUrl(docId),
               tone: 'bad',
               facts: [
                  { label: 'On the proof of income', value: holder },
                  { label: 'On their ID', value: kycName }
               ],
               checks: [],
               footer: `Nothing was blocked. Look before funding.${notAsked ? ` ${notAsked}` : ''}`,
               buttons: incomePostButtons(docId, userId, false)
            }),
            { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
         ).catch(() => undefined);
      }
   }
   return { updated, mismatches: mismatches.length, failed };
};

/**
 * The same check for people whose ID was done before it could save (kyc-cross-check {"income_names": [user ids]}), against
 * the name on their newest approved ID. dry = only counts.
 */
export const recheckIncomeNamesFor = async (supabase: SupabaseClient, userIds: string[], dry = true) => {
   const people: Array<{ user: string; updated: number; mismatches: number; failed: number } | { user: string; skipped: string }> = [];
   for (const user of userIds) {
      const { data: id, error } = await supabase
         .from('kyc_identities')
         .select('full_name')
         .eq('user_id', user)
         .ilike('session_status', 'approved')
         .not('full_name', 'is', null)
         .order('session_created_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      if (error) throw new Error(`ID not read: ${error.message}`);
      const name = (id as { full_name?: string | null } | null)?.full_name?.trim();
      people.push(name ? { user, ...(await recheckIncomeNamesAfterId(supabase, user, name, { dry })) } : { user, skipped: 'no approved ID' });
   }
   return { ok: true, dry, people };
};

/** The Discord posts' buttons: each opens a page. Pure. */
const incomePostButtons = (docId: string, userId: string, decide: boolean) => [
   { text: decide ? '👀 Open and decide' : '👀 Open the paper', url: incomeDocUrl(docId) },
   { text: '👤 Profile', url: adminProfileUrl(userId) }
];

/** The team post after they answered. Pure. */
export const answersText = (who: string, pairs: ReturnType<typeof pairAnswers>, ai: AiDirection | null, teamOnly = false) =>
   [
      `💬 ${who} answered the AI's questions`,
      ...pairs.map((p) => `❓ ${p.asked_them}\n💬 ${p.answer ?? '(no answer)'}${p.via === 'messenger' ? ' · on Messenger' : ''}`),
      ai
         ? `With the answers → ${opinionText(ai)}`
         : teamOnly
           ? 'About other money: only for you. The AI did not read these answers.'
           : 'The AI couldn’t re-read it — decide from the answers above.'
   ].join('\n\n');

/** OPINION_READS opinions at once (same time as one), combined. Earlier opinions on this borrower go in too. */
const writeDirection = async (apiKey: string, input: Record<string, unknown>, definitions = false, lessons: readonly string[] = []): Promise<AiDirection | null> => {
   const reads = await Promise.all(
      Array.from({ length: OPINION_READS }, () =>
         writeOpinion(apiKey, input, definitions, lessons).catch((err) => {
            console.warn('income doc opinion failed', err instanceof Error ? err.message : err);
            return null;
         })
      )
   );
   return combineOpinions(reads.filter((o): o is AiOpinion => o !== null));
};

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
   [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

const personOf = (user: { username?: string | null; display_name?: string | null } | null, id: string) =>
   user?.display_name?.trim() || (user?.username ? `@${user.username}` : id.slice(0, 8));

/** The team's result post. It answers the first post, which names the person; read again or first post lost = it says who itself. Pure. */
export const resultPost = (body: string, about: { who: string; whoLine?: string; loanLine?: string }, first: 'posted' | 'lost' | 'read again') => {
   if (first === 'posted') return body;
   const head = `📄 Proof of income from ${about.who}`;
   const lines = first === 'lost' ? [head, about.whoLine, about.loanLine] : [`${head}, read now (our first read did not work)`];
   return `${lines.filter(Boolean).join('\n')}\n\n${body}`.slice(0, 3900);
};

/** The note messengerPhotoIntake.ts puts on income documents made from photos sent in the Messenger chat. */
export const MESSENGER_PHOTO_NOTE = 'Sent on Messenger';
/**
 * Photos sent on Messenger when nobody asked for proof (messengerPhotoIntake 'unasked', 2026-12-02): they're
 * already in the borrower's support ticket and got no reply yet, so not-proof stays silent and proof gets
 * ackUnaskedProof.
 */
export const MESSENGER_PHOTO_NOTE_UNASKED = 'Sent on Messenger · unasked';
/** Any send picked up from the Messenger chat (asked for or not). Pure. */
export const isMessengerPhotoNote = (note: string | null | undefined) => note === MESSENGER_PHOTO_NOTE || note === MESSENGER_PHOTO_NOTE_UNASKED;

/**
 * A Messenger photo we took as proof of income but isn't one: open (or add to) their Messenger support
 * ticket, so a question sent as a screenshot isn't lost. Never throws.
 */
const ticketForMessengerPhoto = async (supabase: SupabaseClient, userId: string, text: string) => {
   try {
      const { data: u } = await supabase.from('users').select('messenger_psid').eq('id', userId).maybeSingle();
      if (!u?.messenger_psid) return;
      // Loaded here (not at the top): messengerSupport pulls in a lot, and only this path needs it.
      const { openMessengerTicket } = await import('./messengerSupport.ts');
      await openMessengerTicket(supabase, {
         contactId: u.messenger_psid,
         facebookName: null,
         userId,
         text,
         hasAttachment: true,
         at: Date.now()
      });
   } catch (err) {
      console.error('messenger photo ticket failed', err instanceof Error ? err.message : err);
   }
};

// Just a thank-you: a screenshot of the app, a booking, a selfie is obviously not proof of income, so
// don't lecture them about it (2026-11-27). The team still gets a support ticket for it.
export const PHOTO_NOT_PROOF_REPLY: Record<'en' | 'fil' | 'id', string> = {
   en: 'Thanks for sending it! 🦛',
   fil: 'Salamat sa pag-send! 🦛',
   id: 'Terima kasih sudah mengirim! 🦛'
};

/** A Messenger photo that isn't proof: the plain thank-you in their chat. False when it couldn't be sent. */
const replyPhotoNotProof = async (supabase: SupabaseClient, userId: string) => {
   const { data: u } = await supabase.from('users').select('messenger_psid, preferred_locale, market').eq('id', userId).maybeSingle();
   if (!u?.messenger_psid) return false;
   const sent = await sendMessengerMessage(u.messenger_psid, { text: PHOTO_NOT_PROOF_REPLY[langOf(u.preferred_locale, u.market)], sameIsNoise: true, label: 'photo_thanks' });
   if (!sent.ok) console.error('messenger photo not-proof reply failed', sent.reason);
   return sent.ok;
};

/**
 * We were waiting for their proof and told them "we're checking": say what the photo is and the one thing to
 * send instead (George, 2026-12-13: ten GCash receipts got only "Thanks for sending it!"). A live wording lesson
 * for exactly this kind of photo (uploadLessons.ts, learned each morning) replaces the two lines. A Moodeng
 * screen, an error, a chat or a selfie (tellsWhy) keeps the thank-you. Returns what they were told.
 */
const replyPhotoWhy = async (
   supabase: SupabaseClient,
   userId: string,
   why: { reason: string; files: number; institution: string | null }
): Promise<{ told: 'why' | 'lesson' | 'thanks' | 'none'; lessonId: string | null }> => {
   const { data: u } = await supabase.from('users').select('messenger_psid, preferred_locale, market').eq('id', userId).maybeSingle();
   if (!u?.messenger_psid) return { told: 'none', lessonId: null };
   const lang = langOf(u.preferred_locale, u.market);
   const says = tellsWhy(why.reason);
   const lesson = says ? lessonFor(why.reason, await loadWordingLessons(supabase)) : null;
   const text = says
      ? photoWhyReply(lang, { kind: photoKindOf(why.reason), files: why.files, institution: why.institution, market: u.market, lesson, url: await sendLinkFor(supabase, userId) })
      : PHOTO_NOT_PROOF_REPLY[lang];
   const sent = await sendMessengerMessage(u.messenger_psid, { text, sameIsNoise: true, label: says ? 'photo_why' : 'photo_thanks' });
   if (!sent.ok) {
      console.error('messenger photo not-proof reply failed', sent.reason);
      return { told: 'none', lessonId: null };
   }
   return { told: !says ? 'thanks' : lesson ? 'lesson' : 'why', lessonId: lesson?.id ?? null };
};

/**
 * A Messenger photo the AI says isn't proof of income at all (a Moodeng or wallet screen, an error, a selfie,
 * a chat): it's not posted to the team as proof and its document is removed, so it never shows on the call
 * sheet or in proof history — only a support ticket, in case it's a question (George, 2026-11-30). A file with
 * AI-made / editing tags still goes the loud way. Pure.
 */
export const quietNotProof = (o: { fromMessenger: boolean; readable: boolean; docType: Extracted['doc_type']; fileWarnings: boolean }) =>
   o.fromMessenger && !o.readable && o.docType === 'other' && !o.fileWarnings;

const UNASKED_PROOF_ACK: Record<'en' | 'fil' | 'id', string> = {
   en: 'Got your proof of income ✅ The team will look at it and message you here. Thank you! 🦛',
   fil: 'Natanggap namin ang proof of income mo ✅ Titingnan ito ng team at magme-message kami dito. Salamat! 🦛',
   id: 'Bukti penghasilanmu sudah kami terima ✅ Tim kami akan mengeceknya dan mengabari di sini. Terima kasih! 🦛'
};

/** A send closed by the automatic gambling reject gets no "got your proof" thank-you. Pure. */
export const unaskedAckSkipped = (decidedBy: string | null | undefined): boolean => decidedBy === GAMBLING_DECIDED_BY || decidedBy === SAMPLE_DECIDED_BY;

/**
 * After the read of an unasked Messenger send: if it was kept as proof and nothing has told them about it yet
 * (not a resend ask, not auto-approved — those notify on their own), say we got it. Never throws.
 */
export const ackUnaskedProof = async (supabase: SupabaseClient, id: string) => {
   try {
      const { data: doc } = await supabase.from('income_documents').select('user_id, note, status, verdict, notified_at, decided_by').eq('id', id).maybeSingle();
      if (!doc || doc.note !== MESSENGER_PHOTO_NOTE_UNASKED || doc.status !== 'done' || doc.verdict === 'resend' || doc.notified_at) return false;
      // Rejected for gambling a moment ago (incomeDocGambling.ts): they were told the application is closed, so no
      // "the team will look at it" after that.
      if (unaskedAckSkipped(doc.decided_by)) return false;
      const { data: u } = await supabase.from('users').select('messenger_psid, preferred_locale, market').eq('id', doc.user_id).maybeSingle();
      if (!u?.messenger_psid) return false;
      const lang = langOf(u.preferred_locale, u.market);
      // …and where the next one goes: their website link, not the chat (sendLink.ts).
      const url = await sendLinkFor(supabase, doc.user_id);
      const sent = await sendMessengerMessage(u.messenger_psid, { text: [UNASKED_PROOF_ACK[lang], ...(url ? [nextTimeLine(lang, url)] : [])].join('\n\n'), answers: true });
      if (!sent.ok) {
         console.error('unasked proof ack failed', sent.reason);
         return false;
      }
      await supabase.from('income_documents').update({ notified_at: new Date().toISOString() }).eq('id', id);
      return true;
   } catch (err) {
      console.error('unasked proof ack failed', err instanceof Error ? err.message : err);
      return false;
   }
};

// Kinds read as a list of transactions: a single payment or repayment receipt reads as one of these with a row or two.
const HISTORY_DOC_TYPES = new Set<Extracted['doc_type']>(['gcash_history', 'maya_history', 'bank_statement', 'remittance', 'gig_earnings', 'seller_payout', 'freelance_earnings']);

/**
 * A readable send nobody asked for that still isn't proof of income: not a financial document at all, or a
 * history with under 3 rows (a payment / repayment receipt). Fake signs always go to the team. Pure.
 */
export const unaskedNotProof = (o: { docType: Extracted['doc_type']; rows: number; fileWarnings: boolean }) =>
   !o.fileWarnings && (o.docType === 'other' || (HISTORY_DOC_TYPES.has(o.docType) && o.rows < 3));

/**
 * The team chat row and the income_definitions setting from one telegram_bot_settings query (keys
 * kyc_alert_chat_id and INCOME_DEFINITIONS_KEY). The chat comes back as the single-row query gave it. Pure.
 */
export const chatAndDefinitions = (rows: unknown): { chat: { value: string } | null; definitions: boolean } => {
   const list = Array.isArray(rows) ? (rows as Array<{ key?: unknown; value?: unknown }>) : [];
   const chat = list.find((r) => r?.key === 'kyc_alert_chat_id');
   return {
      chat: chat ? { value: chat.value as string } : null,
      definitions: incomeDefinitionsOnValue(list.find((r) => r?.key === INCOME_DEFINITIONS_KEY)?.value)
   };
};

const GARBLED_HOLDS: ReadonlySet<string> = new Set([GARBLED_LOOK_FLAG, GARBLED_BEFORE_FLAG, SAMPLE_LOOK_FLAG]);
/**
 * Was an earlier paper of theirs refused for garbled print, with no paper approved by a person since? Then the next one is
 * for a person too. Unreadable = no. Never throws.
 */
const garbledBefore = async (supabase: SupabaseClient, userId: string, id: string): Promise<boolean> => {
   try {
      const { data } = await supabase
         .from('income_documents')
         .select('created_at')
         .eq('user_id', userId)
         .neq('id', id)
         .contains('flags', JSON.stringify([{ code: GARBLED_FLAG }]))
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      if (!data) return false;
      const { data: cleared } = await supabase
         .from('income_documents')
         .select('id')
         .eq('user_id', userId)
         .eq('decision', 'approved')
         .not('decided_by', 'like', 'auto%')
         .gt('decided_at', data.created_at)
         .limit(1);
      return !cleared?.length;
   } catch {
      return false;
   }
};

/** One send end to end: ping the team, read it, check it, save the result, reply under the ping. */
export const analyseIncomeDocument = async (
   supabase: SupabaseClient,
   id: string,
   apiKey: string | null | undefined,
   /** `typedPassword`: what they typed on /documents for a locked PDF (incomeDocPassword.ts). This one read only, in memory. */
   opts: {
      typedPassword?: string;
      /** Read again by itself after our side failed (paperRetry.ts): which try this is. The team has the files already. */
      retry?: number;
      /** With retry: they sent another paper after this one, so this late read tells the team and does nothing else. */
      teamOnly?: boolean;
      /** With retry: their account is closed. As teamOnly, and the team's post says so. */
      closed?: boolean;
   } = {}
) => {
   const startedAt = Date.now();
   const { data: row, error: rowError } = await supabase
      .from('income_documents')
      .select('id, user_id, files, note, status, requested_amount, requested_repay, created_at')
      .eq('id', id)
      .maybeSingle();
   if (rowError || !row) return { ok: false, error: rowError?.message ?? 'not found' };
   if (row.status !== 'pending') return { ok: true, skipped: row.status };

   const files = (row.files ?? []) as Array<{ path: string; name?: string; mime?: string }>;
   const [{ data: user, error: userError }, { data: kyc }, { data: loans }, { data: chatRows }, { data: stepsRow }, { data: aiAutoRow }, { data: leanSwitchRow }, { data: monthSwitchRow }] = await Promise.all([
      supabase
         .from('users')
         .select('username, display_name, monthly_income, market, whatsapp_number, loan_access_status, account_status, loan_requests_blocked, blocked_for_good_at')
         .eq('id', row.user_id)
         .maybeSingle(),
      supabase
         .from('kyc_identities')
         .select('full_name')
         .eq('user_id', row.user_id)
         .not('full_name', 'is', null)
         .order('session_created_at', { ascending: false })
         .limit(1)
         .maybeSingle(),
      supabase
         .from('loans')
         .select('id, loan_amount, total_repayment_amount, due_date, loan_status, created_at, funded_at, on_hold_reason')
         .eq('borrower_user_id', row.user_id)
         .eq('repayment_status', 'Unpaid')
         .order('created_at', { ascending: false })
         .limit(20),
      // The team chat, the income_definitions setting (incomeDefinitions.ts), document_scans (documentScans.ts) and the
      // gambling merchant list (statementGambling.ts), in one query.
      supabase.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', INCOME_DEFINITIONS_KEY, DOCUMENT_SCANS_KEY, 'gambling_merchants', BETS_SETTING_KEY, PAY_PAPER_ASK_SWITCH, PAPER_CHECKS_SWITCH, PAPER_RETRY_KEY, PHOTO_READER_KEY, PAPER_CUT_OFF_KEY, UNREAD_PHOTOS_KEY, GARBLED_WORDS_KEY, SAMPLE_PAPERS_KEY, REQUEST_QUESTIONS_SWITCH]),
      supabase.from('telegram_bot_settings').select('value').eq('key', 'income_doc_tiers').maybeSingle(),
      supabase.from('telegram_bot_settings').select('value').eq('key', 'income_doc_ai_auto').maybeSingle(),
      supabase.from('telegram_bot_settings').select('value').eq('key', LEAN_LEND_SWITCH).maybeSingle(),
      supabase.from('telegram_bot_settings').select('value').eq('key', PAYSLIP_MONTH_SWITCH).maybeSingle()
   ]);
   const payslipMonthOn = String(monthSwitchRow?.value ?? '').trim().toLowerCase() === 'on';
   // Rejected or blocked: never approved by itself and never messaged about it (the team decides, see notifyIncomeDecision).
   if (userError) console.error('income doc: user read failed', userError.message);
   const closedAccount = opts.closed === true;
   const teamOnly = opts.teamOnly === true || closedAccount;
   const canAsk = !teamOnly && canAskUnlessUnread(user, userError);
   const { chat, definitions } = chatAndDefinitions(chatRows);
   // On: a read that fails on our side waits and is tried again by itself (paperWait.ts).
   const waits = paperRetryOn(chatRows);
   const retry = opts.retry ?? 0;
   // document_scans on: the reader also gets SCAN_NOTE and its whole output is kept as a copy (keepCopy below).
   const scans = scansFromRows(chatRows);
   const photosOn = photoReaderOnValue(((chatRows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === PHOTO_READER_KEY)?.value);
   // The team's gambling list (else the seed), as pre-screening uses it.
   const merchants = gamblingMerchantsFrom(((chatRows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === 'gambling_merchants')?.value);
   const betsUnder = smallBetsUnder(((chatRows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === BETS_SETTING_KEY)?.value);

   const loan = loans?.[0] ?? null;
   const { amount: askedAmount, repay: askedRepay, due_date: askedDue } = judgedAsk(row, loans);
   let steps: IncomeDocStep[] = [];
   try {
      steps = parseSteps(JSON.parse(stepsRow?.value ?? '[]'));
   } catch {
      steps = [];
   }
   const step = stepFor(askedAmount, steps);

   // 0. Tell the team now — the AI read follows as a reply.
   const who = personOf(user, row.user_id);
   const stepLine = step ? ` · $${step.min} step${step.autoApprove ? ' (approves itself if every check passes)' : ''}` : '';
   const loanLine =
      askedAmount != null
         ? `${loan?.loan_status === 'Lent' && row.requested_amount == null ? 'Has a loan' : 'Asking'} $${askedAmount}${askedRepay ? ` → repay $${askedRepay}` : ''}${stepLine}`
         : 'No open request';
   const docUrl = incomeDocUrl(id);
   // The link the team copies to the borrower (Messenger etc.) to send it again, with their ask kept.
   const [ownAmount, ownRepay] = [row.requested_amount ?? askedAmount, row.requested_repay ?? askedRepay];
   const resendLink = `${DOCUMENTS_URL}${ownAmount != null ? `?back=loan&amount=${ownAmount}${ownRepay ? `&repay=${ownRepay}` : ''}` : ''}`;
   const resendRow: TelegramInlineKeyboard[number] = [{ text: '📋 Copy resend link for them', copy_text: { text: resendLink } }];
   const idName = kyc?.full_name?.trim();
   // What they said, never the band we placed them in (saidPay.ts).
   const signUp = await loadSignUpPay(supabase, row.user_id);
   const said = saidPayCode(user?.monthly_income, signUp);
   const whoLine = [user?.username ? `@${user.username}` : null, idName && idName !== who ? `ID name: ${idName}` : null, saidIncome(said) ? `says they earn ${saidIncome(said)} a month` : null]
      .filter(Boolean)
      .join(' · ');
   // Affiliate link + pre-screening (journey v2: this send is their AI check before onboarding).
   const { data: screening } = await supabase.rpc('team_screening_line', { p_user_id: row.user_id });
   const ping = [`📄 Proof of income from ${who}`, whoLine || null, typeof screening === 'string' && screening ? screening : null, `${files.length} file${files.length === 1 ? '' : 's'}${row.note ? ` · "${row.note}"` : ''} (attached below)`, loanLine]
      .filter(Boolean)
      .join('\n');
   // Photos picked up from their Messenger chat: nothing is posted until the AI has seen them, so a Moodeng
   // screen or an error screenshot is never announced as proof of income (quietNotProof).
   const fromMessenger = isMessengerPhotoNote(row.note);
   const unasked = row.note === MESSENGER_PHOTO_NOTE_UNASKED;
   let pingId: number | undefined;
   let pingLost = false;
   // Read again: the ping and the files went out the first time, so the result says whose paper it is instead.
   let announced = retry > 0;
   let filesSent = retry > 0;
   const uploads: TelegramUpload[] = [];
   // The files themselves, under the ping, so the team opens them inside Telegram (once, after the ping).
   const sendFiles = async () => {
      if (filesSent || !uploads.length || !chat?.value) return;
      filesSent = true;
      await sendTelegramFiles(chat.value, uploads, { replyToMessageId: pingId });
   };
   const announce = async () => {
      if (announced) return;
      announced = true;
      if (chat?.value) {
         try {
            const sent = (await sendTelegramMessage(chat.value, ping, { inlineKeyboard: [...incomeDocLinkRows(id, row.user_id), resendRow] })) as { message_id?: number } | undefined;
            pingId = sent?.message_id;
         } catch (err) {
            pingLost = true;
            console.error('income doc ping failed', err);
         }
      }
      await sendFiles();
   };
   if (!fromMessenger) await announce();
   // Discord hears once, with the result: a short post with buttons (incomePost.ts). Telegram keeps its full text.
   // The result (read OK, couldn't read, resend asked…) goes to both places the ping went.
   // One that waits for the team carries 👀 Check + ✅ Approve / ❌ Reject on Telegram and, when the
   // Discord bot is set up, on Discord too (incomeDocCards.ts). Otherwise Discord gets a webhook post
   // that links to the same Admin page.
   // Telegram: always a link to this document + the resend link; Approve / Reject unless it already
   // approved itself (a resend ask can still be approved anyway, like on the admin page).
   // Pre-screened in the last 14 days: the result also goes under their card in the Pre Screening group
   // (George 2026-11-23: the team looks there), with the same Approve / Reject as the Approvals & Risk copy
   // (George 2026-12-12: he read the result there and found nothing to tap). Whichever card is tapped first
   // decides; the other one says who decided it.
   const { data: psRow } = await supabase
      .from('pre_screenings')
      .select('team_card')
      .eq('user_id', row.user_id)
      .gte('created_at', new Date(Date.now() - 14 * 86400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   const psCard = psRow?.team_card as { chat?: number | string; msg?: number } | null;
   const reply = async (body: string, post: TeamCard, waiting = false, decide = waiting) => {
      await announce();
      const text = resultPost(withoutRowCodes(body), { who, whoLine, loanLine }, retry ? 'read again' : pingLost ? 'lost' : 'posted');
      if (psCard?.chat && psCard.msg && String(psCard.chat) !== String(chat?.value)) {
         const head = fromMessenger ? `📄 Proof of income sent on Messenger (${files.length} file${files.length === 1 ? '' : 's'}) — result` : '📄 Proof of income result';
         await sendTelegramMessage(psCard.chat, `${head}\n\n${text}`.slice(0, 3900), { replyToMessageId: psCard.msg, inlineKeyboard: incomeDocKeyboard(id, decide, row.user_id) }).catch((err) =>
            console.error('income doc result under pre-screening failed', err)
         );
      }
      if (chat?.value) {
         await sendTelegramMessage(chat.value, text, { replyToMessageId: pingId, inlineKeyboard: [...incomeDocKeyboard(id, decide, row.user_id), resendRow] }).catch((err) =>
            console.error('income doc result failed', err)
         );
      }
      const payload = toDiscord(post);
      if (waiting && (await postIncomeDocDiscordCard(supabase, id, payload.embeds![0]))) return;
      // Remembered while it waits: notifyIncomeDecision writes the outcome on it.
      await postDiscord(payload, {
         prefer: ['DISCORD_KYC_WEBHOOK_URL'],
         ...(waiting ? { ref: { svc: supabase, kind: 'income_doc', refId: id } } : {})
      }).catch(() => undefined);
   };

   // How a locked PDF was opened ("🔒 opened with the standard password"), added to the team's reply. No password.
   let unlockLine: string | null = null;
   const finish = async (patch: Record<string, unknown>, replyText?: string, more: { missing?: string[]; onFile?: string | null } = {}) => {
      if (retry) {
         const { data: now } = await supabase.from('income_documents').select('decision').eq('id', id).maybeSingle();
         if (now?.decision) throw new DecidedMeanwhile();
      }
      await supabase
         .from('income_documents')
         .update({ ...(waits || retry ? { read_retry_at: null } : {}), ...patch, analyzed_at: new Date().toISOString() })
         .eq('id', id);
      if (replyText && unlockLine) replyText = `${replyText}\n${unlockLine}`;
      if (replyText && teamOnly) replyText = `${closedAccount ? BLOCKED_LINE : TEAM_ONLY_LINE}\n${replyText}`;
      else if (replyText && !canAsk) replyText = `${patch.verdict === 'resend' ? `🚫 ${CANNOT_REQUEST_LINE}` : BLOCKED_LINE}\n${replyText}`;
      // Not a resend ask and not approved by itself → it waits for the team's Approve / Reject.
      // ... nor one closed by the automatic gambling reject (the borrower was rejected: nothing left to decide).
      const closed = patch.decision === 'approved' || patch.decided_by === GAMBLING_DECIDED_BY || patch.decided_by === SAMPLE_DECIDED_BY;
      const waiting = patch.verdict !== 'resend' && !closed;
      if (replyText) {
         const buttons = incomePostButtons(id, row.user_id, waiting);
         const post = safeCard(
            () =>
               incomePost({
                  who,
                  url: docUrl,
                  account: whoLine || null,
                  loan: loanLine,
                  patch,
                  waiting,
                  gamblingClosed: patch.decided_by === GAMBLING_DECIDED_BY,
                  sampleClosed: patch.decided_by === SAMPLE_DECIDED_BY,
                  blocked: closedAccount || (!canAsk && !teamOnly),
                  resendText: patch.verdict === 'resend' ? RESEND_TEXT[patch.resend_reason as ResendReason] : null,
                  ...more,
                  onFile: [unlockLine, more.onFile].filter(Boolean).join('\n') || null,
                  buttons
               }),
            { title: `📄 Proof of income: ${who}`, url: docUrl, buttons }
         );
         await reply(replyText, post, waiting, !closed);
      }
      // Indonesia track: "✅ Bukti penghasilan selesai — langkah berikutnya: …" on Telegram, unless
      // they're asked to resend it or it approved itself (those get their own message).
      if (patch.verdict !== 'resend' && !closed && !retry) await notifyIdNextStep(supabase, row.user_id, 'income');
      return { ok: patch.status === 'done', ...patch };
   };
   // A problem the borrower can fix: tell them now (card + push/Messenger/Telegram) and the team in the reply.
   // If it also carries fake signs (e.g. an AI-made image), the borrower is still only asked for a
   // real document, but the team gets a 🚨 alert in the fraud group + Discord and it stays on the
   // admin "to review" list (risk 'red').
   const askResend = async (patch: Record<string, unknown>, reason: ResendReason, teamNote: string) => {
      // Gambling is red but not a fake sign: it's in the team note (memo), not a fraud alert.
      // An AI stamp alone is not one either: it may be a photo enhancer (ENHANCER_NOTE). It is still red on the review list.
      const fraud = ((patch.flags as Flag[] | undefined) ?? []).filter((f) => f.severity === 'red' && f.code !== GAMBLING_FLAG && f.code !== 'ai_label');
      const result = await finish(
         { ...patch, ...(teamOnly ? { verdict: 'needs_review' } : { verdict: 'resend', resend_reason: reason }), checks: patch.checks ?? buildSections([], { ok: false, note: teamNote }) },
         `${fraud.length ? '🚨 Fraud signs · ' : ''}${canAsk ? VERDICT_LINE.resend : '↩️ Would have asked them to resend'}: ${RESEND_TEXT[reason]}\n\n${teamNote}`.slice(0, 3900)
      );
      // A photo picked up from their Messenger chat that isn't a financial document (a selfie, an error
      // screenshot, a job photo) may really be a question: open a support ticket so the team sees it, and
      // tell them a person will answer — not the robotic "Let's try that again" (someone
      // may send a screenshot of the page they are stuck on and get "doesn't look like proof of income").
      const messengerPhoto = reason === 'not_financial' && fromMessenger;
      if (teamOnly || (messengerPhoto && unasked)) {
         // Nobody asked for it and it's already in their support ticket (or it is an older paper): nothing to tell them.
      } else {
         if (messengerPhoto) await ticketForMessengerPhoto(supabase, row.user_id, `📷 Photo sent on Messenger isn't a financial document (a question? a screenshot?): ${docUrl}`);
         if (messengerPhoto && (await replyPhotoNotProof(supabase, row.user_id))) {
            await supabase.from('income_documents').update({ notified_at: new Date().toISOString() }).eq('id', id);
         } else {
            await notifyIncomeDecision(supabase, id);
         }
      }
      if (fraud.length) {
         const alert = `🚨 Possible fraud: ${who} sent this as proof of income\n${fraud.map((f) => `• ${f.detail}`).join('\n')}\n${loanLine}`;
         const { data: fraudChat } = await supabase.from('telegram_bot_settings').select('value').eq('key', 'fraud_alert_chat_id').maybeSingle();
         if (fraudChat?.value) {
            await sendTelegramMessage(fraudChat.value, alert, { inlineKeyboard: [...incomeDocLinkRows(id, row.user_id), resendRow] }).catch(() => undefined);
         }
      }
      return result;
   };
   // A Messenger photo that isn't proof at all: a support ticket (with the photos, for 7 days) and a reply saying
   // what it is and what to send instead (photoNotProofWhy.ts), then the document is removed — no team post, nothing on the call sheet or in proof history.
   // Betting on it is told to the team before the row goes (receiptBets.ts): with the row gone, nothing else would say it.
   const dropNotProof = async (what: string, read: ReceiptRead) => {
      const institution = read.institution ?? null;
      const betting = tellReceiptBets(
         supabase,
         () => receiptFind(read, { merchants, own: [kyc?.full_name, user?.display_name], paths: files.map((f) => f.path), at: new Date().toISOString() }),
         { userId: row.user_id, who, chat: chat?.value, request: loan?.loan_status === 'Requested' ? { amount: loan.loan_amount } : null, hashes, uploads }
      );
      // Unasked: the photo is already in their support ticket and they got no reply yet. Just remove it.
      if (unasked) {
         await betting;
         await logRefusal(supabase, { userId: row.user_id, unasked: true, reason: what, files: files.length, told: 'none' });
         const { error } = await supabase.from('income_documents').delete().eq('id', id);
         if (error) console.error('income doc: unasked not-proof delete failed', error.message);
         return { ok: true, skipped: 'not_proof', reason: what };
      }
      const links = (
         await Promise.all(
            files.map((f) =>
               supabase.storage
                  .from('income-docs')
                  .createSignedUrl(f.path, 7 * 86_400)
                  .then((r: { data: { signedUrl?: string } | null }) => r.data?.signedUrl ?? null)
                  .catch(() => null)
            )
         )
      ).filter(Boolean);
      await ticketForMessengerPhoto(
         supabase,
         row.user_id,
         `📷 Photo sent on Messenger — not proof of income: ${what}. Not posted as proof or put on the call sheet${tellsWhy(what) ? '; they were told what to send instead' : ''}. Check if it's a question or a problem.${links.length ? `\n${links.join('\n')}` : ''}`
      );
      const told = await replyPhotoWhy(supabase, row.user_id, { reason: what, files: files.length, institution });
      await logRefusal(supabase, { userId: row.user_id, unasked: false, reason: what, files: files.length, told: told.told, lessonId: told.lessonId });
      await betting;
      const { error } = await supabase.from('income_documents').delete().eq('id', id);
      if (error) console.error('income doc: not-proof delete failed', error.message);
      return { ok: true, skipped: 'not_proof', reason: what };
   };
   // Our side failed (download, AI down) — never the borrower's fault, so it goes to the team.
   const toTeam = (patch: Record<string, unknown>, teamNote: string) =>
      finish({ ...patch, verdict: 'needs_review', checks: buildSections([], { ok: false, note: teamNote }) }, `${VERDICT_LINE.needs_review}: ${teamNote}`);

   // Our side failed on this read: with the switch on it waits for the next try (the team is told once), else it goes to
   // the team as before.
   const ourFault = (patch: Record<string, unknown> & { error: string }, teamText: string, warnings = '') => {
      const wait = waits ? waitAfter({ error: patch.error, tries: retry, createdAt: row.created_at, now: Date.now() }) : null;
      const base = { ...patch, verdict: 'needs_review' };
      // Waiting for Claude's batch (claudeLine.ts) is the normal way now, not news: the team gets one post, with the result.
      if (wait) return finish({ ...base, ...wait, error: waitingError(patch.error) }, retry || waitsForClaude(patch.error) ? undefined : `${WAIT_LINE}${warnings}`);
      return finish(base, `${VERDICT_LINE.needs_review}: ${retry ? GAVE_UP_LINE : teamText}${warnings}`);
   };

   if (!apiKey) return toTeam({ status: 'skipped', error: 'DEEPSEEK_API_KEY not set' }, 'no AI key — check the files by hand');
   await supabase.from('income_documents').update({
      status: 'processing',
      loan_id: loan?.id ?? null,
      // A read that gets killed leaves this behind, so it is found and read again.
      ...(waits ? { read_retry_at: new Date(startedAt + KILLED_AFTER_MS).toISOString() } : {})
   }).eq('id', id);

   // 1. Load the files.
   const loaded: LoadedFile[] = [];
   const pdfs: PdfInfo[] = [];
   const hashes: string[] = [];
   const facts: FileFacts[] = [];
   let locked = false;
   let unsupported = false;
   // Photos the amount reader can't open (HEIC): the gambling read can.
   const otherPhotos: LoadedFile[] = [];
   // Locked PDFs wait here for the published-rule passwords (pdfUnlock.ts) before anyone is asked.
   const lockedFiles: Array<LoadedFile & { info: PdfInfo }> = [];
   // Each file's storage path, for the copy (document_scans).
   const pathOf = new Map<Uint8Array, string>();
   for (const f of files) {
      const { data: blob, error } = await supabase.storage.from('income-docs').download(f.path);
      if (error || !blob)
         return ourFault(
            { status: 'failed', error: `download failed: ${f.path}`, checks: buildSections([], { ok: false, note: 'couldn’t open the files' }) },
            'couldn’t open the files'
         );
      let bytes = new Uint8Array(await blob.arrayBuffer());
      pathOf.set(bytes, f.path);
      hashes.push(await sha256(bytes));
      facts.push({ name: f.name ?? `file ${facts.length + 1}`, image: imageInfo(bytes), markers: fileMarkers(bytes) });
      const mime = f.mime && (f.mime === 'application/pdf' || IMAGE_TYPES.has(f.mime)) ? f.mime : blob.type;
      uploads.push({ name: f.name ?? f.path.split('/').pop() ?? 'file', mime: mime || 'application/octet-stream', bytes });
      if (mime === 'application/pdf') {
         let info = readPdfInfo(bytes);
         // They typed its password for the first read and we keep no passwords: the open copy saved then is read instead.
         if (retry && info.encrypted) {
            const { data: open } = await supabase.storage.from('income-docs').download(openPathOf(f.path));
            if (open) {
               bytes = new Uint8Array(await open.arrayBuffer());
               info = readPdfInfo(bytes);
               pathOf.set(bytes, f.path);
            }
         }
         // Only printing or copying locked: opens with no password, so it is read like any other.
         if (info.encrypted && !(await opensWith(bytes, ''))) {
            lockedFiles.push({ name: f.name ?? f.path, mime, bytes, info });
            continue;
         }
         pdfs.push(info);
      } else if (!IMAGE_TYPES.has(mime)) {
         unsupported = true; // HEIC etc.
         if (/^image\//i.test(mime || (f.mime ?? ''))) otherPhotos.push({ name: f.name ?? f.path, mime: mime || (f.mime ?? ''), bytes });
         continue;
      }
      loaded.push({ name: f.name ?? f.path, mime, bytes });
   }

   // Locked PDFs: the passwords their provider publishes, from the borrower's own account (memory only, for
   // this read). Opened ones are read like any other; the rest are "locked" (the ask below, #1913's wording).
   const passwords: Record<string, string> = {};
   if (lockedFiles.length) {
      const opened = await unlockLockedPdfs(lockedFiles, () => true, await loadPasswordAccount(supabase, row.user_id), 'unknown');
      // The password they typed on /documents opens what the published rules did not.
      const all = await withTypedPassword(lockedFiles, opened.passwords, opts.typedPassword);
      // Then one they already sent in the Messenger chat (lockedPdfs.ts): nobody asks twice.
      if (all.stillLocked) {
         const sent = await chatPasswords(supabase, row.user_id);
         for (const f of lockedFiles) {
            if (all.passwords[f.name]) continue;
            for (const pw of sent) {
               if (!(await opensWith(f.bytes, pw))) continue;
               all.passwords[f.name] = pw;
               all.stillLocked--;
               all.typedOpened = true;
               break;
            }
         }
      }
      // Every locked file is remembered; an opened one gets a copy the team opens without a password.
      noteLockedPdfsLater(
         supabase,
         lockedFiles.map((f) => ({
            file: { bucket: 'income-docs' as const, path: pathOf.get(f.bytes) ?? f.name, userId: row.user_id, source: 'income_doc' as const, sourceId: id, bytes: f.bytes },
            password: all.passwords[f.name] ?? null,
            how: all.passwords[f.name] ? (opened.passwords[f.name] ? ('standard' as const) : ('typed' as const)) : null
         }))
      );
      for (const f of lockedFiles) {
         const pw = all.passwords[f.name];
         if (!pw) continue;
         passwords[f.name] = pw;
         pdfs.push(f.info);
         loaded.push({ name: f.name, mime: f.mime, bytes: f.bytes });
      }
      locked = all.stillLocked > 0;
      unlockLine = unlockTeamLine(all.typedOpened ? 'typed' : (opened.unlock ?? (Object.keys(passwords).length ? null : 'failed')));
   }

   if (announced) await sendFiles();

   // AI labels and generator tags are in the file itself: a fake sign, so it always goes to the team.
   let fileWarnings = facts
      .flatMap((f) => [f.markers.aiLabel && `🔴 ${f.name}: ${f.markers.aiLabel}`, f.markers.generator && `🔴 ${f.name}: ${f.markers.generator} tag`])
      .filter(Boolean)
      .join('\n');
   const fileFakeFlags: Flag[] = facts.flatMap((f) => [
      ...(f.markers.aiLabel ? [{ code: 'ai_label', severity: 'red' as const, detail: `${f.name} is ${f.markers.aiLabel}. ${ENHANCER_NOTE}.` }] : []),
      ...(f.markers.generator ? [{ code: 'ai_generator', severity: 'red' as const, detail: `${f.name} carries a ${f.markers.generator} tag.` }] : [])
   ]);
   const unreadablePatch = (note: string, extra: Record<string, unknown> = {}) => ({
      status: 'failed',
      file_hashes: hashes,
      error: note,
      flags: fileFakeFlags,
      risk: fileFakeFlags.length ? 'red' : null,
      ...extra,
      checks: buildSections(fileFakeFlags, { ok: false, note })
   });

   // One locked PDF is enough to ask, also next to files we can read (George, 2026-12-15: a bank PDF was skipped, the
   // rest scored 85, nobody asked her for the password and her request went out). /documents shows the password box;
   // once it opens, the whole send is read together (incomeDocPassword.ts). Until then it opens no loan request.
   // The same for a photo type we can't open (HEIC) next to good files, with unread_photo_blocks on.
   if (locked || !loaded.length || (unsupported && unreadPhotosOn(chatRows))) {
      const reason: ResendReason = locked ? 'password_protected' : 'unsupported_file';
      const note = locked ? `password-protected PDF${loaded.length ? ' (the other files are read once it is opened)' : ''}` : 'file type the AI can’t open (HEIC?)';
      if (fileWarnings) return finish({ ...unreadablePatch(note), verdict: 'needs_review' }, `${VERDICT_LINE.needs_review}: ${note}\n${fileWarnings}`);
      return askResend(unreadablePatch(note), reason, note);
   }

   // The photos in this send, read line by line for betting by Gemini, as pre-screening does (the amount reader misses
   // names on photos). Never throws; null = no photos. What it means for the send: incomeDocPhotos.photoFindings.
   const photoFiles = { files: [...loaded, ...otherPhotos], passwords, merchants, ownNames: [kyc?.full_name, user?.display_name] };
   const checkPhotos = async (): Promise<PhotoCheck | null> =>
      checkPhotosForGambling({ ...photoFiles, geminiKey: await geminiKeyOf(supabase), feature: 'income_gambling' });
   // What Gemini could not read goes to the backup reader: a second step, so only a money history waits for it. What it
   // finds is for the team to look at (incomeDocPhotos.ts): it never turns anyone down.
   const withBackup = photoBackup(supabase, 'income');
   // Every file looked at (`photo.files` counts scans and PDFs with a broken text layer too): the rows came from there.
   const photoRows = (d: Extracted, photo: PhotoCheck | null) => ({
      redCode: GAMBLING_FLAG,
      history: countsForGambling(d),
      rowsFromPhotos: loaded.every((f) => IMAGE_TYPES.has(f.mime)) || (photo?.files ?? 0) >= photoFiles.files.length ? allRows(d).length : 0
   });

   // Printed words that came out wrong, on any photo (garbledWords.ts). Runs next to the read as well.
   const garbledRead = garbledWordsOn(chatRows) ? garbledIn(photosForWords(loaded), () => geminiKeyOf(supabase)) : Promise.resolve(null);
   // Does it say itself that it is a sample (samplePaper.ts)? Next to the read as well.
   const sampleRead =
      sampleModeFrom(chatRows) === 'off' ? Promise.resolve(null) : pdfWords(loaded, passwords).then((texts) => sampleIn(photosForSample(loaded, texts), texts, () => geminiKeyOf(supabase)));
   // The same file(s) they already sent: don't read it again (the AI can read the same PDF two ways)
   // and never bounce them a second time. The earlier read is copied, and if they had been asked to
   // resend, sending the same file back means they're stuck — it waits for the team.
   const { data: sameFile } = await supabase
      .from('income_documents')
      .select('created_at, decision, decided_by, verdict, resend_reason, tier, row_keys, id_hashes, doc_type, extracted, metrics, flags, memo, risk, score, checks, ai_note, repay_chance, repay_reasons, model, doc_checks')
      .eq('user_id', row.user_id)
      .neq('id', id)
      .eq('status', 'done')
      .contains('file_hashes', hashes)
      .gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   // First read before that check existed: a garbled one is not copied, it is refused below like any other. Unless a person said yes to it.
   const personSaidYes = sameFile?.decision === 'approved' && !String(sameFile.decided_by ?? 'auto').startsWith('auto');
   if (sameFile && (personSaidYes || ((await garbledRead)?.severity !== 'red' && (await sampleRead)?.sample?.level !== 'fake'))) {
      const prev = sameFile as Record<string, unknown> & { created_at: string; verdict: Verdict | null; resend_reason: string | null; memo: string | null };
      const verdict: Verdict = !prev.verdict || prev.verdict === 'resend' ? 'needs_review' : prev.verdict;
      const when = new Date(prev.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const note =
         prev.verdict === 'resend'
            ? `🔁 Same file they sent ${when} (BKK). They were asked to resend it (${prev.resend_reason ?? 'resend'}) and sent the same one back — probably stuck. Not read again; you decide.`
            : `🔁 Same file they sent ${when} (BKK) — not read again, the earlier read is copied.`;
      const { created_at: _c, verdict: _v, resend_reason: _r, decision: _d, decided_by: _b, ...copied } = prev;
      // A read from before the gambling check: check its rows now (no AI), so the copy can't hide it from the team.
      const prevDoc = prev.extracted as Extracted | null;
      let prevFlags = (prev.flags ?? []) as Flag[];
      const prevChecks = (prev.checks ?? []) as CheckSection[];
      const lateRows =
         prevDoc && Array.isArray(prevDoc.transactions) && !prevFlags.some((f) => f.code === GAMBLING_FLAG)
            ? gamblingInSend(prevDoc, merchants, [prevDoc.holder_name, kyc?.full_name, user?.display_name])
            : null;
      // The same for its photos: read from before they were checked line by line, or a check that failed, is done now.
      let latePhotos: ReturnType<typeof photoFindings> | null = null;
      if (prevDoc && countsForGambling(prevDoc) && !prevFlags.some((f) => f.code === GAMBLING_FLAG) && photosLeftUnchecked(files, prevChecks, GAMBLING_FLAG)) {
         const seen = await withBackup(await checkPhotos(), photoFiles);
         latePhotos = keepBackupFinds(photoFindings(lateRows, seen, photoRows(prevDoc, seen)), prevFlags);
      }
      if (latePhotos?.photos) {
         // What the earlier photo check said (a failed one) goes; what this one says takes its place.
         const old = prevFlags.filter((f) => GAMBLING_HOLD_FLAGS.has(f.code)).map((f) => f.detail);
         prevFlags = [...prevFlags.filter((f) => !GAMBLING_HOLD_FLAGS.has(f.code)), ...latePhotos.hold];
         prev.memo = [...(prev.memo ?? '').split('\n').filter((l) => !old.some((d) => l.includes(d))), ...latePhotos.hold.map((f) => `🟠 ${f.detail}`)].join('\n');
         Object.assign(copied, {
            flags: prevFlags,
            checks: [...prevChecks.filter((c) => c.key !== GAMBLING_FLAG), withPhotoNotes(gamblingCheck(sizedGambling(latePhotos.red, betsUnder)), latePhotos)],
            risk: riskOf(prevFlags),
            memo: prev.memo
         });
      }
      const lateGambling = sizedGambling(latePhotos ? latePhotos.red : lateRows, betsUnder);
      if (lateGambling) {
         const flags2 = [...prevFlags, lateGambling];
         Object.assign(copied, {
            flags: flags2,
            risk: riskOf(flags2),
            score: prev.score == null || !prev.metrics ? prev.score : scoreOf(prevDoc as Extracted, prev.metrics as Metrics, flags2),
            checks: [...prevChecks.filter((c) => c.key !== GAMBLING_FLAG), latePhotos ? withPhotoNotes(gamblingCheck(lateGambling), latePhotos) : gamblingCheck(lateGambling)],
            memo: `${prev.memo ?? ''}\n${lateGambling.severity === 'red' ? '🔴' : '🟠'} ${lateGambling.detail}`
         });
      }
      const copiedVerdict: Verdict = (lateGambling || gamblingHeld(prevFlags)) && verdict === 'looks_good' ? 'needs_review' : verdict;
      // Gambling, found now or with the first read: the automatic reject (incomeDocGambling.ts). Rejected → this
      // copy is declined, whatever the first one's decision was.
      const copiedGambling = lateGambling ?? prevFlags.find((f) => f.code === GAMBLING_FLAG) ?? null;
      const copiedReject = copiedGambling && canAsk ? await rejectForGambling(supabase, row.user_id, user, 'proof of income', copiedGambling.bet) : null;
      if (closedForGambling(copiedReject)) Object.assign(copied, { decision: 'declined', decided_at: new Date().toISOString(), decided_by: GAMBLING_DECIDED_BY, questions: null });
      // The same payslips again: the month is still not whole, so what is missing is asked again, not dropped with the copy
      // (George, 2026-12-24). Not once a person decided about it.
      const stillHalf =
         prevDoc && payslipMonthOn && canAsk && !prev.decision && !closedForGambling(copiedReject) && (copied as { risk?: string | null }).risk !== 'red'
            ? otherHalfAsks(prevDoc, await halfRowsOf(supabase, row.user_id, id, String(row.created_at)), await savedPrescreenSlips(supabase, row.user_id), countryOf(user?.market, prevDoc.currency), manilaToday())
            : [];
      if (stillHalf.length) {
         // The row on the list asks for it (as on a first read): only its sentence is kept.
         const list = withoutThisSend(await fetchStillNeeded(supabase, row.user_id), id);
         const month = (prev.metrics as Metrics | null)?.pay_month;
         if (listAsks(list, 'papers_payslips') && month) Object.assign(copied, { metrics: { ...(prev.metrics as Metrics), pay_month: { ...month, ask: stillHalf[0].en } } });
         else Object.assign(copied, { questions: stillHalf });
      }
      return finish(
         { ...copied, status: 'done', file_hashes: hashes, verdict: copiedVerdict, resend_reason: null },
         `${VERDICT_LINE[copiedVerdict]}: ${note}${copiedReject ? `\n${copiedReject.line}` : ''}\n\n${(copied as { memo?: string | null }).memo ?? ''}`.slice(0, 3900)
      );
   }

   // 2–5. Read, work out, check, score, note.
   // The photos' betting read runs next to the read (72 s at most): which kind of paper this is, is only known after it.
   const photosRead = checkPhotos();
   const photosBacked = photosRead.then((c) => withBackup(c, photoFiles));
   let doc: Extracted;
   // The reader's whole output (with the scan-only payslip keys when document_scans is on), for the copy only.
   let full: Extracted;
   try {
      // Off: readerNote gives exactly the note as before (PAYSLIP_LIST_NOTE or nothing).
      full = await extract(apiKey, loaded, readerNote({ note: payslipMonthOn ? PAYSLIP_LIST_NOTE : '', scan: scans }), {
         passwords,
         splitAccounts: true,
         // Claude may read it when it is the paper reader, but only while a paper here can wait (ourFault below). With
         // paper_retry off nothing would ever read it again: straight to Gemini then.
         line: waits,
         ...photoReaderIf(photosOn, supabase, { line: waits }),
         ...(paperCutOffOn(chatRows) ? { refuseCutOff: true } : {}),
         ...(unreadPhotosOn(chatRows) ? { refuseUnread: true } : {}),
         ...(definitions ? { definitions: true } : {})
      });
      // Everything below (the stored read, checks, opinion, decision) sees the read without the scan-only keys, so
      // the setting changes none of it.
      doc = withoutScanExtras(full);
   } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // A scanned PDF has no text to read — the borrower can fix that with screenshots.
      if (/scanned PDF/.test(message) && !fileWarnings) return askResend(unreadablePatch(message), 'scanned_pdf', message);
      return ourFault(unreadablePatch(`read failed: ${message}`), 'AI couldn’t read it.', fileWarnings ? `\n${fileWarnings}` : '');
   }
   // document_scans on: keep the reader's whole output as a copy, in the background (never waited for, never
   // fails the check). Not for a Messenger photo dropped as not proof (its row is deleted). ID numbers are emptied
   // by the copy itself (scanRow).
   const keepCopy = () => {
      if (!scans) return;
      keepDocumentScan(supabase, {
         userId: row.user_id,
         preScreeningId: null,
         origin: 'income_doc',
         slot: id,
         paths: loaded.map((f) => pathOf.get(f.bytes) ?? f.name),
         doc: full,
         holderName: loadAccountHolderName(supabase, row.user_id, kyc?.full_name ?? null),
         bytes: loaded.map((f) => f.bytes)
      });
   };
   // It says itself that it is not real: nothing on it counts, nothing is asked, and the account is closed by the rule.
   const print = await within(sampleRead, 100_000);
   // The three lines the team sees on each photo and PDF (fileChecks.ts). In the background, and nothing here reads them.
   const asSent = full;
   void saveFileChecks(supabase, () => ({
      files: loaded.map((f) => ({ path: pathOf.get(f.bytes) ?? f.name, mime: f.mime, bytes: f.bytes, locked: f.mime === 'application/pdf' && readPdfInfo(f.bytes).encrypted })),
      docType: asSent.doc_type,
      extracted: asSent,
      print,
      sentDay: manilaDay(Date.parse(String(row.created_at)) || Date.now()),
      account: kyc?.full_name
   }));
   const sample = print?.sample ?? null;
   if (sample?.level === 'fake') {
      const flag = sampleFlag(sample);
      fileFakeFlags.push(flag);
      keepCopy();
      const result = canAsk ? await rejectForSample(supabase, row.user_id, sample, 'proof of income') : null;
      return finish(
         {
            ...unreadablePatch(flag.detail, {
               doc_type: doc.doc_type,
               extracted: { ...doc, readable: false, unreadable_reason: flag.detail, id_numbers: [] },
               model: doc.read_by ?? MODEL
            }),
            verdict: 'needs_review',
            ...(closedForSample(result) ? { decision: 'declined', decided_at: new Date().toISOString(), decided_by: SAMPLE_DECIDED_BY, questions: null } : {})
         },
         result?.line ?? `${VERDICT_LINE.needs_review}: ${flag.detail}`
      );
   }
   // Garbled print: the paper is not counted at all, whatever it says. They are asked to message us; the second time nobody
   // asks again and a person decides. Red from here on, next to the marks in the file itself.
   const garbled = await within(garbledRead, 60_000);
   const garbledRed = garbled?.severity === 'red' && !(unasked && doc.doc_type === 'other');
   const garbledSeen = garbledWordsOn(chatRows) ? await garbledBefore(supabase, row.user_id, id) : false;
   if (garbled && garbledRed) {
      fileFakeFlags.push(garbled);
      doc = { ...doc, readable: false, unreadable_reason: garbled.detail };
      full = { ...full, readable: false, unreadable_reason: garbled.detail };
   }
   // A day still to come, an example address (paperFake.ts, George 2026-12-29). Red like a mark in the file: the team looks,
   // nothing approves itself, nobody is turned down by it, and the borrower hears nothing about it.
   const madeUp = madeUpSigns({ docType: doc.doc_type, extracted: full, printed: print?.printed, sentDay: manilaDay(Date.parse(String(row.created_at)) || Date.now()), account: kyc?.full_name });
   if (madeUp.length) {
      fileFakeFlags.push(...madeUp.map(madeUpFlag));
      fileWarnings = [fileWarnings, ...madeUp.map((s) => `🔴 ${s}`)].filter(Boolean).join('\n');
   }
   // A name on a photo that is not their ID name is read a second time, by another reader, before it counts or anyone is asked.
   const nameRead = await readNameAgain(
      { holder: doc.holder_name, docType: doc.doc_type, idName: kyc?.full_name, files: loaded, passwords },
      { key: apiKey }
   );
   doc = withSecondName(doc, nameRead);
   full = withSecondName(full, nameRead);
   // ID numbers become hashes right away; the numbers themselves are never saved.
   const idHashes = await idKeys(doc.id_numbers ?? []);
   doc = { ...doc, id_numbers: [] };
   // A COE, salary notice or contract sent alone reads as "not proof" (doc_type other, readable or not). Before the
   // borrower is asked to send again, its files are read as pay papers (incomeDocPapers.ts, the same switch and
   // reader as a paper inside a history send). A usable one: the row waits for the team (paperAlonePatch), nobody is
   // asked to resend, nothing is scored, asked or approved. None, a failure or no time left: exactly as before.
   // Not for a photo nobody asked for, and not when the file carries an AI tag (that goes to the fraud path below).
   if (doc.doc_type === 'other' && !unasked && !fileWarnings && !garbledRed) {
      const alonePages = alonePaperPages(loaded.length === files.length ? loaded : [], doc, (f) => !!passwords[f.name]);
      const budgetMs = papersBudgetMs(Date.now() - startedAt);
      const alone =
         alonePages.length && budgetMs
            ? paperAlonePatch(
                 doc,
                 await payPapersInSend(supabase, { userId: row.user_id, kycName: kyc?.full_name ?? null, files: loaded, pages: alonePages, definitions }, { budgetMs }).catch(
                    () => []
                 )
              )
            : null;
      if (alone) {
         keepCopy();
         // The paper says the pay; nothing shows it landing. No history on file: the one fixed ask (p5), the mirror
         // of p4 and under the same switch. Not for someone who can't post a request. A failed read here = no ask.
         const askOn = payPaperAskOn(((chatRows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === PAY_PAPER_ASK_SWITCH)?.value);
         let questions: BorrowerQuestion[] = [];
         if (askOn && canAsk) {
            // Either read failing or throwing = not asked (never ask for what may already be there, never leave the row unfinished).
            try {
               const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
               const [histories, statements] = await Promise.all([
                  supabase.from('income_documents').select('doc_type, verdict, decision, created_at, period_start:extracted->>period_start, period_end:extracted->>period_end, unseen:extracted->unseen').eq('user_id', row.user_id).neq('id', id).eq('status', 'done').gte('created_at', since).limit(30),
                  supabase.from('borrower_statements').select('days_covered').eq('user_id', row.user_id).in('status', ['complete', 'partial']).gte('submitted_at', since).limit(10)
               ]);
               if (!histories.error && !statements.error && !historyOnFile(histories.data, statements.data)) {
                  // The list has a row for their history: that asks (fileAsks.ts).
                  const list = await fetchStillNeeded(supabase, row.user_id);
                  if (!listAsks(list, 'papers_history') && !listAsks(list, 'papers_pay_lands')) questions = [historyQuestion(countryOf(user?.market, doc.currency))];
               }
            } catch (err) {
               console.warn('pay paper alone: history check failed, not asked', err instanceof Error ? err.message : err);
            }
         }
         const result = await finish(
            { ...alone, tier: step, file_hashes: hashes, row_keys: [], id_hashes: idHashes, model: doc.read_by ?? MODEL, questions: questions.length ? questions : null },
            `${VERDICT_LINE.needs_review}: ${alone.memo}${questions.length ? '\n❓ Asked them for a money history (GCash, Maya or bank).' : ''}`.slice(0, 3900)
         );
         if (questions.length) await askOnMessengerIfWaiting(supabase, id);
         return result;
      }
      // Someone who sells: their own sales record waits for the team (salesRecordPatch). Read once more with the words for
      // one when the first read saw no sales in it. Not a seller, any failure or no time left: exactly as before.
      const { data: sells } = await supabase.rpc('papers_sells', { p_user: row.user_id });
      let sales = salesRecordPatch(doc, sells === true);
      const salesMs = papersBudgetMs(Date.now() - startedAt);
      if (!sales && sells === true && salesMs && loaded.length) {
         const again = await Promise.race([
            extract(apiKey, loaded, SALES_NOTE, {
               passwords,
               batchTimeoutMs: salesMs,
               feature: 'sales_record_read',
               ...photoReaderIf(photosOn, supabase, { budgetMs: salesMs })
            }).catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), salesMs))
         ]);
         if (again) sales = salesRecordPatch({ ...withoutScanExtras(again), doc_type: 'other', id_numbers: [] }, true);
      }
      if (sales) {
         // The same file on another account: it waits for the team as a fraud sign, never as a plain sales record.
         const { data: others } = await supabase.from('income_documents').select('user_id').overlaps('file_hashes', hashes).neq('user_id', row.user_id);
         const strangers = await notTheirOwn(supabase, row.user_id, (others ?? []).map((r) => r.user_id));
         if (strangers.size) sales = salesRecordPatch(sales.extracted as Extracted, true, strangers.size) ?? sales;
         keepCopy();
         return finish(
            { ...sales, tier: step, file_hashes: hashes, row_keys: [], id_hashes: idHashes, model: doc.read_by ?? MODEL },
            `${VERDICT_LINE.needs_review}: ${sales.memo}`.slice(0, 3900)
         );
      }
      // An invoice they wrote, from someone with no payslip: the same, whatever they do for work.
      let invoice = invoicePatch(doc);
      if (invoice) {
         const { data: others } = await supabase.from('income_documents').select('user_id').overlaps('file_hashes', hashes).neq('user_id', row.user_id);
         const strangers = await notTheirOwn(supabase, row.user_id, (others ?? []).map((r) => r.user_id));
         if (strangers.size) invoice = invoicePatch(doc, strangers.size) ?? invoice;
         keepCopy();
         return finish(
            { ...invoice, tier: step, file_hashes: hashes, row_keys: [], id_hashes: idHashes, model: doc.read_by ?? MODEL },
            `${VERDICT_LINE.needs_review}: ${invoice.memo}`.slice(0, 3900)
         );
      }
   }
   // What a photo that is not proof shows, for the betting look on its way out (dropNotProof). The photos' betting read
   // started with the read above and is nearly always done by now.
   const receiptRead = async (): Promise<ReceiptRead> => ({
      words: doc.unreadable_reason,
      institution: doc.institution,
      rows: doc.transactions,
      photos: await within(photosBacked.catch(() => null), 20_000)
   });
   if (!doc.readable) {
      // A money history with the amounts cut off (moneyCutOff): refused, but its descriptions still show, and that is where
      // the betting is (George 2026-12-21: "Payment to Play Zone" on one). The photos' betting read is kept for the team.
      const cutBets = cutOffRefused(doc) || doc.photo_unread || (garbledRed && countsForGambling(doc)) ? photoFindings(null, await photosBacked, { redCode: GAMBLING_FLAG, history: true, rowsFromPhotos: 0 }) : null;
      const cutFlags = cutBets ? [...(cutBets.red ? [cutBets.red] : []), ...cutBets.hold] : [];
      // "not income" (wrong kind of screen) vs "unreadable" (right kind, can't read it) — the team line says which.
      const note = `${garbledRed ? 'garbled print' : doc.doc_type === 'other' && !doc.photo_unread ? 'not income' : 'unreadable'}: ${doc.unreadable_reason ?? 'no reason given'}${cutFlags.map((f) => `\n${f.detail}`).join('')}`;
      // Unasked and unreadable: they didn't send it as proof, so no "let's try again" — it's in their ticket.
      if (!teamOnly && !garbledRed && !cutFlags.length && (quietNotProof({ fromMessenger, readable: doc.readable, docType: doc.doc_type, fileWarnings: !!fileWarnings }) || (unasked && !fileWarnings))) {
         return await dropNotProof(doc.unreadable_reason ?? 'not a financial document', await receiptRead());
      }
      keepCopy();
      const base = unreadablePatch(note, { doc_type: doc.doc_type, extracted: doc, model: doc.read_by ?? MODEL });
      const patch = cutFlags.length ? { ...base, flags: [...fileFakeFlags, ...cutFlags], risk: cutBets?.red || fileFakeFlags.length ? 'red' : 'orange' } : base;
      if (garbledRed) {
         const lines = [note, fileWarnings].filter(Boolean).join('\n');
         return garbledSeen
            ? finish({ ...patch, verdict: 'needs_review' }, `${VERDICT_LINE.needs_review}: the second paper from them with garbled print. They were not asked again.\n${lines}`)
            : askResend(patch, 'garbled_print', lines);
      }
      // Not a financial document: ask for a real one (AI tags are still listed for the team).
      if (doc.doc_type === 'other' && !doc.photo_unread) return askResend(patch, 'not_financial', fileWarnings ? `${note}\n${fileWarnings}` : note);
      if (fileWarnings) return finish({ ...patch, verdict: 'needs_review' }, `${VERDICT_LINE.needs_review}: ${note}\n${fileWarnings}`);
      // Cut off: its own ask (the photo is clear, the amounts are missing), not "retake it in good light".
      return askResend(patch, cutOffRefused(doc) ? 'cut_off' : 'unreadable', note);
   }
   // Unasked: one payment receipt (a repayment screenshot) reads as a 1-row history; keep only what looks like proof.
   if (unasked && unaskedNotProof({ docType: doc.doc_type, rows: doc.transactions?.length ?? 0, fileWarnings: !!fileWarnings })) {
      return await dropNotProof(`${doc.doc_type.replace(/_/g, ' ')} with ${doc.transactions?.length ?? 0} row(s) — looks like a receipt, not proof`, await receiptRead());
   }
   keepCopy();
   // Signs from the printed balance, before anything is counted (the copy above keeps the reader's own rows).
   // The row fingerprints (same history on another account) stay on the reader's own rows, so they still match
   // the ones saved before signs were repaired.
   const keys = rowKeys(allRows(doc));
   const signFix = signsFromBalance(doc.transactions ?? []);
   if (signFix.flipped) doc = { ...doc, transactions: signFix.transactions };
   if (doc.accounts?.length) doc = { ...doc, accounts: doc.accounts.map((a) => ({ ...a, transactions: signsFromBalance(a.transactions).transactions })) };
   // The other accounts of this send (docAccounts.ts), each a history of its own.
   const others = otherAccounts(doc);

   const [{ data: dupes }, { data: sameRows }, { data: sameIds }, { data: mine }] = await Promise.all([
      supabase.from('income_documents').select('user_id').overlaps('file_hashes', hashes).neq('user_id', row.user_id),
      keys.length >= 5
         ? supabase.from('income_documents').select('user_id, row_keys').overlaps('row_keys', keys).neq('user_id', row.user_id).limit(20)
         : Promise.resolve({ data: [] as Array<{ user_id: string; row_keys: string[] }> }),
      idHashes.length
         ? supabase.from('income_documents').select('user_id').overlaps('id_hashes', idHashes).neq('user_id', row.user_id).limit(20)
         : Promise.resolve({ data: [] as Array<{ user_id: string }> }),
      // Their own other recent sends, for the payslip ↔ history salary check.
      supabase
         .from('income_documents')
         .select('extracted, metrics, decision, risk, verdict, questions, answers, created_at')
         .eq('user_id', row.user_id)
         .neq('id', id)
         .eq('status', 'done')
         .gte('created_at', new Date(Date.now() - 120 * 86_400_000).toISOString())
         .order('created_at', { ascending: false })
         .limit(8)
   ]);
   // Their own second account is not "somebody else" (ownAccounts.ts).
   const seenOn = [...(dupes ?? []), ...(sameRows ?? []), ...(sameIds ?? [])].map((r: { user_id: string }) => r.user_id);
   const strangers = await notTheirOwn(supabase, row.user_id, seenOn);
   const otherDocs = [
      ...others,
      ...((mine ?? []) as Array<{ extracted: Extracted | null }>)
         .map((r) => r.extracted)
         .filter((e): e is Extracted => !!e && Array.isArray(e.transactions))
         .flatMap((e) => [e, ...otherAccounts(e)])
   ];
   // A usable pay paper in an earlier send that was not declined (a COE sent alone, or one inside a history send).
   const paperOnFile = ((mine ?? []) as Array<{ metrics: unknown; decision: string | null }>).some((r) => r.decision !== 'declined' && hasUsablePaper(r.metrics));
   const loanCtx: LoanContext | null =
      askedAmount != null ? { amount: askedAmount, total_repayment: askedRepay ?? askedAmount, due_date: askedDue } : null;
   // Their earlier payslips (not declined, no fake signs) can be the other half of this month.
   const earlierSlips = countedReads((mine ?? []) as HalfRow[]);
   // So can the payslips they sent in pre-screening (a screenshot of the same payslip counts once).
   const prescreenSlips = payslipMonthOn ? await savedPrescreenSlips(supabase, row.user_id) : [];
   const month = payslipMonthOn ? monthOfPay(doc, earlierSlips, prescreenSlips) : null;
   let metrics = withPayMonth(computeMetrics(doc), month);
   // One half (or a payslip that prints no period): never approved by itself, the other half is asked for.
   const halfHold = month != null && month.status !== 'full';
   const flags = runChecks(doc, metrics, {
      pdfs,
      step,
      files: facts,
      rowMatches: (sameRows ?? []).filter((r) => strangers.has(r.user_id)).map((r) => ({ user_id: r.user_id, share: rowOverlap(keys, r.row_keys ?? []) })),
      duplicateOf: (dupes ?? []).filter((r) => strangers.has(r.user_id)),
      idMatches: new Set((sameIds ?? []).map((r: { user_id: string }) => r.user_id).filter((u: string) => strangers.has(u))).size,
      otherDocs,
      kycName: kyc?.full_name ?? null,
      // Our own band is not something they said: "10_14k" was read as "said 10 a month".
      statedMonthlyIncome: isPlacedBand(user?.monthly_income) ? null : parseStatedIncome(user?.monthly_income),
      loan: loanCtx,
      photoRead: doc.from_photos ?? (loaded.length > 0 && loaded.every((f) => IMAGE_TYPES.has(f.mime))),
      // Only the WhatsApp number was proven to be theirs.
      phones: [user?.whatsapp_number]
   });
   if (seenOn.some((u) => !strangers.has(u))) flags.push(ownAccountFlag());
   if (halfHold) {
      flags.push({
         code: HALF_MONTH_FLAG,
         severity: 'info',
         detail:
            month.status === 'part'
               ? 'Half a month of pay, not a whole one: waiting for the other payslip before it counts.'
               : 'The pay period is not printed: waiting for the other payslip (or that it covers the whole month) before it counts.'
      });
   }
   flags.push(...otherAccountFlags(doc, kyc?.full_name ?? null));
   if (garbled) flags.push(garbled);
   if (sample) flags.push(sampleFlag(sample));
   flags.push(...madeUp.map(madeUpFlag));
   if (garbledSeen) flags.push({ code: GARBLED_BEFORE_FLAG, severity: 'orange', detail: 'An earlier paper of theirs had garbled print, like an AI picture tool makes. Compare this one with care.' });
   // The checks every paper gets (paperChecks.ts), kept on the row. The loans come from the full read.
   const docChecks = paperChecks({
      docType: doc.doc_type,
      extracted: full,
      idName: kyc?.full_name ?? null,
      sentAt: Date.parse(String(row.created_at)) || Date.now(),
      madeWith: madeWithOf(flags),
      reused: reusedIn(flags),
      printed: print?.printed
   });
   const loansLine = docChecks && loanWords(docChecks);
   if (doc.left_out?.length) flags.push({ code: 'photo_not_counted', severity: 'info', detail: leftOutLine(doc.left_out) });
   const datesLine = HISTORY_TYPES.has(doc.doc_type) ? doubtLine(dateDoubt(allRows(doc))) : null;
   if (datesLine) flags.push({ code: 'dates_not_sure', severity: 'info', detail: `In this history ${datesLine}. Look at the photo before you count on a day.` });
   if (loansLine) flags.push({ code: 'payslip_loans', severity: 'info', detail: `${loansLine}.` });
   // A name nobody could settle never approves itself, whatever the switch says.
   // Nor one with part of a paper that could not be counted (left_out).
   // Nor one with misspelled print, or sent after a garbled one.
   const heldByChecks = flags.some((f) => f.code === 'name_unsure' || GARBLED_HOLDS.has(f.code)) || Boolean(doc.left_out?.some((l) => l.paper)) || (Boolean(docChecks?.hold.length) && settingOf(chatRows, PAPER_CHECKS_SWITCH) === 'on');
   // Still missing from everything they sent (moreAsks.ts): their other wallet, the rest of a month of earnings.
   // Worked out over the person, not this send alone (borrowerPapers.ts). This send is not saved yet, so it is added here.
   const lookForMissing = async () => {
      const b = await loadBorrowerPapers(supabase, row.user_id);
      if (!b) return { missing: [] as MissingPaper[], sure: false };
      const now = { id, created_at: String(row.created_at), status: 'done', verdict: null, decision: null, extracted: doc };
      return { missing: missingFor({ ...b, sends: [now, ...b.sends.filter((x) => x.id !== id)] }, id), sure: !b.on || !b.reading.some((x) => x !== id) };
   };
   let { missing: missingPapers, sure: allRead } = await lookForMissing();
   const askedBefore = (mine ?? []) as Array<{ answers?: unknown }>;
   flags.push(...missingPapers.map((m) => missingPaperFlag(m, saidBefore(m.key, askedBefore))));
   // Gambling lines in the rows read, or on the photos: red, so it never approves by itself (also guarded below by name).
   // A history waits for its photo read. Anything else (a payslip) only for a moment: nothing in it depends on it.
   const photoSeen = countsForGambling(doc) ? await photosBacked : await within(photosRead, 8_000);
   const gamblingSeen = photoFindings(gamblingInSend(doc, merchants, [doc.holder_name, kyc?.full_name, user?.display_name]), photoSeen, photoRows(doc, photoSeen));
   // Under ₱1,000 in all: a warning, and a person decides (betSize.ts).
   const gambling = sizedGambling(gamblingSeen.red, betsUnder);
   if (gambling) flags.push(gambling);
   // Only the AI calls it betting, or the photos could not be checked: for the team, no automatic approval.
   flags.push(...gamblingSeen.hold);
   const monthLine = month?.status === 'full' && month.count > 1 ? `\n🗓️ ${month.count} payslips added up: they cover a whole month. Gross ${month.gross ?? 'not read'}, net ${month.net ?? 'not read'}.` : '';
   const memo = buildMemo(doc, metrics, flags) + monthLine;
   const risk = riskOf(flags);
   // A photo read that doesn't add up: no score and no AI opinion are made from numbers that can't be trusted.
   const badRead = readUnreliable(flags);
   // ... and no income figure either: a later team approval must not set a tier from a read we don't trust.
   if (badRead) metrics = { ...metrics, income_in: null };
   const score: number | null = badRead ? null : scoreOf(doc, metrics, flags);
   const scoreText = score == null ? 'no score (our read can’t be trusted)' : `score ${score}/100`;
   // ✅ only for what the paper shows; the rest is "not shown yet" (incomeCard.ts). Display only.
   const evidence: CardEvidence = {
      months: metrics.months_covered ?? null,
      paySeenLanding:
         flags.some((f) => f.code === 'salary_landed') ||
         (HISTORY_TYPES.has(doc.doc_type) && (metrics.pay === undefined ? metrics.regular_deposits.length > 0 : !!metrics.pay)),
      affordCompared: !!loanCtx && !!monthlyIncomeUsd(doc, metrics),
      halfMonth: halfHold
   };
   let missing = [...missingPapers.map(missingPaperName), ...missingProof(evidence)];
   // What else is on file: their other histories (money out, the account the payslip names) and the history step.
   const earlierHistories = ((mine ?? []) as Array<{ extracted: Extracted | null; metrics: Metrics | null; decision: string | null }>)
      .filter((r) => r.decision !== 'declined')
      .map((r) => historyOnCard(r.extracted, r.metrics))
      .filter((h): h is HistoryOnFile => h !== null);
   const ownHistory = historyOnCard(doc, metrics);
   const otherHistories = others.map((a) => historyOnCard(a, computeMetrics(a))).filter((h): h is HistoryOnFile => h !== null);
   const histories = [...(ownHistory ? [ownHistory] : []), ...otherHistories, ...earlierHistories];
   const gap = doc.payslip
      ? payAccountGap(
           {
              employer: doc.payslip.employer ?? null,
              net: doc.payslip.net_pay ?? null,
              accountLast4: fieldOf(doc, 'account_last4', 'bank_account_last4', 'payout_account_last4'),
              joined: fieldOf(doc, 'date_of_joining', 'hire_date', 'date_hired'),
              currency: (doc.currency ?? 'PHP').toUpperCase()
           },
           histories
        )
      : null;
   const papersLine = onFileLines(earlierHistories.slice(0, 3), await statementsOnCard(supabase, row.user_id)).join('\n');
   const checks = withPayAccountGap(withMoneyOut(honestChecks(buildSections(flags, {
      ok: true,
      note: `${allRows(doc).length} rows read${others.length ? ` from ${others.length + 1} accounts` : ''}${signFix.flipped ? `, ${signFix.flipped} sign${signFix.flipped === 1 ? '' : 's'} set from the printed balance` : ''}${locked ? ' (a locked PDF was skipped)' : ''}${unsupported ? ' (a HEIC photo was skipped)' : ''}`
   }), evidence), histories), gap);
   // Only a send with rows was checked for gambling (a payslip alone has none to check).
   if (allRows(doc).length || gamblingSeen.photos) checks.push(withWebPayNote(withPhotoNotes(gamblingCheck(gambling), gamblingSeen), flags));
   const { verdict, reason } = verdictOf(flags, doc.doc_type);

   // A pay paper sent with the history (a salary notice next to GCash screenshots, incomeDocPapers.ts): the pages of an
   // all-image history send that gave no row and no field are read with the COE reader, alongside the opinion. What it
   // finds is only added to the SAVED metrics (pay_papers) and only lets the borrower be asked less: `metrics` above,
   // the score, checks, verdict, risk, the opinion's input and auto-approve never see it. No unused page (a normal
   // all-history send) = nothing runs. Any failure or the time budget = [] (saved exactly as before).
   const paperPages = paperCandidatePages(loaded.length === files.length ? loaded : [], { ...doc, transactions: allRows(doc) });
   const papersRead: Promise<PayPaper[]> = paperPages.length
      ? payPapersInSend(supabase, {
           userId: row.user_id,
           kycName: kyc?.full_name ?? null,
           files: loaded,
           pages: paperPages,
           definitions
        }).catch(() => [])
      : Promise.resolve([]);
   const savedMetrics = (papers: PayPaper[]): Metrics => (papers.length ? { ...metrics, pay_papers: papers } : metrics);

   let aiNote: AiDirection | null = null;
   if (verdict !== 'resend' && !badRead) {
      try {
         // What the AI said about their earlier sends, so its view of the same person stays steady.
         const { data: earlier } = await supabase
            .from('income_documents')
            .select('created_at, ai_note')
            .eq('user_id', row.user_id)
            .neq('id', id)
            .not('ai_note', 'is', null)
            .order('created_at', { ascending: false })
            .limit(3);
         const borrower = await borrowerContext(supabase, row.user_id);
         aiNote = await writeDirection(apiKey, {
            borrower,
            earlier_opinions_on_this_borrower: earlierOpinions(borrower, (earlier ?? []) as Array<{ created_at: string; ai_note: string }>),
            // In US dollars (the document is in its own currency; monthly_income_usd converts it).
            loan_usd: loanCtx ? { amount: loanCtx.amount, repay: loanCtx.total_repayment, due: loanCtx.due_date ?? 'about 30 days after funding' } : null,
            ...(loanCtx ? {} : { first_loan_if_none_asked_usd: FIRST_LOAN_USD }),
            monthly_income_usd: monthlyIncomeUsd(doc, metrics),
            monthly_income_stands_on: incomeBasis(doc, metrics),
            pay: payPicture(doc, metrics, loanCtx),
            document: { type: doc.doc_type, institution: doc.institution, period: [doc.period_start, doc.period_end], currency: doc.currency },
            metrics,
            ...(others.length ? { other_accounts_in_this_send: others.map(accountForOpinion) } : {}),
            checks: flagsForOpinion(flags),
            score
         }, definitions, await loadPaperLessons(supabase));
      } catch (err) {
         console.error('income doc note failed', err);
      }
   }
   // Looked at again just before deciding: another paper of theirs may have been saved meanwhile.
   if (missingPapers.length || !allRead) {
      const before = missingPapers;
      ({ missing: missingPapers, sure: allRead } = await lookForMissing());
      const gone = new Set<string>(before.map((m) => missingPaperFlag(m).code));
      const rest = flags.filter((f) => !gone.has(f.code));
      flags.splice(0, flags.length, ...rest, ...missingPapers.map((m) => missingPaperFlag(m, saidBefore(m.key, askedBefore))));
      const old = new Set(before.map(missingPaperName));
      missing = [...missingPapers.map(missingPaperName), ...missing.filter((x) => !old.has(x))];
   }
   // "Lend" on part of the picture is not a lend (moreAsks.ts): the card, the admin pages and the automatic approval all read this.
   aiNote = holdLend(aiNote, missingPapers.map(missingPaperName));

   // Story check (from the same AI reads): a team-only flag + its own named check. Never gates anything.
   if (aiNote?.mismatches.length) {
      flags.push({ code: 'story_mismatch', severity: storyMismatchSeverity(aiNote.mismatches), detail: `Doesn't fit across their answers: ${aiNote.mismatches.join(' · ')}` });
   }
   if (aiNote) {
      checks.push({
         key: 'consistent',
         label: 'Story fits across sources',
         status: aiNote.mismatches.length ? 'warn' : 'pass',
         notes: aiNote.mismatches
      });
   }
   const patch = {
      status: 'done',
      tier: step,
      file_hashes: hashes,
      row_keys: keys,
      id_hashes: idHashes,
      doc_type: doc.doc_type,
      extracted: doc,
      metrics,
      flags,
      memo,
      risk,
      score,
      checks,
      ai_note: aiNote ? `${aiNote.direction} (${aiNote.votes.join(', ')}): ${aiNote.note}${aiNote.ask.length ? ` Ask: ${aiNote.ask.join(' ')}` : ''}` : null,
      repay_chance: aiNote?.repayChance ?? null,
      repay_reasons: aiNote?.reasons.length ? aiNote.reasons : null,
      doc_checks: docChecks,
      model: doc.read_by ?? MODEL
   };
   const checkLine = checkLines(checks);
   // A resend ask still shows the team everything that was read: checks, what the document is, income, flags.
   // Gambling lines → turned down automatically (incomeDocGambling.ts: a new person is rejected; an approved
   // borrower or anyone with a funded loan gets no new loans). Before any resend ask: they are not asked for more.
   const gamblingReject = gambling && canAsk ? await rejectForGambling(supabase, row.user_id, user, 'proof of income', gambling.bet) : null;
   const rejectedNow = closedForGambling(gamblingReject);
   if (verdict === 'resend' && reason && !rejectedNow)
      return askResend(
         { ...patch, metrics: savedMetrics(await papersRead) },
         reason,
         [gamblingReject?.line, score == null ? 'No score' : `Score ${score}/100`, checkLine, memo].filter(Boolean).join('\n\n')
      );
   // Small steps ($40 today): every check passed → approved without a team decision.
   const stepAuto = verdict === 'looks_good' && step?.autoApprove === true;
   // Bigger asks: only when every AI opinion says lend and the score is high (income_doc_ai_auto).
   const aiRule = parseAiAutoRule(aiAutoRow?.value);
   const strictAuto = !stepAuto && score != null && aiAutoApproves(aiRule, { verdict, votes: aiNote?.votes ?? null, score, askedAmount });
   const leanAuto = !stepAuto && !strictAuto && leanLendAutoApproves(leanSwitchRow?.value, { direction: aiNote?.direction, risk, verdict });
   const aiAuto = strictAuto || leanAuto;
   // Never on a read with rows missing: the income (and the limit it sets) would come from part of the picture.
   // Never with gambling lines (red already stops all three; named here so no later change can let it through).
   // Never for someone who can't post a loan request (rejected / blocked): it waits for the team, who are told so.
   // Never with two accounts in one send: the figures are one account's, so a person looks at them together.
   // Never when the photos could not be checked for gambling, or may show some (incomeDocPhotos.ts): a person looks.
   // Never with a failed paper check while those hold papers (paperChecks.ts).
   // Never while something is missing, or while another paper of theirs is still being read (it can show a second wallet).
   // Never on a history that shows no regular pay while no paper says the pay (payNotShown), this send's papers included.
   const noPayShown = payNotShown(flags, needsPayPaper(doc, otherDocs, paperOnFile)) && !(await papersRead).some(usablePaper);
   const autoApprove = !noPayShown && canAsk && !halfHold && !missingPapers.length && allRead && !gambling && !gamblingHeld(flags) && !others.length && !readIncomplete(flags) && !heldByChecks && !doc.sums_off?.length && (stepAuto || aiAuto);
   // The AI's questions, worded for the borrower: they answer on /documents or on Messenger (DOCS), and
   // the answers go back into the opinion (reviewWithAnswers). Not when it approved itself, and not on
   // fraud signs (those are the team's to raise).
   // Skipped when the check has already run long (the opinion's thinking pass can take most of the time).
   // Payslips also get the two fixed proof questions (first, whatever the risk): asking where it came
   // from gives nothing away, and the chat's date is what catches a changed payslip.
   const country = countryOf(user?.market, doc?.currency);
   // Every step, even when it approved itself (George 2026-11-21: payslips at each credit step): the
   // approval doesn't wait on the answers, they reach the team afterwards (reviewWithAnswers).
   // Not when they were just rejected for gambling: nothing more is asked of them.
   // Somebody else's name on it: asked first, red or not (whosePaper.ts). The history with "this payday" is then not asked:
   // it is not their payday.
   const otherName = rejectedNow ? null : otherNameOn({ doc_type: doc.doc_type, extracted: doc }, kyc?.full_name ?? null);
   const business = !rejectedNow && docChecks?.hold.includes('business_name') ? doc.holder_name : null;
   // Never about a test name (paperFake.ts): the question would tell them what we saw.
   const whosePaper = isTestName(otherName) || isTestName(doc.holder_name) ? [] : otherName ? [whosePaperQuestion(otherName, country)] : business ? [whoseBusinessQuestion(business, country)] : [];
   // Its own numbers don't add up: asked why, red or not (payslipSum.ts).
   const sumAsk = doc.sums_off?.length && !rejectedNow ? [payslipSumQuestion(doc.sums_off, country, doc.currency)] : [];
   // A loan it takes while they said "no debts", or a deduction nobody can name, and on a history the same round amount to
   // QR codes with no name (unnamedPays.ts): asked now, not only with a loan request
   // (payslipLoanAsk.ts). A few seconds at most: a slow or failed look asks nothing, and the request still does.
   const loanAsk =
      canAsk && !rejectedNow && !otherName && risk !== 'red' && requestQuestionsOn(settingOf(chatRows, REQUEST_QUESTIONS_SWITCH))
         ? ((await within(
              askOnPaper(supabase, row.user_id, { doc_type: doc.doc_type, created_at: String(row.created_at), files: row.files, extracted: full, doc_checks: docChecks }),
              6_000
           )) ?? [])
         : [];
   // An AI stamp and nothing else from an AI tool: asked for the original (photo enhancers leave it too).
   // Not again for a month once they answered it about the same kind of paper ("I don't have the original"): the team has their words, and
   // the red mark stays for a person to look at.
   const originalAsk = !rejectedNow && onlyAiStamp(flags) && !originalAnswered(doc.doc_type, mine) ? [originalPhotoQuestion(country)] : [];
   // What we hold from every door (fileAsks.ts): a payslip from sign-up or a proof link, a history from the history step,
   // what the ONE list says, what they answered on another send. Started here and read below, so it costs the AI's
   // questions no time; only when one of the fixed asks could go out.
   const payPaperOn = payPaperAskOn(((chatRows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === PAY_PAPER_ASK_SWITCH)?.value);
   const payslipAsks = doc.doc_type === 'payslip' && !rejectedNow;
   const payPaperWanted = payPaperOn && canAsk && !autoApprove && verdict !== 'resend' && metrics.total_in > 0 && needsPayPaper(doc, otherDocs, paperOnFile);
   const onFileLook = !rejectedNow && !teamOnly && (payslipAsks || payPaperWanted || missingPapers.some((m) => m.key === 'rest_of_pay')) ? loadOnFile(supabase, row.user_id, id) : Promise.resolve(null);
   const aiQuestions =
      !autoApprove && !rejectedNow && risk !== 'red' && aiNote?.ask.length && Date.now() - startedAt < 100_000
         ? await borrowerQuestions(apiKey, aiNote.ask, {
              country,
              document: { type: doc.doc_type, institution: doc.institution, currency: doc.currency, period: [doc.period_start, doc.period_end] },
              rows: doc.transactions.slice(0, 60).map((t, i) => ({ row: `T${i + 1}`, date: t.date, description: t.description, amount: t.amount }))
           })
         : [];
   // A history and no paper that says the pay: the one fixed ask, red or not (not when it approved itself, and not
   // for someone who can't post a request). Not on a send they are told to send again, and only when money in
   // was read ("I can see money coming in" must be true). The AI's own version of the same ask is then left out.
   // A usable pay paper already in this send (incomeDocPapers.ts): the ask is not made, and the AI's own ask for a pay
   // paper is left out too. Awaited only here, after the AI questions, so it never shortens their time budget.
   const payPapers = await papersRead;
   const paperInSend = payPapers.some(usablePaper);
   const onFile = await onFileLook;
   // The history with this payday (p3): not when a history from any door covers it, the list has their history or where
   // their pay arrives, or they answered it on another payslip. Where the payslip came from (p2) and whether the photo was
   // edited (p1): once for all their payslips, so not after an answer or a skip. One still open on an older send is asked here: the app shows only the questions of
   // the newest send, and left out it would never be answered.
   const historyWanted = payslipAsks && !otherName && !hasHistoryForPayday(doc, otherDocs);
   const historyHeld = historyWanted ? paydayHistoryHeld(onFile, (histories) => hasHistoryForPayday(doc, histories)) : null;
   const proofQuestions = payslipAsks
      ? payslipProofQuestions(country, { askHistory: historyWanted && !historyHeld, askSource: !(onFile && answeredBefore('p2', onFile.asks)), askEdited: !(onFile && answeredBefore('p1', onFile.asks)), pay: payPeriodLabel(doc) })
      : [];
   // The pay paper (p4): not when a payslip is on file from any door, the list has their pay paper, or they answered it.
   const paperHeld = payPaperWanted && !paperInSend ? payPaperHeld(onFile) : null;
   if (historyHeld || paperHeld) console.log('income doc: not asked for what is on file', JSON.stringify({ id, history: historyHeld, pay_paper: paperHeld }));
   const payPaper = payPaperWanted && !paperInSend && !paperHeld ? [payPaperQuestion(country)] : [];
   // Their other wallet, the rest of their pay (moreAsks.ts). Not again once they typed an answer to it: the team has that.
   // The rest of their pay not when the list has a row for it: "I can't get this" there takes it to a person (paper_states, 20261231070000).
   const missingAsks =
      canAsk && verdict !== 'resend' ? missingPapers.filter((m) => !waitsForPerson(m) && !saidBefore(m.key, askedBefore) && !(m.key === 'rest_of_pay' && listAsksForPay(onFile?.needed))).map((m) => missingPaperQuestion(m, country)) : [];
   // A paper the AI would like is for the team, not a question (paperAskWords.ts).
   const wanted = splitAsks(aiQuestions);
   // The other half of the month (p0): the row asks for it. Its sentence is kept for the links.
   const half = halfHold && risk !== 'red' ? otherHalfAsks(doc, (mine ?? []) as HalfRow[], prescreenSlips, country, manilaToday()) : [];
   const halfOnList = half.length > 0 && listAsks(onFile?.needed, 'papers_payslips');
   const aiAsks = withoutSameAsk(missingPapers.some((m) => m.key === 'rest_of_pay') ? wanted.ask.filter((q) => !asksForMorePay(q)) : wanted.ask, loanAsk);
   // Nothing at all for someone just rejected for gambling.
   const questions = rejectedNow || teamOnly
      ? []
      : [
           ...whosePaper,
           ...originalAsk,
           ...sumAsk,
           ...(halfOnList ? [] : half),
           ...missingAsks,
           ...loanAsk,
           ...proofQuestions,
           ...payPaper,
           ...(payPaper.length || paperInSend || paperHeld ? aiAsks.filter((q) => !asksForPayPaper(q)) : aiAsks)
        ];
   const decidedBy = stepAuto
      ? `auto ($${step!.min} step)`
      : leanAuto
        ? `auto (AI ${aiNote!.direction.toLowerCase()})`
        : `auto (AI lend x${aiNote?.votes.length ?? 0}, score ${score})`;
   // "Approved automatically" only when it really was (a blocked borrower, a read with rows missing: not).
   const conclusion = rejectedNow
      ? gamblingReject?.done === 'stopped'
         ? '🚫 No new loans, automatically: gambling'
         : '🚫 Rejected automatically: gambling'
      : !autoApprove
      ? VERDICT_LINE[verdict]
      : stepAuto
      ? `✅ Approved automatically ($${step!.min} step)`
      : leanAuto
        ? `✅ Approved automatically: AI said ${aiNote!.direction}`
        : aiAuto
        ? `✅ Approved automatically: every check passed, AI said lend ${aiNote!.votes.length}/${aiNote!.votes.length}, score ${score} ≥ ${aiRule!.minScore}, $${askedAmount} ≤ $${aiRule!.maxUsd}`
        : VERDICT_LINE[verdict];
   // One answer: it never says "approve" while part of the proof is missing.
   const headline = rejectedNow ? conclusion : oneAnswer(conclusion, { looksGood: verdict === 'looks_good', decided: autoApprove, missing });
   const unproven = missing.length > 0 && !autoApprove;
   const result = await finish(
      {
         ...patch,
         metrics: halfOnList && metrics.pay_month ? { ...savedMetrics(payPapers), pay_month: { ...metrics.pay_month, ask: half[0].en } } : savedMetrics(payPapers),
         ...(wanted.team.length ? { checks: withWanted(checks, wanted.team) } : {}),
         // A resend ask that was not sent (they were rejected instead) is saved as a read for the team.
         verdict: rejectedNow && verdict === 'resend' ? 'needs_review' : verdict,
         questions: questions.length ? questions : null,
         ...(autoApprove ? { decision: 'approved', decided_at: new Date().toISOString(), decided_by: decidedBy } : {}),
         ...(rejectedNow ? { decision: 'declined', decided_at: new Date().toISOString(), decided_by: GAMBLING_DECIDED_BY } : {})
      },
      [
         `${headline} · ${scoreText}${aiNote && !unproven ? ` · AI: ${aiNote.direction.toLowerCase()}` : ''}`,
         gamblingReject?.line ?? null,
         noPayShown && !rejectedNow && (stepAuto || aiAuto) ? PAY_NOT_SHOWN_LINE : null,
         // What approving this does to their credit ladder (2026-11-27): said at sign-up vs what it shows.
         halfHold ? '🪜 No tier from this yet: half a month of pay is not counted.' : incomeLadderLine(
            said,
            docMonthlyPhp({
               currency: doc.currency,
               doc_type: doc.doc_type,
               net_pay: metrics.net_pay,
               gross_pay: metrics.gross_pay,
               months_covered: metrics.months_covered,
               regular_deposits: metrics.regular_deposits,
               pay: metrics.pay,
               income_in: metrics.income_in,
               monthly_in: metrics.monthly_in
            })
         ),
         aiNote ? opinionText(aiNote, unproven) : null,
         checkLine,
         rejectedNow ? null : wantedLine(wanted.team),
         papersLine ? `📁 Already on file\n${papersLine}` : null,
         memo
      ]
         .filter(Boolean)
         .join('\n\n')
         .slice(0, 3900),
      { missing: autoApprove || rejectedNow ? [] : missing, onFile: papersLine || null }
   );
   // Their other undecided sends now say the same (and this one, when two were read side by side).
   await restateSends(supabase, row.user_id);
   if (autoApprove) await notifyIncomeDecision(supabase, id);
   // They already sent DOCS on Messenger while this was being read: the bot asks the first question there.
   if (questions.length) await askOnMessengerIfWaiting(supabase, id);
   return result;
};

/**
 * Borrower questions for a send checked before they existed (kyc-cross-check {"income_questions": id}):
 * from the "Ask:" part of its AI note. dry = return them without saving (to read the wording first).
 */
export const backfillBorrowerQuestions = async (supabase: SupabaseClient, id: string, apiKey: string | null | undefined, dry = true) => {
   if (!apiKey) return { ok: false, error: 'no AI key' };
   const { data: row } = await supabase
      .from('income_documents')
      .select('id, user_id, ai_note, extracted, questions, decision, verdict')
      .eq('id', id)
      .maybeSingle();
   if (!row) return { ok: false, error: 'not found' };
   const ask = String(row.ai_note ?? '').split(' Ask: ')[1]?.trim();
   if (!ask) return { ok: true, skipped: 'no questions in the AI note' };
   const { data: user } = await supabase.from('users').select('market').eq('id', row.user_id).maybeSingle();
   const doc = row.extracted as Extracted | null;
   const all = await borrowerQuestions(apiKey, [ask], {
      country: countryOf(user?.market, doc?.currency),
      document: doc ? { type: doc.doc_type, institution: doc.institution, currency: doc.currency, period: [doc.period_start, doc.period_end] } : null,
      rows: (doc?.transactions ?? []).slice(0, 60).map((t, i) => ({ row: `T${i + 1}`, date: t.date, description: t.description, amount: t.amount }))
   });
   const { ask: questions, team: for_team } = splitAsks(all);
   if (!dry && questions.length && !row.questions && !row.decision && row.verdict !== 'resend') {
      await supabase.from('income_documents').update({ questions }).eq('id', id).is('questions', null);
   }
   return { ok: true, dry, questions, for_team };
};

/**
 * "Whose paper is this?" for a send read before the question existed (kyc-cross-check {"income_whose_paper": id}), or before
 * their ID was checked (recheckIncomeNamesAfterId). Only saves the question, but that is not silent: the app asks it, and the
 * same day a Messenger message says there is a question (questionsNudge.ts), however old the paper is. dry = say what would
 * be asked.
 */
export const askWhosePaper = async (supabase: SupabaseClient, id: string, dry = true) => {
   const { data: row } = await supabase
      .from('income_documents')
      .select('id, user_id, doc_type, status, verdict, decision, extracted, questions, answers')
      .eq('id', id)
      .maybeSingle();
   if (!row) return { ok: false, error: 'not found' };
   const [{ data: user }, { data: kyc }] = await Promise.all([
      supabase.from('users').select('market').eq('id', row.user_id).maybeSingle(),
      supabase
         .from('kyc_identities')
         .select('full_name')
         .eq('user_id', row.user_id)
         .not('full_name', 'is', null)
         .order('session_created_at', { ascending: false })
         .limit(1)
         .maybeSingle()
   ]);
   const holder = otherNameOn(row, kyc?.full_name ?? null);
   if (!holder) return { ok: true, skipped: 'no other name on it' };
   if (isTestName(holder)) return { ok: true, skipped: 'a test name: for the team, not asked' };
   const doc = row.extracted as Extracted | null;
   const question: BorrowerQuestion = whosePaperQuestion(holder, countryOf(user?.market, doc?.currency));
   const next = withWhosePaper<BorrowerQuestion>(row, question);
   if (!next) return { ok: true, skipped: 'asked already, or decided' };
   if (!dry) {
      const { data: saved, error } = await supabase.from('income_documents').update(next).eq('id', id).is('decision', null).select('id').maybeSingle();
      if (error) return { ok: false, error: error.message };
      if (!saved) return { ok: true, skipped: 'decided meanwhile' };
   }
   return { ok: true, dry, question };
};

/**
 * Every question answered (save_income_doc_answer → kyc-cross-check {"income_answers": id}): the AI
 * opinion again, now with their answers, saved on the row and posted to the team (Telegram reply under
 * the KYC chat + Discord). Runs once per round of questions (askMore.ts: what is still open is asked again). Approves by itself only when the re-read says LEAN LEND
 * or LEND (leanLendAutoApproves: never on fraud signs or a resend ask) and nobody has decided yet.
 */
export const reviewWithAnswers = async (supabase: SupabaseClient, id: string, apiKey: string | null | undefined) => {
   // Claim it first, so a double call doesn't post twice.
   const { data: claimed } = await supabase
      .from('income_documents')
      .update({ answers_reviewed_at: new Date().toISOString() })
      .eq('id', id)
      .is('answers_reviewed_at', null)
      // Undecided, or approved by itself (a team decision closes the questions).
      .or('decision.is.null,decided_by.like.auto*')
      .select('id, user_id, files, questions, answers, extracted, metrics, flags, checks, score, ai_note, requested_amount, requested_repay, created_at, decision, decided_by, verdict, doc_checks, questions_asked_at')
      .maybeSingle();
   if (!claimed) return { ok: true, skipped: 'already reviewed or decided' };
   const questions = (claimed.questions ?? []) as BorrowerQuestion[];
   const pairs = pairAnswers(questions, (claimed.answers ?? []) as BorrowerAnswer[]);
   if (!pairs.length) return { ok: true, skipped: 'no questions' };
   // Who helps them pay, or a side job: words about money that is not their proven pay. For the team, never for the AI below,
   // which can approve the paper. When nothing else is new since the last questions, it is not asked for another opinion.
   const heard = pairs.filter((p) => !aboutHelp(p));
   const askedAt = claimed.questions_asked_at ? Date.parse(String(claimed.questions_asked_at)) : NaN;
   const teamOnly = heard.length < pairs.length && !heard.some((p) => !(Date.parse(p.at ?? '') < askedAt));

   const [{ data: user, error: userError }, { data: chatRows }, { data: loans }, { data: leanSwitchRow }, { data: kyc }] = await Promise.all([
      supabase.from('users').select('username, display_name, market, loan_access_status, account_status, loan_requests_blocked, blocked_for_good_at').eq('id', claimed.user_id).maybeSingle(),
      // The team chat, the income_definitions setting (incomeDefinitions.ts) and the gambling list, in one query.
      supabase.from('telegram_bot_settings').select('key, value').in('key', ['kyc_alert_chat_id', INCOME_DEFINITIONS_KEY, 'gambling_merchants', BETS_SETTING_KEY, PAPER_CHECKS_SWITCH, ASK_ROUNDS_SWITCH]),
      supabase
         .from('loans')
         .select('loan_amount, total_repayment_amount, due_date, loan_status, created_at, funded_at, on_hold_reason')
         .eq('borrower_user_id', claimed.user_id)
         .eq('repayment_status', 'Unpaid')
         .order('created_at', { ascending: false })
         .limit(20),
      supabase.from('telegram_bot_settings').select('value').eq('key', LEAN_LEND_SWITCH).maybeSingle(),
      supabase
         .from('kyc_identities')
         .select('full_name')
         .eq('user_id', claimed.user_id)
         .not('full_name', 'is', null)
         .order('session_created_at', { ascending: false })
         .limit(1)
         .maybeSingle()
   ]);
   const { chat, definitions } = chatAndDefinitions(chatRows);
   if (userError) console.error('income doc answers: user read failed', userError.message);
   const canAsk = canAskUnlessUnread(user, userError);
   const who = personOf(user, claimed.user_id);
   const doc = claimed.extracted as Extracted | null;
   // Read again from the rows: metrics saved before 2026-12-01 have no `pay` (pure, same rows → same result). The saved
   // pay_papers (incomeDocPapers.ts) never reach the opinion, even on the fallback.
   const metrics =
      claimed.metrics && doc && Array.isArray(doc.transactions) ? computeMetrics(doc) : withoutPayPapers(claimed.metrics as Metrics | null);

   // Gambling lines in the rows (from the first read: no AI). A send graded before this check gets the flag now, so
   // the re-read hears it and it can't approve by itself. Flag and check only: its score and risk stay as saved.
   const merchants = gamblingMerchantsFrom(((chatRows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === 'gambling_merchants')?.value);
   const betsUnder = smallBetsUnder(((chatRows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === BETS_SETTING_KEY)?.value);
   const savedGambling = ((claimed.flags ?? []) as Flag[]).find((f) => f.code === GAMBLING_FLAG) ?? null;
   const newGambling = sizedGambling(!savedGambling && doc && Array.isArray(doc.transactions) ? gamblingInSend(doc, merchants, [doc.holder_name, kyc?.full_name, user?.display_name]) : null, betsUnder);
   if (newGambling) {
      const flags = [...((claimed.flags ?? []) as Flag[]), newGambling];
      const checks = [...((claimed.checks ?? []) as CheckSection[]).filter((c) => c.key !== GAMBLING_FLAG), gamblingCheck(newGambling)];
      await supabase.from('income_documents').update({ flags, checks }).eq('id', id);
      claimed.flags = flags;
      claimed.checks = checks;
   }
   const gambling = savedGambling ?? newGambling;
   // A history whose photos were never read line by line for betting, or that may show some (incomeDocPhotos.ts).
   const photosOpen =
      gamblingHeld(claimed.flags as Flag[] | null) ||
      (countsForGambling(doc) && photosLeftUnchecked(claimed.files as Array<{ path?: string; name?: string; mime?: string }> | null, claimed.checks as CheckSection[] | null, GAMBLING_FLAG));
   const photosLine = photosOpen && !gambling && claimed.decision == null ? PHOTOS_OPEN_LINE : null;
   // Their own answer names a betting site ("Who did you pay?" "BingoPlus"): a mark for the team. A person decides: never an
   // automatic no on what somebody typed, and no automatic yes either.
   const saidBet = gambling || ((claimed.flags ?? []) as Flag[]).some(isSaidBet) ? null : saidBetFlag(heard.map((p) => p.answer), merchants);
   if (saidBet) {
      const flags = [...((claimed.flags ?? []) as Flag[]), saidBet];
      const { error } = await supabase.from('income_documents').update({ flags }).eq('id', id);
      if (error) console.error('income doc answers: betting mark not saved', error.message);
      claimed.flags = flags;
   }
   // Found only now (a send read before the check): the automatic reject (incomeDocGambling.ts). A flag saved
   // with the first read already ran it then.
   const gamblingReject = newGambling && canAsk ? await rejectForGambling(supabase, claimed.user_id, user, 'proof of income', newGambling.bet) : null;
   if (closedForGambling(gamblingReject)) {
      await supabase.from('income_documents').update({ decision: 'declined', decided_at: new Date().toISOString(), decided_by: GAMBLING_DECIDED_BY }).eq('id', id).is('decision', null);
   }

   // The chat screenshot for a payslip (question p2): read its date and hold it against the pay period.
   const photoPath = photoAnswerPath(((claimed.answers ?? []) as BorrowerAnswer[]).find((a) => a.id === 'p2')?.a, claimed.user_id);
   let source: { read: PayslipSourceRead | null; flag: Flag | null } | null = null;
   if (photoPath && apiKey && doc) {
      const read = await readPayslipSource(supabase, apiKey, photoPath, doc);
      const flag = read ? chatDateFlag(read, slipEnds(doc)) : null;
      source = { read, flag };
      if (flag?.severity === 'red') {
         const flags = [...((claimed.flags ?? []) as Flag[]), flag];
         const checks = ((claimed.checks ?? []) as CheckSection[]).map((c) =>
            c.key === 'authentic' ? { ...c, status: 'fail' as const, notes: [...c.notes, flag.detail] } : c
         );
         // Flag only: risk stays as it was, so a borrower already through isn't pulled back to "hold".
         await supabase.from('income_documents').update({ flags, checks }).eq('id', id);
         claimed.flags = flags;
      }
   }

   // An answer their own papers speak against (askMore.ts againstPapers): the AI is told, and it is asked again below.
   const doubts = await loadDoubts(supabase, claimed.user_id);
   const against = againstPapers(doubts);
   const follow = followUps(doubts, questions);

   let ai: AiDirection | null = null;
   // A pay paper sent alone (paperAlonePatch): their answer goes to the team below, with no AI opinion and so no
   // automatic approval. There is nothing in that row to lend on.
   if (apiKey && doc && metrics && !teamOnly && !isPaperAloneRow(doc, claimed.metrics)) {
      const { amount, repay, due_date: due } = judgedAsk(claimed, loans);
      const borrower = await borrowerContext(supabase, claimed.user_id);
      ai = await writeDirection(apiKey, {
         borrower,
         earlier_opinions_on_this_borrower: claimed.ai_note ? earlierOpinions(borrower, [{ created_at: claimed.created_at, ai_note: claimed.ai_note }]) : [],
         loan_usd: amount != null ? { amount, repay: repay ?? amount, due: due ?? 'about 30 days after funding' } : null,
         ...(amount != null ? {} : { first_loan_if_none_asked_usd: FIRST_LOAN_USD }),
         monthly_income_usd: monthlyIncomeUsd(doc, metrics),
         monthly_income_stands_on: incomeBasis(doc, metrics),
         pay: payPicture(doc, metrics, amount != null ? { total_repayment: repay ?? amount } : null),
         document: { type: doc.doc_type, institution: doc.institution, period: [doc.period_start, doc.period_end], currency: doc.currency },
         metrics,
         ...(otherAccounts(doc).length ? { other_accounts_in_this_send: otherAccounts(doc).map(accountForOpinion) } : {}),
         checks: flagsForOpinion(claimed.flags as Flag[] | null),
         score: claimed.score,
         their_answers_to_our_questions: heard.map(({ question, answer }) => ({ question, answer })),
         ...(against.length ? { their_answers_do_not_match_their_papers: against.map((l) => l.text) } : {}),
         ...(source
            ? {
                 payslip_chat_screenshot: {
                    read: source.read,
                    date_check: [source.flag?.detail, source.read ? chatFitsNote(source.read, slipEnds(doc))?.text : null].filter(Boolean).join(' ') || null
                 }
              }
            : {})
      }, definitions, await loadPaperLessons(supabase)).catch((err) => {
         console.error('income doc re-read failed', err);
         return null;
      });
   }
   // Words never replace a missing paper: still no "lend". Looked at over all their papers, as they are now.
   const papersNow = await loadBorrowerPapers(supabase, claimed.user_id);
   const missingNow = papersNow ? missingFor(papersNow, id) : [];
   ai = holdLend(ai, missingNow.map(missingPaperName));
   if (ai) {
      await supabase
         .from('income_documents')
         .update({
            ai_note: `${ai.direction} (${ai.votes.join(', ')}, with their answers): ${ai.note}${ai.ask.length ? ` Ask: ${ai.ask.join(' ')}` : ''}`,
            // The re-read with their answers replaces the first prediction (it knows more).
            ...(ai.repayChance != null ? { repay_chance: ai.repayChance, repay_reasons: ai.reasons.length ? ai.reasons : null } : {})
         })
         .eq('id', id);
   }

   // George 2026-12-03: LEAN LEND or LEND with their answers approves it (still undecided only: a team
   // decision or an earlier auto approval stands). The flags include a red payslip-chat date from above.
   let approvedNow = false;
   if (
      ai &&
      claimed.decision == null &&
      // Rejected / blocked: the team decides (and the borrower isn't messaged about it).
      canAsk &&
      // Gambling lines never approve by themselves (riskOf below is red too, for a flag saved with the first read).
      !gambling &&
      // Nor with photos nobody checked for it: the team looks first.
      !photosOpen &&
      // Nor when they told us a betting site themselves.
      !saidBet &&
      // Two accounts in one send are for the team, with their answers too (as on the first read).
      !otherAccounts(doc).length &&
      !readIncomplete(claimed.flags as Flag[] | null) &&
      // Somebody else's name on it: a person reads what they said and decides, whenever the name was found.
      !otherNameOn({ doc_type: doc?.doc_type, extracted: doc }, kyc?.full_name ?? null) &&
      // A name nobody could settle, or a failed paper check while those hold papers: a person looks (paperChecks.ts).
      !((claimed.flags ?? []) as Flag[]).some((f) => f.code === 'name_unsure' || GARBLED_HOLDS.has(f.code)) &&
      // A payslip that doesn't add up: a person reads why.
      !doc?.sums_off?.length &&
      !((claimed.doc_checks as PaperChecks | null)?.hold.length && settingOf(chatRows, PAPER_CHECKS_SWITCH) === 'on') &&
      // Half a month still waiting: a typed answer never approves it, the other payslip (or the team) does.
      !((claimed.flags ?? []) as Flag[]).some((f) => f.code === HALF_MONTH_FLAG) &&
      // Their other wallet or the rest of their pay never came (the paper closes that, not an answer), or is being read.
      papersNow !== null && !missingNow.length && !papersNow.reading.length &&
      leanLendAutoApproves(leanSwitchRow?.value, {
         direction: ai.direction,
         risk: riskOf((claimed.flags ?? []) as Flag[]),
         verdict: claimed.verdict as Verdict | null
      }) &&
      // A history with no regular pay and no paper that says it: typed words never stand in for the paper.
      !!doc &&
      !payNotShown(claimed.flags as Flag[] | null, await needsPayPaperNow(supabase, claimed.user_id, id, doc, claimed.metrics))
   ) {
      const { data: won } = await supabase
         .from('income_documents')
         .update({ decision: 'approved', decided_at: new Date().toISOString(), decided_by: `auto (AI ${ai.direction.toLowerCase()}, with their answers)` })
         .eq('id', id)
         .is('decision', null)
         .select('id')
         .maybeSingle();
      if (won) {
         approvedNow = true;
         await notifyIncomeDecision(supabase, id).catch((err) => console.error('income doc auto approve notify failed', err));
      }
   }

   // Still open after their answers: asked again (askMore.ts), not only told to the team. Never on fraud signs or betting
   // (the team's to raise), never once it is decided, and never the same question twice.
   let askedNow: BorrowerQuestion[] = [];
   let wantedNow: BorrowerQuestion[] = [];
   // One approved by itself (where the questions of a loan request land) is only asked again when an answer does not match
   // their papers: the rest of what the AI wonders is not worth another round there.
   const undecided = claimed.decision == null;
   const byItself = claimed.decision === 'approved' && String(claimed.decided_by ?? '').startsWith('auto');
   if (((apiKey && ai?.ask.length && undecided) || ((against.length || follow.length) && (undecided || byItself))) && !approvedNow && canAsk && !gambling && !photosOpen && !saidBet && claimed.verdict !== 'resend' && riskOf((claimed.flags ?? []) as Flag[]) !== 'red') {
      const max = askRounds(settingOf(chatRows, ASK_ROUNDS_SWITCH));
      if (roundOf(questions) < max) {
         const ours = requestQuestions({ lines: [...against, ...follow] } as Parameters<typeof requestQuestions>[0], [], []);
         const still = !(apiKey && ai?.ask.length && undecided) ? [] : await borrowerQuestions(apiKey, ai.ask, {
            country: countryOf((user as { market?: string | null } | null)?.market, doc?.currency),
            document: { type: doc?.doc_type, institution: doc?.institution, currency: doc?.currency, period: [doc?.period_start, doc?.period_end] },
            already_asked: pairs.map((p) => ({ question: p.asked_them, answer: aboutHelp(p) ? '(answered, for the team)' : p.answer }))
         });
         // A paper the AI would like is for the team (as on the first read). Ours stay: they ask what a paper says.
         const split = splitAsks(still);
         if (split.team.length) {
            const { error } = await supabase.from('income_documents').update({ checks: withWanted(claimed.checks as CheckSection[] | null, split.team) }).eq('id', id);
            if (error) console.error('income doc: the paper the AI would like was not saved', error.message);
            wantedNow = split.team;
         }
         const next = nextRound(questions, [...ours, ...split.ask], max);
         if (next) {
            const { data: reopened, error } = await supabase
               .from('income_documents')
               .update({ questions: next.questions, answers_reviewed_at: next.answers_reviewed_at })
               .eq('id', id)
               .or(undecided ? 'decision.is.null' : 'decided_by.like.auto*')
               .select('id')
               .maybeSingle();
            if (error) console.error('income doc: next round not saved', error.message);
            if (reopened) askedNow = next.added;
         }
      }
   }

   const text = [
      canAsk ? null : BLOCKED_LINE,
      against.length ? `🔎 ${against.map((l) => l.text).join(' ')}` : null,
      askedNow.length ? `💬 Still open, so the app asked them: ${askedNow.map((q) => q.en).join(' ')}` : null,
      wantedLine(wantedNow),
      approvedNow ? `✅ Approved automatically: AI said ${ai!.direction} with their answers` : null,
      photosLine ? `⚪ ${photosLine}` : null,
      newGambling ? `${newGambling.severity === 'red' ? '🔴' : '🟠'} ${newGambling.detail}` : null,
      saidBet?.detail ?? null,
      gamblingReject?.line ?? null,
      answersText(who, pairs, ai, teamOnly),
      source ? sourceLine(source.read, source.flag, doc ? slipEnds(doc) : null) : null
   ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 3900);
   if (chat?.value) {
      await sendTelegramMessage(chat.value, text, { inlineKeyboard: incomeDocKeyboard(id, !approvedNow, claimed.user_id) }).catch((err) =>
         console.error('income doc answers post failed', err)
      );
   }
   await postDiscord(
      toDiscord(
         answersPost({
            who,
            url: incomeDocUrl(id),
            pairs,
            aiNote: ai?.direction ?? null,
            approved: approvedNow,
            checks: [newGambling?.detail, gamblingReject?.line, photosLine, source?.flag?.detail].filter((x): x is string => Boolean(x)),
            buttons: incomePostButtons(id, claimed.user_id, !approvedNow && claimed.decision == null)
         })
      ),
      { prefer: ['DISCORD_KYC_WEBHOOK_URL'] }
   ).catch(() => undefined);
   return { ok: true, direction: ai?.direction ?? null, approved: approvedNow, asked_again: askedNow.length };
};

const DOCUMENTS_URL = 'https://moodeng.app/documents';
// Approved with no request posted yet: straight back to their loan form (it reopens filled in).
const APPLY_URL = 'https://moodeng.app/request-board?applyLoan=1';

/**
 * Can this person post a loan request at all? The database refuses one from a rejected account in every flow
 * (enforce_loan_access_approved: 'loan_access_rejected'), from loan_requests_blocked accounts, and the app
 * from blocked / banned ones. Blocked for good is rejected too. 'none' / 'pending' / 'approved' can, while the
 * loan flow is open, so 'approved' isn't required. No row: no (we can't tell, so nothing is promised). Pure.
 * Without this, an approval told a rejected borrower
 * "your loan request is not sent yet, tap below to send it"; the database then refused it.
 */
export type LoanAskUser = {
   loan_access_status?: string | null;
   account_status?: string | null;
   loan_requests_blocked?: boolean | null;
   blocked_for_good_at?: string | null;
};
export const canAskForLoan = (user: LoanAskUser | null | undefined): boolean =>
   !!user && user.loan_access_status !== 'rejected' && (user.account_status ?? 'active') === 'active' && user.loan_requests_blocked !== true && !user.blocked_for_good_at;

/**
 * The user read failed (an outage, a missing column): we can't tell, so things go on as before this check, except
 * that "send your request" is never promised (notifyIncomeDecision). A missing row is not a failed read. Pure.
 */
export const canAskUnlessUnread = (user: LoanAskUser | null | undefined, readError: unknown): boolean => (readError ? true : canAskForLoan(user));

/** First line of the team's card for such a borrower's send. */
export const BLOCKED_LINE = '🚫 Rejected / blocked borrower. Not approved automatically.';

/**
 * Whether a decision or resend ask goes to the borrower at all, and whether it says "send your request".
 * Nothing goes to someone who can't post a request (the team's card says so); "send your request" only after an
 * approval with no loan on it, off the Indonesia track, and with no Requested loan of theirs in the last 7 days. Pure.
 */
export const incomeNotifyPlan = (o: {
   kind: 'approved' | 'declined' | 'resend';
   canAsk: boolean;
   hasLoan: boolean;
   idTrack: boolean;
   /** Their Requested loans in the last 7 days (null = not counted). */
   openRequests: number | null;
}): { notify: boolean; toSend: boolean } => ({
   notify: o.canAsk,
   toSend: o.canAsk && o.kind === 'approved' && !o.hasLoan && !o.idTrack && o.openRequests === 0
});

/** What stands between them and their loan request (public.before_request). `theirs` = they send it, `ours` = with us. */
export type BeforeRequest = { go: boolean; theirs: NudgePaper[]; ours: NudgePaper[] };
export const beforeRequestOf = (raw: unknown): BeforeRequest | null => {
   const o = raw as { go?: unknown; rows?: unknown } | null;
   if (!o || typeof o.go !== 'boolean' || !Array.isArray(o.rows)) return null;
   const rows = (o.rows as Array<NudgePaper & { tone?: string | null }>).filter((r) => r?.label);
   return { go: o.go, theirs: rows.filter((r) => r.tone === 'theirs'), ours: rows.filter((r) => r.tone !== 'theirs') };
};

/**
 * The paper just approved can make "where your pay arrives" the next thing we ask for, and that is only worked out after
 * the read: worked out here first. Null = we could not look, so "send your request" is not promised.
 */
const lookBeforeRequest = async (supabase: SupabaseClient, userId: string): Promise<BeforeRequest | null> => {
   try {
      const { refreshPayLanding } = await import('./payLanding.ts');
      await within(refreshPayLanding(supabase, userId), 15_000);
      const { data, error } = await supabase.rpc('before_request', { p_user: userId });
      if (error) throw new Error(error.message);
      return beforeRequestOf(data);
   } catch (err) {
      console.error('income decision: what is still missing not read', err instanceof Error ? err.message : err);
      return null;
   }
};

/** Approved, and the form still waits for something: what, and whose move it is. Never "send your request". Pure. */
export const stillNeededMessage = ({ theirs, ours }: Pick<BeforeRequest, 'theirs' | 'ours'>) => {
   const checking = ours.length ? ['We’re still checking:', ...paperLines(ours.map(({ label }) => ({ label })))] : [];
   return {
      title: 'Proof of income approved ✅',
      body: (theirs.length
         ? ['Before you can send your loan request, we still need:', ...paperLines(theirs), ...checking, 'Tap below to add what is missing.']
         : [...checking, 'You don’t need to send it again. Once it is checked, you can send your loan request.']
      ).join('\n')
   };
};

/** What the borrower is told: the team's decision, or an automatic "please resend". Pure. */
/** `inMessenger`: they're reading it in our Messenger chat, so "reply here", not "message us on Facebook". */
export const decisionMessage = (kind: 'approved' | 'declined' | 'resend', reason: string | null, toSend = false, inMessenger = false) =>
   kind === 'approved'
      ? toSend
         ? { title: 'Proof of income approved ✅', body: 'One more step: your loan request is not sent yet. Tap below to send it.' }
         : { title: 'Proof of income approved ✅', body: 'Thanks! Your document is verified. It helps your loan requests get funded.' }
      : kind === 'resend' && reason === RESEND_TEXT.garbled_print
        ? { title: 'We can’t use this photo', body: `Some printed words on it came out wrong. Please ${inMessenger ? 'reply here' : 'message us on Facebook'} to continue.` }
      : kind === 'resend'
        ? {
             title: 'Let’s try that again',
             body: `${reason ?? 'Please send a clearer document.'} ${inMessenger ? 'Questions? Just reply here.' : 'Questions? Message us on Facebook.'}`
          }
        : {
             title: 'We couldn’t approve your document',
             body: `${reason ? `${reason} ` : ''}You can send a different one any time${inMessenger ? '. Questions? Just reply here.' : ', or message us on Facebook if you have questions.'}`
          };

// The Messenger card under the text: its own line, so it doesn't repeat the text's title as a second bubble.
const CARD_TITLE = { resend: 'When you have it, tap below 👇', declined: 'Send a different one 👇', approved: 'Open Moodeng 👇', toSend: 'Your request is waiting 👇', toAdd: 'Almost there 👇' };

/**
 * Tell the borrower on push, Messenger, Telegram and email (whichever they have): a decision or a
 * resend ask. With `card` (a decision tapped on the Telegram card), say under that card where it
 * reached them — so a push-only send is visible and someone can message them by hand.
 */
export const notifyIncomeDecision = async (supabase: SupabaseClient, id: string, card?: { chat?: string; message?: number }) => {
   const { data: row } = await supabase.from('income_documents').select('id, user_id, decision, decision_reason, decided_by, decided_at, verdict, resend_reason, loan_id').eq('id', id).maybeSingle();
   const kind: 'approved' | 'declined' | 'resend' | null = row?.decision ?? (row?.verdict === 'resend' ? 'resend' : null);
   if (!row || !kind) return { ok: false, error: 'nothing to tell' };
   // The Discord post that was waiting says how it ended (also when the borrower is not told).
   await stampIncomePost(supabase, id, kind, row.decided_by ?? null, row.decided_at, kind === 'declined' ? row.decision_reason : null);
   const { data: user, error: userError } = await supabase
      .from('users')
      .select('id, chat_id, notif_account_activity, messenger_psid, email, loan_access_status, account_status, loan_requests_blocked, blocked_for_good_at')
      .eq('id', row.user_id)
      .maybeSingle();
   if (userError) console.error('income decision: user read failed', userError.message);
   const canAsk = canAskUnlessUnread(user, userError);
   // Rejected or blocked: no push, Messenger, Telegram (Indonesia track too) or email, and notified_at stays empty
   // (the admin page reads it as "borrower told"). The card the team tapped says why.
   if (!canAsk) {
      if (card?.chat && card.message) {
         await sendTelegramMessage(card.chat, CANNOT_REQUEST_LINE, { replyToMessageId: card.message }).catch((err) =>
            console.error('income decision: not-told line failed', err instanceof Error ? err.message : err)
         );
      }
      return { ok: true, sent: [] as string[], skipped: 'cannot_request' };
   }
   // Indonesia track: in Bahasa on Telegram, always (instead of the English Telegram copy below).
   const idTrack = await isIdTrackUser(supabase, row.user_id);
   // Approved before any request went out (the form stopped them for this document): the approval
   // doesn't send anything by itself, so say so and link back to their form (a borrower
   // can read "approved" as "sent" and wait).
   let openRequests: number | null = null;
   if (kind === 'approved' && !row.loan_id && !idTrack) {
      const { count } = await supabase
         .from('loans')
         .select('id', { count: 'exact', head: true })
         .eq('borrower_user_id', row.user_id)
         .eq('loan_status', 'Requested')
         .gt('created_at', new Date(Date.now() - 7 * 86400_000).toISOString());
      openRequests = count ?? 0;
   }
   // A failed user read: told as before, but never "send your request" (we couldn't check they can).
   const plan = incomeNotifyPlan({ kind, canAsk: canAsk && !userError, hasLoan: !!row.loan_id, idTrack, openRequests });
   // And only when the form would really take it: nothing missing, nothing still with us.
   const look = plan.toSend ? await lookBeforeRequest(supabase, row.user_id) : null;
   const left = look?.go && look.theirs.length + look.ours.length > 0 ? look : null;
   const toSend = !!look?.go && !left;
   const toAdd = !!left?.theirs.length;
   const msg = left ? stillNeededMessage(left) : decisionMessage(kind, kind === 'resend' ? (RESEND_TEXT[row.resend_reason as ResendReason] ?? null) : row.decision_reason, toSend);
   const linkUrl = toSend || toAdd ? APPLY_URL : DOCUMENTS_URL;
   let idSent = false;
   if (idTrack) {
      const { data: idUser } = await supabase.from('users').select('preferred_locale').eq('id', row.user_id).maybeSingle();
      const locale = idLocaleOf(idUser?.preferred_locale);
      const reason =
         kind === 'resend'
            ? idResendReason(row.resend_reason, locale, RESEND_TEXT[row.resend_reason as ResendReason] ?? null)
            : locale === 'en'
              ? row.decision_reason
              : row.decision_reason
                ? `Catatan tim: ${row.decision_reason}`
                : null;
      const status = kind === 'approved' ? await loadIdStatus(supabase, row.user_id) : null;
      idSent = await sendIdTelegram(supabase, row.user_id, kind === 'approved' ? 'income_approved' : kind === 'resend' ? 'income_resend' : 'income_declined', {
         reason,
         next: status?.next ?? null
      });
   }
   // A locked PDF: the button opens /documents, where the password box is (never typed in chat).
   const button = toSend ? 'Send my request' : toAdd ? 'Add what’s missing' : kind === 'approved' ? 'Open Moodeng' : row.resend_reason === 'password_protected' ? 'Type the password' : row.resend_reason === 'garbled_print' && kind === 'resend' ? 'Open Moodeng' : 'Send again';
   const sent: string[] = [];

   try {
      const push = await sendPushToUser(supabase, row.user_id, () => ({ type: 'income_doc_decision', title: msg.title, body: msg.body, url: linkUrl, tag: 'income-doc' }), {
         urgency: 'high'
      });
      if (push.sent > 0) sent.push('push');
   } catch (err) {
      console.error('income decision push failed', err);
   }
   const inChat = left ? msg : decisionMessage(kind, kind === 'resend' ? (RESEND_TEXT[row.resend_reason as ResendReason] ?? null) : row.decision_reason, toSend, true);
   const messenger = await sendMessengerMessage(user?.messenger_psid, {
      text: `${inChat.title}\n${inChat.body}`,
      card: { title: toSend ? CARD_TITLE.toSend : toAdd ? CARD_TITLE.toAdd : button === 'Open Moodeng' ? CARD_TITLE.approved : CARD_TITLE[kind], button: { title: button, url: linkUrl } },
      // They may have sent it again on the website, which Messenger does not see: "still not readable" must reach them.
      answers: true
   });
   if (messenger.ok) sent.push('Messenger');
   if (idSent) sent.push('Telegram');
   if (user?.chat_id && user.notif_account_activity !== false && !idTrack) {
      try {
         await sendTelegramMessage(user.chat_id, `${msg.title}\n\n${msg.body}`, { inlineKeyboard: [[{ text: button, url: linkUrl }]] });
         sent.push('Telegram');
      } catch (err) {
         console.error('income decision telegram failed', err);
      }
   }
   // Email too: many borrowers have no Messenger ID or Telegram on file, and push alone is easy to miss.
   // sendEmail refuses made-up addresses (phone/Telegram sign-ups), which lands in the catch.
   if (user?.email) {
      try {
         await sendEmail(user.email, msg.title, `${msg.body}\n\n${button}: ${linkUrl}\n\nMoodeng Credit`);
         sent.push('email');
      } catch (err) {
         if (!(err instanceof Error && err.message.includes('placeholder'))) console.error('income decision email failed', err);
      }
   }
   await supabase.from('income_documents').update({ notified_at: new Date().toISOString() }).eq('id', id);
   if (card?.chat && card.message) {
      await sendTelegramMessage(card.chat, reachLine(sent, kind), { replyToMessageId: card.message }).catch((err) =>
         console.error('income decision: reach line failed', err instanceof Error ? err.message : err)
      );
   }
   return { ok: true, sent };
};

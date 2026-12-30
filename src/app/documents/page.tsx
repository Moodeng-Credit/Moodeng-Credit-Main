import { useCallback, useEffect, useRef, useState } from 'react';

import { Check, ChevronLeft, ChevronRight, FileText, Loader2, Lock, MessageCircle, Plus, X } from 'lucide-react';
import posthog from 'posthog-js';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { OriginalsOnly } from '@/components/OriginalsOnly';
import FaultCard from '@/components/papersGuide/FaultCard';
import '@/components/papersGuide/papersGuide.css';
import DropToSend from '@/components/slide/DropToSend';
import ListNotReceipt from '@/components/statement/ListNotReceipt';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import KeepFilm from '@/components/waiting/KeepFilm';
import ReadingWait from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import { fetchIncomeDocFacts, useIncomeDocFacts } from '@/hooks/useIncomeDocRequirement';

import { type ClosedAccount, fetchClosedAccount } from '@/app/documents/closedAccount';
import { ClosedCard } from '@/app/documents/ClosedCard';
import { DocExample } from '@/app/documents/DocExample';
import {
   askFor,
   EARN_TYPES,
   type EarnId,
   kindsFor,
   moreNeededHint,
   SEND_DIRECT,
   sendNote,
   slotCount,
   tooSmallToRead
} from '@/app/documents/incomeDocKinds';
import {
   ACCEPT,
   ACCEPTED,
   answerIncomeDocQuestion,
   answerIncomeDocQuestionWithPhoto,
   fetchIncomeDocStatus,
   type IncomeDocQuestion,
   type IncomeDocStatus,
   MAX_BYTES,
   MAX_FILES,
   PHOTO_ACCEPT,
   sendIncomeDocPassword,
   uploadIncomeDocuments
} from '@/app/documents/incomeDocUpload';
import { canSendWhileWaiting } from '@/app/documents/sendWhileWaiting';
import HippoStory from '@/app/screen/HippoStory';
import { PickerHelp, usePickerWatch } from '@/app/screen/PickerHelp';
import { EXTERNAL_LINKS } from '@/config/externalLinks';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import { isStaleIncomeReview } from '@/lib/incomeAsk';
import { type IncomeDocStep, stepAsk, stepFor } from '@/lib/incomeDocSteps';
import { fetchMyNextStep } from '@/lib/nextStepApi';
import { otherLanguage } from '@/lib/otherLanguages';
import { documentFault, FAULT_COPY } from '@/lib/paperFaults';
import { needsDifferentPaper, RESEND_FIX } from '@/lib/paperRefusal';
import { SKIP_IS_AN_ANSWER, SKIPPED_ANSWER } from '@/lib/papersStep';
import { WAIT_COPY } from '@/lib/waiting/copy';
import { waitEnded } from '@/lib/waiting/waitGame';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';
import { GoldButton } from '@/views/indonesia/ui';

// moodeng.app/documents — a borrower sends proof of income and follows it here. Cards, in order:
//   pick       1. "How do you earn?"  2. the documents that fit (incomeDocKinds.ts)
//              3. a drawn example of a good one, then add photos/PDFs (up to 6)
//   sending    each file ticks off as it uploads
//   checking   Sent ✓ → Reading → Checking, while the AI reads it (get_my_income_document = checking)
//   resend     "Let's try that again" with the exact fix — the automatic checks found something they can
//              fix (blurry, wrong document, too old, too short); no team decision needed.
//              A locked PDF (sent here or in the Messenger chat) gets a password box instead: the password is
//              tried on the file we hold and, when it opens, the read starts again ("checking")
//   in_review  first the AI's questions about it, if any ("1 quick question", one at a time; answers go
//              to the team with a fresh AI read), then "We'll let you know within 24 hours" + send DOCS
//              to us on Messenger (opens Meta's 24h window so the bot / team can reach them there)
//   approved   / declined (with the team's reason) — what they see when they come back, and what the
//              push / Messenger / Telegram message opens
//   closed     we can't lend to them (loan access rejected): a kind, final answer and nothing to send, instead of
//              any of the above, wherever their last send stands (ClosedCard)
// Files go to the private income-docs bucket; submit_income_document() records the send and pings the
// team. Borrowers never see scores or flags — only the stage and, if declined, the team's reason.

const POLL_MS = 3000;
const faultLink =
   'flex min-h-[44px] items-center justify-center self-center text-[15px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b4a6ff]';
// The AI read usually takes about a minute (its questions are written last); after this the card moves on
// to "in review" anyway. Matches the 150 s the database gives the check.
const CHECKING_MAX_MS = 150_000;
// What they type to the Page so Messenger lets us write back (messengerIncomeDocReply.ts).
const DOCS_WORD = 'DOCS';

export type DocumentsPhase = 'loading' | 'pick' | 'sending' | 'checking' | 'resend' | 'in_review' | 'approved' | 'declined' | 'closed';

// error = can't be sent (wrong type, too big); warn = can be sent but will likely bounce (too small to read).
type Picked = { key: string; file: File; preview: string | null; error: string | null; warn?: string };
type Status = IncomeDocStatus;

const REVIEW_HOURS = 24;

// The lines with a day and a time in them, worded per language: the time and the order of the words differ. Filipino
// goes by the English line (filDocuments.ts), so both use the English clock whatever the phone's language is.
type TimedWords = {
   clock: string;
   today: string;
   tomorrow: string;
   yesterday: string;
   when: (day: string, time: string) => string;
   replyBy: (when: string) => string;
   sent: (files: number, when: string) => string;
};
const EN_TIMED: TimedWords = {
   clock: 'en-US',
   today: 'today',
   tomorrow: 'tomorrow',
   yesterday: 'yesterday',
   when: (day, time) => `${day} ${time}`,
   replyBy: (when) => `We’ll reply by ${when}`,
   sent: (files, when) => `${files ? `Sent ${files} ${files === 1 ? 'file' : 'files'}` : 'Sent'} ${when}`
};
const TIMED: Record<LocaleCode, TimedWords> = {
   en: EN_TIMED,
   fil: EN_TIMED,
   id: {
      clock: 'id-ID',
      today: 'hari ini',
      tomorrow: 'besok',
      yesterday: 'kemarin',
      when: (day, time) => `${day} pukul ${time}`,
      replyBy: (when) => `Kami balas paling lambat ${when}`,
      sent: (files, when) => `${files ? `${files} file terkirim` : 'Terkirim'} ${when}`
   },
   th: {
      clock: 'th-TH',
      today: 'วันนี้',
      tomorrow: 'พรุ่งนี้',
      yesterday: 'เมื่อวาน',
      when: (day, time) => `${day} เวลา ${time} น.`,
      replyBy: (when) => `เราจะตอบกลับภายใน${when}`,
      sent: (files, when) => `${files ? `ส่ง ${files} ไฟล์แล้ว` : 'ส่งแล้ว'} ${when}`
   },
   vi: {
      clock: 'vi-VN',
      today: 'hôm nay',
      tomorrow: 'ngày mai',
      yesterday: 'hôm qua',
      when: (day, time) => `${time} ${day}`,
      replyBy: (when) => `Chúng tôi sẽ trả lời trước ${when}`,
      sent: (files, when) => `Đã gửi${files ? ` ${files} tệp` : ''} lúc ${when}`
   }
};
/** "Remove payslip.jpg": the file's name sits in the button's label, so the page translation can't match it. */
const REMOVE: Record<LocaleCode, string> = { en: 'Remove', fil: 'Tanggalin ang', id: 'Hapus', th: 'ลบ', vi: 'Gỡ' };

const dayWord = (at: Date, now: Date, words: TimedWords) => {
   const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000);
   return days === 0
      ? words.today
      : days === 1
        ? words.tomorrow
        : days === -1
          ? words.yesterday
          : at.toLocaleDateString(words.clock, { weekday: 'long' });
};

/** "today 2:25 PM", "tomorrow 2:25 PM" — in the borrower's own time. Pure. */
const whenText = (at: number, now: number, words: TimedWords) => {
   const date = new Date(at);
   const time = date.toLocaleTimeString(words.clock, { hour: 'numeric', minute: '2-digit' });
   return words.when(dayWord(date, new Date(now), words), time);
};

// Android Chrome can't open m.me links; messenger.com/t works there.
const facebookHref = () =>
   typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
      ? EXTERNAL_LINKS.support.messengerLoginCodeAndroid
      : EXTERNAL_LINKS.support.messengerDocuments;

export default function DocumentsPage({
   preview
}: {
   preview?: {
      phase: DocumentsPhase;
      reason?: string;
      /** With phase resend + reason password_protected: the "that didn't open it" line, with this many tries left. */
      wrongLeft?: number;
      checkingStep?: 1 | 2 | 3;
      fileNames?: string[];
      sentAt?: number;
      fileCount?: number;
      earn?: EarnId;
      kind?: string;
      step?: IncomeDocStep;
      questions?: IncomeDocQuestion[];
      /** With back=loan and phase in_review: the "doesn't show enough" card. */
      weak?: boolean;
      /** With phase in_review: the paper waits to be read. */
      waiting?: boolean;
      /** With waiting and back=loan: the loan form lets the request go out already. */
      canSend?: boolean;
      /** With phase in_review: their sign-up is still open, so the next move is theirs. */
      unfinished?: boolean;
      /** With phase closed. */
      closed?: ClosedAccount;
   };
} = {}) {
   const [phase, setPhase] = useState<DocumentsPhase>(preview?.phase ?? 'loading');
   const [closed, setClosed] = useState<ClosedAccount | null>(preview?.closed ?? null);
   const [picked, setPicked] = useState<Picked[]>([]);
   const [note, setNote] = useState('');
   const [noteOpen, setNoteOpen] = useState(false);
   // The pick card's own steps: how they earn, then which document.
   const [earnId, setEarnId] = useState<EarnId | null>(preview?.earn ?? null);
   const [kindId, setKindId] = useState<string | null>(preview?.kind ?? null);
   const [sentCount, setSentCount] = useState(0);
   const [checkingStep, setCheckingStep] = useState<1 | 2 | 3>(preview?.checkingStep ?? 1);
   const [reason, setReason] = useState<string | null>(preview?.reason ?? null);
   // Their latest send, for "Sent 3 files today 2:25 PM" and the reply-by time.
   const [sentAt, setSentAt] = useState<number | null>(preview?.sentAt ?? null);
   const [fileCount, setFileCount] = useState<number>(preview?.fileCount ?? 0);
   const [error, setError] = useState<string | null>(null);
   // The locked-PDF card's password box: what they typed (never kept past this card), and how the last try went.
   const [pdfPassword, setPdfPassword] = useState('');
   const [pdfBusy, setPdfBusy] = useState(false);
   const [pdfWrongLeft, setPdfWrongLeft] = useState<number | null>(preview?.wrongLeft ?? null);
   const [pdfFailed, setPdfFailed] = useState(false);
   // The AI's open questions about their latest send, answered one at a time before "in review".
   const [docId, setDocId] = useState<string | null>(null);
   const [questions, setQuestions] = useState<IncomeDocQuestion[]>(preview?.questions ?? []);
   const [questionTotal, setQuestionTotal] = useState(preview?.questions?.length ?? 0);
   const [answer, setAnswer] = useState('');
   const [answering, setAnswering] = useState(false);
   const [answerError, setAnswerError] = useState<string | null>(null);
   const [answerPhoto, setAnswerPhoto] = useState<File | null>(null);
   const answerPhotoRef = useRef<HTMLInputElement>(null);
   const [answeredAll, setAnsweredAll] = useState(false);
   const inputRef = useRef<HTMLInputElement>(null);
   // Messenger on Android may block the photo picker ("Please allow all media…"): notice it and offer the
   // camera instead (PickerHelp, same as pre-screening #1680).
   const picker = usePickerWatch();
   const answerPicker = usePickerWatch();
   const cameraRef = useRef<HTMLInputElement>(null);
   const answerCameraRef = useRef<HTMLInputElement>(null);
   const navigate = useNavigate();
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const ownLang = locale === 'fil' ? 'fil' : 'en';
   const timed = TIMED[locale];
   // Sent here from the loan form ("Send proof of income", loans of $60+): offer the way back to it.
   const [searchParams] = useSearchParams();
   const fromLoan = searchParams.get('back') === 'loan';
   // Journey v2 (/onboarding/verify): back to their steps once it's sent.
   const fromVerify = searchParams.get('back') === 'verify';
   // Sent here by the income ask (fromLoan, or the dashboard card's ?again=1).
   const askAgain = fromLoan || searchParams.get('again') === '1';
   // Sent by a dashboard card that names one document (?send=payslip …): straight to sending it, unless the page has
   // its own question waiting (e.g. "send the other payslip"), which then comes first.
   const sendDirect = askAgain ? (SEND_DIRECT[searchParams.get('send') ?? ''] ?? null) : null;
   // The amount they're asking for (from the loan form): sent along so the checks use that step,
   // and used to say exactly what to send.
   const requestedAmount = Number(searchParams.get('amount')) || null;
   const requestedRepay = Number(searchParams.get('repay')) || null;
   // Proof of income is the loan form's last step: once what they sent here is read (in review or
   // approved — never "send a clearer one"), go straight back so the board sends the request by itself
   // (sendAfterDocs). Only for a send made on this visit, so opening the page later to check on it
   // doesn't bounce them away.
   const [sentThisVisit, setSentThisVisit] = useState(false);
   const loanPath = '/request-board?applyLoan=1';
   useEffect(() => {
      if (!fromVerify || !sentThisVisit || preview || questionTotal > 0) return;
      if (phase === 'checking' || phase === 'in_review' || phase === 'approved') navigate('/onboarding/verify', { replace: true });
   }, [fromVerify, navigate, phase, preview, questionTotal, sentThisVisit]);
   // From the loan form a send only opens the request when it's USEFUL (team-approved, or read by the AI with
   // a score at the threshold and no fake signs: get_income_doc_requirement). Once it's read, ask the server;
   // a weak one gets "send a clearer one" here (weakSend) instead of a loop through the form. Checked before
   // the AI's questions (the score is set when it's read and answers don't change it), so nobody answers
   // questions about a document that won't count. A read that failed on our side gets its own words.
   const [usefulCheck, setUsefulCheck] = useState<{
      id: string;
      weak: boolean;
      failed: boolean;
      waiting: boolean;
      canSend: boolean;
   } | null>(null);
   useEffect(() => {
      // Not only from the loan form: a paper our AI could not read yet must not say "Read and checked" anywhere.
      if (preview || phase !== 'in_review' || !docId) return;
      if (usefulCheck?.id === docId) return;
      let live = true;
      void fetchIncomeDocFacts().then(async (facts) => {
         const latest = facts.latest?.id === docId ? facts.latest : null;
         const canSend = fromLoan && latest?.waiting === true && (await canSendWhileWaiting(requestedAmount, facts));
         if (!live) return;
         setUsefulCheck({
            id: docId,
            weak: Boolean(latest && (latest.read || latest.failed) && !latest.useful),
            failed: Boolean(latest?.failed),
            waiting: Boolean(latest?.waiting),
            canSend
         });
      });
      return () => {
         live = false;
      };
   }, [docId, fromLoan, phase, preview, requestedAmount, usefulCheck?.id]);
   // From the loan form, the questions wait until the check is back.
   const usefulPending = fromLoan && !preview && phase === 'in_review' && usefulCheck?.id !== docId;
   const weakSend = fromLoan && phase === 'in_review' && (preview?.weak ?? (usefulCheck?.id === docId && usefulCheck.weak));
   const weakFailed = weakSend && usefulCheck?.failed === true;
   // Not read yet: it waits for the next batch, or our read failed. The server does not say which, and both are read by
   // themselves later (paperWait.ts). Nothing to send again.
   const waitingRead = phase === 'in_review' && (preview?.waiting ?? (usefulCheck?.id === docId && usefulCheck.waiting));
   const canSendNow = fromLoan && waitingRead && (preview?.canSend ?? usefulCheck?.canSend === true);
   // Their sign-up is not sent yet: a paper sent here is not the end of it. "You don't need to do anything" made people
   // stop there and wait for an answer nobody could give (2026-12-26).
   const [signupOpen, setSignupOpen] = useState(preview?.unfinished === true);
   useEffect(() => {
      if (preview || fromLoan || phase !== 'in_review') return;
      let live = true;
      void fetchMyNextStep().then((next) => {
         if (live) setSignupOpen(Boolean(next?.on && next.stage === 'interview_open'));
      });
      return () => {
         live = false;
      };
   }, [fromLoan, phase, preview]);
   useEffect(() => {
      if (!fromLoan || !sentThisVisit || preview) return;
      if (phase !== 'in_review' && phase !== 'approved') return;
      // The AI has questions: they answer first (and then go back with the button, so they also see the
      // Messenger step).
      if (questionTotal > 0) return;
      // In review: only once the server says it counts (a weak one stays here, see weakSend).
      if (phase === 'in_review' && !(usefulCheck?.id === docId && !usefulCheck.weak && !usefulCheck.waiting)) return;
      navigate(loanPath, { replace: true });
   }, [docId, fromLoan, navigate, phase, preview, questionTotal, sentThisVisit, usefulCheck]);
   const { steps } = useIncomeDocFacts(requestedAmount != null);
   const step = preview?.step ?? (requestedAmount != null ? stepFor(requestedAmount, steps) : null);
   const monthsNeeded = step?.months ?? 0;
   const earn = EARN_TYPES.find((e) => e.id === earnId) ?? null;
   const kinds = earn ? kindsFor(earn, monthsNeeded) : [];
   // Only one document fits: skip the choice.
   const kind = kinds.find((k) => k.id === kindId) ?? (kinds.length === 1 ? kinds[0] : null);
   const backFromKind = () => {
      setPicked([]);
      setKindId(null);
      if (kinds.length <= 1) setEarnId(null);
   };

   // Turned down → the closed card, whatever their last send says (a declined or in-review send would ask them for
   // more, or promise a reply). Asked again each time a status is shown: the read itself can be what closed it.
   const showStatus = useCallback(
      async (status: Status, closedCheck: Promise<ClosedAccount | null> = fetchClosedAccount()) => {
         const turnedDown = await closedCheck;
         if (turnedDown) {
            setClosed(turnedDown);
            setPhase('closed');
            return;
         }
         const direct = sendDirect && (!status || status.questions.length === 0) ? sendDirect : null;
         if (direct) {
            setEarnId(direct.earn);
            setKindId(direct.kind);
         }
         if (!status) return setPhase('pick');
         setReason(status.reason);
         setSentAt(Date.parse(status.sent_at));
         setFileCount(status.file_count);
         setDocId(status.id);
         setQuestions(status.questions);
         setQuestionTotal(status.questions.length);
         // Left checking / in review 3+ days with nothing for them to answer: the team never decided it, so
         // the income ask (incomeAsk) asks again. Coming from that ask (the loan form, or the dashboard card's
         // ?again=1), land on "send a document", not on "the team is reviewing". Anywhere else (registration
         // included) the status screen stays as it was.
         const stale =
            askAgain &&
            (status.stage === 'checking' || status.stage === 'in_review') &&
            status.questions.length === 0 &&
            isStaleIncomeReview(status.sent_at);
         setPhase(stale || direct ? 'pick' : status.stage);
      },
      [askAgain, sendDirect]
   );

   usePreloadFilms(READING_FILMS, phase === 'pick');

   // Where is their latest send? (Skipped in design previews.)
   useEffect(() => {
      if (preview) return;
      const closedCheck = fetchClosedAccount();
      void fetchIncomeDocStatus().then((status) => showStatus(status, closedCheck));
   }, [preview, showStatus]);

   // While the AI reads: tick "Reading" → "Checking" for the feel of progress, and move on to
   // "in review" as soon as the read is done (or after CHECKING_MAX_MS whatever happens).
   useEffect(() => {
      if (phase !== 'checking' || preview) return;
      const startedAt = Date.now();
      const stepTimer = window.setTimeout(() => setCheckingStep(2), 6000);
      const poll = window.setInterval(async () => {
         const status = await fetchIncomeDocStatus();
         if (status && status.stage !== 'checking') {
            setCheckingStep(3);
            // "In review" is also what a paper that still waits to be read says: only a read one is "ready".
            if (status.stage === 'in_review') void fetchIncomeDocFacts().then((facts) => waitEnded(!facts.latest?.waiting));
            else waitEnded(status.stage === 'approved');
            window.setTimeout(() => void showStatus(status), 900);
            window.clearInterval(poll);
         } else if (Date.now() - startedAt > CHECKING_MAX_MS) {
            window.clearInterval(poll);
            const turnedDown = await fetchClosedAccount();
            setClosed(turnedDown);
            setPhase(turnedDown ? 'closed' : 'in_review');
         }
      }, POLL_MS);
      return () => {
         window.clearTimeout(stepTimer);
         window.clearInterval(poll);
      };
   }, [phase, preview, showStatus]);

   const addFiles = (list: FileList | null) => {
      if (!list?.length) return;
      const next = Array.from(list)
         .slice(0, MAX_FILES - picked.length)
         .map((file, i) => ({
            key: `${Date.now()}-${i}`,
            file,
            preview: /^image\/(jpeg|png|webp)$/.test(file.type) ? URL.createObjectURL(file) : null,
            error: !ACCEPTED.has(file.type) ? 'Use a photo or PDF' : file.size > MAX_BYTES ? 'Max 10 MB' : null
         }));
      setPicked((prev) => [...prev, ...next]);
      // Check each photo on the spot, so a thumbnail is caught here and not a minute after sending.
      for (const item of next) {
         if (!item.preview || item.error) continue;
         const img = new Image();
         img.onload = () => {
            if (!tooSmallToRead(img.naturalWidth, img.naturalHeight)) return;
            setPicked((prev) => prev.map((x) => (x.key === item.key ? { ...x, warn: 'Too small to read' } : x)));
         };
         img.src = item.preview;
      }
      if (inputRef.current) inputRef.current.value = '';
   };

   const good = picked.filter((p) => !p.error);
   const emptySlots = Math.max(0, Math.min(MAX_FILES, slotCount(monthsNeeded)) - picked.length);
   const moreHint = moreNeededHint(
      monthsNeeded,
      good.map((p) => ({ isPdf: p.file.type === 'application/pdf' }))
   );
   const openPicker = () => picker.open(inputRef.current);

   // Photos blocked → they add it in Chrome / Safari on their send page (SendInBrowser). It becomes the same kind of
   // send as from here, so keep checking and move on once it lands.
   useEffect(() => {
      if (!picker.blocked || phase !== 'pick' || preview) return;
      const since = Date.now();
      const poll = window.setInterval(async () => {
         const status = await fetchIncomeDocStatus();
         if (status && Date.parse(status.sent_at) > since - 60_000) {
            window.clearInterval(poll);
            picker.setBlocked(false);
            setSentThisVisit(true);
            void showStatus(status);
         }
      }, 10_000);
      const stop = window.setTimeout(() => window.clearInterval(poll), 30 * 60_000);
      return () => {
         window.clearInterval(poll);
         window.clearTimeout(stop);
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- picker.setBlocked is stable
   }, [picker.blocked, phase, preview, showStatus]);
   const sendingNames = good.length ? good.map((p) => p.file.name) : (preview?.fileNames ?? []);

   const send = async () => {
      if (!good.length) return;
      setPhase('sending');
      setSentCount(0);
      setError(null);
      const result = await uploadIncomeDocuments(
         good.map((p) => p.file),
         {
            note: earn && kind ? sendNote(earn, kind, note) : note,
            amount: requestedAmount,
            repay: requestedRepay,
            onFileDone: () => setSentCount((n) => n + 1)
         }
      );
      if (!result.ok) {
         setError(
            result.error === 'signin'
               ? 'Please sign in again, then send.'
               : result.error === 'too_many'
                 ? 'You’ve sent a lot today. Try again tomorrow, or message us.'
                 : 'Couldn’t send. Check your connection and try again.'
         );
         setPhase('pick');
         return;
      }
      setSentAt(Date.now());
      setSentThisVisit(true);
      setFileCount(result.count);
      setPicked([]);
      setNote('');
      setNoteOpen(false);
      setCheckingStep(1);
      setPhase('checking');
   };

   const sendAnswer = async () => {
      const current = questions[0];
      const isPhoto = current?.kind === 'photo';
      if (!current || !docId || (isPhoto ? !answerPhoto : !answer.trim())) return;
      setAnswering(true);
      setAnswerError(null);
      const left = isPhoto
         ? await answerIncomeDocQuestionWithPhoto(docId, current.id, answerPhoto!)
         : await answerIncomeDocQuestion(docId, current.id, answer.trim());
      setAnswering(false);
      if (left === null) {
         setAnswerError('Couldn’t send. Check your connection and try again.');
         return;
      }
      setAnswer('');
      setAnswerPhoto(null);
      setQuestions((prev) => prev.slice(1));
      if (left === 0) setAnsweredAll(true);
   };

   const startOver = () => {
      setPicked([]);
      setEarnId(null);
      setKindId(null);
      setError(null);
      setPhase('pick');
   };

   // The locked PDF's password: tried on the file we hold. Opened → the read starts again; wrong → tries left.
   const tryPdfPassword = async () => {
      const typed = pdfPassword.trim();
      if (!typed || pdfBusy || !docId) return;
      setPdfBusy(true);
      setPdfFailed(false);
      const reply = await sendIncomeDocPassword(docId, typed);
      setPdfBusy(false);
      if ('opened' in reply && reply.opened) {
         setPdfPassword('');
         setPdfWrongLeft(null);
         setCheckingStep(1);
         setPhase('checking');
      } else if ('opened' in reply) {
         setPdfPassword('');
         setPdfWrongLeft(reply.left);
      } else if (reply.gone) {
         // Already opened or decided somewhere else: show where it is now.
         void fetchIncomeDocStatus().then((status) => showStatus(status));
      } else {
         setPdfFailed(true);
      }
   };
   // The password box shows while tries are left; after the last wrong one the card asks for screenshots.
   const askPdfPassword = phase === 'resend' && reason === 'password_protected' && pdfWrongLeft !== 0;
   // The card has words in English and Filipino; the other languages keep the page they had.
   const fault = phase === 'resend' && !otherLanguage(locale) ? documentFault(reason, ownLang) : null;

   const facebookButton = (
      <a
         className="flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] border-2 border-[#e2dcee] bg-white px-4 py-2 text-center text-[15px] font-bold text-[#6b55f7] dark:border-[#3a2d4f] dark:bg-transparent dark:text-[#b4a6ff]"
         href={facebookHref()}
         rel="noreferrer"
         target="_blank"
      >
         <MessageCircle aria-hidden="true" className="size-5" strokeWidth={2.2} />
         Message us on Facebook
      </a>
   );

   // Proof of income in review: they type DOCS to the Page, which opens Meta's 24 hours so the bot can
   // ask what's still open and the team can reach them there. Copied on tap; a real link (iOS opens
   // Messenger in place only from a tap on <a>).
   const docsButton = (
      <a
         className="flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] border-2 border-[#e2dcee] bg-white px-4 py-2 text-center text-[15px] font-bold text-[#6b55f7] dark:border-[#3a2d4f] dark:bg-transparent dark:text-[#b4a6ff]"
         href={facebookHref()}
         onClick={() => void navigator.clipboard?.writeText(DOCS_WORD).catch(() => undefined)}
         rel="noreferrer"
         target="_blank"
      >
         <MessageCircle aria-hidden="true" className="size-5" strokeWidth={2.2} />
         {`Send “${DOCS_WORD}” on Messenger`}
      </a>
   );
   const currentQuestion = questions[0] ?? null;
   const questionNumber = questionTotal - questions.length + 1;

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-5 pb-28">
            <header className="relative flex h-16 items-end justify-center pb-1">
               <Link
                  to="/dashboard"
                  className="absolute -bottom-1.5 -left-2.5 p-2.5 text-[#594d65] dark:text-[#d9cfe6]"
                  aria-label="Back to dashboard"
               >
                  <ChevronLeft className="h-6 w-6" strokeWidth={2} />
               </Link>
               <h1 className="text-[24px] font-semibold leading-[1.1] tracking-[-0.48px] text-[#594d65] dark:text-[#e6def2]">
                  {phase === 'closed' ? 'Your account' : 'Proof of income'}
               </h1>
            </header>

            {phase === 'loading' ? (
               <div className="mt-4 h-[220px] animate-pulse rounded-[16px] bg-[#ece9f1] dark:bg-dv2-card" aria-busy="true" />
            ) : null}

            {phase === 'closed' && closed ? <ClosedCard closed={closed} /> : null}

            {phase === 'pick' && !earn ? (
               <div className="flex flex-col gap-3 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero
                     image={CONNECT_HIPPOS.cashout}
                     title="How do you earn?"
                     subtitle={
                        requestedAmount && step
                           ? `A $${requestedAmount} loan needs proof of income. Pick one first.`
                           : 'Pick one. We’ll show you what to send.'
                     }
                  />
                  {EARN_TYPES.map((e) => (
                     <ChoiceRow key={e.id} emoji={e.emoji} title={e.label} onClick={() => setEarnId(e.id)} />
                  ))}
               </div>
            ) : null}

            {phase === 'pick' && earn && !kind ? (
               <div className="flex flex-col gap-3 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero
                     image={CONNECT_HIPPOS.cashout}
                     title="What can you send?"
                     subtitle="Send your pay paper and your money history."
                  />
                  {kinds.map((k, i) => (
                     <ChoiceRow
                        key={k.id}
                        badge={i === 0 ? 'Best pick' : undefined}
                        emoji={k.emoji}
                        title={k.title}
                        hint={k.hint}
                        job={k.job ? JOB_TAG[k.job](earn.id) : undefined}
                        onClick={() => setKindId(k.id)}
                     />
                  ))}
                  <GhostButton onClick={() => setEarnId(null)}>Back</GhostButton>
               </div>
            ) : null}

            {phase === 'pick' && earn && kind ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero image={CONNECT_HIPPOS.cashout} title={kind.title} subtitle={askFor(kind, monthsNeeded)} />
                  {kind.id === 'wallet_history' ? (
                     <div className="pgx">
                        <ListNotReceipt lang={ownLang} />
                     </div>
                  ) : null}
                  <DocExample spec={kind.example} mustShow={kind.mustShow} />
                  <OriginalsOnly />

                  <ul className="grid grid-cols-3 gap-2">
                     {picked.map((p) => (
                        <li
                           key={p.key}
                           className={`relative aspect-[3/4] overflow-hidden rounded-[12px] border-2 ${p.error ? 'border-[#f2b8b5] bg-[#fff4f3]' : p.warn ? 'border-[#e8b84a] bg-[#fff9e8]' : 'border-[#4aa256] bg-[#f6f5f9] dark:bg-[#1b1526]'}`}
                        >
                           {p.preview ? (
                              <img alt="" className="size-full object-cover" src={p.preview} />
                           ) : (
                              <span className="flex size-full flex-col items-center justify-center gap-1 px-1 text-center text-[11px] font-semibold text-[#7b6b8c]">
                                 <FileText aria-hidden="true" className="size-6" strokeWidth={2} />
                                 <span className="line-clamp-2 break-all">{p.file.name}</span>
                              </span>
                           )}
                           {p.error || p.warn ? (
                              <span
                                 className={`absolute inset-x-0 bottom-0 px-1 py-0.5 text-center text-[11px] font-bold ${p.error ? 'bg-[#c0392b] text-white' : 'bg-[#f5c542] text-[#5c3d00]'}`}
                              >
                                 {p.error ?? p.warn}
                              </span>
                           ) : (
                              <span className="absolute bottom-1 left-1 grid size-6 place-items-center rounded-full bg-[#4aa256] text-white">
                                 <Check aria-hidden="true" className="size-4" strokeWidth={3.5} />
                              </span>
                           )}
                           <button
                              aria-label={`${REMOVE[locale]} ${p.file.name}`}
                              className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-black/60 text-white"
                              onClick={() => setPicked((prev) => prev.filter((x) => x.key !== p.key))}
                              type="button"
                           >
                              <X aria-hidden="true" className="size-4" strokeWidth={3} />
                           </button>
                        </li>
                     ))}
                     {Array.from({ length: emptySlots }, (_, i) => (
                        <li key={`slot-${i}`}>
                           <button
                              aria-label="Add a photo or PDF"
                              className="grid aspect-[3/4] w-full place-items-center rounded-[12px] border-2 border-dashed border-[#c9bdf5] bg-[#faf7ff] text-[#6b55f7] active:scale-[0.98] dark:border-[#4a3d6b] dark:bg-transparent"
                              onClick={openPicker}
                              type="button"
                           >
                              <Plus aria-hidden="true" className="size-7" strokeWidth={2.5} />
                           </button>
                        </li>
                     ))}
                     {!emptySlots && picked.length < MAX_FILES ? (
                        <li>
                           <button
                              className="grid aspect-[3/4] w-full place-items-center rounded-[12px] border-2 border-dashed border-[#e2dcee] text-[13px] font-bold text-[#6b55f7] active:scale-[0.98] dark:border-[#3a2d4f]"
                              onClick={openPicker}
                              type="button"
                           >
                              Add more
                           </button>
                        </li>
                     ) : null}
                  </ul>
                  <input
                     ref={inputRef}
                     accept={ACCEPT}
                     className="sr-only"
                     multiple
                     onChange={(e) => addFiles(e.target.files)}
                     type="file"
                  />
                  <input
                     ref={cameraRef}
                     accept="image/*"
                     capture="environment"
                     className="sr-only"
                     onChange={(e) => {
                        picker.setBlocked(false);
                        addFiles(e.target.files);
                     }}
                     type="file"
                  />
                  {picker.blocked && !good.length ? (
                     <PickerHelp onCamera={() => cameraRef.current?.click()} place="documents" sendLink waiting />
                  ) : null}

                  {picked.some((p) => p.warn) ? (
                     <p className="text-[14px] font-semibold leading-[19px] text-[#8a5a00] dark:text-[#f5c542]">
                        One photo is too small to read. Send the full screenshot, not a preview.
                     </p>
                  ) : moreHint ? (
                     <p className="text-[14px] font-semibold leading-[19px] text-[#6b55f7] dark:text-[#b4a6ff]">{moreHint}</p>
                  ) : step?.autoApprove ? (
                     <p className="text-[14px] font-semibold leading-[19px] text-[#2f7a3a] dark:text-[#7ee2a0]">
                        ⚡ Clear photo = approved in about a minute.
                     </p>
                  ) : null}

                  {noteOpen ? (
                     <input
                        aria-label="Note for the team"
                        className="min-h-[48px] rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 text-[16px] font-normal text-[#3b2f4a] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                        maxLength={300}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="e.g. I get paid on the 15th and 30th"
                        value={note}
                     />
                  ) : null}
                  {error ? <p className="text-[14px] font-semibold text-[#c0392b]">{error}</p> : null}

                  {good.length ? (
                     <DropToSend
                        button={`Send ${good.length} ${good.length === 1 ? 'photo' : 'photos'}`}
                        count={good.length}
                        doing="Sending your papers…"
                        label={good.length === 1 ? 'Drag your paper into the folder' : 'Drag your papers into the folder'}
                        onGo={send}
                        onTry={(end) => posthog.capture('papers_drop', { at: 'documents', end, files: good.length })}
                     />
                  ) : (
                     <>
                        <GoldButton busy={picker.checking} onClick={openPicker}>
                           {picker.checking ? 'Opening your photos…' : 'Add photos'}
                        </GoldButton>
                        {picker.blocked ? null : (
                           <button
                              className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] text-center text-[14px] font-semibold text-[#6b55f7] underline dark:text-[#b4a6ff]"
                              onClick={() => picker.setBlocked(true)}
                              type="button"
                           >
                              Can’t open your photos?
                           </button>
                        )}
                     </>
                  )}
                  <p className="flex items-center justify-center gap-1.5 text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]">
                     <Lock aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
                     Only the Moodeng team sees it.
                  </p>
                  <div className="flex items-center justify-center gap-4 text-[14px] font-bold text-[#8a7c9c] dark:text-[#a99cbb]">
                     {noteOpen ? null : (
                        <button
                           className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] underline"
                           onClick={() => setNoteOpen(true)}
                           type="button"
                        >
                           Add a note
                        </button>
                     )}
                     <button
                        className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] underline"
                        onClick={backFromKind}
                        type="button"
                     >
                        Send something else
                     </button>
                  </div>
               </div>
            ) : null}

            {phase === 'sending' ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero title="Uploading…" subtitle="Keep this screen open for a moment." />
                  <HippoStory
                     caption={`Uploading ${Math.min(sentCount + 1, Math.max(1, sendingNames.length))} of ${Math.max(1, sendingNames.length)}…`}
                     kind="docsend"
                     tone="light"
                  />
                  <div className="h-3 w-full overflow-hidden rounded-full bg-[#ece6f6] dark:bg-[#2a2235]">
                     <div
                        className="h-full rounded-full bg-[#6b55f7] transition-[width] duration-300"
                        style={{ width: `${Math.max(8, (sentCount / Math.max(1, sendingNames.length)) * 100)}%` }}
                     />
                  </div>
                  <ul className="flex flex-col gap-3">
                     {sendingNames.map((name, i) => (
                        <StepRow key={`${name}-${i}`} label={name} state={i < sentCount ? 'done' : i === sentCount ? 'active' : 'todo'} />
                     ))}
                  </ul>
                  <p className="text-[14px] font-medium leading-[19px] text-[#594d65] dark:text-[#d9cfe8]">{WAIT_COPY.again[ownLang]}</p>
               </div>
            ) : null}

            {phase === 'checking' ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero
                     title="Checking your document"
                     subtitle={
                        fromLoan
                           ? 'About a minute. Then your loan request goes out by itself.'
                           : 'This takes about a minute. You can leave this page.'
                     }
                  />
                  <HippoStory done={checkingStep >= 3} kind="doc" tone="light" />
                  {/* The story right above already shows her reading. */}
                  <ReadingWait art={false} lang={ownLang} note={WAIT_COPY.again[ownLang]} since={sentAt} />
                  <ul className="flex flex-col gap-3 rounded-[16px] border-2 border-[#e2dcee] px-4 py-4 dark:border-[#3a2d4f]">
                     <StepRow state="done" label="Uploaded" />
                     <StepRow state={checkingStep >= 2 ? 'done' : 'active'} label="Reading your document" />
                     <StepRow state={checkingStep >= 3 ? 'done' : checkingStep === 2 ? 'active' : 'todo'} label="Checking the details" />
                     <StepRow state="todo" label="Team review" />
                  </ul>
               </div>
            ) : null}

            {/* Approved by itself (a small step) still asks the payslip questions: approval doesn't wait on them. */}
            {(phase === 'in_review' || phase === 'approved') && currentQuestion && !weakSend && !usefulPending ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero
                     image={phase === 'approved' ? CONNECT_HIPPOS.approved : CONNECT_HIPPOS.waiting}
                     title={
                        phase === 'approved'
                           ? 'You’re approved! ✅'
                           : questionTotal > 1
                             ? `${questionTotal} quick questions`
                             : '1 quick question'
                     }
                     subtitle={
                        phase === 'approved'
                           ? `${questionTotal > 1 ? `${questionTotal} quick questions` : '1 quick question'} about your document, for the team.`
                           : 'About your document. Your answer helps the team decide faster.'
                     }
                  />
                  <div className="flex flex-col gap-2 rounded-[16px] bg-[#f8f1ff] px-4 py-3 dark:bg-[#221a31]">
                     {questionTotal > 1 ? (
                        <span className="text-[13px] font-bold uppercase tracking-[0.4px] text-[#8a7c9c] dark:text-[#a99cbb]">
                           {`Question ${questionNumber} of ${questionTotal}`}
                        </span>
                     ) : null}
                     <p className="text-[17px] font-bold leading-[23px] text-[#3b2f4a] dark:text-[#f5f0ff]">{currentQuestion.q}</p>
                  </div>
                  {currentQuestion.kind === 'photo' ? (
                     <>
                        <input
                           accept={PHOTO_ACCEPT}
                           className="hidden"
                           onChange={(e) => {
                              setAnswerPhoto(e.target.files?.[0] ?? null);
                              e.target.value = '';
                           }}
                           ref={answerPhotoRef}
                           type="file"
                        />
                        <input
                           accept="image/*"
                           capture="environment"
                           className="hidden"
                           onChange={(e) => {
                              answerPicker.setBlocked(false);
                              setAnswerPhoto(e.target.files?.[0] ?? null);
                              e.target.value = '';
                           }}
                           ref={answerCameraRef}
                           type="file"
                        />
                        <button
                           className="flex min-h-[56px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#c9bce0] bg-white px-3 text-[16px] font-bold text-[#6b55f7] dark:border-[#4a3a63] dark:bg-[#1b1526] dark:text-[#b4a6ff]"
                           onClick={() => answerPicker.open(answerPhotoRef.current)}
                           type="button"
                        >
                           {answerPhoto ? (
                              <Check className="h-5 w-5" aria-hidden="true" />
                           ) : (
                              <Plus className="h-5 w-5" aria-hidden="true" />
                           )}
                           <span className="truncate">{answerPhoto ? answerPhoto.name : 'Add screenshot'}</span>
                        </button>
                        {answerPicker.blocked && !answerPhoto ? (
                           <PickerHelp onCamera={() => answerCameraRef.current?.click()} place="documents_answer" />
                        ) : null}
                     </>
                  ) : (
                     <textarea
                        aria-label="Your answer"
                        className="min-h-[96px] rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 py-2.5 text-[16px] leading-[22px] text-[#3b2f4a] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                        maxLength={500}
                        onChange={(e) => setAnswer(e.target.value)}
                        placeholder="Type your answer"
                        value={answer}
                     />
                  )}
                  {answerError ? <p className="text-[14px] font-semibold text-[#c0392b]">{answerError}</p> : null}
                  <GoldButton
                     busy={answering}
                     disabled={currentQuestion.kind === 'photo' ? !answerPhoto : !answer.trim()}
                     onClick={() => void sendAnswer()}
                  >
                     {currentQuestion.kind === 'photo' ? 'Send screenshot' : 'Send answer'}
                  </GoldButton>
                  {currentQuestion.kind === 'photo' ? null : (
                     <a
                        className="text-center text-[14px] font-semibold text-[#7b6b8c] underline dark:text-[#b9abcc]"
                        href={facebookHref()}
                        onClick={() => void navigator.clipboard?.writeText(DOCS_WORD).catch(() => undefined)}
                        rel="noreferrer"
                        target="_blank"
                     >
                        {`Or answer on Messenger: send “${DOCS_WORD}”`}
                     </a>
                  )}
                  {currentQuestion.kind === 'file' ? (
                     <button
                        className="text-center text-[14px] font-bold text-[#6b55f7] underline dark:text-[#b4a6ff]"
                        onClick={startOver}
                        type="button"
                     >
                        Add files instead
                     </button>
                  ) : null}
                  {/* Questions never hold them up: skipping leaves them open (here later, or on Messenger) and
                      the team just sees no answer yet. The two on every payslip are closed by it. */}
                  <button
                     className="text-center text-[14px] font-semibold text-[#7b6b8c] underline dark:text-[#b9abcc]"
                     onClick={() => {
                        // The two payslip questions: a skip is remembered, or every new payslip would ask them again.
                        const skipped = docId && !preview ? questions.filter((q) => SKIP_IS_AN_ANSWER.has(q.id)) : [];
                        void (async () => {
                           for (const q of skipped) await answerIncomeDocQuestion(docId!, q.id, SKIPPED_ANSWER).catch(() => null);
                        })();
                        setQuestions([]);
                        setAnswerError(null);
                     }}
                     type="button"
                  >
                     Skip for now
                  </button>
               </div>
            ) : null}

            {weakSend ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero
                     image={CONNECT_HIPPOS.missed}
                     title={weakFailed ? 'Sorry, please send it again' : 'Let’s try a clearer one'}
                     subtitle={
                        weakFailed
                           ? 'We couldn’t read your document — the problem was on our side.'
                           : 'We couldn’t confirm your income from this document for this loan.'
                     }
                  />
                  <div className="rounded-[16px] bg-[#f8f1ff] px-4 py-3 text-[15px] leading-[21px] text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]">
                     <b>What to send:</b>{' '}
                     {step
                        ? `${stepAsk(step).charAt(0).toUpperCase()}${stepAsk(step).slice(1)}, showing your name and the money you receive.`
                        : 'Your latest payslip, or your GCash, Maya or bank history showing your name and the money you receive.'}
                  </div>
                  <PrimaryButton onClick={startOver}>Send another document</PrimaryButton>
                  {facebookButton}
               </div>
            ) : null}

            {phase === 'in_review' && !currentQuestion && !weakSend && !usefulPending ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero
                     // Something is theirs to do next (finish the sign-up, send the loan request): she does not sit and wait.
                     film={signupOpen || (fromLoan && (!waitingRead || canSendNow)) ? undefined : <KeepFilm />}
                     image={CONNECT_HIPPOS.waiting}
                     title={waitingRead ? 'We got your paper 💜' : answeredAll ? 'Thanks for your answers!' : 'Thanks, we got it!'}
                     subtitle={
                        waitingRead
                           ? 'We read new papers a few times a day. We will message you when we have an answer. No need to send it again.'
                           : signupOpen
                             ? 'But your sign-up is not finished yet.'
                             : 'The team is reviewing your document.'
                     }
                  />
                  <ul className="flex flex-col gap-3 rounded-[16px] border-2 border-[#e2dcee] px-4 py-4 dark:border-[#3a2d4f]">
                     <StepRow state="done" label={sentAt ? timed.sent(fileCount, whenText(sentAt, Date.now(), timed)) : 'Uploaded'} />
                     <StepRow state={waitingRead ? 'active' : 'done'} label={waitingRead ? 'Waiting to be read' : 'Read and checked'} />
                     <StepRow state={waitingRead ? 'todo' : 'active'} label={signupOpen ? 'Finish your sign-up' : 'Team review'} />
                  </ul>
                  <div className="rounded-[16px] bg-[#f8f1ff] px-4 py-3 text-[15px] leading-[21px] text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]">
                     {signupOpen ? (
                        <>
                           <b>There are still steps left for you.</b> Our team can look at your papers when you finish them.
                        </>
                     ) : waitingRead ? (
                        <b>
                           {canSendNow
                              ? 'You can go back and send your request now.'
                              : fromLoan
                                ? 'You can finish your loan request after we read it.'
                                : 'You can close this page.'}
                        </b>
                     ) : fromLoan ? (
                        // Came from the loan form: the request is the next thing, not waiting on us.
                        <>
                           <b>Next: send your loan request.</b> The team can check your document while lenders see it.
                        </>
                     ) : sentAt && Date.now() > sentAt + REVIEW_HOURS * 3_600_000 ? (
                        <>
                           <b>This is taking longer than usual.</b> Sorry! Message us on Facebook and we’ll check it right away.
                        </>
                     ) : (
                        <>
                           {/* One whole string: split in pieces it can't be translated. */}
                           <b>
                              {sentAt
                                 ? timed.replyBy(whenText(sentAt + REVIEW_HOURS * 3_600_000, Date.now(), timed))
                                 : 'We’ll reply within 24 hours'}
                           </b>{' '}
                           on Messenger and here. You don’t need to do anything until then.
                        </>
                     )}
                  </div>
                  {fromLoan && (!waitingRead || canSendNow) ? (
                     <GoldButton onClick={() => navigate(loanPath)}>Send my loan request</GoldButton>
                  ) : null}
                  {signupOpen ? <GoldButton onClick={() => navigate('/screen')}>Finish my sign-up</GoldButton> : null}
                  {signupOpen ? null : (
                     <>
                        <p className="text-center text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
                           {`Send “${DOCS_WORD}” to us on Messenger so we can reach you there.`}
                        </p>
                        {docsButton}
                     </>
                  )}
                  {fromLoan && (!waitingRead || canSendNow) ? null : (
                     <GhostButton onClick={() => navigate(fromVerify ? '/onboarding/verify' : '/dashboard')}>
                        {fromVerify ? 'Back to my steps' : 'Back to dashboard'}
                     </GhostButton>
                  )}
               </div>
            ) : null}

            {phase === 'approved' && !currentQuestion ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero image={CONNECT_HIPPOS.approved} title="You’re approved! ✅" subtitle="Your proof of income is verified." />
                  <ul className="flex flex-col gap-3 rounded-[16px] border-2 border-[#4aa256] bg-[#eefbf2] px-4 py-4 dark:bg-[#123222]">
                     <StepRow state="done" label="Uploaded" />
                     <StepRow state="done" label="Read and checked" />
                     <StepRow state="done" label="Approved by the team" />
                  </ul>
                  <p className="text-[15px] leading-[21px] text-[#594d65] dark:text-[#d9cfe8]">
                     It helps your loan requests get funded. Repay on time to keep raising your limit.
                  </p>
                  {fromLoan ? (
                     <GoldButton onClick={() => navigate(loanPath)}>Send my loan request</GoldButton>
                  ) : (
                     <PrimaryButton onClick={() => navigate(fromVerify ? '/onboarding/verify' : '/dashboard')}>
                        {fromVerify ? 'Next step' : 'Go to dashboard'}
                     </PrimaryButton>
                  )}
               </div>
            ) : null}

            {askPdfPassword ? (
               <form
                  // Never recorded: the password is typed in plain sight (ph-no-capture: PostHog, data-clarity-mask: Clarity).
                  className="ph-no-capture flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card"
                  data-clarity-mask="true"
                  data-testid="pdf-password-card"
                  onSubmit={(e) => {
                     e.preventDefault();
                     void tryPdfPassword();
                  }}
               >
                  <ConnectHero image={CONNECT_HIPPOS.missed} title="Your PDF is locked 🔒" subtitle="Help us open it." />
                  <div className="rounded-[16px] bg-[#f8f1ff] px-4 py-3 text-[15px] leading-[21px] text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]">
                     <p>
                        <b>From GCash?</b> Type your GCash number.
                     </p>
                     <p className="mt-1">
                        <b>From a bank or your job?</b> Type the file’s password. It is often in the email that came with it.
                     </p>
                  </div>
                  <input
                     aria-label="GCash number or file password"
                     autoCapitalize="none"
                     autoComplete="off"
                     autoCorrect="off"
                     className="min-h-[54px] w-full rounded-[16px] border-2 border-[#e2dcee] bg-white px-4 text-[17px] text-[#3b2f4a] outline-none focus:border-[#6b55f7] dark:border-[#3a2d4f] dark:bg-[#1a1426] dark:text-[#f5f0ff]"
                     data-lpignore="true"
                     name="income-file-code"
                     onChange={(e) => setPdfPassword(e.target.value)}
                     placeholder="GCash number or file password"
                     spellCheck={false}
                     type="text"
                     value={pdfPassword}
                  />
                  {pdfWrongLeft != null ? (
                     <p className="text-[15px] font-semibold leading-[20px] text-[#c0392b] dark:text-[#f2a39b]" role="alert">
                        {`That didn’t open it. ${pdfWrongLeft} ${pdfWrongLeft === 1 ? 'try' : 'tries'} left.`}
                     </p>
                  ) : pdfFailed ? (
                     <p className="text-[15px] font-semibold leading-[20px] text-[#c0392b] dark:text-[#f2a39b]" role="alert">
                        We couldn’t check it. Please try again.
                     </p>
                  ) : (
                     <p className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">
                        Used once to open this file, never saved. Never your MPIN or login.
                     </p>
                  )}
                  <GoldButton busy={pdfBusy} disabled={!pdfPassword.trim()} type="submit">
                     Open my PDF
                  </GoldButton>
                  <GhostButton onClick={startOver}>Send screenshots instead</GhostButton>
               </form>
            ) : null}

            {/* The same card as on the loan form (@/lib/paperFaults). Garbled print: a person helps them on, no reason is given; a
                new paper can still be sent, and a person looks at it. */}
            {phase === 'resend' && !askPdfPassword && fault ? (
               <div
                  className="flex flex-col gap-3 rounded-[20px] bg-white px-4 py-4 dark:bg-dv2-card"
                  data-i18n-skip={ownLang === 'fil' ? true : undefined}
                  data-testid="documents-fault"
               >
                  <FaultCard fault={fault} skipTranslate={ownLang === 'fil'} />
                  {fault.action === 'message' ? (
                     <a
                        className="mb-1 flex min-h-[54px] items-center justify-center gap-2 rounded-[16px] bg-[#6b55f7] px-5 text-center text-[17px] font-bold tracking-[0.01em] text-white shadow-[0_4px_0_#4a35c9] transition duration-100 ease-out active:translate-y-[4px] active:shadow-none"
                        href={facebookHref()}
                        rel="noreferrer"
                        target="_blank"
                     >
                        <MessageCircle aria-hidden="true" className="size-5" strokeWidth={2.2} />
                        {FAULT_COPY[ownLang].message}
                     </a>
                  ) : (
                     <PrimaryButton className="mb-1" onClick={startOver}>
                        {FAULT_COPY[ownLang].again}
                     </PrimaryButton>
                  )}
                  {fault.action === 'message' ? (
                     <button className={faultLink} onClick={startOver} type="button">
                        {FAULT_COPY[ownLang].other}
                     </button>
                  ) : (
                     <a className={faultLink} href={facebookHref()} rel="noreferrer" target="_blank">
                        {FAULT_COPY[ownLang].message}
                     </a>
                  )}
               </div>
            ) : null}

            {phase === 'resend' && !askPdfPassword && !fault ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero
                     image={CONNECT_HIPPOS.missed}
                     title={reason === 'garbled_print' ? 'We can’t use this photo' : 'Let’s try that again'}
                     subtitle={
                        reason === 'garbled_print'
                           ? 'Message us and we’ll help you continue.'
                           : needsDifferentPaper(reason)
                             ? 'We need a different paper before the team can review it.'
                             : 'We need a clearer document before the team can review it.'
                     }
                  />
                  <div className="rounded-[16px] bg-[#f8f1ff] px-4 py-3 text-[15px] leading-[21px] text-[#594d65] dark:bg-[#221a31] dark:text-[#d9cfe8]">
                     <b>{reason === 'garbled_print' ? 'Why:' : 'What to send:'}</b> {RESEND_FIX[reason ?? ''] ?? RESEND_FIX.unreadable}
                  </div>
                  {/* Garbled print: a person helps them on; a new paper can still be sent, and a person looks at it. */}
                  {reason === 'garbled_print' ? null : <PrimaryButton onClick={startOver}>Send again</PrimaryButton>}
                  {facebookButton}
                  {reason === 'garbled_print' ? <GhostButton onClick={startOver}>Send another document</GhostButton> : null}
               </div>
            ) : null}

            {phase === 'declined' ? (
               <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
                  <ConnectHero image={CONNECT_HIPPOS.missed} title="We couldn’t approve it" subtitle="You can send a different document." />
                  {reason ? (
                     <div className="rounded-[16px] bg-[#fff4f3] px-4 py-3 text-[15px] leading-[21px] text-[#7a2b22] dark:bg-[#3a1a18] dark:text-[#f2c4bf]">
                        <b>Why:</b> {reason}
                     </div>
                  ) : null}
                  <PrimaryButton onClick={startOver}>Send a different document</PrimaryButton>
                  {facebookButton}
               </div>
            ) : null}

            {(phase === 'in_review' || phase === 'approved') && !currentQuestion && !weakSend ? (
               <button
                  className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] text-center text-[14px] font-semibold text-[#7b6b8c] underline"
                  onClick={startOver}
                  type="button"
               >
                  Send another document
               </button>
            ) : null}
         </div>
      </div>
   );
}

/** Dev only (/documents-preview?earn=rider&kind=gig_earnings&months=2): the pick cards without signing in. */
export function DocumentsPreview() {
   const [params] = useSearchParams();
   const months = Number(params.get('months')) || 0;
   const step: IncomeDocStep | undefined = params.has('months')
      ? { min: months > 0 ? 60 : 40, months, fresh: false, autoApprove: months === 0, maxShare: null, balance: false, liveCall: false }
      : undefined;
   // &phase=sending|checking|in_review|approved (with &back=loan for the loan form's last step) shows the later screens.
   const phaseParam = params.get('phase');
   // &phase=closed&closed=repaid|owing|applied|unknown (&later=1: closed only for now).
   const closed = phaseParam === 'closed' ? ((params.get('closed') as ClosedAccount['kind'] | null) ?? 'applied') : null;
   // &phase=weak&back=loan: the "doesn't show enough" card a weak send gets from the loan form.
   const weak = phaseParam === 'weak';
   // &phase=waiting: the paper waits to be read (&back=loan&cansend=1: the loan request may go out already).
   const waiting = phaseParam === 'waiting';
   const phase: DocumentsPhase = closed
      ? 'closed'
      : phaseParam === 'sending' ||
          phaseParam === 'checking' ||
          phaseParam === 'in_review' ||
          phaseParam === 'approved' ||
          phaseParam === 'resend'
        ? phaseParam
        : weak || waiting
          ? 'in_review'
          : 'pick';
   return (
      <DocumentsPage
         preview={{
            phase,
            // &phase=resend&reason=password_protected (&left=4 after a wrong try, &left=0 after the last one).
            ...(phase === 'resend' ? { reason: params.get('reason') ?? 'unreadable' } : {}),
            ...(params.has('left') ? { wrongLeft: Number(params.get('left')) } : {}),
            ...(weak ? { weak: true } : {}),
            ...(waiting ? { waiting: true, canSend: params.has('cansend') } : {}),
            // &phase=in_review&unfinished=1: sent a paper while the sign-up is still open.
            ...(params.has('unfinished') ? { unfinished: true } : {}),
            ...(closed
               ? { closed: { kind: closed, retryAt: params.has('later') ? new Date(Date.now() + 30 * 86_400_000).toISOString() : null } }
               : {}),
            earn: (params.get('earn') as EarnId | null) ?? undefined,
            kind: params.get('kind') ?? undefined,
            step,
            ...(phase !== 'pick' ? { sentAt: Date.now() - 60_000, fileCount: 1 } : {}),
            // &q=1: the AI's questions card (in_review). &q=payslip: the fixed payslip questions; &q=photo: just the screenshot one.
            ...(params.get('q') === 'payslip' || params.get('q') === 'photo'
               ? {
                    questions: [
                       ...(params.get('q') === 'payslip'
                          ? [
                               {
                                  id: 'p1',
                                  q: 'Did you edit or enhance this photo in any app, like Remini, before sending it to us?',
                                  kind: 'text' as const
                               }
                            ]
                          : []),
                       {
                          id: 'p2',
                          q: 'Where did you get this payslip? Please send a screenshot of that place, with the date showing: the email, the chat, or your company’s payslip page. One screenshot is enough for all your payslips.',
                          kind: 'photo' as const
                       }
                    ]
                 }
               : params.get('q')
                 ? {
                      questions: [
                         { id: 'q1', q: 'What was the Rp 2,100,000 you got on Nov 14 for?', kind: 'text' as const },
                         { id: 'q2', q: 'Can you add 2 more months of your SeaBank history?', kind: 'file' as const }
                      ]
                   }
                 : {})
         }}
      />
   );
}

// The same words as the loan form's "Says vs lands" card (@/lib/papersGuide): which job each document does.
const JOB_TAG: Record<'says' | 'lands', (earn: string) => string> = {
   says: (earn) => (earn === 'job' ? 'Says your pay' : 'Says what you earn'),
   lands: () => 'Shows it land'
};

function ChoiceRow({
   emoji,
   title,
   hint,
   badge,
   job,
   onClick
}: {
   emoji: string;
   title: string;
   hint?: string;
   badge?: string;
   /** "Says your pay" / "Shows it land". */
   job?: string;
   onClick: () => void;
}) {
   return (
      <button
         className="flex min-h-[60px] w-full items-center gap-3 rounded-[16px] border-2 border-b-4 border-[#e2dcee] bg-white px-4 py-2.5 text-left transition duration-100 ease-out active:translate-y-[2px] active:border-b-2 dark:border-[#3a2d4f] dark:bg-[#1b1526]"
         onClick={onClick}
         type="button"
      >
         <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-[#f3ecff] text-[22px] leading-none dark:bg-[#2a2140]"
         >
            {emoji}
         </span>
         <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
               <span className="text-[17px] font-bold leading-[22px] text-[#3b2f4a] dark:text-[#f5f0ff]">{title}</span>
               {badge ? (
                  <span className="rounded-full bg-[#fff1c7] px-2 py-0.5 text-[12px] font-bold leading-[16px] text-[#8a5a00]">{badge}</span>
               ) : null}
            </span>
            {hint ? <span className="text-[14px] leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]">{hint}</span> : null}
            {job ? (
               <span className="mt-1 self-start rounded-[8px] bg-[#f3ecff] px-[7px] py-0.5 text-[12px] font-bold leading-[16px] text-[#6b55f7] dark:bg-[#2a1740] dark:text-[#b4a6ff]">
                  {job}
               </span>
            ) : null}
         </span>
         <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-[#a49cb5]" strokeWidth={2.5} />
      </button>
   );
}

function StepRow({ state, label }: { state: 'done' | 'active' | 'todo'; label: string }) {
   return (
      <li className="flex items-center gap-3">
         {state === 'done' ? (
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#4aa256] text-white">
               <Check aria-hidden="true" className="size-4" strokeWidth={3} />
            </span>
         ) : state === 'active' ? (
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#f3ecff] text-[#6b55f7]">
               <Loader2 aria-hidden="true" className="size-4 animate-spin" strokeWidth={3} />
            </span>
         ) : (
            <span className="size-7 shrink-0 rounded-full border-2 border-[#e2dcee] dark:border-[#3a2d4f]" />
         )}
         <span
            className={`line-clamp-2 min-w-0 break-words text-[16px] leading-[21px] ${state === 'todo' ? 'text-[#a49cb5]' : 'font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]'}`}
         >
            {label}
         </span>
      </li>
   );
}

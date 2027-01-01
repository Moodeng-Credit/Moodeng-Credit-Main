import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';

import { Check, ChevronDown, Clock3, Loader2, MessageCircle, Plus, Upload } from 'lucide-react';
import posthog from 'posthog-js';
import { createPortal } from 'react-dom';

import PayAccountChange from '@/components/aboutYou/PayAccountChange';
import { OriginalsOnly } from '@/components/OriginalsOnly';
import { PaperQuestionBox } from '@/components/PaperQuestionBox';
import BothPapers from '@/components/papersGuide/BothPapers';
import FaultCard from '@/components/papersGuide/FaultCard';
import GuideSheet from '@/components/papersGuide/GuideSheet';
import GuideStrip from '@/components/papersGuide/GuideStrip';
import { PaperSorter } from '@/components/papersGuide/PaperSorter';
import PapersPill from '@/components/papersGuide/PapersPill';
import { TwoMonthsBar, TwoMonthsBody } from '@/components/papersGuide/TwoMonths';
import { cardLink, useFaultGuide } from '@/components/papersGuide/useFaultGuide';
import { SendInBrowser } from '@/components/SendInBrowser';
import SlideAcross from '@/components/slide/SlideAcross';
import { SLIDE_WORDS } from '@/components/slide/slideWords';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import ReadingWait from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import { NO_NOTE, type NoteState, usePaperNotes } from '@/hooks/usePaperNotes';
import { usePictureSorter } from '@/hooks/usePictureSorter';

import { ACCEPT, sendIncomeDocPassword, submitPaperBatches, uploadIncomeDocuments } from '@/app/documents/incomeDocUpload';
import { PickerHelp, usePickerWatch } from '@/app/screen/PickerHelp';
import { EXTERNAL_LINKS } from '@/config/externalLinks';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { CARD_STRINGS } from '@/app/screen/intake/interviewCards/strings';
import { useLostFile } from '@/lib/keptField';
import type { BillNameAnswer } from '@/lib/billName';
import { type CantEnd, cantEnd, endOf, toldUs } from '@/lib/cantGet';
import { SEND_ACCEPT } from '@/lib/evidence/cardSend';
import { chooseLimit, fetchLimitChoice, type LimitChoiceState, NO_LIMIT_CHOICE, sayOtherProof } from '@/lib/limitChoice';
import { otherLanguage } from '@/lib/otherLanguages';
import { HISTORY_MAX_FILES } from '@/lib/paperBatches';
import { FAULT_COPY, faultSend, heldMonth, heldMonthLine, paperFault } from '@/lib/paperFaults';
import { notesSettled } from '@/lib/paperNotesQueue';
import {
   answerPaperQuestion,
   fetchMyPapers,
   savePaidOften,
   sayBillName,
   sayCantGetPaper,
   sayNoElectricBill,
   sayPaidInCash,
   sendPaper,
   skipPaperQuestions
} from '@/lib/papersApi';
import {
   guideFor,
   type GuideKey,
   type GuideRow,
   guideSeen,
   guideWords,
   markGuideSeen,
   pairCardFor,
   sheetFor,
   sheetOnUpload,
   stripFor
} from '@/lib/papersGuide';
import { papersPill } from '@/lib/papersPill';
import {
   afterCantGet,
   asksPayScreenshot,
   cardReplyCode,
   keepDates,
   missingDaysLine,
   type MyPapers,
   NO_BILL_MIN,
   type Paper,
   PAPER_NOTE_MAX,
   type PaperCode,
   paperFixLine,
   paperHeldBack,
   type PaperId,
   paperMaySkip,
   paperOffersCash,
   paperOffersNone,
   paperRoute,
   PAPERS_COPY,
   papersCanSend,
   type PapersLanguage,
   papersPollMs,
   papersStillReading,
   paperTakesNote,
   paperTakesPlatformPay,
   paperTakesUpload,
   paperText,
   payAccountAsked,
   type PayslipPaid,
   sawFind
} from '@/lib/papersStep';
import { dropPaidPick, PAID_COPY, PAID_OFTEN, paidOften, paidPick, payslipsBefore, savePaidPick } from '@/lib/payslipsBefore';
import { paperSentAs, PDF_SHEET, pdfHint, readSentAs, saveSentAs, type SentAs, sentAs } from '@/lib/pdfFirst';
import { REQUEST_COPY } from '@/lib/requestStatusCopy';
import { BOTH_MONTHS, daysToSend, isTwoMonths, TWO_MONTHS_COPY } from '@/lib/twoMonths';
import { WAIT_COPY } from '@/lib/waiting/copy';
import { waitEnded } from '@/lib/waiting/waitGame';
import BillNameBox from '@/views/dashboard/components/BillNameBox';
import CantGetPaper from '@/views/dashboard/components/CantGetPaper';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

// The loan form's "Before you send" papers step (papers_rule, 2026-12-15): shown after the form is filled and
// before the request goes out, while some paper is not done. One row per paper: a tick, or one upload button;
// what they sent shows "Reading…" then a tick, or the one thing to fix. "Send request" stays off until every
// paper is done (or was sent and waits for the team). No skip; nothing typed counts. Logic: @/lib/papersStep.
// Photos don't open in Facebook's browser: that row offers Chrome / Safari (their send page, made for that paper) or the
// camera, and the list is looked at again by itself while they are away.
// Our AI's questions about a paper they sent show under it, one at a time, and are answered before the request goes out.
// Next to a paper they sent they can write a note for the team ("My pay was late this month"). It is optional, never
// holds the request back and never makes a paper done; one still open when they leave is saved on the way
// (usePaperNotes.ts).
// One paper is open at a time (George, 2026-12-24: the screen was 1.7 phones long): the first that needs something, then the
// next by itself once that one is sent. The others are one line, with what to fix; a tap opens them.
// A paper that needs a fix opens as a card (2026-12-30): a picture, what we saw, the one thing to send, one button. Words:
// @/lib/paperFaults. Its link swaps the card for the guide to that paper, in place, open at the step that fixes it
// (@/lib/papersHowTo).
// Before the first payslip goes, the same card says which ones we need, or asks how often they are paid (@/lib/payslipsBefore).
// "What to send" (2026-12-20): under the hero, "Says vs lands" in words (payslip says the pay, history shows it
// land); under the history / payslips hints a ✓ / ✗ picture strip; the first upload tap per paper (and every
// "Send a new one" after a fix) opens one example sheet whose only button opens the picker. @/lib/papersGuide.

const track = (event: string, props: Record<string, unknown> = {}) => {
   try {
      posthog.capture(event, { place: 'loan_request', ...props });
   } catch {
      // Analytics unavailable: the step still works.
   }
};

const messengerHref = () =>
   typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
      ? EXTERNAL_LINKS.support.messengerLoginCodeAndroid
      : EXTERNAL_LINKS.support.messengerDocuments;

/** tries = how many passwords did not open their PDF: the locked card says it itself. */
type RowNote = { kind: 'error'; text: string; tries?: number } | { kind: 'fix'; code: PaperCode };

/** The list is asked again after "I can't get this": what is true then is on the screen at once, or after this long as it was. */
const END_WAIT_MS = 4_000;

/** The server takes this many passwords for one file (income_documents.password_tries). */
const PDF_TRIES = 5;

export default function PapersStep({
   language,
   reason,
   amount,
   repay,
   initial,
   onSend,
   onBack,
   onKeepChecking,
   verifyNext = false,
   sendsNow = false,
   preview = false,
   previewChoice,
   pillSlot,
   previewSentAs,
   person
}: {
   language: PapersLanguage;
   reason: string;
   amount: number | null;
   repay: number | null;
   /** my_papers as the form found it (on). */
   initial: Extract<MyPapers, { on: true }>;
   /** Every paper done (or waiting for the team): send the request. */
   onSend: () => void;
   /** Back to the filled-in form (to change the amount or the reason). */
   onBack?: () => void;
   /** Close while we read: the "Your request" card on the board takes over (only while that card is on). */
   onKeepChecking?: () => void;
   /** Not ID-checked yet, and that is the next thing: the button says so. */
   verifyNext?: boolean;
   /** The request really goes out from here: the button is a slide. */
   sendsNow?: boolean;
   /** Dev preview: no calls. */
   preview?: boolean;
   previewChoice?: LimitChoiceState;
   /** Dev preview: how the history was sent (else what this phone kept). */
   previewSentAs?: SentAs;
   /** The empty place in the form's top bar where the progress pill goes. */
   pillSlot?: HTMLElement | null;
   /** Their id: the app they pick in a guide is kept for them on this phone. */
   person?: string;
}) {
   const copy = PAPERS_COPY[language] ?? PAPERS_COPY.en;
   const slideWords = SLIDE_WORDS[language === 'fil' ? 'fil' : 'en'];
   const [papers, setPapers] = useState<Extract<MyPapers, { on: true }>>(initial);
   const [busy, setBusy] = useState<Partial<Record<PaperId, boolean>>>({});
   /** Another pay account is being saved: the list may change, so the request waits. */
   const [hold, setHold] = useState(false);
   const [notes, setNotes] = useState<Partial<Record<PaperId, RowNote>>>({});
   /** "Sending 3 of 14…": two months of screenshots take a while on a phone. */
   const [sent, setSent] = useState<Partial<Record<PaperId, { n: number; total: number }>>>({});
   const [passwords, setPasswords] = useState<Partial<Record<PaperId, string>>>({});
   const written = usePaperNotes(preview, (id, removed) => track('papers_step_note', { paper: id, removed }));
   const readingSinceRef = useRef<number | null>(null);
   const aliveRef = useRef(true);
   // papers_guide_shown once per guide per showing (the list is asked again every few seconds while reading).
   const guidesShown = useRef(new Set<string>());
   const guideShown = useCallback((guide: GuideKey | 'pair') => {
      if (guidesShown.current.has(guide)) return;
      guidesShown.current.add(guide);
      track('papers_guide_shown', { surface: 'loan_form', guide });
   }, []);

   useEffect(() => {
      aliveRef.current = true;
      track('papers_step_shown', { papers: initial.papers.filter((p) => p.state !== 'done').map((p) => p.id) });
      return () => {
         aliveRef.current = false;
      };
      // Once per showing.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   useEffect(() => {
      setPapers(initial);
   }, [initial]);

   /** Papers that were still asked when the whole list was called off (they keep their limit, a pass): not needed, never "We have this". */
   const [notNeeded, setNotNeeded] = useState<PaperId[]>([]);
   const callOff = useCallback(() => {
      setPapers((prev) => {
         const open = prev.papers.filter((p) => p.state !== 'done').map((p) => p.id);
         if (open.length) setNotNeeded((had) => [...new Set([...had, ...open])]);
         return { ...prev, papers: prev.papers.map((p) => ({ ...p, state: 'done' as const, ask: undefined, checking: false })) };
      });
   }, []);

   /** The fresh list, or null when it could not be read. */
   const refresh = useCallback(async (): Promise<MyPapers | null> => {
      if (preview) return null;
      const next = await fetchMyPapers(reason, amount);
      if (!aliveRef.current) return next;
      // Turned off, or a pass, meanwhile: nothing left to ask here.
      if (next && !next.on) {
         callOff();
         return next;
      }
      if (next) {
         setPapers(next);
         setNotNeeded([]);
      }
      return next;
   }, [preview, reason, amount, callOff]);

   /** Where a way out left them. null = the list could not be read just after. */
   const tellEnd = (way: 'cant_get' | 'no_bill' | 'paid_cash' | 'other' | 'keep_limit', paper: PaperId | null, end: CantEnd | null) =>
      track('papers_step_cant_get_end', { way, paper, end: end ?? 'not_known' });

   // The reason changed (to or from a bill): the list changes with it.
   useEffect(() => {
      void refresh();
   }, [refresh]);

   // A paper is being sent from Chrome / Safari: look when they come back, and every few seconds here.
   const [away, setAway] = useState(false);
   useEffect(() => {
      if (!away || preview) return;
      const look = () => document.visibilityState === 'visible' && void refresh();
      const timer = window.setInterval(look, 6000);
      document.addEventListener('visibilitychange', look);
      return () => {
         window.clearInterval(timer);
         document.removeEventListener('visibilitychange', look);
      };
   }, [away, preview, refresh]);

   // Gentle polling while something is being read; stops when the step closes.
   const reading = papersStillReading(papers) || Object.values(busy).some(Boolean);
   useEffect(() => {
      if (preview || !reading) {
         readingSinceRef.current = null;
         return;
      }
      readingSinceRef.current ??= Date.now();
      const timer = window.setTimeout(() => void refresh(), papersPollMs(Date.now() - readingSinceRef.current));
      return () => window.clearTimeout(timer);
   }, [preview, reading, papers, refresh]);

   const pick = async (paper: Paper, event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      // A history is many pictures: they are sorted first, and the calendar shows the days still open. Not when we only asked for
      // "one more" of a paper we have: that goes straight in.
      if (paper.id === 'papers_history' && paperTakesUpload(paper, papers.park)) addPictures(files, 'row');
      else await sendFiles(paper, files);
   };

   // All their pictures at once: they go up and are sorted while more are added; one tap sends every pile to its paper.
   const sorter = usePictureSorter({ papers: papers.papers, park: papers.park, preview });
   const lostPile = useLostFile(preview ? null : 'loan:pile', sorter.pictures.length > 0).lost;
   const addPictures = (files: readonly File[], from: 'all' | 'row') => {
      const added = sorter.add(files);
      track('papers_sort_add', { from, picked: files.length, added, total: sorter.pictures.length + added });
   };
   const [sendingAll, setSendingAll] = useState(false);
   const [sortError, setSortError] = useState<string | null>(null);
   const sendAll = async () => {
      if (sendingAll) return;
      setSortError(null);
      if (preview) {
         const ids = Object.keys(sorter.sorted.piles);
         sorter.drop('all');
         setPapers((prev) => ({
            ...prev,
            papers: prev.papers.map((p) => (ids.includes(p.id) ? { ...p, state: 'reading' as const, code: null } : p))
         }));
         return;
      }
      setSendingAll(true);
      const { piles, doubles, other } = sorter.sorted;
      track('papers_sort_send', {
         pictures: sorter.looked,
         doubles: doubles.length,
         other: other.length,
         piles: Object.fromEntries(Object.entries(piles).map(([id, pile]) => [id, pile.length]))
      });
      let error: string | null = null;
      for (const paper of papers.papers) {
         const pile = piles[paper.id];
         if (!pile?.length || paperRoute(paper.id).kind !== 'document') continue;
         const files = pile.flatMap(({ look }) => (look ? [{ path: look.path, name: look.name, mime: look.mime, size: look.size }] : []));
         const result = await submitPaperBatches(paper.id, files, { amount, repay }, (from, n) =>
            sorter.done(pile.slice(from, from + n).map((p) => p.id))
         );
         if (!result.ok) {
            error = result.error === 'too_many' ? copy.tooMany : copy.sendFailed;
            break;
         }
         if (paper.id === 'papers_history')
            saveSentAs(person, result.id, files.some((f) => f.mime === 'application/pdf') ? 'pdf' : 'photos');
         setNotes((n) => ({ ...n, [paper.id]: undefined }));
      }
      // What we left out does not stay with us.
      if (!error) sorter.drop([...doubles, ...other]);
      await refresh();
      if (!aliveRef.current) return;
      setSortError(error);
      setSendingAll(false);
   };
   // A bill or a GScore is read by itself, at once: it goes to its own row as soon as everything is sorted.
   const { sorted: sortedNow, busy: sortBusy, drop: dropPictures } = sorter;
   useEffect(() => {
      if (sortBusy || preview) return;
      for (const paper of papers.papers) {
         const pile = sortedNow.piles[paper.id];
         if (!pile?.length || paperRoute(paper.id).kind !== 'card') continue;
         const files = pile.flatMap((p) => p.file ?? []);
         dropPictures(pile);
         if (files.length) void sendFiles(paper, files.slice(0, 3));
      }
      // sendFiles is new on every render; the piles say when there is something to do.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [sortBusy, sortedNow, papers, preview, dropPictures]);

   // One send at a time per paper, from the tap itself (a second one that slips in does nothing).
   const sendingNow = useRef(new Set<PaperId>());
   const sendFiles = async (paper: Paper, files: File[]) => {
      if (!files.length || sendingNow.current.has(paper.id)) return;
      if (preview) {
         // The dev preview: as if it is being read.
         setNotes((n) => ({ ...n, [paper.id]: undefined }));
         setPapers((prev) => ({
            ...prev,
            papers: prev.papers.map((p) => (p.id === paper.id ? { ...p, state: 'reading' as const, code: null } : p))
         }));
         return;
      }
      sendingNow.current.add(paper.id);
      setBusy((b) => ({ ...b, [paper.id]: true }));
      setNotes((n) => ({ ...n, [paper.id]: undefined }));
      track('papers_step_send', { paper: paper.id, files: files.length });
      setSent((s) => ({ ...s, [paper.id]: { n: 0, total: files.length } }));
      const result = await sendPaper(paper.id, files, {
         amount,
         repay,
         medical: paper.kind === 'medical',
         onFileDone: () => aliveRef.current && setSent((s) => ({ ...s, [paper.id]: { n: (s[paper.id]?.n ?? 0) + 1, total: files.length } }))
      });
      if (!aliveRef.current) return;
      setSent((s) => ({ ...s, [paper.id]: undefined }));
      if (paper.id === 'papers_history' && result.ok && 'id' in result) saveSentAs(person, result.id ?? null, sentAs(files));
      if (!result.ok) {
         const text =
            result.error === 'too_many' || result.error === 'limit'
               ? copy.tooMany
               : result.error === 'too_many_files'
                 ? copy.tooManyFiles
                 : result.error === 'too_big'
                   ? copy.tooBig
                   : copy.sendFailed;
         setNotes((n) => ({ ...n, [paper.id]: { kind: 'error', text } }));
      } else if ('card' in result) {
         const code = result.card.readable ? null : cardReplyCode(result.card.reason);
         if (code) setNotes((n) => ({ ...n, [paper.id]: { kind: 'fix', code } }));
      }
      await refresh();
      sendingNow.current.delete(paper.id);
      if (aliveRef.current) setBusy((b) => ({ ...b, [paper.id]: false }));
   };

   const openPdf = async (paper: Paper) => {
      const password = passwords[paper.id]?.trim();
      if (!password || !paper.doc || preview || busy[paper.id]) return;
      setBusy((b) => ({ ...b, [paper.id]: true }));
      const reply = await sendIncomeDocPassword(paper.doc, password);
      if (!aliveRef.current) return;
      setPasswords((p) => ({ ...p, [paper.id]: '' }));
      if ('opened' in reply && !reply.opened)
         setNotes((n) => ({ ...n, [paper.id]: { kind: 'error', text: copy.wrongPassword(reply.left), tries: PDF_TRIES - reply.left } }));
      else if ('failed' in reply) setNotes((n) => ({ ...n, [paper.id]: { kind: 'error', text: copy.sendFailed } }));
      else setNotes((n) => ({ ...n, [paper.id]: undefined }));
      await refresh();
      if (aliveRef.current) setBusy((b) => ({ ...b, [paper.id]: false }));
   };

   // "I'm paid in cash" (where the pay arrives only): the server saves it and that row waits for the team.
   const paidCash = async (paper: Paper) => {
      track('papers_step_paid_cash');
      if (preview) {
         setPapers((prev) => ({
            ...prev,
            papers: prev.papers.map((p) => (p.id === paper.id ? { ...p, state: 'waiting_team' as const, cash: 'said' as const } : p))
         }));
         return;
      }
      setBusy((b) => ({ ...b, [paper.id]: true }));
      setNotes((n) => ({ ...n, [paper.id]: undefined }));
      const ok = await sayPaidInCash();
      if (!aliveRef.current) return;
      if (!ok) setNotes((n) => ({ ...n, [paper.id]: { kind: 'error', text: copy.sendFailed } }));
      const next = await refresh();
      if (ok) tellEnd('paid_cash', paper.id, endOf(next, paper.id));
      if (aliveRef.current) setBusy((b) => ({ ...b, [paper.id]: false }));
   };

   // "I don't have one" (the electric bill only): how they pay for it is saved and that row waits for the team.
   const noBill = async (paper: Paper, how: string): Promise<boolean> => {
      track('papers_step_no_bill');
      // This answer takes the place of their note on the bill, so the note goes with it, saved or not.
      await notesSettled();
      const older = written.current(paper.id);
      const text = older && older !== how ? `${how.slice(0, Math.max(PAPER_NOTE_MAX - 3 - older.length, 20))} · ${older}` : how;
      const ok = preview || (await sayNoElectricBill(text));
      if (!aliveRef.current) return ok;
      if (!ok) return false;
      written.said(paper.id, text);
      setNotes((n) => ({ ...n, [paper.id]: undefined }));
      setPapers((prev) => ({
         ...prev,
         papers: prev.papers.map((p) =>
            p.id === paper.id ? { ...p, state: 'waiting_team' as const, code: null, none: 'said' as const } : p
         )
      }));
      tellEnd('no_bill', paper.id, 'goes_out');
      void refresh();
      return true;
   };

   // "I can't get this": saved for the team, and shown under the paper as their note. The paper stays asked. The electric
   // bill goes the way of its own "I don't have one", which lets the request go to the team.
   const cantGet = async (paper: Paper, why: string): Promise<boolean> => {
      if (paperOffersNone(paper)) return noBill(paper, why);
      // A note they just wrote on this paper lands first, so it stays in what the team reads. One that could not be saved is
      // tried once more; still not saved = nothing is said for them, and the box shows "That didn't send".
      if (!(await written.settle(paper.id))) return false;
      const note = preview ? `Can't get this: ${why}` : await sayCantGetPaper(paper.id, why);
      track('papers_step_cant_get_said', { paper: paper.id, ok: note !== null });
      if (note !== null && aliveRef.current) written.said(paper.id, note);
      // A row that asks for more payments then waits for a person (20261231070000): show it at once.
      if (note === null) return false;
      if (preview) {
         // As the server does it: earnings that are too short wait for a person then.
         if (paper.code === 'short_earnings')
            setPapers((prev) => ({
               ...prev,
               papers: prev.papers.map((p) => (p.id === paper.id ? { ...p, state: 'waiting_team' as const, code: null } : p))
            }));
         return true;
      }
      // The box says what is true now, so the list comes first; a slow one is not waited for.
      const fresh = refresh();
      void fresh.then((next) => tellEnd('cant_get', paper.id, endOf(next, paper.id)));
      await Promise.race([fresh, new Promise((done) => window.setTimeout(done, END_WAIT_MS))]);
      return true;
   };

   // Good repeat borrowers: something else for a paper they can't get, or the limit they have without papers.
   const [choice, setChoice] = useState<LimitChoiceState>(previewChoice ?? NO_LIMIT_CHOICE);
   useEffect(() => {
      if (preview) return;
      void fetchLimitChoice().then((next) => {
         if (aliveRef.current) setChoice(next);
      });
   }, [preview]);
   const sendOther = async (paper: Paper, files: File[], what: string): Promise<boolean> => {
      let ok = preview;
      if (!preview) {
         // Sent as a paper of its own: only say_other_proof ties it to this one, so it is never read as the wrong payslip.
         const result = await uploadIncomeDocuments(files, { note: `Instead of ${paper.label}: ${what}`, amount, repay });
         ok = result.ok && result.id !== null && (await sayOtherProof(paper.id, result.id, what));
      }
      track('papers_step_other_sent', { paper: paper.id, ok });
      if (ok) tellEnd('other', paper.id, papers.park ? 'goes_out' : 'still_needed');
      if (!ok || !aliveRef.current) return ok;
      setPapers((prev) => ({
         ...prev,
         papers: prev.papers.map((p) => (p.id === paper.id ? { ...p, state: 'waiting_team' as const, code: null } : p))
      }));
      void refresh();
      return true;
   };
   const [kept, setKept] = useState(false);
   const keepLimit = async (): Promise<boolean> => {
      const ok = preview || (await chooseLimit('keep'));
      track('papers_step_keep_limit', { ok });
      // No papers needed any more: the list ticks itself off and the request can go.
      if (ok && preview) callOff();
      if (ok) {
         setKept(true);
         const next = await refresh();
         tellEnd('keep_limit', null, next && !next.on ? 'goes_out' : next ? 'still_needed' : null);
      }
      return ok;
   };

   // Who the name on a bill is to them: saved, shown as one line, and the request can go.
   const billName = async (paper: Paper, said: BillNameAnswer): Promise<boolean> => {
      if (!paper.whose) return false;
      const ok = preview || (await sayBillName(paper.whose.key, said));
      track('papers_step_bill_name', { paper: paper.id, who: said.who, ok });
      if (!ok || !aliveRef.current) return ok;
      setPapers((prev) => ({
         ...prev,
         papers: prev.papers.map((p) =>
            p.id === paper.id && p.whose
               ? { ...p, whose: { ...p.whose, who: said.who, name: said.name ?? p.whose.name, words: said.words ?? null } }
               : p
         )
      }));
      void refresh();
      return true;
   };

   // Saved, then taken off the list at once: the next question (or the send button) shows before the server is asked again.
   const answer = async (paper: Paper, questionId: string, said: string | File): Promise<boolean> => {
      if (!paper.ask) return false;
      const ok = preview || (await answerPaperQuestion(paper.ask.doc, questionId, said));
      track('papers_step_answer', { paper: paper.id, photo: typeof said !== 'string', ok });
      if (!ok || !aliveRef.current) return ok;
      setPapers((prev) => ({
         ...prev,
         papers: prev.papers.map((p) => {
            if (p.id !== paper.id || p.ask?.doc !== paper.ask?.doc || !p.ask) return p;
            const open = p.ask.open.filter((q) => q.id !== questionId);
            return { ...p, ask: open.length ? { ...p.ask, open } : undefined };
         })
      }));
      void refresh();
      return true;
   };

   // The open paper stays open until it is sent, also when an earlier one comes back with something to fix.
   const [open, setOpen] = useState<PaperId | null>(null);
   const asks = papers.papers.filter((p) => busy[p.id] !== true && paperTakesUpload(p, papers.park)).map((p) => p.id);
   const active = open && asks.includes(open) ? open : (asks[0] ?? null);
   useEffect(() => setOpen(active), [active]);
   // One drop for everything: when a history is asked, or more than one paper.
   const sorts = asks.length > 1 || asks.some((id) => id === 'papers_history' || id === 'papers_pay_lands');
   const cantAsks = papers.papers.filter((p) => asks.includes(p.id));
   /** "I can't get this" was just answered: its box stays, also when nothing is asked any more. */
   const [cantDone, setCantDone] = useState(false);
   /** "How to get it" in that box: the guide opens in the paper's own row. */
   const [guideFrom, setGuideFrom] = useState<PaperId | null>(null);

   // Nothing left for them to send now, and something is on its way: the wait, once for the whole list.
   const onItsWay = Object.values(sent).find((s) => s && s.n < s.total) ?? null;
   const readRef = useRef(reading);
   useEffect(() => {
      if (readRef.current && !reading) waitEnded(papersCanSend(papers));
      readRef.current = reading;
   }, [reading, papers]);
   const onlyWaiting = reading && !asks.length;
   usePreloadFilms(READING_FILMS, !Object.values(busy).some(Boolean));
   const waitBox = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (onlyWaiting) waitBox.current?.scrollIntoView?.({ block: 'nearest' });
   }, [onlyWaiting]);

   const canSend = papersCanSend(papers) && !hold && !sorter.pictures.length && !Object.values(busy).some(Boolean);
   const send = () => {
      if (!canSend) return;
      track('papers_step_sent', { waiting: papers.papers.some((p) => p.state === 'waiting_team') });
      // The questions they may leave: sent past = skipped, so the answers they did give go to the team now, and the next payslip does
      // not ask again. Never waited for.
      const left = preview ? [] : paperMaySkip(papers.papers);
      if (left.length) void skipPaperQuestions(left);
      onSend();
   };
   const pair = pairCardFor(papers.papers);
   const hasPair = pair !== null;
   // The progress pill in the form's top bar.
   const locale = useOptionalLocalization()?.locale;
   const step = useRef<HTMLDivElement>(null);
   const pill = papersPill(papers.papers, {
      lang: language,
      locale,
      park: papers.park,
      sending: new Set((Object.keys(busy) as PaperId[]).filter((id) => busy[id])),
      told: new Set([...notNeeded, ...papers.papers.filter((p) => toldUs(p, (written.words[p.id] ?? NO_NOTE).saved)).map((p) => p.id)])
   });
   const jump = () => {
      if (!pill) return;
      const { jump: goal } = pill;
      track('papers_pill_tap', { to: goal.to === 'send' ? 'send' : goal.id });
      if (goal.to === 'paper' && asks.includes(goal.id)) setOpen(goal.id);
      const still = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // After the row has opened: the one above it closes and everything moves up.
      window.setTimeout(() => {
         const at = step.current?.querySelector(`[data-testid="${goal.to === 'send' ? 'papers-send' : `paper-${goal.id}`}"]`);
         at?.scrollIntoView?.({ block: goal.to === 'send' ? 'end' : 'start', behavior: still ? 'auto' : 'smooth' });
      }, 0);
   };
   useEffect(() => {
      if (hasPair) guideShown('pair');
   }, [hasPair, guideShown]);

   return (
      <div
         className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-5 py-4 text-md-b2 text-md-heading"
         data-testid="papers-step"
         ref={step}
      >
         {pill && pillSlot
            ? createPortal(
                 <PapersPill onTap={jump} pill={pill} skipTranslate={language === 'fil' || Boolean(otherLanguage(locale))} />,
                 pillSlot
              )
            : null}
         {sorts || sorter.pictures.length ? (
            <PaperSorter
               error={sortError}
               language={language}
               onAdd={(files) => addPictures(files, 'all')}
               onAway={() => setAway(true)}
               onSend={() => void sendAll()}
               papers={papers.papers}
               // A fix card, or "which payslips", is open below: one full button on the page.
               quiet={papers.papers.some((p) => p.state === 'not_enough' || p.window) || active === 'papers_payslips'}
               sending={sendingAll}
               sorter={sorter}
            />
         ) : (
            <ConnectHero image={CONNECT_HIPPOS.cashout} small title={keepDates(copy.title)} subtitle={keepDates(copy.subtitle)} />
         )}
         {lostPile && !sorter.pictures.length ? (
            <p
               className="text-center text-[15px] font-semibold leading-[20px] text-[#8a5a00] dark:text-[#f5c542]"
               data-i18n-skip=""
               data-testid="lost-pages"
               role="status"
            >
               {CARD_STRINGS.lostPages[language === 'fil' ? 'fil' : 'en']}
            </p>
         ) : null}
         {sorter.pictures.length ? null : <OriginalsOnly lang={language === 'fil' ? 'fil' : 'en'} slim />}
         {pair && !sorter.pictures.length ? <BothPapers language={language} pair={pair} /> : null}
         {/* While pictures are being sorted the sorter shows the papers; the rows keep what was typed in them. */}
         <ul className={sorter.pictures.length ? 'hidden' : 'flex flex-col gap-2'}>
            {papers.papers.map((paper) => (
               <PaperRow
                  key={paper.id}
                  paper={paper}
                  closed={paper.id !== active}
                  onOpen={() => {
                     track('papers_step_open', { paper: paper.id });
                     setOpen(paper.id);
                  }}
                  language={language}
                  busy={busy[paper.id] === true}
                  sent={sent[paper.id]}
                  sayNoResend={!onlyWaiting}
                  over={papers.twoMonths?.over ?? null}
                  onAskLess={onBack}
                  note={notes[paper.id]}
                  park={papers.park}
                  password={passwords[paper.id] ?? ''}
                  onPassword={(value) => setPasswords((p) => ({ ...p, [paper.id]: value }))}
                  onOpenPdf={() => void openPdf(paper)}
                  onPick={(event) => void pick(paper, event)}
                  onAway={() => setAway(true)}
                  onPaidCash={() => void paidCash(paper)}
                  onNoBill={(how) => noBill(paper, how)}
                  // Another account was saved and looked at: ask the server what it still needs.
                  onAccountChanged={async () => void (await refresh())}
                  onHold={(on) => setHold(on)}
                  preview={preview}
                  onAnswer={(questionId, said) => answer(paper, questionId, said)}
                  onBillName={(said) => billName(paper, said)}
                  words={written.words[paper.id] ?? NO_NOTE}
                  canNote={written.ready}
                  onWords={(draft) => written.type(paper.id, draft)}
                  onKeepWords={() => written.keep(paper.id)}
                  onSaveWords={() => void written.save(paper.id)}
                  onGuideShown={guideShown}
                  notNeeded={notNeeded.includes(paper.id)}
                  openGuide={guideFrom === paper.id}
                  onGuideOpened={() => setGuideFrom(null)}
                  person={person}
                  previewSentAs={previewSentAs}
                  onGuideSheet={(from) => track('papers_guide_sheet', { paper: paper.id, from })}
               />
            ))}
         </ul>
         {onlyWaiting ? (
            <div ref={waitBox}>
               <ReadingWait
                  lang={language === 'fil' ? 'fil' : 'en'}
                  progress={onItsWay && { done: onItsWay.n, total: onItsWay.total }}
                  stage={onItsWay ? 'sending' : 'reading'}
               />
            </div>
         ) : null}
         {/* Not while pictures wait to be sent: the sorter's own button is the next step. */}
         <div className={sorter.pictures.length ? 'hidden' : 'mt-auto flex flex-col gap-1 pt-1'}>
            {canSend && sendsNow ? (
               <SlideAcross
                  button={copy.send}
                  doing={slideWords.sending}
                  label={slideWords.slide}
                  onGo={send}
                  onTry={(end) => track('loan_send_slide', { at: 'papers', end })}
                  testId="papers-send"
               />
            ) : (
               <PrimaryButton data-testid="papers-send" disabled={!canSend} onClick={send}>
                  {verifyNext ? copy.sendVerify : copy.send}
               </PrimaryButton>
            )}
            {/* Nothing to do but wait: they may leave, the "Your request" card shows where it is. */}
            {onKeepChecking && papersStillReading(papers) && !Object.values(busy).some(Boolean) ? (
               <button
                  className="mt-2 min-h-[48px] w-full rounded-[16px] border-2 border-[#e5ddf0] text-[15px] font-bold text-[#4b36d6] transition active:scale-[0.98] dark:border-[#3a2d4f] dark:text-[#b4a6ff]"
                  data-testid="papers-keep-checking"
                  onClick={() => {
                     track('papers_step_keep_checking');
                     onKeepChecking();
                  }}
                  type="button"
               >
                  {REQUEST_COPY[language].keepChecking}
               </button>
            ) : null}
            {kept && !cantAsks.length ? (
               <p
                  className="pt-3 text-center text-[15px] font-semibold leading-[20px] text-[#256b30] dark:text-[#a5e8bb]"
                  data-end="kept_limit"
                  role="status"
               >
                  {copy.keptLimit}
               </p>
            ) : cantAsks.length || cantDone ? (
               <CantGetPaper
                  href={messengerHref()}
                  language={language}
                  onFacebook={() => track('papers_step_cant_get_facebook')}
                  onOpen={() => track('papers_step_cant_get')}
                  onSend={cantGet}
                  onOther={choice.other ? sendOther : undefined}
                  // Only when it covers what they are asking for.
                  keepUsd={choice.usd !== null && (amount === null || amount <= choice.usd) ? choice.usd : null}
                  onKeep={keepLimit}
                  papers={cantAsks}
                  rows={papers.papers}
                  park={papers.park}
                  onEnded={setCantDone}
                  onGuide={
                     otherLanguage(locale) && language !== 'fil'
                        ? undefined
                        : (id) => {
                             track('papers_step_cant_get_guide', { paper: id });
                             setOpen(id);
                             setGuideFrom(id);
                          }
                  }
               />
            ) : null}
            <div className="flex flex-wrap items-center justify-center gap-x-6 text-[14px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">
               {onBack ? (
                  <button type="button" onClick={onBack} className="min-h-[44px] underline-offset-2 hover:underline">
                     {copy.back}
                  </button>
               ) : null}
            </div>
         </div>
      </div>
   );
}

const noteLink = 'text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]';

function PaperRow({
   paper,
   closed: notActive,
   onOpen,
   language,
   busy,
   sent,
   sayNoResend,
   over,
   onAskLess,
   note,
   park,
   password,
   onPassword,
   onOpenPdf,
   onPick,
   onAway,
   onPaidCash,
   onNoBill,
   onAccountChanged,
   onHold,
   preview,
   onAnswer,
   onBillName,
   words,
   canNote,
   onWords,
   onKeepWords,
   onSaveWords,
   onGuideShown,
   onGuideSheet,
   notNeeded,
   openGuide,
   onGuideOpened,
   person,
   previewSentAs
}: {
   paper: Paper;
   /** Another paper is the open one. */
   closed: boolean;
   onOpen: () => void;
   language: PapersLanguage;
   busy: boolean;
   sent: { n: number; total: number } | undefined;
   /** Other papers are still open, so the wait is said on this row (else once, under the list). */
   sayNoResend: boolean;
   /** Over this amount the history is two months (null = an older database did not say). */
   over: number | null;
   /** Back to the form, to ask for less. */
   onAskLess?: () => void;
   note: RowNote | undefined;
   park: boolean;
   password: string;
   onPassword: (value: string) => void;
   onOpenPdf: () => void;
   onPick: (event: ChangeEvent<HTMLInputElement>) => void;
   /** A history: files collect here first and go when they say that is all. */
   onAway: () => void;
   onPaidCash: () => void;
   onNoBill: (how: string) => Promise<boolean>;
   onAccountChanged: () => Promise<void>;
   onHold: (on: boolean) => void;
   preview: boolean;
   onAnswer: (questionId: string, answer: string | File) => Promise<boolean>;
   onBillName: (answer: BillNameAnswer) => Promise<boolean>;
   words: NoteState;
   /** The saved notes are in, so the box can be offered. */
   canNote: boolean;
   onWords: (draft: string) => void;
   onKeepWords: () => void;
   onSaveWords: () => void;
   onGuideShown: (guide: GuideKey) => void;
   onGuideSheet: (from: 'upload' | 'fix' | 'strip') => void;
   /** Not asked any more, and never sent. */
   notNeeded: boolean;
   /** "How to get it" was tapped in the "I can't get this" box. */
   openGuide: boolean;
   onGuideOpened: () => void;
   person?: string;
   previewSentAs?: SentAs;
}) {
   const copy = PAPERS_COPY[language] ?? PAPERS_COPY.en;
   const locale = useOptionalLocalization()?.locale;
   const done = paper.state === 'done';
   const route = paperRoute(paper.id);
   const accept = route.kind === 'card' ? SEND_ACCEPT[route.card] : ACCEPT;
   // A fresh bill / GScore reply says the exact fix before the server's list catches up.
   const fixCode: PaperCode | null = paper.state === 'not_enough' ? (note?.kind === 'fix' ? note.code : paper.code) : null;
   const reading = busy || paper.state === 'reading' || paper.checking === true;
   const heldBack = paperHeldBack(paper, park);
   const canUpload = !busy && paperTakesUpload(paper, park);
   // "Can you add …?" about a paper that is already ticked or with the team: the row has no upload button then.
   const asksFiles = !canUpload && !reading && paper.ask?.open[0]?.kind === 'file';
   const account = payAccountAsked(paper);
   const told = toldUs(paper, words.saved);
   const picker = usePickerWatch();
   const input = useRef<HTMLInputElement>(null);
   const camera = useRef<HTMLInputElement>(null);
   const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
      picker.setBlocked(false);
      onPick(event);
   };

   // One month asked and some of its days are here already: the card of a history that is too short (@/lib/paperFaults).
   const other = language === 'fil' ? null : otherLanguage(locale);
   const held = canUpload && !paper.ask ? heldMonth(paper) : null;
   const shown: Paper = held && !other ? held : paper;
   const cardCode = held && !other ? held.code : fixCode;

   // The guide: only while nothing was sent or what was sent needs a fix, never under an open question.
   const guide = guideFor(paper);
   // "Add a note" on a ticked paper is at the end of the tick's line, not under it.
   const noteBeside =
      canNote && done && !paper.checking && !paper.ask && !paper.whose && !words.saved && words.draft === null && paperTakesNote(paper);
   const noteTapped = useRef(false);
   // A page without its list: the pictures of a whole list, not those of money coming in.
   const guideRow: GuideRow = {
      id: paper.id,
      label: paper.label,
      state: shown.state,
      code: cardCode === 'no_money' && sawFind(shown) === 'summary' ? 'short_history' : cardCode
   };
   // One line until it is its turn or they tap it. Never while it has something of theirs, or a question, in it.
   const closed =
      notActive && canUpload && !paper.ask && !paper.whose && note?.kind !== 'error' && !password && !words.saved && words.draft === null;
   const row = useRef<HTMLLIElement>(null);
   const tappedOpen = useRef(false);
   useEffect(() => {
      // The row above closed and this one moved up: keep it in view.
      if (!closed && tappedOpen.current) row.current?.scrollIntoView?.({ block: 'nearest' });
      tappedOpen.current = false;
   }, [closed]);
   const guided = Boolean(guide) && canUpload && !paper.ask;
   // Over $20: two months. With some of it in hand the bar and the missing days say it, not the example pictures.
   const two = isTwoMonths(paper);
   const twoWords = TWO_MONTHS_COPY[language] ?? TWO_MONTHS_COPY.en;
   const rest = two && canUpload ? missingDaysLine(paper, language, locale) : held && other ? heldMonthLine(held, other) : null;
   const seenId = two ? 'papers_history_two' : paper.id;
   const pictures = guided && !rest ? stripFor(guideRow, language) : null;
   const [sheet, setSheet] = useState(false);
   // The fix card, only in the two languages it has words in: the others keep the line under the paper's name.
   const tries = Math.max(paper.saw?.tries ?? 0, note?.kind === 'error' ? (note.tries ?? 0) : 0);
   const fault =
      canUpload && !closed && !paper.ask && !other && cardCode
         ? paperFault({ ...shown, code: cardCode, saw: { ...paper.saw, tries } }, language)
         : null;
   // Two passwords did not open it: screenshots are the way on, but the box is one tap away while tries are left.
   const [boxAgain, setBoxAgain] = useState(false);
   const passwordBox =
      paper.code === 'locked_pdf' && paper.state === 'not_enough' && !busy && (!fault || fault.action === 'password' || boxAgain);
   const action = fault && passwordBox ? 'password' : fault?.action;
   // Nothing sent yet for the payslips: which ones we need, or first the one question that decides it.
   const [paidPhone, setPaidPhone] = useState(() => paidPick(person));
   const [paidTapped, setPaidTapped] = useState<PayslipPaid | null>(null);
   const paid = paidOften(paper, paidPhone, paidTapped);
   const [askOften, setAskOften] = useState(false);
   const before =
      canUpload && !closed && !paper.ask && !other
         ? payslipsBefore(askOften ? { ...paper, paid: undefined, want: undefined } : paid.row, language, askOften ? null : paid.picked)
         : null;
   // Tapped before the server kept it, or with no signal then: sent once more, once a visit.
   const paidSent = useRef(false);
   useEffect(() => {
      if (preview) return;
      if (paid.drop && paidPhone) {
         dropPaidPick(person, paidPhone);
         setPaidPhone(null);
      }
      if (paid.send && !paidSent.current) {
         paidSent.current = true;
         void savePaidOften(paid.send);
      }
   }, [paid.drop, paid.send, paidPhone, person, preview]);
   // They told us they can't get it, and it is still asked: said on the row for as long as their note is there.
   const cantSaid = canUpload && afterCantGet(words.saved) !== null;
   const passwordInput = useRef<HTMLInputElement>(null);
   const toPassword = useRef(false);
   const card = fault ?? before;
   const cardRow = { ...shown, code: cardCode };
   const cardGuide = useFaultGuide({
      row: cardRow,
      fault,
      before,
      language,
      place: 'loan_request',
      person,
      preview,
      sentAs: previewSentAs ?? paperSentAs(shown, readSentAs(person, paper.doc)),
      saved: true,
      cant: canUpload && !other && (openGuide || cantSaid),
      asksPassword: action === 'password',
      onSend: () => picker.open(input.current),
      onPassword: () => {
         toPassword.current = true;
      }
   });
   const howOpen = cardGuide.open;
   const guideReady = useRef(cardGuide.show);
   guideReady.current = cardGuide.show;
   useEffect(() => {
      if (!openGuide || notActive || !cardGuide.hasGuide) return;
      guideReady.current();
      onGuideOpened();
   }, [openGuide, notActive, cardGuide.hasGuide, onGuideOpened]);
   const closeGuide = useRef(cardGuide.close);
   closeGuide.current = cardGuide.close;
   useEffect(() => {
      // Back from "Where is the password?": straight into the box.
      if (!howOpen && toPassword.current) passwordInput.current?.focus();
      toPassword.current = false;
   }, [howOpen]);
   const faultCopy = FAULT_COPY[language] ?? FAULT_COPY.en;
   // "I don't have one" on the electric bill: last month's bill is asked for first, how they pay only after a second no.
   const [noBillStep, setNoBillStep] = useState<NoBillStep>('closed');
   // The row started reading (or is done) while the sheet was open: it closes for good, never comes back by itself.
   useEffect(() => {
      if (canUpload) return;
      setSheet(false);
      closeGuide.current();
      setNoBillStep('closed');
   }, [canUpload]);
   // The preview never writes the flag, so it shows the sheet once per load, as a phone does once ever.
   const seenHere = useRef(false);
   // "1–15 and 16–30" only when the payslip we hold is one of those: more than half of the people have other days.
   const strip = before && !before.halves ? null : pictures;
   useEffect(() => {
      if (strip && guide && !closed) onGuideShown(guide);
   }, [strip, guide, closed, onGuideShown]);
   const openSheet = (from: 'upload' | 'fix' | 'strip') => {
      seenHere.current = true;
      if (!preview) markGuideSeen(seenId);
      setSheet(true);
      onGuideSheet(from);
   };
   const upload = () => {
      const from = guided ? sheetOnUpload(guideRow, seenHere.current || (!preview && guideSeen(seenId))) : null;
      if (from) openSheet(from);
      else picker.open(input.current);
   };

   return (
      <li
         className={`relative flex flex-col gap-2 rounded-[16px] border-2 px-4 py-3 ${
            done ? 'border-[#cdeed8] bg-[#f4fcf6] dark:border-[#1f4a2c] dark:bg-[#10241a]' : 'border-[#e5ddf0] dark:border-[#3a2d4f]'
         }`}
         data-testid={`paper-${paper.id}`}
         data-state={paper.state}
         data-closed={closed || undefined}
         ref={row}
      >
         {closed ? (
            <button
               aria-expanded={false}
               aria-label={paperText(paper.label, language)}
               className="absolute inset-0 z-[1] rounded-[14px]"
               data-testid={`paper-open-${paper.id}`}
               onClick={() => {
                  tappedOpen.current = true;
                  onOpen();
               }}
               type="button"
            />
         ) : null}
         {cardGuide.panel ? (
            cardGuide.panel
         ) : fault ? (
            <FaultCard
               // A blurry photo in one batch: what to fix, and the days we still need. Paid on Deel or Upwork: what counts there.
               also={
                  rest && fault.code !== 'short_history' && fault.action !== 'message'
                     ? rest
                     : paperTakesPlatformPay(paper) && fault.variant !== 'other_name'
                       ? copy.platformPay
                       : null
               }
               fault={fault}
               paperName={paperText(paper.label, language)}
               skipTranslate={language === 'fil'}
            />
         ) : before ? (
            <FaultCard
               // Deel and Upwork pay by the month or when asked: that line is here and under the question, not on every card.
               also={before.variant === 'month' && paperTakesPlatformPay(paper) ? copy.platformPay : null}
               fault={before}
               paperName={paperText(paper.label, language)}
               skipTranslate={language === 'fil'}
            />
         ) : null}
         {card && note?.kind === 'error' && !note.tries ? (
            <p className="text-[14px] font-semibold text-[#c0392b] dark:text-[#ff9b8f]" role="alert">
               {note.text}
            </p>
         ) : null}
         <div className={card || howOpen ? 'hidden' : 'relative flex items-start gap-3'}>
            {canUpload && !closed && !card && !howOpen ? (
               // Its name and what it asks for were tapped like a link: the whole head does what the circle and the button do.
               <button
                  aria-hidden="true"
                  className="absolute -inset-x-2 -inset-y-1 z-[1] touch-manipulation rounded-[12px] active:bg-[#6b55f7]/10"
                  data-testid={`paper-head-${paper.id}`}
                  onClick={upload}
                  tabIndex={-1}
                  type="button"
               />
            ) : null}
            {canUpload && !closed ? (
               // People tap the circle like a tick box: it does what the row's own button does. Screen readers get that button.
               <button
                  aria-hidden="true"
                  className="relative mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 border-[#b9aef9] text-[#6b55f7] before:absolute before:-inset-3 before:content-[''] dark:border-[#4a3d80] dark:text-[#b4a6ff]"
                  data-testid={`paper-circle-${paper.id}`}
                  onClick={upload}
                  tabIndex={-1}
                  type="button"
               >
                  <Plus size={14} strokeWidth={3} />
               </button>
            ) : (
               // Nothing to tap here: with us it is a clock, never an empty circle (people tapped that like a tick box). A
               // closed row is one button as a whole, over this.
               <span
                  className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full ${
                     done
                        ? 'bg-[#2f8a4a] text-white'
                        : closed
                          ? 'border-2 border-[#d6cfe0] dark:border-[#4a3d60]'
                          : 'bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a1740] dark:text-[#b4a6ff]'
                  }`}
                  data-testid={`paper-mark-${paper.id}`}
               >
                  {done ? (
                     <Check aria-hidden="true" size={15} strokeWidth={3} />
                  ) : closed ? null : (
                     <Clock3 aria-hidden="true" size={15} strokeWidth={2.5} />
                  )}
               </span>
            )}
            <div className="min-w-0 flex-1">
               <p className="text-[16px] font-semibold leading-[21px] text-[#3b2f4a] dark:text-[#f5f0ff]">
                  {paperText(paper.label, language)}
               </p>
               {done && !paper.checking ? (
                  // They share a line; with big text or on a narrow phone the link goes under it, never over it.
                  <div className="flex flex-wrap items-center justify-between gap-x-3">
                     <p className="text-[14px] font-semibold text-[#22693a] dark:text-[#7ee2a0]">
                        {notNeeded ? copy.notNeeded : two ? BOTH_MONTHS[language] : copy.have}
                     </p>
                     {noteBeside ? (
                        <button
                           className={`-my-3 ml-auto min-h-[44px] ${noteLink}`}
                           data-testid={`paper-add-note-${paper.id}`}
                           onClick={() => {
                              noteTapped.current = true;
                              onWords(words.saved);
                           }}
                           type="button"
                        >
                           {copy.addNote}
                        </button>
                     ) : null}
                  </div>
               ) : reading ? (
                  <>
                     <p className="flex items-center gap-1.5 text-[14px] font-semibold text-[#6b55f7] dark:text-[#b4a6ff]">
                        <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={14} />
                        {busy && paper.state !== 'reading'
                           ? sent && sent.total > 1 && sent.n < sent.total
                              ? copy.uploadingOf(sent.n + 1, sent.total)
                              : copy.uploading
                           : copy.reading}
                     </p>
                     {sayNoResend ? (
                        <p className="text-[14px] text-[#7b6b8c] dark:text-[#b9abcc]">
                           {WAIT_COPY.again[language === 'fil' ? 'fil' : 'en']}
                        </p>
                     ) : null}
                  </>
               ) : paper.state === 'waiting_team' ? (
                  told && cantEnd(paper, park) === 'goes_out' ? (
                     // Nothing was sent here: what they said, and what it means for the request.
                     <p className="text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]" data-end="goes_out">
                        <span className="block">{{ cash: copy.cashTold, none: copy.noBillTold, cant: copy.cantGetTold }[told]}</span>
                        <span className="font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.cantGetGoes}</span>{' '}
                        {park ? <span>{copy.cantGetLook}</span> : null}
                     </p>
                  ) : (
                     <p className="flex items-center gap-1.5 text-[14px] text-[#7b6b8c] dark:text-[#b9abcc]">
                        <Clock3 aria-hidden="true" size={14} />
                        {heldBack ? copy.waitingHold : copy.waiting}
                     </p>
                  )
               ) : fixCode ? (
                  <p className="text-[14px] font-semibold leading-[19px] text-[#b4540a] dark:text-[#ffb067]" data-testid="paper-fix">
                     {paperFixLine(
                        {
                           id: paper.id,
                           code: fixCode,
                           days: paper.days,
                           label: paper.label,
                           hint: paper.hint,
                           kind: paper.kind,
                           from: paper.from,
                           window: paper.window,
                           saw: paper.saw
                        },
                        language,
                        locale
                     )}
                     {/* A blurry photo in one batch: what to fix, and the days we still need. */}
                     {rest && fixCode !== 'short_history' ? <span className="block">{rest}</span> : null}
                  </p>
               ) : closed ? null : (
                  // The pay line can name their bank: never in a recording.
                  <p
                     data-testid="paper-hint"
                     className={`text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc] ${paper.id === 'papers_pay_lands' ? 'ph-no-capture' : ''}`}
                  >
                     {asksPayScreenshot(paper.hint) ? (
                        <span className="block font-semibold text-[#3b2f4a] dark:text-[#f5f0ff]" data-end="screenshot">
                           {copy.cashShot}
                        </span>
                     ) : null}
                     {two && over && paper.state === 'missing' ? <span className="block font-semibold">{twoWords.why(over)}</span> : null}
                     {rest ??
                        (other ? null : paper.state === 'missing' ? pdfHint(paper.hint, language) : null) ??
                        paperText(paper.hint, language, locale)}
                  </p>
               )}
               {!reading && !closed && paperTakesPlatformPay(paper) ? (
                  <p className="mt-1 text-[14px] leading-[19px] text-[#7b6b8c] dark:text-[#b9abcc]">{keepDates(copy.platformPay)}</p>
               ) : null}
               {note?.kind === 'error' && !card ? (
                  <p className="mt-1 text-[14px] font-semibold text-[#c0392b] dark:text-[#ff9b8f]" role="alert">
                     {note.text}
                  </p>
               ) : null}
            </div>
            {closed ? (
               <ChevronDown aria-hidden="true" className="mt-0.5 shrink-0 text-[#6b55f7] dark:text-[#b4a6ff]" size={20} strokeWidth={2.5} />
            ) : null}
         </div>
         {/* Hidden, not taken out: what they typed or picked in a row is still there when they come back to it. */}
         <div className={closed ? 'hidden' : 'contents'} data-testid={`paper-body-${paper.id}`}>
            {rest && paper.window && !howOpen ? (
               <>
                  <TwoMonthsBar language={language} today={daysToSend(paper).today} window={paper.window} />
                  {guided && !fault ? (
                     <button
                        className="-my-2 min-h-[44px] self-start text-[14px] font-semibold text-[#6b55f7] underline underline-offset-2 dark:text-[#b4a6ff]"
                        data-testid="two-months-how"
                        onClick={() => openSheet('strip')}
                        type="button"
                     >
                        {twoWords.how}
                     </button>
                  ) : null}
               </>
            ) : null}
            {passwordBox && !howOpen ? (
               // Never recorded: it is typed in plain sight (ph-no-capture: PostHog, data-clarity-mask: Clarity).
               <div className={`ph-no-capture flex ${fault ? 'mb-1 mt-1.5 flex-col gap-3' : 'gap-2'}`} data-clarity-mask="true">
                  <input
                     ref={passwordInput}
                     type="text"
                     autoCapitalize="none"
                     autoComplete="off"
                     autoCorrect="off"
                     data-lpignore="true"
                     name="income-file-code"
                     spellCheck={false}
                     value={password}
                     onChange={(e) => onPassword(e.target.value)}
                     placeholder={copy.password}
                     aria-label={copy.password}
                     className={`min-w-0 rounded-[12px] border-2 border-[#e5ddf0] bg-white px-3 text-[16px] placeholder:text-[#70617f] dark:border-[#3a2d4f] dark:bg-[#171024] dark:placeholder:text-[#b9abcc] ${
                        fault ? 'min-h-[50px] w-full' : 'min-h-[44px] flex-1'
                     }`}
                  />
                  {fault ? (
                     <PrimaryButton data-testid="paper-fault-open" disabled={!password.trim()} onClick={onOpenPdf}>
                        {copy.openPdf}
                     </PrimaryButton>
                  ) : (
                     <button
                        type="button"
                        onClick={onOpenPdf}
                        disabled={!password.trim()}
                        className="min-h-[44px] rounded-[12px] border-2 border-[#6b55f7] px-4 text-[15px] font-bold text-[#6b55f7] disabled:opacity-40 dark:text-[#b4a6ff]"
                     >
                        {copy.openPdf}
                     </button>
                  )}
               </div>
            ) : null}
            {canUpload && noBillStep === 'last' ? (
               <p className="text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]" data-testid="paper-last-bill">
                  {copy.lastBillAsk}
               </p>
            ) : null}
            {fault && !howOpen ? (
               <>
                  {cardGuide.lines}
                  {/* The card has said it and shown it: straight to the photos, no example sheet in between. */}
                  {action === 'add' || action === 'again' ? (
                     <PrimaryButton
                        className={`flex items-center justify-center gap-2 ${strip ? 'mb-2.5' : 'mb-1'} ${cardGuide.hasGuide ? '' : 'mt-1.5'}`}
                        data-testid="paper-fault-send"
                        onClick={() => picker.open(input.current)}
                     >
                        {picker.checking ? (
                           <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={18} />
                        ) : (
                           <Upload aria-hidden="true" size={18} strokeWidth={2.5} />
                        )}
                        {noBillStep === 'last' ? copy.lastBillAdd : faultSend(fault, language, action === 'add' || Boolean(rest))}
                     </PrimaryButton>
                  ) : action === 'message' ? (
                     <a
                        className="mb-1 mt-1.5 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#6b55f7] px-3 text-center text-[16px] font-bold tracking-[0.01em] text-white shadow-[0_4px_0_#4a35c9] transition duration-100 ease-out active:translate-y-[4px] active:shadow-none"
                        data-testid="paper-fault-message"
                        href={messengerHref()}
                        onClick={() => track('papers_fault_message', { paper: paper.id })}
                        rel="noreferrer"
                        target="_blank"
                     >
                        <MessageCircle aria-hidden="true" className="shrink-0" size={18} strokeWidth={2.5} />
                        {copy.cantGetFacebook}
                     </a>
                  ) : (
                     <button className={cardLink} data-testid="paper-fault-shots" onClick={() => picker.open(input.current)} type="button">
                        {faultCopy.shots}
                     </button>
                  )}
                  {fault.variant === 'give_up' && !boxAgain && tries < PDF_TRIES ? (
                     <button className={cardLink} data-testid="paper-fault-password" onClick={() => setBoxAgain(true)} type="button">
                        {faultCopy.password}
                     </button>
                  ) : null}
               </>
            ) : null}
            {before && !howOpen ? (
               before.variant === 'ask' ? (
                  <>
                     <PaidOftenAnswers
                        language={language}
                        onPick={(often) => {
                           if (preview) track('papers_paid_often', { paid: often });
                           else {
                              savePaidPick(person, often);
                              // In the background: the card has changed already, and the phone's copy is sent again next time.
                              paidSent.current = true;
                              void savePaidOften(often).then((saved) => track('papers_paid_often', { paid: often, saved }));
                           }
                           setPaidPhone(often);
                           setPaidTapped(often);
                           setAskOften(false);
                        }}
                     />
                     {paperTakesPlatformPay(paper) ? (
                        <p className="text-[14px] leading-[19px] text-[#70617f] dark:text-[#b9abcc]">{keepDates(copy.platformPay)}</p>
                     ) : null}
                  </>
               ) : (
                  <>
                     {cardGuide.lines}
                     <PrimaryButton
                        className={`flex items-center justify-center gap-2 ${strip ? 'mb-2.5' : 'mb-1'}`}
                        data-testid="paper-before-send"
                        onClick={() => picker.open(input.current)}
                     >
                        {picker.checking ? (
                           <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={18} />
                        ) : (
                           <Upload aria-hidden="true" size={18} strokeWidth={2.5} />
                        )}
                        {before.more ? twoWords.addRest : copy.upload}
                     </PrimaryButton>
                  </>
               )
            ) : null}
            {canUpload && !card && !howOpen ? (
               <button
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] border-2 border-dashed border-[#b9aef9] text-[15px] font-bold text-[#6b55f7] dark:border-[#7a68c9] dark:text-[#b4a6ff]"
                  onClick={upload}
                  type="button"
               >
                  {picker.checking ? (
                     <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" size={16} />
                  ) : (
                     <Upload aria-hidden="true" size={16} />
                  )}
                  {noBillStep === 'last'
                     ? copy.lastBillAdd
                     : rest
                       ? twoWords.addRest
                       : paper.state === 'missing'
                         ? copy.upload
                         : copy.uploadAgain}
               </button>
            ) : null}
            {/* Under the button (2026-12-25): in Filipino the button was cut off on a 360x640 phone. Its first tap shows the same pictures. */}
            {strip && guide && !howOpen ? (
               <GuideStrip
                  label={two ? twoWords.sheetTitle : sheetFor(guide, language).title}
                  onOpen={() => openSheet('strip')}
                  shots={strip}
                  tall
               />
            ) : null}
            {/* Only their own tap can be wrong: the rest comes from their payday answer or their papers (paidOften). */}
            {before && before.variant !== 'ask' && !howOpen && paid.change && !before.more ? (
               <button
                  className="-my-1.5 min-h-[44px] self-center text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]"
                  data-testid="paper-paid-change"
                  onClick={() => setAskOften(true)}
                  type="button"
               >
                  {(PAID_COPY[language] ?? PAID_COPY.en).change}
               </button>
            ) : null}
            {two && over && canUpload && onAskLess && !howOpen ? (
               <button
                  className="-my-1.5 min-h-[44px] self-center text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]"
                  data-testid="two-months-less"
                  onClick={onAskLess}
                  type="button"
               >
                  {twoWords.less(over)}
               </button>
            ) : null}
            {canUpload || asksFiles ? (
               <>
                  <input
                     accept={accept}
                     data-testid={`paper-input-${paper.id}`}
                     hidden
                     multiple
                     onChange={onFiles}
                     ref={input}
                     type="file"
                  />
                  <input accept="image/*" capture="environment" hidden onChange={onFiles} ref={camera} type="file" />
                  {!picker.blocked ? null : route.kind === 'document' ? (
                     <SendInBrowser
                        onCamera={() => camera.current?.click()}
                        onOpened={onAway}
                        paper={paper.id}
                        place="loan_papers"
                        twoMonths={two}
                        waiting
                     />
                  ) : (
                     <PickerHelp onCamera={() => camera.current?.click()} place="loan_papers_card" />
                  )}
               </>
            ) : null}
            {canUpload && account ? (
               <PayAccountChange
                  account={account}
                  key={account}
                  lang={language}
                  onBusy={onHold}
                  onChanged={onAccountChanged}
                  place="loan_papers"
                  preview={preview}
               />
            ) : null}
            {canUpload && paperOffersCash(paper) ? (
               <button
                  type="button"
                  onClick={onPaidCash}
                  className="-my-1.5 min-h-[44px] self-center text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]"
                  data-testid="paper-paid-cash"
               >
                  {copy.paidCash}
               </button>
            ) : null}
            {canUpload && paperOffersNone(paper) ? (
               <NoElectricBill language={language} onSend={onNoBill} onStep={setNoBillStep} step={noBillStep} />
            ) : null}
            {paper.ask && !reading ? (
               <PaperQuestionBox
                  addFiles={asksFiles ? { onClick: () => picker.open(input.current), label: copy.addFiles } : undefined}
                  ask={paper.ask}
                  copy={copy}
                  language={language}
                  silent={preview}
                  onAnswer={onAnswer}
                  place="loan_papers_question"
               />
            ) : null}
            {paper.whose && !reading ? (
               <BillNameBox
                  key={`${paper.whose.key}:${paper.whose.name ?? ''}`}
                  language={language}
                  electric={paper.id === 'papers_electric'}
                  onSay={onBillName}
                  whose={paper.whose}
               />
            ) : null}
            {cantSaid && !howOpen ? (
               <div className="flex flex-col gap-1 pl-9" data-end="still_needed" data-testid={`paper-still-${paper.id}`}>
                  <p className="text-[14px] font-semibold leading-[19px] text-[#3b2f4a] dark:text-[#f5f0ff]">{copy.cantGetStill}</p>
                  {/* A card has its own link to the guide. */}
                  {cardGuide.hasGuide && (!card || before?.variant === 'ask') ? (
                     <button className={cardLink} data-testid={`paper-still-how-${paper.id}`} onClick={cardGuide.show} type="button">
                        {twoWords.how}
                     </button>
                  ) : null}
               </div>
            ) : null}
            {/* Under an open question it would be one more place to write the answer. */}
            {(canNote && paperTakesNote(paper) && !howOpen && !paper.ask && !noteBeside) || words.saved || words.draft !== null ? (
               <PaperNote
                  language={language}
                  onLeave={onKeepWords}
                  onSave={onSaveWords}
                  onType={onWords}
                  paper={paper.id}
                  tapped={noteTapped}
                  words={words}
               />
            ) : null}
         </div>
         {sheet && guide && canUpload ? (
            <GuideSheet
               button={
                  rest
                     ? twoWords.addRest
                     : fault?.variant === 'quiet'
                       ? faultSend(fault, language)
                       : paper.state === 'missing'
                         ? copy.upload
                         : copy.uploadAgain
               }
               closeLabel={guideWords(language).close}
               onClose={() => setSheet(false)}
               // One tap: the sheet goes first (so "Open in Chrome" is not hidden behind it), then the picker.
               onPick={() => {
                  setSheet(false);
                  picker.open(input.current);
               }}
               spec={
                  two
                     ? { title: rest ? twoWords.sheetRest : twoWords.sheetTitle, helper: twoWords.sheetHelper }
                     : guide === 'history' && !other
                       ? { ...sheetFor(guide, language), helper: PDF_SHEET[language] }
                       : sheetFor(guide, language)
               }
            >
               {two ? <TwoMonthsBody language={language} max={HISTORY_MAX_FILES} paper={paper} /> : undefined}
            </GuideSheet>
         ) : null}
      </li>
   );
}

/** "How often are you paid?": a tap is the answer. */
function PaidOftenAnswers({ language, onPick }: { language: PapersLanguage; onPick: (paid: PayslipPaid) => void }) {
   const words = (PAID_COPY[language] ?? PAID_COPY.en).often;
   return (
      <div className="mb-1 mt-1.5 grid grid-cols-2 gap-2" data-i18n-skip={language === 'fil' ? true : undefined} data-testid="paid-often">
         {PAID_OFTEN.map((id) => (
            <button
               className="min-h-[56px] min-w-0 rounded-[12px] border-2 border-[#b9aef9] px-2 text-[16px] font-bold leading-[20px] text-[#4b36d6] transition active:scale-[0.98] active:bg-[#f3e8ff] dark:border-[#4a3d80] dark:text-[#b4a6ff] dark:active:bg-[#2a1f45]"
               data-testid={`paid-often-${id}`}
               key={id}
               onClick={() => onPick(id)}
               type="button"
            >
               {words[id]}
            </button>
         ))}
      </div>
   );
}

type NoBillStep = 'closed' | 'last' | 'how';

/**
 * "I don't have one" under the electric bill. First no: last month's bill will do (the row's own button asks for it).
 * Second no: one question, so the team still knows what it costs them. Never in a recording.
 */
function NoElectricBill({
   language,
   step,
   onStep,
   onSend
}: {
   language: PapersLanguage;
   step: NoBillStep;
   onStep: (step: NoBillStep) => void;
   onSend: (how: string) => Promise<boolean>;
}) {
   const copy = PAPERS_COPY[language] ?? PAPERS_COPY.en;
   const open = step === 'how';
   const [how, setHow] = useState('');
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const box = useRef<HTMLTextAreaElement>(null);
   useEffect(() => {
      if (open) box.current?.focus();
   }, [open]);

   if (!open)
      return (
         <button
            className="-my-1.5 min-h-[44px] self-center text-[14px] font-semibold text-[#7b6b8c] underline underline-offset-2 dark:text-[#b9abcc]"
            data-testid={step === 'last' ? 'paper-no-last-bill' : 'paper-no-bill'}
            onClick={() => {
               track(step === 'last' ? 'papers_step_no_last_bill' : 'papers_step_last_bill_asked');
               onStep(step === 'last' ? 'how' : 'last');
            }}
            type="button"
         >
            {step === 'last' ? copy.lastBillNo : copy.noBill}
         </button>
      );
   const send = async () => {
      setBusy(true);
      setFailed(false);
      const ok = await onSend(how.trim()).catch(() => false);
      // Saved: the row now waits for the team and this box is gone.
      if (ok) return;
      setBusy(false);
      setFailed(true);
   };
   return (
      <div className="ph-no-capture flex flex-col gap-2" data-clarity-mask="true" data-testid="paper-no-bill-box">
         <label className="text-[15px] font-semibold leading-[20px] text-[#3b2f4a] dark:text-[#f5f0ff]" htmlFor="no-electric-bill">
            {copy.noBillAsk}
         </label>
         <textarea
            className="min-h-[64px] w-full resize-none rounded-[12px] border-2 border-[#e5ddf0] bg-white px-3 py-2 text-[16px] leading-[21px] text-[#3b2f4a] placeholder:text-[#8a7c9c] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#f5f0ff] dark:placeholder:text-[#a99cbb]"
            data-ph-mask="true"
            id="no-electric-bill"
            maxLength={PAPER_NOTE_MAX}
            onChange={(e) => setHow(e.target.value)}
            placeholder={copy.noBillExample}
            ref={box}
            rows={2}
            value={how}
         />
         {failed ? <p className="text-[14px] font-semibold text-[#c0392b] dark:text-[#ff9b8f]">{copy.sendFailed}</p> : null}
         <button
            className="min-h-[44px] self-end rounded-[12px] border-2 border-[#6b55f7] px-5 text-[15px] font-bold text-[#6b55f7] disabled:opacity-40 dark:text-[#b4a6ff]"
            disabled={busy || how.trim().length < NO_BILL_MIN}
            onClick={() => void send()}
            type="button"
         >
            {copy.noBillSend}
         </button>
      </div>
   );
}

/** "Add a note" under a paper: closed it is one small link; what they wrote stays in view. Never in a recording. */
function PaperNote({
   paper,
   language,
   words,
   tapped,
   onType,
   onLeave,
   onSave
}: {
   paper: PaperId;
   language: PapersLanguage;
   words: NoteState;
   /** They asked for the box: it opens with the keyboard. */
   tapped: { current: boolean };
   onType: (draft: string) => void;
   onLeave: () => void;
   onSave: () => void;
}) {
   const copy = PAPERS_COPY[language] ?? PAPERS_COPY.en;
   const box = useRef<HTMLTextAreaElement>(null);
   const open = words.draft !== null;
   // The first words of "I can't get this" are ours, so they are in the reader's language (a piece of its own: the page translates it).
   const cant = afterCantGet(words.saved);
   useEffect(() => {
      if (open && tapped.current) box.current?.focus();
      tapped.current = false;
   }, [open, tapped]);
   const start = () => {
      tapped.current = true;
      onType(words.saved);
   };

   if (!open)
      return words.saved ? (
         <div className="ph-no-capture flex items-center gap-3 pl-9" data-clarity-mask="true" data-testid={`paper-note-${paper}`}>
            <p className="min-w-0 flex-1 break-words text-[14px] leading-[19px] text-[#3b2f4a] dark:text-[#f5f0ff]">
               “{cant === null ? null : <span>{copy.cantGet}</span>}
               {cant ?? words.saved}”
            </p>
            <button className={`min-h-[44px] shrink-0 ${noteLink}`} onClick={start} type="button">
               {copy.editNote}
            </button>
         </div>
      ) : (
         <button
            className={`-my-1.5 min-h-[44px] self-center ${noteLink}`}
            data-testid={`paper-add-note-${paper}`}
            onClick={start}
            type="button"
         >
            {copy.addNote}
         </button>
      );
   return (
      <div className="ph-no-capture flex flex-col gap-2" data-clarity-mask="true" data-testid={`paper-note-${paper}`}>
         <textarea
            aria-label={copy.noteLabel}
            className="min-h-[64px] w-full resize-none rounded-[12px] border-2 border-[#e5ddf0] bg-white px-3 py-2 text-[16px] leading-[21px] text-[#3b2f4a] placeholder:text-[#8a7c9c] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#f5f0ff] dark:placeholder:text-[#a99cbb]"
            data-ph-mask="true"
            maxLength={PAPER_NOTE_MAX}
            onBlur={onLeave}
            onChange={(e) => onType(e.target.value)}
            placeholder={copy.noteExample}
            ref={box}
            rows={2}
            value={words.draft ?? ''}
         />
         {words.failed ? <p className="text-[14px] font-semibold text-[#c0392b] dark:text-[#ff9b8f]">{copy.sendFailed}</p> : null}
         <button
            className="min-h-[44px] self-end rounded-[12px] border-2 border-[#6b55f7] px-5 text-[15px] font-bold text-[#6b55f7] disabled:opacity-40 dark:text-[#b4a6ff]"
            disabled={words.busy}
            onClick={onSave}
            type="button"
         >
            {copy.saveNote}
         </button>
      </div>
   );
}

import { useCallback, useEffect, useRef, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2 } from 'lucide-react';
import { useSelector } from 'react-redux';
import { useParams } from 'react-router-dom';

import { FirstQuestionStep } from '@/components/aboutYou/FirstQuestions';
import { UnsavedLine } from '@/components/UnsavedLine';
import BrandedVideo from '@/components/BrandedVideo';
import { OriginalsOnly } from '@/components/OriginalsOnly';
import PrivacyConsentCard from '@/components/privacy/PrivacyConsentCard';
import DropToSend from '@/components/slide/DropToSend';
import SlideAcross from '@/components/slide/SlideAcross';
import VideoExcuseHelp from '@/components/VideoExcuseHelp';

import { useFirstQuestions } from '@/hooks/useFirstQuestions';
import { PRE_KYC_CONNECT_PATH, readPrescreenPath } from '@/hooks/usePreKycGate';

import FirstLoanDeal from '@/app/screen/deal/FirstLoanDeal';
import GamingPicker from '@/app/screen/GamingPicker';
import MoneyPicker from '@/app/screen/MoneyPicker';
import HippoStory from '@/app/screen/HippoStory';
import { STORY_FILMS } from '@/app/screen/hippoStories';
import IntakeEnd from '@/app/screen/intake/IntakeEnd';
import IntakeFlow, { type IntakeBoot } from '@/app/screen/intake/IntakeFlow';
import LivePhoto, { type PhotoAnswer, type PhotoPreview } from '@/app/screen/LivePhoto';
import MedicalBodyMap from '@/app/screen/MedicalBodyMap';
import { PickerHelp, usePickerWatch } from '@/app/screen/PickerHelp';
import EmmaLine from '@/app/screen/EmmaLine';
import RecordTips from '@/app/screen/RecordTips';
import { SoundTest } from '@/app/screen/SoundTest';
import WaitingCard from '@/app/screen/WaitingCard';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import LoadFilm from '@/components/waiting/LoadFilm';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';
import { useLocalization } from '@/i18n/LocalizationProvider';
import { afterPaint } from '@/lib/afterPaint';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { describeBrowser } from '@/lib/attribution';
import { useFirstLoanDeal } from '@/lib/firstLoanDeal';
import { readKept, useKept, useLostFile, writeKept } from '@/lib/keptField';
import { type LoanLineAnswer, previewLoanDeal, useLoanAnswerSoon } from '@/lib/firstLoanLine';
import { savesSettled } from '@/lib/keptSaves';
import { asksMoney, EMPTY_GAMING, EMPTY_PASS, GAMING_ID, gamingAnswerText, type GamingPick, passAnswerText, type PassPick } from '@/lib/gamingPick';
import type { IntakeFinish } from '@/lib/intake/api';
import { firstOpenCard, notYetReason, visibleAnswers } from '@/lib/intake/cards';
import { loadIntakePictures } from '@/lib/intake/pictures';
import { markCodeStepDone } from '@/lib/inviteCodeStep';
import { EMPTY_MEDICAL, medicalAnswerText, type MedicalPick } from '@/lib/medicalPick';
import { loadMicFilterTest, micForRecording, type MicGroup, swapMicFilter } from '@/lib/micFilterTest';
import {
   isPersonalInviteCode,
   joinPrescreenPath,
   markPrescreenPath,
   parkTeamCode,
   readPreScreening,
   savePreScreening
} from '@/lib/preScreening';
import {
   answersRanOut,
   markPastIncome,
   markPastVideos,
   nextResumeMark,
   readResumeMark,
   type ResumeMark,
   writeResumeMark
} from '@/app/screen/resumeMark';
import {
   clipHint,
   coachHint,
   docHint,
   INTRO_SELFIE_FILE,
   introSelfieDue,
   isNoProof,
   MEDICAL_CHOICES,
   type MedicalChoice,
   minutesLeft,
   planJobQuestions,
   planMoneyQuestions,
   PRESCREEN_CAPS,
   prescreenHippo,
   saidNo,
   saveDraft,
   sendHelp,
   type SendProblem,
   sendProblemOf,
   unheardText
} from '@/lib/prescreenV2';
import { usePrivacyConsent } from '@/lib/privacyConsent';
import { loadSoundTest, type SoundResult } from '@/lib/soundTest';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { forgetKept, keptUpload } from '@/lib/upload/keptUpload';
import { EXCUSE_COPY, type ExcuseId, type ExcuseLang, excuseOf, TYPED_PUSHES } from '@/lib/videoExcuses';
import { browserRecorder, RECORDER_TIMESLICE_MS } from '@/lib/videoRecorder';
import { WAIT_COPY } from '@/lib/waiting/copy';
import { audioContextCtor, joinChunks, wavBlob, wavFromMediaFile } from '@/lib/wavAudio';
import type { RootState } from '@/store/store';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton, StepTrail } from '@/views/dashboard/components/connectKit';

// moodeng.app/screen/<affiliate code> — the optional pre-screening link affiliates send people before
// they sign up. Name → watch the 3 short Moodeng videos → record a short video answer to each question
// → send about 1 month of proof of income (photos or PDF) → "Sign up". The AI then reviews the answers
// and the document together. No sign-in: pre_screening_start() gives this browser a token, the clips upload under it,
// and when the person later signs in on this browser the result is tied to their account
// (lib/preScreening.ts). The AI grade is for the team only and is never shown here.
// Database + switch: supabase/migrations/20261116180000_pre_screening.sql.

// signup / facebook / waiting / good / notneeded: the after-sign-up path (migration 20261118090000) —
// make the account and connect Facebook first, then answer, then wait for the team's ✅.
export type ScreenStage =
   | 'loading'
   | 'closed'
   /** Could not ask (no signal): Try again, never "closed" or "nothing to do here". */
   | 'offline'
   | 'busy'
   | 'signup'
   | 'facebook'
   | 'intro'
   | 'video'
   | 'question'
   | 'proof'
   // Income questions (prescreen_config.intake): src/app/screen/intake/. They take the proof stage's place.
   | 'intake'
   | 'intake_end'
   | 'sending'
   | 'done'
   | 'waiting'
   | 'good'
   | 'notneeded';
/** kind 'text' = a typed answer; none / 'video' = a short recorded video. */
/** `min` = fewest characters a typed answer needs (default MIN_TEXT; 1 lets "No" through). */
/**
 * v2 (lib/prescreenV2.ts): 'job' = typed job, then the AI's follow-ups are added after it; 'photo' = a
 * live job photo (`alt` = what to take when not at work); 'doc' = the certificate of employment
 * (`optional`); 'medical' = typed "no" or what it is, + what the loan is for.
 */
export type ScreenQuestion = {
   id: string;
   text: string;
   hint?: string;
   kind?: 'text' | 'video' | 'job' | 'medical' | 'photo' | 'doc';
   min?: number;
   alt?: string;
   optional?: boolean;
};
/** `tall` = a YouTube Short (9:16); otherwise a normal 16:9 video. */
type ScreenVideo = { id: string; title: string; tall?: boolean };
type UploadedDoc = { path: string; name: string; mime: string; size: number };
export type ScreenPreview = {
   stage: ScreenStage;
   question?: number;
   photo?: PhotoPreview;
   coach?: boolean;
   med?: boolean;
   /** The question about other people's money with a yes tapped. */
   agent?: boolean;
   /** A video answer sending (the hippo send story). */
   send?: boolean;
   /** The "one thing to fix" note after a stopped send. */
   fix?: boolean;
   /** The selfie step after a typed intro (stage=question&q=0&selfie=1). */
   selfie?: boolean;
   /** "I couldn't hear you" on the intro: 1 = record again, 2 = type it (stage=question&q=0&unheard=1). */
   unheard?: number;
   /** The sound test before the first video (stage=question&q=0&sound=start|ok|none|hard). */
   sound?: string;
};

type UploadedAnswer = PhotoAnswer & {
   q: string;
   video: string | null;
   audio: string | null;
   seconds: number;
   text?: string;
   // v2: the first try + the hint shown, the medical choice, the certificate.
   first?: string;
   coach?: string;
   choice?: MedicalChoice;
   doc?: string;
   doc_mime?: string;
};
type Coached = { first: string; hint: string };
// Typed answers: long enough to say something real, short enough to read on the call.
const MIN_TEXT = 15;
const minFor = (q: ScreenQuestion) => Math.max(1, q.min ?? MIN_TEXT);
/**
 * Same rule as pre_screening_submit: does this question have an answer the server will take?
 * strict (picking up saved answers): optional and money questions they never reached still count as open.
 */
const isAnswered = (q: ScreenQuestion, answers: UploadedAnswer[], strict = false) => {
   if (!strict && (q.optional || /^money_q/.test(q.id))) return true;
   const a = answers.find((x) => x.q === q.id);
   if (!a) return false;
   // Picking up a typed intro that has no selfie yet (and no "I can't"): land on it, the selfie step shows.
   if (strict && introSelfieDue(q, a)) return false;
   if (a.skip && (q.optional || q.kind === 'photo')) return true;
   if (q.kind === 'photo') return Boolean(a.photo || a.skip);
   if (q.kind === 'doc') return Boolean(a.doc);
   return Boolean(a.video || a.audio || (a.text ?? '').trim().length >= 2);
};
/** Our own words when the AI can't explain a stopped send (same as the server's sendHelpFallback). */
const sendFallback = (problem: SendProblem, kind: string | null) => {
   if (problem === 'bad_docs' || kind === 'proof') return 'Your proof of income didn’t reach us. Please add it again, then tap Send.';
   if (problem === 'other' || problem === 'network' || !kind)
      return 'Something went wrong on our side, not your phone. Please tap Next again. If it keeps happening, message us on Messenger.';
   if (kind === 'photo') return 'Your photo didn’t reach us. Please take it again, then tap Next.';
   if (kind === 'video') return 'Your video answer didn’t reach us. Please record it again, then tap Next.';
   if (kind === 'doc') return 'This document didn’t reach us. Please send it again.';
   return 'We didn’t get your answer to this question. Please answer it again, then tap Next.';
};
// A video answer typed because the camera wouldn't work here: about what they'd say in 20 seconds.
const MIN_TYPED_INSTEAD = 20;
// Once the camera wouldn't open on this page, the next questions offer typing straight away.
let cameraBlockedHere = false;
// The camera permission prompt can sit unanswered (or never show): don't leave a spinner forever.
const CAMERA_START_TIMEOUT_MS = 10_000;
const MAX_TEXT = 600;

const MAX_SECONDS = 45;
// The live clip at the job step: short, so it stays small for the AI.
const JOB_VIDEO_SECONDS = 15;
const MIN_SECONDS = 3;
const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
// Proof of income: what the AI can read (iPhones turn HEIC photos into JPEG for this list).
const DOC_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
const DOC_TYPES = new Set(DOC_ACCEPT.split(','));
const MAX_DOCS = 6;
const MAX_DOC_BYTES = 10 * 1024 * 1024;

const SAMPLE_QUESTIONS: ScreenQuestion[] = [
   {
      id: 'intro',
      text: 'Introduce yourself in English.',
      hint: 'Your full name, age and job. If you are a student, what do you do for work?'
   },
   { id: 'borrowed', text: 'Have you borrowed before, like Maya, Tala or Salmon?', kind: 'text' },
   { id: 'purpose', text: 'What is this loan for?', kind: 'text' },
   {
      id: 'grow',
      text: 'Do you also have a side job or small business?',
      hint: 'If yes, what is it? If no, just type "No".',
      kind: 'text',
      min: 1
   }
];
// /screen-preview?stage=question&q=4…12 shows the v2 steps (photo=ready|live|review|expired, coach=1, med=1).
// coach=1 also shows the AI's tip on the work permit step. send=1 shows a video answer sending.
const SAMPLE_V2: ScreenQuestion[] = [
   { id: 'job', kind: 'job', text: 'What is your job?', hint: 'Like farmer, teacher, Grab driver, sari-sari store', min: 3 },
   { id: 'job_q1', kind: 'text', text: 'What do you farm?', hint: 'Like rice, corn, vegetables, pigs', min: 3 },
   { id: 'job_photo1', kind: 'photo', text: 'Take a photo of you at your farm', alt: 'Not at the farm now? A photo of your farm tools' },
   { id: 'job_video', text: 'Show us your work', hint: '10 seconds: say your job, then show your work place, tools or uniform.' },
   {
      id: 'coe',
      kind: 'doc',
      text: 'Do you have a certificate of employment?',
      hint: 'Optional. A photo or PDF of your COE.',
      optional: true
   },
   {
      id: 'work_permit',
      kind: 'doc',
      text: 'Send a photo of your work permit or visa',
      hint: 'The page with your name and the end date.',
      optional: true
   },
   // Live in prescreen_config.v2_questions since 2026-12-03 (Emma): free time, then any money from it.
   {
      id: 'freetime',
      kind: 'text',
      text: 'What do you do in your free time?',
      hint: 'Like basketball, church, TikTok, online games',
      min: 3
   },
   {
      // Since 2026-12-27 in place of the question that named betting (George): tapped here (MoneyPicker). A sign-up that
      // started with the older words keeps its own taps (GamingPicker).
      id: GAMING_ID,
      kind: 'text',
      text: 'Does money for other people pass through your GCash or bank?',
      hint: 'If yes, for what, and about how much a month? If no, just type "No".',
      min: 1
   },
   { id: 'medical', kind: 'medical', text: 'Do you or your family have a medical problem?', hint: 'Type “no”, or what it is', min: 2 }
];
// /screen-preview?stage=question&q=11&agent=1: somebody who says yes, with the questions after it.
const SAMPLE_PASS: PassPick = {
   picks: ['cash', 'app'],
   jobs: ['I load accounts for people'],
   name: 'Lucky Hippo Store',
   earns: '3,000',
   account: 'My own'
};
const SAMPLE_VIDEOS: ScreenVideo[] = [
   { id: 'G4hibvp-T9g', title: 'How to get started (6 simple steps)', tall: true },
   { id: 'SMasdjEpDkg', title: 'How to cash out your loan' },
   { id: 'Eu9JzDMOSmw', title: 'How to repay in 1 minute' }
];

/** The start call's video list; yesterday's database sends one `video` id only. */
const videosOf = (res: { video?: string | null; videos?: ScreenVideo[] | null } | null): ScreenVideo[] =>
   Array.isArray(res?.videos) && res.videos.length
      ? res.videos.filter((v) => v?.id)
      : res?.video
        ? [{ id: res.video, title: '', tall: true }]
        : [];

/** One question's taps and words that are not sent yet (keptField.ts). */
type ScreenKept = {
   typed: Record<string, string>;
   choices: Record<string, MedicalChoice>;
   medPick: MedicalPick;
   passPick: PassPick;
   gamingPick: GamingPick;
};

// Progress on this browser, so a reload (Facebook's browser drops pages when they switch apps to find a
// screenshot) picks up where they were instead of starting over. Same token; kept for 20 hours.
const PROGRESS_KEY = 'md_prescreen_progress';
type SavedProgress = {
   token: string;
   at: number;
   stage: 'question' | 'proof';
   index: number;
   questions: ScreenQuestion[];
   askProof: boolean;
   typed: Record<string, string>;
   uploaded: UploadedAnswer[];
   uploadedDocs: UploadedDoc[] | null;
   v2?: boolean;
   coached?: Record<string, Coached>;
   choices?: Record<string, MedicalChoice>;
   plannedFor?: string | null;
   /** The job the money questions were planned for (or tried): once per job. */
   moneyFor?: string | null;
   /** Income questions on: a reload picks up from the server's saved answers instead. */
   intake?: boolean;
};
const readProgress = (token: string | undefined): SavedProgress | null => {
   try {
      const saved = JSON.parse(window.localStorage.getItem(PROGRESS_KEY) ?? 'null') as SavedProgress | null;
      return saved && token && saved.token === token && Date.now() - saved.at < 20 * 3_600_000 && saved.questions?.length ? saved : null;
   } catch {
      return null;
   }
};
const writeProgress = (progress: SavedProgress | null) => {
   try {
      if (progress) window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
      else window.localStorage.removeItem(PROGRESS_KEY);
   } catch {
      // Storage blocked: a reload starts over, as before.
   }
};

const FixNote = ({ text }: { text: string }) => (
   <div
      className="flex gap-3 rounded-[16px] border-2 border-[#f5c451] bg-[#fff8e6] px-4 py-3 dark:border-[#8a6a1f] dark:bg-[#2a2210]"
      role="alert"
   >
      <span aria-hidden className="text-[22px] leading-none">
         🦛
      </span>
      <div className="flex min-w-0 flex-col gap-1">
         <p className="text-[15px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">Almost done! One thing to fix</p>
         <p className="text-[14px] font-medium leading-snug text-[#594d65] dark:text-[#d9cfe8]">{text}</p>
      </div>
   </div>
);

const card = 'flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card';
const fieldClass =
   'w-full rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 py-2.5 text-[16px] text-[#3b2f4a] placeholder:text-[#b3a9c2] focus:border-[#7661f9] focus:outline-none dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]';
const errorClass = 'text-center text-[14px] font-semibold text-[#c2410c]';

const baseType = (type: string) => type.split(';')[0].trim().toLowerCase();
const extensionFor = (type: string) => (type === 'video/webm' ? 'webm' : type === 'video/quicktime' ? 'mov' : 'mp4');

// ── Recording one answer ────────────────────────────────────────────────────────────────────────────

/**
 * mic: the choppy-audio test group it was recorded in (src/lib/micFilterTest.ts); missing = not in the test.
 * filter: the noise filter it was recorded with (missing = the phone's own camera app).
 */
type Clip = { video: Blob | null; audio: Blob | null; seconds: number; url: string | null; mic?: MicGroup | null; filter?: MicGroup };
type RecorderState = 'idle' | 'starting' | 'recording' | 'review';

/**
 * One question: Record → Stop → watch it back → Next (or record again). Records in the page when the
 * browser allows it; otherwise (some in-app browsers) the same button opens the phone's own camera.
 */
// HOOK income interview: exported so the interview's resume page records with the same recorder.
export function AnswerRecorder({
   busy,
   onUse,
   previewState,
   maxSeconds = MAX_SECONDS,
   useLabel = 'Next',
   onTypeInstead,
   unheard = null,
   neededIn = null,
   onHold,
   onStart,
   bare = false,
   keepKey
}: {
   /** This interview and question: words typed here survive a reload of the tab, and a lost recording is said. */
   keepKey?: string;
   /** An answer is being recorded, watched back or typed, and is not sent yet. */
   onHold?: (on: boolean) => void;
   /** No strip above the button before recording: the page says how long it may be. */
   bare?: boolean;
   /** They tapped Record. */
   onStart?: () => void;
   /** A required video, and the language: "I can't record this" answers their reason, with no skip (src/lib/videoExcuses.ts). */
   neededIn?: ExcuseLang | null;
   busy: boolean;
   onUse: (clip: Clip) => unknown;
   previewState?: RecorderState;
   maxSeconds?: number;
   /** "Use this one" after the AI's tip on this clip. */
   useLabel?: string;
   /** Camera won't work in this browser (Messenger / Facebook): they type the answer instead. */
   onTypeInstead?: (text: string) => void;
   /** Our AI made out no words in the last recording: what to say, right above the button they just tapped; twice = only the typing box. */
   unheard?: { text: string; typeOnly: boolean } | null;
}) {
   const typeOnly = Boolean(unheard?.typeOnly);
   const [state, setState] = useState<RecorderState>(previewState ?? 'idle');
   // The dark box opens from a short strip to the camera picture when they tap Record: bring the picture and the
   // button under it onto the screen, so nobody records with half the picture (and Stop) below the fold.
   const rootRef = useRef<HTMLDivElement>(null);
   const lastState = useRef(state);
   useEffect(() => {
      const wasIdle = lastState.current === 'idle';
      lastState.current = state;
      if (!wasIdle || state === 'idle') return;
      const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      rootRef.current?.scrollIntoView?.({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
   }, [state]);
   // "I couldn’t hear you" makes the card longer than a small phone: the button under it comes onto the screen.
   useEffect(() => {
      if (unheard) rootRef.current?.scrollIntoView?.({ block: 'end' });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when this recorder opens with it
   }, []);
   const [clip, setClip] = useState<Clip | null>(null);
   const [left, setLeft] = useState(maxSeconds);
   const [error, setError] = useState<string | null>(null);
   const [useCameraApp, setUseCameraApp] = useState(false);
   // The phone's own camera didn't open either (Messenger blocks it for some): never a dead end.
   const cameraApp = usePickerWatch();
   const [typing, setTyping] = useState(() => typeOnly || Boolean(keepKey && readKept<string>(`rec:${keepKey}`)));
   // The in-page camera never started (prompt ignored or stuck): offer the phone's camera or typing.
   const [stalled, setStalled] = useState(false);
   const canType = cameraApp.blocked || cameraBlockedHere || stalled;
   if (cameraApp.blocked) cameraBlockedHere = true;
   useEffect(() => {
      if (cameraApp.blocked) trackPrescreenStep('record_problem', { reason: 'picker_blocked' });
   }, [cameraApp.blocked]);
   const [typedText, setTypedText] = useKept(keepKey ? `rec:${keepKey}` : null, '');
   const lostClip = useLostFile(keepKey ? `rec-clip:${keepKey}` : null, state === 'review').lost;
   const [excuse, setExcuse] = useState<'list' | ExcuseId | null>(null);
   const [pushes, setPushes] = useState(0);
   const holds = state === 'recording' || (state === 'review' && !busy) || (typing && Boolean(typedText.trim()));
   useEffect(() => {
      onHold?.(holds);
      return () => onHold?.(false);
   }, [holds, onHold]);
   const [tooShort, setTooShort] = useState(false);
   const sendTyped = () => {
      if (typedText.trim().length < MIN_TYPED_INSTEAD) return setTooShort(true);
      setTooShort(false);
      const why = neededIn && pushes < TYPED_PUSHES ? excuseOf(typedText) : null;
      if (!why) {
         writeKept(keepKey ? `rec:${keepKey}` : null, null);
         return onTypeInstead?.(typedText.trim());
      }
      setPushes((n) => n + 1);
      return trackPrescreenStep('video_excuse', { excuse: why, how: 'typed' });
   };
   // 'starting' also covers reading the sound out of a finished clip: same hippo, different words.
   const [readingClip, setReadingClip] = useState(false);
   const liveRef = useRef<HTMLVideoElement>(null);
   const reviewRef = useRef<HTMLVideoElement>(null);
   // Each film a moment before it is needed: the camera one while they read the question, the send one once they record.
   usePreloadFilms(STORY_FILMS.camera, state === 'idle');
   usePreloadFilms(STORY_FILMS.send, state === 'recording' || (state === 'review' && !busy));
   // The send story covers the clip: don't let it keep talking underneath.
   useEffect(() => {
      if (busy) reviewRef.current?.pause();
   }, [busy]);
   const fileRef = useRef<HTMLInputElement>(null);
   // The recording in progress: finish() keeps the clip, cancel() throws it away (leaving the page).
   const session = useRef<{ finish: () => void; cancel: () => void } | null>(null);

   const dropClip = useCallback(() => {
      setClip((old) => {
         if (old?.url) URL.revokeObjectURL(old.url);
         return null;
      });
   }, []);

   useEffect(
      () => () => {
         session.current?.cancel();
      },
      []
   );

   const start = async () => {
      onStart?.();
      setError(null);
      dropClip();
      const pick = browserRecorder();
      const Ctor = audioContextCtor();
      if (useCameraApp || !pick || !Ctor || !navigator.mediaDevices?.getUserMedia) {
         setUseCameraApp(true);
         cameraApp.open(fileRef.current);
         return;
      }
      setReadingClip(false);
      setState('starting');
      // Opening the phone's sound takes up to a few hundred ms on a cheap Android, and the tap looked dead for that long: first "starting" is drawn.
      // Android keeps the right to play sound after a tap. An iPhone does not: there it is made inside the tap, before anything is awaited.
      if (/Android/i.test(navigator.userAgent)) await afterPaint();
      const ctx = new Ctor();
      // The choppy-audio test's group (null = test off, record as before), or the other filter after "I couldn't hear you".
      const { audio: micAudio, filter, group: mic } = micForRecording();
      void ctx.resume().catch(() => undefined);
      let stream: MediaStream;
      let timedOut = false;
      const stallTimer = window.setTimeout(() => {
         timedOut = true;
         void ctx.close().catch(() => undefined);
         trackPrescreenStep('record_problem', { reason: 'timeout' });
         setUseCameraApp(true);
         setStalled(true);
         setState('idle');
         setError('Your camera didn’t start. Use your phone’s camera, or type your answer.');
      }, CAMERA_START_TIMEOUT_MS);
      try {
         stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 640 } },
            audio: micAudio
         });
      } catch (err) {
         window.clearTimeout(stallTimer);
         if (timedOut) return;
         // Not allowed here (or no camera): the phone's own camera still works.
         trackPrescreenStep('record_problem', { reason: 'denied', error: err instanceof Error ? err.name : 'unknown' });
         void ctx.close().catch(() => undefined);
         setUseCameraApp(true);
         setState('idle');
         setError('Tap Record again to open your camera.');
         return;
      }
      window.clearTimeout(stallTimer);
      if (timedOut) {
         // Allowed after we gave up: free the camera; the next tap records here straight away.
         stream.getTracks().forEach((t) => t.stop());
         setUseCameraApp(false);
         return;
      }
      if (liveRef.current) {
         liveRef.current.srcObject = stream;
         void liveRef.current.play().catch(() => undefined);
      }

      try {
         record(stream, ctx, pick, mic, filter);
      } catch (err) {
         // The camera opened and this browser can't record it (no sound track, no recorder): the phone's own camera still can.
         trackPrescreenStep('record_problem', { reason: 'recorder_failed', error: err instanceof Error ? err.name : 'unknown' });
         stream.getTracks().forEach((t) => t.stop());
         if (liveRef.current) liveRef.current.srcObject = null;
         void ctx.close().catch(() => undefined);
         session.current = null;
         setUseCameraApp(true);
         setStalled(true);
         setState('idle');
         setError('This browser can’t record. Use your phone’s camera, or type your answer.');
      }
   };

   const record = (
      stream: MediaStream,
      ctx: AudioContext,
      pick: NonNullable<ReturnType<typeof browserRecorder>>,
      mic: MicGroup | null,
      filter: MicGroup
   ) => {
      // The sound, straight from the microphone, for the speech-to-text.
      const source = ctx.createMediaStreamSource(stream);
      const tap = ctx.createScriptProcessor(4096, 1, 1);
      const silent = ctx.createGain();
      silent.gain.value = 0;
      const chunks: Float32Array[] = [];
      tap.onaudioprocess = (e) => chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      source.connect(tap);
      tap.connect(silent);
      silent.connect(ctx.destination);

      const parts: Blob[] = [];
      const type = pick.mimeType;
      const recorder = new MediaRecorder(stream, pick.options);
      recorder.ondataavailable = (e) => {
         if (e.data.size) parts.push(e.data);
      };
      const startedAt = Date.now();
      const timer = window.setInterval(() => {
         const remaining = maxSeconds - Math.floor((Date.now() - startedAt) / 1000);
         setLeft(Math.max(0, remaining));
         if (remaining <= 0 && recorder.state === 'recording') recorder.stop();
      }, 250);
      let cancelled = false;
      recorder.onstop = () => {
         window.clearInterval(timer);
         stream.getTracks().forEach((t) => t.stop());
         tap.disconnect();
         source.disconnect();
         const rate = ctx.sampleRate;
         void ctx.close().catch(() => undefined);
         session.current = null;
         if (cancelled) return;
         const seconds = (Date.now() - startedAt) / 1000;
         if (seconds < MIN_SECONDS) {
            setError('Too short. Please answer the question.');
            setState('idle');
            return;
         }
         if (liveRef.current) liveRef.current.srcObject = null;
         const video = new Blob(parts, { type: baseType(type) });
         const samples = joinChunks(chunks);
         const url = URL.createObjectURL(video);
         // No sound, or only silence, came through the microphone tap: read it out of the clip instead.
         const heard = samples.some((v) => Math.abs(v) > 0.002);
         if (heard) {
            setClip({ video, audio: wavBlob(samples, rate), seconds, url, mic, filter });
            setState('review');
            return;
         }
         setReadingClip(true);
         setState('starting');
         void wavFromMediaFile(video).then((sound) => {
            setClip({ video, audio: sound?.wav ?? null, seconds, url, mic, filter });
            setState('review');
         });
      };
      const end = () => {
         if (recorder.state !== 'inactive') recorder.stop();
      };
      session.current = {
         finish: end,
         cancel: () => {
            cancelled = true;
            end();
         }
      };
      setLeft(maxSeconds);
      recorder.start(RECORDER_TIMESLICE_MS);
      setState('recording');
   };

   const stop = () => {
      if (liveRef.current) liveRef.current.srcObject = null;
      session.current?.finish();
   };

   const onFile = async (file: File | undefined) => {
      if (fileRef.current) fileRef.current.value = '';
      if (!file) return;
      setError(null);
      const type = baseType(file.type);
      if (!file.size || (type && !/^(video|audio)\//.test(type))) {
         setState('idle');
         return setError(file.size ? 'That is not a video. Please record one.' : 'That video is empty. Please record it again.');
      }
      setReadingClip(true);
      setState('starting');
      const sound = await wavFromMediaFile(file);
      const video = VIDEO_TYPES.includes(type) && file.size <= MAX_VIDEO_BYTES ? file : null;
      if (!sound && !video) {
         setError(
            file.size > MAX_VIDEO_BYTES
               ? 'That clip is too big. Keep it under 20 seconds and try again.'
               : 'We can’t open that video. Please record it again.'
         );
         setState('idle');
         return;
      }
      if (sound && sound.seconds < MIN_SECONDS) {
         setError('Too short. Please answer the question.');
         setState('idle');
         return;
      }
      setClip({ video, audio: sound?.wav ?? null, seconds: sound?.seconds ?? 0, url: URL.createObjectURL(file) });
      setState('review');
   };

   return (
      <div className="flex scroll-mb-3 flex-col gap-4" ref={rootRef}>
         {/* Before recording the dark box is a short strip, so "Record my answer" is on the screen without scrolling.
             It opens to the full camera picture the moment they tap. */}
         <div
            className={`relative mx-auto w-full overflow-hidden rounded-[18px] bg-[#1b1230] ${
               // The picture also fits a short screen (never under 200 px wide), so "Say:" and Stop stay in sight.
               state === 'idle' ? 'max-w-[300px]' : 'aspect-[3/4] max-w-[max(200px,min(300px,calc((100dvh_-_250px)_*_0.75)))]'
            } ${typeOnly || ((excuse || bare) && state === 'idle') ? 'hidden' : ''}`}
         >
            {state === 'review' && clip?.url ? (
               <video className="size-full object-cover" controls playsInline ref={reviewRef} src={clip.url} />
            ) : (
               <video
                  className={`size-full -scale-x-100 object-cover ${state === 'recording' ? '' : 'opacity-0'} ${state === 'idle' ? 'absolute inset-0' : ''}`}
                  muted
                  playsInline
                  ref={liveRef}
               />
            )}
            {state === 'idle' ? (
               // In the normal flow, so larger text makes the strip taller and never cuts the words.
               // It looks like the camera and was tapped like one (9 people): a tap does what the button under it does. Screen readers get that button.
               <button
                  aria-hidden="true"
                  className="relative flex min-h-[52px] w-full touch-manipulation items-center justify-center gap-2.5 px-3 py-2 text-center text-[#cfc6dd] active:brightness-125"
                  data-testid="camera-strip"
                  onClick={() => {
                     if (!typing && !excuse) void start();
                  }}
                  tabIndex={-1}
                  type="button"
               >
                  <span className="text-[26px] leading-none">🎥</span>
                  <span className="text-[14px] font-semibold">Up to {maxSeconds} seconds</span>
               </button>
            ) : null}
            {state === 'starting' ? (
               <div className="absolute inset-0 flex items-center justify-center bg-[#1b1230] px-4">
                  <HippoStory caption={readingClip ? 'Getting your video ready…' : undefined} kind="camera" />
               </div>
            ) : null}
            {state === 'review' && busy ? (
               <div className="absolute inset-0 flex items-center justify-center bg-[#1b1230] px-4">
                  <HippoStory kind="send" />
               </div>
            ) : null}
            {state === 'recording' ? (
               <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[13px] font-bold text-white">
                  <span className="size-2.5 animate-pulse rounded-full bg-red-500" />
                  {left}s
               </div>
            ) : null}
         </div>

         <input
            accept="video/*"
            capture="user"
            className="hidden"
            onChange={(e) => void onFile(e.target.files?.[0])}
            ref={fileRef}
            type="file"
         />
         {error ? <p className={errorClass} role="alert">{error}</p> : null}
         {unheard && state !== 'review' ? (
            <div
               className="rounded-[14px] bg-[#fff6e0] px-4 py-3 text-[16px] font-bold leading-[22px] text-[#5a4300] dark:bg-[#2e2512] dark:text-[#f3dfa8]"
               role="status"
            >
               {typeOnly ? '✍️' : '🔇'} {unheard.text}
            </div>
         ) : null}

         {lostClip && state === 'idle' && !typing ? (
            <p className="text-[15px] font-semibold leading-[20px] text-[#8a5a00] dark:text-[#f5c542]" data-testid="lost-recording" role="status">
               The page was loaded again. Please record this answer again.
            </p>
         ) : null}
         {typing && onTypeInstead ? (
            <div className="flex flex-col gap-3">
               {typeOnly ? null : <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">Type your answer instead ✍️</p>}
               <textarea
                  aria-label="Your answer"
                  className={`${fieldClass} min-h-[140px] resize-none`}
                  maxLength={MAX_TEXT}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder="Write 2–3 sentences, like you would say it"
                  value={typedText}
               />
               {tooShort && typedText.trim().length < MIN_TYPED_INSTEAD ? (
                  <p className="text-[15px] font-bold leading-[21px] text-[#c2410c] dark:text-[#ffb38a]" role="alert">
                     {typedText.trim() ? 'Please write a little more.' : 'Please write your answer first.'}
                  </p>
               ) : null}
               {neededIn && pushes > 0 ? (
                  <p className="text-[15px] font-bold leading-[21px] text-[#7a4b00] dark:text-[#ffd79a]" role="alert">
                     {EXCUSE_COPY.typed[neededIn]}
                  </p>
               ) : null}
               <PrimaryButton busy={busy} disabled={busy} onClick={sendTyped}>
                  {useLabel}
               </PrimaryButton>
               {typeOnly ? null : <GhostButton onClick={() => setTyping(false)}>Try the camera again</GhostButton>}
            </div>
         ) : null}

         {neededIn && excuse && !typing && state === 'idle' ? (
            <VideoExcuseHelp
               lang={neededIn}
               onPick={(id) => {
                  setExcuse(id);
                  if (id !== 'list') trackPrescreenStep('video_excuse', { excuse: id, how: 'tapped' });
               }}
               onRecord={() => setExcuse(null)}
               picked={excuse}
            />
         ) : null}
         {!typing && !excuse && (state === 'idle' || state === 'starting') ? (
            <PrimaryButton busy={state === 'starting'} disabled={state === 'starting'} onClick={() => void start()}>
               {stalled && useCameraApp ? 'Use my phone’s camera' : unheard ? 'Record again' : 'Record my answer'}
            </PrimaryButton>
         ) : null}
         {/* Only once even the phone's own camera didn't open: a video answer stays the normal way. */}
         {!typing && !excuse && onTypeInstead && state === 'idle' && canType ? (
            <GhostButton onClick={() => setTyping(true)}>Camera won’t open? Type your answer instead</GhostButton>
         ) : null}
         {neededIn && !typing && !excuse && state === 'idle' && !canType ? (
            <GhostButton onClick={() => setExcuse('list')}>{EXCUSE_COPY.link[neededIn]}</GhostButton>
         ) : null}
         {state === 'recording' ? (
            <PrimaryButton className="!bg-[#e5484d] !shadow-[0_4px_0_#b3261e]" onClick={stop}>
               Stop
            </PrimaryButton>
         ) : null}
         {state === 'review' ? (
            <>
               {useLabel === 'Next' ? (
                  <SlideAcross
                     busy={busy}
                     button="Send my video"
                     disabled={!clip}
                     doing="Sending your video…"
                     label="Slide to send your video"
                     onGo={() => clip && onUse(clip)}
                     onTry={(end) => trackPrescreenStep('video_slide', { at: 'question', end })}
                  />
               ) : (
                  // "Use this one", after the AI's tip: a choice next to "Record again", and the clip is up already.
                  <PrimaryButton busy={busy} disabled={busy || !clip} onClick={() => clip && onUse(clip)}>
                     {busy ? 'Sending…' : useLabel}
                  </PrimaryButton>
               )}
               {busy ? null : (
                  <GhostButton
                     onClick={() => {
                        dropClip();
                        setState('idle');
                     }}
                  >
                     Record again
                  </GhostButton>
               )}
            </>
         ) : null}
      </div>
   );
}

/**
 * pre_screening_start, saying the page can show v2. A database without the v2 migration has no p_caps
 * argument: ask again without it, so this page never closes pre-screening there.
 */
const startRpc = async (args: { p_name: string | null; p_ref: string | null; p_browser: string | null }) => {
   const client = getSupabaseBrowserClient();
   const first = await client.rpc('pre_screening_start', { ...args, p_caps: PRESCREEN_CAPS });
   if (first.error && /PGRST202|p_caps|pre_screening_start|function/i.test(`${first.error.code ?? ''} ${first.error.message}`)) {
      return client.rpc('pre_screening_start', args);
   }
   return first;
};

/** How long the first record screen waits to hear whether the sound test comes first. Asked when the page opens, so mostly known by then. */
const SOUND_ANSWER_WAIT_MS = 4000;

// ── The page ────────────────────────────────────────────────────────────────────────────────────────

export default function PreScreeningPage({ preview }: { preview?: ScreenPreview }) {
   // The choppy-audio test's switch (src/lib/micFilterTest.ts): asked once; off until the server says on.
   useEffect(() => {
      if (!preview) loadMicFilterTest();
   }, [preview]);
   // The sound test before the first video (src/lib/soundTest.ts): due once per visit, only when the server says on.
   // null = not known yet: the record screen waits for it, so it never turns into the test under their finger.
   const [soundDue, setSoundDue] = useState<boolean | null>(preview ? Boolean(preview.sound) : null);
   useEffect(() => {
      if (preview) return undefined;
      const slow = window.setTimeout(() => setSoundDue((due) => due ?? false), SOUND_ANSWER_WAIT_MS);
      void loadSoundTest().then((on) => setSoundDue((due) => due ?? on));
      return () => window.clearTimeout(slow);
   }, [preview]);
   const { code } = useParams<{ code?: string }>();
   const ref = code ?? new URLSearchParams(window.location.search).get('ref') ?? '';
   // Data privacy consent (switch privacy_consent): once, before the first question. Off / unknown = today's page.
   const privacy = usePrivacyConsent(!preview);
   const [stage, setStage] = useState<ScreenStage>(preview?.stage ?? 'loading');
   // Counts "Try again" after no signal.
   const [attempt, setAttempt] = useState(0);
   const [name, setName] = useKept('screen:name', '');
   const nameInput = useRef<HTMLInputElement>(null);
   const [token, setToken] = useState<string | null>(null);
   const [videos, setVideos] = useState<ScreenVideo[]>(preview ? SAMPLE_VIDEOS : []);
   const [videoIndex, setVideoIndex] = useState(0);
   const [questions, setQuestions] = useState<ScreenQuestion[]>(preview ? [...SAMPLE_QUESTIONS, ...SAMPLE_V2] : []);
   const [index, setIndex] = useState(preview?.question ?? 0);
   // Videos that played to the end (counted for the team; nobody has to finish one).
   const [watched, setWatched] = useState<Set<string>>(new Set());
   const [uploaded, setUploaded] = useState<UploadedAnswer[]>([]);
   const [docs, setDocs] = useState<File[]>([]);
   const [uploadedDocs, setUploadedDocs] = useState<UploadedDoc[] | null>(null);
   // prescreen_config.proof = false: no proof-of-income step here (journey v2 asks for it after sign-up).
   const [askProof, setAskProof] = useState(true);
   const docInput = useRef<HTMLInputElement>(null);
   const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   // Typed answers per question id, kept while they move through the questions (and saved, see PROGRESS_KEY).
   const [typed, setTyped] = useState<Record<string, string>>(
      preview?.coach ? { purpose: 'For my bills this month' } : preview?.med ? { medical: 'My mother has diabetes' } : {}
   );
   // v2 (lib/prescreenV2.ts): the server added the job + medical questions to this one.
   const [v2, setV2] = useState(Boolean(preview));
   // The one hint each typed answer can get, with the first try (both are sent).
   // A stopped send: which question (or 'proof') to fix, the plain reason, and "fixing" = after it, go to the
   // next unanswered one and send, instead of walking every question again.
   const [fixNote, setFixNote] = useState<{ q: string; text: string } | null>(
      preview?.fix ? { q: 'job_photo1', text: 'Your photo at work didn’t reach us. Take it again, then tap Next.' } : null
   );
   const [fixing, setFixing] = useState(false);
   // Picked up saved answers (another phone, a cleared page): Next skips what's already answered.
   const [resumed, setResumed] = useState(false);
   const [afterVideos, setAfterVideos] = useState<'question' | 'proof' | 'intake'>('question');
   // Income questions: offered by the start call; the saved answers + reads; the phone's view of the end.
   const [intakeOffered, setIntakeOffered] = useState(false);
   // HOOK income interview: on only when the start reply says so (prescreen_config.interview); off = never mounted.
   const [interviewOn, setInterviewOn] = useState(false);
   // HOOK proof required: the send was refused without readable proof → the income step asks only for it.
   const [needProof, setNeedProof] = useState(false);
   const [intakeBoot, setIntakeBoot] = useState<IntakeBoot | null>(null);
   const [intakeResult, setIntakeResult] = useState<IntakeFinish | null>(null);
   const intakeEnd = useRef<IntakeFinish | null>(null);
   // Picked up with every income card answered: the income part opens at its end (statement step, interview).
   const [intakeAtEnd, setIntakeAtEnd] = useState(false);
   // Their earlier answers are gone (20 hours): said on the first screen, never a silent new start.
   const [ranOut, setRanOut] = useState(false);
   const [coached, setCoached] = useState<Record<string, Coached>>(
      preview?.coach
         ? { purpose: { first: 'For my bills this month', hint: 'Tell us which bills, like electricity or rent, so we understand.' } }
         : {}
   );
   const [choices, setChoices] = useState<Record<string, MedicalChoice>>({});
   // The tips on the record screen: until their first tap on Record (kept for this browser tab).
   const [readyToRecord, setReadyToRecord] = useState(() => {
      if (preview) return new URLSearchParams(window.location.search).get('ready') !== '1';
      try {
         return window.sessionStorage.getItem('moodeng_record_ready') === '1';
      } catch {
         return false;
      }
   });
   const markReadyToRecord = () => {
      setReadyToRecord(true);
      try {
         window.sessionStorage.setItem('moodeng_record_ready', '1');
      } catch {
         // fine: it just shows again next time
      }
   };
   // v2 medical as the tap-the-hippo game; it writes the same plain answer into `typed`.
   const [gamingPick, setGamingPick] = useState<GamingPick>(EMPTY_GAMING);
   const [passPick, setPassPick] = useState<PassPick>(preview?.agent ? SAMPLE_PASS : EMPTY_PASS);
   const [medPick, setMedPick] = useState<MedicalPick>(
      preview?.med
         ? {
              ...EMPTY_MEDICAL,
              who: 'family',
              relation: 'Mother',
              parts: ['Kidneys', 'Blood / all over'],
              conditions: ['Kidneys: Kidney failure / dialysis', 'Blood / all over: Diabetes / sugar'],
              since: 'A year or more',
              doctor: 'Sometimes',
              medicine: 'Yes, every month',
              future: 'monthly',
              futureAmount: '₱1,000–3,000',
              payer: 'Me',
              confirmed: true
           }
         : EMPTY_MEDICAL
   );
   // The job the follow-ups were made for (same job after Back = no new questions).
   const [plannedFor, setPlannedFor] = useState<string | null>(preview ? 'farmer' : null);
   const [moneyFor, setMoneyFor] = useState<string | null>(null);
   const [useAlt, setUseAlt] = useState<Record<string, boolean>>({});
   // LivePhoto reports "time's up" so the hero can show the alarm-clock hippo.
   const [photoExpired, setPhotoExpired] = useState<Record<string, boolean>>({});
   const markPhotoExpired = useCallback(
      (id: string, expired: boolean) => setPhotoExpired((prev) => (Boolean(prev[id]) === expired ? prev : { ...prev, [id]: expired })),
      []
   );
   const [coeFile, setCoeFile] = useState<File | null>(null);
   const lostFile = useLostFile('screen:file', coeFile !== null || (docs.length > 0 && !uploadedDocs)).lost;
   const lostFileLine = (
      <p className="text-[15px] font-semibold leading-[20px] text-[#8a5a00] dark:text-[#f5c542]" data-testid="lost-file" role="status">
         The page was loaded again. Please pick your file again.
      </p>
   );
   // The AI's tip on an uploaded document (once per question): they send a different one or go on anyway.
   // The AI's tip on a recorded answer (once per question): record again, or use this one.
   const [clipTip, setClipTip] = useState<Record<string, { hint: string; clip: Clip | null; answer: UploadedAnswer }>>(
      preview?.coach
         ? {
              intro: {
                 hint: 'It’s a bit hard to hear you — a quieter spot would really help.',
                 clip: null,
                 answer: { q: 'intro', video: null, audio: null, seconds: 0 }
              }
           }
         : {}
   );
   // Our AI made out no words in the intro: once = record again (with the other noise filter), twice =
   // type it. `answer` = the last recording, kept with what they type so the team can listen.
   const [unheard, setUnheard] = useState<Record<string, { times: number; answer: UploadedAnswer; hard?: boolean }>>(
      preview?.unheard ? { intro: { times: preview.unheard, answer: { q: 'intro', video: null, audio: null, seconds: 0 } } } : {}
   );
   const [docTip, setDocTip] = useState<Record<string, { path: string; mime: string; hint: string }>>(
      preview?.coach
         ? {
              work_permit: {
                 path: '',
                 mime: 'image/jpeg',
                 hint: 'This permit ended in September 2026. Please send your new permit, with the end date showing.'
              }
           }
         : {}
   );
   const coeInput = useRef<HTMLInputElement>(null);
   // Messenger on Android may block the photo picker: notice it and offer the camera / a skip (PickerHelp).
   const proofPicker = usePickerWatch();
   const coePicker = usePickerWatch();
   const proofCamera = useRef<HTMLInputElement>(null);
   const coeCamera = useRef<HTMLInputElement>(null);
   const { locale } = useLocalization();
   // Before the income questions and papers: what a first loan usually is, then the agreement they sign. Not on the way
   // back in to fix a stopped send.
   const { deal, done: dealDone } = useFirstLoanDeal(!preview && Boolean(token) && Boolean(intakeBoot));
   const dealDue = stage === 'intake' && Boolean(intakeBoot) && !needProof && !error && deal !== null;
   // The same answer, earlier: one small line above the tips on the first record screen, so they know what the loan is before the first
   // video. Only when it was asked at all. Dev preview: a sample rate (&amount=0 hides it, &amount=wait keeps the room).
   const readyDeal: LoanLineAnswer = preview
      ? previewLoanDeal(new URLSearchParams(window.location.search).get('amount'))
      : intakeBoot
        ? deal
        : null;

   const userId = useSelector((state: RootState) => state.auth?.user?.id);
   useEffect(() => {
      if (preview || !token) return;
      if (stage === 'done') {
         writeResumeMark(null);
         return writeProgress(null);
      }
      // Past the videos: a reload goes back to where they were, not to the videos (resumeMark.ts).
      if (stage === 'question' || stage === 'proof' || stage === 'intake' || stage === 'intake_end') markPastVideos(token, userId);
      if (stage !== 'question' && stage !== 'proof') return;
      writeProgress({
         token,
         at: Date.now(),
         stage,
         index,
         questions,
         askProof,
         typed,
         uploaded,
         uploadedDocs,
         v2,
         coached,
         choices,
         plannedFor,
         moneyFor,
         ...(intakeBoot ? { intake: true } : {})
      });
   }, [
      preview,
      token,
      stage,
      index,
      questions,
      askProof,
      typed,
      uploaded,
      uploadedDocs,
      v2,
      coached,
      choices,
      plannedFor,
      moneyFor,
      intakeBoot,
      userId
   ]);

   // Saved on the server as they go (pre_screening_save): proof files and videos watched.
   useEffect(() => {
      if (!preview && token && uploadedDocs) saveDraft(token, { docs: uploadedDocs });
   }, [preview, token, uploadedDocs]);
   useEffect(() => {
      if (!preview && token && watched.size) saveDraft(token, { videos: watched.size });
   }, [preview, token, watched.size]);

   // One analytics event per screen they reach, so we see which step people stop at.
   const stepKey = stage === 'question' ? `q:${questions[index]?.id ?? index}` : dealDue ? 'before_papers' : stage;
   useEffect(() => {
      if (preview || stage === 'loading') return;
      const q = stage === 'question' ? questions[index] : undefined;
      trackPrescreenStep(stepKey, {
         v2,
         index,
         of: questions.length,
         kind: q?.kind ?? null,
         category: (questions.find((x) => x.kind === 'job') as { category?: string } | undefined)?.category ?? null
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per screen
   }, [stepKey]);

   const authUser = useSelector((state: RootState) => state.auth.user);
   const isAuthChecked = useSelector((state: RootState) => state.auth.isAuthChecked);
   const queryClient = useQueryClient();
   const signedIn = Boolean(authUser?.id);
   // A link with a code already says who invited them: sign-up does not offer the code link again.
   useEffect(() => {
      if (ref && !preview) markCodeStepDone();
   }, [ref, preview]);
   // First "About you" and "Just you", once per person, when they have an account (most answered right after making it).
   const firstQuestions = useFirstQuestions(!preview);
   // The job they already gave at loan request (users.profession) fills in "What is your job?" once.
   // Only a starting value: empty or wrong, they just type, nothing waits on it.
   const jobPrefilled = useRef(false);
   useEffect(() => {
      const q = stage === 'question' ? questions[index] : undefined;
      const saved = authUser?.profession?.trim();
      if (jobPrefilled.current || !q || q.kind !== 'job' || !saved) return;
      jobPrefilled.current = true;
      setTyped((prev) => (prev[q.id]?.trim() ? prev : { ...prev, [q.id]: saved.slice(0, 80) }));
   }, [stage, index, questions, authUser?.profession]);

   useEffect(() => {
      if (preview || !isAuthChecked) return;
      // Account + Facebook come first now: someone signed out makes their account, then comes back.
      if (!authUser?.id) {
         markPrescreenPath();
         if (ref) parkTeamCode(ref);
         setStage('signup');
         return;
      }
      let gone = false;
      void (async () => {
         markPrescreenPath();
         await joinPrescreenPath();
         const path = await readPrescreenPath().catch(() => null);
         if (gone) return;
         if (!path) return setStage('offline');
         if (!path.on_path || path.decision === 'not_fit') return setStage('notneeded');
         if (path.decision === 'good') return setStage('good');
         if (path.status && path.status !== 'none' && path.status !== 'open') return setStage('waiting');
         if (!authUser.hasVerifiedContact) return setStage('facebook');
         setName((current) => current || authUser.displayName || '');
         startForm();
      })();
      return () => {
         gone = true;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [preview, isAuthChecked, authUser?.id, authUser?.hasVerifiedContact, attempt]);

   // Typed or tapped on a question and not sent: kept for this tab, so a page that reloads itself loses nothing.
   useEffect(() => {
      if (!token || preview) return;
      writeKept(`screen:${token}`, { typed, choices, medPick, passPick, gamingPick } satisfies ScreenKept);
   }, [token, preview, typed, choices, medPick, passPick, gamingPick]);
   /** What this tab still had for that interview: the taps go back on the pictures, the words and choices are returned. */
   const bringBack = (link: string): Pick<ScreenKept, 'typed' | 'choices'> => {
      const kept = readKept<ScreenKept>(`screen:${link}`);
      if (!kept) return { typed: {}, choices: {} };
      setMedPick(kept.medPick);
      setPassPick(kept.passPick);
      setGamingPick(kept.gamingPick);
      return { typed: Object.fromEntries(Object.entries(kept.typed).filter(([, words]) => words.trim())), choices: kept.choices };
   };

   const tryAgain = () => {
      setStage('loading');
      setAttempt((n) => n + 1);
   };

   // The questions: resume this browser's progress, or load them to start.
   const startForm = () => {
      const saved = readPreScreening();
      const progress = readProgress(saved?.token);
      if (progress && !progress.intake) {
         setToken(progress.token);
         setQuestions(progress.questions);
         setAskProof(progress.askProof);
         const kept = bringBack(progress.token);
         setTyped({ ...(progress.typed ?? {}), ...kept.typed });
         setUploaded(progress.uploaded ?? []);
         setUploadedDocs(progress.uploadedDocs ?? null);
         setV2(progress.v2 === true);
         setCoached(progress.coached ?? {});
         setChoices({ ...(progress.choices ?? {}), ...kept.choices });
         setPlannedFor(progress.plannedFor ?? null);
         setMoneyFor(progress.moneyFor ?? null);
         setIndex(Math.min(progress.index, progress.questions.length - 1));
         setStage(progress.stage);
         return;
      }
      // They already started this interview on this phone and the page reloaded (the phone dropped it while
      // they picked a file, or a new version loaded): straight back to where they were. No name box, no
      // videos again. The answers come from the server, as after a tap on Start.
      const mark = saved && !saved.done ? readResumeMark(saved.token, userId) : null;
      if (mark) {
         setName(mark.name);
         trackPrescreenStep('resume', { past_videos: mark.pastVideos });
         // Never leave them on the loading screen: anything unexpected shows the first screen.
         void begin(mark).catch(() => {
            setBusy(false);
            loadIntro();
         });
         return;
      }
      if (saved && !saved.done && answersRanOut(saved.token, userId)) setRanOut(true);
      loadIntro();
   };

   // The first screen: what is coming, their name, Start.
   const loadIntro = () => {
      void startRpc({ p_name: null, p_ref: null, p_browser: null }).then(({ data, error: rpcError }) => {
         const res = data as {
            status?: string;
            video?: string;
            videos?: ScreenVideo[];
            questions?: ScreenQuestion[];
            proof?: boolean;
            v2?: boolean;
            intake?: boolean;
            interview?: boolean; // HOOK income interview
         } | null;
         if (rpcError) return setStage('offline');
         if (res?.status !== 'ready') return setStage('closed');
         setVideos(videosOf(res));
         setAskProof(res.proof !== false);
         setQuestions(res.questions ?? []);
         setV2(res.v2 === true);
         setIntakeOffered(res.intake === true);
         setInterviewOn(res.interview === true); // HOOK income interview
         setStage('intro');
      });
   };

   // `resume` = picked up by itself after a reload (startForm), with the name they typed the first time.
   const begin = async (resume?: ResumeMark) => {
      if (preview) return setStage('video');
      setBusy(true);
      setError(null);
      const { browser, os } = describeBrowser();
      const startName = resume?.name ?? name;
      const { data, error: rpcError } = await startRpc({ p_name: startName, p_ref: ref || null, p_browser: `${browser} · ${os}` });
      setBusy(false);
      const res = data as {
         status?: string;
         token?: string;
         video?: string;
         videos?: ScreenVideo[];
         questions?: ScreenQuestion[];
         proof?: boolean;
         v2?: boolean;
         draft?: UploadedAnswer[];
         draft_docs?: UploadedDoc[] | null;
         draft_videos?: number | null;
         intake?: boolean;
         interview?: boolean; // HOOK income interview
         draft_intake?: IntakeBoot['answers'] | null;
         intake_reads?: IntakeBoot['reads'] | null;
      } | null;
      // Picking up by itself failed: show the first screen, as a reload always did before.
      if (resume && (rpcError || (res?.status !== 'open' && res?.status !== 'sent'))) return loadIntro();
      if (rpcError)
         return setError(/bad_name/.test(rpcError.message) ? 'Please type your name.' : 'Could not start. Check your connection and tap Start again.');
      if (res?.status === 'busy') return setStage('busy');
      if (res?.status === 'sent') return setStage('waiting');
      if (res?.status !== 'open' || !res.token) return setStage('closed');
      savePreScreening(res.token, false);
      // The server no longer had that interview (20 hours) and gave a new, empty one: say so on the first screen.
      if (resume && res.token !== resume.token) {
         setRanOut(true);
         return loadIntro();
      }
      setToken(res.token);
      // First of all: also with nothing on the server yet (their very first answer), what this tab had is back.
      const kept = bringBack(res.token);
      setTyped((prev) => ({ ...prev, ...kept.typed }));
      // Remember the start on this phone, so a reload comes straight back in. "Past the videos" only counts
      // for the same interview (the server starts a new one after 20 hours).
      const pastVideos = resume?.token === res.token && resume.pastVideos;
      const before = readResumeMark(res.token, userId);
      if (userId) writeResumeMark(nextResumeMark(before, res.token, userId, startName));
      const list = videosOf(res);
      setAskProof(res.proof !== false);
      setVideos(list);
      setVideoIndex(0);
      setQuestions(res.questions ?? []);
      setV2(res.v2 === true);
      const boot: IntakeBoot | null = res.intake ? { answers: res.draft_intake ?? {}, reads: res.intake_reads ?? {} } : null;
      setIntakeOffered(Boolean(boot));
      setInterviewOn(Boolean(boot) && res.interview === true); // HOOK income interview
      setIntakeBoot(boot);
      if (boot) void loadIntakePictures(); // HOOK intake pictures: asked now, so the first income card already knows
      // Picked up with every income card answered: don't send them through the cards again after medical. The
      // statement step and the follow-up interview come after the cards: unless this phone knows they are done too,
      // the income part opens at its end and goes on from there (each says by itself when nothing is left to ask).
      const doneWhy = boot ? notYetReason(visibleAnswers(boot.answers, boot.reads)) : null;
      const cardsDone = boot !== null && !firstOpenCard(boot.answers, boot.reads);
      const doneBefore: IntakeFinish | null =
         cardsDone && (doneWhy !== null || before?.pastIncome) ? { notYet: doneWhy !== null, notYetReason: doneWhy } : null;
      setIntakeAtEnd(cardsDone && !doneBefore);
      setIntakeResult(doneBefore);
      intakeEnd.current = doneBefore;
      const draft = Array.isArray(res.draft) ? res.draft : [];
      // The videos they had played to the end before the reload still count for the team.
      const watchedBefore = new Set(list.slice(0, Math.max(0, res.draft_videos ?? 0)).map((v) => v.id));
      if (!draft.length) {
         if (pastVideos) setWatched(watchedBefore);
         return setStage(list.length && !pastVideos ? 'video' : 'question');
      }

      // Their answers were saved as they went: pick up where they left off.
      const qs = res.questions ?? [];
      const answers = draft.map((a) => ({ ...a, video: a.video ?? null, audio: a.audio ?? null, seconds: a.seconds ?? 0 }));
      const docsBack = Array.isArray(res.draft_docs) ? res.draft_docs : null;
      const proofFirst = res.proof !== false && !docsBack;
      setUploaded(answers);
      setUploadedDocs(docsBack);
      setTyped({
         ...Object.fromEntries(answers.filter((a) => typeof a.text === 'string').map((a) => [a.q, a.text as string])),
         ...kept.typed
      });
      setChoices({ ...Object.fromEntries(answers.filter((a) => a.choice).map((a) => [a.q, a.choice as MedicalChoice])), ...kept.choices });
      const job = answers
         .find((a) => qs.find((q) => q.id === a.q)?.kind === 'job')
         ?.text?.trim()
         .toLowerCase();
      if (job && qs.some((q) => /^job_q/.test(q.id))) setPlannedFor(job);
      if (job && qs.some((q) => /^money_q/.test(q.id))) setMoneyFor(job);
      setResumed(true);
      const gap = qs.findIndex((q) => !isAnswered(q, answers, true));
      const at = gap >= 0 ? gap : Math.max(0, qs.length - 1);
      const beforeMedical = gap < 0 || qs[gap].kind === 'medical';
      const next: 'question' | 'proof' | 'intake' =
         proofFirst && beforeMedical ? 'proof' : boot && beforeMedical && !doneBefore ? 'intake' : 'question';
      setIndex(at);
      setAfterVideos(next);
      if ((res.draft_videos ?? 0) >= list.length) {
         setWatched(new Set(list.map((v) => v.id)));
         return setStage(next);
      }
      if (pastVideos) {
         setWatched(watchedBefore);
         return setStage(next);
      }
      setStage(list.length ? 'video' : next);
   };

   const finish = async (answers: UploadedAnswer[], proof: UploadedDoc[]) => {
      setStage('sending');
      // An answer that is still on this phone goes first: the server checks what it has.
      await savesSettled();
      const { error: rpcError } = await getSupabaseBrowserClient().rpc('pre_screening_submit', {
         p_token: token,
         p_watched: videos.every((v) => watched.has(v.id)),
         p_files: answers,
         p_docs: proof,
         p_videos: videos.filter((v) => watched.has(v.id)).length
      });
      if (rpcError) {
         // HOOK proof required: no readable proof yet → the proof ask (never an error screen).
         if (intakeBoot && token && isNoProof(rpcError)) {
            setError(null);
            setIntakeResult(null);
            intakeEnd.current = null;
            setNeedProof(true);
            setStage('intake');
            return;
         }
         const { problem, q } = sendProblemOf(rpcError);
         // Never got there: a real connection problem, so say that.
         if (problem === 'network' || !token) {
            setError(
               askProof
                  ? 'Could not send. Check your connection and try again.'
                  : 'Could not send. Check your connection and tap Next again.'
            );
            setStage(askProof ? 'proof' : 'question');
            return;
         }
         // The server stopped it and says which answer: explain it plainly (AI, else our words), bring the
         // question list in line with the server's, and take them straight to that one.
         const help = await sendHelp(token, problem, q, locale);
         const list: ScreenQuestion[] = help?.questions
            ? help.questions.map((sq) => ({ ...(questions.find((x) => x.id === sq.id) ?? {}), ...(sq as ScreenQuestion) }))
            : questions;
         const target = help?.q ?? q;
         const at = target && target !== 'proof' ? list.findIndex((x) => x.id === target) : -1;
         const kind = target === 'proof' ? 'proof' : at >= 0 ? (list[at].kind ?? 'video') : null;
         const text = help?.message || sendFallback(problem, kind);
         setQuestions(list);
         setError(null);
         if (at >= 0) {
            // A file that never arrived is redone; a missing answer is answered for the first time.
            const kept = answers.filter((a) => a.q !== target);
            setUploaded(kept);
            saveDraft(token, { drop: target });
            setFixNote({ q: list[at].id, text });
            setFixing(true);
            setIndex(at);
            setStage('question');
            return;
         }
         // Income questions: the uploads live on the cards, so the fix is made there (Back to the upload card).
         if ((target === 'proof' || problem === 'bad_docs') && intakeBoot) {
            setError(text);
            setIntakeResult(null);
            intakeEnd.current = null;
            setStage('intake');
            return;
         }
         if (target === 'proof' || problem === 'bad_docs') {
            // The server could not use the files it has: they go up fresh.
            forgetKept(docs);
            setUploadedDocs(null);
            setFixNote({ q: 'proof', text });
            setFixing(true);
            setStage('proof');
            return;
         }
         setError(text);
         setStage(askProof ? 'proof' : 'question');
         return;
      }
      setFixNote(null);
      setFixing(false);
      if (token) savePreScreening(token, true);
      void queryClient.invalidateQueries({ queryKey: ['prescreen-path'] });
      setStage(intakeEnd.current ? 'intake_end' : signedIn ? 'waiting' : 'done');
   };

   const addDocs = (list: FileList | null) => {
      // Copy the files out BEFORE clearing the input: the FileList is live, and clearing the input
      // empties it — every pick was silently dropped (George's test, 2026-11-17).
      const picked = list ? Array.from(list) : [];
      if (docInput.current) docInput.current.value = '';
      if (!picked.length) return;
      setError(null);
      const bad = picked.find((f) => !DOC_TYPES.has(f.type));
      const big = picked.find((f) => f.size > MAX_DOC_BYTES);
      if (bad) setError('Please send a photo (JPG or PNG) or a PDF.');
      else if (big) setError('That file is too big. Send a screenshot instead.');
      const good = picked.filter((f) => DOC_TYPES.has(f.type) && f.size <= MAX_DOC_BYTES);
      // Never drop files quietly.
      if (docs.length + good.length > MAX_DOCS) setError(`You can add ${MAX_DOCS} files here. We took the first ${MAX_DOCS}.`);
      setDocs((prev) => [...prev, ...good].slice(0, MAX_DOCS));
      setUploadedDocs(null);
   };

   // v2: the proof of income sits between the job and the medical question.
   const afterProof = (docsUp: UploadedDoc[]) => {
      if (fixing) {
         setFixNote(null);
         const gap = questions.findIndex((q) => !isAnswered(q, uploaded));
         if (gap >= 0) {
            setIndex(gap);
            return setStage('question');
         }
         return void finish(uploaded, docsUp);
      }
      if (questions[index]?.kind === 'medical') return setStage('question');
      void finish(uploaded, docsUp);
   };

   const sendProof = async () => {
      if (preview) return questions[index]?.kind === 'medical' ? setStage('question') : setStage('done');
      // Already up (only the final send failed, or they came Back from the medical question): carry on.
      if (uploadedDocs) {
         setError(null);
         return afterProof(uploadedDocs);
      }
      setBusy(true);
      setError(null);
      const done: UploadedDoc[] = [];
      setUploadProgress({ done: 0, total: docs.length });
      for (const file of docs) {
         const ext =
            file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
         // Sending again after a failure uploads only what is missing.
         const path = await keptUpload(`${token}/income`, {
            bucket: 'pre-screenings',
            file,
            makePath: () => `${token}/income-${crypto.randomUUID()}.${ext}`,
            contentType: file.type
         });
         if (path) done.push({ path, name: file.name.slice(0, 200), mime: file.type, size: file.size });
         setUploadProgress((prev) => (prev ? { ...prev, done: prev.done + 1 } : prev));
      }
      setBusy(false);
      setUploadProgress(null);
      if (done.length < docs.length) {
         setError('Could not send your files. Check your connection and tap Send again.');
         return;
      }
      setUploadedDocs(done);
      afterProof(done);
   };

   // No proof right now (photos blocked, nothing to send): they still finish; the card says "No proof of
   // income sent" and they can send it later on /documents — George, 2026-11-21: never block a borrower here.
   const skipProof = () => {
      if (preview) return questions[index]?.kind === 'medical' ? setStage('question') : setStage('done');
      setError(null);
      proofPicker.setBlocked(false);
      setUploadedDocs([]);
      afterProof([]);
   };

   const goBack = () => {
      setError(null);
      // Going back to look or edit: from here Next walks every question again, nothing skipped.
      setResumed(false);
      if (stage === 'proof') {
         // v2: proof comes before the medical question, so Back goes to the job step before it.
         if (questions[index]?.kind === 'medical' && index > 0) setIndex(index - 1);
         return setStage('question');
      }
      if (questions[index]?.kind === 'medical' && intakeBoot) {
         if (token) markPastIncome(token, userId, false);
         return setStage('intake');
      }
      if (questions[index]?.kind === 'medical' && askProof) return setStage('proof');
      if (index > 0) setIndex(index - 1);
   };
   // Income questions: Back on their first card goes to the question before them.
   const leaveIntake = () => {
      const med = questions.findIndex((q) => q.kind === 'medical');
      setIndex(med > 0 ? med - 1 : Math.max(0, questions.length - 1));
      setStage('question');
   };
   // Every income card answered: "Not yet" sends now (the server takes it without the medical question);
   // anything else goes on to the medical question, then sends. The end screen shows after the send.
   const afterIntake = (result: IntakeFinish, boot: IntakeBoot) => {
      setIntakeBoot(boot);
      setIntakeResult(result);
      intakeEnd.current = result;
      setIntakeAtEnd(false);
      if (token && !result.notYet && !result.unfinished) markPastIncome(token, userId, true);
      // HOOK proof required: the proof is in after a refused send: send again (every other answer is in).
      if (needProof) {
         setNeedProof(false);
         return void finish(uploaded, []);
      }
      const med = questions.findIndex((q) => q.kind === 'medical');
      if (!result.notYet && med >= 0) {
         setIndex(med);
         return setStage('question');
      }
      void finish(uploaded, []);
   };
   const backButton = <GhostButton onClick={goBack}>Back</GhostButton>;

   // The phone's own Back: one card back, as the Back button does. It dropped people out of the interview without a word. On the
   // first card, or with an answer that is not sent yet, it says so first and a second press does it. The income part has its own
   // (IntakeFlow). Back from the agreement goes to the last question, as its own Back button does.
   const unsent = useRef(false);
   const holdAnswer = useCallback((on: boolean) => {
      unsent.current = on;
   }, []);
   const [backNote, setBackNote] = useState<'leave' | 'unsent' | null>(null);
   const noteAt = useRef(0);
   const guarded = stage === 'video' || stage === 'question' || stage === 'proof' || dealDue;
   const onPhoneBack = () => {
      const spare = () => window.history.pushState({ ...(window.history.state as object | null), screen: true }, '');
      const again = Date.now() - noteAt.current < 4000;
      const say = (note: 'leave' | 'unsent') => {
         noteAt.current = Date.now();
         setBackNote(note);
         spare();
      };
      if (busy) return spare();
      if (unsent.current && !again) return say('unsent');
      setBackNote(null);
      if (dealDue || stage === 'proof' || (stage === 'question' && index > 0) || (stage === 'video' && videoIndex > 0)) {
         noteAt.current = 0;
         if (dealDue) leaveIntake();
         else if (stage === 'video') setVideoIndex(videoIndex - 1);
         else goBack();
         return spare();
      }
      if (!again || unsent.current) {
         unsent.current = false;
         return say('leave');
      }
      return window.history.back();
   };
   const phoneBack = useRef(onPhoneBack);
   phoneBack.current = onPhoneBack;
   useEffect(() => {
      if (!guarded) return undefined;
      if (!(window.history.state as { screen?: boolean } | null)?.screen)
         window.history.pushState({ ...(window.history.state as object | null), screen: true }, '');
      const onPop = () => phoneBack.current();
      window.addEventListener('popstate', onPop);
      return () => window.removeEventListener('popstate', onPop);
   }, [guarded]);
   useEffect(() => {
      if (!backNote) return undefined;
      const timer = window.setTimeout(() => setBackNote(null), 4000);
      return () => window.clearTimeout(timer);
   }, [backNote]);

   const nextAfter = (next: UploadedAnswer[], list: ScreenQuestion[] = questions) => {
      const i = index + 1;
      // v2: right before the proof of income (next is 'medical' or the end), the 2 money questions, once per job.
      const beforeProof = i >= list.length || list[i].kind === 'medical';
      if (
         v2 &&
         !preview &&
         !fixing &&
         !intakeBoot &&
         token &&
         beforeProof &&
         moneyFor !== (plannedFor ?? '') &&
         list.some((q) => q.kind === 'job') &&
         !list.some((q) => /^money_q/.test(q.id))
      ) {
         void addMoney(token, next, list);
         return;
      }
      goOn(next, list, i);
   };

   // Fails open: off, slow or broken → straight on to the proof of income, as before.
   const moneyPending = useRef(false);
   const addMoney = async (link: string, next: UploadedAnswer[], list: ScreenQuestion[]) => {
      // A second tap while the first is still out (photo / document steps have their own buttons).
      if (moneyPending.current) return;
      moneyPending.current = true;
      const answers: Record<string, string> = {};
      for (const a of next) if (typeof a.text === 'string' && a.text.trim()) answers[a.q] = a.text;
      setBusy(true);
      const planned = await planMoneyQuestions(link, answers, locale);
      moneyPending.current = false;
      setBusy(false);
      setMoneyFor(plannedFor ?? '');
      const at = planned ? planned.findIndex((q) => /^money_q/.test(q.id)) : -1;
      if (!planned || at < 0) return goOn(next, list, index + 1);
      setQuestions(planned as ScreenQuestion[]);
      setIndex(at);
   };

   const goOn = (next: UploadedAnswer[], list: ScreenQuestion[], from: number) => {
      // Picked up saved answers: skip the ones already answered.
      let i = from;
      if (resumed) {
         const open = list.findIndex((q, k) => k >= from && !isAnswered(q, next, true));
         i = open >= 0 ? open : list.length;
      }
      // After a stopped send: the next answer still missing, else straight to sending.
      if (fixing) {
         setFixNote(null);
         const gap = list.findIndex((q) => !isAnswered(q, next));
         if (gap >= 0) {
            // Still not enough for the server (like a one-letter answer): say so here, never a dead end.
            if (list[gap].id === questions[index]?.id) setError('Please answer this one a little more, then tap Next.');
            return setIndex(gap);
         }
         if (askProof && !uploadedDocs) return setStage('proof');
         if (intakeBoot && !intakeResult) return setStage('intake');
         return void finish(next, uploadedDocs ?? []);
      }
      if (i < list.length) {
         setIndex(i);
         // v2: job first, then income, then the medical question.
         if (askProof && list[i].kind === 'medical' && !uploadedDocs) setStage('proof');
         else if (intakeBoot && !intakeResult && list[i].kind === 'medical') setStage('intake');
         return;
      }
      if (askProof && !uploadedDocs) setStage('proof');
      else if (intakeBoot && !intakeResult) setStage('intake');
      else void finish(next, uploadedDocs ?? []);
   };

   const save = (answer: UploadedAnswer) => {
      const next = [...uploaded.filter((a) => a.q !== answer.q), answer];
      setUploaded(next);
      if (token && !preview) saveDraft(token, { answer });
      return next;
   };
   const blank = (q: string): UploadedAnswer => ({ q, video: null, audio: null, seconds: 0 });

   // v2 coaching: typed answers that aren't yes/no (and a medical answer that isn't "no").
   const wantsCoach = (q: ScreenQuestion, text: string) =>
      v2 && ((q.kind === 'text' && minFor(q) > 1) || (q.kind === 'medical' && !saidNo(text)));

   const acceptText = async () => {
      const question = questions[index];
      const text = (typed[question.id] ?? '').trim().slice(0, MAX_TEXT);
      // At least 2 letters, like pre_screening_submit: a one-letter answer was taken here, then stopped the send.
      if (text.length < Math.max(2, minFor(question))) return setError(
            question.kind === 'medical' || asksMoney(question) || question.id === GAMING_ID
               ? 'Please tap an answer first.'
               : text
                 ? 'Please write a little more.'
                 : 'Please write your answer first.'
         );
      const choice = choices[question.id];
      if (question.kind === 'medical' && !saidNo(text) && !choice) return setError('Please pick one.');
      setError(null);
      if (preview) return nextAfter(uploaded);
      // One gentle hint, once: they can improve it or keep it.
      if (token && wantsCoach(question, text) && !coached[question.id]) {
         setBusy(true);
         const hint = await coachHint(token, question.id, text, locale);
         setBusy(false);
         if (hint) return setCoached((prev) => ({ ...prev, [question.id]: { first: text, hint } }));
      }
      const tip = coached[question.id];
      nextAfter(
         save({
            ...blank(question.id),
            text,
            ...(tip ? { first: tip.first, coach: tip.hint } : {}),
            ...(question.kind === 'medical' ? { choice: saidNo(text) ? 'none' : choice } : {})
         })
      );
   };

   // v2: the job → the AI's follow-ups and photo asks, written into this pre-screening by the server.
   const acceptJob = async () => {
      const question = questions[index];
      const job = (typed[question.id] ?? '').trim().slice(0, 80);
      if (job.length < minFor(question)) return setError('Please write your job.');
      setError(null);
      if (preview) return nextAfter(uploaded);
      let list = questions;
      let kept = uploaded;
      if (plannedFor !== job.toLowerCase() || !questions.some((q) => /^job_q/.test(q.id))) {
         if (!token) return;
         setBusy(true);
         const planned = await planJobQuestions(token, job, locale);
         setBusy(false);
         if (!planned) return setError('Could not load the next step. Check your connection and tap Next again.');
         list = planned as ScreenQuestion[];
         setQuestions(list);
         setPlannedFor(job.toLowerCase());
         // Answers to the old follow-ups don't fit the new job.
         kept = uploaded.filter((a) => list.some((q) => q.id === a.q) && !/^job_|^coe$|^work_permit$|^money_/.test(a.q));
      }
      const answer = { ...blank(question.id), text: job };
      const next = [...kept.filter((a) => a.q !== question.id), answer];
      setUploaded(next);
      if (token) saveDraft(token, { answer });
      nextAfter(next, list);
   };

   const acceptPhoto = (answer: PhotoAnswer) => {
      const question = questions[index];
      if (preview) return nextAfter(uploaded);
      nextAfter(save({ ...blank(question.id), ...answer }));
   };

   // The intro was typed (no camera for a video): one selfie, kept on the same answer as `photo`.
   // "I can't take a selfie" goes on too (skip) — this step never stops anyone.
   const acceptSelfie = (answer: PhotoAnswer) => {
      const question = questions[index];
      if (preview) return nextAfter(uploaded);
      trackPrescreenStep('intro_selfie', { result: answer.photo ? 'sent' : 'skipped', reason: answer.skip_reason ?? null });
      const typedIntro = uploaded.find((a) => a.q === question.id) ?? blank(question.id);
      nextAfter(save({ ...typedIntro, ...answer }));
   };

   const sendCoe = async (skip: boolean) => {
      const question = questions[index];
      setError(null);
      if (preview) return nextAfter(uploaded);
      if (skip || !coeFile || !token) {
         setCoeFile(null);
         return nextAfter(save({ ...blank(question.id), skip: true }));
      }
      setBusy(true);
      const type = coeFile.type;
      const ext = type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${token}/${question.id}-${crypto.randomUUID()}.${ext}`;
      const { error: upError } = await getSupabaseBrowserClient()
         .storage.from('pre-screenings')
         .upload(path, coeFile, { contentType: type, upsert: false });
      if (upError) {
         setBusy(false);
         return setError('Could not send. Check your connection and try again.');
      }
      // First upload for this question: the AI says what to send instead if it doesn't fit (never blocks).
      if (v2 && !docTip[question.id]) {
         const hint = await docHint(token, question.id, path, locale);
         if (hint) {
            setBusy(false);
            setDocTip((prev) => ({ ...prev, [question.id]: { path, mime: type, hint } }));
            setCoeFile(null);
            return;
         }
      }
      setBusy(false);
      nextAfter(save({ ...blank(question.id), doc: path, doc_mime: type }));
   };

   /** After the AI's tip: keep the document they already sent. */
   const keepTippedDoc = () => {
      const question = questions[index];
      const tip = docTip[question.id];
      if (!tip) return;
      nextAfter(save({ ...blank(question.id), doc: tip.path, doc_mime: tip.mime }));
   };

   // The clip whose video did not go up on a tap where its sound was up: only that is said once and then let go.
   const videoNotSent = useRef<Blob | null>(null);
   const acceptClip = async (clip: Clip) => {
      const question = questions[index];
      if (preview) return nextAfter(uploaded);
      // "Use this one" after the AI's tip: the same clip, already uploaded.
      const tipped = clipTip[question.id];
      if (tipped && tipped.clip === clip) return nextAfter(save(tipped.answer));
      setBusy(true);
      setError(null);
      // Next again after a failure sends only the part that did not go up.
      const upload = (file: Blob, type: string, ext: string) =>
         keptUpload(`${token}/${question.id}`, {
            bucket: 'pre-screenings',
            file,
            makePath: () => `${token}/${question.id}-${crypto.randomUUID()}.${ext}`,
            contentType: type
         });
      const answer: UploadedAnswer = { q: question.id, video: null, audio: null, seconds: Math.round(clip.seconds) };
      if (clip.audio) answer.audio = await upload(clip.audio, 'audio/wav', 'wav');
      const video = clip.video && clip.video.size <= MAX_VIDEO_BYTES ? clip.video : null;
      if (video) {
         const type = baseType(video.type);
         answer.video = await upload(video, type, extensionFor(type));
      }
      // The sound went up and the video did not: said, and tried again on the next tap. A video that still will not go
      // up must not hold them here for ever, so that tap goes on with the sound, as before.
      const askAgain = Boolean(video && !answer.video && answer.audio && videoNotSent.current !== video);
      if (video && !answer.video) {
         if (answer.audio) videoNotSent.current = video;
         trackPrescreenStep('video_not_sent', { q: question.id, sound: Boolean(answer.audio), went_on: Boolean(answer.audio) && !askAgain });
      }
      if ((!answer.audio && !answer.video) || askAgain) {
         setBusy(false);
         setError('Could not send. Check your connection and try again.');
         return;
      }
      // From here the answer holds the paths: a clip the server asks for again later goes up fresh.
      forgetKept([clip.audio, clip.video].filter((part) => part !== null));
      // The choppy-audio test: which group this clip was recorded in, and where it is, to listen to both later.
      if (clip.mic) trackPrescreenStep('mic_test', { group: clip.mic, video: answer.video, audio: answer.audio, seconds: answer.seconds });
      // First take of this answer: the AI looks and listens once and, if it can't be used (face not
      // visible, hard to hear, didn't answer), says kindly what would help. Never blocks, never twice.
      // No words at all in the intro: they record again with the other noise filter, and that one is listened to as well;
      // still no words = they type it. Our AI down or slow = they go on, as before.
      if (v2 && token && !clipTip[question.id]) {
         const before = unheard[question.id]?.times ?? 0;
         const check = await clipHint(token, question.id, answer.video ?? answer.audio!, locale, {
            audio: answer.audio,
            seconds: answer.seconds
         });
         if (before)
            trackPrescreenStep('clip_unheard_again', {
               q: question.id,
               heard: !check.unheard,
               ...(check.hard ? { hard: true } : {}),
               filter: clip.filter ?? null
            });
         // Unclear a second time: there is a voice in it, so the clip is kept (never typed over); the team sees the sound check.
         if (check.unheard && !(check.hard && before)) {
            trackPrescreenStep('clip_unheard', {
               q: question.id,
               times: before + 1,
               ...(check.hard ? { hard: true } : {}),
               filter: clip.filter ?? null
            });
            swapMicFilter();
            setUnheard((prev) => ({ ...prev, [question.id]: { times: before + 1, answer, ...(check.hard ? { hard: true } : {}) } }));
            setBusy(false);
            return;
         }
         const { hint } = check;
         if (hint) {
            setBusy(false);
            setClipTip((prev) => ({ ...prev, [question.id]: { hint, clip, answer } }));
            return;
         }
      }
      setBusy(false);
      // Recorded again after going Back: the new one replaces the old.
      nextAfter(save(answer));
   };

   // The token rides on the link too, so the result follows them into another browser.
   const doneToken = token ?? readPreScreening()?.token ?? null;
   // Personal invite code → its invite page; a team code (MAHJID, IRISH…) → plain sign-up, and the code is
   // attached after sign-up (parkTeamCode).
   const signUpBase = ref && isPersonalInviteCode(ref) ? `/invite/${encodeURIComponent(ref.toUpperCase())}` : '/sign-up';
   const signUpHref = `${signUpBase}${doneToken ? `?ps=${doneToken}` : ''}`;
   const trailSteps = [
      'You',
      ...(videos.length ? ['Watch'] : []),
      'Answer',
      ...(v2 ? ['Job'] : []),
      ...(askProof || intakeOffered ? ['Income'] : []),
      ...(v2 ? ['Health'] : []),
      'Done'
   ];
   const stepOf = (q: ScreenQuestion | undefined) =>
      !v2 || !q
         ? 'Answer'
         : q.kind === 'medical'
           ? 'Health'
           : q.kind === 'job' || q.kind === 'photo' || q.kind === 'doc' || /^job_|^coe$|^work_permit$/.test(q.id)
             ? 'Job'
             : /^money_q/.test(q.id)
               ? askProof
                  ? 'Income'
                  : 'Job'
               : 'Answer';
   const trail = (step: string) => (
      <StepTrail current={step === 'end' ? trailSteps.length : Math.max(0, trailSteps.indexOf(step))} steps={trailSteps} />
   );
   const question = questions[index];
   usePreloadFilms(STORY_FILMS.doc, !busy && (stage === 'proof' || (stage === 'question' && question?.kind === 'doc')));
   const unheardTimes = (question && unheard[question.id]?.times) || 0;
   // Typed intro, no selfie yet: read from the saved answers, so a reload comes back to this step.
   const selfieStep = preview
      ? Boolean(preview.selfie) && question?.id === 'intro'
      : introSelfieDue(
           question,
           uploaded.find((a) => a.q === question?.id)
        );
   // A video question: the header above is smaller, so the main button is on the screen without scrolling.
   const videoStep =
      stage === 'question' && Boolean(question) && !['text', 'medical', 'job', 'photo', 'doc'].includes(question?.kind ?? '') && !selfieStep;
   const soundTestUp =
      videoStep && soundDue === true && question?.id === 'intro' && Boolean(token || preview) && !unheardTimes && !clipTip[question.id];
   // The minutes line waits until the first recorder screen is behind them.
   const beforeFirstVideo = videoStep && !readyToRecord;
   const noMinutesLine = beforeFirstVideo || (videoStep && index === 0);
   const tipsUp = beforeFirstVideo && !soundTestUp;
   // A moment for the answers, so a quick "no" draws the screen without an empty room, and nothing under it moves.
   const loanAnswerSoon = useLoanAnswerSoon(beforeFirstVideo, readyDeal);
   const tipsWait = tipsUp && (!loanAnswerSoon || (soundDue === null && question?.id === 'intro'));
   // The longest this video may be: the card says it and the recorder keeps to it.
   const videoSeconds = question?.id === 'job_video' ? JOB_VIDEO_SECONDS : MAX_SECONDS;
   const video = videos[videoIndex];
   const nextVideo = () => {
      if (videoIndex + 1 < videos.length) setVideoIndex(videoIndex + 1);
      else setStage(afterVideos);
   };

   if (privacy.needed) {
      return (
         <PrivacyConsentCard
            version={privacy.version}
            where={signedIn ? 'prescreen' : code ? 'screen_code' : 'screen'}
            onDone={privacy.done}
         />
      );
   }
   if (firstQuestions.step !== null) return <FirstQuestionStep onDone={firstQuestions.done} step={firstQuestions.step} where="screen" />;

   return (
      <div className="min-h-screen bg-dv2-page">
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 px-4 pb-16 pt-4">
            {/* A short phone needs the room for the button (as on the privacy card). */}
            <div className="flex items-center justify-center gap-2 [@media(max-height:640px)]:hidden">
               <img alt="" className="size-7 rounded-full object-contain" src="/moodenglogo.webp" />
               <span className="text-[16px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff]">Moodeng Credit</span>
            </div>

            <UnsavedLine />

            {stage === 'loading' ? (
               <div className="flex justify-center py-[26px]">
                  <LoadFilm film="notepad" label="Loading" />
               </div>
            ) : null}

            {stage === 'closed' ? (
               <div className={card}>
                  <ConnectHero
                     image={CONNECT_HIPPOS.waiting}
                     subtitle={signedIn ? 'There’s nothing to do on this page.' : 'You can still sign up.'}
                     title="This link is closed"
                  />
                  {/* Somebody signed in has an account already: "Sign up" led nowhere for them. */}
                  <a className="block" href={signedIn ? '/dashboard' : signUpHref}>
                     <PrimaryButton>{signedIn ? 'Go to Moodeng' : 'Sign up'}</PrimaryButton>
                  </a>
               </div>
            ) : null}

            {stage === 'offline' ? (
               <div className={card}>
                  <ConnectHero image={CONNECT_HIPPOS.missed} subtitle="Check your internet, then try again." title="I can’t open this page" />
                  <PrimaryButton onClick={tryAgain}>Try again</PrimaryButton>
               </div>
            ) : null}

            {stage === 'signup' ? (
               <div className={card}>
                  <ConnectHero
                     image={CONNECT_HIPPOS.hello}
                     subtitle="Then connect Facebook and answer a few questions. About 30 minutes."
                     title="First, make your Moodeng account"
                  />
                  <a className="block" href={`${signUpBase}?prescreen=1`}>
                     <PrimaryButton>Make my account</PrimaryButton>
                  </a>
                  <a className="block" href="/sign-in?prescreen=1">
                     <GhostButton>I already have an account</GhostButton>
                  </a>
               </div>
            ) : null}

            {stage === 'facebook' ? (
               <div className={card}>
                  <ConnectHero
                     image={CONNECT_HIPPOS.hello}
                     subtitle="So the team can message you about your answers."
                     title="Connect Facebook first"
                  />
                  <a className="block" href={PRE_KYC_CONNECT_PATH}>
                     <PrimaryButton>Connect Facebook</PrimaryButton>
                  </a>
               </div>
            ) : null}

            {stage === 'waiting' ? <WaitingCard className={card} language={locale === 'fil' ? 'fil' : 'en'} /> : null}

            {stage === 'good' ? (
               <div className={card}>
                  <ConnectHero image={CONNECT_HIPPOS.approved} subtitle="The team says you can keep going." title="Good news! 🎉" />
                  <a className="block" href={PRE_KYC_CONNECT_PATH}>
                     <PrimaryButton>Keep going</PrimaryButton>
                  </a>
               </div>
            ) : null}

            {stage === 'notneeded' ? (
               <div className={card}>
                  <ConnectHero image={CONNECT_HIPPOS.hello} subtitle="There’s nothing to do on this page." title="You’re all set here" />
                  <a className="block" href="/dashboard">
                     <PrimaryButton>Go to Moodeng</PrimaryButton>
                  </a>
               </div>
            ) : null}

            {stage === 'busy' ? (
               <div className={card}>
                  <ConnectHero image={CONNECT_HIPPOS.waiting} subtitle="Please come back tomorrow." title="We’re full for today" />
                  {/* It was a page without a single button. */}
                  <a className="block" href="/dashboard">
                     <PrimaryButton>Go to Moodeng</PrimaryButton>
                  </a>
               </div>
            ) : null}

            {stage === 'intro' ? (
               <div className={card}>
                  {/* One small step first (owner, 2027-01-01): this card opened with "About 30 minutes" and a list of six
                      jobs, two with the camera, before they had typed their name, and about 9 of 82 left right here. Now:
                      the name, what they already did, and the rest in one line. The time is still said, lower down. */}
                  <ConnectHero
                     image={CONNECT_HIPPOS.hello}
                     subtitle="Start with your name. We go one small step at a time."
                     title="Say hi to Moodeng!"
                     trail={trail('You')}
                  />
                  <EmmaLine>Hi, I’m Emma from Moodeng. This helps me and the team get to know you before you apply.</EmmaLine>
                  {signedIn || preview ? (
                     <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]">
                        <li className="flex items-center gap-1.5">
                           <Check aria-hidden="true" className="size-4 shrink-0 text-[#1a8f4c] dark:text-[#7be0a0]" strokeWidth={3} />
                           <span>Account made</span>
                        </li>
                        {authUser?.hasVerifiedContact || preview ? (
                           <li className="flex items-center gap-1.5">
                              <Check aria-hidden="true" className="size-4 shrink-0 text-[#1a8f4c] dark:text-[#7be0a0]" strokeWidth={3} />
                              <span>We can message you</span>
                           </li>
                        ) : null}
                     </ul>
                  ) : null}
                  {ranOut ? (
                     <p className="rounded-xl bg-[#fff4e0] px-3 py-2 text-[14px] font-semibold leading-[19px] text-[#9a5b00]" role="status">
                        Your earlier answers ran out after 20 hours. Please start again.
                     </p>
                  ) : null}
                  <div>
                     <label className="mb-1.5 block text-[14px] font-bold text-[#594d65] dark:text-[#d9cfe8]" htmlFor="screen-name">
                        Your full name
                     </label>
                     <input
                        autoComplete="name"
                        className={fieldClass}
                        id="screen-name"
                        ref={nameInput}
                        maxLength={80}
                        onChange={(e) => {
                           setName(e.target.value);
                           setError(null);
                        }}
                        value={name}
                     />
                  </div>
                  <p className="text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]">
                     {v2 && (intakeOffered || askProof)
                        ? 'Then a few questions, a short video, your job and your income.'
                        : questions.some((q) => q.kind !== 'text')
                          ? 'Then a few questions and a short video.'
                          : 'Then a few questions.'}
                  </p>
                  {/* What to have at hand, and that stopping is fine: people who met the papers step unready left. */}
                  <div className="flex flex-col gap-1 rounded-xl bg-[#f4f0ff] px-3 py-2 text-[14px] leading-[19px] text-[#594d65] dark:bg-[#2a2140] dark:text-[#d9cfe8]">
                     {intakeOffered || askProof ? <p>Have ready: 1 month of proof of income, like payslips or your GCash history.</p> : null}
                     <p>
                        {intakeOffered
                           ? 'About 30 minutes in all, in small parts. Stop any time: we keep your answers for 20 hours.'
                           : 'About 15 minutes in all, in small parts. Stop any time: we keep your answers for 20 hours.'}
                     </p>
                  </div>
                  {/* Start stays on the screen: the list is longer than a small phone, and people left here without seeing it. */}
                  <div className="sticky bottom-0 z-10 -mx-5 -mb-5 flex flex-col gap-2 rounded-b-[20px] bg-white px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-3 dark:bg-dv2-card">
                     {error ? <p className={errorClass} role="alert">{error}</p> : null}
                     <PrimaryButton
                        busy={busy}
                        disabled={busy}
                        onClick={() => {
                           if (name.trim().length >= 2) return void begin();
                           // No name yet: say so and take them to the box, never a grey button that does nothing.
                           setError('Please type your name.');
                           nameInput.current?.scrollIntoView?.({ block: 'center' });
                           return nameInput.current?.focus();
                        }}
                     >
                        {busy ? <Loader2 aria-label="Starting" className="mx-auto size-5 animate-spin" /> : 'Start'}
                     </PrimaryButton>
                  </div>
               </div>
            ) : null}

            {stage === 'video' && video ? (
               <div className={card} key={video.id}>
                  <ConnectHero
                     image={CONNECT_HIPPOS.call}
                     subtitle={videos.length > 1 ? `Video ${videoIndex + 1} of ${videos.length}` : undefined}
                     title={video.title || 'Watch this first'}
                     trail={trail('Watch')}
                  />
                  <BrandedVideo
                     onEnded={() => setWatched((prev) => new Set(prev).add(video.id))}
                     tall={video.tall ?? false}
                     videoId={video.id}
                  />
                  <PrimaryButton onClick={nextVideo}>{videoIndex + 1 < videos.length ? 'Next video' : 'Continue'}</PrimaryButton>
               </div>
            ) : null}

            {stage === 'question' && question ? (
               <div className={tipsUp ? `${card} !gap-2.5` : card} key={question.id}>
                  <ConnectHero
                     // The sound test: she holds her hand to her ear. One hippo on the screen, not a second one under this.
                     // With the tips she is in their four pictures: only the words here, and the question gets the whole width.
                     image={
                        soundTestUp
                           ? '/intake-interview/h-listen.webp'
                           : tipsUp
                             ? undefined
                             : prescreenHippo(selfieStep ? { id: question.id, kind: 'photo' } : question, {
                                expired: Boolean(photoExpired[question.id])
                             })
                     }
                     subtitle={
                        selfieStep
                           ? 'So we know who we’ll meet on the call.'
                           : question.kind === 'photo'
                             ? 'Take it now, or pick a photo from the last 2 months.'
                             : v2 && question.kind === 'medical'
                               ? `Question ${index + 1} of ${questions.length} · Just tap to answer`
                                : question.hint && question.kind !== 'video' && question.kind
                                 ? // Two pieces, so the count shows in their language whatever the hint is.
                                   [
                                      <span key="count">{`Question ${index + 1} of ${questions.length}`}</span>,
                                      ' · ',
                                      <span key="hint">{question.id === GAMING_ID ? 'Tap all that fit' : question.hint}</span>
                                   ]
                                 : `Question ${index + 1} of ${questions.length}`
                     }
                     title={
                        selfieStep
                           ? 'Take a quick selfie'
                           : question.kind === 'photo' && useAlt[question.id] && question.alt
                             ? question.alt
                             : question.text
                     }
                     small={videoStep}
                     trail={trail(stepOf(question))}
                  />
                  {/* Not while the income part is still ahead: it is most of the time and is not in this count. */}
                  {v2 && question.kind !== 'photo' && !selfieStep && !noMinutesLine && !(intakeBoot && !intakeResult) ? (
                     <p className="-mt-1 text-center text-[13px] font-semibold text-[#8a7f99] dark:text-[#a89bb8]">
                        ⏱ About {minutesLeft(questions, index, askProof && !uploadedDocs)} min left
                     </p>
                  ) : null}
                  {fixNote?.q === question.id ? <FixNote text={fixNote.text} /> : null}
                  {error ? <p className={errorClass} role="alert">{error}</p> : null}
                  {lostFile && question.kind === 'doc' ? lostFileLine : null}
                  {question.kind === 'text' || question.kind === 'medical' ? (
                     <>
                        {v2 && question.kind === 'medical' ? (
                           <MedicalBodyMap
                              onChange={(next) => {
                                 setMedPick(next);
                                 setTyped((prev) => ({ ...prev, [question.id]: medicalAnswerText(next) }));
                              }}
                              value={medPick}
                           />
                        ) : asksMoney(question) ? (
                           <MoneyPicker
                              onChange={(next) => {
                                 setPassPick(next);
                                 setTyped((prev) => ({ ...prev, [question.id]: passAnswerText(next) }));
                              }}
                              value={passPick}
                           />
                        ) : question.id === GAMING_ID ? (
                           <GamingPicker
                              onChange={(next) => {
                                 setGamingPick(next);
                                 setTyped((prev) => ({ ...prev, [question.id]: gamingAnswerText(next) }));
                              }}
                              value={gamingPick}
                           />
                        ) : (
                           <textarea
                              aria-label="Your answer"
                              className={`${fieldClass} ${question.kind === 'medical' ? 'min-h-[96px]' : 'min-h-[140px]'} resize-none`}
                              maxLength={MAX_TEXT}
                              onChange={(e) => setTyped((prev) => ({ ...prev, [question.id]: e.target.value }))}
                              placeholder={
                                 question.kind === 'medical'
                                    ? 'Type “no”, or what it is'
                                    : minFor(question) > 3
                                      ? 'Write 1–2 sentences'
                                      : 'Type your answer'
                              }
                              value={typed[question.id] ?? ''}
                           />
                        )}
                        {(() => {
                           const left = minFor(question) - (typed[question.id] ?? '').trim().length;
                           return minFor(question) > 3 && left > 0 && (typed[question.id] ?? '').trim() ? (
                              <p className="text-[14px] text-[#8a7f99] dark:text-[#a89bb8]">A bit more please — 1 or 2 sentences.</p>
                           ) : null;
                        })()}
                        {question.kind === 'medical' && (typed[question.id] ?? '').trim().length >= 2 && !saidNo(typed[question.id]) ? (
                           <div className="flex flex-col gap-2" role="radiogroup" aria-label="Is this loan for it?">
                              <p className="text-[15px] font-bold text-[#3b2f4a] dark:text-[#f5f0ff]">Is this loan for it?</p>
                              {MEDICAL_CHOICES.map((c) => {
                                 const picked = (choices[question.id] ?? (preview?.med && c.id === 'ongoing' ? 'ongoing' : null)) === c.id;
                                 return (
                                    <button
                                       aria-checked={picked}
                                       className={`rounded-[14px] border-2 px-4 py-3 text-left text-[15px] font-semibold ${
                                          picked
                                             ? 'border-[#7661f9] bg-[#f4f1fb] text-[#3b2f4a] dark:bg-[#2a2140] dark:text-[#f5f0ff]'
                                             : 'border-[#e2dcee] bg-white text-[#594d65] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]'
                                       }`}
                                       key={c.id}
                                       onClick={() => setChoices((prev) => ({ ...prev, [question.id]: c.id }))}
                                       role="radio"
                                       type="button"
                                    >
                                       {c.label}
                                    </button>
                                 );
                              })}
                           </div>
                        ) : null}
                        {coached[question.id] ? (
                           <div className="rounded-[14px] bg-[#fff6e0] px-4 py-3 text-[15px] leading-[21px] text-[#5c4300] dark:bg-[#3a2f12] dark:text-[#ffe6a3]">
                              💡 {coached[question.id].hint}
                              <span className="mt-1 block text-[13px] opacity-80">Add it above, then tap Next.</span>
                           </div>
                        ) : null}
                        <PrimaryButton
                           busy={busy}
                           disabled={busy}
                           onClick={() => void acceptText()}
                        >
                           {busy ? <Loader2 aria-label="Checking" className="mx-auto size-5 animate-spin" /> : 'Next'}
                        </PrimaryButton>
                        {index > 0 && !busy ? backButton : null}
                     </>
                  ) : question.kind === 'job' ? (
                     <>
                        <input
                           aria-label="Your job"
                           autoComplete="organization-title"
                           className={fieldClass}
                           maxLength={80}
                           onChange={(e) => setTyped((prev) => ({ ...prev, [question.id]: e.target.value }))}
                           placeholder="Your job"
                           value={typed[question.id] ?? ''}
                        />
                        <PrimaryButton
                           busy={busy}
                           disabled={busy}
                           onClick={() => void acceptJob()}
                        >
                           {busy ? (
                              <span className="flex items-center justify-center gap-2">
                                 <Loader2 aria-hidden className="size-5 animate-spin" />
                                 Getting your next questions…
                              </span>
                           ) : (
                              'Next'
                           )}
                        </PrimaryButton>
                        {index > 0 && !busy ? backButton : null}
                     </>
                  ) : question.kind === 'photo' ? (
                     <>
                        <LivePhoto
                           alt={question.alt}
                           onDone={acceptPhoto}
                           onUseAlt={() => setUseAlt((prev) => ({ ...prev, [question.id]: true }))}
                           onExpired={(expired) => markPhotoExpired(question.id, expired)}
                           preview={preview?.photo ?? (preview ? 'ready' : undefined)}
                           locale={locale}
                           questionId={question.id}
                           text={question.text}
                           token={token}
                           useAlt={Boolean(useAlt[question.id])}
                        />
                        {index > 0 ? backButton : null}
                     </>
                  ) : question.kind === 'doc' ? (
                     <>
                        <input
                           accept={DOC_ACCEPT}
                           className="hidden"
                           onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (coeInput.current) coeInput.current.value = '';
                              if (!file) return;
                              if (!DOC_TYPES.has(file.type)) return setError('Please send a photo (JPG or PNG) or a PDF.');
                              if (file.size > MAX_DOC_BYTES) return setError('That file is too big. Send a photo instead.');
                              setError(null);
                              setCoeFile(file);
                           }}
                           ref={coeInput}
                           type="file"
                        />
                        <input
                           accept="image/*"
                           capture="environment"
                           className="hidden"
                           onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (coeCamera.current) coeCamera.current.value = '';
                              if (!file) return;
                              setError(null);
                              coePicker.setBlocked(false);
                              setCoeFile(file);
                           }}
                           ref={coeCamera}
                           type="file"
                        />
                        {coeFile ? (
                           <div className="flex items-center gap-2 rounded-[12px] bg-[#f4f1fb] px-3 py-2 text-[14px] text-[#3b2f4a] dark:bg-[#1b1526] dark:text-[#f5f0ff]">
                              <span>{coeFile.type === 'application/pdf' ? '📄' : '🖼️'}</span>
                              <span className="min-w-0 flex-1 truncate" data-i18n-skip="">{coeFile.name}</span>
                              {busy ? null : (
                                 <button
                                    aria-label="Remove"
                                    className="-mx-[11px] -my-2.5 flex size-11 shrink-0 items-center justify-center text-[16px] font-bold text-[#8a7f99]"
                                    onClick={() => setCoeFile(null)}
                                    type="button"
                                 >
                                    ✕
                                 </button>
                              )}
                           </div>
                        ) : null}
                        {busy ? (
                           <div className="rounded-[16px] bg-[#f4f1fb] px-4 py-4 dark:bg-[#221a31]">
                              <HippoStory kind="doc" tone="light" />
                              <p className="mt-3 text-center text-[14px] font-medium text-[#594d65] dark:text-[#d9cfe8]">
                                 {WAIT_COPY.again[locale === 'fil' ? 'fil' : 'en']}
                              </p>
                           </div>
                        ) : null}
                        {docTip[question.id] && !coeFile ? (
                           <div className="rounded-[14px] bg-[#fff6e0] px-4 py-3 text-[15px] leading-[21px] text-[#5a4300] dark:bg-[#2e2512] dark:text-[#f3dfa8]">
                              💡 {docTip[question.id].hint}
                           </div>
                        ) : null}
                        {coeFile ? (
                           <PrimaryButton busy={busy} disabled={busy} onClick={() => void sendCoe(false)}>
                              {busy ? (
                                 <Loader2 aria-label="Sending" className="mx-auto size-5 animate-spin" />
                              ) : question.id === 'work_permit' ? (
                                 'Send my permit'
                              ) : (
                                 'Send my COE'
                              )}
                           </PrimaryButton>
                        ) : (
                           <PrimaryButton onClick={() => coePicker.open(coeInput.current)}>
                              {docTip[question.id]
                                 ? 'Send a different one'
                                 : question.id === 'work_permit'
                                   ? 'Add my work permit'
                                   : 'Add my COE'}
                           </PrimaryButton>
                        )}
                        {coePicker.blocked && !coeFile && !busy ? (
                           <PickerHelp onCamera={() => coeCamera.current?.click()} place="pre_screening_coe" />
                        ) : null}
                        {busy ? null : docTip[question.id] && !coeFile ? (
                           <GhostButton onClick={keepTippedDoc}>Continue with the one I sent</GhostButton>
                        ) : (
                           <GhostButton onClick={() => void sendCoe(true)}>I don’t have one</GhostButton>
                        )}
                     </>
                  ) : selfieStep ? (
                     <LivePhoto
                        locale={locale}
                        onDone={acceptSelfie}
                        onUseAlt={() => undefined}
                        preview={preview ? 'ready' : undefined}
                        questionId={INTRO_SELFIE_FILE}
                        selfie
                        text="Look at the camera"
                        token={token}
                        useAlt={false}
                     />
                  ) : tipsWait ? (
                     <div aria-busy="true" className="min-h-[240px]" data-testid="record-wait" />
                  ) : soundTestUp ? (
                     // Before the first video: say one line, and a speech AI has to write it back.
                     <SoundTest
                        locale={locale}
                        onDone={() => setSoundDue(false)}
                        previewResult={preview?.sound && preview.sound !== 'start' ? (preview.sound as SoundResult) : undefined}
                        token={token ?? ''}
                     />
                  ) : (
                     <>
                        {tipsUp ? <RecordTips answer={readyDeal} quiet={Boolean(preview)} /> : null}
                        {/* 3) What to say, big and plain — the hint alone was easy to miss. */}
                        {question.hint ? (
                           <div className="rounded-[14px] bg-[#f4f1fb] px-4 py-3 text-[15px] leading-[21px] text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]">
                              <b>Say:</b> {question.hint}
                              <span className="mt-1 block text-[13px] text-[#8a7f99] dark:text-[#a89bb8]">
                                 {tipsUp ? (
                                    <>
                                       <span className="font-semibold text-[#594d65] dark:text-[#d9cfe8]">{`Up to ${videoSeconds} seconds`}</span>
                                       {' · '}
                                    </>
                                 ) : null}
                                 <span>Look at the camera. Tap Allow if your phone asks.</span>
                              </span>
                           </div>
                        ) : null}
                        {clipTip[question.id] ? (
                           <div className="rounded-[14px] bg-[#fff6e0] px-4 py-3 text-[15px] leading-[21px] text-[#5a4300] dark:bg-[#2e2512] dark:text-[#f3dfa8]">
                              💡 {clipTip[question.id].hint}
                           </div>
                        ) : null}
                        <AnswerRecorder
                           // A new recorder after each "I couldn't hear you": the old clip is gone, ready to record (or type).
                           key={unheardTimes}
                           keepKey={token ? `${token}:${question.id}` : undefined}
                           busy={busy || !!preview?.send}
                           onHold={holdAnswer}
                           bare={tipsUp && Boolean(question.hint)}
                           onStart={tipsUp ? markReadyToRecord : undefined}
                           maxSeconds={videoSeconds}
                           neededIn={question.optional ? null : locale === 'fil' ? 'fil' : 'en'}
                           onUse={(clip) => acceptClip(clip)}
                           previewState={preview?.send || (preview?.coach && clipTip[question.id]) ? 'review' : undefined}
                           unheard={
                              unheardTimes && !clipTip[question.id]
                                 ? { text: unheardText(unheardTimes, locale, unheard[question.id]?.hard), typeOnly: unheardTimes > 1 }
                                 : null
                           }
                           useLabel={clipTip[question.id] ? 'Use this one' : 'Next'}
                           onTypeInstead={(text) => {
                              trackPrescreenStep('typed_instead', { q: question.id, ...(unheardTimes ? { unheard: unheardTimes } : {}) });
                              if (preview) return nextAfter(uploaded);
                              // Typed again after Back: the selfie they already took (or skipped) stays, so it is asked once.
                              const before = question.id === 'intro' ? uploaded.find((a) => a.q === question.id) : undefined;
                              const answer: UploadedAnswer = {
                                 // The recording we could not hear stays with it: the team can watch, and no selfie is needed.
                                 ...(unheard[question.id]?.answer ?? blank(question.id)),
                                 text: text.slice(0, MAX_TEXT),
                                 ...(before?.photo ? { photo: before.photo, source: before.source, taken_at: before.taken_at } : {}),
                                 ...(before?.skip ? { skip: true, skip_reason: before.skip_reason } : {})
                              };
                              // Typed intro = no face yet: stay here for one selfie (acceptSelfie goes on).
                              if (introSelfieDue(question, answer)) {
                                 setError(null);
                                 save(answer);
                                 return;
                              }
                              nextAfter(save(answer));
                           }}
                        />
                        {index > 0 && !busy ? backButton : null}
                     </>
                  )}
               </div>
            ) : null}

            {stage === 'proof' ? (
               <div className={card}>
                  <ConnectHero
                     image={prescreenHippo(null)}
                     subtitle="Show us 1 month of your income."
                     title={v2 ? 'Now: proof of income' : 'Last step: proof of income'}
                     trail={trail('Income')}
                  />
                  {fixNote?.q === 'proof' ? <FixNote text={fixNote.text} /> : null}
                  <ul className="flex flex-col gap-1.5 text-[15px] text-[#594d65] dark:text-[#d9cfe8] [&>li]:pl-6 [&>li]:-indent-6">
                     <li>📱 GCash, Maya or bank history (last 30 days)</li>
                     <li>🧾 or your payslip</li>
                     <li>🛵 or your earnings screen (Grab, Shopee, Upwork…)</li>
                  </ul>
                  <p className="text-[14px] text-[#8a7f99] dark:text-[#a89bb8]">{`Screenshots or PDF. Up to ${MAX_DOCS} files.`}</p>
                  <OriginalsOnly />
                  <input
                     accept={DOC_ACCEPT}
                     className="hidden"
                     multiple
                     onChange={(e) => addDocs(e.target.files)}
                     ref={docInput}
                     type="file"
                  />
                  {docs.length ? (
                     <ul className="flex flex-col gap-2">
                        {docs.map((file, i) => (
                           <li
                              className="flex items-center gap-2 rounded-[12px] bg-[#f4f1fb] px-3 py-2 text-[14px] text-[#3b2f4a] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                              key={`${file.name}-${i}`}
                           >
                              <span>{file.type === 'application/pdf' ? '📄' : '🖼️'}</span>
                              <span className="min-w-0 flex-1 truncate" data-i18n-skip="" id={`proof-file-${i}`}>{file.name}</span>
                              {busy ? null : (
                                 <button
                                    aria-describedby={`proof-file-${i}`}
                                    aria-label="Remove"
                                    className="-mx-[11px] -my-2.5 flex size-11 shrink-0 items-center justify-center text-[16px] font-bold text-[#8a7f99]"
                                    onClick={() => {
                                       setDocs((prev) => prev.filter((_, j) => j !== i));
                                       setUploadedDocs(null);
                                    }}
                                    type="button"
                                 >
                                    ✕
                                 </button>
                              )}
                           </li>
                        ))}
                     </ul>
                  ) : null}
                  {error ? <p className={errorClass} role="alert">{error}</p> : null}
                  {busy && docs.length ? (
                     <div className="rounded-[16px] bg-[#f4f1fb] px-4 py-4 dark:bg-[#221a31]">
                        <HippoStory
                           caption={
                              uploadProgress && uploadProgress.total > 1
                                 ? `Uploading ${Math.min(uploadProgress.done + 1, uploadProgress.total)} of ${uploadProgress.total}…`
                                 : undefined
                           }
                           kind="doc"
                           tone="light"
                        />
                        <p className="mt-3 text-center text-[14px] font-medium text-[#594d65] dark:text-[#d9cfe8]">
                           {WAIT_COPY.again[locale === 'fil' ? 'fil' : 'en']}
                        </p>
                     </div>
                  ) : null}
                  <input
                     accept="image/*"
                     capture="environment"
                     className="hidden"
                     onChange={(e) => {
                        proofPicker.setBlocked(false);
                        addDocs(e.target.files);
                        if (proofCamera.current) proofCamera.current.value = '';
                     }}
                     ref={proofCamera}
                     type="file"
                  />
                  {docs.length ? (
                     <>
                        <DropToSend
                           busy={busy}
                           button={`Send ${docs.length} file${docs.length === 1 ? '' : 's'}`}
                           count={docs.length}
                           doing={
                              uploadProgress
                                 ? `Uploading ${Math.min(uploadProgress.done + 1, uploadProgress.total)} of ${uploadProgress.total}…`
                                 : 'Sending your papers…'
                           }
                           label={docs.length === 1 ? 'Drag your paper into the folder' : 'Drag your papers into the folder'}
                           onGo={sendProof}
                           onTry={(end) => trackPrescreenStep('papers_drop', { end, files: docs.length })}
                        />
                        {busy || docs.length >= MAX_DOCS ? null : (
                           <GhostButton onClick={() => proofPicker.open(docInput.current)}>Add more</GhostButton>
                        )}
                     </>
                  ) : uploadedDocs?.length ? (
                     <>
                        <p className="text-center text-[15px] font-semibold text-[#2f7a3a] dark:text-[#8fe0a0]">
                           {`✓ ${uploadedDocs.length} file${uploadedDocs.length === 1 ? '' : 's'} sent`}
                        </p>
                        <PrimaryButton onClick={() => void sendProof()}>Next</PrimaryButton>
                     </>
                  ) : (
                     <>
                        <PrimaryButton
                           busy={proofPicker.checking}
                           disabled={proofPicker.checking}
                           onClick={() => proofPicker.open(docInput.current)}
                        >
                           {proofPicker.checking ? (
                              <span className="inline-flex items-center gap-2">
                                 <Loader2 aria-hidden="true" className="size-5 animate-spin" />
                                 Opening your photos…
                              </span>
                           ) : (
                              'Add my proof'
                           )}
                        </PrimaryButton>
                        <p className="-mt-1 text-center text-[13px] text-[#8a7f99] dark:text-[#a89bb8]">
                           ⚡ Sending it now usually gets you a faster answer.
                        </p>
                        {proofPicker.blocked ? (
                           <PickerHelp
                              onCamera={() => proofCamera.current?.click()}
                              onSkip={skipProof}
                              place="pre_screening"
                              sendLink
                              skipLabel="Continue"
                           />
                        ) : (
                           <button
                              className="relative before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] text-center text-[14px] font-semibold text-[#7661f9] underline"
                              onClick={() => proofPicker.setBlocked(true)}
                              type="button"
                           >
                              Can’t add a file right now?
                           </button>
                        )}
                     </>
                  )}
                  {busy ? null : backButton}
               </div>
            ) : null}

            {stage === 'intake' && intakeBoot && error ? <p className={errorClass} role="alert">{error}</p> : null}
            {dealDue ? (
               deal ? (
                  <FirstLoanDeal deal={deal} lang={locale === 'fil' ? 'fil' : 'en'} onBack={leaveIntake} onDone={dealDone} />
               ) : (
                  <div className="flex justify-center py-16">
                     <Loader2 className="size-7 animate-spin text-[#7661f9]" />
                  </div>
               )
            ) : null}
            {stage === 'intake' && intakeBoot && !dealDue ? (
               <IntakeFlow
                  atEnd={intakeAtEnd}
                  boot={intakeBoot}
                  interview={interviewOn}
                  locale={locale}
                  needProof={needProof}
                  onExitBack={leaveIntake}
                  onFinish={afterIntake}
                  recorder={AnswerRecorder}
                  token={token}
               />
            ) : null}

            {stage === 'intake_end' && intakeResult ? (
               <IntakeEnd
                  locale={locale}
                  finish={intakeResult}
                  onDone={() => (intakeResult.notYet ? window.location.assign('/dashboard') : setStage('waiting'))}
                  token={token}
               />
            ) : null}

            {stage === 'sending' ? (
               <div className={card}>
                  <ConnectHero image={CONNECT_HIPPOS.waiting} title="Sending your answers…" trail={trail('Done')} />
                  <div className="flex flex-col items-center gap-2 py-4" role="status">
                     <MoodengFilm scene={WAIT_FILMS.send} size={190} />
                     <p className="text-[16px] font-semibold text-[#594d65] dark:text-[#d9cfe8]">Hold on. No need to tap again.</p>
                  </div>
               </div>
            ) : null}

            {backNote ? (
               <p
                  className="fixed inset-x-4 top-4 z-50 mx-auto max-w-[400px] rounded-[14px] bg-[#26143f] px-4 py-3 text-center text-[15px] font-semibold leading-[20px] text-white shadow-[0_6px_20px_rgba(38,20,63,0.35)] dark:border dark:border-[#5a4a8a]"
                  data-testid="screen-back-note"
                  role="status"
               >
                  {backNote === 'leave'
                     ? 'Your answers are saved. Press Back again to leave.'
                     : 'This answer is not sent yet. Press Back again to go back without it.'}
               </p>
            ) : null}

            {stage === 'done' ? (
               <div className={card}>
                  <ConnectHero
                     image={CONNECT_HIPPOS.approved}
                     subtitle="The team will look at your answers. Make your account now so we can reach you."
                     title="All done! 🎉"
                     trail={trail('end')}
                  />
                  <a className="block" href={signUpHref}>
                     <PrimaryButton>Sign up</PrimaryButton>
                  </a>
               </div>
            ) : null}
         </div>
      </div>
   );
}

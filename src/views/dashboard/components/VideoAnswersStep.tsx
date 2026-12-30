import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { CheckCircle2, Languages, Sun, Timer } from 'lucide-react';
import posthog from 'posthog-js';

import { browserHint, canRecordHere, useClip } from '@/app/screen/intake/interviewCards/useClip';
import {
   afterHeard,
   heardNothing,
   hearVideoAnswer,
   MAX_ANSWER_SECONDS,
   MIN_ANSWER_SECONDS,
   MIN_TYPED,
   RETAKES,
   type SendOutcome,
   sendTypedAnswer,
   sendVideoAnswer,
   showVideoQuestion,
   startVideoQuestions,
   type Uploaded,
   VIDEO_COPY,
   type VideoContext,
   type VideoLanguage,
   type VideoSet
} from '@/lib/videoQuestions';
import SlideAcross from '@/components/slide/SlideAcross';
import { SLIDE_WORDS } from '@/components/slide/slideWords';
import VideoExcuseHelp from '@/components/VideoExcuseHelp';
import LoadFilm from '@/components/waiting/LoadFilm';
import { EXCUSE_COPY, type ExcuseId, excuseOf, TYPED_PUSHES } from '@/lib/videoExcuses';
import { ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

// Surprise video questions (switch video_questions): three questions from their own papers, one at a time. The
// question shows only once the camera runs, so it cannot be looked up first. New borrowers see this before they
// book their call, existing ones on the loan form before the request goes out. Logic: @/lib/videoQuestions.
//
// Nobody gets stuck here: the server not answering at the start = carry on as if the questions were off; a camera
// that does not open = the phone's camera app, or typing.

const HIPPO = {
   ready: '/hippos/prescreen/ready-to-record.webp',
   next: '/hippos/prescreen/jobvideo.webp',
   watch: '/hippos/connect/code-copied.webp',
   thanks: '/hippos/connect/connected.webp'
} as const;

const track = (event: string, props: Record<string, unknown> = {}) => {
   try {
      posthog.capture(event, props);
   } catch {
      // Analytics unavailable: the step still works.
   }
};

/** How long the live picture may stay black before we call it a camera that did not open. */
const LIVE_START_MS = 4000;
function LiveCamera({ stream, onFail }: { stream: MediaStream; onFail: () => void }) {
   const ref = useRef<HTMLVideoElement>(null);
   useEffect(() => {
      const v = ref.current;
      if (!v) return undefined;
      v.srcObject = stream;
      Promise.resolve(v.play()).catch(() => undefined);
      const timer = window.setTimeout(() => {
         if (v.readyState < 2) onFail();
      }, LIVE_START_MS);
      return () => {
         window.clearTimeout(timer);
         v.srcObject = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per stream
   }, [stream]);
   return (
      <video aria-hidden="true" autoPlay className="absolute inset-0 size-full -scale-x-100 object-cover" muted playsInline ref={ref} />
   );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Chip({ icon, children }: { icon: ReactNode; children: ReactNode }) {
   return (
      <li className="flex items-center gap-3 text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]">
         <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#f3ecff] text-[#6b55f7] dark:bg-[#2a2040] dark:text-[#b4a6ff]">
            {icon}
         </span>
         {children}
      </li>
   );
}

/** Dev preview (?state=): one screen with made-up words, no calls, no camera. */
export type VideoPreview = 'ready' | 'next' | 'rec' | 'watch' | 'fail' | 'film' | 'typing' | 'notsent' | 'silent' | 'thanks' | 'excuses' | 'excuse';
const PREVIEW_QUESTION = {
   en: 'On 3 December, ₱8,000 came into your account. Who sent it, and what was it for?',
   fil: 'Noong Disyembre 3, may pumasok na ₱8,000 sa account mo. Sino ang nagpadala, at para saan ito?'
};

export default function VideoAnswersStep({
   language,
   context,
   onDone,
   onBack,
   preview
}: {
   language: VideoLanguage;
   context: VideoContext;
   /** Answered (or nothing to ask, or we could not ask): carry on. `answered` = they finished them here. */
   onDone: (answered: boolean) => void;
   onBack?: () => void;
   preview?: VideoPreview;
}) {
   const t = VIDEO_COPY[language] ?? VIDEO_COPY.en;
   const [set, setSet] = useState<VideoSet | null>(preview ? { set: 'preview', total: 3, next: preview === 'ready' ? 1 : 2 } : null);
   const [question, setQuestion] = useState<{ en: string; fil: string } | null>(
      preview && preview !== 'ready' && preview !== 'next' ? PREVIEW_QUESTION : null
   );
   const [thanks, setThanks] = useState(preview === 'thanks');
   const [sending, setSending] = useState(false);
   const [problem, setProblem] = useState<string | null>(preview === 'notsent' ? t.notSent : null);
   const [typing, setTyping] = useState(preview === 'typing');
   const [typed, setTyped] = useState('');
   /** "I can't record this": the reasons, then the answer to the one they tapped (src/lib/videoExcuses.ts). */
   const [excuse, setExcuse] = useState<'list' | ExcuseId | null>(preview === 'excuses' ? 'list' : preview === 'excuse' ? 'people' : null);
   const pushes = useRef(0);
   /** The camera-app way: the page cannot record, so the question is shown on screen first. */
   const [filming, setFilming] = useState(preview === 'film');
   const [takes, setTakes] = useState(0);
   const [silentTakes, setSilentTakes] = useState(0);
   /** The sound check asked for another recording of this question: why, and how often so far. */
   const [heardAsk, setHeardAsk] = useState<'none' | 'hard' | null>(null);
   const heardAsks = useRef({ none: 0, hard: 0 });
   const [failures, setFailures] = useState(preview === 'fail' ? 1 : 0);
   const [early, setEarly] = useState(false);
   const [viaCamera, setViaCamera] = useState(false);
   const camApp = useRef<HTMLInputElement>(null);
   const uploaded = useRef<Uploaded | null>(null);
   const alive = useRef(true);
   const onDoneRef = useRef(onDone);
   onDoneRef.current = onDone;
   const rec = useClip(MAX_ANSWER_SECONDS, 'user');

   useEffect(() => {
      alive.current = true;
      return () => {
         alive.current = false;
      };
   }, []);

   const open = useCallback(async () => {
      const r = await startVideoQuestions(context);
      if (!alive.current) return;
      if (r === 'off' || r === null) {
         if (r === null) track('video_questions_unavailable', { context });
         onDoneRef.current(false);
         return;
      }
      track('video_questions_shown', { context, next: r.next, total: r.total });
      setSet(r);
   }, [context]);
   useEffect(() => {
      if (!preview) void open();
   }, [open, preview]);

   const clipUrl = useMemo(
      () => (rec.clip && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(rec.clip.blob) : null),
      [rec.clip]
   );
   useEffect(
      () => () => {
         if (clipUrl) URL.revokeObjectURL(clipUrl);
      },
      [clipUrl]
   );

   // The camera runs: only now is the question asked for, once per question (a retake shows the same words again,
   // and the server counts it).
   const ask = useCallback(async (): Promise<boolean> => {
      if (!set) return false;
      const q = await showVideoQuestion(set.set, set.next);
      if (!alive.current) return false;
      if (q === 'moved') {
         setQuestion(null);
         void open();
         return false;
      }
      if (q) setQuestion(q);
      return Boolean(q);
   }, [open, set]);
   useEffect(() => {
      if (preview || rec.phase !== 'rec') return;
      void ask().then((ok) => {
         // A retake already has its question on screen: a lost reply changes nothing for them.
         if (ok || question || !alive.current) return;
         rec.reset();
         setTakes((n) => Math.max(0, n - 1));
         setProblem(t.noQuestion);
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per recording
   }, [rec.phase]);

   const silent = preview === 'silent' || (rec.phase === 'preview' && !viaCamera && heardNothing(rec.clip?.voiced));
   useEffect(() => {
      if (rec.phase === 'preview' && silent) {
         setSilentTakes((n) => n + 1);
         // A recording without a voice does not use up their one "record again".
         setTakes((n) => Math.max(0, n - 1));
         track('video_question_silent', { context, n: set?.next });
      }
      if (rec.phase === 'fail') {
         setFailures((n) => n + 1);
         setTakes((n) => Math.max(0, n - 1));
         track('video_question_failed', { context, n: set?.next, reason: rec.reason, browser: browserHint(navigator.userAgent) });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per recording
   }, [rec.phase, rec.clip]);

   const record = () => {
      setProblem(null);
      setHeardAsk(null);
      setEarly(false);
      setViaCamera(false);
      uploaded.current = null;
      if (!canRecordHere()) {
         setFilming(true);
         return;
      }
      setFilming(false);
      setTakes((n) => n + 1);
      void rec.start();
   };
   const stop = () => {
      if (rec.seconds < MIN_ANSWER_SECONDS || !question) return setEarly(true);
      rec.stop();
      return undefined;
   };

   const after = (r: SendOutcome) => {
      if (!alive.current) return;
      setSending(false);
      if (!r.ok) {
         if (r.error === 'moved') {
            // Already answered (another tab, or the reply got lost): pick up where the server is.
            next();
            void open();
            return;
         }
         setProblem(r.error === 'too_big' ? t.tooBig : r.error === 'signin' ? t.signin : t.notSent);
         setFailures((n) => n + 1);
         track('video_question_not_sent', { context, n: set?.next, error: r.error });
         return;
      }
      track('video_question_sent', { context, n: set?.next, via: typing ? 'typed' : viaCamera ? 'camera' : 'page' });
      if (r.done || !r.next || !set) {
         track('video_questions_done', { context });
         setThanks(true);
         return;
      }
      setSet({ ...set, next: r.next });
      next();
   };
   const next = () => {
      rec.reset();
      uploaded.current = null;
      setQuestion(null);
      setProblem(null);
      setTyping(false);
      setTyped('');
      setExcuse(null);
      pushes.current = 0;
      setFilming(false);
      setViaCamera(false);
      setTakes(0);
      setSilentTakes(0);
      setHeardAsk(null);
      heardAsks.current = { none: 0, hard: 0 };
      setFailures(0);
      setEarly(false);
   };
   const send = () => {
      if (!set || !rec.clip || sending || preview) return;
      setSending(true);
      setProblem(null);
      const q = { set: set.set, n: set.next };
      const clip = { ...rec.clip, via: viaCamera ? ('camera' as const) : ('page' as const) };
      void (async () => {
         // The sound check first (only the voice goes, and only when it is on): a clip nobody can hear is not sent.
         // Not again for a clip that is already in the storage (its reply got lost).
         const heard = set.hear && !viaCamera && !uploaded.current ? await hearVideoAnswer(q, clip.blob) : 'skip';
         if (!alive.current) return;
         const then = afterHeard(heard, heardAsks.current);
         if (set.hear) track('video_question_heard', { context, n: q.n, heard, then, via: clip.via });
         if (then === 'send') return void sendVideoAnswer(q, clip, uploaded).then(after);
         heardAsks.current = { ...heardAsks.current, [then]: heardAsks.current[then] + 1 };
         // Asked to record again: that does not use up their one "record again".
         setTakes((n) => Math.max(0, n - 1));
         setSending(false);
         setHeardAsk(then);
         return undefined;
      })();
   };
   const sendTyped = () => {
      if (!set || sending || preview || typed.trim().length < MIN_TYPED) return;
      const why = pushes.current < TYPED_PUSHES ? excuseOf(typed) : null;
      if (why) {
         pushes.current += 1;
         track('video_question_excuse', { context, n: set.next, excuse: why, how: 'typed' });
         setProblem(EXCUSE_COPY.typed[language]);
         return;
      }
      setSending(true);
      setProblem(null);
      void sendTypedAnswer({ set: set.set, n: set.next }, typed.trim()).then(after);
   };
   /** Typing and the camera app both show the question on the page: it is asked for then. */
   const reveal = (then: () => void) => {
      setProblem(null);
      if (question || preview) return then();
      void ask().then((ok) => (alive.current ? (ok ? then() : setProblem(t.noQuestion)) : undefined));
      return undefined;
   };

   // ── screens ─────────────────────────────────────────────────────────────────────────────────────────
   // Never recorded: the questions are about their money (ph-no-capture: PostHog, data-clarity-mask: Clarity).
   const box = 'ph-no-capture flex flex-col gap-4 px-5 pb-6 pt-5';
   const words = question ? question[language] : null;
   // Indonesian, Thai and Vietnamese readers get the English words, swapped by the page translator: only Filipino is left alone.
   const noSwap = language === 'fil' ? true : undefined;

   if (thanks) {
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            <ConnectHero image={HIPPO.thanks} subtitle={t.thanksLine} title={t.thanks} />
            <PrimaryButton onClick={() => onDone(true)}>{t.carryOn}</PrimaryButton>
         </div>
      );
   }
   if (!set) {
      return (
         <div aria-busy="true" className="grid min-h-[320px] place-items-center" data-testid="video-answers-loading">
            <LoadFilm film="notepad" label="Loading" />
         </div>
      );
   }

   const trail = (
      <div className="flex items-center gap-3">
         <div aria-hidden="true" className="flex flex-1 gap-1.5">
            {Array.from({ length: set.total }, (_, i) => (
               <span className={`h-2 flex-1 rounded-full ${i < set.next ? 'bg-[#6b55f7]' : 'bg-[#e7e2ee] dark:bg-[#2f2640]'}`} key={i} />
            ))}
         </div>
         <span className="text-[13px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">{t.count(set.next, set.total)}</span>
      </div>
   );
   const note = problem ? (
      <p
         className="rounded-[14px] bg-[#fff4e5] px-4 py-3 text-[15px] leading-[20px] text-[#7a4b00] dark:bg-[#3a2a10] dark:text-[#ffd79a]"
         role="alert"
      >
         {problem}
      </p>
   ) : null;
   const questionCard = words ? (
      <p className="rounded-[18px] border-2 border-[#e5ddf0] bg-[#f8f1ff] px-4 py-4 text-[19px] font-bold leading-[26px] text-[#3b2f4a] dark:border-[#3a2d4f] dark:bg-[#221a31] dark:text-[#f5f0ff]">
         {words}
      </p>
   ) : null;
   const cameraInput = (
      <input
         accept="video/*"
         capture="user"
         hidden
         onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            uploaded.current = null;
            setProblem(null);
            setViaCamera(true);
            setFilming(false);
            rec.fromFile(f);
         }}
         ref={camApp}
         type="file"
      />
   );
   const typeLink = (
      <GhostButton
         onClick={() =>
            reveal(() => {
               track('video_question_typing', { context, n: set.next });
               setTyping(true);
            })
         }
      >
         {t.type}
      </GhostButton>
   );

   if (typing) {
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            {trail}
            {questionCard}
            <textarea
               aria-label={t.typePlaceholder}
               className="min-h-[120px] w-full rounded-[16px] border-2 border-[#e5ddf0] bg-white px-4 py-3 text-[16px] leading-[22px] text-[#3b2f4a] outline-none focus:border-[#6b55f7] dark:border-[#3a2d4f] dark:bg-[#171024] dark:text-[#f5f0ff]"
               maxLength={1000}
               onChange={(e) => setTyped(e.target.value)}
               placeholder={t.typePlaceholder}
               value={typed}
            />
            {note}
            <PrimaryButton busy={sending} disabled={sending || typed.trim().length < MIN_TYPED} onClick={sendTyped}>
               {sending ? t.sending : t.send}
            </PrimaryButton>
            <GhostButton disabled={sending} onClick={() => setTyping(false)}>
               {t.back}
            </GhostButton>
         </div>
      );
   }

   const recording = preview === 'rec' || rec.phase === 'rec' || rec.phase === 'starting';
   if (recording) {
      const ready = preview === 'rec' || (rec.phase === 'rec' && Boolean(words));
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            {trail}
            <div className="relative h-[min(58vh,520px)] w-full overflow-hidden rounded-[22px] bg-[#1b1426]">
               {rec.live ? <LiveCamera onFail={() => rec.fail('preview')} stream={rec.live} /> : null}
               <div className="absolute inset-x-3 top-3 rounded-[16px] bg-white/95 px-4 py-3 text-[18px] font-bold leading-[24px] text-[#3b2f4a] shadow-[0_6px_18px_rgba(27,20,38,0.35)]">
                  {ready ? words : rec.phase === 'starting' ? t.starting : t.asking}
               </div>
               {ready ? (
                  <span
                     className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 text-[14px] font-bold tabular-nums text-white"
                     data-i18n-skip
                  >
                     <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-[#ff4d4f] motion-reduce:animate-none" />
                     {clock(rec.seconds)} / {clock(MAX_ANSWER_SECONDS)}
                  </span>
               ) : null}
            </div>
            <PrimaryButton disabled={!ready} onClick={stop}>
               {early && rec.seconds < MIN_ANSWER_SECONDS ? t.keepTalking : t.done}
            </PrimaryButton>
         </div>
      );
   }

   if (heardAsk && rec.phase === 'preview') {
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            <ConnectHero image={HIPPO.ready} title={heardAsk === 'hard' ? t.unclear : t.silent} trail={trail} />
            <PrimaryButton onClick={record}>{t.again}</PrimaryButton>
            {heardAsks.current.none > 1 ? typeLink : null}
         </div>
      );
   }

   if (silent && (preview || rec.phase === 'preview')) {
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            <ConnectHero image={HIPPO.ready} title={t.silent} trail={trail} />
            <PrimaryButton onClick={record}>{t.again}</PrimaryButton>
            {silentTakes > 1 ? typeLink : null}
         </div>
      );
   }

   if (preview === 'watch' || preview === 'notsent' || rec.phase === 'preview') {
      const left = viaCamera ? 1 : RETAKES + 1 - takes;
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            <ConnectHero image={HIPPO.watch} title={sending ? t.sending : t.watch} trail={trail} />
            {clipUrl ? (
               <video
                  aria-label={t.watch}
                  className="max-h-[42vh] w-full rounded-[22px] bg-[#1b1426] object-contain"
                  controls
                  playsInline
                  preload="metadata"
                  src={clipUrl}
               />
            ) : (
               <div className="h-[260px] w-full rounded-[22px] bg-[#1b1426]" />
            )}
            {note}
            <SlideAcross
               busy={sending}
               button={problem ? t.sendAgain : t.send}
               doing={SLIDE_WORDS[language].sendingVideo}
               label={SLIDE_WORDS[language].slideVideo}
               onGo={send}
               onTry={(end) => track('video_question_slide', { context, end })}
            />
            {sending || left <= 0 ? null : viaCamera ? (
               <GhostButton onClick={() => camApp.current?.click()}>{t.again}</GhostButton>
            ) : (
               <GhostButton onClick={record}>{t.againOnce}</GhostButton>
            )}
            {!sending && failures > 1 ? typeLink : null}
            {cameraInput}
         </div>
      );
   }

   // The page cannot record: their own camera app, with the question on screen.
   if (filming) {
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            <ConnectHero image={HIPPO.ready} title={words ? t.count(set.next, set.total) : t.failed} trail={trail} />
            {questionCard}
            {note}
            {words ? (
               <PrimaryButton onClick={() => camApp.current?.click()}>{t.film}</PrimaryButton>
            ) : (
               <PrimaryButton onClick={() => reveal(() => undefined)}>{t.showQuestion}</PrimaryButton>
            )}
            {typeLink}
            {cameraInput}
         </div>
      );
   }

   if (preview === 'fail' || rec.phase === 'fail') {
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            <ConnectHero image={HIPPO.ready} subtitle={rec.reason === 'denied' ? t.denied : undefined} title={t.failed} trail={trail} />
            {note}
            <PrimaryButton onClick={record}>{t.tryAgain}</PrimaryButton>
            <GhostButton onClick={() => reveal(() => setFilming(true))}>{t.useCamera}</GhostButton>
            {typeLink}
         </div>
      );
   }

   if (excuse) {
      return (
         <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
            {trail}
            <VideoExcuseHelp
               lang={language}
               onPick={(id) => {
                  setExcuse(id);
                  if (id !== 'list') track('video_question_excuse', { context, n: set.next, excuse: id, how: 'tapped' });
               }}
               onRecord={() => setExcuse(null)}
               picked={excuse}
            />
         </div>
      );
   }

   const first = set.next === 1;
   return (
      <div className={box} data-clarity-mask="true" data-i18n-skip={noSwap} data-testid="video-answers">
         <ConnectHero
            image={first ? HIPPO.ready : HIPPO.next}
            subtitle={first ? t.subtitle : t.appears}
            title={first ? t.title : t.next}
            trail={trail}
         />
         {first ? (
            <ul className="flex flex-col gap-2.5">
               <Chip icon={<Languages aria-hidden="true" className="size-4" />}>{t.language}</Chip>
               <Chip icon={<Timer aria-hidden="true" className="size-4" />}>{t.length}</Chip>
               <Chip icon={<Sun aria-hidden="true" className="size-4" />}>{t.place}</Chip>
               <Chip icon={<CheckCircle2 aria-hidden="true" className="size-4" />}>{t.appears}</Chip>
            </ul>
         ) : null}
         {note}
         <PrimaryButton onClick={record}>{t.record}</PrimaryButton>
         <GhostButton onClick={() => setExcuse('list')}>{EXCUSE_COPY.link[language]}</GhostButton>
         {onBack ? <GhostButton onClick={onBack}>{t.back}</GhostButton> : null}
         {first ? <p className="text-center text-[13px] leading-[18px] text-[#7b6b8c] dark:text-[#b9abcc]">{t.onlyTeam}</p> : null}
      </div>
   );
}

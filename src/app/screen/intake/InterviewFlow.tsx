// Income interview inside the income questions (spec 3.9–3.11), behind prescreen_config.interview.
// A chat-like stack: one question per card, tap answers first, "Type it instead" under them, a short
// recorded answer for the video questions, progress as "2 of about 5". Every card has a way forward:
// options, typing, or "I can't right now" — nothing here can leave someone stuck.
// The questions and every rule are the engine's (src/lib/intake/interview.ts); the server replays the
// saved raw answers through its own copy and never trusts what this screen worked out. Nothing about a
// tier, a score or a bar is ever shown.
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { langOf } from '@/app/screen/intake/copy';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { readIntakeCard, saveIntakeCard, uploadIntakeFiles } from '@/lib/intake/api';
import { type IntakeAnswers, type IntakeReads, MAX_FILES } from '@/lib/intake/cards';
import {
   applyAnswer,
   type Evidence,
   evidenceOf,
   type InterviewState,
   needsAi,
   nextQuestion,
   type Question,
   type RawAnswer,
   UI_COPY
} from '@/lib/intake/interview';
import {
   classifySaved,
   finishInterview,
   followWording,
   readSavedVideo,
   saveStep,
   startInterview,
   uploadInterviewClip
} from '@/lib/intake/interviewApi';
import { afterCards, PHOTO_CARD, progressText, resumeState } from '@/lib/intake/interviewUi';
import { CONNECT_HIPPOS, ConnectHero, GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

type Ask = Extract<Question, { done: false }>;
/** The pre-screening page's own recorder (AnswerRecorder in src/app/screen/page.tsx), passed in so it is reused, not copied. */
export type RecorderProps = {
   busy: boolean;
   onUse: (clip: { video: Blob | null; audio: Blob | null; seconds: number; url: string | null }) => void;
   maxSeconds?: number;
   useLabel?: string;
   onTypeInstead?: (text: string) => void;
};

const cardClass = 'flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card';
const optionClass =
   'w-full rounded-[14px] border-2 border-[#e2dcee] bg-white px-4 py-3 text-left text-[15px] font-semibold text-[#594d65] transition active:scale-[0.99] disabled:opacity-60 dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]';
const fieldClass =
   'w-full rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 py-2.5 text-[16px] text-[#3b2f4a] placeholder:text-[#b3a9c2] focus:border-[#7661f9] focus:outline-none dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]';
const DOC_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const COPY = {
   send: { en: 'Send', fil: 'I-send' },
   checking: { en: 'One moment…', fil: 'Sandali lang…' },
   cantRecord: { en: 'I can’t record right now', fil: 'Hindi ako makapag-record ngayon' },
   recordInstead: { en: 'Record a short answer instead', fil: 'Mag-record na lang ng maikling sagot' },
   useVideo: { en: 'Send this answer', fil: 'I-send ang sagot na ito' },
   uploadFailed: {
      en: 'That didn’t go through. Try again, or tap “I don’t have one right now”.',
      fil: 'Hindi naipadala. Subukan ulit, o i-tap ang “Wala ako ngayon”.'
   },
   typeHere: { en: 'Type your answer', fil: 'I-type ang sagot mo' },
   back: { en: 'Change my last answer', fil: 'Palitan ang huli kong sagot' }
} as const;

export default function InterviewFlow({
   token,
   answers,
   reads,
   locale,
   Recorder,
   onDone
}: {
   token: string;
   answers: IntakeAnswers;
   reads: IntakeReads;
   locale: string;
   /** Missing (or the camera is blocked): the video cards offer typing after one failed try, so nobody is stuck. */
   Recorder?: ComponentType<RecorderProps>;
   /** The interview is over, or is off for this pre-screening: go on exactly as before. */
   onDone: () => void;
}) {
   const lang = langOf(locale);
   const [state, setState] = useState<InterviewState | null>(null);
   const [ev, setEv] = useState<Evidence>(() => evidenceOf(answers, reads));
   const [liveReads, setLiveReads] = useState<IntakeReads>(reads);
   const [liveAnswers, setLiveAnswers] = useState<IntakeAnswers>(answers);
   const [busy, setBusy] = useState(false);
   const [typing, setTyping] = useState(false);
   const [recording, setRecording] = useState(false);
   const [text, setText] = useState('');
   const [note, setNote] = useState<string | null>(null);
   // The state before the last answer, kept while that answer can still be changed (a tap or a typed answer the
   // parser read; not once the server has read it: a recording, a photo, or an AI-read reply).
   const [undo, setUndo] = useState<InterviewState | null>(null);
   const [wording, setWording] = useState<{ id: string; question: string; options: Array<{ id: string; label: string }> } | null>(null);
   const shownAt = useRef(performance.now());
   const finished = useRef(false);
   const fileInput = useRef<HTMLInputElement>(null);

   // Is it on for this pre-screening? Off (or the call failed) → today's flow, at once.
   useEffect(() => {
      let alive = true;
      void startInterview(token).then((reply) => {
         if (!alive) return;
         if (afterCards(reply, reply === null) === 'skip') return onDone();
         const resumed = resumeState(answers, reads, reply?.steps ?? []);
         setEv(resumed.ev);
         setState(resumed.state);
         trackPrescreenStep('interview:start', { resumed: resumed.used });
      });
      return () => {
         alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once
   }, []);

   const q = useMemo(() => (state ? nextQuestion(state, ev, lang) : null), [state, ev, lang]);

   // The end: the server works out its (team-only) summary; the applicant just goes on.
   useEffect(() => {
      if (!q?.done || finished.current) return;
      finished.current = true;
      trackPrescreenStep('interview:done', { asked: state?.asked ?? 0, why: q.why });
      void finishInterview(token).finally(onDone);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finish
   }, [q?.done]);

   // A new card: reset the inputs, start the clock, and ask for the follow-up's wording (the rule-written one shows meanwhile).
   const qid = q && !q.done ? `${q.id}:${q.level}:${state?.asked}` : null;
   useEffect(() => {
      if (!q || q.done) return;
      shownAt.current = performance.now();
      setTyping(false);
      setRecording(false);
      setText('');
      setNote(null);
      setWording(null);
      trackPrescreenStep(`interview:${q.id}`, { level: q.level, n: q.progress.n });
      window.scrollTo(0, 0);
      if (q.kind === 'follow' && q.contra !== 'said_vs_shown' && !q.last) {
         const id = qid;
         void followWording(token, lang).then((w) => {
            const ids = new Set(q.options.map((o) => o.id));
            if (id === qid && w?.question && w.options?.length && w.options.every((o) => ids.has(o.id)))
               setWording({ id: q.id, question: w.question, options: w.options });
         });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per card
   }, [qid]);

   /** One answer: saved raw, read by the AI only when the engine says the parser could not, then applied. */
   const answer = useCallback(
      async (ask: Ask, raw: RawAnswer, extra: { videoPath?: string | null; evidence?: Evidence } = {}) => {
         if (!state || busy) return;
         setBusy(true);
         const ms = Math.round(performance.now() - shownAt.current);
         const withMs = { ...raw, ms } as RawAnswer;
         const seq = state.asked + 1;
         const evidence = extra.evidence ?? ev;
         const saved = await saveStep(token, {
            seq,
            qid: ask.id,
            kind: ask.kind,
            fact: ask.fact,
            level: ask.level,
            raw: raw.kind === 'text' ? raw.text : null,
            option: raw.kind === 'option' ? raw.id : raw.kind === 'photo' ? (raw.ok ? 'photo_read' : 'photo_unread') : null,
            ms,
            videoPath: extra.videoPath ?? null,
            retakes: raw.kind === 'video' ? (raw.retakes ?? 0) : null
         });
         let next: InterviewState;
         if (raw.kind === 'video' && extra.videoPath && saved) {
            const read = await readSavedVideo(token, seq);
            next = applyAnswer(state, evidence, { ...withMs, kind: 'video', read, retakes: raw.retakes ?? 0 });
         } else if (raw.kind === 'text' && saved && needsAi(state, evidence, withMs)) {
            next = applyAnswer(state, evidence, withMs, await classifySaved(token, seq));
         } else next = applyAnswer(state, evidence, withMs);
         if (extra.evidence) setEv(extra.evidence);
         setUndo(
            raw.kind === 'option' || (raw.kind === 'text' && !next.last?.typedFallback && next.last?.how !== 'ai' && next.ai === state.ai)
               ? state
               : null
         );
         setState(next);
         setBusy(false);
      },
      [state, busy, ev, token]
   );

   const onPhoto = async (ask: Ask, files: File[]) => {
      const card = PHOTO_CARD[ask.photo ?? 'proof'] ?? 'extra';
      if (!files.length) return;
      if (files.some((f) => !DOC_TYPES.has(f.type) || f.size > 10 * 1024 * 1024)) return setNote(COPY.uploadFailed[lang]);
      setBusy(true);
      setNote(COPY.checking[lang]);
      const sent = await uploadIntakeFiles(token, card, files.slice(0, card === 'extra' ? 2 : MAX_FILES[card]));
      if (!sent) {
         setBusy(false);
         return setNote(COPY.uploadFailed[lang]);
      }
      const read = await readIntakeCard(token, card, sent);
      const nextReads = { ...liveReads, [card]: read };
      setLiveReads(nextReads);
      // Saved as that card's answer (like every other upload), so the server's own read is tied to this file
      // and counts as evidence when it replays the interview.
      const value = card === 'extra' ? { v: 'other_account' as const, files: sent } : { files: sent };
      const nextAnswers: IntakeAnswers =
         card === 'extra' ? { ...liveAnswers, mismatch: value as IntakeAnswers['mismatch'] } : { ...liveAnswers, [card]: value };
      saveIntakeCard(token, card === 'extra' ? 'mismatch' : card, value);
      setLiveAnswers(nextAnswers);
      setBusy(false);
      setNote(null);
      await answer(ask, { kind: 'photo', ok: read.status === 'read' && read.readable }, { evidence: evidenceOf(nextAnswers, nextReads) });
   };

   const onClip = async (ask: Ask, clip: { video: Blob | null; audio: Blob | null }, retakes: number) => {
      const blob = clip.video ?? clip.audio;
      setBusy(true);
      setNote(COPY.checking[lang]);
      const path = blob ? await uploadInterviewClip(token, ask.video ?? ask.contra ?? 'answer', blob) : null;
      setBusy(false);
      setNote(null);
      // An upload that failed counts as a recording that did not work: the card then offers typing.
      await answer(ask, { kind: 'video', read: null, retakes }, { videoPath: path });
   };

   if (!state || !q || q.done) return null;
   const shown =
      wording && wording.id === q.id
         ? { text: `${q.last ? UI_COPY.last[lang] : ''}${wording.question}`, options: wording.options }
         : { text: q.text, options: q.options };
   const typeBox = (
      <form
         className="flex flex-col gap-2"
         onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void answer(q, { kind: 'text', text: text.trim() });
         }}
      >
         <input
            aria-label={COPY.typeHere[lang]}
            autoFocus
            className={fieldClass}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            placeholder={COPY.typeHere[lang]}
            value={text}
         />
         <PrimaryButton disabled={busy || !text.trim()} type="submit">
            {busy ? COPY.checking[lang] : COPY.send[lang]}
         </PrimaryButton>
      </form>
   );
   const isVideoCard = q.kind === 'video';
   const showRecorder = Boolean(Recorder) && (isVideoCard || recording);

   return (
      <div className={cardClass} key={qid}>
         <p aria-live="polite" className="text-[13px] font-semibold text-[#8a7f99] dark:text-[#b3a9c2]">
            {progressText(UI_COPY.progress[lang], q.progress.n, q.progress.of)}
         </p>
         <ConnectHero image={CONNECT_HIPPOS.hello} subtitle={q.sub ?? ''} title={shown.text} />

         {showRecorder && Recorder ? (
            <Recorder
               busy={busy}
               maxSeconds={q.maxSeconds ?? 45}
               onTypeInstead={(typed) => void answer(q, { kind: 'text', text: typed })}
               onUse={(clip) => void onClip(q, clip, 0)}
               useLabel={COPY.useVideo[lang]}
            />
         ) : null}

         {q.kind === 'photo' ? (
            <>
               <input
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  multiple={q.photo === 'history'}
                  onChange={(e) => {
                     void onPhoto(q, Array.from(e.target.files ?? []));
                     e.target.value = '';
                  }}
                  ref={fileInput}
                  type="file"
               />
               <PrimaryButton disabled={busy} onClick={() => fileInput.current?.click()}>
                  {busy ? COPY.checking[lang] : UI_COPY.addPhoto[lang]}
               </PrimaryButton>
               <GhostButton disabled={busy} onClick={() => void answer(q, { kind: 'option', id: 'none' })}>
                  {UI_COPY.noPhoto[lang]}
               </GhostButton>
            </>
         ) : null}

         {q.kind !== 'photo' && !isVideoCard && !typing && !recording ? (
            <div className="flex flex-col gap-2" role="group">
               {shown.options.map((o) => (
                  <button
                     className={optionClass}
                     disabled={busy}
                     key={o.id}
                     onClick={() => void answer(q, { kind: 'option', id: o.id })}
                     type="button"
                  >
                     {o.label}
                  </button>
               ))}
            </div>
         ) : null}

         {/* Typing: under the options on a question card; on a video card only after a recording that did not work. */}
         {q.allowType && !isVideoCard && !recording ? (
            typing ? (
               typeBox
            ) : (
               <GhostButton onClick={() => setTyping(true)}>{UI_COPY.typeInstead[lang]}</GhostButton>
            )
         ) : null}
         {isVideoCard && q.allowType ? typeBox : null}
         {q.kind === 'follow' && q.allowVideo && Recorder && !recording && !typing ? (
            <GhostButton onClick={() => setRecording(true)}>{COPY.recordInstead[lang]}</GhostButton>
         ) : null}

         {/* A video card always has a way forward, with or without a working camera. */}
         {isVideoCard && !q.allowType ? (
            <GhostButton disabled={busy} onClick={() => void answer(q, { kind: 'video', read: null, retakes: 0 })}>
               {COPY.cantRecord[lang]}
            </GhostButton>
         ) : null}

         {undo && !busy ? (
            <GhostButton
               onClick={() => {
                  // Back: the question before shows again; the new answer replaces the saved one (marked revised).
                  trackPrescreenStep('interview:back', { n: undo.asked + 1 });
                  setState(undo);
                  setUndo(null);
               }}
            >
               {COPY.back[lang]}
            </GhostButton>
         ) : null}
         {note ? <p className="text-[14px] text-[#594d65] dark:text-[#d9cfe8]">{note}</p> : null}
      </div>
   );
}

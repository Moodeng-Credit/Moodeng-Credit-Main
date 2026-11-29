// Income interview inside the income questions (spec 3.9–3.11), behind prescreen_config.interview.
// A chat-like stack: one question per card, tap answers first, "Type it instead" under them, a short
// recorded answer for the video questions, progress as "2 of about 5". Every card has a way forward:
// options, typing, or "I can't right now" — nothing here can leave someone stuck.
// The questions and every rule are the engine's (src/lib/intake/interview.ts); the server replays the
// saved raw answers through its own copy and never trusts what this screen worked out. Nothing about a
// tier, a score or a bar is ever shown.
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { langOf } from '@/app/screen/intake/copy';
import { AlmostCard, AskCard, EndCard, PhotoCard, type RecorderProps, VideoCard } from '@/app/screen/intake/interviewCards/cards';
import DialogueBox from '@/app/screen/intake/interviewCards/DialogueBox';
import { CARD_STRINGS } from '@/app/screen/intake/interviewCards/strings';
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
   type HelpTurn,
   helpTurn,
   readSavedVideo,
   saveStep,
   startInterview,
   uploadInterviewClip
} from '@/lib/intake/interviewApi';
import { afterCards, PHOTO_CARD, progressText, resumeState } from '@/lib/intake/interviewUi';
import { GhostButton } from '@/views/dashboard/components/connectKit';

export type { RecorderProps };

type Ask = Extract<Question, { done: false }>;

const cardClass = 'flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card';
const DOC_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export default function InterviewFlow({
   token,
   answers,
   reads,
   locale,
   Recorder,
   onDone
}: {
   token: string;
   /** Missing on the resume page (after the pre-screening was sent): they come with the start reply. */
   answers?: IntakeAnswers;
   reads?: IntakeReads;
   locale: string;
   /** Missing (or the camera is blocked): the video cards offer typing after one failed try, so nobody is stuck. */
   Recorder?: ComponentType<RecorderProps>;
   /** The interview is over, or is off for this pre-screening: go on exactly as before. */
   onDone: () => void;
}) {
   const lang = langOf(locale);
   const [state, setState] = useState<InterviewState | null>(null);
   const [ev, setEv] = useState<Evidence>(() => evidenceOf(answers ?? {}, reads ?? {}));
   const [liveReads, setLiveReads] = useState<IntakeReads>(reads ?? {});
   const [liveAnswers, setLiveAnswers] = useState<IntakeAnswers>(answers ?? {});
   const [busy, setBusy] = useState(false);
   const [recording, setRecording] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   // The state before the last answer, kept while that answer can still be changed (a tap or a typed answer the
   // parser read; not once the server has read it: a recording, a photo, or an AI-read reply).
   const [undo, setUndo] = useState<InterviewState | null>(null);
   // The help rounds: the server's current ask (or its ending line). Null = not in the help rounds.
   const [help, setHelp] = useState<HelpTurn | null>(null);
   const [wording, setWording] = useState<{ id: string; question: string; options: Array<{ id: string; label: string }> } | null>(null);
   const shownAt = useRef(performance.now());
   const finished = useRef(false);

   // Is it on for this pre-screening? Off (or the call failed) → today's flow, at once.
   useEffect(() => {
      let alive = true;
      void startInterview(token).then((reply) => {
         if (!alive) return;
         if (afterCards(reply, reply === null) === 'skip') return onDone();
         // The resume page has no income cards open: their saved answers and reads come with the reply.
         const a = answers ?? reply?.answers ?? {};
         const r = reads ?? reply?.reads ?? {};
         setLiveAnswers(a);
         setLiveReads(r);
         const resumed = resumeState(a, r, reply?.steps ?? []);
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
      // Then the help rounds, if the server has one thing to ask ("Almost there"); otherwise straight on.
      void finishInterview(token)
         .then(() => helpTurn(token, lang))
         .then((h) => (h && (!h.done || h.text) ? setHelp(h) : onDone()))
         .catch(onDone);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finish
   }, [q?.done]);

   // A new card: reset the inputs, start the clock, and ask for the follow-up's wording (the rule-written one shows meanwhile).
   const qid = q && !q.done ? `${q.id}:${q.level}:${state?.asked}` : null;
   useEffect(() => {
      if (!q || q.done) return;
      shownAt.current = performance.now();
      setRecording(false);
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
      if (files.some((f) => !DOC_TYPES.has(f.type) || f.size > 10 * 1024 * 1024)) return setNote(CARD_STRINGS.uploadFailed[lang]);
      setBusy(true);
      setNote(CARD_STRINGS.checking[lang]);
      const sent = await uploadIntakeFiles(token, card, files.slice(0, card === 'extra' ? 2 : MAX_FILES[card]));
      if (!sent) {
         setBusy(false);
         return setNote(CARD_STRINGS.uploadFailed[lang]);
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
      setNote(CARD_STRINGS.checking[lang]);
      const path = blob ? await uploadInterviewClip(token, ask.video ?? ask.contra ?? 'answer', blob) : null;
      setBusy(false);
      setNote(null);
      // An upload that failed counts as a recording that did not work: the card then offers typing.
      await answer(ask, { kind: 'video', read: null, retakes }, { videoPath: path });
   };

   if (help) {
      const H = (k: keyof typeof CARD_STRINGS) => CARD_STRINGS[k][lang];
      const turn = async (input: { item: string; result: 'given' | 'cant' | 'later' }) => {
         setBusy(true);
         const next = await helpTurn(token, lang, input);
         setBusy(false);
         setNote(null);
         if (!next || (next.done && !next.text && !next.link)) return onDone();
         setHelp(next);
      };
      const add = async (files: File[]) => {
         if (help.done || !files.length) return;
         if (files.some((f) => !DOC_TYPES.has(f.type) || f.size > 10 * 1024 * 1024)) return setNote(H('uploadFailed'));
         setBusy(true);
         setNote(H('checking'));
         const sent = await uploadIntakeFiles(token, help.card, files.slice(0, MAX_FILES[help.card]));
         if (!sent) {
            setBusy(false);
            return setNote(H('uploadFailed'));
         }
         saveIntakeCard(token, help.card, { files: sent });
         await readIntakeCard(token, help.card, sent);
         await turn({ item: help.item, result: 'given' });
      };
      return (
         <div className={cardClass} key={help.done ? 'help-end' : `${help.item}:${help.alt ?? ''}`}>
            <DialogueBox line={help.done ? (help.text ?? H('laterLine')) : help.text} name={H('name')} />
            {help.done ? (
               <EndCard label={H('goOn')} link={help.link} onDone={onDone} />
            ) : (
               <AlmostCard
                  busy={busy}
                  labels={{ add: H('addPhoto'), cant: H('cant'), later: H('later'), busy: H('checking') }}
                  multiple={help.multiple}
                  onCant={() => void turn({ item: help.item, result: 'cant' })}
                  onFiles={(files) => void add(files)}
                  onLater={() => void turn({ item: help.item, result: 'later' })}
               />
            )}
            {note ? <p className="text-[14px] text-[#594d65] dark:text-[#d9cfe8]">{note}</p> : null}
         </div>
      );
   }
   if (!state || !q || q.done) return null;
   const shown =
      wording && wording.id === q.id
         ? { text: `${q.last ? UI_COPY.last[lang] : ''}${wording.question}`, options: wording.options }
         : { text: q.text, options: q.options };
   const L = (k: keyof typeof CARD_STRINGS) => CARD_STRINGS[k][lang];
   const typeLabels = { typeInstead: L('typeInstead'), placeholder: L('typeHere'), send: L('send'), busy: L('checking') };
   const isVideoCard = q.kind === 'video';
   const clip = (c: { video: Blob | null; audio: Blob | null }) => void onClip(q, c, 0);

   return (
      <div className={cardClass} key={qid}>
         <p aria-live="polite" className="text-[13px] font-semibold text-[#8a7f99] dark:text-[#b3a9c2]">
            {progressText(UI_COPY.progress[lang], q.progress.n, q.progress.of)}
         </p>
         <DialogueBox line={shown.text} name={L('name')} sub={q.sub} />

         {isVideoCard || recording ? (
            <VideoCard
               Recorder={Recorder}
               allowType={isVideoCard ? q.allowType : false}
               busy={busy}
               labels={{ use: L('useVideo'), cant: L('cantRecord'), placeholder: L('typeHere'), send: L('send'), busy: L('checking') }}
               maxSeconds={q.maxSeconds ?? 45}
               onCant={() => (isVideoCard ? void answer(q, { kind: 'video', read: null, retakes: 0 }) : setRecording(false))}
               onClip={clip}
               onType={(typed) => void answer(q, { kind: 'text', text: typed })}
            />
         ) : q.kind === 'photo' ? (
            <PhotoCard
               busy={busy}
               labels={{ add: L('addPhoto'), none: L('noPhoto'), busy: L('checking') }}
               multiple={q.photo === 'history'}
               onFiles={(files) => void onPhoto(q, files)}
               onNone={() => void answer(q, { kind: 'option', id: 'none' })}
            />
         ) : (
            <AskCard
               allowType={q.allowType}
               busy={busy}
               extra={
                  q.kind === 'follow' && q.allowVideo && Recorder ? (
                     <GhostButton onClick={() => setRecording(true)}>{L('recordInstead')}</GhostButton>
                  ) : null
               }
               labels={typeLabels}
               onPick={(id) => void answer(q, { kind: 'option', id })}
               onType={(typed) => void answer(q, { kind: 'text', text: typed })}
               options={shown.options}
            />
         )}

         {undo && !busy ? (
            <GhostButton
               onClick={() => {
                  // Back: the question before shows again; the new answer replaces the saved one (marked revised).
                  trackPrescreenStep('interview:back', { n: undo.asked + 1 });
                  setState(undo);
                  setUndo(null);
               }}
            >
               {L('back')}
            </GhostButton>
         ) : null}
         {note ? <p className="text-[14px] text-[#594d65] dark:text-[#d9cfe8]">{note}</p> : null}
      </div>
   );
}

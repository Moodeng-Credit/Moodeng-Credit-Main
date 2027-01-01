// Income interview inside the income questions (spec 3.9–3.12), behind prescreen_config.interview, in the
// approved design (reg-cards/HANDOFF.md): one Scene that never reloads; Moodeng types each line; answers rise
// once she has spoken; one purple button per card. Every card has a way forward (answers, typing, "I don't
// have one", the video fallbacks) — nothing here can leave someone stuck.
// The questions and every rule are the engine's (src/lib/intake/interview.ts); the server replays the saved
// raw answers through its own copy and never trusts what this screen worked out. Nothing about a tier, a score
// or a bar is ever shown. Off (or the start call fails): nothing of this mounts, today's flow goes on.
import {
   cloneElement,
   type ComponentType,
   isValidElement,
   type ReactNode,
   Suspense,
   useCallback,
   useEffect,
   useMemo,
   useRef,
   useState
} from 'react';

// HOOK statement step (spec 3.11 update): the history question becomes the statement step when it is on.
import { type StatementResult, useStatementStep } from '@/components/statement/StatementStep';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import ReadingWait, { type WaitInfo } from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import { langOf } from '@/app/screen/intake/copy';
import {
   AlmostCard,
   AlmostRing,
   AltChooser,
   AskCard,
   Body,
   DropCard,
   Ending,
   FamilyAsk,
   Footer,
   HistoryCard,
   LandedDoc,
   LaterCard,
   LinkBtn,
   Main,
   ReadingCard,
   ReadingProp,
   ResumeCard,
   type Stage,
   TypeBox,
   VideoCard,
   type VideoOut
} from '@/app/screen/intake/interviewCards/cards';
import {
   almostLine,
   ALT_WAYS,
   dateWords,
   dropOf,
   kickOf,
   linesOf,
   lookOf,
   notHeardOf,
   optionsOf,
   replyOf,
   resumeItems,
   wouldWords
} from '@/app/screen/intake/interviewCards/look';
import Scene, { type SceneProps } from '@/app/screen/intake/interviewCards/Scene';
import { CARD_STRINGS, type CardKey, fill, MAX_ATTEMPTS } from '@/app/screen/intake/interviewCards/strings';
import InterviewStartCard from '@/app/screen/intake/InterviewStartCard';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { readIntakeCard, saveIntakeCard, uploadIntakeFiles } from '@/lib/intake/api';
import { type IntakeAnswers, type IntakeReads, MAX_FILES } from '@/lib/intake/cards';
import {
   applyAnswer,
   type Evidence,
   evidenceOf,
   type InterviewState,
   limitsOf,
   needsAi,
   needsExplain,
   nextQuestion,
   OPEN_QID,
   type Question,
   type RawAnswer,
   UI_COPY
} from '@/lib/intake/interview';
import {
   classifySaved,
   explainSaved,
   finishInterview,
   followWording,
   type HelpTurn,
   helpTurn,
   readSavedVideo,
   saveStep,
   startInterview,
   uploadInterviewClip
} from '@/lib/intake/interviewApi';
import { afterCards, type AskedWords, engineIn, phoneSteps, PHOTO_CARD, resumeState } from '@/lib/intake/interviewUi';
import { FAMILY_TOLD, familyLocale } from '@/components/aboutYou/familyParts';
import type { FamilyAnswers } from '@/lib/aboutYou';
import { changeFamily, useMyFamily } from '@/lib/earlierAnswers';
import { readKept, writeKept } from '@/lib/keptField';
import { REACT_MS, type TurnLine } from '@/lib/intake/typewriter';
import { lazyPage } from '@/lib/lazyPage';
import { swapMicFilter } from '@/lib/micFilterTest';
import { loadSoundTest } from '@/lib/soundTest';
import type { StatementState } from '@/lib/statement/machine';
import { readsHaveProof } from '@/lib/statement/meter';
import { asUploadFile, STATEMENT_NONE_READ, useStatementGate } from '@/lib/statement/useStatementGate';
import { waitEnded } from '@/lib/waiting/waitGame';

import PayAnswerAccount from '@/components/aboutYou/PayAnswerAccount';
import { usePayAnswerCard } from '@/lib/payAnswerAccount';
import { familyBand } from '../../../../supabase/functions/_shared/familyChange';

// HOOK proof required: the chances meter (a silent video answer moves it down).
const ChancesMeter = lazyPage(() => import('@/components/statement/ChancesMeter'));

const STATEMENT_OFF: StatementState = {
   required: false,
   stale: false,
   last_at: null,
   reason: null,
   source_hint: null,
   min_days: 26,
   refresh_days: 30,
   open_id: null,
   test: false,
   proof_required: false
};

/** The pre-screening page's own recorder (AnswerRecorder). Kept in the props for the callers; the cards now record themselves. */
export type RecorderProps = {
   busy: boolean;
   onUse: (clip: { video: Blob | null; audio: Blob | null; seconds: number; url: string | null }) => void;
   maxSeconds?: number;
   useLabel?: string;
   onTypeInstead?: (text: string) => void;
};

type Ask = Extract<Question, { done: false }>;
const DOC_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const READ_LINE_MS = 2300;
/** Loading the interview takes longer than this: "One moment…" instead of an empty page. */
const SLOW_START_MS = 1200;
type HelpView = 'ask' | 'alt' | 'type' | 'video';
type Photo = { phase: 'ask' } | { phase: 'landed' | 'reading' | 'read'; step: number };

export default function InterviewFlow({
   token,
   answers,
   reads,
   locale,
   onDone,
   onGoOnWithout,
   proofIn = false
}: {
   token: string;
   /** Missing on the resume page (after the pre-screening was sent): they come with the start reply. */
   answers?: IntakeAnswers;
   reads?: IntakeReads;
   locale: string;
   Recorder?: ComponentType<RecorderProps>;
   /** HOOK proof required: readable proof already came on Messenger (the meter). */
   proofIn?: boolean;
   /** The interview is over, or the server said it is off for this pre-screening: go on exactly as before. */
   onDone: () => void;
   /** It would not load, several times, and they chose to go on: NOT done. Missing = only "Try again" is offered. */
   onGoOnWithout?: () => void;
}) {
   const lang = langOf(locale);
   const L = useCallback((k: CardKey, vars?: Record<string, string | number>) => fill(CARD_STRINGS[k][lang], vars), [lang]);
   const [state, setState] = useState<InterviewState | null>(null);
   const [ev, setEv] = useState<Evidence>(() => evidenceOf(answers ?? {}, reads ?? {}));
   const [liveReads, setLiveReads] = useState<IntakeReads>(reads ?? {});
   const [liveAnswers, setLiveAnswers] = useState<IntakeAnswers>(answers ?? {});
   const [busy, setBusy] = useState(false);
   const [note, setNote] = useState<string | null>(null);
   const [late, setLate] = useState(false);
   const [resume, setResume] = useState(false);
   // The state before the last answer, while it can still be changed (not once the server has read it).
   const [undo, setUndo] = useState<InterviewState | null>(null);
   const [help, setHelp] = useState<HelpTurn | null>(null);
   const [helpView, setHelpView] = useState<HelpView>('ask');
   const helpKeep = (item: string) => `iv-help:${token}:${item}`;
   // Words they had started on this one before a reload: the box is open again, with them in it.
   const helpItem = help && !help.done ? help.item : null;
   useEffect(() => {
      if (helpItem && readKept<string>(helpKeep(helpItem))) setHelpView('type');
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per ask
   }, [helpItem]);
   const [wording, setWording] = useState<{ id: string; question: string; options: Array<{ id: string; label: string }> } | null>(null);
   // The words she has finished saying (answers rise only for the words now on screen).
   const [saidKey, setSaidKey] = useState<string | null>(null);
   const [stage, setStage] = useState<Stage>({});
   const [reply, setReply] = useState<string | null>(null);
   const [hop, setHop] = useState(0);
   const [photo, setPhoto] = useState<Photo>({ phase: 'ask' });
   const photoRef = useRef<Photo['phase']>('ask');
   photoRef.current = photo.phase;
   // A follow-up answered by video ("Answer by video").
   const [byVideo, setByVideo] = useState(false);
   const replyDone = useRef<(() => void) | null>(null);
   // By question, and kept for this tab: a reload brings the same question back with what was on it.
   const askDraft = useRef<{ pick: string | null; text: string } | null>(null);
   const keptAsk = useMemo(
      () => ({
         get current() {
            return askDraft.current;
         },
         set current(value: { pick: string | null; text: string } | null) {
            askDraft.current = value;
            if (qidNow.current) writeKept(`iv:${token}`, value ? { qid: qidNow.current, ...value } : null);
         }
      }),
      [token]
   );
   // An answer that did not reach us (no signal): kept here with what sends it again. It used to go on as if it was saved.
   const [held, setHeld] = useState<{ again: () => void; goOn: () => void; tries: number; sending?: boolean } | null>(null);
   const heldTries = useRef(0);
   const hold = (again: () => void, goOn: () => void) => {
      heldTries.current += 1;
      trackPrescreenStep('interview:not_sent', { tries: heldTries.current });
      setHop((n) => n + 1);
      // Her words on the video card ("Sending your video…") make room for these.
      setStage({});
      setHeld({
         again: () => {
            setHeld((h) => (h ? { ...h, sending: true } : h));
            again();
         },
         goOn: () => (setHeld(null), goOn()),
         tries: heldTries.current
      });
   };
   // What was added during the interview (a history, a bill): a second start (back from Messenger) keeps it.
   const live = useRef<{ answers: IntakeAnswers; reads: IntakeReads } | null>(null);
   const attempts = useRef<Record<string, number>>({});
   // The words our AI already wrote for a question (a reload, a second sitting): shown again as they were.
   const askedBefore = useRef<Record<string, AskedWords>>({});
   // The noise filter setting of the recording being sent (measured with "no words heard").
   const filter = useRef<string | null>(null);
   // The sound check is on (asked once): each recorded answer then also keeps its voice as a small sound file.
   const soundFiles = useRef<Promise<boolean>>(loadSoundTest());
   // Who lives on her money, from "About you": said back to her when that question comes (FamilyAsk).
   const { family, set: setFamily } = useMyFamily();
   const [familyEdit, setFamilyEdit] = useState(false);
   const [familySaving, setFamilySaving] = useState(false);
   const [lastClip, setLastClip] = useState<'unclear' | 'unread' | null>(null);
   const shownAt = useRef(performance.now());
   const finished = useRef(false);

   // Loading it: not yet back (a small "One moment…" once it takes long), or failed so many times.
   const [loading, setLoading] = useState<'quiet' | 'slow' | null>('quiet');
   const [fails, setFails] = useState(0);
   useEffect(() => {
      if (loading !== 'quiet') return undefined;
      const timer = window.setTimeout(() => setLoading('slow'), SLOW_START_MS);
      return () => window.clearTimeout(timer);
   }, [loading]);

   // Is it on for this pre-screening? Off → today's flow, at once; nothing is drawn. No answer from the server
   // is not "off": "Try again" (InterviewStartCard), so nobody is sent on with the interview left out.
   const boot = useCallback(
      (first: boolean) =>
         startInterview(token).then(async (r) => {
            if (r === null) {
               // Back from Messenger (not the first start): what they had is still on screen.
               if (!first || !here.current) return null;
               setLoading(null);
               setFails((n) => n + 1);
               trackPrescreenStep('interview:start_failed', {});
               return null;
            }
            if (afterCards(r) === 'skip') {
               setLoading(null);
               setFails(0);
               if (first) onDone();
               return null;
            }
            const a = (!first && live.current?.answers) || answers || r?.answers || {};
            const rd = (!first && live.current?.reads) || reads || r?.reads || {};
            live.current = { answers: a, reads: rd };
            setLiveAnswers(a);
            setLiveReads(rd);
            askedBefore.current = r?.asked ?? {};
            const steps = r?.steps ?? [];
            let resumed = resumeState(a, rd, steps, engineIn(r));
            if (resumed.unread != null) {
               // They reloaded while she was still looking at their explanation: the look is finished first.
               const { unread } = resumed;
               const explain = await explainSaved(token, unread, lang);
               if (explain)
                  resumed = resumeState(a, rd, steps.map((s) => (s.seq === unread ? { ...s, pub: { ...s.pub, explain } } : s)), engineIn(r));
            }
            setEv(resumed.ev);
            setState(resumed.state);
            setLoading(null);
            if (first) {
               setLate(Boolean(r?.late));
               // A reload of this tab in the middle: straight back to the question, no "Welcome back".
               setResume((resumed.used > 0 && readKept<boolean>(`iv-on:${token}`) !== true) || Boolean(r?.late));
               trackPrescreenStep('interview:start', { resumed: resumed.used });
            }
            return resumed;
         }),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the link and the cards' answers do not change
      [token]
   );
   const here = useRef(true);
   useEffect(() => {
      if (!state) return undefined;
      writeKept(`iv-on:${token}`, true);
      return () => writeKept(`iv-on:${token}`, null);
   }, [state, token]);
   useEffect(() => {
      here.current = true;
      void boot(true);
      return () => {
         here.current = false;
      };
   }, [boot]);

   const q = useMemo(() => (state ? nextQuestion(state, ev, lang) : null), [state, ev, lang]);
   // No words heard in a recording (now, or before a reload): this phone records with the other noise filter setting.
   useEffect(() => {
      if (state && Object.values(state.vids).some((v) => v?.unheard)) swapMicFilter();
   }, [state]);
   // "It's in another account": which one, over the photo of it (switch pay_answer_rule).
   const namesAccount = usePayAnswerCard(Boolean(q && !q.done && q.kind === 'photo' && q.photo === 'other_account'));
   // HOOK statement step: the GCash history question, when statement_required asks this borrower (else unchanged).
   const statementGate = useStatementGate('registration', true);
   const [silentMisses, setSilentMisses] = useState(0);
   // A silent answer still not re-recorded with her voice: the meter sits one zone lower until it is.
   const [silentOpen, setSilentOpen] = useState(false);
   const statementHere = Boolean(
      q && !q.done && q.kind === 'photo' && q.photo === 'history' && statementGate.gate === 'ask' && !help && !resume
   );
   const onStatementDone = (r: StatementResult) => {
      if (!q || q.done || q.kind !== 'photo') return;
      if (!r.paths.length || r.status === 'no_statement') {
         // With a person now: marked so neither this nor the help rounds ask for the history again.
         const marked: IntakeReads = { ...liveReads, gcash: STATEMENT_NONE_READ };
         setLiveReads(marked);
         live.current = { answers: liveAnswers, reads: marked };
         return void answer(q, { kind: 'option', id: 'none' }, { picked: 'none', evidence: evidenceOf(liveAnswers, marked) });
      }
      const value = { files: r.paths.slice(0, MAX_FILES.gcash).map(asUploadFile) };
      const read = (r.intakeRead ?? null) as IntakeReads['gcash'] | null;
      const nextReads: IntakeReads = read ? { ...liveReads, gcash: read } : liveReads;
      const nextAnswers: IntakeAnswers = { ...liveAnswers, gcash: value };
      saveIntakeCard(token, 'gcash', value);
      setLiveReads(nextReads);
      setLiveAnswers(nextAnswers);
      live.current = { answers: nextAnswers, reads: nextReads };
      void answer(q, { kind: 'photo', ok: Boolean(read?.readable) }, { evidence: evidenceOf(nextAnswers, nextReads) });
   };
   const statementStep = useStatementStep({
      context: 'registration',
      lang,
      state: statementGate.state ?? STATEMENT_OFF,
      token,
      onDone: onStatementDone,
      active: statementHere
   });

   // The end: the server works out its (team-only) summary; then the help rounds if it has one thing to ask.
   useEffect(() => {
      if (!q?.done || finished.current) return;
      finished.current = true;
      trackPrescreenStep('interview:done', { asked: state?.asked ?? 0, why: q.why });
      void finishInterview(token)
         .then(() => helpTurn(token, lang))
         .then((h) => (h && (!h.done || h.text) ? setHelp(h) : onDone()))
         .catch(onDone);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per finish
   }, [q?.done]);

   // A new card: reset, start the clock, ask for the follow-up's wording (the rule-written one shows meanwhile).
   const qid = q && !q.done ? `${q.id}:${q.level}:${state?.asked}` : null;
   // Another question: nothing of the one before is on its card.
   const draftOf = useRef(qid);
   if (draftOf.current !== qid) {
      draftOf.current = qid;
      const kept = qid ? readKept<{ qid: string; pick: string | null; text: string }>(`iv:${token}`) : null;
      askDraft.current = kept && kept.qid === qid ? { pick: kept.pick, text: kept.text } : null;
   }
   const qidNow = useRef(qid);
   qidNow.current = qid;
   const answerNow = useRef<
      | ((
           ask: Ask,
           raw: RawAnswer,
           extra?: { videoPath?: string | null; evidence?: Evidence; picked?: string | null; unsaved?: boolean }
        ) => Promise<void>)
      | null
   >(null);
   useEffect(() => {
      if (!q || q.done) return;
      shownAt.current = performance.now();
      setNote(null);
      setWording(null);
      setStage({});
      setPhoto({ phase: 'ask' });
      setByVideo(false);
      // Her two rows were open before a reload: open again.
      setFamilyEdit(Boolean(askDraft.current?.text));
      trackPrescreenStep(`interview:${q.id}`, { level: q.level, n: q.progress.n });
      const id = qid;
      const before = askedBefore.current[`${q.id}:${q.level}`];
      if (before?.text) setWording({ id: q.id, question: before.text, options: before.options ?? q.options });
      else if (q.id === OPEN_QID) {
         // The one question our AI picks from everything so far; none, or too slow = we are done.
         void (before?.skip ? Promise.resolve(null) : followWording(token, lang, true)).then((w) => {
            if (id !== qidNow.current) return;
            if (w?.question) setWording({ id: q.id, question: w.question, options: w.options ?? [] });
            else void answerNow.current?.(q, { kind: 'option', id: 'skip' });
         });
      } else if (q.kind === 'follow' && !q.turn && q.contra !== 'said_vs_shown' && !q.last) {
         void followWording(token, lang).then((w) => {
            const ids = new Set(q.options.map((o) => o.id));
            if (id === qid && w?.question && w.options?.length && w.options.every((o) => ids.has(o.id)))
               setWording({ id: q.id, question: w.question, options: w.options });
         });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per card
   }, [qid]);

   /** Her short reply, typed, then 700 ms; resolves when it is time to move on. */
   const sayReply = (text: string) =>
      new Promise<void>((resolve) => {
         setHop((n) => n + 1);
         replyDone.current = resolve;
         setReply(text);
      });

   /** One answer: saved raw, read by the AI only when the engine says the parser could not, then applied. */
   const answer = async (
      ask: Ask,
      raw: RawAnswer,
      extra: { videoPath?: string | null; evidence?: Evidence; picked?: string | null; unsaved?: boolean } = {}
   ) => {
      if (!state || busy) return;
      setBusy(true);
      const ms = Math.round(performance.now() - shownAt.current);
      // HOTFIX 2026-12-01: the question is the one asked (under `ev`, the evidence on screen); what the answer
      // added (a photo, "could not give one") is `evidence` and counts from the next question on.
      const evidence = extra.evidence ?? ev;
      // A recording: she listens while this shows, so never "Got it" for an answer she may not have heard.
      const says =
         ask.kind === 'video' && extra.videoPath
            ? L('vListen')
            : raw.kind !== 'video' && needsExplain(state, ev, raw)
              ? L('fLook')
              : replyOf(ask, extra.picked ?? null, lang);
      const skipped = ask.id === OPEN_QID && raw.kind === 'option' && raw.id === 'skip';
      const talk = ask.kind === 'photo' || skipped ? Promise.resolve() : sayReply(says);
      // Engine 2: a follow-up answer our AI looks at before the next question (needsExplain).
      let looked = false;
      const look = async (cur: InterviewState, r: RawAnswer, seq: number) => {
         if (!needsExplain(cur, ev, r)) return undefined;
         looked = true;
         return (await explainSaved(token, seq, lang)) ?? undefined;
      };
      let lost = false;
      const work = (async () => {
         let cur = state;
         // Words after a refused camera: the refusal is saved first as the failed recording (phoneSteps).
         for (const step of phoneSteps(state, ev, ask, { ...raw, ms } as RawAnswer, extra.videoPath ?? null)) {
            const sq = step.ask;
            const r = step.raw;
            const seq = cur.asked + 1;
            const saved = await saveStep(token, {
               seq,
               qid: sq.id,
               kind: sq.kind,
               fact: sq.fact,
               level: sq.level,
               // A failed recording is saved with nothing in it, as before (the server rebuilds NOT_RECORDED).
               raw: r.kind === 'text' ? r.text || null : null,
               option: r.kind === 'option' ? r.id : r.kind === 'photo' ? (r.ok ? 'photo_read' : 'photo_unread') : null,
               ms,
               videoPath: r.kind === 'video' ? (extra.videoPath ?? null) : null,
               retakes: raw.kind === 'video' ? (raw.retakes ?? 0) : null
            });
            if (!saved && !extra.unsaved) {
               lost = true;
               return state;
            }
            if (r.kind === 'video' && extra.videoPath && saved) {
               const read = await readSavedVideo(token, seq);
               setLastClip(!read ? 'unread' : read.heard === false && read.why === 'hard' ? 'unclear' : null);
               const heard: RawAnswer = { ...r, read, retakes: r.retakes ?? 0 };
               cur = applyAnswer(cur, evidence, heard, undefined, ev, await look(cur, heard, seq));
            }
            else if (r.kind === 'text' && saved && needsAi(cur, ev, r))
               cur = applyAnswer(cur, evidence, r, await classifySaved(token, seq), ev);
            else cur = applyAnswer(cur, evidence, r, undefined, ev, saved ? await look(cur, r, seq) : undefined);
         }
         return cur;
      })();
      const [next] = await Promise.all([work, talk]);
      if (lost) {
         setReply(null);
         setBusy(false);
         return hold(
            () => void answerNow.current?.(ask, raw, extra),
            () => void answerNow.current?.(ask, raw, { ...extra, unsaved: true })
         );
      }
      heldTries.current = 0;
      setHeld(null);
      if (ask.kind === 'video' && ask.video && extra.videoPath) {
         const had = state.vids[ask.video]?.unheard ?? 0;
         const now = next.vids[ask.video]?.unheard ?? 0;
         if (now > had) trackPrescreenStep('interview:video_unheard', { q: ask.id, tries: now, filter: filter.current });
         else if (had)
            trackPrescreenStep('interview:video_unheard_again', {
               q: ask.id,
               heard: Boolean(next.vids[ask.video]?.ok),
               filter: filter.current
            });
      }
      if (extra.evidence) setEv(extra.evidence);
      setUndo(
         !looked && !skipped && (raw.kind === 'option' || (raw.kind === 'text' && !next.last?.typedFallback && next.last?.how !== 'ai' && next.ai === state.ai))
            ? state
            : null
      );
      setReply(null);
      setState(next);
      setBusy(false);
   };

   answerNow.current = answer;

   /** Who lives on her money: changed numbers go to her account first (the ones before are kept there), then the interview gets its own answer from them. */
   const onFamily = async (ask: Ask, f: FamilyAnswers) => {
      if (busy || familySaving) return;
      const band = familyBand(f);
      const goOn = () => void answerNow.current?.(ask, { kind: 'option', id: band as string }, { picked: band });
      if (family?.kids === f.kids && family.others === f.others) return goOn();
      setFamilySaving(true);
      const ok = await changeFamily(f);
      setFamilySaving(false);
      trackPrescreenStep('interview:family_changed', { first: family?.kids == null || family.others == null, saved: ok });
      if (!ok) return hold(() => void familyNow.current?.(ask, f), goOn);
      setFamily(f);
      goOn();
   };
   const familyNow = useRef<typeof onFamily | null>(null);
   familyNow.current = onFamily;

   // The receive → reading → "she speaks" sequence, in one scene: the page lands on the desk, she reads (the
   // last line holds until the read returns), "All read", then the scene slides to the dialogue.
   const reading = useRef<Promise<{ ok: boolean; evidence: Evidence } | null> | null>(null);
   // One send at a time: true from the tap itself, so a second one that slips in does nothing.
   const sendingNow = useRef(false);
   const [wait, setWait] = useState<({ stage: 'sending' | 'reading' } & WaitInfo) | null>(null);
   const startSending = (total: number) => {
      sendingNow.current = true;
      setWait({ stage: 'sending', progress: { done: 0, total }, since: Date.now() });
   };
   const oneMoreUp = () => setWait((w) => (w?.progress ? { ...w, progress: { ...w.progress, done: w.progress.done + 1 } } : w));
   const nowReading = () => setWait((w) => (w ? { ...w, stage: 'reading', progress: null } : w));
   const stopSending = (ready: boolean) => {
      sendingNow.current = false;
      setWait(null);
      waitEnded(ready);
   };
   usePreloadFilms(READING_FILMS, !wait && ((q !== null && !q.done && q.kind === 'photo') || Boolean(help)));
   const waitRow = wait ? <ReadingWait light lang={lang} progress={wait.progress} since={wait.since} stage={wait.stage} /> : null;
   const onPhoto = (ask: Ask, files: File[]) => {
      if (sendingNow.current) return;
      const card = PHOTO_CARD[ask.photo ?? 'proof'] ?? 'extra';
      if (files.some((f) => !DOC_TYPES.has(f.type) || f.size > 10 * 1024 * 1024)) return setNote(L('uploadFailed'));
      setNote(null);
      setStage({});
      setHop((n) => n + 1);
      setPhoto({ phase: 'landed', step: 0 });
      const picked = files.slice(0, card === 'extra' ? 2 : MAX_FILES[card]);
      startSending(picked.length);
      reading.current = (async () => {
         const sent = await uploadIntakeFiles(token, card, picked, oneMoreUp);
         if (!sent) return null;
         nowReading();
         const read = await readIntakeCard(token, card, sent);
         const nextReads = { ...liveReads, [card]: read };
         // Saved as that card's answer (like every other upload), so the server's own read counts as evidence.
         const value = card === 'extra' ? { v: 'other_account' as const, files: sent } : { files: sent };
         const nextAnswers: IntakeAnswers =
            card === 'extra' ? { ...liveAnswers, mismatch: value as IntakeAnswers['mismatch'] } : { ...liveAnswers, [card]: value };
         saveIntakeCard(token, card === 'extra' ? 'mismatch' : card, value);
         setLiveReads(nextReads);
         setLiveAnswers(nextAnswers);
         live.current = { answers: nextAnswers, reads: nextReads };
         return { ok: read.status === 'read' && read.readable, evidence: evidenceOf(nextAnswers, nextReads) };
      })();
      void reading.current.then((r) => {
         stopSending(r?.ok === true);
         if (!r) {
            setPhoto({ phase: 'ask' });
            setNote(L('uploadFailed'));
         }
      });
   };
   // Reading lines: 2.3 s each, the last one held until the read is back.
   useEffect(() => {
      if (photo.phase !== 'reading') return undefined;
      if (photo.step < 2) {
         const t = window.setTimeout(() => setPhoto({ phase: 'reading', step: photo.step + 1 }), READ_LINE_MS);
         return () => window.clearTimeout(t);
      }
      let alive = true;
      void reading.current?.then((r) => alive && r && setPhoto({ phase: 'read', step: 3 }));
      return () => {
         alive = false;
      };
   }, [photo]);

   const videoNow = useRef<((ask: Ask, o: VideoOut) => Promise<void> | void) | null>(null);
   const onVideo = async (ask: Ask, o: VideoOut) => {
      if (o.kind === 'event') {
         if (o.name === 'interview:video_silent') (setSilentMisses((n) => n + 1), setSilentOpen(true));
         if (o.name === 'interview:video_heard') setSilentOpen(false);
         if (o.name === 'interview:video_fail') attempts.current[ask.id] = Number(o.data.attempts ?? 0);
         return trackPrescreenStep(o.name, { ...o.data, q: ask.id });
      }
      if (o.kind === 'type') {
         trackPrescreenStep('interview:video_fallback', { which: 'type', q: ask.id });
         return answer(ask, { kind: 'text', text: o.text });
      }
      attempts.current[ask.id] = o.attempts;
      filter.current = o.clip.filter ?? null;
      setBusy(true);
      const path = await uploadInterviewClip(token, ask.video ?? ask.contra ?? 'answer', o.clip.blob, await soundFiles.current);
      setBusy(false);
      // The choppy-audio test (src/lib/micFilterTest.ts): the group and the file, to listen to both groups later.
      if (o.clip.mic && path)
         trackPrescreenStep('mic_test', { group: o.clip.mic, video: path, seconds: o.clip.seconds, voiced: o.clip.voiced ?? null });
      // It did not go up: the recording is kept and sent again on their tap. Going on without it counts as a recording that did
      // not work, and the card then offers the other ways.
      if (!path)
         return hold(
            () => void videoNow.current?.(ask, o),
            () => void answerNow.current?.(ask, { kind: 'video', read: null, retakes: o.retakes }, { videoPath: null })
         );
      return answer(ask, { kind: 'video', read: null, retakes: o.retakes }, { videoPath: path });
   };
   videoNow.current = onVideo;
   // ── the help rounds ("Almost there") ──
   const turn = async (input: { item: string; result: 'given' | 'cant' | 'later' }) => {
      setBusy(true);
      const next = await helpTurn(token, lang, input);
      setBusy(false);
      setNote(null);
      setHelpView('ask');
      setStage({});
      if (!next || (next.done && !next.text && !next.link && next.outcome !== 'major')) return onDone();
      setHelp(next);
   };
   const helpSave = (raw: string | null, option: string | null, videoPath: string | null) =>
      help && !help.done
         ? saveStep(token, {
              seq: help.seq ?? 101,
              qid: `help:${help.item}`,
              kind: 'help',
              fact: null,
              level: 1,
              raw,
              option,
              ms: Math.round(performance.now() - shownAt.current),
              videoPath
           })
         : Promise.resolve(false);
   const helpFiles = async (files: File[]) => {
      if (!help || help.done || sendingNow.current) return;
      if (files.some((f) => !DOC_TYPES.has(f.type) || f.size > 10 * 1024 * 1024)) return setNote(L('uploadFailed'));
      setBusy(true);
      if (help.explain || help.card === 'extra') {
         // A receipt / plan picture for a minor flag: kept with the help step, never as an income card's answer.
         startSending(Math.min(files.length, 2));
         const sent = await uploadIntakeFiles(token, 'extra', files.slice(0, 2), oneMoreUp);
         stopSending(Boolean(sent));
         if (!sent || !(await helpSave(sent.map((f) => f.path).join(' '), help.alt === 'payment_plan' ? 'plan' : 'receipt', null))) {
            setBusy(false);
            return setNote(L('uploadFailed'));
         }
         return turn({ item: help.item, result: 'given' });
      }
      const card = help.card;
      const picked = files.slice(0, MAX_FILES[card]);
      startSending(picked.length);
      const sent = await uploadIntakeFiles(token, card, picked, oneMoreUp);
      if (!sent) {
         stopSending(false);
         setBusy(false);
         return setNote(L('uploadFailed'));
      }
      saveIntakeCard(token, card, { files: sent });
      nowReading();
      const read = await readIntakeCard(token, card, sent);
      stopSending(read.status === 'read' && read.readable);
      return turn({ item: help.item, result: 'given' });
   };

   // ── what the scene shows now ──
   let scene: Omit<SceneProps, 'name' | 'children' | 'footer' | 'onSaid'> | null = null;
   let content: ReactNode = null;
   // `said` is filled in below, once the words on screen are known.
   const base = { lang, said: false, busy };

   if (resume && state && q && (!q.done || help)) {
      // "Welcome back! 2 things left." (a second sitting, or the help rounds on a later day).
      const r = resumeItems(ev, limitsOf(state, ev), !q.done, lang);
      scene = { bg: 'home', hip: 'app-hello', view: 'talk', lines: [{ text: r.line }] };
      content = <ResumeCard {...base} items={r.items} onGo={() => setResume(false)} />;
   } else if (help) {
      const h = help;
      if (h.done) {
         const kind = h.outcome === 'passed' ? 'set' : h.outcome === 'not_now' ? 'notnow' : h.link ? 'later' : 'held';
         if (kind === 'later') {
            scene = { bg: 'lantern', hip: 'h-clock', view: 'talk', lines: [{ text: L('ltLine') }] };
            content = <LaterCard {...base} link={h.link} onOk={onDone} />;
         } else {
            const line =
               kind === 'set' ? (late ? L('setLine') : (h.text ?? L('setLine'))) : kind === 'notnow' ? L('nnLine') : L('heldLine');
            scene = {
               bg: kind === 'set' ? 'fiesta' : kind === 'notnow' ? 'steps' : 'dusk',
               hip: kind === 'set' ? 'h-calendar' : kind === 'notnow' ? 'h-not-yet' : 'h-person-checks',
               view: 'talk',
               kick: L('kDone'),
               lines: [{ text: line }]
            };
            content = (
               <Ending
                  {...base}
                  date={dateWords(h.retry_on, lang)}
                  kind={kind}
                  would={kind === 'notnow' ? wouldWords(h.would, lang) : undefined}
                  onGo={onDone}
               />
            );
         }
      } else if (helpView === 'alt') {
         scene = { bg: 'earn', hip: 'h-list', view: 'talk', kick: L('kMore'), lines: [{ text: L('aLine') }] };
         content = (
            <AltChooser
               {...base}
               item={h.item}
               onNone={() =>
                  void (async () => {
                     // None of these: past the item and its other way too (never stuck).
                     setBusy(true);
                     const alt = await helpTurn(token, lang, { item: h.item, result: 'cant' });
                     if (alt && !alt.done && alt.item === h.item && alt.alt) {
                        setHelp(alt);
                        await turn({ item: h.item, result: 'cant' });
                     } else {
                        setBusy(false);
                        setHelpView('ask');
                        if (!alt || (alt.done && !alt.text && !alt.link && alt.outcome !== 'major')) onDone();
                        else setHelp(alt);
                     }
                  })()
               }
               onPick={() => void turn({ item: h.item, result: 'cant' })}
            />
         );
      } else if (helpView === 'type') {
         scene = {
            bg: 'hill',
            hip: 'h-note',
            view: 'talk',
            kick: L('kAlmost'),
            lines: [{ text: almostLine(h.item, h.alt, h.text, lang) }]
         };
         content = (
            <TypeBox
               busy={busy}
               keep={helpKeep(h.item)}
               lang={lang}
               onSend={(text) =>
                  void (async () => {
                     setBusy(true);
                     if (await helpSave(text, null, null)) await turn({ item: h.item, result: 'given' });
                     else (setBusy(false), setNote(L('uploadFailed')));
                  })()
               }
               placeholder={L('alExplainPh')}
            />
         );
      } else if (helpView === 'video') {
         scene = {
            bg: 'bay',
            hip: 'h-listen',
            view: 'talk',
            kick: L('kAlmost'),
            lines: [{ text: almostLine(h.item, h.alt, h.text, lang) }]
         };
         content = (
            <VideoCard
               {...base}
               keep={`${token}:help:${h.item}`}
               maxSeconds={30}
               onOut={(o) =>
                  void (async () => {
                     if (o.kind === 'type') {
                        setBusy(true);
                        if (await helpSave(o.text, null, null)) await turn({ item: h.item, result: 'given' });
                        else setBusy(false);
                     } else if (o.kind === 'clip') {
                        setBusy(true);
                        const path = await uploadInterviewClip(token, `help_${h.item}`, o.clip.blob);
                        if (o.clip.mic && path) trackPrescreenStep('mic_test', { group: o.clip.mic, video: path, seconds: o.clip.seconds });
                        if (path && (await helpSave(null, null, path))) await turn({ item: h.item, result: 'given' });
                        else (setBusy(false), setNote(L('uploadFailed')));
                     } else if (o.kind === 'event') trackPrescreenStep(o.name, { ...o.data, q: `help:${h.item}` });
                  })()
               }
               question={almostLine(h.item, h.alt, h.text, lang)}
               show={false}
               stage={setStage}
               typeAllowed
               used={0}
            />
         );
      } else {
         scene = {
            bg: 'hill',
            hip: 'h-heart',
            view: 'talk',
            kick: L('kAlmost'),
            prop: <AlmostRing />,
            lines: [{ text: L('alPre') }, { text: almostLine(h.item, h.alt, h.text, lang) }]
         };
         content = waitRow ? (
            <Body>{waitRow}</Body>
         ) : (
            <AlmostCard
               {...base}
               explain={Boolean(h.explain)}
               hasAlt={!h.alt && Boolean(ALT_WAYS[h.item]?.length)}
               multiple={h.multiple}
               onAlt={() => setHelpView('alt')}
               onExplain={(how) => (setStage({}), setHelpView(how))}
               onFiles={(f) => void helpFiles(f)}
               onLater={() => void turn({ item: h.item, result: 'later' })}
            />
         );
      }
   } else if (q?.done) {
      // The last answer is in and the server is working out whether one thing is left: it was an empty page until then.
      scene = { bg: 'home', hip: 'h-read', view: 'talk', kick: L('kMore'), lines: [{ text: L('checking'), think: true }] };
      content = <Body />;
   } else if (state && q && !q.done && held) {
      scene = { ...lookOf(q), hip: 'h-sad', view: 'talk', lines: [{ text: L('notSent') }] };
      content = (
         <>
            <Body />
            <Footer>
               <Main busy={Boolean(held.sending)} disabled={held.sending} onClick={held.again}>
                  {held.sending ? L('checking') : L('sendAgain')}
               </Main>
               {held.tries >= 3 && !held.sending ? <LinkBtn onClick={held.goOn}>{L('goOnUnsaved')}</LinkBtn> : null}
            </Footer>
         </>
      );
   } else if (state && q && !q.done) {
      const look = lookOf(q);
      const text = wording && wording.id === q.id ? `${q.last ? UI_COPY.last[lang] : ''}${wording.question}` : q.text;
      const options = optionsOf(q, wording && wording.id === q.id ? wording.options : q.options, lang);
      const onBack =
         undo && !busy ? () => (trackPrescreenStep('interview:back', { n: undo.asked + 1 }), setState(undo), setUndo(null)) : null;
      if (q.kind === 'photo' && q.photo !== 'history') {
         const drop = dropOf(q.photo, lang);
         const lines: TurnLine[] =
            photo.phase === 'ask'
               ? [{ text: drop.hi }]
               : photo.phase === 'landed'
                 ? [{ text: L('recvGot') }]
                 : photo.phase === 'reading'
                   ? [{ text: [L('read1', { doc: drop.doc }), L('read2'), L('read3')][photo.step] }]
                   : [{ text: L('readDone') }];
         scene = {
            bg: 'home',
            hip: photo.phase === 'ask' ? 'app-hello' : 'h-read',
            view: 'desk',
            desk: true,
            kick: photo.phase === 'ask' ? L('kProof') : L('kRead'),
            lines,
            prop: photo.phase === 'landed' ? <LandedDoc /> : photo.phase !== 'ask' ? <ReadingProp /> : null
         };
         content =
            photo.phase === 'ask' ? (
               <DropCard
                  {...base}
                  above={namesAccount ? <PayAnswerAccount lang={lang} scene /> : null}
                  btn={drop.btn}
                  notes={drop.notes}
                  onFiles={(f) => onPhoto(q, f)}
                  onNone={() => void answer(q, { kind: 'option', id: 'none' }, { picked: 'none' })}
               />
            ) : (
               <ReadingCard lang={lang} step={Math.min(photo.step, 3)} wait={waitRow} />
            );
      } else if (q.kind === 'photo' && q.photo === 'history' && statementGate.loading && !help && !resume) {
         // HOOK statement step: a moment while it asks whether the statement replaces this question (no swap later).
         scene = { ...look, view: 'talk', kick: L('kMore'), lines: [{ text: L('hPre') }] };
         content = <Body />;
      } else if (q.kind === 'photo' && statementHere) {
         // HOOK statement step: its scene and card, in this one Scene.
         scene = statementStep.scene;
         content = statementStep.content;
      } else if (q.kind === 'photo') {
         scene = { ...look, view: 'talk', kick: L('kMore'), lines: [{ text: L('hPre') }, { text: L('hQ') }] };
         content =
            photo.phase === 'ask' ? (
               <HistoryCard
                  {...base}
                  max={MAX_FILES.gcash}
                  onNone={() => void answer(q, { kind: 'option', id: 'none' }, { picked: 'none' })}
                  onSend={(f) => onPhoto(q, f)}
                  stage={setStage}
               />
            ) : (
               <ReadingCard lang={lang} step={Math.min(photo.step, 3)} wait={waitRow} />
            );
         if (photo.phase !== 'ask')
            scene = {
               bg: 'home',
               hip: 'h-read',
               view: 'desk',
               desk: true,
               kick: L('kRead'),
               prop: photo.phase === 'landed' ? <LandedDoc /> : <ReadingProp />,
               lines: [
                  {
                     text:
                        photo.phase === 'landed'
                           ? L('recvGot')
                           : photo.phase === 'read'
                             ? L('readDone')
                             : [L('read1', { doc: L('docHistory') }), L('read2'), L('read3')][photo.step]
                  }
               ]
            };
      } else if (q.kind === 'video' || byVideo) {
         const notHeard = notHeardOf(q, state);
         // Asked again after a recording that went through: exactly one more, also after a reload or a retake (they
         // used to come back to a record button that was off).
         const again = q.kind === 'video' && q.allowVideo && q.level > 1 && (notHeard === 'again' || !q.allowType);
         scene = {
            ...look,
            hip: notHeard === 'again' ? 'h-sad' : look.hip,
            view: 'talk',
            kick: kickOf(q, lang),
            lines: linesOf(q, text, lang, notHeard, lastClip)
         };
         content = (
            <VideoCard
               {...base}
               keep={`${token}:${qid}`}
               maxSeconds={q.maxSeconds ?? 45}
               notHeard={notHeard}
               onOut={(o) => void onVideo(q, o)}
               question={text}
               show={q.video === 'v_show'}
               stage={setStage}
               typeAllowed={q.kind === 'video' ? q.allowType : true}
               typeFirst={q.kind === 'video' && q.allowType && !notHeard}
               used={again ? MAX_ATTEMPTS - 1 : (attempts.current[q.id] ?? 0)}
               // A silent answer is not taken (proof required switch, the same rollback).
               voiceGate={statementGate.state?.proof_required === true}
               needed={q.kind === 'video'}
               workedBefore={Object.values(state?.vids ?? {}).some((v) => v?.ok)}
            />
         );
      } else if (q.id === OPEN_QID && !text) {
         // She thinks of the one thing left to ask (or of nothing: then it is over).
         scene = { ...look, view: 'talk', kick: L('kMore'), lines: [{ text: L('checking'), think: true }] };
         content = <Body />;
      } else if (q.fact === 'household') {
         const locale = familyLocale(lang);
         const known = !familyEdit && family?.kids != null && family.others != null ? { kids: family.kids, others: family.others } : null;
         const words = FAMILY_TOLD[locale];
         scene = {
            ...look,
            view: 'talk',
            kick: kickOf(q, lang),
            // A moment at most: never empty rows that turn into her answer under her finger.
            lines: [family === undefined ? { text: L('checking'), think: true } : { text: known ? words.told(known.kids, known.others) : words.who }],
            onBack
         };
         content =
            family === undefined ? (
               <Body />
            ) : (
               <FamilyAsk
                  {...base}
                  busy={base.busy || familySaving}
                  draft={keptAsk}
                  key={`${qid}:${known ? 'told' : 'rows'}`}
                  known={known}
                  onChange={() => setFamilyEdit(true)}
                  onNext={(f) => void onFamily(q, f)}
                  start={{ kids: family?.kids ?? null, others: family?.others ?? null }}
               />
            );
      } else {
         const lump = q.kind === 'follow' && q.contra === 'lump_vs_rate' ? q.template : null;
         scene = { ...look, view: 'talk', kick: q.kind === 'follow' ? '' : kickOf(q, lang), lines: linesOf(q, text, lang), onBack };
         content = (
            <AskCard
               {...base}
               allowType={q.allowType}
               draft={keptAsk}
               key={qid}
               note={q.sub}
               onNext={(a) =>
                  void answer(q, 'id' in a ? { kind: 'option', id: a.id } : { kind: 'text', text: a.text }, {
                     picked: 'id' in a ? a.id : null
                  })
               }
               onVideo={q.allowVideo ? () => (setStage({}), setByVideo(true)) : null}
               options={options}
               tiles={
                  lump && lump.a.php && lump.b.php
                     ? [
                          { top: L('fT1'), big: `₱${lump.a.php.toLocaleString('en-PH')}`, low: L('fT1b') },
                          { top: L('fT2'), big: `₱${lump.b.php.toLocaleString('en-PH')}`, low: L('fT2b') }
                       ]
                     : null
               }
            />
         );
      }
   }

   // The words on screen; "said" resets whenever they change (answers rise again once she has spoken).
   const lines: TurnLine[] = reply ? [{ text: reply }] : (stage.lines ?? scene?.lines ?? []);
   const linesKey = lines.map((l) => l.text).join('\n');
   const said = saidKey === linesKey;
   const onSaid = () => {
      if (reply) {
         window.setTimeout(() => replyDone.current?.(), REACT_MS);
         return;
      }
      if (photo.phase === 'landed')
         window.setTimeout(() => setPhoto((p) => (p.phase === 'landed' ? { phase: 'reading', step: 0 } : p)), REACT_MS);
      else if (photo.phase === 'read' && q && !q.done)
         window.setTimeout(
            () =>
               void reading.current?.then(
                  (r) =>
                     r &&
                     photoRef.current === 'read' &&
                     (setPhoto({ phase: 'ask' }), void answer(q, { kind: 'photo', ok: r.ok }, { evidence: r.evidence }))
               ),
            REACT_MS
         );
      setSaidKey(linesKey);
   };

   if (!state && (fails > 0 || loading === 'slow'))
      return (
         <InterviewStartCard
            busy={loading !== null}
            fails={fails}
            lang={lang}
            onGoOn={
               onGoOnWithout
                  ? () => {
                       trackPrescreenStep('interview:start_skipped', { fails });
                       onGoOnWithout();
                    }
                  : undefined
            }
            onRetry={() => {
               setLoading('slow');
               void boot(true);
            }}
         />
      );
   if (!scene || !content) return null;
   return (
      <Scene
         {...scene}
         big={stage.big ?? scene.big}
         card={
            statementHere
               ? statementStep.card
               : help
                 ? help.done
                    ? 'end'
                    : `help-${helpView}`
                 : resume
                   ? 'resume'
                   : q && !q.done
                     ? q.kind
                     : 'end'
         }
         hip={stage.hip ?? scene.hip}
         hop={hop}
         lines={lines}
         name={L('name')}
         onBack={scene.onBack ?? null}
         backLabel={L('back')}
         onSaid={onSaid}
         quiet={Boolean(reply)}
         meter={
            scene.meter ??
            (statementGate.state?.proof_required ? (
               <Suspense fallback={null}>
                  <ChancesMeter
                     event={silentOpen ? 'silent' : silentMisses ? 'answer' : null}
                     facts={{
                        answered: Object.keys(liveAnswers).length,
                        proof: readsHaveProof(liveReads) || proofIn,
                        days: 0,
                        minDays: statementGate.state.min_days,
                        skips: silentMisses,
                        wrong: 0,
                        pending: silentOpen
                     }}
                     lang={lang}
                  />
               </Suspense>
            ) : undefined)
         }
         prop={stage.prop ?? scene.prop}
         vf={stage.vf ?? null}
         vfLabel={stage.vfLabel ?? null}
         vfNode={stage.vfNode ?? null}
      >
         {reply ? null : isValidElement<{ said?: boolean }>(content) ? cloneElement(content, { said }) : content}
         {note ? (
            <p className="cap rise" role="status">
               {note}
            </p>
         ) : null}
      </Scene>
   );
}

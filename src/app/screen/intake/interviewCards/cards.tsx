// Income interview cards in the approved design (reg-cards/HANDOFF.md). Each card is the Body and the sticky
// Footer of the one Scene (Scene.tsx); a card that changes what Moodeng says or holds (the recorder, the
// history pages) tells the scene through `stage`. Presentation only: InterviewFlow holds every rule and
// call. One purple main button per card (none while she reads or a video is sending). Nothing red.
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { COUNTS, FAMILY_COPY, FAMILY_TOLD, familyLocale } from '@/components/aboutYou/familyParts';
import SlideAcross from '@/components/slide/SlideAcross';
import { SLIDE_WORDS } from '@/components/slide/slideWords';

import { wholeSentences } from '@/app/screen/intake/copy';
import { kept, useShowNow } from '@/app/screen/intake/interviewCards/Keep';
import { ALT_WAYS, hipUrl, videoFallbacks } from '@/app/screen/intake/interviewCards/look';
import { CARD_STRINGS, type CardKey, fill, MAX_ATTEMPTS } from '@/app/screen/intake/interviewCards/strings';
import { browserHint, canRecordHere, type Clip, MIN_SECONDS, useClip } from '@/app/screen/intake/interviewCards/useClip';
import { PickerHelp } from '@/app/screen/PickerHelp';
import { readKept, useKept, useLostFile, writeKept } from '@/lib/keptField';
import { detectInAppBrowser } from '@/lib/inAppBrowser';
import type { FamilyAnswers } from '@/lib/aboutYou';
import type { ILang } from '@/lib/intake/interview';
import { isSilent, shortQuestion, silentStepOf } from '@/lib/intake/voice';
import { STAGGER_MS, type TurnLine } from '@/lib/intake/typewriter';
import { EXCUSE_COPY, EXCUSE_LIST, excuseAnswer, type ExcuseId, excuseOf, EXCUSES, TYPED_PUSHES } from '@/lib/videoExcuses';

export type Stage = {
   lines?: TurnLine[];
   vf?: 'live' | 'still' | null;
   vfLabel?: string | null;
   /** What the viewfinder shows: the live camera while recording, the clip to play back in the preview. */
   vfNode?: ReactNode;
   hip?: string;
   big?: boolean;
   prop?: ReactNode;
};
type Base = { lang: ILang; said: boolean; busy?: boolean };
const useL = (lang: ILang) => (k: CardKey, vars?: Record<string, string | number>) => fill(CARD_STRINGS[k][lang], vars);
const DOC_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

/** Answers rise one by one, 90 ms apart, once she has finished speaking. */
const rise = (i: number) => ({ animationDelay: `${i * STAGGER_MS}ms` });

export function Body({ children }: { children?: ReactNode }) {
   return <div className="body">{children}</div>;
}
export function Footer({ children }: { children?: ReactNode }) {
   return <div className="ft">{children}</div>;
}
/** `busy`: the tap was taken and is being handled. It stays purple and down; the grey of `disabled` looked dead and got tapped again. */
export function Main({
   busy = false,
   children,
   picks = false,
   ...p
}: {
   /** It opens the phone's file picker: a tap on her words ("Put it on my desk") may do the same (Scene.tsx). */
   picks?: boolean;
   busy?: boolean;
   children: ReactNode;
   disabled?: boolean;
   onClick?: () => void;
   type?: 'button' | 'submit';
}) {
   return (
      <button aria-busy={busy || undefined} className={busy ? 'go rise busy' : 'go rise'} data-main="1" data-picks={picks ? '1' : undefined} {...p} type={p.type ?? 'button'}>
         {children}
      </button>
   );
}
/** What is missing, right above the button they tapped. */
function NeedLine({ children }: { children: ReactNode }) {
   return (
      <p className="cap rise" data-testid="need-line" role="alert">
         {children}
      </p>
   );
}
export function LinkBtn({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
   return (
      <button className="link rise" disabled={disabled} onClick={onClick} type="button">
         {children}
      </button>
   );
}
function Need({ items }: { items: Array<{ label: string; state?: 'todo' | 'now' | 'wait' | '' }> }) {
   return (
      <ul className="need rise">
         {items.map((x) => (
            <li className={x.state ?? ''} key={x.label}>
               {x.label}
            </li>
         ))}
      </ul>
   );
}
function Picker({ multiple, onFiles, children }: { multiple?: boolean; onFiles: (f: File[]) => void; children: (open: () => void) => ReactNode }) {
   const input = useRef<HTMLInputElement>(null);
   return (
      <>
         <input
            accept={DOC_ACCEPT}
            data-testid="file-input"
            hidden
            multiple={multiple}
            onChange={(e) => {
               const files = Array.from(e.target.files ?? []);
               e.target.value = '';
               if (files.length) onFiles(files);
            }}
            ref={input}
            type="file"
         />
         {children(() => input.current?.click())}
      </>
   );
}

export function TypeBox({
   keep,
   lang,
   busy,
   placeholder,
   note,
   onSend
}: {
   /** Where the words are kept until they are sent (keptField.ts). */
   keep?: string;
   lang: ILang;
   busy?: boolean;
   placeholder?: string;
   note?: string | null;
   onSend: (t: string) => void;
}) {
   const L = useL(lang);
   const [text, setText] = useKept(keep ?? null, '');
   const [asked, setAsked] = useState(false);
   return (
      <form
         onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            if (text.trim()) {
               writeKept(keep ?? null, null);
               onSend(text.trim());
            }
            else setAsked(true);
         }}
      >
         <Body>
            <input
               aria-label={placeholder ?? L('typeHere')}
               autoComplete="off"
               autoFocus
               data-first=""
               className="field rise"
               maxLength={500}
               onChange={(e) => setText(e.target.value)}
               placeholder={placeholder ?? L('typeHere')}
               value={text}
            />
            {note ? (
               <div className="note rise" role="alert">
                  <i aria-hidden="true">✎</i>
                  <span>{note}</span>
               </div>
            ) : null}
         </Body>
         <Footer>
            {asked && !text.trim() ? <NeedLine>{L('needWords')}</NeedLine> : null}
            <Main busy={busy} disabled={busy} type="submit">
               {busy ? L('checking') : L('send')}
            </Main>
         </Footer>
      </form>
   );
}

/** A question with 2–5 answers: a tap selects, the purple Next confirms; "Type it instead", "Answer by video". */
function AskCardView({
   lang,
   busy,
   options,
   allowType,
   note,
   tiles,
   onVideo,
   onNext,
   draft
}: Base & {
   options: Array<{ id: string; label: string; sub?: string }>;
   allowType: boolean;
   note?: string | null;
   tiles?: Array<{ top: string; big: string; low: string }> | null;
   onVideo?: (() => void) | null;
   onNext: (a: { id: string } | { text: string }) => void;
   /** What they picked or typed on this card, held by the flow: there again after a look at the video way or a resend. */
   draft?: { current: { pick: string | null; text: string } | null };
}) {
   const L = useL(lang);
   const [pick, setPick] = useState<string | null>(draft?.current?.pick ?? null);
   // Nothing to tap (they explain it in their own words): the box is open from the start.
   const own = options.length === 0;
   const [typed, setTyped] = useState(Boolean(draft?.current?.text));
   const typing = own || typed;
   const [text, setText] = useState(draft?.current?.text ?? '');
   useEffect(() => {
      if (draft) draft.current = { pick, text };
   }, [draft, pick, text]);
   const [asked, setAsked] = useState(false);
   let i = 0;
   const ready = typing ? text.trim().length > 0 : pick !== null;
   return (
      <form
         onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            if (!ready) return setAsked(true);
            onNext(typing ? { text: text.trim() } : { id: pick as string });
         }}
      >
         <Body>
            {tiles ? (
               <div className="tiles2 rise" style={rise(i++)}>
                  {tiles.map((t) => (
                     <div className="tile" key={t.top}>
                        <small>{t.top}</small>
                        <b>{t.big}</b>
                        <small>{t.low}</small>
                     </div>
                  ))}
               </div>
            ) : null}
            {note ? (
               <div className="note rise" style={rise(i++)}>
                  <i aria-hidden="true">✎</i>
                  <span>{note}</span>
               </div>
            ) : null}
            {!typing ? (
               <div aria-label={L('next')} className="opts" role="group">
                  {options.map((o) => (
                     <button
                        aria-pressed={pick === o.id}
                        className="opt rise"
                        data-id={o.id}
                        disabled={busy}
                        key={o.id}
                        onClick={() => setPick(o.id)}
                        style={rise(i++)}
                        type="button"
                     >
                        <span className="tx">
                           {o.label}
                           {o.sub ? <small>{o.sub}</small> : null}
                        </span>
                     </button>
                  ))}
               </div>
            ) : own ? (
               <textarea
                  aria-label={L('typeHere')}
                  autoComplete="off"
                  className="field rise"
                  maxLength={500}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={L('typeHere')}
                  rows={3}
                  style={rise(i++)}
                  value={text}
               />
            ) : (
               <input
                  aria-label={L('typeHere')}
                  autoComplete="off"
                  autoFocus
                  data-first=""
                  className="field rise"
                  maxLength={500}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={L('typeHere')}
                  value={text}
               />
            )}
            {allowType && !typing ? (
               <button className="link rise" onClick={() => (setTyped(true), setPick(null))} style={rise(i++)} type="button">
                  {L('typeInstead')}
               </button>
            ) : null}
            {typed && !own ? (
               <button className="link rise" onClick={() => setTyped(false)} style={rise(i++)} type="button">
                  {L('tapInstead')}
               </button>
            ) : null}
            {onVideo && (own || !typing) ? (
               <button className="link rise" onClick={onVideo} style={rise(i++)} type="button">
                  {L('byVideo')}
               </button>
            ) : null}
         </Body>
         <Footer>
            {asked && !ready ? <NeedLine>{L(typing ? 'needWords' : 'needPick')}</NeedLine> : null}
            <Main busy={busy} disabled={busy} type="submit">
               {busy ? L('checking') : L('next')}
            </Main>
         </Footer>
      </form>
   );
}
export const AskCard = kept(AskCardView);

/**
 * Who lives on her money. `known` = what she said on "About you": Moodeng has just said it back, and one tap says it is still right. Else the same two rows
 * as there (kids, other people), with what she did say already picked.
 */
function FamilyAskView({
   lang,
   busy,
   known,
   start,
   onChange,
   onNext,
   draft
}: Base & {
   known: FamilyAnswers | null;
   start: { kids: number | null; others: number | null };
   onChange: () => void;
   onNext: (f: FamilyAnswers) => void;
   draft?: { current: { pick: string | null; text: string } | null };
}) {
   const L = useL(lang);
   const locale = familyLocale(lang);
   const copy = FAMILY_COPY[locale];
   const say = FAMILY_TOLD[locale];
   const [rows, setRows] = useState(() => keptFamily(draft?.current?.text) ?? start);
   const [asked, setAsked] = useState(false);
   useEffect(() => {
      if (!known && draft) draft.current = { pick: null, text: JSON.stringify(rows) };
   }, [draft, known, rows]);
   if (known)
      return (
         <>
            <Body>
               <LinkBtn disabled={busy} onClick={onChange}>
                  {say.change}
               </LinkBtn>
            </Body>
            <Footer>
               <Main busy={busy} disabled={busy} onClick={() => onNext(known)}>
                  {busy ? L('checking') : say.right}
               </Main>
            </Footer>
         </>
      );
   const { kids, others } = rows;
   const row = (id: 'kids' | 'others', label: string, hint: string | null, i: number) => (
      <div className="cnt rise" data-testid={`family-${id}`} style={rise(i)}>
         <span>
            {label}
            {hint ? <small>{hint}</small> : null}
         </span>
         <div aria-label={label} className="cnts" role="group">
            {COUNTS.map((n) => (
               <button
                  aria-pressed={rows[id] !== null && Math.min(rows[id] as number, 5) === n}
                  disabled={busy}
                  key={n}
                  onClick={() => setRows((r) => ({ ...r, [id]: n }))}
                  type="button"
               >
                  {n === 5 ? '5+' : n}
               </button>
            ))}
         </div>
      </div>
   );
   return (
      <>
         <Body>
            {row('kids', copy.kids, null, 0)}
            {row('others', copy.others, copy.othersHint, 1)}
         </Body>
         <Footer>
            {asked && (kids === null || others === null) ? <NeedLine>{say.missing}</NeedLine> : null}
            <Main
               busy={busy}
               disabled={busy}
               onClick={() => (kids === null || others === null ? setAsked(true) : onNext({ kids, others }))}
            >
               {busy ? L('checking') : L('next')}
            </Main>
         </Footer>
      </>
   );
}
export const FamilyAsk = kept(FamilyAskView);
/** The two rows as they were before a reload. Pure. */
const keptFamily = (text: string | undefined): { kids: number | null; others: number | null } | null => {
   try {
      const o = JSON.parse(text || 'null') as { kids?: unknown; others?: unknown } | null;
      const n = (v: unknown) => (typeof v === 'number' ? v : null);
      return o && typeof o === 'object' ? { kids: n(o.kids), others: n(o.others) } : null;
   } catch {
      return null;
   }
};

const SHOW_ICONS: Array<[string, CardKey]> = [
   ['ic-stall', 'sI1'],
   ['ic-tools', 'sI2'],
   ['ic-trike', 'sI3'],
   ['ic-laptop', 'sI4'],
   ['ic-payapp', 'sI5']
];
/** The record button: purple, a gold ring that fills to the limit. */
function RecButton({ on, progress, label, onClick, disabled }: { on: boolean; progress: number; label: string; onClick: () => void; disabled?: boolean }) {
   const c = 2 * Math.PI * 38;
   return (
      <button aria-label={label} className={`recb${on ? ' on' : ''}`} data-main="1" disabled={disabled} onClick={onClick} type="button">
         <svg aria-hidden="true" viewBox="0 0 84 84">
            <circle cx="42" cy="42" fill="none" r="38" stroke="#efe9fb" strokeWidth="6" />
            <circle
               cx="42"
               cy="42"
               fill="none"
               r="38"
               stroke="#ffd24a"
               strokeDasharray={c}
               strokeDashoffset={c * (1 - Math.min(1, progress))}
               strokeLinecap="round"
               strokeWidth="6"
            />
         </svg>
         <span className="core" />
      </button>
   );
}

/**
 * The live camera while recording, so they can frame themselves and see it works (muted: no echo, no sound).
 * If it shows nothing within a few seconds, the attempt counts as one that did not work.
 */
export const LIVE_START_MS = 4000;
export function LiveCam({ stream, mirror, onFail }: { stream: MediaStream; mirror: boolean; onFail: () => void }) {
   const ref = useRef<HTMLVideoElement>(null);
   useEffect(() => {
      const v = ref.current;
      if (!v) return undefined;
      v.srcObject = stream;
      let shown = false;
      const ok = () => {
         shown = true;
      };
      v.addEventListener('loadeddata', ok);
      v.addEventListener('playing', ok);
      Promise.resolve(v.play()).catch(() => undefined);
      const t = window.setTimeout(() => {
         if (!shown && v.readyState < 2) onFail();
      }, LIVE_START_MS);
      return () => {
         window.clearTimeout(t);
         v.removeEventListener('loadeddata', ok);
         v.removeEventListener('playing', ok);
         v.srcObject = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per stream
   }, [stream]);
   return <video aria-hidden="true" autoPlay className={`cam${mirror ? ' mirror' : ''}`} data-testid="live-cam" muted playsInline ref={ref} />;
}
/** The recorded clip, to watch before Send / Retake. */
export function Playback({ url, label }: { url: string; label: string }) {
   return <video aria-label={label} className="cam" controls data-testid="playback" playsInline preload="metadata" src={url} />;
}

export type VideoOut =
   | { kind: 'clip'; clip: Clip; retakes: number; attempts: number }
   | { kind: 'type'; text: string }
   | { kind: 'event'; name: string; data: Record<string, unknown> };

/**
 * VideoCard / ShowMeCard: ready → rec → preview → (upload: the parent's busy) → sent; rec → fail → Try again,
 * the phone's own camera app, "Open in Chrome" help, Type instead (only after a failed attempt). Recordings are
 * limited to MAX_ATTEMPTS per video question (`used` = made before this card); after the last one the answer
 * in hand is sent (no Retake), or, if none worked, the other ways.
 */
function VideoCardView({
   lang,
   busy,
   question,
   show,
   maxSeconds,
   used,
   typeAllowed,
   stage,
   onOut,
   voiceGate = false,
   notHeard = null,
   typeFirst = false,
   workedBefore = false,
   needed = false,
   keep
}: Base & {
   /** This interview and question: words typed here survive a reload, and a recording that did not is said. */
   keep?: string;
   /** This video is required (not the "or answer by video" ways): reasons not to record get an answer, never a skip. */
   needed?: boolean;
   /** A video of theirs already came through in this interview (so the camera works). */
   workedBefore?: boolean;
   /** Our AI made out no words in their last recording: 'again' = record once more (typing comes after that), 'type' = only typing is left. */
   notHeard?: 'again' | 'type' | null;
   /** "Type instead" shows before any recording (a phone we could not hear, twice). */
   typeFirst?: boolean;
   /** Don't take a silent answer (proof required switch; never on the short show-me video). */
   voiceGate?: boolean;
   question: string;
   show: boolean;
   maxSeconds: number;
   used: number;
   /** The engine allows typing (after a recording that did not work). */
   typeAllowed: boolean;
   stage: (s: Stage) => void;
   onOut: (o: VideoOut) => void;
}) {
   const L = useL(lang);
   const rec = useClip(maxSeconds, show ? 'environment' : 'user');
   const [made, setMade] = useState(0);
   const [early, setEarly] = useState(false);
   const typedKey = keep ? `iv-typed:${keep}` : undefined;
   const [typing, setTyping] = useState(() => Boolean(typedKey && readKept<string>(typedKey)));
   const lostClip = useLostFile(keep ? `iv-clip:${keep}` : null, rec.phase === 'preview').lost;
   const [chrome, setChrome] = useState(false);
   // "I can't record this": the reasons to tap, then what to do about the one they tapped (src/lib/videoExcuses.ts).
   const [excuse, setExcuse] = useState<'list' | ExcuseId | null>(null);
   const [pushes, setPushes] = useState(0);
   const askKind = show ? 'show' : 'talk';
   const camApp = useRef<HTMLInputElement>(null);
   // Recordings made before this card, as they were when it opened (the parent's count moves on as this card reports).
   const before = useRef(used).current;
   const attempts = before + made;
   const left = Math.max(0, MAX_ATTEMPTS - attempts);
   const failedHere = rec.phase === 'fail';
   // 2026-12-01: a recording with (almost) no voice is not taken. The SAME card reacts: her pose, firmer words each
   // time ("I couldn't hear you…"), "Record again". No skip; the typed answer is there on the 3rd (a broken mic).
   const [silentTries, setSilentTries] = useState(0);
   // Only a talking answer: the show-me video ("This is where I work") is one short sentence.
   const silentNow = voiceGate && !show && rec.phase === 'preview' && isSilent(rec.clip?.voiced);
   useEffect(() => {
      if (rec.clip && !silentNow && silentTries > 0) onOut({ kind: 'event', name: 'interview:video_heard', data: { voiced: rec.clip.voiced ?? null } });
      if (!silentNow || !rec.clip) return;
      const tries = silentTries + 1;
      setSilentTries(tries);
      onOut({ kind: 'event', name: 'interview:video_silent', data: { tries, voiced: rec.clip.voiced ?? null, seconds: rec.clip.seconds } });
      // A silent try does not use up one of the limited recordings.
      setMade((n) => Math.max(0, n - 1));
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per silent clip
   }, [rec.clip]);
   const silent = silentStepOf(silentTries);
   const sending = busy && rec.phase === 'preview' && !silentNow;

   // The clip to play back in the preview (its object URL is freed when it changes or the card goes).
   const clipUrl = useMemo(() => (rec.clip && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(rec.clip.blob) : null), [rec.clip]);
   useEffect(() => () => {
      if (clipUrl) URL.revokeObjectURL(clipUrl);
   }, [clipUrl]);
   const liveFailed = () => rec.fail('preview');
   // What she says and holds, by state (the question stays in the dialogue in big words while recording).
   useEffect(() => {
      const cam = rec.live ? <LiveCam mirror={!show} onFail={liveFailed} stream={rec.live} /> : null;
      if (rec.phase === 'rec' || rec.phase === 'starting')
         stage({ lines: [{ text: early ? L('recMore') : question, now: !early }], vf: 'live', vfLabel: L('recPill'), vfNode: cam, big: !early, hip: 'h-listen' });
      else if (silentNow && silentTries > 0)
         stage({ lines: [{ text: L(silent.line, { q: shortQuestion(question) }) }], vf: null, vfLabel: null, vfNode: null, big: false, hip: silent.pose });
      else if (sending) stage({ lines: [{ text: L('vSending') }], vf: 'still', vfLabel: null, vfNode: null, big: false, hip: 'h-listen' });
      else if (rec.phase === 'preview')
         stage({
            lines: [{ text: L(left > 0 ? 'vPrev' : 'vPrevLast') }],
            vf: 'still',
            vfLabel: null,
            vfNode: clipUrl ? <Playback label={L('vPlay')} url={clipUrl} /> : null,
            big: false,
            hip: 'h-clap'
         });
      else if (rec.phase === 'fail') stage({ lines: [{ text: L('vFail') }], vf: null, vfNode: null, big: false, hip: 'h-think' });
      else if (excuse)
         stage({
            lines: [{ text: excuse === 'list' ? EXCUSE_COPY.need[lang] : excuseAnswer(excuse, askKind, lang, workedBefore) }],
            vf: null,
            vfNode: null,
            big: false,
            hip: excuse === 'list' ? 'h-think' : 'h-listen'
         });
      // Back from the reasons: the question again.
      else stage({ vf: null, vfNode: null });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- by state
   }, [rec.phase, early, sending, rec.live, clipUrl, silentNow, silentTries, excuse]);
   useEffect(() => {
      if (rec.phase === 'fail') onOut({ kind: 'event', name: 'interview:video_fail', data: { reason: rec.reason, browser: browserHint(navigator.userAgent), attempts } });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- once per failure
   }, [rec.phase]);

   const record = () => {
      if (left <= 0) return;
      setExcuse(null);
      // This page cannot record (no MediaRecorder / camera access): the phone's own camera app, straight away.
      if (!canRecordHere()) {
         onOut({ kind: 'event', name: 'interview:video_fallback', data: { which: 'camera_app_direct', browser: browserHint(navigator.userAgent) } });
         camApp.current?.click();
         return;
      }
      setEarly(false);
      setMade((n) => n + 1);
      void rec.start();
   };
   const tapStop = () => {
      if (rec.seconds < MIN_SECONDS) return setEarly(true);
      setEarly(false);
      rec.stop();
   };

   useShowNow(rec.phase !== 'ready');
   if (typing || notHeard === 'type')
      return (
         <TypeBox
            busy={busy}
            keep={typedKey}
            lang={lang}
            note={pushes > 0 ? EXCUSE_COPY.typed[lang] : null}
            onSend={(text) => {
               const why = needed && pushes < TYPED_PUSHES ? excuseOf(text) : null;
               if (!why) return onOut({ kind: 'type', text });
               setPushes((n) => n + 1);
               onOut({ kind: 'event', name: 'interview:video_excuse', data: { excuse: why, how: 'typed' } });
            }}
            placeholder={L('vTypePh')}
         />
      );
   if (excuse && rec.phase === 'ready')
      return (
         <>
            <Body>
               {excuse === 'list' ? (
                  <div className="opts" role="group">
                     {EXCUSE_LIST[askKind].map((id, i) => (
                        <button
                           className="opt rise"
                           data-id={id}
                           key={id}
                           onClick={() => {
                              setExcuse(id);
                              onOut({ kind: 'event', name: 'interview:video_excuse', data: { excuse: id, how: 'tapped', worked: workedBefore } });
                           }}
                           style={rise(i)}
                           type="button"
                        >
                           <span className="tx">{EXCUSES[id].label[lang]}</span>
                        </button>
                     ))}
                  </div>
               ) : null}
            </Body>
            <Footer>
               {excuse === 'list' ? (
                  <LinkBtn onClick={() => setExcuse(null)}>{L('back')}</LinkBtn>
               ) : (
                  <>
                     <Main onClick={() => setExcuse(null)}>{EXCUSE_COPY.record[lang]}</Main>
                     <LinkBtn onClick={() => setExcuse('list')}>{EXCUSE_COPY.other[lang]}</LinkBtn>
                  </>
               )}
            </Footer>
         </>
      );

   const again = notHeard === 'again';
   const caption =
      rec.phase === 'rec'
         ? early
            ? L('recMore')
            : rec.seconds >= MIN_SECONDS
              ? L('recStop')
              : L('recKeep')
         : L(again ? 'vRecAgain' : 'recTap');
   // The other way while ready: after a recording that did not work. Not yet on "I couldn't hear you", unless no
   // recording is left (never a card with nothing to tap).
   const typeLink = typeFirst || (typeAllowed && used > 0 && (!again || left <= 0));
   const fallbacks = videoFallbacks({
      attemptsLeft: left,
      cameraApp: !chrome,
      // "Open in Chrome to record" only inside an app's browser (Facebook, Messenger, Instagram, TikTok...);
      // in Chrome or Safari it would send them where they already are.
      chromeHelp: detectInAppBrowser().isInApp,
      typeAllowed: typeAllowed || failedHere
   });
   return (
      <>
         <Body>
            {rec.phase === 'ready' && show ? (
               <>
                  <div className="icons rise">
                     {SHOW_ICONS.map(([img, k]) => (
                        <figure key={img}>
                           <div className="im" style={{ backgroundImage: `url(${hipUrl(img)})` }} />
                           <figcaption>{L(k)}</figcaption>
                        </figure>
                     ))}
                  </div>
                  <div className="say rise" style={rise(1)}>
                     <small>{L('sSayL')}</small>
                     {L('sSay')}
                  </div>
               </>
            ) : null}
            {rec.phase === 'ready' && !show ? (
               <div className="chipsro rise">
                  <span>{L('vLang')}</span>
                  <span>{L('vLen')}</span>
               </div>
            ) : null}
            {rec.phase === 'ready' ? (
               <div className="note sun rise" style={rise(2)}>
                  <i aria-hidden="true">{again ? '🔇' : show ? '🎥' : '☀'}</i>
                  <span>{again ? L('vUnheardTip') : show ? EXCUSE_COPY.showNeed[lang] : L('vTip')}</span>
               </div>
            ) : null}
            {/* The last recording did not work (the engine allows typing now): the other way stays on screen. */}
            {rec.phase === 'ready' && typeLink ? <LinkBtn onClick={() => setTyping(true)}>{L('vType')}</LinkBtn> : null}
            {sending ? (
               <>
                  <div className="meter rise">
                     <u className="busybar" />
                  </div>
                  <p className="cap">{L('vKeep')}</p>
               </>
            ) : null}
            {failedHere && chrome ? (
               <PickerHelp
                  onCamera={() => camApp.current?.click()}
                  place="interview_video"
                  secondaryCamera
                  words={{
                     title: L('pkTitle'),
                     camera: L('pkCamera'),
                     cameraHint: L('pkHint'),
                     settings: (app) => L('pkSettings').replace(/Messenger/g, app),
                     chrome: L('pkChrome'),
                     permission: L('pkPermission'),
                     allow: L('pkAllow')
                  }}
               />
            ) : null}
         </Body>
         <Footer>
            <input
               accept="video/*"
               capture="user"
               hidden
               onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) {
                     setMade((n) => n + 1);
                     rec.fromFile(f);
                     onOut({ kind: 'event', name: 'interview:video_fallback', data: { which: 'camera_app' } });
                  }
               }}
               ref={camApp}
               type="file"
            />
            {lostClip && rec.phase === 'ready' ? (
               <p className="cap rise" data-testid="lost-recording" role="status">
                  {L('lostClip')}
               </p>
            ) : null}
            {rec.phase === 'ready' || rec.phase === 'starting' || rec.phase === 'rec' ? (
               <div className="recw">
                  <RecButton
                     disabled={rec.phase === 'starting' || (rec.phase === 'ready' && left <= 0)}
                     label={caption}
                     on={rec.phase === 'rec'}
                     onClick={rec.phase === 'rec' ? tapStop : record}
                     progress={rec.seconds / maxSeconds}
                  />
                  <p className="reccap">{caption}</p>
               </div>
            ) : null}
            {rec.phase === 'ready' && needed && !typeLink && left > 0 ? <LinkBtn onClick={() => setExcuse('list')}>{EXCUSE_COPY.link[lang]}</LinkBtn> : null}
            {silentNow ? (
               <>
                  <Main onClick={() => (rec.reset(), record())}>{L('vRecAgain')}</Main>
                  {silent.level === 3 ? <LinkBtn onClick={() => setTyping(true)}>{L('vType')}</LinkBtn> : null}
               </>
            ) : null}
            {rec.phase === 'preview' && !sending && !silentNow ? (
               <>
                  <SlideAcross
                     button={L('send')}
                     doing={L('vSending')}
                     label={SLIDE_WORDS[lang].slideVideo}
                     onGo={() => rec.clip && onOut({ kind: 'clip', clip: rec.clip, retakes: Math.max(0, made - 1), attempts })}
                     onTry={(end) => onOut({ kind: 'event', name: 'interview:video_slide', data: { end } })}
                  />
                  {left > 0 ? (
                     <button className="go quiet rise" onClick={() => rec.reset()} type="button">
                        {L('vRetake')}
                     </button>
                  ) : null}
               </>
            ) : null}
            {failedHere ? (
               <>
                  {fallbacks.includes('again') ? <Main onClick={record}>{L('vAgain')}</Main> : null}
                  {/* One filled button always: with nothing left to try here, the phone's own camera is the next step. */}
                  {!fallbacks.includes('camera_app') ? null : fallbacks.includes('again') ? (
                     <LinkBtn onClick={() => camApp.current?.click()}>{L('vCameraApp')}</LinkBtn>
                  ) : (
                     <Main onClick={() => camApp.current?.click()}>{L('vCameraApp')}</Main>
                  )}
                  {fallbacks.includes('chrome') && !chrome ? (
                     <LinkBtn
                        onClick={() => {
                           setChrome(true);
                           onOut({ kind: 'event', name: 'interview:video_fallback', data: { which: 'chrome_help' } });
                        }}
                     >
                        {L('vChrome')}
                     </LinkBtn>
                  ) : null}
                  {fallbacks.includes('type') ? <LinkBtn onClick={() => setTyping(true)}>{L('vType')}</LinkBtn> : null}
               </>
            ) : null}
         </Footer>
      </>
   );
}
export const VideoCard = kept(VideoCardView);

/** The receive card: put it on her desk (the normal picker, no `capture`). */
function DropCardView({
   lang,
   busy,
   notes,
   btn,
   onFiles,
   onNone,
   noneLabel,
   above
}: Base & { notes: string[]; btn: string; onFiles: (f: File[]) => void; onNone?: (() => void) | null; noneLabel?: string; above?: ReactNode }) {
   const L = useL(lang);
   return (
      <>
         <Body>
            {above}
            <Need items={notes.map((n) => ({ label: n }))} />
            {onNone ? <LinkBtn onClick={onNone}>{noneLabel ?? L('noPhoto')}</LinkBtn> : null}
         </Body>
         <Footer>
            <Picker onFiles={onFiles}>
               {(open) => (
                  <Main busy={busy} disabled={busy} onClick={open} picks>
                     {busy ? L('checking') : btn}
                  </Main>
               )}
            </Picker>
         </Footer>
      </>
   );
}
export const DropCard = kept(DropCardView);

/** Reading: three rows tick off while she reads (no button). `wait`: the wait row, while files are really sent and read. */
export function ReadingCard({ lang, step, wait }: { lang: ILang; step: number; wait?: ReactNode }) {
   const L = useL(lang);
   const st = (i: number) => (step > i ? '' : step === i ? 'now' : 'todo');
   return (
      <Body>
         <Need
            items={[
               { label: L('readS1'), state: st(0) },
               { label: L('readS2'), state: st(1) },
               { label: L('readS3'), state: st(2) }
            ]}
         />
         {wait === undefined ? <p className="cap rise">{L('readCap')}</p> : wait}
      </Body>
   );
}
/** The page Moodeng holds while reading: page-turn loop and three sparkles. */
export const ReadingProp = () => (
   <>
      <div className="pages" aria-hidden="true">
         <b />
         <b className="t" />
      </div>
      <span aria-hidden="true" className="spark s1">
         ✦
      </span>
      <span aria-hidden="true" className="spark s2">
         ✦
      </span>
      <span aria-hidden="true" className="spark s3">
         ✦
      </span>
   </>
);
export const LandedDoc = () => (
   <div aria-hidden="true" className="doc land">
      <i />
      <i />
      <i />
      <i />
   </div>
);

/** The 30-day history: pages stack as thumbnails, a bar fills from "30 days ago" to "Today"; "Send n pages". */
function HistoryCardView({
   lang,
   busy,
   max,
   stage,
   onSend,
   onNone
}: Base & { max: number; stage: (s: Stage) => void; onSend: (files: File[]) => void; onNone?: (() => void) | null }) {
   const L = useL(lang);
   const [pages, setPages] = useState<File[]>([]);
   const n = pages.length;
   const lostPages = useLostFile('iv-pages', n > 0).lost;
   useEffect(() => {
      if (n === 1) stage({ lines: [{ text: L('hL1') }] });
      else if (n >= 4) stage({ lines: [{ text: L('hL4') }] });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- by count
   }, [n >= 4, n === 1]);
   useShowNow(n > 0);
   const add = (f: File[]) => setPages((p) => [...p, ...f].slice(0, max));
   return (
      <>
         <Body>
            {lostPages && !n ? (
               <p className="cap rise" data-testid="lost-pages" role="status">
                  {L('lostPages')}
               </p>
            ) : null}
            <div className="howto rise">
               <span>{L('hS1')}</span>
               <em>›</em>
               {/* GCash's own menu word: never translated. */}
               <span data-i18n-skip={lang === 'fil' || wholeSentences() ? '' : undefined}>{L('hS2')}</span>
               <em>›</em>
               <span>{L('hS3')}</span>
            </div>
            <div className="stack rise" style={rise(1)}>
               <div className="th" style={{ width: 44 + Math.max(0, Math.min(n, 4) - 1) * 8 }}>
                  {pages.slice(0, 4).map((p, i) => (
                     <b key={`${p.name}-${i}`} style={{ left: i * 8 }} />
                  ))}
               </div>
               <div className="tx">
                  <b>{n === 0 ? L('hNone') : n === 1 ? L('hN1') : L('hN', { n })}</b>
                  <div className="cover">
                     <u style={{ width: `${Math.min(100, (n / 4) * 100)}%` }} />
                  </div>
                  <small>
                     <span>{L('hFrom')}</span>
                     <span>{L('hTo')}</span>
                  </small>
               </div>
            </div>
            {onNone && !n ? <LinkBtn onClick={onNone}>{L('noPhoto')}</LinkBtn> : null}
         </Body>
         <Footer>
            <Picker multiple onFiles={add}>
               {(open) =>
                  n === 0 ? (
                     <Main disabled={busy} onClick={open} picks>
                        {L('hAdd')}
                     </Main>
                  ) : (
                     <>
                        <Main disabled={busy} onClick={() => onSend(pages)}>
                           {busy ? L('checking') : n === 1 ? L('hSend1') : L('hSend', { n })}
                        </Main>
                        {n < max ? (
                           <button className="go dash rise" disabled={busy} onClick={open} type="button">
                              {L('hMore')}
                           </button>
                        ) : null}
                     </>
                  )
               }
            </Picker>
         </Footer>
      </>
   );
}
export const HistoryCard = kept(HistoryCardView);

/** Four (or fewer) other ways + "None of these" (never stuck). */
export function AltChooser({ lang, said, busy, item, onPick, onNone }: Base & { item: string; onPick: (id: string) => void; onNone: () => void }) {
   const L = useL(lang);
   const ways = ALT_WAYS[item] ?? [];
   return (
      <AskCard
         allowType={false}
         busy={busy}
         lang={lang}
         onNext={(a) => ('id' in a ? (a.id === 'none' ? onNone() : onPick(a.id)) : undefined)}
         options={[...ways.map((w) => ({ id: w.id, label: L(w.label), sub: L(w.sub) })), { id: 'none', label: L('aNone') }]}
         said={said}
      />
   );
}

/** "Almost there": exactly one ask; gold ring with her face, no number. */
function AlmostCardView({
   lang,
   busy,
   multiple,
   explain,
   hasAlt,
   onFiles,
   onAlt,
   onLater,
   onExplain
}: Base & {
   multiple: boolean;
   explain: boolean;
   hasAlt: boolean;
   onFiles: (f: File[]) => void;
   onAlt: () => void;
   onLater: () => void;
   onExplain: (how: 'type' | 'video') => void;
}) {
   const L = useL(lang);
   return (
      <>
         <Body>
            <div className="note rise">
               <i aria-hidden="true">♥</i>
               <span>{L('alNote')}</span>
            </div>
            {explain ? (
               <>
                  <LinkBtn onClick={() => onExplain('type')}>{L('alExplain')}</LinkBtn>
                  <LinkBtn onClick={() => onExplain('video')}>{L('alExplainVideo')}</LinkBtn>
               </>
            ) : null}
         </Body>
         <Footer>
            <Picker multiple={multiple} onFiles={onFiles}>
               {(open) => (
                  <Main busy={busy} disabled={busy} onClick={open} picks>
                     {busy ? L('checking') : L('alAdd')}
                  </Main>
               )}
            </Picker>
            {hasAlt ? (
               <LinkBtn disabled={busy} onClick={onAlt}>
                  {L('altLink')}
               </LinkBtn>
            ) : null}
            <LinkBtn disabled={busy} onClick={onLater}>
               {L('alLater')}
            </LinkBtn>
         </Footer>
      </>
   );
}
export const AlmostCard = kept(AlmostCardView);
/** The ring on the stage: gold, her face inside, no number. */
export const AlmostRing = ({ progress = 0.8 }: { progress?: number }) => {
   const c = 2 * Math.PI * 44;
   return (
      <div aria-hidden="true" className="ring">
         <svg viewBox="0 0 104 104">
            <circle className="tr" cx="52" cy="52" r="44" strokeDasharray={c} />
            <circle className="fg" cx="52" cy="52" r="44" strokeDasharray={c} strokeDashoffset={c * (1 - progress)} />
         </svg>
         <img alt="" src={hipUrl('pin')} />
      </div>
   );
};

/** "No rush. I saved your spot!" + a picture of the one Messenger reminder. */
function LaterCardView({ lang, link, onOk }: Base & { link: string | null; onOk: () => void }) {
   const L = useL(lang);
   return (
      <>
         <Body>
            <p className="lab rise">{L('ltLab')}</p>
            <div className="msg rise" style={rise(1)}>
               <small>Messenger</small>
               <div className="row">
                  <img alt="" src={hipUrl('pin')} />
                  <span className="bb">
                     {L('ltMsg')}
                     <span className="mb">{L('ltOpen')}</span>
                  </span>
               </div>
            </div>
            {link ? <p className="linkline rise">{link}</p> : null}
         </Body>
         <Footer>
            <Main onClick={onOk}>{L('ltOk')}</Main>
         </Footer>
      </>
   );
}
export const LaterCard = kept(LaterCardView);

/** "Welcome back! 2 things left.": done items ticked, open ones as empty circles. */
function ResumeCardView({ lang, items, onGo }: Base & { items: Array<{ label: string; done: boolean }>; onGo: () => void }) {
   const L = useL(lang);
   const first = items.findIndex((i) => !i.done);
   return (
      <>
         <Body>
            <Need items={items.map((x, i) => ({ label: x.label, state: x.done ? '' : i === first ? 'now' : 'todo' }))} />
         </Body>
         <Footer>
            <Main onClick={onGo}>{L('cont')}</Main>
         </Footer>
      </>
   );
}
export const ResumeCard = kept(ResumeCardView);

/** The endings: set (no queue position), held (no reason), not now (what would help + the date), claim. */
function EndingView({
   lang,
   kind,
   note,
   would,
   date,
   amount,
   stage,
   onGo
}: Base & {
   kind: 'set' | 'held' | 'notnow' | 'claim';
   note?: string | null;
   would?: string[];
   date?: string | null;
   amount?: string;
   stage?: (s: Stage) => void;
   onGo: () => void;
}) {
   const L = useL(lang);
   const [claimed, setClaimed] = useState(false);
   useEffect(() => {
      if (kind !== 'claim') return;
      stage?.({
         prop: <ClaimSign amount={amount ?? ''} flipped={claimed} label={L('clSign')} />,
         hip: claimed ? 'app-approved' : 'h-grow',
         ...(claimed ? { lines: [{ text: L('clDone') }] } : {})
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps -- by claim
   }, [kind, claimed]);
   useShowNow(claimed);
   return (
      <>
         <Body>
            {kind === 'set' ? <p className="cap rise">{L('setNote')}</p> : null}
            {kind === 'held' ? <p className="cap rise">{L('heldNote')}</p> : null}
            {kind === 'notnow' ? (
               <>
                  {would?.length ? (
                     <>
                        <p className="lab rise">{L('nnLab')}</p>
                        <Need items={would.map((w) => ({ label: w, state: 'todo' as const }))} />
                     </>
                  ) : null}
                  {note ? <p className="cap rise">{note}</p> : null}
                  {date ? (
                     <div className="date rise">
                        {L('nnDate')}
                        <b>{date}</b>
                     </div>
                  ) : null}
               </>
            ) : null}
         </Body>
         <Footer>
            {kind === 'claim' && !claimed ? (
               <Main onClick={() => setClaimed(true)}>{L('clBtn', { amt: amount ?? '' })}</Main>
            ) : (
               <Main onClick={onGo}>{L('cont')}</Main>
            )}
         </Footer>
      </>
   );
}
export const Ending = kept(EndingView);
/** The limit sign: "?" until claimed, then it flips (800 ms) to the amount. */
export function ClaimSign({ amount, flipped, label }: { amount: string; flipped: boolean; label: string }) {
   return (
      <div aria-hidden="true" className="signw">
         <div className={`sign${flipped ? ' flip' : ''}`}>
            <div>
               <small>{label}</small>
               <b className="q">?</b>
            </div>
            <div className="bk">
               <small>{label}</small>
               <b>${amount}</b>
            </div>
         </div>
      </div>
   );
}

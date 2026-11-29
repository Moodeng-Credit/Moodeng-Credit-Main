// Income interview: one component per card type (designer handoff: AskCard, VideoCard / ShowMeCard,
// HistoryCard / photo). Presentation only: each gets its strings and callbacks from InterviewFlow, which
// holds every rule. Swap these to change the look; nothing here knows about tiers, scores or the engine.
import { type ComponentType, type ReactNode, useRef, useState } from 'react';

import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

const optionClass =
   'w-full rounded-[14px] border-2 border-[#e2dcee] bg-white px-4 py-3 text-left text-[15px] font-semibold text-[#594d65] transition active:scale-[0.99] disabled:opacity-60 dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#d9cfe8]';
const fieldClass =
   'w-full rounded-[12px] border-2 border-[#e2dcee] bg-white px-3 py-2.5 text-[16px] text-[#3b2f4a] placeholder:text-[#b3a9c2] focus:border-[#7661f9] focus:outline-none dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]';

/** The pre-screening page's own recorder (AnswerRecorder in src/app/screen/page.tsx), passed in so it is reused, not copied. */
export type RecorderProps = {
   busy: boolean;
   onUse: (clip: { video: Blob | null; audio: Blob | null; seconds: number; url: string | null }) => void;
   maxSeconds?: number;
   useLabel?: string;
   onTypeInstead?: (text: string) => void;
};

export function TypeBox({
   busy,
   labels,
   onSend
}: {
   busy: boolean;
   labels: { placeholder: string; send: string; busy: string };
   onSend: (text: string) => void;
}) {
   const [text, setText] = useState('');
   return (
      <form
         className="flex flex-col gap-2"
         onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onSend(text.trim());
         }}
      >
         <input
            aria-label={labels.placeholder}
            autoFocus
            className={fieldClass}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            placeholder={labels.placeholder}
            value={text}
         />
         <PrimaryButton disabled={busy || !text.trim()} type="submit">
            {busy ? labels.busy : labels.send}
         </PrimaryButton>
      </form>
   );
}

/** A question with tap answers and "Type it instead" (all three wording levels; level 3 has no typing). */
export function AskCard({
   options,
   busy,
   allowType,
   labels,
   onPick,
   onType,
   extra
}: {
   options: Array<{ id: string; label: string }>;
   busy: boolean;
   allowType: boolean;
   labels: { typeInstead: string; placeholder: string; send: string; busy: string };
   onPick: (id: string) => void;
   onType: (text: string) => void;
   /** e.g. "Record a short answer instead" on a follow-up. */
   extra?: ReactNode;
}) {
   const [typing, setTyping] = useState(false);
   return (
      <>
         {!typing ? (
            <div className="flex flex-col gap-2" role="group">
               {options.map((o) => (
                  <button className={optionClass} disabled={busy} key={o.id} onClick={() => onPick(o.id)} type="button">
                     {o.label}
                  </button>
               ))}
            </div>
         ) : null}
         {allowType ? (
            typing ? (
               <TypeBox busy={busy} labels={labels} onSend={onType} />
            ) : (
               <GhostButton onClick={() => setTyping(true)}>{labels.typeInstead}</GhostButton>
            )
         ) : null}
         {!typing ? extra : null}
      </>
   );
}

/** A recorded answer (15–45 s; 15–30 s for "show me"). Typing shows only after a recording that did not work. */
export function VideoCard({
   Recorder,
   busy,
   maxSeconds,
   allowType,
   labels,
   onClip,
   onType,
   onCant
}: {
   Recorder?: ComponentType<RecorderProps>;
   busy: boolean;
   maxSeconds: number;
   allowType: boolean;
   labels: { use: string; cant: string; placeholder: string; send: string; busy: string };
   onClip: (clip: { video: Blob | null; audio: Blob | null; seconds: number }) => void;
   onType: (text: string) => void;
   onCant: () => void;
}) {
   return (
      <>
         {Recorder ? <Recorder busy={busy} maxSeconds={maxSeconds} onTypeInstead={onType} onUse={onClip} useLabel={labels.use} /> : null}
         {allowType ? <TypeBox busy={busy} labels={labels} onSend={onType} /> : null}
         {/* Always a way forward, with or without a working camera. */}
         {!allowType ? (
            <GhostButton disabled={busy} onClick={onCant}>
               {labels.cant}
            </GhostButton>
         ) : null}
      </>
   );
}

/** The help rounds' card ("Almost there"): one ask, with "I can't send that" (an alternative follows) and "I'll send it later". */
export function AlmostCard({
   busy,
   multiple,
   labels,
   onFiles,
   onCant,
   onLater
}: {
   busy: boolean;
   multiple: boolean;
   labels: { add: string; cant: string; later: string; busy: string };
   onFiles: (files: File[]) => void;
   onCant: () => void;
   onLater: () => void;
}) {
   const input = useRef<HTMLInputElement>(null);
   return (
      <>
         <input
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            multiple={multiple}
            onChange={(e) => {
               onFiles(Array.from(e.target.files ?? []));
               e.target.value = '';
            }}
            ref={input}
            type="file"
         />
         <PrimaryButton disabled={busy} onClick={() => input.current?.click()}>
            {busy ? labels.busy : labels.add}
         </PrimaryButton>
         <GhostButton disabled={busy} onClick={onCant}>
            {labels.cant}
         </GhostButton>
         <GhostButton disabled={busy} onClick={onLater}>
            {labels.later}
         </GhostButton>
      </>
   );
}

/** An ending line with one button (the help rounds' "not now" / thank-you, and "come back with this link"). */
export function EndCard({ link, label, onDone }: { link?: string | null; label: string; onDone: () => void }) {
   return (
      <>
         {link ? (
            <p className="break-all rounded-[12px] bg-[#f4f1fb] px-3 py-2 text-[14px] font-semibold text-[#3b2f4a] dark:bg-[#2a2140] dark:text-[#f5f0ff]">
               {link}
            </p>
         ) : null}
         <PrimaryButton onClick={onDone}>{label}</PrimaryButton>
      </>
   );
}

/** A photo or a history (several files): add, or "I don't have one right now". */
export function PhotoCard({
   busy,
   multiple,
   labels,
   onFiles,
   onNone
}: {
   busy: boolean;
   multiple: boolean;
   labels: { add: string; none: string; busy: string };
   onFiles: (files: File[]) => void;
   onNone: () => void;
}) {
   const input = useRef<HTMLInputElement>(null);
   return (
      <>
         <input
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            multiple={multiple}
            onChange={(e) => {
               onFiles(Array.from(e.target.files ?? []));
               e.target.value = '';
            }}
            ref={input}
            type="file"
         />
         <PrimaryButton disabled={busy} onClick={() => input.current?.click()}>
            {busy ? labels.busy : labels.add}
         </PrimaryButton>
         <GhostButton disabled={busy} onClick={onNone}>
            {labels.none}
         </GhostButton>
      </>
   );
}

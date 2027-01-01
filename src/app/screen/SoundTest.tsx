// The sound test before the first video (src/lib/soundTest.ts): say one line, a speech AI writes it back.
import { useEffect, useRef, useState } from 'react';

import { Check, Loader2, VolumeX } from 'lucide-react';

import { micLevel, type MicLevel, VoiceBars } from '@/app/screen/VoiceBars';
import { afterPaint } from '@/lib/afterPaint';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { micForRecording, swapMicFilter } from '@/lib/micFilterTest';
import { afterSoundTry, checkSoundTest, CLIP_SECONDS, listenNow, SOUND_LINE, soundCopy, type SoundResult } from '@/lib/soundTest';
import { wavFromMediaFile } from '@/lib/wavAudio';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

type Phase = 'idle' | 'asking' | 'listening' | 'checking' | 'passed';
/** The phone's question can stay unanswered, and some in-app browsers never ask: then on to the video, which has its own ways round. */
const MIC_WAIT_MS = 12_000;

/** `onDone` = go on to the video (passed, the tries are used up, or this phone / our side can't run the test). */
export function SoundTest({
   token,
   locale,
   onDone,
   previewResult
}: {
   token: string;
   locale: string;
   onDone: () => void;
   previewResult?: SoundResult;
}) {
   const [phase, setPhase] = useState<Phase>(previewResult === 'ok' ? 'passed' : 'idle');
   const [tries, setTries] = useState(previewResult && previewResult !== 'ok' ? 1 : 0);
   const [last, setLast] = useState<SoundResult | null>(previewResult && previewResult !== 'ok' ? previewResult : null);
   const [meter, setMeter] = useState<MicLevel | null>(null);
   const [hint, setHint] = useState(false);
   const alive = useRef(true);
   const stream = useRef<MediaStream | null>(null);
   const level = useRef<MicLevel | null>(null);
   const clock = useRef<number | undefined>(undefined);
   const timeLeft = useRef(1);
   useEffect(() => {
      alive.current = true;
      return () => {
         alive.current = false;
         window.clearInterval(clock.current);
         level.current?.stop();
         stream.current?.getTracks().forEach((t) => t.stop());
      };
   }, []);
   const L = (key: Parameters<typeof soundCopy>[0]) => soundCopy(key, locale);

   // This phone can't run it (no microphone access here, no recorder): the video recorder has its own ways round that.
   const cant = (reason: string) => {
      level.current?.stop();
      trackPrescreenStep('sound_test', { result: 'cant', reason });
      onDone();
   };

   const start = async () => {
      if (previewResult) return;
      if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return cant('no_recorder');
      // Said at once: the phone may take a moment to ask, and until then the tap looked dead (22 dead taps in 30 days).
      setPhase('asking');
      // Opening the phone's sound holds the page for a moment: on Android "asking" is drawn first (see afterPaint; an iPhone needs it inside the tap).
      if (/Android/i.test(navigator.userAgent)) await afterPaint();
      if (!alive.current) return;
      // Made inside the tap: an iPhone keeps a sound meter asleep that is made later.
      level.current?.stop();
      level.current = micLevel();
      // The same microphone settings the video recorder will use (src/lib/micFilterTest.ts).
      const mic = micForRecording();
      let late = false;
      const stall = window.setTimeout(() => {
         late = true;
         if (alive.current) cant('no_answer');
      }, MIC_WAIT_MS);
      try {
         const got = await navigator.mediaDevices.getUserMedia({ audio: mic.audio });
         window.clearTimeout(stall);
         // Allowed after we went on, or after they left this step: free the microphone.
         if (late || !alive.current) {
            level.current?.stop();
            return got.getTracks().forEach((t) => t.stop());
         }
         stream.current = got;
      } catch {
         window.clearTimeout(stall);
         return late || !alive.current ? undefined : cant('mic_blocked');
      }
      const chunks: Blob[] = [];
      let listened = 0;
      let spokeAfter: number | null = null;
      let rec: MediaRecorder;
      try {
         rec = new MediaRecorder(stream.current);
      } catch {
         stream.current.getTracks().forEach((t) => t.stop());
         return cant('recorder_failed');
      }
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
         window.clearInterval(clock.current);
         level.current?.stop();
         stream.current?.getTracks().forEach((t) => t.stop());
         if (!alive.current) return;
         setPhase('checking');
         const sound = await wavFromMediaFile(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), undefined, CLIP_SECONDS);
         const n = tries + 1;
         const result: SoundResult = sound ? await checkSoundTest(token, sound.wav, n) : 'skip';
         if (!alive.current) return;
         const next = afterSoundTry(result, n);
         trackPrescreenStep('sound_test', {
            result,
            tries: n,
            next,
            filter: mic.filter,
            // Was it that she had not started yet? null = no voice, or a phone that can't measure it.
            spoke_after_ms: spokeAfter,
            listened_ms: listened
         });
         // Not heard with this noise filter: the next try, and the video after it, use the other one.
         if (result === 'none' || result === 'hard') swapMicFilter();
         setTries(n);
         setLast(result);
         if (next === 'pass') {
            setPhase('passed');
            window.setTimeout(() => alive.current && onDone(), 900);
         } else if (next === 'go_on' && result === 'skip') onDone();
         else setPhase('idle');
      };
      try {
         rec.start();
      } catch {
         stream.current.getTracks().forEach((t) => t.stop());
         return cant('recorder_failed');
      }
      const began = performance.now();
      const meterNow = level.current;
      meterNow?.listen(stream.current);
      timeLeft.current = 1;
      setHint(false);
      setMeter(meterNow);
      setPhase('listening');
      clock.current = window.setInterval(() => {
         const ms = performance.now() - began;
         const now = listenNow(meterNow?.heard(ms) ?? null, ms);
         spokeAfter = now.spokeAfter === null ? null : Math.round(now.spokeAfter);
         timeLeft.current = now.left;
         setHint(now.hint);
         if (!now.over) return;
         window.clearInterval(clock.current);
         listened = Math.round(ms);
         if (rec.state !== 'inactive') rec.stop();
      }, 100);
   };

   // Not heard: the reason and its button are under the first screen of a small phone.
   const root = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (phase === 'idle' && last) root.current?.scrollIntoView?.({ block: 'end' });
      // The line and the bars: all of it on the screen while we listen.
      if (phase === 'listening') root.current?.scrollIntoView?.({ block: 'nearest' });
   }, [phase, last, hint]);

   const failed = last === 'none' || last === 'hard' ? last : null;
   const usedUp = failed && afterSoundTry(failed, tries) === 'go_on';
   // The line they say out loud: always these English words (a speech AI listens for them). Big: read at arm's length.
   const line = (
      <p className="text-balance text-[23px] font-black leading-[30px] tracking-[-0.01em] text-[#2a1d3a] dark:text-white" data-i18n-skip="">
         “{SOUND_LINE}”
      </p>
   );
   if (phase === 'listening' || phase === 'checking' || phase === 'passed')
      return (
         <div
            className={`flex min-h-[268px] scroll-my-4 flex-col items-center justify-center gap-4 text-center ${
               phase === 'listening' ? 'animate-[sound-in_180ms_ease-out] motion-reduce:animate-none' : ''
            }`}
            data-testid="sound-test"
            key={phase}
            ref={root}
         >
            <style>{'@keyframes sound-in{from{opacity:0;transform:translateY(6px)}}'}</style>
            {phase === 'listening' ? (
               <>
                  <span className="sr-only" role="status">
                     {L('listening')}
                  </span>
                  <h2 className="text-[32px] font-black leading-[36px] tracking-[-0.03em] text-[#5b44e6] dark:text-[#b4a6ff]">
                     {L('sayIt')}
                  </h2>
                  {line}
                  <VoiceBars left={timeLeft} meter={meter} />
                  {/* Its room is always there: nothing jumps when the words come and go. */}
                  <p
                     className="flex min-h-[44px] items-center text-balance text-[17px] font-bold leading-[22px] text-[#9a4f00] dark:text-[#f3cd85]"
                     role="status"
                  >
                     {hint ? L('notYet') : null}
                  </p>
               </>
            ) : phase === 'checking' ? (
               <p
                  className="flex items-center gap-2.5 text-[18px] font-bold leading-[24px] text-[#4a3d59] dark:text-[#ddd3ea]"
                  role="status"
               >
                  <Loader2
                     aria-hidden="true"
                     className="size-5 shrink-0 animate-spin text-[#6b55f7] motion-reduce:animate-none dark:text-[#b4a6ff]"
                     strokeWidth={2.75}
                  />
                  <span>{L('checking')}</span>
               </p>
            ) : (
               <div className="flex flex-col items-center gap-3" role="status">
                  <span className="grid size-16 place-items-center rounded-full bg-[#1a8f4c] text-white">
                     <Check aria-hidden="true" className="size-9" strokeWidth={3.5} />
                  </span>
                  <p className="text-balance text-[22px] font-black leading-[28px] text-[#14532d] dark:text-[#b7f0c8]">{L('ok')}</p>
               </div>
            )}
         </div>
      );
   return (
      <div className="flex scroll-mb-4 flex-col gap-4" data-testid="sound-test" ref={root}>
         {failed ? (
            <p className="flex items-start gap-3 text-[17px] font-bold leading-[24px] text-[#7a4100] dark:text-[#f3cd85]" role="status">
               <VolumeX aria-hidden="true" className="size-6 shrink-0" strokeWidth={2.5} />
               <span className="min-w-0 text-pretty">{L(failed)}</span>
            </p>
         ) : (
            <div className="flex flex-col gap-1.5">
               <h2 className="text-balance text-[20px] font-extrabold leading-[25px] text-[#3b2f4a] dark:text-[#f5f0ff]">{L('title')}</h2>
               <p className="text-pretty text-[16px] leading-[22px] text-[#594d65] dark:text-[#d9cfe8]">{L('ask')}</p>
            </div>
         )}
         {line}
         <div className="flex flex-col gap-2">
            {phase === 'asking' ? (
               <>
                  <PrimaryButton busy>{L('asking')}</PrimaryButton>
                  <p className="text-center text-[15px] font-semibold leading-[20px] text-[#594d65] dark:text-[#d9cfe8]" role="status">
                     {L('allow')}
                  </p>
               </>
            ) : usedUp ? (
               <PrimaryButton onClick={onDone}>{L('goOn')}</PrimaryButton>
            ) : (
               <PrimaryButton onClick={() => void start()}>{failed ? L('again') : L('start')}</PrimaryButton>
            )}
            {/* From the first miss (owner, 2027-01-01; it was the second): 33 of 83 people were told their sound was bad,
                and the video after this has its own check. "Try again" stays the main button. */}
            {phase === 'idle' && failed && !usedUp && tries >= 1 ? <GhostButton onClick={onDone}>{L('goOn')}</GhostButton> : null}
         </div>
      </div>
   );
}

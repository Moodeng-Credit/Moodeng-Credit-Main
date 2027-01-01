// The sound test before the first video (src/lib/soundTest.ts): say one line, a speech AI writes it back.
import { useEffect, useRef, useState } from 'react';

import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { micForRecording, swapMicFilter } from '@/lib/micFilterTest';
import { afterSoundTry, checkSoundTest, SOUND_LINE, SOUND_TEST_SECONDS, soundCopy, type SoundResult } from '@/lib/soundTest';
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
   const [left, setLeft] = useState(SOUND_TEST_SECONDS);
   const alive = useRef(true);
   const stream = useRef<MediaStream | null>(null);
   useEffect(() => {
      alive.current = true;
      return () => {
         alive.current = false;
         stream.current?.getTracks().forEach((t) => t.stop());
      };
   }, []);
   const L = (key: Parameters<typeof soundCopy>[0]) => soundCopy(key, locale);

   // This phone can't run it (no microphone access here, no recorder): the video recorder has its own ways round that.
   const cant = (reason: string) => {
      trackPrescreenStep('sound_test', { result: 'cant', reason });
      onDone();
   };

   const start = async () => {
      if (previewResult) return;
      if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return cant('no_recorder');
      // Said at once: the phone may take a moment to ask, and until then the tap looked dead (22 dead taps in 30 days).
      setPhase('asking');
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
         if (late || !alive.current) return got.getTracks().forEach((t) => t.stop());
         stream.current = got;
      } catch {
         window.clearTimeout(stall);
         return late || !alive.current ? undefined : cant('mic_blocked');
      }
      const chunks: Blob[] = [];
      let rec: MediaRecorder;
      try {
         rec = new MediaRecorder(stream.current);
      } catch {
         stream.current.getTracks().forEach((t) => t.stop());
         return cant('recorder_failed');
      }
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
         stream.current?.getTracks().forEach((t) => t.stop());
         if (!alive.current) return;
         setPhase('checking');
         const sound = await wavFromMediaFile(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
         const n = tries + 1;
         const result: SoundResult = sound ? await checkSoundTest(token, sound.wav, n) : 'skip';
         if (!alive.current) return;
         const next = afterSoundTry(result, n);
         trackPrescreenStep('sound_test', { result, tries: n, next, filter: mic.filter });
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
      setLeft(SOUND_TEST_SECONDS);
      setPhase('listening');
      const tick = window.setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
      window.setTimeout(() => {
         window.clearInterval(tick);
         if (rec.state !== 'inactive') rec.stop();
      }, SOUND_TEST_SECONDS * 1000);
   };

   // Not heard: the reason and its button are under the first screen of a small phone.
   const root = useRef<HTMLDivElement>(null);
   useEffect(() => {
      if (phase === 'idle' && last) root.current?.scrollIntoView?.({ block: 'end' });
   }, [phase, last]);

   const failed = last === 'none' || last === 'hard' ? last : null;
   const usedUp = failed && afterSoundTry(failed, tries) === 'go_on';
   return (
      <div className="flex scroll-mb-4 flex-col gap-3" ref={root}>
         <div className="rounded-[14px] bg-[#f4f1fb] px-4 py-3 text-[15px] leading-[21px] text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]">
            <b className="block text-[16px]">🎙 {L('title')}</b>
            <span className="mt-1 block">{L('ask')}</span>
            {/* The line they say out loud: always these English words (a speech AI listens for them). */}
            <span className="mt-2 block text-[18px] font-black leading-[24px]" data-i18n-skip="">
               “{SOUND_LINE}”
            </span>
         </div>
         {phase === 'passed' ? (
            <div
               className="rounded-[14px] bg-[#e7f7ec] px-4 py-3 text-[16px] font-bold leading-[22px] text-[#14532d] dark:bg-[#12281a] dark:text-[#b7f0c8]"
               role="status"
            >
               ✅ {L('ok')}
            </div>
         ) : failed && phase === 'idle' ? (
            <div
               className="rounded-[14px] bg-[#fff6e0] px-4 py-3 text-[16px] font-bold leading-[22px] text-[#5a4300] dark:bg-[#2e2512] dark:text-[#f3dfa8]"
               role="status"
            >
               🔇 {L(failed)}
            </div>
         ) : null}
         {phase === 'idle' && !usedUp ? (
            <PrimaryButton onClick={() => void start()}>{failed ? L('again') : L('start')}</PrimaryButton>
         ) : null}
         {phase === 'idle' && usedUp ? <PrimaryButton onClick={onDone}>{L('goOn')}</PrimaryButton> : null}
         {phase === 'asking' ? (
            <>
               <PrimaryButton busy>{L('asking')}</PrimaryButton>
               <p className="text-center text-[15px] font-semibold leading-[20px] text-[#594d65] dark:text-[#d9cfe8]" role="status">
                  {L('allow')}
               </p>
            </>
         ) : null}
         {phase === 'listening' ? (
            <PrimaryButton disabled>
               {L('listening')} · {left}
            </PrimaryButton>
         ) : null}
         {phase === 'checking' ? <PrimaryButton disabled>{L('checking')}</PrimaryButton> : null}
         {/* From the first miss (owner, 2027-01-01; it was the second): 33 of 83 people were told their sound was bad,
             and the video after this has its own check. "Try again" stays the main button. */}
         {phase === 'idle' && failed && !usedUp && tries >= 1 ? <GhostButton onClick={onDone}>{L('goOn')}</GhostButton> : null}
      </div>
   );
}

// EVIDENCE apps recording (switch evidence_apps_recording): the "Record your phone screen" card, in the income questions'
// own styling. The recording is made OUTSIDE the browser (the phone's own screen recorder) and picked from the gallery,
// so no in-page camera here. Fallbacks one at a time: screenshots of every page of apps, then "Show us in your call".
// Never stuck. Pure props: no Supabase, no switch reads, so it can be shown alone. The title is drawn by IntakeFlow, and
// follows the step (the screenshots' and the call's own lines are the speech bubble's, not repeated here).
import { useRef, useState } from 'react';

import { usePreloadFilms } from '@/components/waiting/filmLoad';
import ReadingWait, { type WaitInfo } from '@/components/waiting/ReadingWait';
import { READING_FILMS } from '@/components/waiting/waitFilms';

import { APPS, EVIDENCE, UI } from '@/app/screen/intake/copy';
import { HowToSteps } from '@/app/screen/intake/EvidenceBits';
import type { UploadState } from '@/app/screen/intake/IntakeCard';
import { APPS_IMAGE_TYPES, APPS_MAX_SHOTS, type AppsOs, type AppsStep } from '@/lib/intake/apps';
import type { Lang } from '@/lib/intake/cards';
import { PrimaryButton } from '@/views/dashboard/components/connectKit';

const linkClass = 'text-center text-[14px] font-semibold text-[#7661f9] underline';
const lineClass = 'rounded-[16px] bg-[#f4f1fb] px-4 py-3 text-[15px] text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]';
const noteClass = 'text-[14px] text-[#594d65] dark:text-[#d9cfe8]';

export function AppsCard({
   lang,
   os,
   step,
   onStep,
   uploadState,
   uploadError,
   uploadWait,
   onRecording,
   onShots,
   onCall,
   startWhy = false
}: {
   lang: Lang;
   os: AppsOs;
   step: AppsStep;
   onStep: (step: AppsStep) => void;
   uploadState: UploadState;
   uploadError: string | null;
   uploadWait?: WaitInfo;
   /** The screen recording picked from the gallery. */
   onRecording: (files: File[]) => void;
   /** The screenshots (up to 8). */
   onShots: (files: File[]) => void;
   /** "Okay, in the call". */
   onCall: () => void;
   /** For the preview harness only. */
   startWhy?: boolean;
}) {
   const [why, setWhy] = useState(startWhy);
   /** They picked more than one go takes: said, never dropped without a word. */
   const [tooMany, setTooMany] = useState(false);
   const videoRef = useRef<HTMLInputElement>(null);
   const shotsRef = useRef<HTMLInputElement>(null);
   const busy = uploadState === 'uploading' || uploadState === 'checking';
   usePreloadFilms(READING_FILMS, !busy);
   const error = uploadError ? <p className="text-center text-[14px] font-semibold text-[#c2410c]">{uploadError}</p> : null;
   const busyLine = (
      <ReadingWait
         lang={lang}
         progress={uploadWait?.progress}
         since={uploadWait?.since}
         stage={uploadState === 'uploading' ? 'sending' : 'reading'}
         video={step === 'record'}
      />
   );
   return (
      <div className="flex flex-col gap-4" data-testid={`apps-${step}`}>
         {/* A video from the gallery: no `capture`, so the phone offers its saved videos (the screen recording). */}
         <input
            accept="video/*"
            className="hidden"
            onChange={(e) => {
               const files = e.target.files ? Array.from(e.target.files).slice(0, 1) : [];
               if (videoRef.current) videoRef.current.value = '';
               if (files.length) onRecording(files);
            }}
            ref={videoRef}
            type="file"
         />
         <input
            accept={APPS_IMAGE_TYPES.join(',')}
            className="hidden"
            multiple
            onChange={(e) => {
               const files = e.target.files ? Array.from(e.target.files).slice(0, APPS_MAX_SHOTS) : [];
               setTooMany((e.target.files?.length ?? 0) > APPS_MAX_SHOTS);
               if (shotsRef.current) shotsRef.current.value = '';
               if (files.length) onShots(files);
            }}
            ref={shotsRef}
            type="file"
         />
         {step === 'record' ? (
            <>
               <HowToSteps lang={lang} steps={APPS.steps[os]} />
               <p className={noteClass}>
                  {APPS.keepShort[lang]} {APPS.privacy[lang]}
               </p>
               {why ? (
                  <p className={lineClass} data-testid="apps-why">
                     {APPS.whyLine[lang]}
                  </p>
               ) : null}
               {error}
               {busy ? (
                  busyLine
               ) : (
                  <>
                     <PrimaryButton onClick={() => videoRef.current?.click()}>{APPS.sendRecording[lang]}</PrimaryButton>
                     <div className="flex items-center justify-center gap-6">
                        {why ? null : (
                           <button className={linkClass} onClick={() => setWhy(true)} type="button">
                              {APPS.why[lang]}
                           </button>
                        )}
                        <button className={linkClass} onClick={() => onStep('shots')} type="button">
                           {APPS.cantRecord[lang]}
                        </button>
                     </div>
                  </>
               )}
            </>
         ) : step === 'shots' ? (
            <>
               <p className={noteClass}>{APPS.privacy[lang]}</p>
               {error}
               {tooMany ? (
                  <p className="text-center text-[14px] font-semibold text-[#8a5a00] dark:text-[#f5c542]" role="alert">
                     {UI.tooMany(APPS_MAX_SHOTS)[lang]}
                  </p>
               ) : null}
               {busy ? (
                  busyLine
               ) : (
                  <>
                     <PrimaryButton onClick={() => shotsRef.current?.click()}>{APPS.sendShots[lang]}</PrimaryButton>
                     <button className={linkClass} onClick={() => onStep('call')} type="button">
                        {EVIDENCE.cant[lang]}
                     </button>
                  </>
               )}
            </>
         ) : (
            <>
               <PrimaryButton onClick={onCall}>{EVIDENCE.inTheCall[lang]}</PrimaryButton>
            </>
         )}
      </div>
   );
}

'use client';

import { useEffect, useState } from 'react';

import {
   clipState,
   type InterviewClip,
   type InterviewVideos,
   interviewVideosLine,
   parseInterviewVideos
} from '@/app/admin/interviewVideosModel';
import { BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { Pill } from '@/app/admin/user/pageParts';
import WatchClip from '@/app/admin/WatchClip';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The videos they recorded in the pre-screening's interview, next to each question, with the AI's notes in English.
// Before this they were only on the Telegram card, and someone who never finished has no card. Team only, read-only.
// On the person page and the call sheet. The AI only takes notes: a person watches.

function ClipRow({ clip, n }: { clip: InterviewClip; n: number }) {
   const [original, setOriginal] = useState(false);
   const { read } = clip;
   const state = clipState(clip);
   return (
      <li className="space-y-2 border-t border-[#2a1453] pt-3">
         <p className="text-sm font-bold text-white">
            {n}. {clip.question}
         </p>
         {clip.followUp && !clip.path ? (
            <p className="text-sm text-white">
               <span className="text-[#a89bb8]">They answered: </span>
               {(clip.followUp.answer ?? clip.typed) ? `“${clip.followUp.answer ?? clip.typed}”` : 'nothing we could read'}
            </p>
         ) : clip.typed ? (
            <p className="text-sm text-white">
               <span className="text-[#a89bb8]">Typed instead: </span>“{clip.typed}”
            </p>
         ) : clip.path ? (
            <WatchClip bucket="pre-screenings" path={clip.path} />
         ) : (
            <p className="text-sm text-[#a89bb8]">This video has been deleted.</p>
         )}
         {clip.followUp?.note ? <p className="text-[13px] leading-snug text-[#a89bb8]">Our AI: {clip.followUp.note}</p> : null}
         {state ? <Pill tone="warn">{state === 'silent' ? 'No words heard' : 'Does not answer the question'}</Pill> : null}
         {read ? (
            <>
               {read.said && !read.silent ? <p className="text-sm text-white">{original ? `“${read.transcript}”` : read.said}</p> : null}
               {read.note ? <p className="text-[13px] leading-snug text-[#a89bb8]">{read.note}</p> : null}
               {read.reading || read.prompted ? (
                  <p className="text-[13px] leading-snug text-amber-300">
                     {[read.reading ? 'Seems to read the answer out' : '', read.prompted ? 'Someone tells them what to say' : '']
                        .filter(Boolean)
                        .join('. ')}
                  </p>
               ) : null}
               {read.said && !read.silent ? (
                  <button
                     className="text-[13px] font-semibold text-[#c9a7ff] hover:underline"
                     onClick={() => setOriginal((v) => !v)}
                     type="button"
                  >
                     {original ? 'Show in English' : 'Show in their own words'}
                  </button>
               ) : null}
            </>
         ) : clip.typed || clip.followUp ? null : (
            <p className="text-sm text-[#a89bb8]">
               {clip.intro
                  ? 'The AI reads the intro once they finish the pre-screening.'
                  : 'The AI has not read this one. Please watch it.'}
            </p>
         )}
      </li>
   );
}

export default function InterviewVideosBlock({
   userId,
   family = null
}: {
   userId: string;
   /** Who lives on their money, when the interview changed what sign-up said (familyChangeLine). */
   family?: string | null;
}) {
   const [data, setData] = useState<InterviewVideos | null>(null);
   useEffect(() => {
      let alive = true;
      setData(null);
      void getSupabaseBrowserClient()
         .rpc('admin_interview_videos' as never, { p_user_id: userId } as never)
         .then(
            // A failed read shows no block: the rest of the page is fine.
            ({ data: raw, error }: { data: unknown; error: unknown }) => alive && !error && setData(parseInterviewVideos(raw)),
            () => undefined
         );
      return () => {
         alive = false;
      };
   }, [userId]);

   if (!data?.clips.length) return null;
   return (
      <section
         className="ph-no-capture space-y-3 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-white"
         data-clarity-mask="true"
         id="interview-videos"
      >
         <div>
            <h2 className="text-lg font-bold">
               <BentoIcon inline name="video" size={26} />
               Pre-screening videos and follow-ups
            </h2>
            <p className="text-sm text-[#a89bb8]">{interviewVideosLine(data)}</p>
            {family ? <p className="mt-1 text-sm text-white">Lives on their money. {family}</p> : null}
            {data.unfinished ? (
               <p className="mt-1 text-sm text-[#a89bb8]">They have not finished the pre-screening, so there is no team card yet.</p>
            ) : null}
         </div>
         <ol className="space-y-3">
            {data.clips.map((clip, i) => (
               <ClipRow clip={clip} key={clip.key} n={i + 1} />
            ))}
         </ol>
      </section>
   );
}

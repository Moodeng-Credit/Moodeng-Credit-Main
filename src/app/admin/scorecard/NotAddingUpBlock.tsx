import { useState } from 'react';

import { evidenceFileUrl } from '@/app/admin/user/evidenceApi';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import { COMPARED_LABEL, type Doubt, type DoubtFile, type Doubts } from '../../../../supabase/functions/_shared/notAddingUp';

// "What doesn't add up", on top of the profile and the call sheet: what they said next to what their papers show, what to
// ask, and the picture it came from. Drawn from notAddingUp.ts (code compares); display only, it decides nothing.

const urlOf = async (file: DoubtFile): Promise<string> => {
   if (file.kind === 'paper') return evidenceFileUrl(file.path, file.origin);
   const { data }: { data: { signedUrl: string } | null } = await getSupabaseBrowserClient()
      .storage.from('video-answers')
      .createSignedUrl(file.path, 3600);
   if (!data) throw new Error('no link');
   return data.signedUrl;
};

const LINK =
   'rounded font-semibold text-[#c9a7ff] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#6b55f7]';

export function OpenFile({ file }: { file: DoubtFile }) {
   const [failed, setFailed] = useState(false);
   return (
      <>
         <button
            className={LINK}
            onClick={() => {
               setFailed(false);
               void urlOf(file)
                  .then((url) => window.open(url, '_blank', 'noopener,noreferrer'))
                  .catch(() => setFailed(true));
            }}
            type="button"
         >
            {file.label}
         </button>
         {failed ? <span className="text-red-300"> Could not open it. Try again.</span> : null}
      </>
   );
}

function Line({ d, narrow }: { d: Doubt; narrow: boolean }) {
   return (
      <li
         className={`border-t border-[#2a1453] py-2.5 ${narrow ? '' : 'grid grid-cols-[12.5rem_minmax(0,1fr)] gap-x-4'}`}
         data-doubt={d.key}
      >
         <p className="text-sm font-bold leading-snug text-white">{d.label}</p>
         <div className={`min-w-0 break-words text-[13px] leading-snug ${narrow ? 'mt-0.5' : ''}`}>
            <p className="ph-no-capture text-white" data-clarity-mask="true">
               {d.text}
               {d.ai ? <span className="text-[#a89bb8]"> The AI compared this one, so it can be wrong.</span> : null}
            </p>
            <p className="mt-0.5 text-[#cfc6dd]">
               {d.ask}{' '}
               {d.file?.kind === 'files' ? (
                  <a className={LINK} href="#files-title">
                     {d.file.label}
                  </a>
               ) : d.file ? (
                  <OpenFile file={d.file} />
               ) : null}
            </p>
         </div>
      </li>
   );
}

const listed = (topics: Doubts['clear']) => topics.map((t) => COMPARED_LABEL[t]).join(', ');

export function NotAddingUpBlock({ doubts, narrow }: { doubts: Doubts; narrow: boolean }) {
   const { lines, clear, unread } = doubts;
   if (!lines.length && !clear.length && !unread.length) return null;
   return (
      <div className="mb-5" data-testid="not-adding-up">
         <h2 className="text-lg font-bold text-white">What doesn’t add up</h2>
         {lines.length ? (
            <ul className="mt-2 border-b border-[#2a1453]">
               {lines.map((d) => (
                  <Line d={d} key={d.key} narrow={narrow} />
               ))}
            </ul>
         ) : clear.length ? (
            <p className="mt-1 text-[13px] text-[#cfc6dd]">Nothing found. Compared: {listed(clear)}.</p>
         ) : null}
         {unread.length ? (
            <p className="mt-1.5 text-[13px] text-[#cfc6dd]">Could not load everything. Not compared: {listed(unread)}.</p>
         ) : null}
      </div>
   );
}

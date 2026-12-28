import { useId, useState } from 'react';

import { FoldLink } from '@/app/admin/scorecard/FoldBox';
import { BOX_EDGE } from '@/app/admin/scorecard/scorecardLook';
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
         className={`border-t border-[#2a1453] py-2.5 first:border-t-0 last:pb-0 ${narrow ? '' : 'grid grid-cols-[12.5rem_minmax(0,1fr)] gap-x-4'}`}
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

const notRead = (unread: Doubts['unread']) =>
   unread.length ? <p className="mt-1.5 text-[13px] text-[#cfc6dd]">Could not be read, so not compared: {listed(unread)}.</p> : null;

/** No doubts: one line. What was compared, and what could not be, is one tap further; that something was not read is said at once. */
function NothingFound({ clear, unread }: Pick<Doubts, 'clear' | 'unread'>) {
   const [open, setOpen] = useState(false);
   const id = useId();
   return (
      <>
         <div className="flex flex-wrap items-baseline justify-between gap-x-1">
            <h2 className="text-sm font-normal text-white">
               {clear.length ? 'Nothing found that doesn’t add up.' : 'Nothing compared yet.'}
               {clear.length && unread.length ? <span className="text-[#a89bb8]"> {unread.length} not read</span> : null}
            </h2>
            <FoldLink
               aria-controls={open ? id : undefined}
               aria-label="Details: what was compared"
               data-testid="doubt-details"
               onClick={() => setOpen((v) => !v)}
               open={open}
            >
               Details
            </FoldLink>
         </div>
         {open ? (
            <div id={id}>
               {clear.length ? <p className="mt-1 text-[13px] text-[#cfc6dd]">Compared: {listed(clear)}.</p> : null}
               {notRead(unread)}
            </div>
         ) : null}
      </>
   );
}

export function NotAddingUpBlock({ doubts, narrow }: { doubts: Doubts; narrow: boolean }) {
   const { lines, clear, unread } = doubts;
   if (!lines.length && !clear.length && !unread.length) return null;
   if (!lines.length)
      return (
         <div className="mb-1" data-testid="not-adding-up">
            <NothingFound clear={clear} unread={unread} />
         </div>
      );
   return (
      // The look of the "To ask" box (FoldBox.tsx), with this block's own heading.
      <div className={`relative mb-2 overflow-hidden bg-[#120429] px-3 py-2.5 ${BOX_EDGE}`} data-testid="not-adding-up">
         <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-amber-400" />
         <h2 className="text-lg font-bold text-white">What doesn’t add up</h2>
         <ul>
            {lines.map((d) => (
               <Line d={d} key={d.key} narrow={narrow} />
            ))}
         </ul>
         {notRead(unread)}
      </div>
   );
}

'use client';

import { useState } from 'react';

import { Play } from 'lucide-react';

import { BUTTON } from '@/app/admin/user/pageParts';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/** A link to one clip, good for an hour. The team's sign-in is what opens it (bucket rules: admins only). */
const openClip = async (bucket: string, path: string): Promise<string | null> => {
   const { data }: { data: { signedUrl: string } | null } = await getSupabaseBrowserClient()
      .storage.from(bucket)
      .createSignedUrl(path, 3600);
   return data?.signedUrl ?? null;
};

/** One recorded answer: a Watch button that turns into the player. */
export default function WatchClip({
   bucket,
   path,
   seconds
}: {
   bucket: 'video-answers' | 'pre-screenings';
   path: string;
   seconds?: number | null;
}) {
   const [url, setUrl] = useState<string | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   if (url) return <video autoPlay className="max-h-[380px] w-full rounded-xl bg-black object-contain" controls playsInline src={url} />;
   return (
      <div>
         <button
            className={BUTTON}
            disabled={busy}
            onClick={() => {
               setBusy(true);
               setError(null);
               void openClip(bucket, path)
                  .catch(() => null)
                  .then((opened) => {
                     setBusy(false);
                     if (opened) setUrl(opened);
                     else setError('Could not open this clip. Try again.');
                  });
            }}
            type="button"
         >
            <Play aria-hidden="true" className="size-4" /> Watch{seconds ? ` (${seconds}s)` : ''}
         </button>
         {error ? <p className="mt-1 text-[13px] text-red-300">{error}</p> : null}
      </div>
   );
}

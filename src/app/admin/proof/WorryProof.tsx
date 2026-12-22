'use client';

import { useEffect, useState } from 'react';

import type { Worry } from '@/app/admin/proof/paperWorries';
import '@/app/admin/proof/proof.css';
import { evidenceFileUrl } from '@/app/admin/user/evidenceApi';

import { aiStamp, type AiStamp } from '../../../../supabase/functions/_shared/fileForensics';

// The evidence behind one mark on a paper: what was found and, for an AI stamp, the photo itself and the stamp's own
// words, read again from the file when it is opened. Team only.

type Read = { path: string; url: string | null; stamp: AiStamp | null; failed: boolean };
async function readStamp(path: string): Promise<Read> {
   let url: string | null = null;
   try {
      url = await evidenceFileUrl(path, 'income-docs');
      const res = await fetch(url);
      if (!res.ok) throw new Error('no file');
      return { path, url, stamp: aiStamp(new Uint8Array(await res.arrayBuffer())), failed: false };
   } catch {
      return { path, url, stamp: null, failed: true };
   }
}

export default function WorryProof({ worry }: { worry: Worry }) {
   const paths = (worry.stamped ?? []).map((f) => f.path).join('\n');
   const [reads, setReads] = useState<Read[] | null>(null);
   useEffect(() => {
      let live = true;
      setReads(null);
      if (paths) void Promise.all(paths.split('\n').slice(0, 4).map(readStamp)).then((r) => live && setReads(r));
      return () => {
         live = false;
      };
   }, [paths]);
   const notes = [...new Set((reads ?? []).flatMap((r) => r.stamp?.notes ?? []))];
   const maker = reads?.find((r) => r.stamp?.maker)?.stamp?.maker;
   return (
      <div className="bento-worry" data-level={worry.level}>
         <p>{worry.fact}</p>
         {worry.stamped ? (
            <>
               {paths && !reads ? <p>Reading the stamp…</p> : null}
               {notes.length ? (
                  <p>
                     {maker ? `${maker}’s stamp says: ` : 'The stamp says: '}
                     <b>{notes.map((n) => `“${n}”`).join(', ')}</b>
                  </p>
               ) : null}
               {reads?.length && reads.every((r) => r.failed) ? <p>We could not open the photo again just now.</p> : null}
               {worry.said ? (
                  <p>
                     We asked if they edited the photo. They said: <b>“{worry.said}”</b>
                  </p>
               ) : null}
               {reads?.some((r) => r.url) ? (
                  <ul className="bento-worry-photos">
                     {reads.map((r, i) =>
                        r.url ? (
                           <li key={r.path}>
                              <a href={r.url} rel="noreferrer" target="_blank">
                                 <img alt={`Open photo ${i + 1} with the stamp`} src={r.url} />
                              </a>
                           </li>
                        ) : null
                     )}
                  </ul>
               ) : null}
               <p>
                  <b>What it proves:</b> an AI tool made or redrew this picture. It does not prove the numbers are false. Ask for the
                  original photo, from before any app.
               </p>
            </>
         ) : null}
      </div>
   );
}

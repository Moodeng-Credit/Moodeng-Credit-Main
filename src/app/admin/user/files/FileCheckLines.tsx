import { useCallback, useEffect, useState } from 'react';

import { Check, CircleHelp, Eye, Minus, X } from 'lucide-react';

import { checkedBy, checkFileOf, checkKey, checkLines, type FileChecks, type LineState } from '@/app/admin/user/files/fileChecksModel';
import type { SentFile } from '@/app/admin/user/files/filesModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Is this file real? Three lines on every photo and PDF, in the big view and in the papers under an evidence row. Read once
// for all files of the view. A read that fails says so: it never looks like "not checked yet".

type Asked = { bucket: string; path: string };
/** Admins only (admin_file_checks), at most 300 files in one question. */
async function loadChecks(files: Asked[]): Promise<Map<string, FileChecks>> {
   const out = new Map<string, FileChecks>();
   for (let at = 0; at < files.length; at += 300) {
      const { data, error }: { data: unknown; error: { message: string } | null } = await getSupabaseBrowserClient().rpc(
         'admin_file_checks' as never,
         { p_files: files.slice(at, at + 300) } as never
      );
      if (error) throw new Error(error.message);
      for (const f of (Array.isArray(data) ? data : []) as FileChecks[]) out.set(checkKey(f), f);
   }
   return out;
}

export type ChecksLoad = { of: Map<string, FileChecks> | 'loading' | 'failed'; again: () => void };
export function useFileChecks(files: SentFile[]): ChecksLoad {
   const asked = [...new Map(files.flatMap((f) => checkFileOf(f) ?? []).map((f) => [checkKey(f), f])).values()];
   const ids = asked.map(checkKey).join('\n');
   const [of, setOf] = useState<ChecksLoad['of']>('loading');
   const [turn, setTurn] = useState(0);
   useEffect(() => {
      let live = true;
      setOf('loading');
      void loadChecks(asked).then(
         (m) => live && setOf(m),
         () => live && setOf('failed')
      );
      return () => {
         live = false;
      };
      // `ids` says when the files are other ones.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [ids, turn]);
   return { of, again: useCallback(() => setTurn((n) => n + 1), []) };
}

const ICON: Record<LineState, typeof Check> = { ok: Check, look: Eye, bad: X, cannot: CircleHelp, none: Minus };

/** `className` = the colours of the place it stands in: fc-dark on the black stage, fc-page in the admin page. */
export function FileCheckLines({ file, load, className }: { file: SentFile; load: ChecksLoad; className: 'fc-dark' | 'fc-page' }) {
   const asked = checkFileOf(file);
   if (!asked) return null;
   if (load.of === 'loading' || load.of === 'failed')
      return (
         <div aria-live="polite" className={`fc ${className}`} data-testid="file-checks">
            <p className="fc-word">
               {load.of === 'loading' ? 'Loading the three checks…' : 'The three checks could not be loaded.'}
               {load.of === 'failed' ? (
                  <button onClick={load.again} type="button">
                     Try again
                  </button>
               ) : null}
            </p>
         </div>
      );
   const found = load.of.get(checkKey(asked));
   const by = checkedBy(found);
   return (
      <div className={`fc ${className}`} data-testid="file-checks">
         <ul aria-label="Is this file real?">
            {checkLines(file, found).map((l) => {
               const Icon = ICON[l.state];
               return (
                  <li data-kind={l.kind} data-state={l.state} key={l.kind}>
                     <Icon aria-hidden="true" />
                     <span>
                        <b>{l.says}</b>
                        {l.why ? <span>{l.why}</span> : null}
                     </span>
                  </li>
               );
            })}
         </ul>
         {by ? <p className="fc-by">{by}</p> : null}
      </div>
   );
}

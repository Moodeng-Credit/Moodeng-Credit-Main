import { useEffect, useState } from 'react';

import { type AdminIncomeDocument, incomeDocumentUrl } from '@/app/admin/adminSupabase';

// Up to two small pictures ("+N" on the second when there are more) of a send's files (10-minute links); a PDF or anything else shows a paper icon.

const TILE = 'h-24 w-20 rounded-xl border border-[#2a1453] bg-black/30 object-cover';

/**
 * Opens one file with a link made on the click. Links last 10 minutes and this page stays open for hours: a link made
 * when the page loaded opened an error, which read as "the file is gone" (2026-12-15). Throws when no link can be made.
 */
export async function openIncomeFile(path: string): Promise<void> {
   // Opened before the wait: a tab opened after it is blocked by the browser.
   const tab = window.open('', '_blank');
   try {
      const url = await incomeDocumentUrl(path);
      if (tab) tab.location.href = url;
      else window.location.href = url;
   } catch (err) {
      tab?.close();
      throw err;
   }
}

export default function Thumbs({ files }: { files: AdminIncomeDocument['files'] }) {
   const [urls, setUrls] = useState<Record<string, string>>({});
   useEffect(() => {
      let cancelled = false;
      for (const f of files) {
         void incomeDocumentUrl(f.path)
            .then((url) => !cancelled && setUrls((prev) => ({ ...prev, [f.path]: url })))
            .catch(() => undefined);
      }
      return () => {
         cancelled = true;
      };
   }, [files]);
   const shown = files.slice(0, 2);
   const extra = files.length - shown.length;
   return (
      <div className="flex gap-2">
         {shown.length ? null : <span className={`${TILE} grid place-items-center text-2xl`}>📄</span>}
         {shown.map((f, i) => {
            const url = urls[f.path];
            const image = (f.mime ?? '').startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(f.path);
            const more = i === shown.length - 1 && extra > 0;
            return (
               <button
                  key={f.path}
                  type="button"
                  onClick={() => void openIncomeFile(f.path).catch(() => undefined)}
                  title="Open full size"
                  className="relative block"
               >
                  {url && image ? (
                     <img src={url} alt={f.name ?? 'Proof'} loading="lazy" className={TILE} />
                  ) : (
                     <span className={`${TILE} grid place-items-center text-2xl`}>📄</span>
                  )}
                  {more ? (
                     <span className="absolute bottom-1 right-1 rounded-full bg-black px-1.5 py-0.5 text-[11px] font-black text-white">
                        +{extra}
                     </span>
                  ) : null}
               </button>
            );
         })}
      </div>
   );
}

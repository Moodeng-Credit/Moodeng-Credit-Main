import { useEffect, useState } from 'react';

import { type AdminIncomeDocument, incomeDocumentUrl } from '@/app/admin/adminSupabase';

// Up to two small pictures ("+N" on the second when there are more) of a send's files (10-minute links); a PDF or anything else shows a paper icon.

const TILE = 'h-24 w-20 rounded-xl border border-[#2a1453] bg-black/30 object-cover';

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
               <a key={f.path} href={url} target="_blank" rel="noreferrer" title="Open full size" className="relative block no-underline">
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
               </a>
            );
         })}
      </div>
   );
}

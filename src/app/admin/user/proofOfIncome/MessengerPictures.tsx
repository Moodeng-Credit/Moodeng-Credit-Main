import type { ReactNode } from 'react';

import { bkkShort, type MessengerFile, type SortedMessenger } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';

// What they sent the Page on Messenger (messenger_attachments, admin-messenger `messenger_files`), sorted: income
// pictures inside "Proof of income", everything else in its own closed section below. Nothing is dropped.

function Tile({ file, label, tag }: { file: MessengerFile; label: string; tag?: ReactNode }) {
   const picture = file.kind === 'image' && file.url && file.mime?.startsWith('image/');
   return (
      <a href={file.url ?? undefined} target="_blank" rel="noreferrer" className="group block min-w-0 no-underline">
         {picture ? (
            <img
               src={file.url ?? undefined}
               alt={label}
               loading="lazy"
               className="aspect-square w-full rounded-xl border border-[#2a1453] object-cover group-hover:border-[#f5c542]"
            />
         ) : (
            <span className="grid aspect-square w-full place-items-center rounded-xl border border-[#2a1453] bg-[#2a1453] text-3xl">
               {file.kind === 'video' ? '🎬' : '📄'}
            </span>
         )}
         <span className="mt-1.5 block text-xs font-black leading-tight text-white">{label}</span>
         <span className="block text-[11px] text-[#a89bb8]">{bkkShort(file.sent_at)}</span>
         {tag ? <span className="mt-1 block">{tag}</span> : null}
      </a>
   );
}

const GRID = 'mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-10';

function Fold({ summary, hint, children }: { summary: string; hint?: string; children: ReactNode }) {
   return (
      <details className="group/fold">
         <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 [&::-webkit-details-marker]:hidden">
            <span className="text-sm font-black text-white">
               <span className="mr-1 inline-block text-[#a89bb8] transition-transform group-open/fold:rotate-90">▸</span>
               {summary}
            </span>
            {hint ? <span className="text-xs text-[#a89bb8]">{hint}</span> : null}
         </summary>
         {children}
      </details>
   );
}

/** Inside "Proof of income": the income and work pictures, and whether each one was read as a document above. */
export function IncomePictures({ items }: { items: SortedMessenger['income'] }) {
   if (!items.length) return null;
   const read = items.filter((i) => i.readAbove).length;
   return (
      <div className="border-t border-[#2a1453] pt-4">
         <Fold
            summary={`Income pictures sent on Messenger (${items.length})`}
            hint={read === items.length ? 'all read above' : `${read} read above · ${items.length - read} not read as proof`}
         >
            <div className={GRID}>
               {items.map((i) => (
                  <Tile
                     key={i.file.id}
                     file={i.file}
                     label={i.label}
                     tag={
                        i.readAbove ? (
                           <span className="rounded-full bg-emerald-900/60 px-2 py-0.5 text-[10px] font-black text-emerald-200">
                              read above
                           </span>
                        ) : (
                           <span className="rounded-full bg-[#2a1453] px-2 py-0.5 text-[10px] font-black text-[#a89bb8]">
                              not read as proof
                           </span>
                        )
                     }
                  />
               ))}
            </div>
         </Fold>
      </div>
   );
}

/** Its own section under "Proof of income": app screenshots, repayment receipts, bills, IDs… Closed by default. */
export function OtherMessengerSection({ items, summary }: { items: SortedMessenger['other']; summary: string }) {
   if (!items.length) return null;
   return (
      <section className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5">
         <Fold summary={`Other things they sent on Messenger (${items.length})`} hint={summary}>
            <p className="mt-2 text-xs text-[#a89bb8]">Not income proof. Kept here so nothing is lost.</p>
            <div className={GRID}>
               {items.map((i) => (
                  <Tile key={i.file.id} file={i.file} label={i.label} />
               ))}
            </div>
         </Fold>
      </section>
   );
}

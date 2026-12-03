import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// Every photo and file they sent the Page on Messenger (messenger_attachments, saved since 2026-12-02 —
// _shared/messengerAttachmentArchive.ts). Only relevant ones are stored (IDs, proof, receipts, screenshots,
// documents); links last an hour. Nothing shows when there are none.

export interface MessengerFile {
   id: string;
   kind: 'image' | 'file' | 'video';
   path: string | null;
   mime: string | null;
   size: number | null;
   skipped: string | null;
   category: string | null;
   sent_at: string;
   url: string | null;
}

const SHOW_FIRST = 12;

const when = (iso: string) =>
   new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const CATEGORY: Record<string, string> = {
   id: 'ID',
   proof_of_income: 'Income proof',
   payment_proof: 'Payment',
   screenshot: 'Screenshot',
   document: 'Document',
   work_or_business: 'Work'
};

const fileLabel = (f: MessengerFile) =>
   f.kind === 'video' ? '🎬 Video (not saved)' : f.mime === 'application/pdf' ? '📄 PDF' : `📎 ${f.mime?.split('/')[1] ?? 'file'}`;

export function MessengerFilesRow({ userId }: { userId: string }) {
   const [files, setFiles] = useState<MessengerFile[] | null>(null);
   const [all, setAll] = useState(false);

   useEffect(() => {
      let live = true;
      setFiles(null);
      setAll(false);
      void getSupabaseBrowserClient()
         .functions.invoke('admin-messenger', { body: { action: 'messenger_files', userId } })
         .then(({ data }) => {
            if (live) setFiles(((data as { files?: MessengerFile[] } | null)?.files ?? []).filter((f) => f.url || f.kind === 'video'));
         })
         .catch(() => live && setFiles([]));
      return () => {
         live = false;
      };
   }, [userId]);

   if (!files?.length) return null;
   const shown = all ? files : files.slice(0, SHOW_FIRST);
   return (
      <section className="rounded-3xl border border-[#2a1453] bg-[#1c0a3a] p-5">
         <h2 className="mb-3 text-sm font-black uppercase tracking-wide text-[#a89bb8]">
            Sent on Messenger · {files.length} {files.length === 1 ? 'item' : 'items'}
         </h2>
         <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {shown.map((f) =>
               f.kind === 'image' && f.url && f.mime?.startsWith('image/') ? (
                  <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="group block">
                     <img src={f.url} alt="" loading="lazy" className="aspect-square w-full rounded-xl object-cover ring-1 ring-[#2a1453] group-hover:ring-[#f5c542]" />
                     <span className="mt-1 block text-[11px] text-[#a89bb8]">
                        {f.category && CATEGORY[f.category] ? `${CATEGORY[f.category]} · ` : ''}
                        {when(f.sent_at)}
                     </span>
                  </a>
               ) : (
                  <a
                     key={f.id}
                     href={f.url ?? undefined}
                     target="_blank"
                     rel="noreferrer"
                     className="flex aspect-square flex-col justify-between rounded-xl bg-[#2a1453] p-2 text-xs font-bold text-white hover:ring-1 hover:ring-[#f5c542]"
                  >
                     <span>{fileLabel(f)}</span>
                     <span className="text-[11px] font-normal text-[#a89bb8]">{when(f.sent_at)}</span>
                  </a>
               )
            )}
         </div>
         {files.length > SHOW_FIRST ? (
            <button type="button" onClick={() => setAll((v) => !v)} className="mt-3 text-sm font-bold text-[#f5c542]">
               {all ? 'Show fewer' : `Show all ${files.length}`}
            </button>
         ) : null}
      </section>
   );
}

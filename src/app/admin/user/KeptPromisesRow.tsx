import { incomeDocumentUrl } from '@/app/admin/adminSupabase';
import { Row } from '@/app/admin/user/pageParts';
import { keptPromisesWords } from '@/lib/keptPromises';

const openProof = async (path: string) => {
   const url = await incomeDocumentUrl(path);
   if (url) window.open(url, '_blank', 'noopener,noreferrer');
};

/** What they said on the "What you keep up" card. For information: it changes no score and no limit. */
export default function KeptPromisesRow({ saved }: { saved: unknown }) {
   const s = saved && typeof saved === 'object' ? (saved as { answers?: unknown; proof?: unknown }) : null;
   const words = keptPromisesWords(s?.answers);
   if (!words) return null;
   const proof = Array.isArray(s?.proof) ? s.proof.filter((p): p is string => typeof p === 'string') : [];
   return (
      <>
         <Row label="Pays every month">{words.pays}</Row>
         <Row label="Paluwagan">{words.pot}</Row>
         <Row label="Helps in a group">
            {words.group}
            {proof.map((path, i) => (
               <button className="ml-2 underline" key={path} onClick={() => void openProof(path).catch(() => undefined)} type="button">
                  photo {i + 1}
               </button>
            ))}
            {words.group !== 'No' ? (
               <span className="block text-xs font-normal text-[#a89bb8]">Look only at whether they take part. Never judge which group or faith it is.</span>
            ) : null}
         </Row>
      </>
   );
}

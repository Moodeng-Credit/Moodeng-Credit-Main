import { useEffect, useState } from 'react';

import { getWhatsAppPass } from '@/app/admin/adminSupabase';

const day = (iso: string) =>
   new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' });

/**
 * A borrower the team let send a request without a confirmed WhatsApp (users.whatsapp_waived_until): one amber
 * line with the note and the day the pass ends. Nothing for everyone else, and nothing once WhatsApp is confirmed.
 */
export default function WhatsAppPassNote({ userId }: { userId: string }) {
   const [pass, setPass] = useState<{ until: string | null; note: string | null; confirmed: boolean } | null>(null);
   useEffect(() => {
      let live = true;
      getWhatsAppPass(userId)
         .then((x) => live && setPass(x))
         .catch(() => live && setPass(null));
      return () => {
         live = false;
      };
   }, [userId]);
   if (!pass?.until || pass.confirmed) return null;
   const lapsed = Date.parse(pass.until) <= Date.now();
   return (
      <div
         className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"
         data-testid="whatsapp-pass-note"
      >
         <span className="font-black">⚠️ No WhatsApp yet.</span>{' '}
         {lapsed
            ? `They were let through without it until ${day(pass.until)}. Their next request asks for it.`
            : `They can send a request without it until ${day(pass.until)}. After that, the next request asks for it.`}
         {pass.note ? <span className="block text-amber-200/80">Note: {pass.note}</span> : null}
      </div>
   );
}

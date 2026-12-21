import { useEffect, useState } from 'react';

import { Link } from 'react-router-dom';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Other account: …" — accounts the same person made, tied by an identifier BOTH accounts proved (same Messenger,
// WhatsApp, sign-in phone or ID; admin_other_accounts, migration 20261201110000). Each account's page links the
// other. Device / home internet / wallet links stay in Linked accounts. Nothing shows when there are none.

export interface OtherAccountRow {
   user_id: string;
   username: string | null;
   name: string | null;
   via: string[];
   method: string | null;
   amount_usdc: number | null;
   status: string | null;
   bad: boolean;
   shown_at: string | null;
   not_me_at: string | null;
}

const SIGN_IN: Record<string, string> = {
   phone: 'phone sign-in',
   facebook: 'Facebook sign-in',
   google: 'Google sign-in',
   telegram: 'Telegram sign-in',
   tiktok: 'TikTok sign-in',
   line: 'LINE sign-in',
   email: 'email sign-in'
};

/** "@juan (same Messenger · phone sign-in · $15 waiting · card shown · said not me)". Pure. */
export function otherAccountSummary(r: OtherAccountRow): string {
   const bits = [
      ...r.via,
      r.method ? (SIGN_IN[r.method] ?? r.method) : null,
      r.amount_usdc && Number(r.amount_usdc) > 0 ? `$${Number(r.amount_usdc)} waiting` : null,
      r.bad ? (r.status === 'rejected' ? 'turned down' : 'blocked / ghosted') : null,
      r.shown_at ? 'card shown' : null,
      r.not_me_at ? 'said "not me"' : null
   ].filter(Boolean);
   const who = r.username ? `@${r.username}` : (r.name ?? r.user_id.slice(0, 8));
   return `${who} (${bits.join(' · ')})`;
}

export function OtherAccountsRow({ userId }: { userId: string }) {
   const [rows, setRows] = useState<OtherAccountRow[]>([]);
   useEffect(() => {
      let live = true;
      void getSupabaseBrowserClient()
         .rpc('admin_other_accounts' as never, { p_user_id: userId } as never)
         .then(({ data, error }: { data: unknown; error: unknown }) => {
            if (live && !error && Array.isArray(data)) setRows(data as OtherAccountRow[]);
         });
      return () => {
         live = false;
      };
   }, [userId]);
   if (!rows.length) return null;
   return (
      <section className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] px-5 py-4" data-testid="admin-other-accounts">
         {rows.map((r) => (
            <p key={r.user_id} className="text-sm text-[#e6dcf5]">
               <span className="font-semibold text-white">Other account: </span>
               <Link to={`/admin/user/${r.user_id}`} className="font-bold text-[#c9a7ff] underline underline-offset-4">
                  {otherAccountSummary(r)}
               </Link>
            </p>
         ))}
      </section>
   );
}

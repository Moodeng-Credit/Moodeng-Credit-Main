'use client';

import { useCallback, useEffect, useState } from 'react';

import { logAdminAction } from '@/app/admin/adminSupabase';
import PersonLink from '@/app/admin/trail/PersonLink';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Zoo gifts owed" (20270103070000_zoo_gift.sql): for every 5 on-time payments in a row the company gives to the zoo in the
// borrower's Moodeng's name. The team pays by hand, then marks it here; nothing is sent from this page.
export interface AdminZooGift {
   id: string;
   user_id: string;
   step: number;
   usd: number;
   moodeng_name: string | null;
   earned_at: string;
   status: 'owed' | 'sent';
   sent_at: string | null;
}

const rpc = async <T,>(fn: string, args?: Record<string, unknown>): Promise<T> => {
   const { data, error } = await getSupabaseBrowserClient().rpc(fn as never, args as never);
   if (error) throw new Error((error as { message: string }).message);
   return data as T;
};
export const listZooGifts = async (): Promise<AdminZooGift[]> => (await rpc<AdminZooGift[] | null>('admin_zoo_gifts')) ?? [];
export const markZooGiftSent = (id: string) => rpc<{ ok: boolean; already?: boolean }>('admin_zoo_gift_sent', { p_id: id });

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const day = (iso: string) =>
   new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });

function Row({ gift, busy, onSent }: { gift: AdminZooGift; busy: boolean; onSent?: () => void }) {
   return (
      <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#241044] px-4 py-3">
         <div className="min-w-0">
            <p className="text-base font-black text-white">
               ${gift.usd} {gift.moodeng_name ? `in ${gift.moodeng_name}'s name` : 'in their Moodeng’s name (no name given)'}
            </p>
            <p className="text-sm font-medium text-[#cfc6dd]">
               Gift {gift.step} · earned {day(gift.earned_at)}
               {gift.sent_at ? ` · sent ${day(gift.sent_at)}` : ''}
            </p>
            <PersonLink
               userId={gift.user_id}
               className="break-all font-mono text-sm text-[#cfc6dd] underline underline-offset-4 hover:decoration-2"
            >
               {gift.user_id}
            </PersonLink>
         </div>
         {onSent ? (
            <button
               type="button"
               onClick={onSent}
               disabled={busy}
               className="min-h-[44px] rounded-xl bg-emerald-400 px-4 py-2 text-sm font-black text-[#0c2b1c] disabled:opacity-60"
            >
               {busy ? 'Saving…' : 'Mark as sent'}
            </button>
         ) : null}
      </li>
   );
}

export default function ZooGiftsSection() {
   const [gifts, setGifts] = useState<AdminZooGift[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [busy, setBusy] = useState<string | null>(null);

   const load = useCallback(async () => {
      try {
         setGifts(await listZooGifts());
         setError(null);
      } catch (err) {
         setError(message(err));
      }
   }, []);
   useEffect(() => {
      void load();
   }, [load]);

   const markSent = async (gift: AdminZooGift) => {
      if (!window.confirm(`Mark this $${gift.usd} gift as sent? Only do this if you already paid the zoo.`)) return;
      setBusy(gift.id);
      try {
         const answer = await markZooGiftSent(gift.id);
         if (!answer.ok) throw new Error('This gift was not found. Load the page again.');
         if (!answer.already)
            await logAdminAction({
               action: 'zoo_gift_sent',
               target_table: 'zoo_gifts',
               target_id: gift.id,
               target_user_id: gift.user_id,
               metadata: { usd: gift.usd, step: gift.step }
            }).catch(() => undefined); // (the gift itself keeps who marked it)
         await load();
      } catch (err) {
         setError(message(err));
      } finally {
         setBusy(null);
      }
   };

   const owed = gifts?.filter((g) => g.status === 'owed') ?? [];
   const sent = gifts?.filter((g) => g.status === 'sent') ?? [];
   return (
      <article className="rounded-2xl border border-[#3a2560] bg-[#1c0a3a] p-5">
         <h4 className="text-xl font-black">Zoo gifts owed{owed.length ? ` (${owed.length})` : ''}</h4>
         {error ? (
            <p role="alert" className="mt-2 text-sm font-bold text-red-300">
               {error}
            </p>
         ) : null}
         {gifts === null ? (
            error ? null : (
               <p className="mt-2 text-base text-[#a89bb8]">Loading…</p>
            )
         ) : owed.length ? (
            <ul className="mt-3 space-y-2">
               {owed.map((g) => (
                  <Row key={g.id} gift={g} busy={busy === g.id} onSent={() => void markSent(g)} />
               ))}
            </ul>
         ) : (
            <p className="mt-2 text-base text-[#a89bb8]">No zoo gifts owed.</p>
         )}
         {sent.length ? (
            <details className="mt-3">
               <summary className="min-h-[44px] cursor-pointer py-2.5 text-base font-black text-[#cfc6dd]">Sent ({sent.length})</summary>
               <ul className="mt-2 space-y-2">
                  {sent.map((g) => (
                     <Row key={g.id} gift={g} busy={false} />
                  ))}
               </ul>
            </details>
         ) : null}
      </article>
   );
}

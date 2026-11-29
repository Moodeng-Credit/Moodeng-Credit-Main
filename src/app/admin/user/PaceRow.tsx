import { useEffect, useState } from 'react';

import { bkkDateTime } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The pace engine on /admin/user/:id (spec 6f): is it on for them, their pace level, the stored limit vs
// what they can use right now, the last 5 quests and the last 5 game lucky tries. Read only, team only.
// public.admin_pace / public.admin_game_lucky_tries. Either missing (not deployed) = a quiet note.

export type AdminPace = {
   mode?: 'off' | 'test' | 'all' | string;
   applies?: boolean;
   level?: number;
   stored_limit?: number | null;
   paced_limit?: number | null;
   quest?: { id?: string; available?: boolean; opens_at?: string | null } | null;
   last_quest?: string | null;
   last_quest_at?: string | null;
   first_level2_at?: string | null;
   quests_done?: Array<{ quest: string; level: number; bump: number; limit_from: number; limit_to: number; note?: string | null; created_at: string }>;
};

export type LuckyTryRow = { won: boolean; applied_usd?: number | null; banked?: boolean; engagement_days?: number; created_at: string; note?: string | null };

const usd = (n: number | null | undefined) => (n == null || !Number.isFinite(Number(n)) ? '—' : `$${Number(n)}`);

/** "on (test list) · applies · level 2 · stored $35 → usable $26 · offer quiz (opens …)". */
export const paceSummary = (p: AdminPace): string => {
   const mode = p.mode === 'all' ? 'on for all' : p.mode === 'test' ? 'test list only' : 'switched off';
   const parts = [mode, p.applies ? 'applies to them' : 'does not apply to them', `level ${p.level ?? 0}`];
   const stored = p.stored_limit == null ? null : Number(p.stored_limit);
   const usable = p.paced_limit == null ? null : Number(p.paced_limit);
   parts.push(usable != null && stored != null && usable < stored ? `stored ${usd(stored)} → usable ${usd(usable)}` : `limit ${usd(stored)} (not paced)`);
   if (p.quest?.id) {
      parts.push(p.quest.available ? `quest ${p.quest.id} open` : `quest ${p.quest.id} opens ${p.quest.opens_at ? bkkDateTime(p.quest.opens_at) : 'later'}`);
   }
   if (p.first_level2_at) parts.push(`first level 2 ${bkkDateTime(p.first_level2_at)}`);
   return parts.join(' · ');
};

export const questsText = (rows: AdminPace['quests_done']): string =>
   !rows || rows.length === 0
      ? 'none yet'
      : rows
           .slice(0, 5)
           .map((q) => `${q.quest} +${usd(q.bump)} (${usd(q.limit_from)}→${usd(q.limit_to)}${q.note ? `, ${q.note}` : ''}) ${bkkDateTime(q.created_at)}`)
           .join(' · ');

export const luckyText = (rows: LuckyTryRow[] | null | undefined): string =>
   !rows || rows.length === 0
      ? 'none yet'
      : rows
           .slice(0, 5)
           .map((t) => `${t.won ? `won${t.banked ? ' (banked)' : ` +${usd(t.applied_usd ?? 0)}`}` : 'no win'} ${bkkDateTime(t.created_at)}`)
           .join(' · ');

const isMissing = (error: { code?: string; message?: string }) =>
   error.code === '42883' || error.code === 'PGRST202' || /could not find the function|does not exist/i.test(error.message ?? '');

function Line({ label, children }: { label: string; children: string }) {
   return (
      <div className="flex gap-3 py-0.5">
         <span className="w-36 shrink-0 text-[#a89bb8]">{label}</span>
         <span className="min-w-0 flex-1 break-words text-white">{children}</span>
      </div>
   );
}

export default function PaceRow({ userId }: { userId: string }) {
   const [pace, setPace] = useState<AdminPace | null>(null);
   const [lucky, setLucky] = useState<LuckyTryRow[] | null>(null);
   const [note, setNote] = useState<string | null>(null);

   useEffect(() => {
      let gone = false;
      const client = getSupabaseBrowserClient();
      void (async () => {
         const { data, error } = await client.rpc('admin_pace' as never, { p_user: userId } as never);
         if (gone) return;
         if (error) setNote(isMissing(error) ? 'not deployed yet' : `⚠️ ${error.message}`);
         else setPace((data ?? {}) as AdminPace);
      })();
      void (async () => {
         const { data, error } = await client.rpc('admin_game_lucky_tries' as never, { p_user: userId } as never);
         if (!gone) setLucky(error ? [] : ((data ?? []) as LuckyTryRow[]));
      })();
      return () => {
         gone = true;
      };
   }, [userId]);

   return (
      <div className="border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <div className="flex gap-3">
            <span className="w-36 shrink-0 text-[#a89bb8]">Pace</span>
            <span className="min-w-0 flex-1 break-words font-bold text-white">{pace ? paceSummary(pace) : (note ?? '…')}</span>
         </div>
         {pace ? (
            <div className="mt-1 text-xs">
               <Line label="Quests (last 5)">{questsText(pace.quests_done)}</Line>
               <Line label="Lucky tries (last 5)">{lucky ? luckyText(lucky) : '…'}</Line>
            </div>
         ) : null}
      </div>
   );
}

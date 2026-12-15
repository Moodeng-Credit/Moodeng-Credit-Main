import { useEffect, useState } from 'react';

import { bkkDateTime } from '@/app/admin/user/userDossierModel';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The pace engine on /admin/user/:id (spec 6f): are they held back for repaying early and at how much, the quest
// that lifts it, the last 5 quests and the last 5 game lucky tries. Read only, team only.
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

/**
 * "Held at $19 (limit $20) because they repaid early 2 or more times in 30 days · quest: quiz, open now" / "Not held
 * back". admin_pace sends the level, not how many repayments were early: level 2 and 3 mean at least that many
 * (app_private.pace_rules never lets them start lower). The exact count is on the "Can borrow now" card.
 */
export const paceSummary = (p: AdminPace): string => {
   const stored = p.stored_limit == null ? null : Number(p.stored_limit);
   const usable = p.paced_limit == null ? null : Number(p.paced_limit);
   if (usable == null || stored == null || usable >= stored) {
      if (p.mode === 'off') return 'Not held back (this rule is switched off)';
      return p.applies === false ? 'Not held back (this rule does not cover them)' : 'Not held back';
   }
   const level = p.level ?? 0;
   const times = level >= 2 ? `${level} or more times in 30 days` : 'in the last 30 days';
   const held = `Held at ${usd(usable)} (limit ${usd(stored)}) because they repaid early ${times}`;
   if (!p.quest?.id) return held;
   const opens = p.quest.available ? 'open now' : `opens ${p.quest.opens_at ? bkkDateTime(p.quest.opens_at) : 'later'}`;
   return `${held} · quest: ${p.quest.id}, ${opens}`;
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

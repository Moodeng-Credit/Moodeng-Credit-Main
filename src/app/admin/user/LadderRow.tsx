import { useCallback, useEffect, useState } from 'react';

import { LADDER5_FROM, LADDER_GROUPS, type LadderGroupId } from '@/config/creditTiers';
import { ladderKind } from '@/lib/ladderWording';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// A borrower's credit ladder on /admin/user/:id (2026-11-27; five groups since 2026-11-29): which group and
// ceiling they're on, why, and a way for the team to set their own number (or clear it).
// public.admin_limit_ceiling / admin_set_limit_ceiling. Team only: borrowers never see groups or pesos.

export type Ladder = {
   ceiling: number;
   source: 'team' | 'income_proof' | 'sign_up' | 'ai_evidence';
   /** The ladder group (g1..g5). Null for members who joined before 2026-09-01: they keep the old rules. */
   group?: LadderGroupId | null;
   start?: number | null;
   /** The rule for a loan funded before the switch: 'spin' = the first spin ladder. */
   old_rule?: 'spin' | 'step' | null;
   /** The ceiling is above the group's top because they had a loan before the switch (nobody's top goes down). */
   grandfathered?: boolean;
   group_top?: number | null;
   monthly_php?: number | null;
   proof_until?: string | null;
   answered?: boolean;
   evidence?: 'pre_screening' | 'document' | null;
   base_ceiling?: number | null;
   /** An AI-read payslip shows income for a higher group than the AI may give: a person can confirm it. */
   review_for?: LadderGroupId | null;
   team_ceiling?: number | null;
   team_group?: LadderGroupId | null;
   team_note?: string | null;
   team_set_at?: string | null;
};

const SOURCE: Record<Ladder['source'], string> = {
   team: 'set by the team',
   income_proof: 'from approved income proof',
   sign_up: 'from their sign-up answer',
   ai_evidence: 'from an AI-read payslip, not yet confirmed'
};

const EVIDENCE: Record<NonNullable<Ladder['evidence']>, string> = {
   pre_screening: 'pre-screening payslip',
   document: 'uploaded payslip'
};

const BAND: Record<LadderGroupId, string> = {
   g1: 'under ₱10k',
   g2: '₱10k–15k',
   g3: '₱15k–20k',
   g4: '₱20k–25k',
   g5: '₱25k+'
};

/** A group in plain words, read from the one ladder table: "under ₱10k: starts $10, +$2 a month, top $25". */
export const groupText = (id: LadderGroupId): string => {
   const group = LADDER_GROUPS[id];
   const growth = group.mode === 'budget' ? `+$${group.budget} a month, pay any time` : '+$10 a loan, pay in the 2nd half';
   return `${BAND[id]}: starts $${group.start}, ${growth}, top $${group.top}`;
};

export const ladderText = (l: Ladder, joinedAt?: string | null, now: number = Date.now()): string => {
   // Legacy = joined before 2026-09-01 (isLegacyJoiner, the same cut-off the step function uses). The October
   // "Track A" date no longer picks anything: September joiners step by plain +$10 like everyone on the ladder.
   const legacy = ladderKind(joinedAt) === 'legacy';
   const group = l.group && LADDER_GROUPS[l.group] ? l.group : null;
   // Members from before 2026-09-01 have no group: the old rules, exactly as before.
   const rule = group
      ? `ladder · ${groupText(group)}`
      : `legacy (joined before Sept 2026): old ladder steps, pay in the 2nd half, top $${l.ceiling}`;
   const parts = [rule];
   if (group && l.ceiling !== LADDER_GROUPS[group].top) {
      parts.push(
         l.grandfathered ? `keeps top $${l.ceiling} (had a loan before the change; nobody's top goes down)` : `top $${l.ceiling} for them`
      );
   }
   // A legacy joiner the team put in a group still steps on the old ladder (creditTiers getIncomeNextLimit).
   if (group && legacy && LADDER_GROUPS[group].mode === 'step') parts.push('legacy joiner: old ladder steps ($15, $20, $40, $60 …)');
   // Until the switch, and for loans funded before it, the earlier rule still applies to those loans.
   if (group && l.old_rule && now < LADDER5_FROM + 45 * 86_400_000) {
      parts.push(
         `loans funded before Dec 8: ${l.old_rule === 'spin' ? 'first spin ladder (+$2–5, pay any time)' : '+$10 steps, 2nd half'}`
      );
   }
   const extra =
      (l.source === 'income_proof' || l.source === 'ai_evidence') && l.monthly_php
         ? ` · shows ₱${Math.round(l.monthly_php).toLocaleString('en-US')}/month${l.proof_until ? `, counts until ${l.proof_until}` : ''}${
              l.source === 'ai_evidence' && l.evidence ? ` · ${EVIDENCE[l.evidence] ?? l.evidence}` : ''
           }${
              l.source === 'ai_evidence' && l.review_for && LADDER_GROUPS[l.review_for]
                 ? ` · Shows enough for a higher group (${groupText(l.review_for)}): a person can confirm it with approved proof or a team number.`
                 : ''
           }`
         : l.source === 'sign_up' && l.answered === false
           ? ' · never answered income (default)'
           : l.source === 'team' && l.team_note
             ? ` · "${l.team_note}"`
             : '';
   return `${parts.join(' · ')} (${(SOURCE as Record<string, string | undefined>)[l.source] ?? l.source})${extra}`;
};

const GROUP_IDS: LadderGroupId[] = ['g1', 'g2', 'g3', 'g4', 'g5'];

export default function LadderRow({ userId, joinedAt }: { userId: string; joinedAt?: string | null }) {
   const [ladder, setLadder] = useState<Ladder | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [value, setValue] = useState('');
   const [group, setGroup] = useState<LadderGroupId | ''>('');
   const [note, setNote] = useState('');
   const [isSaving, setIsSaving] = useState(false);

   const load = useCallback(async () => {
      const { data, error: rpcError } = await getSupabaseBrowserClient().rpc('admin_limit_ceiling' as never, { p_user: userId } as never);
      if (rpcError) setError(rpcError.message);
      else setLadder(data as Ladder);
   }, [userId]);

   useEffect(() => {
      void load();
   }, [load]);

   const save = async (ceiling: number | null) => {
      setIsSaving(true);
      setError(null);
      const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
         'admin_set_limit_ceiling' as never,
         { p_user: userId, p_ceiling: ceiling, p_note: note || null, p_group: ceiling === null ? null : group || null } as never
      );
      setIsSaving(false);
      if (rpcError) {
         setError(rpcError.message);
         return;
      }
      setLadder(data as Ladder);
      setValue('');
      setGroup('');
      setNote('');
   };

   return (
      <div className="border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <div className="flex gap-3">
            <span className="w-36 shrink-0 text-[#a89bb8]">Ladder</span>
            <span className="min-w-0 flex-1 break-words font-bold text-white">
               {ladder ? ladderText(ladder, joinedAt) : error ? `⚠️ ${error}` : '…'}
            </span>
         </div>
         <div className="mt-2 flex flex-wrap items-center gap-2 pl-[9.75rem]">
            <input
               type="number"
               min={10}
               max={80}
               step={1}
               value={value}
               onChange={(event) => setValue(event.target.value)}
               placeholder="Top $ (10–80)"
               className="w-32 rounded-lg border border-[#2a1453] bg-[#14062b] px-2 py-1 text-white"
            />
            {/* The group decides HOW the limit grows; left on "by the number", the server picks the lowest group that holds the top. */}
            <select
               value={group}
               onChange={(event) => setGroup(event.target.value as LadderGroupId | '')}
               aria-label="Group"
               className="max-w-full rounded-lg border border-[#2a1453] bg-[#14062b] px-2 py-1 text-white"
            >
               <option value="">Group: by the number</option>
               {GROUP_IDS.map((id) => (
                  <option key={id} value={id}>
                     {groupText(id)}
                  </option>
               ))}
            </select>
            <input
               value={note}
               onChange={(event) => setNote(event.target.value)}
               placeholder="Why (optional)"
               className="min-w-0 flex-1 rounded-lg border border-[#2a1453] bg-[#14062b] px-2 py-1 text-white"
            />
            <button
               type="button"
               disabled={isSaving || !value}
               onClick={() => void save(Number(value))}
               className="rounded-lg bg-[#6b55f7] px-3 py-1 font-bold text-white disabled:opacity-50"
            >
               Set top
            </button>
            {ladder?.team_ceiling != null ? (
               <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void save(null)}
                  className="rounded-lg bg-[#34234f] px-3 py-1 font-bold text-[#d9c9f5]"
               >
                  Clear (use their income)
               </button>
            ) : null}
         </div>
         {error && ladder ? <p className="mt-1 pl-[9.75rem] text-xs text-red-300">⚠️ {error}</p> : null}
      </div>
   );
}

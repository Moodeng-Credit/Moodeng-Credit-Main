import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { LADDER5_FROM, LADDER_GROUPS, type LadderGroupId } from '@/app/admin/ladderTiers';
import { ladderKind } from '@/lib/ladderWording';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// A borrower's credit ladder on /admin/user/:id (2026-11-27; the five tiers since 2026-11-30): which tier and
// ceiling they're on, why, where their month and their sure path stand, what is waiting to be claimed, and a
// way for the team to set their own number (or clear it) and to record a tier 1 pass.
// public.admin_limit_ceiling / admin_set_limit_ceiling / admin_set_tier1_pass. Team only: borrowers never
// see a tier, a tier name or pesos.

export type LadderClaim = {
   amount: number;
   /** 'step' | 'spin' | 'game' | 'sure' | 'bank' | 'repay' | 'streak'. */
   source: string;
   earned_at: string;
   claimed_at?: string | null;
   hours_to_claim?: number | null;
};

export type Ladder = {
   ceiling: number;
   source: 'team' | 'income_proof' | 'sign_up' | 'ai_evidence';
   /** The tier's id (g1..g5 = tier 1..5). Null for members who joined before 2026-09-01 and Indonesia: they keep the old rules. */
   group?: LadderGroupId | null;
   /** 1 to 5 and the admin-only name, as the database says them. */
   tier?: number | null;
   name?: string | null;
   start?: number | null;
   /** The rule for a loan funded before the switch: 'spin' = the first spin ladder. */
   old_rule?: 'spin' | 'step' | null;
   /** The ceiling is above the tier's cap because they had a loan before the switch (nobody's limit is cut). */
   grandfathered?: boolean;
   group_top?: number | null;
   /** Tier 1: no growth; the ceiling is the limit they have. */
   frozen?: boolean;
   /** A person confirmed this tier 1 borrower: treated as tier 2. */
   tier1_pass?: boolean;
   /** 'budget' = treated with tier 2's step, spin and month for now (spec 6j), whatever their tier. */
   rule_override?: string | null;
   monthly_php?: number | null;
   proof_until?: string | null;
   answered?: boolean;
   evidence?: string | null;
   base_ceiling?: number | null;
   /** An AI-read payslip shows income for a higher tier than the AI may give: a person can confirm it. */
   review_for?: LadderGroupId | null;
   team_ceiling?: number | null;
   team_group?: LadderGroupId | null;
   team_note?: string | null;
   team_set_at?: string | null;
   /** The rolling 30 days (waiting spins counted). Null cap = no tier growth (tier 1, legacy, Indonesia). */
   month_cap?: number | null;
   month_used?: number | null;
   month_left?: number | null;
   /** On-time repayments and the every-3rd extra. (The old notches / notches_for are ignored since 2026-12-06.) */
   repaid_count?: number | null;
   repay_every?: number | null;
   /** Saved +$1 raises waiting for room. */
   banked?: number | null;
   has_proof?: boolean;
   claims_on?: boolean;
   claims_waiting?: number | null;
   claims?: LadderClaim[] | null;
   tier1_pass_row?: { source?: string | null; note?: string | null; passed_at?: string | null; passed_by?: string | null } | null;
};

const SOURCE: Record<Ladder['source'], string> = {
   team: 'set by the team',
   income_proof: 'from approved income proof',
   sign_up: 'from their sign-up answer',
   ai_evidence: 'from AI-read income proof, not yet confirmed'
};

const EVIDENCE: Record<string, string> = {
   pre_screening: 'pre-screening payslip',
   document: 'uploaded payslip',
   intake: 'income questions',
   coe: 'pre-screening COE / salary notice (pay counted at 85% unless net)'
};

/** PROVEN monthly income, with the edges as the owner wrote them (upper edges inclusive). */
const BAND: Record<LadderGroupId, string> = {
   g1: 'under ₱10,000',
   g2: '₱10,000 to ₱14,000',
   g3: 'over ₱14,000 to ₱20,000',
   g4: 'over ₱20,000 to ₱25,000',
   g5: 'over ₱25,000'
};

const usd = (value: number | null | undefined): string => {
   const amount = Number(value);
   if (value == null || !Number.isFinite(amount)) return '$?';
   return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
};

/**
 * "Tier 3 · CORE". The database's own number and name when it sent them. The income tier called PRIME reads
 * "Tier 5 · PRIME (income)": Moodeng's Pandesal look is also called Prime (and keeps that name), and the
 * team must be able to tell the two apart at a glance.
 */
export const tierLabel = (id: LadderGroupId, said?: { tier?: number | null; name?: string | null } | null): string => {
   const group = LADDER_GROUPS[id];
   const tier = Number.isFinite(Number(said?.tier)) && said?.tier != null ? Number(said.tier) : group.tier;
   const name = typeof said?.name === 'string' && said.name ? said.name : group.name;
   return `Tier ${tier} · ${name}${name.trim().toUpperCase() === 'PRIME' ? ' (income)' : ''}`;
};

/**
 * A tier in plain words, read from the one tier table:
 * "Tier 2 · STARTER (₱10,000 to ₱14,000): starts $10, cap $25, at most +$3 in 30 days, step up to +$2, spin up to +$2".
 * Tier 1 has no numbers at all (never "$null").
 */
export const tierText = (id: LadderGroupId, said?: { tier?: number | null; name?: string | null } | null): string => {
   const group = LADDER_GROUPS[id];
   const label = `${tierLabel(id, said)} (${BAND[id]})`;
   if (group.mode !== 'budget' || group.start == null || group.top == null || group.budget == null || group.step == null) {
      return `${label}: no loans, no growth, keeps the limit they have`;
   }
   const step = group.step > 1 ? `step up to +$${group.step}` : `step +$${group.step}`;
   const spin = group.earlyMax != null ? `, spin up to +$${group.earlyMax}` : '';
   return `${label}: starts $${group.start}, cap $${group.top}, at most +$${group.budget} in 30 days, ${step}${spin}`;
};

/** The picker's short option: "Tier 2 · STARTER (cap $25)". The values stay 'g1'..'g5'. */
export const tierOption = (id: LadderGroupId): string => {
   const group = LADDER_GROUPS[id];
   return group.top == null ? `${tierLabel(id)} (no growth)` : `${tierLabel(id)} (cap $${group.top})`;
};

export const ladderText = (l: Ladder, joinedAt?: string | null, now: number = Date.now()): string => {
   // Legacy = joined before 2026-09-01 (isLegacyJoiner, the same cut-off the step function uses). The database
   // gives them (and Indonesia) no tier at all, whatever the team's row says.
   const legacy = ladderKind(joinedAt) === 'legacy';
   const group = l.group && LADDER_GROUPS[l.group] ? l.group : null;
   const rule = group
      ? tierText(group, l)
      : legacy
        ? `legacy (joined before Sept 2026): old ladder steps, pay in the 2nd half, top ${usd(l.ceiling)}`
        : `no tier (the tiers do not apply: old rules, +$10 steps in the 2nd half), top ${usd(l.ceiling)}`;
   const parts = [rule];
   if (group) {
      const top = LADDER_GROUPS[group].top;
      if (l.frozen || top == null) {
         parts.push(
            l.source === 'team'
               ? `frozen: no growth; the team's top ${usd(l.ceiling)} changes nothing while they are in tier 1`
               : `frozen at ${usd(l.ceiling)} (the limit they have)`
         );
      } else if (l.ceiling !== top) {
         parts.push(
            l.grandfathered
               ? `keeps ${usd(l.ceiling)} and stops growing (had a loan before the change; nobody's limit is cut)`
               : `top ${usd(l.ceiling)} for them`
         );
      }
      if (l.tier1_pass) parts.push('tier 1 pass: proven income is under ₱10,000, a person confirmed them');
      if (l.rule_override === 'budget') parts.push("paced: tier 2's step, spin and month for now, never more than their own");
   }
   // Until the switch, and for loans funded before it, the earlier rule still applies to those loans.
   if (group && l.old_rule && now < LADDER5_FROM + 45 * 86_400_000) {
      parts.push(
         `loans funded before Dec 8: ${l.old_rule === 'spin' ? 'first spin ladder (+$2–5, pay any time)' : '+$10 steps, 2nd half'}`
      );
   }
   const extra =
      (l.source === 'income_proof' || l.source === 'ai_evidence') && l.monthly_php
         ? ` · counted as ₱${Math.round(l.monthly_php).toLocaleString('en-US')}/month${l.proof_until ? `, counts until ${l.proof_until}` : ''}${
              l.source === 'ai_evidence' && l.evidence ? ` · ${EVIDENCE[l.evidence] ?? l.evidence}` : ''
           }${
              l.source === 'ai_evidence' && l.review_for && LADDER_GROUPS[l.review_for]
                 ? ` · Shows enough for a higher tier (${tierText(l.review_for)}): a person can confirm it with approved proof or a team number.`
                 : ''
           }`
         : l.source === 'sign_up' && l.answered === false
           ? ' · never answered income (default)'
           : l.source === 'team' && l.team_note
             ? ` · "${l.team_note}"`
             : '';
   return `${parts.join(' · ')} (${(SOURCE as Record<string, string | undefined>)[l.source] ?? l.source})${extra}`;
};

const count = (value: number | null | undefined): number => (Number.isFinite(Number(value)) && value != null ? Number(value) : 0);

/** "This month (rolling 30 days): $2 of $3 used, $1 left". Null when no monthly cap applies to them. */
export const monthText = (l: Ladder): string | null => {
   if (l.month_cap == null || !Number.isFinite(Number(l.month_cap))) return null;
   const cap = Number(l.month_cap);
   const used = count(l.month_used);
   const left = l.month_left != null && Number.isFinite(Number(l.month_left)) ? Number(l.month_left) : Math.max(cap - used, 0);
   return `${usd(used)} of ${usd(cap)} used, ${usd(left)} left${used > cap ? ' (over: no more this month)' : ''}`;
};

/**
 * "on-time repayments 4, counted since Dec 8 (…) · 1 banked +$1". Null when they are not on the tier rules. The count
 * is not every repayment: only loans funded from LADDER5_FROM, for the full limit and held 7 days or more
 * (app_private.sure_repaid_at).
 */
export const sureText = (l: Ladder): string | null => {
   if (l.month_cap == null && !count(l.repaid_count) && !count(l.banked)) return null;
   const every = count(l.repay_every) || 3;
   const parts = [`on-time repayments ${count(l.repaid_count)}, counted since Dec 8 (full limit, held 7+ days; a sure +$1 every ${every})`];
   const banked = count(l.banked);
   parts.push(banked > 0 ? `${banked} banked +$1${banked === 1 ? '' : 's'} waiting for room` : 'nothing banked');
   return parts.join(' · ');
};

const CLAIM_SOURCE: Record<string, string> = {
   step: 'held loan, on time',
   spin: 'spin',
   game: 'lucky try',
   // Old rows only: the sure path is gone (2026-12-06).
   sure: 'sure path',
   bank: 'banked +$1 landed',
   repay: '+$1 for repaying',
   streak: 'every-3 extra'
};

/** Times are shown in Bangkok. '' when the time can't be read. */
const bangkok = (iso: string | null | undefined): string => {
   const at = iso ? Date.parse(iso) : Number.NaN;
   if (!Number.isFinite(at)) return '';
   return new Date(at).toLocaleString('en-GB', {
      timeZone: 'Asia/Bangkok',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
   });
};

/** "+$1 · spin · earned 20 Dec, 14:05 · claimed after 3.5 h" / "… · waiting to be claimed". */
export const claimText = (claim: LadderClaim): string => {
   const earned = bangkok(claim.earned_at);
   const hours = claim.hours_to_claim != null && Number.isFinite(Number(claim.hours_to_claim)) ? Number(claim.hours_to_claim) : null;
   const state = claim.claimed_at ? `claimed${hours !== null ? ` after ${hours} h` : ''}` : 'waiting to be claimed';
   return `+${usd(claim.amount)} · ${CLAIM_SOURCE[claim.source] ?? claim.source}${earned ? ` · earned ${earned}` : ''} · ${state}`;
};

/** "Claims on · $2 waiting · 3 claimed" (the switch, what waits, how many were claimed). */
export const claimsText = (l: Ladder): string => {
   const claims = Array.isArray(l.claims) ? l.claims : [];
   const claimed = claims.filter((claim) => claim.claimed_at).length;
   const waiting = count(l.claims_waiting);
   const on = l.claims_on === false ? 'Claims OFF (raises land at once)' : 'Claims on (a raise waits for their tap)';
   return `${on} · ${waiting > 0 ? `${usd(waiting)} waiting` : 'nothing waiting'}${claims.length ? ` · ${claimed} of the last ${claims.length} claimed` : ''}`;
};

/** "Recorded 1 Dec, 10:00 (admin): "call notes"". Null when there is no pass. */
export const passText = (l: Ladder): string | null => {
   const row = l.tier1_pass_row;
   if (!row) return null;
   const at = bangkok(row.passed_at);
   return `Recorded${at ? ` ${at}` : ''}${row.source ? ` (${row.source})` : ''}${row.note ? `: "${row.note}"` : ''}${
      l.tier1_pass ? '' : ' · not in use right now (their tier is not 1, or the team named a tier)'
   }`;
};

const GROUP_IDS: LadderGroupId[] = ['g1', 'g2', 'g3', 'g4', 'g5'];

const Detail = ({ label, children }: { label: string; children: ReactNode }) => (
   <div className="mt-1 flex gap-3 text-xs">
      <span className="w-36 shrink-0 text-[#a89bb8]">{label}</span>
      <span className="min-w-0 flex-1 break-words text-[#cfc6dd]">{children}</span>
   </div>
);

export default function LadderRow({ userId, joinedAt }: { userId: string; joinedAt?: string | null }) {
   const [ladder, setLadder] = useState<Ladder | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [value, setValue] = useState('');
   const [group, setGroup] = useState<LadderGroupId | ''>('');
   const [note, setNote] = useState('');
   const [passNote, setPassNote] = useState('');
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

   // Tier 1 pass: a person looked at a borrower whose proven income is under ₱10,000 and confirms them (then
   // treated as tier 2), or takes that back. The database requires a note saying what was checked, both ways.
   const setPass = async (pass: boolean) => {
      if (!passNote.trim()) return;
      setIsSaving(true);
      setError(null);
      const { data, error: rpcError } = await getSupabaseBrowserClient().rpc(
         'admin_set_tier1_pass' as never,
         { p_user: userId, p_pass: pass, p_note: passNote.trim() } as never
      );
      setIsSaving(false);
      if (rpcError) {
         setError(rpcError.message);
         return;
      }
      setLadder(data as Ladder);
      setPassNote('');
   };

   const month = ladder ? monthText(ladder) : null;
   const sure = ladder ? sureText(ladder) : null;
   const pass = ladder ? passText(ladder) : null;
   const claims = ladder && Array.isArray(ladder.claims) ? ladder.claims : [];
   const canPass = Boolean(ladder) && (ladder?.group === 'g1' || Boolean(ladder?.tier1_pass) || Boolean(ladder?.tier1_pass_row));

   return (
      <div className="border-b border-[#2a1453] py-2 text-sm last:border-b-0">
         <div className="flex gap-3">
            <span className="w-36 shrink-0 text-[#a89bb8]">Ladder</span>
            <span className="min-w-0 flex-1 break-words font-bold text-white">
               {ladder ? ladderText(ladder, joinedAt) : error ? `${error}` : '…'}
            </span>
         </div>
         {ladder ? (
            <div data-testid="ladder-details">
               {month ? <Detail label="Last 30 days">{month}</Detail> : null}
               {sure ? <Detail label="Sure path">{sure}</Detail> : null}
               {/* Not "nothing was sent": the papers they sent have their own rows on this page. */}
               <Detail label="Proof for the limit">
                  {ladder.has_proof
                     ? 'yes (approved document or AI-read evidence, not expired)'
                     : 'none counted yet (a paper counts once it is approved, or the AI reads it as clean)'}
               </Detail>
               {ladder.group ? (
                  <Detail label="Claims">
                     {claimsText(ladder)}
                     {claims.length ? (
                        <ul className="mt-1 list-none space-y-0.5">
                           {claims.map((claim, index) => (
                              <li
                                 key={`${claim.earned_at}-${index}`}
                                 className={claim.claimed_at ? 'text-[#a89bb8]' : 'font-bold text-white'}
                              >
                                 {claimText(claim)}
                              </li>
                           ))}
                        </ul>
                     ) : null}
                  </Detail>
               ) : null}
               {canPass ? (
                  <Detail label="Tier 1 pass">
                     {pass ?? 'none: proven income under ₱10,000 means no growth until a person confirms them'}
                     <span className="mt-1 flex flex-wrap items-center gap-2">
                        <input
                           value={passNote}
                           onChange={(event) => setPassNote(event.target.value)}
                           placeholder="What was checked (required)"
                           aria-label="Tier 1 pass note"
                           className="min-w-0 flex-1 rounded-lg border border-[#2a1453] bg-[#14062b] px-2 py-1 text-white"
                        />
                        {ladder.tier1_pass_row ? (
                           <button
                              type="button"
                              disabled={isSaving || !passNote.trim()}
                              onClick={() => void setPass(false)}
                              className="rounded-lg bg-[#34234f] px-3 py-1 font-bold text-[#cfc6dd] disabled:opacity-50"
                           >
                              Take back
                           </button>
                        ) : (
                           <button
                              type="button"
                              disabled={isSaving || !passNote.trim()}
                              onClick={() => void setPass(true)}
                              className="rounded-lg bg-[#6b55f7] px-3 py-1 font-bold text-white disabled:opacity-50"
                           >
                              Record pass (treat as tier 2)
                           </button>
                        )}
                     </span>
                  </Detail>
               ) : null}
            </div>
         ) : null}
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
            {/* The tier decides HOW the limit grows; left on "by the number", the server picks the lowest tier whose cap holds the top. */}
            <select
               value={group}
               onChange={(event) => setGroup(event.target.value as LadderGroupId | '')}
               aria-label="Tier"
               className="max-w-full rounded-lg border border-[#2a1453] bg-[#14062b] px-2 py-1 text-white"
            >
               <option value="">Tier: by the number</option>
               {GROUP_IDS.map((id) => (
                  <option key={id} value={id}>
                     {tierOption(id)}
                  </option>
               ))}
            </select>
            <input
               value={note}
               onChange={(event) => setNote(event.target.value)}
               placeholder="Why (optional)"
               className="min-w-0 flex-1 basis-40 rounded-lg border border-[#2a1453] bg-[#14062b] px-2 py-1 text-white"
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
                  className="rounded-lg bg-[#34234f] px-3 py-1 font-bold text-[#cfc6dd]"
               >
                  Clear (use their income)
               </button>
            ) : null}
         </div>
         {error && ladder ? <p className="mt-1 pl-[9.75rem] text-xs text-red-300">{error}</p> : null}
      </div>
   );
}

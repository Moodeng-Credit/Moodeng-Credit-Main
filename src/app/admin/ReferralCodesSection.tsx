'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { createAffiliateInviteLink, parsePayPerFriend } from '@/lib/affiliateInvite';

import {
   type AdminReferralClaim,
   type AdminReferralCode,
   type AdminReferralPayout,
   createReferralCode,
   decideReferralClaim,
   deleteReferralCode,
   listReferralClaims,
   listReferralCodes,
   listReferralPayouts,
   logAdminAction,
   setReferralCodeActive,
   setReferralCodeOwner,
   setReferralPayoutStatus,
   updateReferralCode
} from './adminSupabase';
import UserPicker from './UserPicker';

type CodeFilter = 'active' | 'inactive' | 'all';

// A code can be nominally active but no longer redeemable (expired / maxed out).
type CodeStatus = 'active' | 'inactive' | 'expired' | 'maxed out';

function codeStatus(c: AdminReferralCode): CodeStatus {
   if (!c.is_active) return 'inactive';
   if (c.expires_at && new Date(c.expires_at) <= new Date()) return 'expired';
   if (c.max_uses != null && c.current_uses >= c.max_uses) return 'maxed out';
   return 'active';
}

// Stored expiry is an ISO timestamp (end-of-day in the admin's local time). Turn it back into
// the YYYY-MM-DD a <input type="date"> expects, in local time so the day round-trips.
function isoToDateInput(iso: string | null): string {
   if (!iso) return '';
   const d = new Date(iso);
   if (Number.isNaN(d.getTime())) return '';
   const pad = (n: number) => String(n).padStart(2, '0');
   return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// A date-only expiry keeps the code valid through the end of that day, admin's local time.
function dateInputToIso(dateValue: string): string | null {
   return dateValue ? new Date(`${dateValue}T23:59:59`).toISOString() : null;
}

function statusClass(s: CodeStatus): string {
   if (s === 'active') return 'bg-emerald-900/50 text-emerald-300';
   if (s === 'inactive') return 'bg-[#241044] text-[#a89bb8]';
   return 'bg-amber-900/50 text-amber-300';
}

function personLabel(p: AdminReferralPayout['owner']): string {
   return p?.display_name?.trim() || p?.username || p?.email || 'Unknown user';
}

function errorMessage(err: unknown): string {
   const anyErr = err as { code?: string; message?: string } | null;
   if (anyErr?.code === '23505') return 'That code already exists.';
   if (anyErr?.code === '23503') return 'This code was already redeemed by someone — deactivate it instead of deleting.';
   return anyErr?.message || 'Something went wrong. Try again.';
}

export default function ReferralCodesSection() {
   const [codes, setCodes] = useState<AdminReferralCode[]>([]);
   const [payouts, setPayouts] = useState<AdminReferralPayout[]>([]);
   const [claims, setClaims] = useState<AdminReferralClaim[]>([]);
   const [affiliateWho, setAffiliateWho] = useState('');
   const [pickingClaim, setPickingClaim] = useState<string | null>(null);
   const [showPaid, setShowPaid] = useState(false);
   const [loading, setLoading] = useState(false);
   const [busy, setBusy] = useState<string | null>(null);
   const [error, setError] = useState<string | null>(null);
   // Affiliate-only sign-up links (moodeng.app/partner/TOKEN), by code id, once made.
   const [inviteLinks, setInviteLinks] = useState<Record<string, string>>({});

   const makeInviteLink = async (c: AdminReferralCode) => {
      setBusy(c.id);
      setError(null);
      try {
         const link = await createAffiliateInviteLink(c.code);
         setInviteLinks((prev) => ({ ...prev, [c.id]: link }));
         await navigator.clipboard?.writeText(link).catch(() => undefined);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(null);
      }
   };
   const [filter, setFilter] = useState<CodeFilter>('all');

   const [newCode, setNewCode] = useState('');
   const [newPayout, setNewPayout] = useState('');
   const [newMaxUses, setNewMaxUses] = useState('');
   const [newExpiresAt, setNewExpiresAt] = useState('');
   const [creating, setCreating] = useState(false);

   const load = useCallback(async () => {
      setLoading(true);
      setError(null);
      try {
         const [codeRows, payoutRows, claimRows] = await Promise.all([listReferralCodes(), listReferralPayouts(), listReferralClaims()]);
         setCodes(codeRows);
         setPayouts(payoutRows);
         setClaims(claimRows);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setLoading(false);
      }
   }, []);

   useEffect(() => {
      void load();
   }, [load]);

   const create = useCallback(async () => {
      const code = newCode.trim().toUpperCase();
      if (!code) {
         setError('Enter a code first.');
         return;
      }
      const payout = parsePayPerFriend(newPayout, { allowZero: true });
      if (payout === null) {
         setError('Type the pay per friend you agreed, up to $100. Type 0 if this code pays nobody.');
         return;
      }
      const maxUses = newMaxUses.trim() === '' ? null : Number(newMaxUses);
      if (maxUses != null && (!Number.isInteger(maxUses) || maxUses <= 0)) {
         setError('Max uses must be a whole number above zero, or empty for unlimited.');
         return;
      }
      // Date input gives a day; the code stays valid through the end of that day.
      const expiresAt = dateInputToIso(newExpiresAt);

      setCreating(true);
      setError(null);
      try {
         const created = await createReferralCode({
            code,
            payout_amount: payout,
            max_uses: maxUses,
            expires_at: expiresAt
         });
         await logAdminAction({
            action: 'referral_code_created',
            target_table: 'referral_codes',
            target_id: created.id,
            metadata: { code: created.code, payout_amount: payout, max_uses: maxUses, expires_at: expiresAt }
         });
         setCodes((prev) => [created, ...prev]);
         setNewCode('');
         setNewPayout('');
         setNewMaxUses('');
         setNewExpiresAt('');
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setCreating(false);
      }
   }, [newCode, newExpiresAt, newMaxUses, newPayout]);

   const toggleActive = useCallback(async (c: AdminReferralCode) => {
      setBusy(c.id);
      setError(null);
      try {
         const updated = await setReferralCodeActive(c.id, !c.is_active);
         await logAdminAction({
            action: updated.is_active ? 'referral_code_activated' : 'referral_code_deactivated',
            target_table: 'referral_codes',
            target_id: c.id,
            metadata: { code: c.code }
         });
         setCodes((prev) => prev.map((row) => (row.id === c.id ? updated : row)));
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(null);
      }
   }, []);

   const remove = useCallback(async (c: AdminReferralCode) => {
      if (!window.confirm(`Delete ${c.code} for good? It has never been redeemed, so nothing else is affected.`)) {
         return;
      }
      setBusy(c.id);
      setError(null);
      try {
         await deleteReferralCode(c.id);
         await logAdminAction({
            action: 'referral_code_deleted',
            target_table: 'referral_codes',
            target_id: c.id,
            metadata: { code: c.code }
         });
         setCodes((prev) => prev.filter((row) => row.id !== c.id));
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(null);
      }
   }, []);

   const decideClaim = useCallback(
      async (c: AdminReferralClaim, approve: boolean, userId?: string) => {
         setBusy(c.id);
         setError(null);
         try {
            await decideReferralClaim(c.id, approve, userId);
            setPickingClaim(null);
            await load();
         } catch (err) {
            setError(errorMessage(err));
         } finally {
            setBusy(null);
         }
      },
      [load]
   );

   const setPayoutStatus = useCallback(async (p: AdminReferralPayout, status: 'unpaid' | 'paid') => {
      setBusy(p.id);
      setError(null);
      try {
         const updated = await setReferralPayoutStatus(p.id, status, status === 'paid' ? 'admin panel' : null);
         await logAdminAction({
            action: status === 'paid' ? 'referral_payout_paid' : 'referral_payout_unpaid',
            target_table: 'referral_code_payouts',
            target_id: p.id,
            metadata: { code: p.code, owner_user_id: p.owner?.id ?? null, referred_user_id: p.referred?.id ?? null }
         });
         setPayouts((prev) => prev.map((row) => (row.id === p.id ? updated : row)));
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(null);
      }
   }, []);

   const unpaidByCode = useMemo(() => {
      const counts = new Map<string, number>();
      for (const p of payouts) if (p.status === 'unpaid') counts.set(p.referral_code_id, (counts.get(p.referral_code_id) ?? 0) + 1);
      return counts;
   }, [payouts]);

   const shownPayouts = useMemo(() => (showPaid ? payouts : payouts.filter((p) => p.status === 'unpaid')), [payouts, showPaid]);

   const [pickingOwnerId, setPickingOwnerId] = useState<string | null>(null);

   const setOwner = useCallback(async (c: AdminReferralCode, owner: { id: string; username: string | null } | null) => {
      setBusy(c.id);
      setError(null);
      try {
         const updated = await setReferralCodeOwner(c.id, owner?.id ?? null);
         await logAdminAction({
            action: owner ? 'referral_code_owner_set' : 'referral_code_owner_cleared',
            target_table: 'referral_codes',
            target_id: c.id,
            metadata: {
               code: c.code,
               owner_user_id: owner?.id ?? null,
               owner_username: owner?.username ?? null,
               previous_owner_user_id: c.owner_user_id
            }
         });
         setCodes((prev) => prev.map((row) => (row.id === c.id ? updated : row)));
         setPickingOwnerId(null);
      } catch (err) {
         setError(errorMessage(err));
      } finally {
         setBusy(null);
      }
   }, []);

   const [editingId, setEditingId] = useState<string | null>(null);
   const [editPayout, setEditPayout] = useState('');
   const [editMaxUses, setEditMaxUses] = useState('');
   const [editExpiresAt, setEditExpiresAt] = useState('');

   const startEdit = useCallback((c: AdminReferralCode) => {
      setError(null);
      setEditingId(c.id);
      setEditPayout(String(c.payout_amount));
      setEditMaxUses(c.max_uses != null ? String(c.max_uses) : '');
      setEditExpiresAt(isoToDateInput(c.expires_at));
   }, []);

   const cancelEdit = useCallback(() => setEditingId(null), []);

   const saveEdit = useCallback(
      async (c: AdminReferralCode) => {
         const payout = Number(editPayout);
         if (editPayout.trim() === '' || !Number.isFinite(payout) || payout < 0) {
            setError('Pay per friend must be a dollar amount, 0 or more.');
            return;
         }
         const maxUses = editMaxUses.trim() === '' ? null : Number(editMaxUses);
         if (maxUses != null && (!Number.isInteger(maxUses) || maxUses <= 0)) {
            setError('Max uses must be a whole number above zero, or empty for unlimited.');
            return;
         }
         if (maxUses != null && maxUses < c.current_uses) {
            setError(`Max uses can't be below the ${c.current_uses} already redeemed.`);
            return;
         }
         const expiresAt = dateInputToIso(editExpiresAt);

         setBusy(c.id);
         setError(null);
         try {
            const updated = await updateReferralCode(c.id, {
               payout_amount: payout,
               max_uses: maxUses,
               expires_at: expiresAt
            });
            await logAdminAction({
               action: 'referral_code_updated',
               target_table: 'referral_codes',
               target_id: c.id,
               metadata: { code: c.code, payout_amount: payout, max_uses: maxUses, expires_at: expiresAt }
            });
            setCodes((prev) => prev.map((row) => (row.id === c.id ? updated : row)));
            setEditingId(null);
         } catch (err) {
            setError(errorMessage(err));
         } finally {
            setBusy(null);
         }
      },
      [editExpiresAt, editMaxUses, editPayout]
   );

   const shown = useMemo(() => {
      if (filter === 'all') return codes;
      if (filter === 'active') return codes.filter((c) => c.is_active);
      return codes.filter((c) => !c.is_active);
   }, [codes, filter]);

   const activeCount = useMemo(() => codes.filter((c) => c.is_active).length, [codes]);

   return (
      <div className="space-y-4">
         <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-3xl font-black">
               Codes <span className="text-xl font-bold text-[#a89bb8]">({activeCount} active)</span>
            </h3>
            <div className="flex items-center gap-2">
               {(['all', 'active', 'inactive'] as const).map((f) => (
                  <button
                     key={f}
                     type="button"
                     onClick={() => setFilter(f)}
                     className={`rounded-full px-4 py-1.5 text-sm font-black capitalize ${filter === f ? 'bg-[#8336f0] text-white' : 'bg-[#241044] text-[#a89bb8]'}`}
                  >
                     {f}
                  </button>
               ))}
               <button
                  type="button"
                  onClick={load}
                  disabled={loading}
                  className="rounded-full bg-[#1c053d] px-4 py-1.5 text-sm font-black text-white disabled:opacity-50"
               >
                  {loading ? '…' : 'Refresh'}
               </button>
            </div>
         </div>

         {error ? <div className="rounded-2xl border border-red-900 bg-red-950/40 p-4 text-lg font-bold text-red-300">{error}</div> : null}

         <form
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] px-4 py-3"
            onSubmit={(e) => {
               e.preventDefault();
               const who = affiliateWho.trim();
               if (who) window.open(`/affiliate?user=${encodeURIComponent(who)}`, '_blank', 'noopener');
            }}
         >
            <label htmlFor="affiliate-who" className="text-base font-black">
               See anyone&apos;s affiliate page
            </label>
            <input
               id="affiliate-who"
               value={affiliateWho}
               onChange={(e) => setAffiliateWho(e.target.value)}
               placeholder="@username"
               className="min-w-0 flex-1 rounded-xl bg-[#241044] px-3 py-2 text-base text-white placeholder:text-[#6f6385]"
            />
            <button type="submit" className="rounded-xl bg-[#34234f] px-4 py-2 text-base font-black text-white">
               Open
            </button>
         </form>

         {claims.some((c) => c.status === 'pending') ? (
            <article className="rounded-2xl border border-[#8336f0]/60 bg-[#1c0a3a] p-5">
               <h4 className="text-xl font-black">
                  Friends to check{' '}
                  <span className="text-base font-bold text-[#c9a7ff]">
                     ({claims.filter((c) => c.status === 'pending').length} waiting)
                  </span>
               </h4>
               <p className="mt-1 text-sm font-medium text-[#a89bb8]">
                  Borrowers say they referred these people. Find the account and approve. On a team code it&apos;s tracking only; on a
                  personal code the friend is linked and earns the owner $5 when they repay (only if they joined within 30 days of the
                  claim).
               </p>
               <ul className="mt-3 space-y-2">
                  {claims
                     .filter((c) => c.status === 'pending')
                     .map((c) => (
                        <li key={c.id} className="rounded-xl bg-[#241044] px-4 py-3">
                           <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="min-w-0">
                                 <p className="text-base font-black text-white">
                                    🙋 {c.friend_name}
                                    {c.friend_contact ? <span className="font-medium text-[#cfc6dd]"> · {c.friend_contact}</span> : null}
                                 </p>
                                 {c.friend_facebook_url && /^(https?:\/\/)?([a-z]+\.)?facebook\.com\//i.test(c.friend_facebook_url) ? (
                                    <a
                                       href={
                                          /^https?:\/\//i.test(c.friend_facebook_url)
                                             ? c.friend_facebook_url
                                             : `https://${c.friend_facebook_url}`
                                       }
                                       target="_blank"
                                       rel="noopener noreferrer"
                                       className="text-sm font-bold text-[#c9a7ff] underline"
                                    >
                                       Facebook profile
                                    </a>
                                 ) : null}
                                 <p className="text-sm font-medium text-[#a89bb8]">
                                    claimed by {c.owner?.display_name?.trim() || c.owner?.username || 'owner'} ·{' '}
                                    <span className="font-mono font-black text-[#cfc6dd]">{c.code?.code ?? 'personal code'}</span> ·{' '}
                                    {new Date(c.created_at).toLocaleDateString()}
                                 </p>
                                 {c.suggested ? (
                                    <button
                                       type="button"
                                       onClick={() => decideClaim(c, true, c.suggested!.id)}
                                       disabled={busy === c.id}
                                       className="mt-1 rounded-lg bg-emerald-700 px-3 py-1 text-sm font-black text-white disabled:opacity-50"
                                    >
                                       ✅ Match found: {c.suggested.display_name?.trim() || `@${c.suggested.username ?? '?'}`} — approve
                                    </button>
                                 ) : null}
                              </div>
                              <div className="flex gap-2">
                                 <button
                                    type="button"
                                    onClick={() => setPickingClaim(pickingClaim === c.id ? null : c.id)}
                                    disabled={busy === c.id}
                                    className="rounded-xl bg-[#8336f0] px-4 py-2 text-base font-black text-white disabled:opacity-50"
                                 >
                                    ✅ Find &amp; approve
                                 </button>
                                 <button
                                    type="button"
                                    onClick={() => decideClaim(c, false)}
                                    disabled={busy === c.id}
                                    className="rounded-xl bg-[#34234f] px-4 py-2 text-base font-black text-white disabled:opacity-50"
                                 >
                                    ✖ Can&apos;t find
                                 </button>
                              </div>
                           </div>
                           {pickingClaim === c.id ? (
                              <UserPicker
                                 disabled={busy === c.id}
                                 onPick={(u) => decideClaim(c, true, u.id)}
                                 onCancel={() => setPickingClaim(null)}
                              />
                           ) : null}
                        </li>
                     ))}
               </ul>
            </article>
         ) : null}

         <article className="rounded-2xl border border-amber-700/60 bg-[#1c0a3a] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
               <h4 className="text-xl font-black">
                  Payouts owed{' '}
                  <span className="text-base font-bold text-amber-300">({payouts.filter((p) => p.status === 'unpaid').length} unpaid)</span>
               </h4>
               <button
                  type="button"
                  onClick={() => setShowPaid((v) => !v)}
                  className="rounded-full bg-[#241044] px-4 py-1.5 text-sm font-black text-[#a89bb8]"
               >
                  {showPaid ? 'Hide paid' : 'Show paid'}
               </button>
            </div>
            {shownPayouts.length ? (
               <ul className="mt-3 space-y-2">
                  {shownPayouts.map((p) => (
                     <li
                        key={p.id}
                        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 ${p.status === 'unpaid' ? 'bg-amber-950/40' : 'bg-[#241044]'}`}
                     >
                        <div className="min-w-0">
                           <p className="text-base font-black text-white">
                              {p.status === 'unpaid' ? '💸 ' : ''}
                              {personLabel(p.owner)}{' '}
                              {p.status === 'unpaid' ? (
                                 <span className="text-amber-300">needs money now — their referral took a loan and repaid it</span>
                              ) : (
                                 <span className="text-emerald-300">was paid</span>
                              )}
                           </p>
                           <p className="text-sm font-medium text-[#a89bb8]">
                              <span className="font-mono font-black text-[#cfc6dd]">{p.code}</span> · referred {personLabel(p.referred)} ·{' '}
                              {new Date(p.created_at).toLocaleDateString()}
                              {p.status === 'paid' && p.paid_at
                                 ? ` · paid ${new Date(p.paid_at).toLocaleDateString()}${p.paid_by ? ` by ${p.paid_by}` : ''}`
                                 : ''}
                           </p>
                        </div>
                        <div className="flex gap-2">
                           <button
                              type="button"
                              onClick={() => setPayoutStatus(p, 'paid')}
                              disabled={busy === p.id || p.status === 'paid'}
                              className={`rounded-xl px-4 py-2 text-base font-black text-white disabled:opacity-50 ${p.status === 'paid' ? 'bg-emerald-700' : 'bg-[#8336f0]'}`}
                           >
                              ✅ Paid
                           </button>
                           <button
                              type="button"
                              onClick={() => setPayoutStatus(p, 'unpaid')}
                              disabled={busy === p.id || p.status === 'unpaid'}
                              className={`rounded-xl px-4 py-2 text-base font-black disabled:opacity-50 ${p.status === 'unpaid' ? 'bg-amber-800 text-white' : 'bg-[#34234f] text-white'}`}
                           >
                              ⏳ Not paid yet
                           </button>
                        </div>
                     </li>
                  ))}
               </ul>
            ) : (
               <p className="mt-2 text-base font-bold text-[#6f6385]">
                  {loading
                     ? 'Loading…'
                     : 'Nobody is owed right now. When someone who used an owned code repays a loan, the owner shows up here and in Telegram.'}
               </p>
            )}
         </article>

         <article className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5">
            <h4 className="text-xl font-black">New code</h4>
            <div className="mt-3 flex flex-wrap items-end gap-3">
               <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm font-bold text-[#a89bb8]">
                  Code
                  <input
                     value={newCode}
                     onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                     placeholder="e.g. JAMIE"
                     className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 font-mono text-base font-bold uppercase text-white placeholder:normal-case placeholder:text-[#6f6385]"
                  />
               </label>
               <label className="flex w-40 flex-col gap-1 text-sm font-bold text-[#a89bb8]">
                  Pay per friend ($)
                  <input
                     value={newPayout}
                     onChange={(e) => setNewPayout(e.target.value)}
                     inputMode="decimal"
                     placeholder="as agreed"
                     className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-base font-bold text-white placeholder:text-[#6f6385]"
                  />
               </label>
               <label className="flex w-32 flex-col gap-1 text-sm font-bold text-[#a89bb8]">
                  Max uses
                  <input
                     value={newMaxUses}
                     onChange={(e) => setNewMaxUses(e.target.value)}
                     inputMode="numeric"
                     placeholder="unlimited"
                     className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-base font-bold text-white placeholder:text-[#6f6385]"
                  />
               </label>
               <label className="flex w-44 flex-col gap-1 text-sm font-bold text-[#a89bb8]">
                  Expires
                  <input
                     type="date"
                     value={newExpiresAt}
                     onChange={(e) => setNewExpiresAt(e.target.value)}
                     className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-base font-bold text-white [color-scheme:dark]"
                  />
               </label>
               <button
                  type="button"
                  onClick={create}
                  disabled={creating}
                  className="rounded-xl bg-[#8336f0] px-5 py-2 text-base font-black text-white disabled:opacity-50"
               >
                  {creating ? 'Adding…' : 'Add code'}
               </button>
            </div>
            <p className="mt-2 text-sm font-medium text-[#6f6385]">
               Pay per friend is what you agreed with this partner. They see it before they sign up. Type 0 if the code pays nobody. Leave
               max uses and expiry empty for a code that works forever. Expiry is end of that day, your local time. A code only records who
               invited the borrower — it doesn&apos;t change their credit limit.
            </p>
         </article>

         {shown.length ? (
            <div className="space-y-3">
               {shown.map((c) => {
                  const status = codeStatus(c);
                  return (
                     <article key={c.id} className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                           <div className="min-w-0">
                              <div className="flex items-center gap-3">
                                 <span className="font-mono text-2xl font-black tracking-wide">{c.code}</span>
                                 {c.owner ? (
                                    <span className="rounded-full bg-amber-900/50 px-2 py-0.5 text-sm font-black text-amber-300">
                                       pays ${c.payout_amount} / repaying friend
                                    </span>
                                 ) : null}
                              </div>
                              <p className="mt-1 text-lg font-bold text-[#cfc6dd]">
                                 {c.current_uses} used{c.max_uses != null ? ` of ${c.max_uses}` : ''}
                                 {c.expires_at ? ` · expires ${new Date(c.expires_at).toLocaleDateString()}` : ''}
                              </p>
                              <p className="mt-1 text-base font-bold text-[#cfc6dd]">
                                 Owner:{' '}
                                 {c.owner ? (
                                    <span className="text-white">
                                       {c.owner.username || 'Unnamed user'}
                                       {c.owner.email ? (
                                          <span className="text-sm font-medium text-[#a89bb8]"> · {c.owner.email}</span>
                                       ) : null}
                                    </span>
                                 ) : (
                                    <span className="text-[#6f6385]">not linked</span>
                                 )}
                                 {unpaidByCode.get(c.id) ? (
                                    <span className="ml-2 rounded-full bg-amber-900/60 px-2 py-0.5 text-sm font-black text-amber-300">
                                       💸 {unpaidByCode.get(c.id)} payout{unpaidByCode.get(c.id) === 1 ? '' : 's'} owed
                                    </span>
                                 ) : null}
                              </p>
                              <p className="mt-1 text-sm font-medium text-[#6f6385]">
                                 created {new Date(c.created_at).toLocaleDateString()}
                              </p>
                           </div>
                           <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-black uppercase ${statusClass(status)}`}>
                              {status}
                           </span>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                           <button
                              type="button"
                              onClick={() => (editingId === c.id ? cancelEdit() : startEdit(c))}
                              disabled={busy === c.id}
                              className="rounded-xl bg-[#34234f] px-4 py-2 text-base font-black text-white disabled:opacity-50"
                           >
                              {editingId === c.id ? 'Cancel' : 'Edit'}
                           </button>
                           <button
                              type="button"
                              onClick={() => setPickingOwnerId(pickingOwnerId === c.id ? null : c.id)}
                              disabled={busy === c.id}
                              className="rounded-xl bg-[#34234f] px-4 py-2 text-base font-black text-white disabled:opacity-50"
                           >
                              {c.owner ? 'Change owner' : 'Link owner'}
                           </button>
                           {!c.owner ? (
                              <button
                                 type="button"
                                 onClick={() => void makeInviteLink(c)}
                                 disabled={busy === c.id}
                                 title="A one-time sign-up link: whoever opens it and signs up owns this code, as an affiliate (no borrower steps)"
                                 className="rounded-xl bg-[#8336f0] px-4 py-2 text-base font-black text-white disabled:opacity-50"
                              >
                                 {inviteLinks[c.id] ? 'Copied ✓' : 'Affiliate sign-up link'}
                              </button>
                           ) : null}
                           {!c.owner && inviteLinks[c.id] ? (
                              <span className="w-full select-all break-all text-sm font-semibold text-[#cfc6dd]">{inviteLinks[c.id]}</span>
                           ) : null}
                           {c.owner ? (
                              <a
                                 href={`/affiliate?user=${c.owner.id}`}
                                 target="_blank"
                                 rel="noopener noreferrer"
                                 className="rounded-xl bg-[#34234f] px-4 py-2 text-base font-black text-white"
                              >
                                 Their affiliate page
                              </a>
                           ) : null}
                           {c.owner ? (
                              <button
                                 type="button"
                                 onClick={() => {
                                    if (window.confirm(`Unlink ${c.owner?.username || 'this user'} from ${c.code}?`))
                                       void setOwner(c, null);
                                 }}
                                 disabled={busy === c.id}
                                 className="rounded-xl bg-[#241044] px-4 py-2 text-base font-black text-[#cfc6dd] disabled:opacity-50"
                              >
                                 Unlink
                              </button>
                           ) : null}
                           <button
                              type="button"
                              onClick={() => toggleActive(c)}
                              disabled={busy === c.id}
                              className={`rounded-xl px-4 py-2 text-base font-black text-white disabled:opacity-50 ${c.is_active ? 'bg-[#34234f]' : 'bg-[#8336f0]'}`}
                           >
                              {c.is_active ? 'Deactivate' : 'Reactivate'}
                           </button>
                           {c.current_uses === 0 ? (
                              <button
                                 type="button"
                                 onClick={() => remove(c)}
                                 disabled={busy === c.id}
                                 className="rounded-xl bg-red-600 px-4 py-2 text-base font-black text-white disabled:opacity-50"
                              >
                                 Delete
                              </button>
                           ) : null}
                        </div>

                        {pickingOwnerId === c.id ? (
                           <UserPicker
                              disabled={busy === c.id}
                              onPick={(u) => void setOwner(c, u)}
                              onCancel={() => setPickingOwnerId(null)}
                           />
                        ) : null}

                        {editingId === c.id ? (
                           <div className="mt-3 rounded-xl border border-[#3d1f6e] bg-[#150730] p-4">
                              <div className="flex flex-wrap items-end gap-3">
                                 <label className="flex w-36 flex-col gap-1 text-sm font-bold text-[#a89bb8]">
                                    Pay per friend ($)
                                    <input
                                       value={editPayout}
                                       onChange={(e) => setEditPayout(e.target.value)}
                                       inputMode="decimal"
                                       className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-base font-bold text-white"
                                    />
                                 </label>
                                 <label className="flex w-32 flex-col gap-1 text-sm font-bold text-[#a89bb8]">
                                    Max uses
                                    <input
                                       value={editMaxUses}
                                       onChange={(e) => setEditMaxUses(e.target.value)}
                                       inputMode="numeric"
                                       placeholder="unlimited"
                                       className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-base font-bold text-white placeholder:text-[#6f6385]"
                                    />
                                 </label>
                                 <label className="flex w-44 flex-col gap-1 text-sm font-bold text-[#a89bb8]">
                                    Expires
                                    <input
                                       type="date"
                                       value={editExpiresAt}
                                       onChange={(e) => setEditExpiresAt(e.target.value)}
                                       className="rounded-xl border border-[#3d1f6e] bg-[#241044] px-3 py-2 text-base font-bold text-white [color-scheme:dark]"
                                    />
                                 </label>
                                 <button
                                    type="button"
                                    onClick={() => saveEdit(c)}
                                    disabled={busy === c.id}
                                    className="rounded-xl bg-[#8336f0] px-5 py-2 text-base font-black text-white disabled:opacity-50"
                                 >
                                    {busy === c.id ? 'Saving…' : 'Save'}
                                 </button>
                                 {editExpiresAt ? (
                                    <button
                                       type="button"
                                       onClick={() => setEditExpiresAt('')}
                                       className="rounded-xl bg-[#241044] px-4 py-2 text-base font-black text-[#cfc6dd]"
                                    >
                                       Clear expiry
                                    </button>
                                 ) : null}
                              </div>
                              <p className="mt-2 text-sm font-medium text-[#6f6385]">
                                 The code itself can&apos;t change. Empty max uses or expiry means unlimited / never expires. Expiry is end
                                 of that day, your local time. Pay per friend is what the owner earns when someone who used the code takes a
                                 loan and repays it (shown on their /affiliate page); payouts already earned keep their old amount.
                              </p>
                           </div>
                        ) : null}
                     </article>
                  );
               })}
            </div>
         ) : (
            <div className="rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-5 text-xl font-black text-[#a89bb8]">
               {loading ? 'Loading codes…' : `No ${filter === 'all' ? '' : filter} codes yet.`}
            </div>
         )}
      </div>
   );
}

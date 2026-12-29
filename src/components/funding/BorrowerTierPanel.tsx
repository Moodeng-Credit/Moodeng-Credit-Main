import { useState } from 'react';

import { setBorrowerTier, type TierChoice, type TierPanel } from '@/lib/borrowerTier/api';

// Their tier in one line of the Fund window, and "Change" to pin another one with a reason (George, 2026-12-01). What the AI
// reads and the evidence are in FundCheck, so nothing is said twice.

const SOURCE_LABEL: Record<string, string> = {
   team: 'set by the team',
   ai_evidence: 'from their proof',
   sign_up: 'from their sign-up answer',
   document: 'from an approved document'
};

export const tierLabel = (tiers: TierChoice[], id: string | null | undefined) => {
   const t = tiers.find((x) => x.id === id);
   return t ? `Tier ${t.id.slice(1)}, ${t.name}` : null;
};

export default function BorrowerTierPanel({ userId, panel, onSaved }: { userId: string; panel: TierPanel; onSaved: () => void }) {
   const [editing, setEditing] = useState(false);
   const [choice, setChoice] = useState<string>('');
   const [reason, setReason] = useState('');
   const [saving, setSaving] = useState(false);
   const [saveError, setSaveError] = useState<string | null>(null);

   const { input, tiers, review } = panel;
   if (!input) return null;
   const onTiers = input.on_tiers !== false;
   const tierId = input.tier?.group ?? null;
   const source = input.tier?.source ?? '';
   const cap = tiers.find((t) => t.id === tierId)?.cap;
   const suggested = onTiers && review?.tier_suggested && review.tier_suggested !== tierId ? tierLabel(tiers, review.tier_suggested) : null;

   const save = async () => {
      if (!reason.trim()) {
         setSaveError('Write why.');
         return;
      }
      setSaving(true);
      setSaveError(null);
      try {
         const tier = choice === 'auto' ? null : (tiers.find((t) => t.id === choice) ?? null);
         if (choice !== 'auto' && !tier) throw new Error('Pick a tier.');
         await setBorrowerTier(userId, tier, reason);
         setEditing(false);
         setReason('');
         onSaved();
      } catch (err) {
         setSaveError(err instanceof Error ? err.message : 'Could not change the tier');
      } finally {
         setSaving(false);
      }
   };

   return (
      <section className="fund-tier" aria-label="Their tier">
         <div className="fund-tier-line">
            <p>
               <b>{onTiers ? (tierLabel(tiers, tierId) ?? 'Tier unknown') : 'Not on tiers'}</b>
               <span className="bento-dim">
                  {' '}
                  Limit ${input.limit_usd ?? '?'}
                  {onTiers && cap && cap > (input.limit_usd ?? 0) ? `, can grow to $${cap}` : ''}
               </span>
            </p>
            {onTiers && !editing ? (
               <button
                  type="button"
                  className="fund-textbtn"
                  aria-label="Change tier"
                  onClick={() => {
                     setEditing(true);
                     setChoice(tierId ?? 'g2');
                     setSaveError(null);
                  }}
               >
                  Change
               </button>
            ) : null}
         </div>
         {suggested ? <p className="fund-small">The AI suggests {suggested}.</p> : null}
         {editing ? (
            <div className="fund-form">
               {source ? <p className="fund-small">Their tier now is {SOURCE_LABEL[source] ?? source}.</p> : null}
               <select value={choice} onChange={(e) => setChoice(e.target.value)} className="fund-field" aria-label="New tier">
                  {tiers.map((t) => (
                     <option key={t.id} value={t.id}>
                        Tier {t.id.slice(1)}, {t.name}: up to ${t.cap} ({t.band})
                     </option>
                  ))}
                  <option value="auto">Back to automatic (from their proof or sign-up)</option>
               </select>
               <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                  placeholder="Why? For example: payslip shows ₱22k take-home"
                  aria-label="Why change the tier"
                  className="fund-field"
               />
               <p className="fund-small">
                  Sets how high their limit can grow and how big each step is. This loan and their limit today stay the same.
               </p>
               {saveError ? <p className="fund-small fund-bad">{saveError}</p> : null}
               <div className="fund-row">
                  <button type="button" onClick={save} disabled={saving} className="bento-btn" data-kind="ink">
                     {saving ? 'Saving…' : 'Save tier'}
                  </button>
                  <button type="button" onClick={() => setEditing(false)} className="fund-textbtn">
                     Cancel
                  </button>
               </div>
            </div>
         ) : null}
      </section>
   );
}

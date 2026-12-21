import { useCallback, useEffect, useState } from 'react';

import { ChevronDown, ChevronUp, RefreshCw, Sparkles } from 'lucide-react';

import { type BorrowerAiReview, type TierChoice, type TierPanel, askAiReview, getTierPanel, setBorrowerTier } from '@/lib/borrowerTier/api';

// "Why this tier" in the Fund popup (George, 2026-12-01): the borrower's tier and where it came from,
// the evidence, their repayment record and the AI's read (repay chance, lend / careful / hold, the tier
// their proof fits). "Ask AI again" makes a fresh read; "Change tier" pins a tier with a reason.
// Loaded once when the popup opens; a read older than their newest document / loan / repayment / tier
// change is made again by itself. If it can't load, it says so in one line and funding still works.

const SOURCE_LABEL: Record<string, string> = {
   team: 'set by the team',
   ai_evidence: 'from their proof',
   sign_up: 'from their sign-up answer',
   document: 'from an approved document'
};

const VERDICT_STYLE: Record<string, { label: string; className: string }> = {
   // Advisory only (George, 2026-12-01: "just give us a warning"): nothing is held or blocked.
   lend: { label: 'Looks good', className: 'bg-[#e7f6ec] text-[#1f7a3d]' },
   careful: { label: 'Careful', className: 'bg-[#fff4dc] text-[#8a5a00]' },
   hold: { label: '⚠ Warning', className: 'bg-[#fde8e8] text-[#a12020]' }
};

const tierLabel = (tiers: TierChoice[], id: string | null | undefined) => {
   const t = tiers.find((x) => x.id === id);
   return t ? `Tier ${t.id.slice(1)} · ${t.name} · cap $${t.cap}` : null;
};

const ago = (iso: string | undefined) => {
   if (!iso) return '';
   const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
   if (mins < 60) return `${mins} min ago`;
   const hours = Math.round(mins / 60);
   if (hours < 48) return `${hours} h ago`;
   return `${Math.round(hours / 24)} days ago`;
};

const peso = (v: string | number | undefined) => {
   const n = Number(v);
   return Number.isFinite(n) && n > 0 ? `₱${Math.round(n).toLocaleString('en-US')}` : null;
};

export default function BorrowerTierPanel({ userId }: { userId: string }) {
   const [panel, setPanel] = useState<TierPanel | 'loading' | 'error'>('loading');
   const [asking, setAsking] = useState(false);
   const [askError, setAskError] = useState<string | null>(null);
   const [showWhy, setShowWhy] = useState(false);
   const [editing, setEditing] = useState(false);
   const [choice, setChoice] = useState<string>('');
   const [reason, setReason] = useState('');
   const [saving, setSaving] = useState(false);
   const [saveError, setSaveError] = useState<string | null>(null);

   const load = useCallback(() => {
      getTierPanel(userId)
         .then((loaded) => {
            setPanel(loaded);
            // The read is older than what changed since (a document, a loan, a repayment, a tier change):
            // read again now, so nobody acts on "no proof of income" from before the proof (2026-12-03).
            if (!loaded.review?.stale) return;
            setAsking(true);
            askAiReview(userId)
               .then((fresh) => setPanel({ ...loaded, review: fresh }))
               .catch(() => undefined)
               .finally(() => setAsking(false));
         })
         .catch(() => setPanel('error'));
   }, [userId]);
   useEffect(load, [load]);

   if (panel === 'loading') {
      return <p className="mb-md-3 text-md-b3 text-md-neutral-1200">Loading tier…</p>;
   }
   if (panel === 'error' || !panel.input) {
      return <p className="mb-md-3 text-md-b3 text-md-neutral-1200">Couldn’t load this borrower’s tier. Funding still works.</p>;
   }

   const { input, tiers } = panel;
   const review: BorrowerAiReview | null = panel.review;
   const onTiers = input.on_tiers !== false;
   const tierId = input.tier?.group ?? null;
   const source = input.tier?.source ?? '';
   const hist = input.loan_history ?? {};
   const ps = input.pre_screening;
   const proof = ps?.income_proof;
   const verdict = review?.verdict ? VERDICT_STYLE[review.verdict] : null;
   const suggestsOther = onTiers && review?.tier_suggested && review.tier_suggested !== tierId;

   const ask = async () => {
      setAsking(true);
      setAskError(null);
      try {
         const fresh = await askAiReview(userId);
         setPanel({ ...panel, review: fresh });
      } catch (err) {
         setAskError(err instanceof Error ? err.message : 'The AI could not read this borrower');
      } finally {
         setAsking(false);
      }
   };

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
         setPanel('loading');
         load();
      } catch (err) {
         setSaveError(err instanceof Error ? err.message : 'Could not change the tier');
      } finally {
         setSaving(false);
      }
   };

   return (
      <section className="mb-md-3 rounded-[16px] border border-[#f0f0f0] p-md-3" aria-label="Why this tier">
         {/* Tier now */}
         <div className="flex items-start justify-between gap-2">
            <div>
               <p className="text-md-b3 text-[#585858]">Tier</p>
               <p className="text-md-b1 font-semibold text-md-heading">
                  {onTiers ? (tierLabel(tiers, tierId) ?? 'Unknown') : 'Not on tiers (joined before September)'}
               </p>
               <p className="text-md-b3 text-md-neutral-1200">
                  Limit ${input.limit_usd ?? '—'}
                  {onTiers && source ? ` · ${SOURCE_LABEL[source] ?? source}` : ''}
               </p>
            </div>
            {onTiers ? (
               <button
                  type="button"
                  onClick={() => {
                     setEditing((v) => !v);
                     setChoice(tierId ?? 'g2');
                     setSaveError(null);
                  }}
                  className="shrink-0 rounded-md-pill border border-[#e4e0ea] px-3 py-1 text-md-b3 font-semibold text-md-heading hover:bg-[#f5f2f8]"
               >
                  Change tier
               </button>
            ) : null}
         </div>

         {editing ? (
            <div className="mt-md-2 space-y-2 rounded-[12px] bg-[#f8f6fb] p-md-2">
               <select
                  value={choice}
                  onChange={(e) => setChoice(e.target.value)}
                  className="w-full rounded-[10px] border border-[#e4e0ea] bg-white px-2 py-2 text-md-b2"
                  aria-label="New tier"
               >
                  {tiers.map((t) => (
                     <option key={t.id} value={t.id}>
                        Tier {t.id.slice(1)} · {t.name} · cap ${t.cap} ({t.band})
                     </option>
                  ))}
                  <option value="auto">Back to automatic (from their proof or sign-up)</option>
               </select>
               <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={2}
                  placeholder="Why? e.g. payslip shows ₱22k take-home"
                  className="w-full rounded-[10px] border border-[#e4e0ea] bg-white px-2 py-2 text-md-b2"
               />
               <p className="text-md-b3 text-md-neutral-1200">
                  This pins their tier: how high their limit can grow and how big each step is. It does not change this loan or their limit today.
               </p>
               {saveError ? <p className="text-md-b3 text-[#a12020]">{saveError}</p> : null}
               <div className="flex gap-2">
                  <button
                     type="button"
                     onClick={save}
                     disabled={saving}
                     className="h-9 flex-1 rounded-md-pill bg-md-primary-1200 text-md-b2 font-semibold text-md-neutral-100 disabled:opacity-60"
                  >
                     {saving ? 'Saving…' : 'Save tier'}
                  </button>
                  <button type="button" onClick={() => setEditing(false)} className="h-9 rounded-md-pill px-3 text-md-b2 text-md-neutral-1200">
                     Cancel
                  </button>
               </div>
            </div>
         ) : null}

         {/* Repayment record */}
         <p className="mt-md-2 text-md-b3 text-md-heading">
            {hist.funded ? (
               <>
                  {hist.funded} loan{hist.funded === 1 ? '' : 's'} · {hist.repaid_on_time ?? 0} on time · {hist.repaid_late ?? 0} late
                  {hist.open ? ` · ${hist.open} open` : ''}
                  {hist.open_past_due ? <span className="font-semibold text-[#a12020]"> · {hist.open_past_due} past due</span> : null}
               </>
            ) : (
               'First loan'
            )}
         </p>

         {/* AI read */}
         <div className="mt-md-2 rounded-[12px] bg-md-primary-100/60 p-md-2">
            <div className="flex items-center gap-2">
               <Sparkles className="h-4 w-4 text-md-primary-1200" aria-hidden="true" />
               <span className="text-md-b3 font-semibold text-md-heading">AI read</span>
               {verdict ? <span className={`rounded-full px-2 py-0.5 text-md-b3 font-semibold ${verdict.className}`}>{verdict.label}</span> : null}
               {review?.repay_chance != null ? <span className="text-md-b3 text-md-heading">{review.repay_chance}% repay on time</span> : null}
               <button
                  type="button"
                  onClick={ask}
                  disabled={asking}
                  className="ml-auto inline-flex items-center gap-1 text-md-b3 font-semibold text-md-primary-1200 disabled:opacity-60"
               >
                  <RefreshCw className={`h-3.5 w-3.5 ${asking ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {asking ? 'Reading…' : review ? 'Ask AI again' : 'Ask AI'}
               </button>
            </div>
            {review ? (
               <>
                  {review.summary ? <p className="mt-1 text-md-b3 text-md-neutral-1500">{review.summary}</p> : null}
                  {suggestsOther ? (
                     <p className="mt-1 text-md-b3 font-semibold text-[#8a5a00]">AI suggests {tierLabel(tiers, review.tier_suggested)}</p>
                  ) : null}
                  {review.reasons?.length ? (
                     <ul className="mt-1 list-disc space-y-0.5 pl-4 text-md-b3 text-md-neutral-1500">
                        {review.reasons.map((r) => (
                           <li key={r}>{r}</li>
                        ))}
                     </ul>
                  ) : null}
                  {review.flags?.length ? (
                     <ul className="mt-1 space-y-0.5 text-md-b3 text-[#a12020]">
                        {review.flags.map((f) => (
                           <li key={f}>⚠ {f}</li>
                        ))}
                     </ul>
                  ) : null}
                  <p className="mt-1 text-[11px] text-md-neutral-1000">
                     {ago(review.at)}
                     {review.made_by === 'batch' ? ' · nightly read' : ''}
                     {review.lessons_live ? ` · used ${review.lessons_live} team lessons` : ''}
                  </p>
               </>
            ) : (
               <p className="mt-1 text-md-b3 text-md-neutral-1200">No AI read yet.</p>
            )}
            {askError ? <p className="mt-1 text-md-b3 text-[#a12020]">{askError}</p> : null}
         </div>

         {/* Evidence */}
         <button
            type="button"
            onClick={() => setShowWhy((v) => !v)}
            className="mt-md-2 inline-flex items-center gap-1 text-md-b3 font-semibold text-md-heading"
            aria-expanded={showWhy}
         >
            {showWhy ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
            Why: the evidence
         </button>
         {showWhy ? (
            <ul className="mt-1 space-y-1 text-md-b3 text-md-neutral-1500">
               {input.job ? <li>Job: {input.job}</li> : null}
               {ps?.said_money ? <li>They said: “{ps.said_money}”</li> : null}
               {proof?.type ? (
                  <li>
                     Proof ({proof.type.replace(/_/g, ' ')}): {peso(proof.net_pay_php) ? `${peso(proof.net_pay_php)} take-home` : ''}
                     {peso(proof.monthly_in_php) ? ` · ${peso(proof.monthly_in_php)}/month in` : ''}
                     {proof.score_of_10 ? ` · ${proof.score_of_10}/10` : ''}
                     {proof.note ? ` · ${proof.note}` : ''}
                  </li>
               ) : null}
               {ps?.employment_proof ? <li>Employment proof: {ps.employment_proof}</li> : null}
               {(input.income_documents ?? []).map((d, i) => (
                  <li key={`${d.at}-${i}`}>
                     Document {d.at}: {d.type?.replace(/_/g, ' ') ?? 'unknown'} · {d.verdict ?? '—'}
                     {d.risk ? ` · ${d.risk}` : ''}
                     {peso(d.monthly_php) ? ` · ${peso(d.monthly_php)}/month` : ''}
                     {d.team_decision ? ` · team: ${d.team_decision}` : ''}
                  </li>
               ))}
               {input.signup_income_band_usd ? <li>Sign-up answer: ${input.signup_income_band_usd.replace('_', '–').replace('plus', '+')} a month</li> : null}
               {ps?.score != null ? (
                  <li>
                     Pre-screening: {ps.score}/100 · {ps.verdict ?? '—'}
                     {ps.repay_chance != null ? ` · ${ps.repay_chance}% repay` : ''}
                  </li>
               ) : null}
               {input.team_tier_note ? <li>Team note: {input.team_tier_note}</li> : null}
               {input.payday ? <li>Payday: {input.payday}</li> : null}
            </ul>
         ) : null}
      </section>
   );
}

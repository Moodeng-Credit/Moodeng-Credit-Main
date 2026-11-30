// The ways into the bakery and the hub, for the existing screens (dashboard, paid screen, limit card, a missed
// spin). Light on purpose: no page code, no CSS, no art beyond one roll, so the dashboard chunk does not pull the
// bakery in. Each one reads my_pandesal once (useEntryState) and renders NOTHING while it loads, when the read
// fails, or when its server switch is off: the host screen's markup is then exactly what it was.
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import { PHP_REWARD, type StreakRewardUnit } from '@/views/dashboard-v2/dashboardV2Model';
import { PANDESAL_KEYS, useEntryState, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { PDL_ART } from '@/views/pandesal/art';
import { chipView } from '@/views/pandesal/bakeryModel';
import type { PandesalClaim } from '@/views/pandesal/types';
import { bt, ht, money, pdlLang } from '@/views/pandesal/strings';

export const BAKERY_PATH = '/bakery';
export const WAIT_HUB_PATH = '/while-you-wait';

/** Dashboard: the Pandesal basket chip "42 · Trade" with a "+$1 ready" / "Claim" badge. */
export function PandesalBasketChip({ className = '' }: { className?: string }) {
   const { locale } = useLocalization();
   const navigate = useNavigate();
   const api = usePandesalApi();
   const chip = chipView(useEntryState(), pdlLang(locale));
   if (!chip) return null;
   return (
      <div className={`flex justify-end ${className}`} data-testid="pandesal-chip-row">
         <button
            type="button"
            onClick={() => {
               api.event('entry_tap', { from: 'dashboard_chip', badge: chip.badgeKind });
               navigate(BAKERY_PATH);
            }}
            aria-label={chip.aria}
            data-testid="pandesal-chip"
            className="relative inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-[#d9b77c] bg-[#fff4dc] py-1 pl-2 pr-3 text-[15px] font-extrabold text-[#5a3a12] shadow-[0_3px_0_#d9b77c] transition-transform active:translate-y-[2px] active:shadow-[0_1px_0_#d9b77c]"
         >
            <img src={PDL_ART('roll')} alt="" className="h-[21px] w-[26px] object-contain" draggable={false} />
            <span>{chip.label}</span>
            {chip.badge ? (
               <span
                  className="absolute -right-1.5 -top-3.5 rounded-full border-2 border-white bg-[#ffd34d] px-1.5 py-px text-[11px] font-black text-[#5b3a06] shadow-[0_1px_0_#9a6a12]"
                  data-badge={chip.badgeKind ?? undefined}
               >
                  {chip.badge}
               </span>
            ) : null}
         </button>
      </div>
   );
}

/**
 * Dashboard hero (contract CHANGES 32): while spending is on, the hero's Pandesal number reads "142 earned" (the
 * chip's is "to spend"). Null otherwise: the hero renders exactly as before.
 */
export const useHeroEarnedLabel = (): string | null => {
   const { locale } = useLocalization();
   const entry = useEntryState();
   return entry?.bakery ? bt(pdlLang(locale), 'heroEarned', { n: entry.earned }) : null;
};

/**
 * The repay streak's reward wording (contract "#2"): null = vouchers mode or unknown (every streak screen reads
 * exactly as before); in Pandesal mode each paying step shows its Pandesal amount (bakery_shelf().awards:
 * 1st on time, 3 and 5 in a row; "Pandesal" with no number while the amounts are not known).
 */
export const useStreakRewardUnit = (enabled = true): StreakRewardUnit => {
   const entry = useEntryState(enabled);
   if (!entry || entry.rewardsMode !== 'pandesal') return PHP_REWARD;
   const a = entry.awards;
   return { kind: 'pandesal', byStep: a ? { 1: a.onTime ?? undefined, 3: a.streak3 ?? undefined, 5: a.streak5 ?? undefined } : {} };
};

const STREAK_KINDS = ['first_on_time', 'streak_3', 'streak_5'];

/**
 * Paid screen, Pandesal mode: the streak reward this repayment earned, as "Claim N Pandesal" (claim_pandesal).
 * Renders nothing in vouchers mode, when nothing waits, or when the read fails. Green like the voucher button it
 * replaces (the screen keeps its one gold button).
 */
export function StreakPandesalClaim({ enabled = true, className }: { enabled?: boolean; className: string }) {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const api = usePandesalApi();
   const entry = useEntryState(enabled);
   const queryClient = useQueryClient();
   const once = useOnce();
   const [claimed, setClaimed] = useState<number | null>(null);
   const [failed, setFailed] = useState(false);
   const claim = entry?.rewardsMode === 'pandesal' ? (entry.claims.find((c) => STREAK_KINDS.includes(c.kind)) ?? null) : null;
   if (claimed !== null) {
      return (
         <p className="text-[16px] font-bold leading-5 text-[#3c8248]" role="status" data-testid="streak-pandesal-claimed">
            {bt(lang, 'claimed', { n: claimed })}
         </p>
      );
   }
   if (!claim) return null;
   return (
      <>
         <button
            type="button"
            disabled={once.busy}
            className={className}
            data-testid="streak-pandesal-claim"
            onClick={() =>
               void once.run(async () => {
                  setFailed(false);
                  const r = await api.claimPandesal(claim.id);
                  if (!r.ok) {
                     setFailed(true);
                     return;
                  }
                  api.event('streak_claim', { kind: claim.kind, amount: r.claimed });
                  setClaimed(r.claimed || claim.amount);
                  void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
               })
            }
         >
            {once.busy ? bt(lang, 'busy') : bt(lang, 'claim', { n: claim.amount })}
         </button>
         {failed ? <p className="text-[13px] font-semibold text-[#6f7d1d]">{bt(lang, 'failed')}</p> : null}
      </>
   );
}

/**
 * The Moo-Spin page in Pandesal mode (contract "#3"): a prize won after the switch is claimed as Pandesal (the
 * `spin_prize` rows of my_pandesal().claims, newest first, matching the claimable prizes newest first); a prize
 * from before keeps the voucher form while `vouchers_left` has "spin_win". Null = vouchers mode or unknown: the
 * page is exactly as before.
 */
export type SpinPandesal = {
   /** The Pandesal claim for the i-th claimable prize (newest first), or null (then: voucher form or nothing). */
   claimFor: (claimableIndex: number) => PandesalClaim | null;
   voucherStillOk: boolean;
   claim: (c: PandesalClaim) => Promise<number | null>;
   /** Right after a spin: read my_pandesal again and claim the newest spin_prize row (null = none / failed). */
   claimNewest: () => Promise<number | null>;
   /** The wheel's labels in Pandesal (contract: food prize 25, GrabMart prize 50). */
   wheelLabel: (prize: string) => string | null;
};
export const SPIN_PRIZE_PANDESAL: Record<string, number> = { food50: 25, locked50: 25, grab100: 50 };
export const useSpinPandesal = (enabled = true): SpinPandesal | null => {
   const api = usePandesalApi();
   const queryClient = useQueryClient();
   const entry = useEntryState(enabled);
   if (!entry || entry.rewardsMode !== 'pandesal') return null;
   const newestFirst = (list: PandesalClaim[]) =>
      list.filter((c) => c.kind === 'spin_prize').sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0));
   const spinClaims = newestFirst(entry.claims);
   const claim = async (c: PandesalClaim) => {
      const r = await api.claimPandesal(c.id);
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
      if (!r.ok) return null;
      api.event('spin_prize_claim', { amount: r.claimed });
      return r.claimed || c.amount;
   };
   return {
      claimNewest: async () => {
         const fresh = await api.summary();
         const c = fresh ? (newestFirst(fresh.claims)[0] ?? null) : null;
         return c ? claim(c) : null;
      },
      claimFor: (i) => spinClaims[i] ?? null,
      voucherStillOk: entry.vouchersLeft.includes('spin_win'),
      claim,
      wheelLabel: (prize) => (SPIN_PRIZE_PANDESAL[prize] ? String(SPIN_PRIZE_PANDESAL[prize]) : null)
   };
};

const QUIET_LINK =
   'inline-flex min-h-[44px] items-center justify-center px-2 text-[15px] font-semibold text-[#6010D2] underline underline-offset-[3px] dark:text-[#C4B8FF]';

/** Paid screen: "Visit the bakery", a secondary link (the limit Claim card stays the main button). */
export function BakeryVisitLink({ enabled = true }: { enabled?: boolean }) {
   const { locale } = useLocalization();
   const entry = useEntryState(enabled);
   if (!entry?.bakery) return null;
   return (
      <Link to={BAKERY_PATH} className={QUIET_LINK} data-testid="bakery-visit-link">
         {bt(pdlLang(locale), 'visit')}
      </Link>
   );
}

/** Limit card: the quiet "Want +$1? Trade Pandesal". */
export function TradePandesalLink() {
   const { locale } = useLocalization();
   const entry = useEntryState();
   if (!entry?.bakery) return null;
   return (
      <Link to={BAKERY_PATH} className={`${QUIET_LINK} self-start px-0 text-[14px]`} data-testid="trade-pandesal-link">
         {bt(pdlLang(locale), 'want', { a: money(entry.limitStep) })}
      </Link>
   );
}

/**
 * A missed spin (spec 6q): with the hub on, the wheel's one button becomes "While you wait" and hands off to the
 * hub, which opens on the bar with the notch this spin just filled. `before` runs first (the wheel marks the
 * spin seen); the hand-off happens only when it answers true. Hub off / unknown: `children` exactly as before.
 */
type HandoffRender = (go: { label: string; onGo: (before: () => Promise<boolean>) => Promise<void> }) => ReactNode;

function WhileYouWaitButton({ render }: { render: HandoffRender }) {
   const { locale } = useLocalization();
   const navigate = useNavigate();
   return (
      <>
         {render({
            label: ht(pdlLang(locale), 'wyw'),
            onGo: async (before) => {
               if (await before()) navigate(WAIT_HUB_PATH, { state: { from: 'spin' } });
            }
         })}
      </>
   );
}

export function WhileYouWaitGate({ children, render }: { children: ReactNode; render: HandoffRender }) {
   const entry = useEntryState();
   if (!entry?.hub) return <>{children}</>;
   return <WhileYouWaitButton render={render} />;
}

/** The wheel's hook: inactive (any spin that was not missed) = `children` untouched, with no read at all. */
export function LostSpinHandoff({
   active,
   children,
   render
}: {
   active: boolean;
   children: ReactNode;
   render: HandoffRender;
}) {
   return active ? <WhileYouWaitGate render={render}>{children}</WhileYouWaitGate> : <>{children}</>;
}

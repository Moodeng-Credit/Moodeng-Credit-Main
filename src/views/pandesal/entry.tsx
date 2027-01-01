// The ways into the bakery and the hub, for the existing screens (dashboard, paid screen, limit card, a missed
// spin). Light on purpose: no page code, no CSS, no art beyond one roll, so the dashboard chunk does not pull the
// bakery in. Each one reads my_pandesal once (useEntryState) and renders NOTHING while it loads, when the read
// fails, or when its server switch is off: the host screen's markup is then exactly what it was.
import { type ReactNode, useContext, useState } from 'react';

import { QueryClient, QueryClientContext, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';

import { useLocalization } from '@/i18n';
import { useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { PANDESAL_REWARD, PHP_REWARD, type StreakRewardUnit } from '@/views/dashboard-v2/dashboardV2Model';
import { PANDESAL_KEYS, useEntryState, useOnce, usePandesalApi } from '@/views/pandesal/apiContext';
import { PDL_ART } from '@/views/pandesal/art';
import { chipView } from '@/views/pandesal/bakeryModel';
import { dt } from '@/views/pandesal/dress/strings';
import { bt, ht, money, pdlLang } from '@/views/pandesal/strings';
import type { DressWorn, PandesalClaim } from '@/views/pandesal/types';
import { wornOutfit } from '@/views/pandesal/wardrobe';

export const BAKERY_PATH = '/bakery';
/** Moodeng's place (the address keeps its old name: links to it are out there). */
export const WAIT_HUB_PATH = '/while-you-wait';
/** The bakery opened at Moodeng's wardrobe. */
export const WARDROBE_HASH = 'wardrobe';
/** The bakery opened at the ways to earn. */
export const EARN_HASH = 'earn';

/** Dashboard: the Pandesal basket chip "42 · Trade" with a "+$1 ready" / "Claim" badge ("Boost ready" while raises are hidden). */
export function PandesalBasketChip({ className = '' }: { className?: string }) {
   const { locale } = useLocalization();
   const navigate = useNavigate();
   const api = usePandesalApi();
   const hideAmount = useRaiseAmountHidden();
   const chip = chipView(useEntryState(), pdlLang(locale), hideAmount);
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
 * Dashboard hero (Moodeng's wardrobe): the outfit Moodeng wears, as { src, alt }; null otherwise (the hero renders
 * exactly as before). Reads my_wardrobe only while spending and the bakery are on (its own query, never part of
 * the entry read); off, loading or a failed read = null.
 */
export const useWornOutfit = (enabled = true): { src: string; alt: string } | null =>
   useWornOutfitWhen(Boolean(useEntryState(enabled)?.bakery) && enabled);

/** The same read for a screen that already knows whether spending and the bakery are on (the hub's my_pandesal). */
export const useWornOutfitWhen = (bakeryOn: boolean): { src: string; alt: string } | null => {
   const { locale } = useLocalization();
   const api = usePandesalApi();
   const client = useContext(QueryClientContext);
   const on = bakeryOn && Boolean(client);
   const { data } = useQuery(
      {
         queryKey: PANDESAL_KEYS.wardrobe,
         queryFn: () => api.wardrobe(),
         enabled: on,
         retry: false,
         staleTime: 30_000,
         refetchOnWindowFocus: false
      },
      client ?? wardrobeIdleClient
   );
   return on ? wornOutfit(data, pdlLang(locale)) : null;
};
const wardrobeIdleClient = new QueryClient();

/** The dressing room. */
export const DRESS_PATH = '/dress';

/**
 * What she wears in the dressing room (my_dress_look, its own small read, asked only while spending is on); null = the
 * room is off for them, the read is on its way, or it failed. `{}` = the room is open and she is bare.
 */
export const useDressLook = (enabled: boolean): DressWorn | null => {
   const api = usePandesalApi();
   const client = useContext(QueryClientContext);
   const on = enabled && Boolean(client) && Boolean(api.dressLook);
   const { data } = useQuery(
      {
         queryKey: PANDESAL_KEYS.dressLook,
         queryFn: async () => (await api.dressLook?.()) ?? null,
         enabled: on,
         retry: false,
         staleTime: 30_000,
         refetchOnWindowFocus: false
      },
      client ?? wardrobeIdleClient
   );
   return on ? (data ?? null) : null;
};

/** Dashboard hero: her dressed piece by piece, once at least one piece is on; null = the hero as before. */
export const useDressedDoll = (enabled = true): { worn: DressWorn; alt: string } | null => {
   const { locale } = useLocalization();
   const worn = useDressLook(Boolean(useEntryState(enabled)?.spendOn) && enabled);
   return worn && Object.keys(worn).length > 0 ? { worn, alt: dt(pdlLang(locale), 'yours') } : null;
};

/**
 * The repay streak's reward wording (contract "#2"): in Pandesal mode each paying step shows its Pandesal amount
 * (bakery_shelf().awards: 1st on time, 3 and 5 in a row; "Pandesal" with no number while the amounts are not known).
 * Vouchers ended on 2026-12-03, so while the read loads, or when it fails, the words say Pandesal too: never flash
 * "₱50 food". Food only when the server itself says vouchers mode, or when the read is turned off (sample data).
 */
export const useStreakRewardUnit = (enabled = true): StreakRewardUnit => {
   const entry = useEntryState(enabled);
   if (!enabled) return PHP_REWARD;
   if (!entry) return PANDESAL_REWARD;
   if (entry.rewardsMode !== 'pandesal') return PHP_REWARD;
   const a = entry.awards;
   // The shelf's numbers while the bakery is on (as before); otherwise my_pandesal().reward_amounts (voucher-mode
   // follow-up), so the amounts show with the bakery off too. Growth rewards (Milestones) only come from there.
   const r = entry.rewardAmounts ?? null;
   const byStep = a ? { 1: a.onTime ?? undefined, 3: a.streak3 ?? undefined, 5: a.streak5 ?? undefined } : (r?.byStep ?? {});
   return r ? { kind: 'pandesal', byStep, byPandesal: r.grow } : { kind: 'pandesal', byStep };
};

/** Pandesal mode for this person (my_pandesal().rewards_mode)? False while unknown, on failure, or in vouchers mode. */
export const useRewardsArePandesal = (enabled = true): boolean => useEntryState(enabled)?.rewardsMode === 'pandesal';

/** The first on-time repayment's Pandesal still to claim (Pandesal mode), for the own profile card. */
export const useFirstOnTimeClaim = (enabled = true): PandesalClaim | null => {
   const entry = useEntryState(enabled);
   return entry?.rewardsMode === 'pandesal' ? (entry.claims.find((c) => c.kind === 'first_on_time') ?? null) : null;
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
   const [waits, setWaits] = useState(false);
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
                     // not_now: the reward waits (the account cannot take it right now)
                     setWaits(r.reason === 'not_now');
                     setFailed(r.reason !== 'not_now');
                     return;
                  }
                  api.event('streak_claim', { item: claim.kind, amount: r.claimed });
                  setClaimed(r.claimed || claim.amount);
                  void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
               })
            }
         >
            {once.busy ? bt(lang, 'busy') : bt(lang, 'claim', { n: claim.amount })}
         </button>
         {failed || waits ? <p className="text-[13px] font-semibold text-[#6f7d1d]">{bt(lang, waits ? 'notNow' : 'failed')}</p> : null}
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
   /**
    * The Pandesal claim for a claimable prize: the row whose spin is `spinId`; in Pandesal mode a row without a
    * spin id falls back to the i-th claimable prize (newest first). Null = the voucher form, or nothing.
    */
   claimFor: (claimableIndex: number, spinId?: string | null) => PandesalClaim | null;
   voucherStillOk: boolean;
   /** my_pandesal().rewards_mode is 'pandesal' (false: vouchers mode with Pandesal prizes from a rollback / bought spins). */
   pandesalMode: boolean;
   claim: (c: PandesalClaim) => Promise<number | null>;
   /** Right after a spin: read my_pandesal again and claim that spin's row (Pandesal mode: else the newest; null = none / failed). */
   claimNewest: (spinId?: string | null) => Promise<number | null>;
   /** The wheel's labels in Pandesal (the server's my_pandesal().reward_amounts.spin; contract: food 25, GrabMart 50). */
   wheelLabel: (prize: string) => string | null;
   /** A prize's Pandesal amount from the server (null = unknown). */
   prizeAmount: (prize: string) => number | null;
   /**
    * Is this prize Pandesal (Pandesal mode, won at or after their own cutover; with no cutover yet, every prize)?
    * False = vouchers mode, or a prize from before the cutover that is still theirs as a voucher.
    */
   isPandesalPrize: (createdAt: string | null | undefined) => boolean;
};
/** Fallback only for a server without reward_amounts.spin (older than 20261201090000). */
export const SPIN_PRIZE_PANDESAL: Record<string, number> = { food50: 25, locked50: 25, grab100: 50 };
export const useSpinPandesal = (enabled = true): SpinPandesal | null => {
   const api = usePandesalApi();
   const queryClient = useQueryClient();
   const entry = useEntryState(enabled);
   if (!entry) return null;
   const pandesalMode = entry.rewardsMode === 'pandesal';
   const newestFirst = (list: PandesalClaim[]) =>
      list
         .filter((c) => c.kind === 'spin_prize')
         .sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0));
   const spinClaims = newestFirst(entry.claims);
   // Vouchers mode (pandesal-fixes, contract delta 2): a prize already given as Pandesal (a rollback) or won with a
   // spin bought with Pandesal stays Pandesal and is claimed here, matched by its spin; everything else keeps the
   // voucher form and the wheel keeps its voucher labels. Nothing such waiting: nothing changes on the page.
   if (!pandesalMode && !spinClaims.some((c) => c.spinId)) return null;
   const bySpin = (list: PandesalClaim[], spinId: string | null | undefined, i: number): PandesalClaim | null => {
      const exact = spinId ? list.find((c) => c.spinId === spinId) : undefined;
      if (exact) return exact;
      // Without a spin id on the rows (an older server), Pandesal mode keeps the order rule; vouchers mode never guesses.
      if (!pandesalMode || list.some((c) => c.spinId)) return null;
      return i >= 0 ? (list[i] ?? null) : (list[0] ?? null);
   };
   const amountOf = (prize: string): number | null => entry.rewardAmounts?.spin?.[prize] ?? SPIN_PRIZE_PANDESAL[prize] ?? null;
   const claim = async (c: PandesalClaim) => {
      const r = await api.claimPandesal(c.id);
      void queryClient.invalidateQueries({ queryKey: PANDESAL_KEYS.entry });
      if (!r.ok) return null;
      api.event('spin_prize_claim', { amount: r.claimed });
      return r.claimed || c.amount;
   };
   return {
      claimNewest: async (spinId) => {
         const fresh = await api.summary();
         const c = fresh ? bySpin(newestFirst(fresh.claims), spinId, -1) : null;
         return c ? claim(c) : null;
      },
      claimFor: (i, spinId) => bySpin(spinClaims, spinId, i),
      voucherStillOk: pandesalMode ? entry.vouchersLeft.includes('spin_win') : true,
      pandesalMode,
      claim,
      wheelLabel: (prize) => (pandesalMode && amountOf(prize) ? String(amountOf(prize)) : null),
      prizeAmount: (prize) => amountOf(prize),
      isPandesalPrize: (createdAt) => {
         if (!pandesalMode) return false;
         const cut = entry.cutoverAt ? Date.parse(entry.cutoverAt) : NaN;
         const at = createdAt ? Date.parse(createdAt) : NaN;
         return Number.isNaN(cut) || Number.isNaN(at) || at >= cut;
      }
   };
};

const QUIET_LINK =
   'inline-flex min-h-[44px] items-center justify-center px-2 text-[15px] font-semibold text-[#6010D2] underline underline-offset-[3px] dark:text-[#C4B8FF]';

/** Is the bakery switch on for them (my_pandesal().on.bakery)? False while unknown or off. */
export const useBakeryOn = (enabled = true): boolean => Boolean(useEntryState(enabled)?.bakery);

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

/** Limit card: the quiet "Want +$1? Trade Pandesal" ("Want a small boost?" while raises are hidden). */
export function TradePandesalLink() {
   const { locale } = useLocalization();
   const hideAmount = useRaiseAmountHidden();
   const entry = useEntryState();
   if (!entry?.bakery) return null;
   return (
      <Link to={BAKERY_PATH} className={`${QUIET_LINK} self-start px-0 text-[14px]`} data-testid="trade-pandesal-link">
         {hideAmount ? bt(pdlLang(locale), 'hWant') : bt(pdlLang(locale), 'want', { a: money(entry.limitStep) })}
      </Link>
   );
}

/**
 * A missed spin (spec 6q): with the hub on, the wheel's one button becomes "Visit Moodeng" and hands off to
 * her place (the hub). `before` runs first (the wheel marks the
 * spin seen); the hand-off happens only when it answers true. Hub off / unknown: `children` exactly as before.
 */
type HandoffRender = (go: { label: string; onGo: (before: () => Promise<boolean>) => Promise<void> }) => ReactNode;

function WhileYouWaitButton({ render }: { render: HandoffRender }) {
   const { locale } = useLocalization();
   const navigate = useNavigate();
   return (
      <>
         {render({
            label: ht(pdlLang(locale), 'visit'),
            onGo: async (before) => {
               if (await before()) navigate(WAIT_HUB_PATH);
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
export function LostSpinHandoff({ active, children, render }: { active: boolean; children: ReactNode; render: HandoffRender }) {
   return active ? <WhileYouWaitGate render={render}>{children}</WhileYouWaitGate> : <>{children}</>;
}

export const PLAY_PATH = '/play';

/**
 * The steady way in: the fiesta games (/play), or the "While you wait" hub when only the hub is on. Null while the
 * read is on its way, when it fails, or with both off. Games count as on only with spending on too (what /play
 * itself reads), so the button never bounces back to the dashboard.
 */
export const usePlayEntry = (enabled = true): { to: string; playsLeft: number | null } | null => {
   const entry = useEntryState(enabled);
   if (entry?.games) return { to: PLAY_PATH, playsLeft: entry.playsLeft ?? null };
   if (entry?.hub) return { to: WAIT_HUB_PATH, playsLeft: null };
   return null;
};

/** Dashboard: "Play & earn Pandesal" with Moodeng, plays left today and ONE purple "Play" (none at 0 left). */
export function PlayEntryCard({ className = '' }: { className?: string }) {
   const { locale } = useLocalization();
   const lang = pdlLang(locale);
   const navigate = useNavigate();
   const api = usePandesalApi();
   const play = usePlayEntry();
   if (!play) return null;
   const left = play.playsLeft;
   const done = left === 0;
   return (
      <section
         className={`flex items-center gap-3 rounded-[20px] bg-white px-4 py-4 text-left shadow-[var(--dv2-shadow)] dark:bg-dv2-card ${className}`}
         aria-label={ht(lang, 'peTitle')}
         data-testid="play-entry-card"
      >
         <img
            src="/tansan/h-dance.webp"
            alt=""
            aria-hidden="true"
            className="h-[72px] w-[60px] shrink-0 object-contain"
            draggable={false}
         />
         <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
            <p className="text-[16px] font-semibold leading-5 text-[#040033] dark:text-[#F0EAFF]">{ht(lang, 'peTitle')}</p>
            <p className="text-[14px] leading-[18px] text-[#45556c] dark:text-[#8f819e]">{ht(lang, 'peLine')}</p>
            {left !== null ? (
               <p className="text-[13px] font-semibold leading-[18px] text-[#6010D2] dark:text-[#C4B8FF]" data-testid="play-entry-left">
                  {done ? ht(lang, 'peDone') : ht(lang, left === 1 ? 'peLeftOne' : 'peLeft', { n: left })}
               </p>
            ) : null}
            {done ? null : (
               <button
                  type="button"
                  onClick={() => {
                     api.event('entry_tap', { from: 'dashboard_play', to: play.to });
                     navigate(play.to);
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-[#6b55f7] px-5 text-[15px] font-bold text-white transition-transform duration-150 active:scale-[0.97]"
                  data-testid="play-entry-button"
               >
                  {ht(lang, 'pePlay')}
               </button>
            )}
         </div>
      </section>
   );
}

/** Dashboard hero: Moodeng is the door to her place ("Visit Moodeng") while the hub is on; null = the hero as before. */
export const usePlaceDoor = (enabled = true): { to: string; label: string; onVisit: () => void } | null => {
   const { locale } = useLocalization();
   const api = usePandesalApi();
   const entry = useEntryState(enabled);
   if (!entry?.hub) return null;
   return {
      to: WAIT_HUB_PATH,
      label: ht(pdlLang(locale), 'visit'),
      onVisit: () => api.event('entry_tap', { from: 'dashboard_moodeng' })
   };
};

/** Account page: a quiet "Games" row to Moodeng's place (hub on), else to the games; nothing with both off. */
export function GamesAccountRow() {
   const { locale } = useLocalization();
   const navigate = useNavigate();
   const hub = useEntryState()?.hub;
   const play = usePlayEntry();
   if (!play) return null;
   return (
      <button
         type="button"
         data-testid="games-account-row"
         onClick={() => navigate(hub ? WAIT_HUB_PATH : play.to)}
         className="flex items-center justify-between px-md-5 py-md-3 border border-md-neutral-400 rounded-md-md w-full text-left transition-colors hover:bg-md-neutral-100 active:bg-md-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-md-primary-900"
      >
         <span className="flex items-center gap-3">
            <img src={PDL_ART('roll')} alt="" className="h-6 w-6 object-contain" draggable={false} />
            <span className="text-md-b1 font-medium text-md-neutral-1900 tracking-[-0.02em]">{ht(pdlLang(locale), 'peGames')}</span>
         </span>
         <span aria-hidden="true" className="text-md-neutral-700">
            ›
         </span>
      </button>
   );
}

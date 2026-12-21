import type { ReactNode } from 'react';

import { growthPaced, type LimitGrowth, type RepayGrowth } from '@/lib/limitGrowth';
import { isRaiseAmountHidden, useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import {
   LimitClaimBody,
   type LimitClaimPreview,
   LimitClaimProof,
   LimitClaimWaiting,
   useLimitClaimFlow
} from '@/views/dashboard-v2/components/LimitClaimCard';
import { LIMIT_LATE_COPY } from '@/views/dashboard-v2/components/LimitStaysCard';
import MonthGrowthBar, { showMonthBar } from '@/views/dashboard-v2/components/MonthGrowthBar';
import { LIMIT_CLAIM_COPY } from '@/views/dashboard-v2/limitSpinDisplay';
import { ConfettiRain } from '@/views/dashboard/components/connectKit';
import { ShareWinCard } from '@/views/shareWins/ShareWinButton';

// "+$1 per on-time repayment" (spec design-plus-one §2.1): the paid screen's ONE growth card. Headline (what THIS
// payment earned, from confirm-loan-payment's `growth`) and the existing claim button. While a raise waits for the
// tap nothing here says how much it is (George, 2026-12-17). The month bar (how much more this month can add) only
// shows while the amounts are not hidden (src/lib/raiseAmountHidden.ts), and then once the raise is claimed.
// Replaces, while the rule is on, the "New limit" row, the grace note, the "Repaid early" card and the standalone
// claim card on this screen.

export const PAID_GROWTH_COPY = {
   en: {
      earned: LIMIT_CLAIM_COPY.en.earned,
      landed: (n: number) => `Your limit is now $${n}`,
      landedSub: (a: number) => `+$${a} for paying on time. Nothing to claim.`,
      graceEarned: 'A little late, but you earned a limit increase',
      spinEarned: 'You earned a spin 🎡',
      thanks: 'Paid on time. Thank you! 🦛',
      thanksPlain: 'Thank you! 🦛',
      borrowAgain: (n: number) => `You can borrow $${n} again.`,
      atTop: (n: number) => `You're at your top limit, $${n}`,
      atTopLink: 'Show your income to go higher ›'
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      earned: LIMIT_CLAIM_COPY.fil.earned,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-12)
      landed: (n: number) => `$${n} na ang limit mo`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-12)
      landedSub: (a: number) => `+$${a} dahil nagbayad ka sa oras. Wala nang kailangang i-claim.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      graceEarned: 'Medyo late, pero may dagdag ka sa credit limit',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      spinEarned: 'May spin ka 🎡',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      thanks: 'Bayad na, on time. Salamat! 🦛',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      thanksPlain: 'Salamat! 🦛',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      borrowAgain: (n: number) => `Puwede ka ulit humiram ng $${n}.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      atTop: (n: number) => `Nasa pinakamataas na limit ka na, $${n}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      atTopLink: 'Ipakita ang kita mo para tumaas pa ›'
   }
};

export type PaidGrowthFlags = { plusOne?: boolean; grace?: boolean; spin?: boolean };

export type PaidGrowthView =
   | { kind: 'spin'; headline: string }
   /** A raise waits for the tap: never how much. `bar` shows once it is claimed. */
   | { kind: 'earned'; state: 'plus_one' | 'full' | 'grace'; headline: string; bar: boolean }
   /** The last four days: the raise is already on their limit. No claim button. */
   | { kind: 'landed'; headline: string; gold: string; sub: string; bar: boolean }
   /** Nothing left to grow this month: thank them. Never why, or when it grows again (George, 2026-12-17). */
   | { kind: 'month_used'; headline: string }
   | { kind: 'at_top'; headline: string; link: { href: string; label: string } }
   | { kind: 'late'; headline: string };

/** The rule is on and the server said what this repayment added: the new paid screen. Else: as before. */
export const paidGrowthActive = (growth: LimitGrowth | null | undefined, paid: RepayGrowth | null | undefined): boolean =>
   Boolean(growth?.on && paid);

/** What the card shows (pure). Null = no card (not on, nothing to say, or not a full-limit loan). */
export const getPaidGrowthView = ({
   growth,
   paid,
   flags = {},
   locale,
   hideAmount = isRaiseAmountHidden()
}: {
   growth: LimitGrowth | null | undefined;
   paid: RepayGrowth | null | undefined;
   flags?: PaidGrowthFlags;
   locale?: string;
   /** raise_amount_hidden: no month bar, and no monthly amount. */
   hideAmount?: boolean;
}): PaidGrowthView | null => {
   if (!growth || !paid || !paidGrowthActive(growth, paid)) return null;
   const t = PAID_GROWTH_COPY[locale === 'fil' ? 'fil' : 'en'];
   const bar = !hideAmount && showMonthBar(growth);
   const amount = paid.amount;
   // Precedence (spec §2.1): spin (the +$1 is the wheel's floor, shown by the wheel) → grace → +$1 → full step → why not.
   if (flags.spin) return { kind: 'spin', headline: t.spinEarned };
   if (amount > 0) {
      if (flags.grace) return { kind: 'earned', state: 'grace', headline: t.graceEarned, bar };
      if (paid.landedTo !== undefined && !flags.plusOne) {
         return { kind: 'landed', headline: t.landed(paid.landedTo), gold: `$${paid.landedTo}`, sub: t.landedSub(amount), bar };
      }
      return { kind: 'earned', state: flags.plusOne ? 'plus_one' : 'full', headline: t.earned, bar };
   }
   switch (paid.noneReason) {
      case 'month_used':
         return { kind: 'month_used', headline: t.thanks };
      case 'at_top':
         return growth.limit !== null && !growthPaced(growth)
            ? { kind: 'at_top', headline: t.atTop(growth.limit), link: { href: '/documents', label: t.atTopLink } }
            : null;
      case 'late':
         return { kind: 'late', headline: (LIMIT_LATE_COPY[locale === 'fil' ? 'fil' : 'en'] ?? LIMIT_LATE_COPY.en).title };
      default:
         return null;
   }
};

/** `text` with `gold` (the first time it appears) in gold. */
const withGold = (text: string, gold: string | null): ReactNode => {
   const at = gold ? text.indexOf(gold) : -1;
   if (!gold || at < 0) return text;
   return (
      <>
         {text.slice(0, at)}
         <span className="text-[#b07800] dark:text-[#ffe27a]">{gold}</span>
         {text.slice(at + gold.length)}
      </>
   );
};

const SHELL = 'flex w-full flex-col gap-3 rounded-[20px] bg-white px-4 py-4 text-left shadow-[var(--dv2-shadow)] dark:bg-dv2-card';
const HEADLINE = 'text-[19px] font-extrabold leading-6 text-[#040033] dark:text-[#F0EAFF]';

/**
 * A repayment we only found paid (auto-pay, another device): the server's answer about it is not here, so we don't
 * say "on time". With this month's growth used up it still gets the thank you (George, 2026-12-17). Not while a raise
 * waits to be claimed (budget is left out then): the claim card is the news.
 */
export const paidThanksOnly = (growth: LimitGrowth | null | undefined, paid: RepayGrowth | null | undefined): boolean =>
   Boolean(growth?.on && !paid && growth.budget !== null && growth.left !== null && growth.left < 1);

export function PaidThanks({ locale, borrowAgain }: { locale: string; borrowAgain: number | null }) {
   const t = PAID_GROWTH_COPY[locale === 'fil' ? 'fil' : 'en'];
   return (
      <section className={SHELL} data-testid="paid-thanks">
         <p className={HEADLINE}>{t.thanksPlain}</p>
         {borrowAgain !== null && borrowAgain > 0 ? (
            <p className="text-[16px] font-semibold leading-6 text-[#40344F] dark:text-[#D9CFEA]" data-testid="paid-borrow-again">
               {t.borrowAgain(borrowAgain)}
            </p>
         ) : null}
      </section>
   );
}

export default function PaidGrowthCard({
   growth,
   paid,
   flags,
   locale,
   enabled,
   spinPrompt,
   claimPreview,
   borrowAgain = null
}: {
   growth: LimitGrowth | null;
   paid: RepayGrowth | null;
   flags?: PaidGrowthFlags;
   locale: string;
   /** False on sample screens: no reads, no claims. */
   enabled: boolean;
   /** The existing early-spin prompt (wheel + its own claim), shown under the spin headline. */
   spinPrompt?: ReactNode;
   /** Sample screens: what the claim button finds waiting. */
   claimPreview?: LimitClaimPreview | null;
   /** What they can borrow again right now (useBorrowAgain). Null = not known, or they can't: no line. */
   borrowAgain?: number | null;
}) {
   const hideAmount = useRaiseAmountHidden();
   const view = getPaidGrowthView({ growth, paid, flags, locale, hideAmount });
   const claim = useLimitClaimFlow(enabled && view?.kind === 'earned', enabled ? null : (claimPreview ?? null));
   if (!view || !growth) return null;

   const bar =
      'bar' in view && view.bar ? (
         <MonthGrowthBar budget={growth.budget} used={growth.used} resetsAt={growth.resetsAt} compact locale={locale} />
      ) : null;

   if (view.kind === 'spin') {
      return (
         <div className="flex w-full flex-col gap-3" data-testid="paid-growth-card" data-state="spin">
            <p className={`${HEADLINE} text-center`}>{view.headline}</p>
            {spinPrompt}
         </div>
      );
   }

   // After the tap: "New limit: $N" (the usable number the claim answered), the bar, then the share block.
   if (view.kind === 'earned' && claim.view.kind === 'claimed') {
      const number = claim.view.line.match(/\$\d+(?:\.\d+)?/)?.[0] ?? null;
      return (
         <section className={SHELL} aria-label="Limit" data-testid="paid-growth-card" data-state="claimed">
            <ConfettiRain />
            <p className={HEADLINE}>{withGold(claim.view.line, number)}</p>
            {bar}
            {claim.view.rest ? (
               <p className="text-[14px] font-semibold leading-5 text-[#40344F] dark:text-[#D9CFEA]">{claim.view.rest}</p>
            ) : null}
            <ShareWinCard enabled={enabled} forceOn={!enabled} />
         </section>
      );
   }

   if (view.kind === 'landed') {
      return (
         <section className={SHELL} aria-label="Limit" data-testid="paid-growth-card" data-state="landed">
            <p className={HEADLINE}>{withGold(view.headline, view.gold)}</p>
            <p className="text-[14px] font-semibold leading-5 text-[#40344F] dark:text-[#D9CFEA]">{view.sub}</p>
            {bar}
            <ShareWinCard enabled={enabled} forceOn={!enabled} />
         </section>
      );
   }

   if (view.kind === 'earned' && claim.view.kind === 'waiting') {
      return <LimitClaimWaiting className="w-full" title={view.headline} line={claim.view.line} />;
   }
   // No income proof on file: the raise waits, with the one button to /documents.
   if (view.kind === 'earned' && claim.view.kind === 'proof') {
      return <LimitClaimProof className="w-full" view={{ ...claim.view, title: view.headline }} />;
   }

   return (
      <section
         className={SHELL}
         aria-label="Limit"
         data-testid="paid-growth-card"
         data-state={view.kind === 'earned' ? view.state : view.kind}
      >
         <p className={HEADLINE}>{view.headline}</p>
         {view.kind === 'earned' ? null : bar}
         {view.kind === 'month_used' && borrowAgain !== null && borrowAgain > 0 ? (
            <p className="text-[16px] font-semibold leading-6 text-[#40344F] dark:text-[#D9CFEA]" data-testid="paid-borrow-again">
               {PAID_GROWTH_COPY[locale === 'fil' ? 'fil' : 'en'].borrowAgain(borrowAgain)}
            </p>
         ) : null}
         {view.kind === 'earned' && claim.view.kind === 'claim' ? <LimitClaimBody view={claim.view} onClaim={claim.onClaim} /> : null}
         {view.kind === 'at_top' ? (
            <a href={view.link.href} className="text-[14px] font-bold text-[#6010D2] dark:text-[#C4B8FF]">
               {view.link.label}
            </a>
         ) : null}
      </section>
   );
}

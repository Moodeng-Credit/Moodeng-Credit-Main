import { growthPaced, type LimitGrowth } from '@/lib/limitGrowth';
import { isRaiseAmountHidden, useRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import { TimeRow } from '@/views/dashboard-v2/components/FastRepayNotice';
import { growthDate } from '@/views/dashboard-v2/components/MonthGrowthBar';
import { Card } from '@/views/indonesia/ui';

// "+$1 per on-time repayment" (spec design-plus-one §1): on Repay, before paying the loan in full, what paying
// now earns and what waiting earns. Rendered in place of the old reward chip and pay-rule notes when the rule is
// on for them and the server's open loan is the picked one. Every amount and date is the server's
// (public.my_limit_growth): nothing is worked out here. Late (or grace with nothing to give): nothing new, the
// existing overdue line is the only one.

export const REPAY_GROWTH_COPY = {
   en: {
      title: 'Your limit grows when you pay',
      today: 'Pay today',
      from: (d: string) => `Pay from ${d}`,
      andSpin: (a: number) => `+$${a} and a spin 🎡`,
      chipNow: (a: number, n: number) => `🎁 Pay today: limit +$${a} → $${n}`,
      chipNowPaced: (a: number) => `🎁 Pay today: limit +$${a}`,
      chipGrace: (d: string, a: number) => `Pay by ${d}: limit +$${a}`,
      // raise_amount_hidden: the same card and chips without the dollars.
      hGrows: 'Your limit grows',
      hGrowsSpin: 'Your limit grows + a spin 🎡',
      hGrowsMore: 'Your limit grows more',
      hChipNow: '🎁 Pay today: your limit grows',
      hChipGrace: (d: string) => `Pay by ${d}: your limit still grows`,
      hMonthUsed: (d: string) => `Your limit already grew this month. It can grow again from ${d}.`,
      monthUsed: (b: number, d: string) => `Your limit grew $${b} this month. It can grow again from ${d}.`,
      atTop: (n: number) => `You're at your top limit, $${n}.`,
      atTopLink: 'Show your income to go higher ›',
      notFull: '🎁 Borrow again right after'
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      title: 'Lalaki ang limit mo kapag nagbayad ka',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      today: 'Magbayad ngayon',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      from: (d: string) => `Magbayad mula ${d}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      andSpin: (a: number) => `+$${a} at isang spin 🎡`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      chipNow: (a: number, n: number) => `🎁 Magbayad ngayon: limit +$${a} → $${n}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      chipNowPaced: (a: number) => `🎁 Magbayad ngayon: limit +$${a}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      chipGrace: (d: string, a: number) => `Magbayad bago matapos ang ${d}: limit +$${a}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hGrows: 'Lalaki ang limit mo',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hGrowsSpin: 'Lalaki ang limit mo + isang spin 🎡',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hGrowsMore: 'Mas lalaki ang limit mo',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hChipNow: '🎁 Magbayad ngayon: lalaki ang limit mo',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-14)
      hChipGrace: (d: string) => `Magbayad bago matapos ang ${d}: lalaki pa rin ang limit mo`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-17)
      hMonthUsed: (d: string) => `Lumaki na ang limit mo ngayong buwan. Puwede ulit itong lumaki mula ${d}.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      monthUsed: (b: number, d: string) => `Lumaki na ng $${b} ang limit mo ngayong buwan. Puwede ulit itong lumaki mula ${d}.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      atTop: (n: number) => `Nasa pinakamataas na limit ka na, $${n}.`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      atTopLink: 'Ipakita ang kita mo para tumaas pa ›',
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      notFull: '🎁 Puwedeng humiram ulit agad pagkatapos'
   }
};

export type RepayGrowthView =
   /** 1a / 1b: pay today (neutral row) or wait (green row). */
   | { kind: 'choice'; title: string; today: { when: string; result: string }; best: { when: string; result: string } }
   /** 1c / 1d / 1g / 1i: one gold chip. */
   | { kind: 'chip'; text: string; state: 'now' | 'full' | 'grace' | 'not_full' }
   /** 1e / 1f: a quiet note (1f with one small link). */
   | { kind: 'note'; text: string; state: 'month_used' | 'at_top'; link: { href: string; label: string } | null };

/**
 * Whether the new card takes the place of the old chip and notes on Repay (spec §1): the rule on, paying the
 * loan in full, and the server's open loan is the picked one. False = the screen exactly as before.
 */
export const repayGrowthActive = (
   growth: LimitGrowth | null | undefined,
   clearsLoan: boolean,
   loanId: string | null | undefined
): boolean => Boolean(growth?.on && clearsLoan && loanId && growth.openLoan?.loanId === loanId);

const positive = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** What the card shows (pure). Null = nothing new on screen (late, unknown fields, not active). */
export const getRepayGrowthView = ({
   growth,
   locale,
   paysInFull,
   loanId,
   hideAmount = isRaiseAmountHidden()
}: {
   growth: LimitGrowth | null | undefined;
   locale?: string;
   paysInFull: boolean;
   loanId: string | null | undefined;
   /** raise_amount_hidden: say that the limit grows and when, never by how much. */
   hideAmount?: boolean;
}): RepayGrowthView | null => {
   if (!growth || !repayGrowthActive(growth, paysInFull, loanId)) return null;
   const open = growth.openLoan;
   if (!open || !open.phase) return null;
   const t = REPAY_GROWTH_COPY[locale === 'fil' ? 'fil' : 'en'];
   const paced = growthPaced(growth);
   const zone = open.zone ?? 'Asia/Manila';
   const chipNow = (a: number) =>
      hideAmount ? t.hChipNow : paced || growth.limit === null ? t.chipNowPaced(a) : t.chipNow(a, growth.limit + a);

   // Rule 1h: the phase first. Late promises nothing (the server still reports the on-time amounts).
   if (open.phase === 'late') return null;
   if (open.phase === 'grace') {
      const until = growthDate(open.graceUntil, zone);
      return positive(open.graceAmount) && until
         ? { kind: 'chip', state: 'grace', text: hideAmount ? t.hChipGrace(until) : t.chipGrace(until, open.graceAmount) }
         : null;
   }
   if (open.noneReason === 'month_used') {
      const resets = growthDate(growth.resetsAt, 'Asia/Manila');
      return positive(growth.budget) && resets
         ? { kind: 'note', state: 'month_used', text: hideAmount ? t.hMonthUsed(resets) : t.monthUsed(growth.budget, resets), link: null }
         : null;
   }
   if (open.noneReason === 'at_top') {
      // Their top is a limit they can use only when it is not paced below.
      return growth.limit !== null && !paced
         ? { kind: 'note', state: 'at_top', text: t.atTop(growth.limit), link: { href: '/documents', label: t.atTopLink } }
         : null;
   }
   if (open.noneReason === 'not_full_limit') return { kind: 'chip', state: 'not_full', text: t.notFull };
   if (open.phase === 'early') {
      if (!positive(open.earlyAmount)) return null;
      const from = growthDate(open.fullFrom, zone);
      if (positive(open.fullAmount) && open.fullAmount > open.earlyAmount && from) {
         return {
            kind: 'choice',
            title: t.title,
            today: {
               when: t.today,
               result: hideAmount
                  ? open.earlySpin
                     ? t.hGrowsSpin
                     : t.hGrows
                  : open.earlySpin
                    ? t.andSpin(open.earlyAmount)
                    : `+$${open.earlyAmount}`
            },
            best: { when: t.from(from), result: hideAmount ? t.hGrowsMore : `+$${open.fullAmount}` }
         };
      }
      return { kind: 'chip', state: 'now', text: chipNow(open.earlyAmount) };
   }
   // phase 'full'
   return positive(open.fullAmount) ? { kind: 'chip', state: 'full', text: chipNow(open.fullAmount) } : null;
};

/** The existing reward chip's look (Repay.tsx rewardChip). */
export const GROWTH_CHIP =
   'inline-flex items-center gap-1.5 rounded-full bg-[#fff1c2] px-3 py-1.5 text-[15px] font-extrabold text-[#6b4a00] dark:bg-[#3a2e10] dark:text-[#ffe27a]';

export default function RepayGrowthChoice({
   growth,
   locale,
   paysInFull,
   loanId
}: {
   growth: LimitGrowth | null;
   locale?: string;
   paysInFull: boolean;
   loanId: string | null;
}) {
   const hideAmount = useRaiseAmountHidden();
   const view = getRepayGrowthView({ growth, locale, paysInFull, loanId, hideAmount });
   if (!view) return null;
   if (view.kind === 'chip') {
      return (
         <div className="flex justify-center" data-testid="repay-growth-chip" data-state={view.state}>
            <span className={GROWTH_CHIP}>{view.text}</span>
         </div>
      );
   }
   if (view.kind === 'note') {
      return (
         <div
            className="flex flex-col gap-1 rounded-[14px] bg-[#f4f2f8] px-4 py-3 text-left text-[14px] font-semibold leading-5 text-[#3b2f4a] dark:bg-[#211a2d] dark:text-[#e6def2]"
            data-testid="repay-growth-note"
            data-state={view.state}
         >
            <p>{view.text}</p>
            {view.link ? (
               <a href={view.link.href} className="font-bold text-[#6010D2] dark:text-[#C4B8FF]">
                  {view.link.label}
               </a>
            ) : null}
         </div>
      );
   }
   return (
      <div data-testid="repay-growth-choice">
         <Card className="!gap-3">
            <p className="text-left text-[17px] font-extrabold leading-6">{view.title}</p>
            <ul className="flex flex-col gap-2">
               <TimeRow good={false} neutral when={view.today.when} result={view.today.result} />
               <TimeRow good when={view.best.when} result={view.best.result} />
            </ul>
         </Card>
      </div>
   );
}

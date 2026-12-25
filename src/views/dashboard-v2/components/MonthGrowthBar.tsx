import clsx from 'clsx';

import type { LimitGrowth } from '@/lib/limitGrowth';
import { dayMonthWords, otherLanguage } from '@/lib/otherLanguages';

// "+$1 per on-time repayment" (spec design-plus-one §3): how much the limit can still grow this month, as one
// text row over a segmented bar ($1 per segment). No card, no icon, no button. Every number is the server's
// (public.my_limit_growth: budget, used, resets_at); nothing is worked out here. Dates print in Manila time.

export const MONTH_BAR_COPY = {
   en: {
      upTo: (budget: number) => `This month: grow up to $${budget}`,
      used: (used: number, budget: number) => `This month: $${used} of $${budget} used`,
      resets: (date: string) => `resets ${date}`,
      again: (date: string) => `grows again ${date}`
   },
   fil: {
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      upTo: (budget: number) => `Ngayong buwan: hanggang $${budget} ang dagdag`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      used: (used: number, budget: number) => `Ngayong buwan: $${used} sa $${budget} nagamit`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      resets: (date: string) => `magre-reset ${date}`,
      // NEEDS A NATIVE SPEAKER CHECK (2026-12-06)
      again: (date: string) => `lalaki ulit ${date}`
   },
   id: {
      upTo: (budget: number) => `Bulan ini: bisa naik sampai $${budget}`,
      used: (used: number, budget: number) => `Bulan ini: $${used} dari $${budget} terpakai`,
      resets: (date: string) => `mulai lagi ${date}`,
      again: (date: string) => `naik lagi ${date}`
   },
   th: {
      upTo: (budget: number) => `เดือนนี้: เพิ่มได้สูงสุด $${budget}`,
      used: (used: number, budget: number) => `เดือนนี้: ใช้ไป $${used} จาก $${budget}`,
      resets: (date: string) => `เริ่มใหม่ ${date}`,
      again: (date: string) => `เพิ่มได้อีก ${date}`
   },
   vi: {
      upTo: (budget: number) => `Tháng này: tăng tối đa $${budget}`,
      used: (used: number, budget: number) => `Tháng này: đã dùng $${used}/$${budget}`,
      resets: (date: string) => `làm mới ${date}`,
      again: (date: string) => `tăng tiếp ${date}`
   }
};

const monthBarCopy = (locale?: string) =>
   locale === 'fil' || locale === 'id' || locale === 'th' || locale === 'vi' ? MONTH_BAR_COPY[locale] : MONTH_BAR_COPY.en;

/** "Dec 21" in a zone (no weekday). Null for a missing or unreadable date. */
export const growthDate = (iso: string | null | undefined, zone: string | null | undefined = 'Asia/Manila'): string | null => {
   if (!iso) return null;
   const at = new Date(iso);
   if (!Number.isFinite(at.getTime())) return null;
   try {
      return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: zone || 'Asia/Manila' });
   } catch {
      return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
   }
};

/** growthDate in the page's language: "21 Des" in Bahasa (Thai and Vietnamese too), "Dec 21" in English and Filipino. */
export const growthDateIn = (
   locale: string | null | undefined,
   iso: string | null | undefined,
   zone: string | null | undefined = 'Asia/Manila'
): string | null => {
   const date = growthDate(iso, zone);
   const lang = otherLanguage(locale);
   return date && lang ? dayMonthWords(date.split(' ').reverse().join(' '), lang) : date;
};

export type MonthBarView = { left: string; right: string | null; segments: number; filled: number };

/** The bar's words and fill (pure). Null when the month has no budget to show. */
export const getMonthBarView = ({
   budget,
   used,
   resetsAt,
   locale
}: {
   budget: number | null | undefined;
   used: number | null | undefined;
   resetsAt: string | null | undefined;
   locale?: string;
}): MonthBarView | null => {
   if (budget == null || !Number.isFinite(budget) || budget <= 0) return null;
   const t = monthBarCopy(locale);
   const segments = Math.max(1, Math.round(budget));
   const spent = used != null && Number.isFinite(used) ? Math.max(0, used) : 0;
   const filled = Math.min(segments, Math.round(spent));
   const date = growthDateIn(locale, resetsAt, 'Asia/Manila');
   if (spent <= 0) return { left: t.upTo(budget), right: null, segments, filled: 0 };
   if (spent >= budget) return { left: t.used(budget, budget), right: date ? t.again(date) : null, segments, filled: segments };
   return { left: t.used(spent, budget), right: date ? t.resets(date) : null, segments, filled };
};

/** Where the bar shows (spec §3): the rule on, a month budget, and room under their top. */
export const showMonthBar = (growth: LimitGrowth | null | undefined): growth is LimitGrowth =>
   Boolean(
      growth?.on &&
      growth.budget != null &&
      growth.budget > 0 &&
      growth.limit != null &&
      growth.ceiling != null &&
      growth.limit < growth.ceiling
   );

export default function MonthGrowthBar({
   budget,
   used,
   resetsAt,
   compact = false,
   locale,
   className
}: {
   budget: number | null;
   used: number | null;
   resetsAt: string | null;
   compact?: boolean;
   locale?: string;
   className?: string;
}) {
   const view = getMonthBarView({ budget, used, resetsAt, locale });
   if (!view) return null;
   return (
      <div className={clsx('flex flex-col gap-1.5', className)} data-testid="month-growth-bar">
         <div className={clsx('flex items-baseline justify-between gap-2', compact ? 'text-[13px]' : 'text-[14px]')}>
            <span className="font-bold text-[#40344F] dark:text-[#D9CFEA]">{view.left}</span>
            {view.right ? <span className="shrink-0 font-medium text-[#70617F] dark:text-[#A89BB8]">{view.right}</span> : null}
         </div>
         <div className="flex h-2 gap-[3px] overflow-hidden rounded-full" aria-hidden="true">
            {Array.from({ length: view.segments }, (_, index) => (
               <span
                  key={index}
                  className={clsx('h-full flex-1', index < view.filled ? 'bg-[#6010D2]' : 'bg-[#E7E0F0] dark:bg-[#3A2F55]')}
               />
            ))}
         </div>
      </div>
   );
}

import type { LocaleCode } from '@/i18n/translations';

// How /affiliate writes money and days (page.tsx and PartnerMoney.tsx).

export const PURPLE_GRADIENT = 'linear-gradient(77deg, #9584ff, #6b55f7)';

/** How dates are written: English stays the phone's own way, as before. Thai keeps our year (2026, not 2569), like dateFormatters.ts. */
export const DATE_LOCALE: Record<LocaleCode, string | undefined> = {
   en: undefined,
   fil: 'en-US',
   id: 'id-ID',
   th: 'th-TH-u-ca-gregory',
   vi: 'vi-VN'
};

export const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

export const shortDate = (iso: string, locale: LocaleCode) =>
   new Date(iso).toLocaleDateString(DATE_LOCALE[locale], { month: 'short', day: 'numeric' });

/** A day (YYYY-MM-DD) without a time: the same day in every time zone. */
export const shortDay = (ymd: string, locale: LocaleCode) =>
   ymd ? new Date(`${ymd}T00:00:00Z`).toLocaleDateString(DATE_LOCALE[locale], { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';

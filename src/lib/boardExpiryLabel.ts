import { format } from 'date-fns';

import { currentDateLocale } from '@/utils/dateFormatters';

import { resolveLocaleCode } from '@/i18n/translations';
import type { RequestBoardExpiry } from '@/lib/borrowerCreditUsage';

// Apart from borrowerCreditUsage.ts, which every page loads: this line is all that needs the date library.
export const formatBoardExpiryLabel = ({ postedAt, daysRemaining }: RequestBoardExpiry) => {
   // "Less than a day" (not "leaves today") because the final <24h can span midnight.
   const dayLabel = daysRemaining < 1 ? 'Less than a day' : daysRemaining === 1 ? '1 day' : `${daysRemaining} days`;

   // The date sits inside the sentence, where the page translation can't reach it, so each language is built here.
   const locale = currentDateLocale();
   const language = resolveLocaleCode(locale);
   if (language && language !== 'en') {
      const date = new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(postedAt);
      const n = daysRemaining;
      if (language === 'fil')
         return `Na-post noong ${date} · ${n < 1 ? 'Wala nang isang araw ang natitira' : `${n} araw na lang`} sa board`;
      if (language === 'id') return `Diposting ${date} · ${n < 1 ? 'Kurang dari sehari' : `${n} hari`} lagi di papan`;
      if (language === 'th') return `โพสต์เมื่อ ${date} · อยู่บนกระดานอีก${n < 1 ? 'ไม่ถึงหนึ่งวัน' : ` ${n} วัน`}`;
      if (language === 'vi') return `Đăng ${date} · còn ${n < 1 ? 'chưa đầy một ngày' : `${n} ngày`} trên bảng`;
   }

   return `Posted ${format(postedAt, 'EEE, MMM d')} · ${dayLabel} left on the board`;
};

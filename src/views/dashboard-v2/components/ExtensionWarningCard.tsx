import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';

import type { LocaleCode } from '@/i18n';
import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { homeLocale } from '@/views/dashboard-v2/homeCopy';
import type { DashboardV2Language } from '@/views/dashboard-v2/types';

// "We added N days" + one-time warning (George, 2026-11-30): shown when the team extended a loan because
// the borrower didn't tell us beforehand (loan_extensions.borrower_warning). Gone once that loan is paid.
// Who sees it: public.my_extension_warning() (migration 20261130190000).

type ExtensionWarning = { show: boolean; days?: number; due_date?: string };

const DATE_LOCALE: Record<LocaleCode, string> = { en: 'en-US', fil: 'fil-PH', id: 'id-ID', th: 'th-TH', vi: 'vi-VN' };

const formatDue = (isoDay: string, locale: LocaleCode) =>
   new Date(`${isoDay}T00:00:00Z`).toLocaleDateString(DATE_LOCALE[locale], {
      timeZone: 'UTC',
      weekday: 'short',
      month: 'short',
      day: 'numeric'
   });

const COPY: Record<
   LocaleCode,
   { title: (days: number) => string; due: (date: string) => string; warning: string; next: string; button: string }
> = {
   en: {
      title: (days) => `We added ${days} ${days === 1 ? 'day' : 'days'} to your loan`,
      due: (date) => `New due date: ${date}`,
      warning: '⚠️ This is a one-time warning.',
      next: 'Next time, tell us BEFORE your due date. We can’t add days again.',
      button: 'Repay'
   },
   fil: {
      title: (days) => `Dinagdagan namin ng ${days} araw ang loan mo`,
      due: (date) => `Bagong due date: ${date}`,
      warning: '⚠️ Isang beses lang ang babalang ito.',
      next: 'Sa susunod, sabihan kami BAGO ang due date mo. Hindi na namin ito madadagdagan ulit.',
      button: 'Magbayad'
   },
   id: {
      title: (days) => `Kami menambahkan ${days} hari ke pinjamanmu`,
      due: (date) => `Jatuh tempo baru: ${date}`,
      warning: '⚠️ Peringatan ini hanya sekali.',
      next: 'Lain kali, beri tahu kami SEBELUM jatuh tempo. Kami tidak bisa menambah hari lagi.',
      button: 'Bayar'
   },
   th: {
      title: (days) => `เราเพิ่มเวลาให้เงินกู้ของคุณ ${days} วัน`,
      due: (date) => `วันครบกำหนดใหม่: ${date}`,
      warning: '⚠️ นี่เป็นคำเตือนครั้งเดียว',
      next: 'ครั้งหน้า โปรดแจ้งเราก่อนวันครบกำหนด เราเพิ่มวันให้อีกไม่ได้',
      button: 'ชำระคืน'
   },
   vi: {
      title: (days) => `Chúng tôi đã gia hạn khoản vay của bạn thêm ${days} ngày`,
      due: (date) => `Ngày đến hạn mới: ${date}`,
      warning: '⚠️ Đây là lần cảnh báo duy nhất.',
      next: 'Lần sau, hãy báo cho chúng tôi TRƯỚC ngày đến hạn. Chúng tôi không thể thêm ngày lần nữa.',
      button: 'Trả nợ'
   }
};

export default function ExtensionWarningCard({ language, preview }: { language: DashboardV2Language; preview?: boolean }) {
   const navigate = useNavigate();
   const locale = homeLocale(language, useOptionalLocalization()?.locale);
   const { data } = useQuery({
      queryKey: ['my-extension-warning'],
      queryFn: async (): Promise<ExtensionWarning> => {
         const { data: res, error } = await getSupabaseBrowserClient().rpc('my_extension_warning');
         if (error || !res || typeof res !== 'object') return { show: false };
         return res as ExtensionWarning;
      },
      enabled: !preview,
      staleTime: 5 * 60_000
   });
   const notice: ExtensionWarning | undefined = preview ? { show: true, days: 2, due_date: '2026-12-02' } : data;
   if (!notice?.show || !notice.due_date) return null;
   const copy = COPY[locale];

   return (
      <section
         className="mx-5 flex flex-col gap-3 rounded-[8px] border border-[#f1d58a] bg-[#fff8e1] px-4 py-4 dark:border-[#5a4818] dark:bg-[#2a2210]"
         aria-label="Loan extended"
      >
         <p className="text-[18px] font-black leading-6 text-[#6b4a00] dark:text-[#ffe27a]">📅 {copy.title(notice.days ?? 1)}</p>
         <p className="text-[15px] font-bold leading-[20px] text-[#6b5a2e] dark:text-[#e8d9a8]">
            {copy.due(formatDue(notice.due_date, locale))}
         </p>
         <div className="rounded-[8px] border border-[#f3b4a8] bg-[#fff0ec] px-3 py-2 dark:border-[#6b2a1e] dark:bg-[#3a1610]">
            <p className="text-[14px] font-black leading-[20px] text-[#a1301a] dark:text-[#ffb4a3]">{copy.warning}</p>
            <p className="text-[14px] leading-[20px] text-[#7a2a1a] dark:text-[#f3c9bf]">{copy.next}</p>
         </div>
         <button
            type="button"
            onClick={() => navigate('/repay')}
            className="flex h-[42px] w-full items-center justify-center rounded-full bg-[#ffce1b] text-[15px] font-bold text-[#704518] shadow-[0_-2px_1px_rgba(255,255,255,0.3),0_2px_1px_rgba(63,89,79,0.4)]"
         >
            {copy.button}
         </button>
      </section>
   );
}

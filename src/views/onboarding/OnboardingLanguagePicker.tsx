import { Globe } from 'lucide-react';

import { type LocaleCode, useLocalization } from '@/i18n';

const LABEL: Record<LocaleCode, string> = {
   en: 'Choose your language',
   fil: 'Piliin ang wika mo',
   id: 'Pilih bahasa kamu',
   th: 'เลือกภาษาของคุณ',
   vi: 'Chọn ngôn ngữ của bạn'
};

/** The language, quiet in the corner of the first page after sign-up. The phone's own list opens; the app changes at once. */
export function OnboardingLanguagePicker() {
   const { chooseLocale, locale, locales } = useLocalization();
   return (
      <label
         className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-md-neutral-500 px-3 text-[15px] font-semibold text-md-neutral-1400 focus-within:ring-2 focus-within:ring-md-primary-900 dark:border-white/20 dark:text-[#d9cfe8]"
         data-i18n-skip
      >
         <Globe aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={2} />
         <select
            aria-label={LABEL[locale] ?? LABEL.en}
            className="min-h-[44px] max-w-[104px] cursor-pointer bg-transparent text-[16px] font-semibold outline-none dark:[&>option]:bg-[#1a1425]"
            onChange={(event) => void chooseLocale(event.target.value as LocaleCode)}
            value={locale}
         >
            {locales.map((language) => (
               <option key={language.code} lang={language.htmlLang} value={language.code}>
                  {language.label}
               </option>
            ))}
         </select>
      </label>
   );
}

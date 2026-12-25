import { useState } from 'react';

import { Volume2, VolumeX } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { useLocalization } from '@/i18n/LocalizationProvider';
import { playDing, setSoundsEnabled, useSoundsEnabled } from '@/lib/uiSounds';
import type { LocaleCode } from '@/i18n/translations';

type OnboardingHeaderProps = {
   title?: string;
   onBack?: () => void;
   hideBack?: boolean;
   /** When provided, the help button shows this text in an inline tooltip instead of navigating to /support. */
   tooltip?: string;
   /** Shows a speaker button that turns onboarding sounds on/off (off by default). */
   soundToggle?: boolean;
};

const HEADER_COPY = {
   en: {
      goBack: 'Go back',
      help: 'Help'
   },
   fil: {
      goBack: 'Bumalik',
      help: 'Tulong'
   },
   id: {
      goBack: 'Kembali',
      help: 'Bantuan'
   },
   th: {
      goBack: 'ย้อนกลับ',
      help: 'ช่วยเหลือ'
   },
   vi: {
      goBack: 'Quay lại',
      help: 'Trợ giúp'
   }
} satisfies Record<LocaleCode, { goBack: string; help: string }>;

export function OnboardingHeader({ title, onBack, hideBack = false, tooltip, soundToggle = false }: OnboardingHeaderProps) {
   const soundOn = useSoundsEnabled();
   const navigate = useNavigate();
   const { locale } = useLocalization();
   const copy = HEADER_COPY[locale] ?? HEADER_COPY.en;
   const [isHelpOpen, setIsHelpOpen] = useState(false);

   const handleBack = () => {
      if (onBack) {
         onBack();
         return;
      }
      navigate(-1);
   };

   const handleHelpClick = () => {
      if (tooltip) {
         setIsHelpOpen((v) => !v);
         return;
      }
      navigate('/support');
   };

   return (
      <div className="relative flex items-center justify-between px-md-5 py-md-3 w-full">
         <div className="flex items-center gap-md-3 flex-1 min-w-0">
            {!hideBack ? (
               <button
                  type="button"
                  onClick={handleBack}
                  aria-label={copy.goBack}
                  className="relative size-6 inline-flex items-center justify-center shrink-0 before:absolute before:-inset-3 before:content-['']"
               >
                  <span
                     className="block size-6 bg-md-primary-2000 dark:bg-md-neutral-100"
                     style={{
                        WebkitMaskImage: "url('/icons/arrow-left.svg')",
                        maskImage: "url('/icons/arrow-left.svg')",
                        WebkitMaskRepeat: 'no-repeat',
                        maskRepeat: 'no-repeat',
                        WebkitMaskPosition: 'center',
                        maskPosition: 'center',
                        WebkitMaskSize: 'contain',
                        maskSize: 'contain'
                     }}
                  />
               </button>
            ) : null}
            {title ? (
               // The padding is room for Thai and Vietnamese marks above and below the letters (the two-line limit cuts
               // at this box); the negative margin takes it back, so the header stays as tall as before.
               <h1 className="-my-[0.2em] line-clamp-2 py-[0.2em] text-[clamp(22px,6.8vw,28px)] font-semibold leading-[1.1] tracking-[-0.02em] text-md-primary-2000 dark:text-md-neutral-100">
                  {title}
               </h1>
            ) : null}
         </div>
         {soundToggle ? (
            <button
               aria-label={soundOn ? 'Turn sounds off' : 'Turn sounds on'}
               aria-pressed={soundOn}
               className="mr-2 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md-pill bg-white text-md-primary-1200 shadow-md-card dark:border dark:border-md-primary-900/40 dark:bg-[#191023] dark:text-md-primary-900"
               onClick={() => {
                  setSoundsEnabled(!soundOn);
                  if (!soundOn) playDing(true);
               }}
               type="button"
            >
               {soundOn ? <Volume2 className="size-6" strokeWidth={2.2} /> : <VolumeX className="size-6" strokeWidth={2.2} />}
            </button>
         ) : null}
         <button
            type="button"
            aria-label={copy.help}
            onClick={handleHelpClick}
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md-pill bg-white shadow-md-card dark:border dark:border-md-primary-900/40 dark:bg-[#191023]"
         >
            <span
               className="block size-6 bg-md-primary-1200 dark:bg-md-primary-900"
               style={{
                  WebkitMaskImage: "url('/icons/question_light.svg')",
                  maskImage: "url('/icons/question_light.svg')",
                  WebkitMaskRepeat: 'no-repeat',
                  maskRepeat: 'no-repeat',
                  WebkitMaskPosition: 'center',
                  maskPosition: 'center',
                  WebkitMaskSize: 'contain',
                  maskSize: 'contain'
               }}
            />
         </button>
         {tooltip && isHelpOpen ? (
            <>
               <div className="fixed inset-0 z-10" onClick={() => setIsHelpOpen(false)} />
               <div
                  role="tooltip"
                  className="absolute right-md-5 top-16 z-20 w-[260px] rounded-[10px] bg-[#360975] px-3 py-2 shadow-[0_8px_24px_rgba(20,18,24,0.18)] before:absolute before:right-4 before:top-[-6px] before:h-0 before:w-0 before:border-x-[6px] before:border-b-[6px] before:border-x-transparent before:border-b-[#360975]"
               >
                  <p className="text-center text-[14px] font-normal leading-[21px] tracking-[-0.28px] text-[#f1e9fd]">{tooltip}</p>
               </div>
            </>
         ) : null}
      </div>
   );
}

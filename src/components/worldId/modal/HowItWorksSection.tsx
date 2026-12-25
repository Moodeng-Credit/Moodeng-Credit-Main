import { type FC } from 'react';

import { ModalStep } from '@/components/worldId/modal/ModalStep';
import { verificationSteps } from '@/components/worldId/modal/verificationModalConfig';

import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';

const HOW_IT_WORKS_COPY = {
   en: {
      sectionTitle: 'How to Verify?',
      steps: [
         {
            title: 'Click "Verify with World ID"',
            description: 'Opens the verification modal'
         },
         {
            title: 'Scan QR with World App',
            description: 'Uses your phone camera'
         },
         {
            title: 'Confirm & Complete',
            description: 'Verified instantly'
         }
      ]
   },
   fil: {
      sectionTitle: 'Paano mag-verify?',
      steps: [
         {
            title: 'I-tap ang "Verify with World ID"',
            description: 'Bubuksan nito ang verification modal'
         },
         {
            title: 'I-scan ang QR gamit ang World App',
            description: 'Gagamitin nito ang camera ng phone mo'
         },
         {
            title: 'I-confirm at tapusin',
            description: 'Verified ka agad'
         }
      ]
   },
   id: {
      sectionTitle: 'Bagaimana cara verifikasi?',
      steps: [
         {
            title: 'Klik "Verifikasi dengan World ID"',
            description: 'Membuka modal verifikasi'
         },
         {
            title: 'Pindai QR dengan World App',
            description: 'Gunakan kamera HP kamu'
         },
         {
            title: 'Konfirmasi dan selesai',
            description: 'Terverifikasi secara instan'
         }
      ]
   },
   th: {
      sectionTitle: 'ยืนยันตัวตนอย่างไร',
      steps: [
         {
            title: 'แตะ "ยืนยันด้วย World ID"',
            description: 'เปิดหน้าต่างยืนยันตัวตน'
         },
         {
            title: 'สแกน QR ด้วย World App',
            description: 'ใช้กล้องโทรศัพท์ของคุณ'
         },
         {
            title: 'ยืนยันและเสร็จสิ้น',
            description: 'ยืนยันตัวตนได้ทันที'
         }
      ]
   },
   vi: {
      sectionTitle: 'Cách xác minh',
      steps: [
         {
            title: 'Nhấn "Xác minh bằng World ID"',
            description: 'Mở cửa sổ xác minh'
         },
         {
            title: 'Quét mã QR bằng World App',
            description: 'Dùng camera điện thoại của bạn'
         },
         {
            title: 'Xác nhận và hoàn tất',
            description: 'Xác minh ngay lập tức'
         }
      ]
   }
} satisfies Record<LocaleCode, { sectionTitle: string; steps: Array<{ title: string; description: string }> }>;

export const HowItWorksSection: FC = () => {
   const { locale } = useLocalization();
   const copy = HOW_IT_WORKS_COPY[locale] ?? HOW_IT_WORKS_COPY.en;

   return (
      <div>
         <h3 className="mb-2 sm:mb-4 text-sm sm:text-[18px] font-semibold font-sans text-gray-900 text-left">{copy.sectionTitle}</h3>

         <div className="space-y-2 sm:space-y-3">
            {verificationSteps.map((step, index) => (
               <ModalStep
                  key={step.stepNumber}
                  stepNumber={step.stepNumber}
                  title={copy.steps[index]?.title ?? step.title}
                  description={copy.steps[index]?.description ?? step.description}
                  icon={step.icon}
                  iconColor={step.iconColor}
                  bgColor={step.bgColor}
               />
            ))}
         </div>
      </div>
   );
};

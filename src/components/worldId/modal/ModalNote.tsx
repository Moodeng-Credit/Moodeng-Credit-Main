import { type FC } from 'react';

import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';

const MODAL_NOTE_COPY = {
   en: {
      content: 'Privacy-First proof of personhood. Verify without revealing your identity.'
   },
   fil: {
      content: 'Patunay na totoong tao ka, na inuuna ang privacy mo. Mag-verify nang hindi inilalantad ang identity mo.'
   },
   id: {
      content: 'Bukti bahwa kamu manusia, dengan privasi diutamakan. Verifikasi tanpa membuka identitasmu.'
   },
   th: {
      content: 'การพิสูจน์ความเป็นมนุษย์ที่คำนึงถึงความเป็นส่วนตัวเป็นอันดับแรก ยืนยันตัวตนได้โดยไม่ต้องเปิดเผยตัวตนของคุณ'
   },
   vi: {
      content: 'Bằng chứng là người thật, ưu tiên quyền riêng tư. Xác minh mà không tiết lộ danh tính của bạn.'
   }
} satisfies Record<LocaleCode, { content: string }>;

export const ModalNote: FC = () => {
   const { locale } = useLocalization();
   const copy = MODAL_NOTE_COPY[locale] ?? MODAL_NOTE_COPY.en;

   return (
      <div className="px-4 text-xs font-sans text-gray-600 mb-3 sm:mb-5">
         <p className="font-semibold text-gray-500 ">{copy.content}</p>
      </div>
   );
};

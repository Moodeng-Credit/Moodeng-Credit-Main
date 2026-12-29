import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import type { LocaleCode } from '@/i18n/translations';
import type { RequestAlreadyIn } from '@/lib/requestAlreadyIn';
import type { RequestCard } from '@/lib/requestStatus';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';
import { OldLoanFirst } from '@/views/dashboard/components/OpenLoanFirstCard';
import { RequestSteps } from '@/views/dashboard/components/RequestStatusCard';

interface Copy {
   title: (requests: number) => string;
   asked: string;
   wait: string;
   needsYou: string;
   dayOver: string;
   see: string;
}

// The same words as the "Your request" card (src/lib/requestStatusCopy.ts and its translations) where it has them.
// FIL, ID, TH, VI: NEEDS A NATIVE SPEAKER CHECK.
const COPY: Record<LocaleCode, Copy> = {
   en: {
      title: (requests) => (requests > 1 ? 'Your requests are already in' : 'Your request is already in'),
      asked: 'you asked for',
      wait: 'No need to send it again. We’ll message you.',
      needsYou: 'We still need something from you.',
      dayOver: 'The pay-back day has passed. Pick a new one.',
      see: 'See my request'
   },
   fil: {
      title: (requests) => (requests > 1 ? 'Nasa amin na ang mga request mo' : 'Nasa amin na ang request mo'),
      asked: 'ang hiniling mo',
      wait: 'Hindi na kailangang i-send ulit. Magme-message kami sa iyo.',
      needsYou: 'May kailangan pa kami sa iyo.',
      dayOver: 'Lumipas na ang araw ng bayad. Pumili ng bago.',
      see: 'Tingnan ang request ko'
   },
   id: {
      title: () => 'Permintaanmu sudah kami terima',
      asked: 'yang kamu minta',
      wait: 'Tidak perlu dikirim lagi. Kami akan mengirimimu pesan.',
      needsYou: 'Kami masih butuh sesuatu darimu.',
      dayOver: 'Tanggal bayarnya sudah lewat. Pilih yang baru.',
      see: 'Lihat permintaanku'
   },
   th: {
      title: () => 'เราได้รับคำขอของคุณแล้ว',
      asked: 'ที่คุณขอ',
      wait: 'ไม่ต้องส่งซ้ำ เราจะส่งข้อความหาคุณ',
      needsYou: 'เรายังต้องการบางอย่างจากคุณ',
      dayOver: 'เลยวันชำระคืนแล้ว เลือกวันใหม่',
      see: 'ดูคำขอของฉัน'
   },
   vi: {
      title: () => 'Chúng tôi đã nhận yêu cầu của bạn',
      asked: 'bạn đã yêu cầu',
      wait: 'Không cần gửi lại. Chúng tôi sẽ nhắn cho bạn.',
      needsYou: 'Chúng tôi vẫn cần bạn bổ sung thêm.',
      dayOver: 'Ngày trả đã qua. Hãy chọn ngày mới.',
      see: 'Xem yêu cầu của tôi'
   }
};

const usd = (n: number) => `$${n.toFixed(2).replace(/\.00$/, '')}`;

/**
 * Shown instead of the loan request form when a waiting request uses the whole limit. Before this the form opened on
 * "$0 left to borrow" and never said why: a borrower who had just sent a request thought something was broken
 * (2026-12-28). One button, to their request on the board, where the card says what is missing.
 */
export default function RequestAlreadyInCard({
   request,
   status,
   onSee
}: {
   request: RequestAlreadyIn;
   /** Where it really is (src/lib/requestStatus.ts). Null = not known: no steps then, and nothing about whose turn it is. */
   status: RequestCard | null;
   onSee: () => void;
}) {
   const locale = useOptionalLocalization()?.locale ?? 'en';
   const copy = COPY[locale] ?? COPY.en;
   const needsYou = status?.key === 'needs_you' || status?.key === 'call' || status?.key === 'missed_call';
   return (
      <OldLoanFirst label={copy.title(request.count)} onClose={null} testId="request-already-in">
         <div className="flex flex-col gap-5 overflow-hidden rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card">
            <div data-i18n-skip>
               <ConnectHero
                  image={CONNECT_HIPPOS.waiting}
                  subtitle={request.isDayOver ? copy.dayOver : needsYou ? copy.needsYou : copy.wait}
                  title={copy.title(request.count)}
               />
            </div>
            <div className="flex flex-col items-center gap-1 text-center text-[#3b2f4a] dark:text-[#f5f0ff]" data-i18n-skip>
               <p className="text-[44px] font-extrabold leading-[48px] tracking-[-0.02em]">{usd(request.amount)}</p>
               <p className="text-[16px] font-semibold text-[#7b6b8c] dark:text-[#b9abcc]">{copy.asked}</p>
            </div>
            {status && !request.isDayOver ? (
               <RequestSteps language={locale === 'fil' ? 'fil' : 'en'} needsYou={needsYou} now={status.now} wrap />
            ) : null}
            <PrimaryButton data-i18n-skip onClick={onSee}>
               {copy.see}
            </PrimaryButton>
         </div>
      </OldLoanFirst>
   );
}

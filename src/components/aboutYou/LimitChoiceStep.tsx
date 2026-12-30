import { type ReactNode, useState } from 'react';

import { Check, FileText, FileX2, LifeBuoy, Lock, Repeat, TrendingUp, X } from 'lucide-react';

import { useLocalization } from '@/i18n/LocalizationProvider';
import type { LimitChoice } from '@/lib/limitChoice';
import { fixedRepayment } from '@/lib/loanPricing';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

// "Keep your limit or go for a new one?" (George, 2026-12-29). A good repeat borrower picks before the loan form opens.
// Keep = the same amount again, no new documents, and the limit stays where it is. New = documents, as before.
// What each one does is on its card BEFORE they tap, and the button says which one they picked.
// Never how a limit grows, when, or by how much: only that it can.

const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

const COPY = {
   en: {
      title: 'Same limit or a new one?',
      hint: 'You always paid on time, so you can choose.',
      close: 'Close',
      keep: {
         title: (limit: string) => `Keep my ${limit} limit`,
         badge: 'No documents',
         lines: (limit: string) => [`Borrow up to ${limit} again`, 'No payslip or GCash history to send', `Your limit stays at ${limit}`],
         after: (limit: string, back: string) => `Borrow ${limit}, pay back ${back}. Next time, you can choose again.`,
         button: (limit: string) => `Keep my ${limit} limit`
      },
      new: {
         title: 'Go for a new limit',
         badge: 'Documents needed',
         lines: () => ['Your limit can go up later', 'Send your payslip and GCash history first', 'Missing one? We can help'],
         after: () => 'Next, we show you which documents to send.',
         button: () => 'Go for a new limit'
      },
      pick: 'Choose one',
      failed: 'That didn’t save. Please try again.'
   },
   // FIL: NEEDS A NATIVE SPEAKER CHECK
   fil: {
      title: 'Same limit o bagong limit?',
      hint: 'Lagi kang on time magbayad, kaya ikaw ang pipili.',
      close: 'Isara',
      keep: {
         title: (limit: string) => `Panatilihin ang ${limit} limit`,
         badge: 'Walang documents',
         lines: (limit: string) => [
            `Umutang ulit ng hanggang ${limit}`,
            'Walang ipapasang payslip o GCash history',
            `Mananatili sa ${limit} ang limit mo`
         ],
         after: (limit: string, back: string) => `Umutang ng ${limit}, magbayad ng ${back}. Sa susunod, pwede kang pumili ulit.`,
         button: (limit: string) => `Panatilihin ang ${limit} limit`
      },
      new: {
         title: 'Subukan ang bagong limit',
         badge: 'Kailangan ng documents',
         lines: () => ['Pwedeng tumaas ang limit mo', 'Ipasa muna ang payslip at GCash history', 'May kulang? Tutulungan ka namin'],
         after: () => 'Ipapakita namin kung anong documents ang ipapasa.',
         button: () => 'Subukan ang bagong limit'
      },
      pick: 'Pumili ng isa',
      failed: 'Hindi na-save. Subukan ulit.'
   },
   id: {
      title: 'Limit yang sama atau yang baru?',
      hint: 'Kamu selalu bayar tepat waktu, jadi kamu bisa memilih.',
      close: 'Tutup',
      keep: {
         title: (limit: string) => `Pertahankan limit ${limit}`,
         badge: 'Tanpa dokumen',
         lines: (limit: string) => [
            `Pinjam lagi sampai ${limit}`,
            'Tidak perlu kirim slip gaji atau riwayat e-wallet',
            `Limitmu tetap ${limit}`
         ],
         after: (limit: string, back: string) => `Pinjam ${limit}, bayar ${back}. Lain kali, kamu bisa memilih lagi.`,
         button: (limit: string) => `Pertahankan limit ${limit}`
      },
      new: {
         title: 'Coba limit baru',
         badge: 'Perlu dokumen',
         lines: () => ['Limitmu bisa naik nanti', 'Kirim slip gaji dan riwayat e-wallet dulu', 'Ada yang kurang? Kami bisa bantu'],
         after: () => 'Berikutnya, kami tunjukkan dokumen yang perlu dikirim.',
         button: () => 'Coba limit baru'
      },
      pick: 'Pilih satu',
      failed: 'Belum tersimpan. Coba lagi.'
   },
   th: {
      title: 'วงเงินเดิมหรือวงเงินใหม่?',
      hint: 'คุณจ่ายตรงเวลาเสมอ คุณจึงเลือกได้',
      close: 'ปิด',
      keep: {
         title: (limit: string) => `ใช้วงเงินเดิม ${limit}`,
         badge: 'ไม่ต้องใช้เอกสาร',
         lines: (limit: string) => [
            `ยืมได้อีกสูงสุด ${limit}`,
            'ไม่ต้องส่งสลิปเงินเดือนหรือประวัติ e-wallet',
            `วงเงินของคุณยังเป็น ${limit}`
         ],
         after: (limit: string, back: string) => `ยืม ${limit} จ่ายคืน ${back} ครั้งหน้าคุณเลือกใหม่ได้`,
         button: (limit: string) => `ใช้วงเงินเดิม ${limit}`
      },
      new: {
         title: 'ขอวงเงินใหม่',
         badge: 'ต้องใช้เอกสาร',
         lines: () => ['วงเงินของคุณอาจเพิ่มขึ้นภายหลัง', 'ส่งสลิปเงินเดือนและประวัติ e-wallet ก่อน', 'ขาดอะไรไหม? เราช่วยได้'],
         after: () => 'ต่อไป เราจะบอกว่าต้องส่งเอกสารอะไร',
         button: () => 'ขอวงเงินใหม่'
      },
      pick: 'เลือกหนึ่งข้อ',
      failed: 'ยังไม่ได้บันทึก ลองอีกครั้ง'
   },
   vi: {
      title: 'Hạn mức cũ hay hạn mức mới?',
      hint: 'Bạn luôn trả đúng hạn, nên bạn được chọn.',
      close: 'Đóng',
      keep: {
         title: (limit: string) => `Giữ hạn mức ${limit}`,
         badge: 'Không cần giấy tờ',
         lines: (limit: string) => [
            `Vay lại tối đa ${limit}`,
            'Không cần gửi phiếu lương hay lịch sử ví',
            `Hạn mức của bạn vẫn là ${limit}`
         ],
         after: (limit: string, back: string) => `Vay ${limit}, trả lại ${back}. Lần sau bạn có thể chọn lại.`,
         button: (limit: string) => `Giữ hạn mức ${limit}`
      },
      new: {
         title: 'Xin hạn mức mới',
         badge: 'Cần giấy tờ',
         lines: () => [
            'Hạn mức của bạn có thể tăng sau này',
            'Gửi phiếu lương và lịch sử ví trước',
            'Thiếu giấy tờ? Chúng tôi có thể giúp'
         ],
         after: () => 'Tiếp theo, chúng tôi cho bạn biết cần gửi giấy tờ nào.',
         button: () => 'Xin hạn mức mới'
      },
      pick: 'Chọn một',
      failed: 'Chưa lưu được. Vui lòng thử lại.'
   }
};

const ICONS: Record<LimitChoice, ReactNode[]> = {
   keep: [<Repeat key="a" />, <FileX2 key="b" />, <Lock key="c" />],
   new: [<TrendingUp key="a" />, <FileText key="b" />, <LifeBuoy key="c" />]
};

function ChoiceCard({
   choice,
   title,
   badge,
   lines,
   picked,
   onPick
}: {
   choice: LimitChoice;
   title: string;
   badge: string;
   lines: string[];
   picked: boolean;
   onPick: () => void;
}) {
   return (
      <button
         aria-checked={picked}
         className={`w-full rounded-[18px] border-2 border-b-[5px] px-4 py-3.5 text-left transition duration-100 ${
            picked ? 'border-[#6b55f7] bg-[#f1ecff] dark:bg-[#2a1f4a]' : 'border-[#e5ddf0] bg-white dark:border-[#3a2d4f] dark:bg-[#171024]'
         }`}
         data-testid={`limit-choice-${choice}`}
         onClick={onPick}
         role="radio"
         type="button"
      >
         <span className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 flex-col items-start gap-1.5">
               <span className="text-[18px] font-extrabold leading-[22px] text-[#3b2f4a] dark:text-[#f5f0ff]">{title}</span>
               <span
                  className={`rounded-full px-2.5 py-0.5 text-[13px] font-bold leading-[18px] ${
                     choice === 'keep'
                        ? 'bg-[#e2f6e6] text-[#256b30] dark:bg-[#123222] dark:text-[#7ee2a0]'
                        : 'bg-[#efedf1] text-[#594d65] dark:bg-[#2a2235] dark:text-[#d9cfe8]'
                  }`}
               >
                  {badge}
               </span>
            </span>
            <span
               aria-hidden="true"
               className={`grid size-7 shrink-0 place-items-center rounded-full border-2 ${
                  picked ? 'border-[#6b55f7] bg-[#6b55f7] text-white' : 'border-[#cfc6dc] dark:border-[#5a4a73]'
               }`}
            >
               {picked ? <Check className="size-4" strokeWidth={3.5} /> : null}
            </span>
         </span>
         <span className="mt-3 flex flex-col gap-2">
            {lines.map((line, i) => (
               <span className="flex items-center gap-2.5 text-[15px] leading-[20px] text-[#594d65] dark:text-[#d9cfe8]" key={line}>
                  <span aria-hidden="true" className="shrink-0 text-[#6b55f7] dark:text-[#b4a6ff] [&>svg]:size-[18px]">
                     {ICONS[choice][i]}
                  </span>
                  <span className="min-w-0">{line}</span>
               </span>
            ))}
         </span>
      </button>
   );
}

export default function LimitChoiceStep({
   limit,
   initial = null,
   onChoose,
   onClose
}: {
   /** What they can keep borrowing without new documents (the server decides who and how much). */
   limit: number;
   initial?: LimitChoice | null;
   /** Saves it: false = not saved, and the screen says so. */
   onChoose: (choice: LimitChoice) => Promise<boolean>;
   onClose: () => void;
}) {
   const { locale } = useLocalization();
   const copy = COPY[locale] ?? COPY.en;
   const [picked, setPicked] = useState<LimitChoice | null>(initial);
   const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
   const choose = async () => {
      if (!picked || state === 'busy') return;
      setState('busy');
      if (!(await onChoose(picked))) setState('failed');
   };
   const money = usd(limit);
   const back = usd(fixedRepayment(limit) ?? limit);
   return (
      <div className="fixed inset-0 z-[1000] overflow-y-auto bg-white dark:bg-[#100d17]" data-i18n-skip="" data-testid="limit-choice-step">
         <div className="mx-auto flex min-h-full w-full max-w-[460px] flex-col gap-4 px-5 py-5">
            <button
               aria-label={copy.close}
               className="-mb-2 -mr-3 -mt-3 grid size-11 place-items-center self-end rounded-full text-[#70617F] dark:text-[#b9abcc]"
               onClick={onClose}
               type="button"
            >
               <X aria-hidden="true" className="size-6" />
            </button>
            <ConnectHero image={CONNECT_HIPPOS.cashout} small subtitle={copy.hint} title={copy.title} />
            <div aria-label={copy.title} className="flex flex-col gap-3" role="radiogroup">
               <ChoiceCard
                  badge={copy.keep.badge}
                  choice="keep"
                  lines={copy.keep.lines(money)}
                  onPick={() => setPicked('keep')}
                  picked={picked === 'keep'}
                  title={copy.keep.title(money)}
               />
               <ChoiceCard
                  badge={copy.new.badge}
                  choice="new"
                  lines={copy.new.lines()}
                  onPick={() => setPicked('new')}
                  picked={picked === 'new'}
                  title={copy.new.title}
               />
            </div>
            <div className="sticky bottom-0 -mx-5 -mb-5 mt-auto flex flex-col gap-2 bg-white px-5 pb-5 pt-2 dark:bg-[#100d17]">
               <p
                  aria-live="polite"
                  className="text-balance text-center text-[14px] font-semibold leading-[20px] text-[#594d65] dark:text-[#d9cfe8]"
               >
                  {picked === 'keep' ? copy.keep.after(money, back) : picked === 'new' ? copy.new.after() : null}
               </p>
               {state === 'failed' ? (
                  <p className="text-center text-[14px] font-semibold text-[#c0392b]" role="alert">
                     {copy.failed}
                  </p>
               ) : null}
               <PrimaryButton busy={state === 'busy'} disabled={!picked || state === 'busy'} onClick={() => void choose()}>
                  {picked === 'keep' ? copy.keep.button(money) : picked === 'new' ? copy.new.button() : copy.pick}
               </PrimaryButton>
            </div>
         </div>
      </div>
   );
}

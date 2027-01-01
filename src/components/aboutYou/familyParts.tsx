import { type LocaleCode, resolveLocaleCode } from '@/i18n/translations';

// The two family-size rows shared by "About you" (sign-up, pre-screening) and the family card returning
// borrowers see once (FamilyStep): kids, and the other people who live on their money. 5 = "5 or more".
// NEEDS A NATIVE SPEAKER CHECK for fil / id / th / vi.

export const FAMILY_COPY = {
   en: { kids: 'Kids', others: 'Other people you support', othersHint: 'Partner, parents, siblings. Not counting kids.' },
   fil: { kids: 'Anak', others: 'Iba pang umaasa sa’yo', othersHint: 'Asawa, magulang, kapatid. Hindi kasama ang anak.' },
   id: { kids: 'Anak', others: 'Orang lain yang kamu tanggung', othersHint: 'Pasangan, orang tua, saudara. Tidak termasuk anak.' },
   th: { kids: 'ลูก', others: 'คนอื่นที่คุณเลี้ยงดู', othersHint: 'คู่ครอง พ่อแม่ พี่น้อง ไม่นับลูก' },
   vi: { kids: 'Con', others: 'Người khác bạn nuôi', othersHint: 'Vợ/chồng, cha mẹ, anh chị em. Không tính con.' }
} satisfies Record<LocaleCode, Record<string, string>>;

// The interview asks it again (src/app/screen/intake): her own answer in the same units, one tap to say it is still right.
// NEEDS A NATIVE SPEAKER CHECK for fil / id / th / vi.
type Told = {
   told: (kids: number, others: number) => string;
   right: string;
   change: string;
   who: string;
   next: string;
   missing: string;
   error: string;
};
const upTo5 = (n: number, more: string) => (n >= 5 ? more : String(n));
const told = (parts: Array<string | false>, and: string, none: string) => parts.filter(Boolean).join(and) || none;
export const FAMILY_TOLD: Record<LocaleCode, Told> = {
   en: {
      told: (k, o) =>
         `You told us: ${told([k > 0 && `${upTo5(k, '5 or more')} ${k === 1 ? 'kid' : 'kids'}`, o > 0 && `${upTo5(o, '5 or more')} other ${o === 1 ? 'person' : 'people'}`], ' and ', 'only you')}. Still right?`,
      right: 'Yes, still right',
      change: 'Change it',
      who: 'Who do you support?',
      next: 'Continue',
      missing: 'Tap a number in both rows.',
      error: 'Couldn’t save. Try again.'
   },
   fil: {
      told: (k, o) =>
         `Sabi mo: ${told([k > 0 && `${upTo5(k, '5 o higit pang')} anak`, o > 0 && `${upTo5(o, '5 o higit pang')} ibang tao`], ' at ', 'ikaw lang')}. Tama pa rin ba?`,
      right: 'Oo, tama pa rin',
      change: 'Palitan',
      who: 'Sino ang sinusuportahan mo?',
      next: 'Tuloy',
      missing: 'Pumili ng numero sa dalawang hanay.',
      error: 'Hindi na-save. Subukan ulit.'
   },
   id: {
      told: (k, o) =>
         `Kamu bilang: ${told([k > 0 && `${upTo5(k, '5 atau lebih')} anak`, o > 0 && `${upTo5(o, '5 atau lebih')} orang lain`], ' dan ', 'hanya kamu')}. Masih benar?`,
      right: 'Ya, masih benar',
      change: 'Ubah',
      who: 'Siapa yang kamu nafkahi?',
      next: 'Lanjut',
      missing: 'Pilih angka di kedua baris.',
      error: 'Gagal menyimpan. Coba lagi.'
   },
   th: {
      told: (k, o) =>
         `คุณบอกเราว่า: ${told([k > 0 && `ลูก ${upTo5(k, '5 คนขึ้นไป')}${k >= 5 ? '' : ' คน'}`, o > 0 && `คนอื่น ${upTo5(o, '5 คนขึ้นไป')}${o >= 5 ? '' : ' คน'}`], ' และ', 'มีแค่คุณ')} ยังถูกต้องไหม`,
      right: 'ใช่ ยังถูกต้อง',
      change: 'แก้ไข',
      who: 'คุณดูแลใครบ้าง?',
      next: 'ต่อไป',
      missing: 'เลือกตัวเลขทั้งสองแถว',
      error: 'บันทึกไม่สำเร็จ ลองอีกครั้ง'
   },
   vi: {
      told: (k, o) =>
         `Bạn đã nói: ${told([k > 0 && `${upTo5(k, '5 trở lên')} con`, o > 0 && `${upTo5(o, '5 trở lên')} người khác`], ' và ', 'chỉ có bạn')}. Vẫn đúng chứ?`,
      right: 'Đúng, vẫn vậy',
      change: 'Sửa lại',
      who: 'Bạn đang nuôi ai?',
      next: 'Tiếp tục',
      missing: 'Chọn một số ở cả hai hàng.',
      error: 'Không lưu được. Thử lại.'
   }
};

/** The interview knows English and Filipino; the page itself can be in one of the other three. */
export const familyLocale = (lang: 'en' | 'fil'): LocaleCode => {
   if (lang === 'fil') return 'fil';
   const page = typeof document === 'undefined' ? null : resolveLocaleCode(document.documentElement.lang);
   return page && page !== 'fil' ? page : 'en';
};

export const COUNTS = [0, 1, 2, 3, 4, 5] as const; // 5 = "5+"

export const labelClass = 'text-[14px] font-bold text-[#594d65] dark:text-[#d9cfe8]';
export const chipClass = (on: boolean) =>
   `transition active:scale-[0.97] ${
      on
         ? 'border-[#6b55f7] bg-[#f3ecff] shadow-[0_0_0_3px_rgba(107,85,247,0.15)] dark:bg-[#2a1740]'
         : 'border-[#e2dcee] bg-white dark:border-[#3a2d4f] dark:bg-[#1b1526]'
   }`;

/** One row of 0 to 5+ chips. */
export function CountChips({
   label,
   hint,
   value,
   onPick,
   testId,
   upTo = 5
}: {
   label: string;
   hint?: string;
   value: number | null;
   onPick: (n: number) => void;
   testId?: string;
   /** The highest number to pick; the chips keep their size. */
   upTo?: number;
}) {
   return (
      <div className="flex flex-col gap-2" data-testid={testId}>
         <span className={labelClass}>
            {label}
            {hint ? <span className="block text-[12px] font-semibold text-[#8c7fa3]">{hint}</span> : null}
         </span>
         <div aria-label={label} className="grid grid-cols-6 gap-2" role="radiogroup">
            {COUNTS.filter((n) => n <= upTo).map((n) => (
               <button
                  aria-checked={value === n}
                  className={`h-12 rounded-[14px] border-2 text-[18px] font-extrabold text-[#3b2f4a] dark:text-[#f5f0ff] ${chipClass(value === n)}`}
                  key={n}
                  onClick={() => onPick(n)}
                  role="radio"
                  type="button"
               >
                  {n === 5 ? '5+' : n}
               </button>
            ))}
         </div>
      </div>
   );
}

import type { LocaleCode } from '@/i18n/translations';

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
   testId
}: {
   label: string;
   hint?: string;
   value: number | null;
   onPick: (n: number) => void;
   testId?: string;
}) {
   return (
      <div className="flex flex-col gap-2" data-testid={testId}>
         <span className={labelClass}>
            {label}
            {hint ? <span className="block text-[12px] font-semibold text-[#8c7fa3]">{hint}</span> : null}
         </span>
         <div aria-label={label} className="grid grid-cols-6 gap-2" role="radiogroup">
            {COUNTS.map((n) => (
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

import type { RepaySource } from '@/lib/quickQuestions';
import { REPAY_SOURCE_OPTIONS, REPAY_SOURCE_SUBTITLE, REPAY_SOURCE_TITLE } from '@/lib/repaySourceCopy';
import { CONNECT_HIPPOS } from '@/views/dashboard/components/connectKit';

// One required single-tap card before the paid screen, after a loan is repaid before its 2nd half (see
// @/lib/repaySourceCopy). The payment is already confirmed; a tap hands the answer back and the paid
// screen follows at once (Repay saves it in the background). Two columns so all six fit one 320×568 screen.
export default function RepaySourceCard({ onPick }: { onPick: (source: RepaySource) => void }) {
   return (
      <main
         className="repay-page min-h-screen bg-[#fffaf0] px-4 pb-24 pt-5 text-[#2b2116] dark:bg-[#100d17] dark:text-[#f5efe3]"
         data-step="repay-source"
      >
         <div className="mx-auto flex w-full max-w-[440px] flex-col items-center gap-3 text-center">
            <img src={CONNECT_HIPPOS.approved} alt="" aria-hidden="true" className="h-[72px] w-auto select-none" draggable={false} />
            <h1 className="text-[24px] font-extrabold leading-[28px] tracking-[-0.02em]">{REPAY_SOURCE_TITLE}</h1>
            <p className="text-[15px] leading-[20px] text-[#7b6b8c] dark:text-[#b9abcc]">{REPAY_SOURCE_SUBTITLE}</p>
            <div className="mt-2 grid w-full grid-cols-2 gap-2" role="radiogroup" aria-label={REPAY_SOURCE_TITLE}>
               {REPAY_SOURCE_OPTIONS.map((o) => (
                  <button
                     aria-checked={false}
                     className="flex min-h-[56px] w-full items-center justify-center rounded-[14px] border-2 border-[#e2dcee] bg-white px-3 text-center text-[15px] font-semibold leading-[19px] text-[#3b2f4a] active:border-[#6b55f7] active:bg-[#f3efff] dark:border-[#3a2d4f] dark:bg-[#1b1526] dark:text-[#f5f0ff]"
                     key={o.value}
                     onClick={() => onPick(o.value)}
                     role="radio"
                     type="button"
                  >
                     {o.label}
                  </button>
               ))}
            </div>
         </div>
      </main>
   );
}

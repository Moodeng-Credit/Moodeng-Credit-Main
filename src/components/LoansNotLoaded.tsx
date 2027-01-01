import { PrimaryButton } from '@/views/dashboard/components/connectKit';

/** Their loans did not come (no signal, our server down). Never "no loans" or "nothing to pay": we do not know that. */
export default function LoansNotLoaded({ onRetry }: { onRetry: () => void }) {
   return (
      <div className="flex flex-col gap-4 rounded-[20px] bg-white px-5 py-6 text-center dark:bg-[#1a1524]" data-testid="loans-not-loaded" role="alert">
         <div>
            <p className="text-[20px] font-bold leading-[25px] text-[#3b2f4a] dark:text-[#f5f0ff]">We could not load your loans</p>
            <p className="mt-1 text-[16px] leading-[22px] text-[#594d65] dark:text-[#d9cfe8]">Check your internet, then try again.</p>
         </div>
         <PrimaryButton onClick={onRetry}>Try again</PrimaryButton>
      </div>
   );
}

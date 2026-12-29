import { Check } from 'lucide-react';

/**
 * "Copy" next to the Messenger code. It stays "Copied" once the code is on their phone: before, the word went away after
 * two seconds, people thought it had not worked and tapped again and again (George, 2026-12-29). Another tap still copies.
 */
export default function CopyCodeButton({ className, copied, onCopy }: { className: string; copied: boolean; onCopy: () => void }) {
   return (
      <button
         className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-[13px] font-bold ${
            copied ? 'border-[#2f9e44] bg-[#eafbef] text-[#1f7a33] dark:bg-[#12301e] dark:text-[#8be0a4]' : className
         }`}
         data-copied={copied || undefined}
         onClick={onCopy}
         type="button"
      >
         {copied ? <Check aria-hidden="true" className="size-4" strokeWidth={3} /> : null}
         {copied ? 'Copied' : 'Copy'}
      </button>
   );
}

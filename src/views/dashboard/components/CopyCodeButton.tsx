import { Check } from 'lucide-react';

/**
 * "Copy" next to the Messenger code. It stays "Copied" once the code is on their phone: before, the word went away after
 * two seconds, people thought it had not worked and tapped again and again (George, 2026-12-29). Another tap still copies.
 * Quiet once copied, and never green: green on this screen means "connected", and the next move is the blue button.
 */
export default function CopyCodeButton({ className, copied, onCopy }: { className: string; copied: boolean; onCopy: () => void }) {
   return (
      <button
         className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-lg border px-3 py-2 text-[13px] font-bold ${
            copied ? 'border-[#ddd6ee] bg-white text-[#6b5b86]' : className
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

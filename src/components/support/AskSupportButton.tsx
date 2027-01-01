import { type JSX } from 'react';

import { MessageCircle } from 'lucide-react';

import { openSupportChat } from '@/lib/support/liveChat';

// Inline "message the team" trigger. Drop it next to an error or a friction point; on tap it opens our Messenger
// chat (openSupportChat). Where the link can carry it, `topic` is already written in the person's message box, but
// they still press Send themselves: keep labels phrased as "message us about X", never "we've sent your question".

interface AskSupportButtonProps {
   label: string;
   /** What they need help with, as they would write it: it can end up in their own message box. */
   topic?: string;
   variant?: 'chip' | 'link';
   className?: string;
}

export default function AskSupportButton({ label, topic, variant = 'chip', className = '' }: AskSupportButtonProps): JSX.Element {
   const onClick = () => openSupportChat(topic);

   if (variant === 'link') {
      return (
         <button
            type="button"
            onClick={onClick}
            className={`inline-flex items-center gap-1 text-[13px] font-semibold text-[#6c3fe0] underline-offset-2 hover:underline dark:text-[#d8c2ff] ${className}`}
         >
            {label}
            <span aria-hidden="true">→</span>
         </button>
      );
   }

   return (
      <button
         type="button"
         onClick={onClick}
         className={`inline-flex items-center gap-2 rounded-full border border-[#e6ddf6] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#6c3fe0] transition-colors hover:bg-[#f3effe] dark:border-[#40354F] dark:bg-[#1e1730] dark:text-[#d8c2ff] dark:hover:bg-[#281b35] ${className}`}
      >
         <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#f3effe] dark:bg-[#281b35]">
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
         </span>
         {label}
      </button>
   );
}

import { openSupportChat } from '@/lib/support/liveChat';
import { ICON_MASK_BASE } from '@/views/support/constants';

export default function NeedMoreHelp() {
   // "Get In Touch" is the main way to a person on /support: our Messenger chat, the same one /help opens.
   return (
      <div className="flex w-full flex-col gap-md-2">
         <div className="bg-md-primary-100 rounded-md-input flex items-start gap-md-1 w-full overflow-hidden">
            <div className="flex h-[160px] w-[131px] shrink-0 items-end justify-center pb-md-2">
               <img src="/hippos/thinking.png" alt="" className="h-[150px] w-auto object-contain object-bottom" />
            </div>
            <div className="flex-1 min-w-0 flex flex-col gap-md-1 p-md-3 self-stretch">
               <p className="text-md-h5 font-semibold text-md-heading">Need more help?</p>
               <p className="text-md-b2 text-md-neutral-1200">Message the team and a real person will reply on Messenger.</p>
               <button
                  type="button"
                  onClick={() => openSupportChat()}
                  className="bg-md-primary-1200 rounded-md-lg flex items-center justify-center gap-md-1 px-md-4 py-md-2 self-start transition-all duration-150 hover:brightness-105 active:scale-[0.97] active:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-md-primary-1200"
               >
                  <span className="text-md-b1 font-semibold text-md-neutral-100">Get In Touch</span>
                  <div
                     className="w-6 h-6 bg-md-neutral-100"
                     style={{
                        ...ICON_MASK_BASE,
                        WebkitMaskImage: "url('/icons/chevron-right.svg')",
                        maskImage: "url('/icons/chevron-right.svg')"
                     }}
                  />
               </button>
            </div>
         </div>
      </div>
   );
}

import { EXCUSE_COPY, EXCUSE_LIST, excuseAnswer, type ExcuseId, type ExcuseLang, EXCUSES } from '@/lib/videoExcuses';
import { GhostButton, PrimaryButton } from '@/views/dashboard/components/connectKit';

/**
 * "I can't record this", on the sign-up intro and the loan request's video questions: we say that we need the video,
 * they tap the reason, and get the one thing to do instead. No skip (the rule: src/lib/videoExcuses.ts).
 */
export default function VideoExcuseHelp({
   lang,
   picked,
   onPick,
   onRecord
}: {
   lang: ExcuseLang;
   /** 'list' = the reasons; else the answer to the one they tapped. */
   picked: 'list' | ExcuseId;
   onPick: (id: 'list' | ExcuseId) => void;
   /** Back to the record button. */
   onRecord: () => void;
}) {
   if (picked === 'list')
      return (
         <div className="flex flex-col gap-3" data-testid="video-excuses">
            <p className="text-[18px] font-bold leading-[24px] text-[#3b2f4a] dark:text-[#f5f0ff]">{EXCUSE_COPY.need[lang]}</p>
            <div className="flex flex-col gap-2.5">
               {EXCUSE_LIST.talk.map((id) => (
                  <button
                     className="min-h-[52px] w-full rounded-[16px] border-2 border-[#e5ddf0] bg-white px-4 py-3 text-left text-[16px] font-bold leading-[20px] text-[#3b2f4a] transition-colors duration-150 hover:border-[#6b55f7] dark:border-[#3a2d4f] dark:bg-[#171021] dark:text-[#f5f0ff]"
                     data-id={id}
                     key={id}
                     onClick={() => onPick(id)}
                     type="button"
                  >
                     {EXCUSES[id].label[lang]}
                  </button>
               ))}
            </div>
            <PrimaryButton onClick={onRecord}>{EXCUSE_COPY.record[lang]}</PrimaryButton>
         </div>
      );
   return (
      <div className="flex flex-col gap-3" data-testid="video-excuse-answer">
         <p
            className="rounded-[18px] bg-[#f8f1ff] px-4 py-4 text-[18px] font-bold leading-[25px] text-[#3b2f4a] dark:bg-[#221a31] dark:text-[#f5f0ff]"
            role="status"
         >
            {excuseAnswer(picked, 'talk', lang)}
         </p>
         <PrimaryButton onClick={onRecord}>{EXCUSE_COPY.record[lang]}</PrimaryButton>
         <GhostButton onClick={() => onPick('list')}>{EXCUSE_COPY.other[lang]}</GhostButton>
      </div>
   );
}

import { useSearchParams } from 'react-router-dom';

import NextStepCard from '@/components/NextStepCard';

import IntakeEnd from '@/app/screen/intake/IntakeEnd';
import WaitingCard from '@/app/screen/WaitingCard';
import type { InfoNeeded } from '@/lib/infoNeeded';
import { nextStepCard } from '@/lib/nextStepModel';
import { isNextStepSample, NEXT_STEP_SAMPLE_IDS, NEXT_STEP_SAMPLE_NOW, NEXT_STEP_SAMPLES } from '@/lib/nextStepSamples';

// /next-step-preview (dev only): every state of the "next step" card. Made-up people, no calls.
//   ?only=reading   one state · ?lang=fil · ?again=1 had a loan before · ?unread=1 nobody has read their paper yet
//   ?screen=waiting the screen after the interview, in the state ?only= names (default: just sent)
//   ?screen=held    the "a person will look at this" end screen
const NOTHING: InfoNeeded = { amount: null, token: null, items: [], locked: null, lockedLink: null };
const ASKED: InfoNeeded = {
   amount: null,
   token: 'sample',
   items: [{ label: 'Who pays you each month?', hint: null, kind: 'question' }],
   locked: null,
   lockedLink: null
};
const WAITING_CARD = 'flex flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card';
const noop = () => undefined;

export default function NextStepPreview() {
   const [params] = useSearchParams();
   const language = params.get('lang') === 'fil' ? 'fil' : 'en';
   const only = params.get('only');
   const screen = params.get('screen');

   if (screen === 'held') {
      return (
         <main className="dashboard-v2 min-h-screen bg-[#F8F4FC] px-5 py-5 dark:bg-[#0f0b18]">
            <div className="mx-auto max-w-[440px]">
               <IntakeEnd
                  finish={{ notYet: false, notYetReason: null }}
                  locale={language}
                  onDone={noop}
                  view={{ outcome: 'held', start: null, notYetReason: null }}
               />
            </div>
         </main>
      );
   }
   if (screen === 'waiting') {
      const asked = only === 'answer_question';
      return (
         <main className="dashboard-v2 min-h-screen bg-[#F8F4FC] px-5 py-5 dark:bg-[#0f0b18]">
            <div className="mx-auto max-w-[440px]">
               <WaitingCard
                  className={WAITING_CARD}
                  language={language}
                  preview={asked ? ASKED : NOTHING}
                  previewNext={isNextStepSample(only) ? NEXT_STEP_SAMPLES[only] : { on: false }}
               />
            </div>
         </main>
      );
   }

   return (
      <main className="dashboard-v2 min-h-screen bg-[#F8F4FC] px-5 py-5 dark:bg-[#0f0b18]">
         <div className="mx-auto flex max-w-[440px] flex-col gap-6">
            {NEXT_STEP_SAMPLE_IDS.filter((id) => !only || id === only).map((id) => {
               // A verified person's "Request a loan" is the dial's own button: here every state is shown.
               const card = nextStepCard(NEXT_STEP_SAMPLES[id], {
                  now: NEXT_STEP_SAMPLE_NOW,
                  again: params.get('again') === '1',
                  papersUnread: params.get('unread') === '1'
               });
               return (
                  <section className="flex flex-col gap-2" data-state={id} key={id}>
                     <p className="text-[12px] font-semibold text-[#70617F] dark:text-[#A89BB8]">{id}</p>
                     {card ? <NextStepCard card={card} language={language} timeZone="Asia/Manila" where="preview" /> : <p>no card</p>}
                  </section>
               );
            })}
         </div>
      </main>
   );
}

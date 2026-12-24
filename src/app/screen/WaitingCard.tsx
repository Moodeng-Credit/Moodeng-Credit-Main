import { InfoNeededRows, PdfOpenedLine, useInfoNeeded } from '@/components/InfoNeeded';

import { type InfoNeeded, infoNeededCount } from '@/lib/infoNeeded';
import { CONNECT_HIPPOS, ConnectHero, GhostButton } from '@/views/dashboard/components/connectKit';

/** After the pre-screening: nothing to do but wait, unless the team asked them something (New applicants → Ask them). */
export default function WaitingCard({ className, language, preview }: { className: string; language: 'en' | 'fil'; preview?: InfoNeeded }) {
   const { info, refresh, pdfOpened, onOpened } = useInfoNeeded(true, preview);
   const asked = info && infoNeededCount(info) ? info : null;
   return (
      <div className={className}>
         <ConnectHero
            image={asked ? CONNECT_HIPPOS.hello : CONNECT_HIPPOS.waiting}
            subtitle={
               asked
                  ? 'Your application is waiting, not rejected. Please answer below, so the team can decide.'
                  : 'We’ll message you on Messenger, usually within a day. You don’t need to do anything until then.'
            }
            title={asked ? 'We need your answer' : 'Thanks! The team is looking at your answers'}
         />
         {pdfOpened ? <PdfOpenedLine language={language} /> : null}
         {asked ? <InfoNeededRows info={asked} language={language} onDone={() => void refresh()} onOpened={onOpened} /> : null}
         <a className="block" href="/dashboard">
            <GhostButton>Look around meanwhile</GhostButton>
         </a>
      </div>
   );
}

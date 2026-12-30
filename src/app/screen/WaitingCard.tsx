import CheckSteps from '@/components/CheckSteps';
import { InfoNeededRows, PdfOpenedLine, useInfoNeeded } from '@/components/InfoNeeded';
import '@/components/nextStep.css';
import { NextStepButton, NextStepNames, NextStepTurn, useNextStepShown } from '@/components/NextStepCard';
import BenchScene from '@/components/waiting/BenchScene';
import { WAIT_FILMS } from '@/components/waiting/waitFilms';

import { useNextStep } from '@/hooks/useNextStep';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { trackNextStepTap } from '@/lib/analytics/nextStepEvents';
import { checkProgress } from '@/lib/checkProgress';
import { type InfoNeeded, infoNeededCount } from '@/lib/infoNeeded';
import { nextStepLocale, nextStepWords } from '@/lib/nextStepCopy';
import { type MyNextStep, nextStepCard, waitingScreenCard } from '@/lib/nextStepModel';
import { CONNECT_HIPPOS, ConnectHero, GhostButton } from '@/views/dashboard/components/connectKit';
import { RequestHelp } from '@/views/dashboard/components/RequestStatusCard';

/**
 * After the pre-screening. It says where they are in the same words as the "next step" card on home
 * (public.my_next_step): with us and nothing to do (and since when), or the one thing we wait for from them, by name,
 * with its button. Before, every state here read "The team is looking at your answers", and people came back again and
 * again to learn nothing. "Message us" is always one tap away.
 */
export default function WaitingCard({
   className,
   language,
   preview,
   previewNext
}: {
   className: string;
   language: 'en' | 'fil';
   preview?: InfoNeeded;
   /** Previews and tests: the server's next step, given (no call is made). */
   previewNext?: MyNextStep;
}) {
   const { info, refresh, pdfOpened, onOpened } = useInfoNeeded(true, preview);
   // Only signed-in people reach this screen; the server answers "off" for anyone else.
   const next = useNextStep(preview && !previewNext ? null : 'me', previewNext);
   const wanted = info && infoNeededCount(info) ? info : null;
   const known = nextStepCard(next.read);
   const card = waitingScreenCard(known, wanted);
   // They told us they can't get it: our turn, so the rows that ask for it again stay away.
   const asked = card.step === 'cannot_get' ? null : wanted;
   const words = nextStepWords(card, language, undefined, nextStepLocale(language, useOptionalLocalization()?.locale));
   // Counted only once both answers are in: before that the screen shows its plain words, not their real stage.
   useNextStepShown(next.read?.on && info !== undefined ? card : null, 'waiting');
   // The film and the steps say only what the server told us (`known`), never the plain words shown before it answered.
   const progress = card === known ? checkProgress(known) : null;
   // Not answered yet: the same room with the picture this screen always had, so nothing jumps when the answer comes.
   const asking = next.read === undefined && !wanted;
   return (
      <div className={`ns-scope ${className}`} data-step={card.step} data-testid="waiting-card">
         <ConnectHero
            scene={
               progress || asking ? (
                  <BenchScene
                     film={progress ? WAIT_FILMS[progress.film === 'read' ? 'benchRead' : 'benchDecide'] : null}
                     still={CONNECT_HIPPOS.waiting}
                  />
               ) : undefined
            }
            image={card.turn === 'you' ? CONNECT_HIPPOS.hello : card.turn === 'none' ? CONNECT_HIPPOS.missed : CONNECT_HIPPOS.waiting}
            subtitle={
               words.more ? (
                  <>
                     {words.line} {words.more}
                  </>
               ) : (
                  words.line
               )
            }
            title={words.title}
         />
         {progress?.now ? <CheckSteps now={progress.now} /> : null}
         <NextStepTurn card={card} language={language} />
         {pdfOpened ? <PdfOpenedLine language={language} /> : null}
         {asked ? (
            <InfoNeededRows
               gold
               info={asked}
               language={language}
               onDone={() => void refresh()}
               onOpened={onOpened}
               onSend={() => trackNextStepTap(card, 'waiting')}
            />
         ) : words.action ? (
            <>
               <NextStepNames card={card} language={language} />
               <NextStepButton card={card} label={words.action} where="waiting" />
            </>
         ) : null}
         {words.help || card.turn === 'none' ? <RequestHelp language={language} source="waiting" /> : null}
         <a className="block" href="/dashboard">
            <GhostButton>Look around meanwhile</GhostButton>
         </a>
      </div>
   );
}

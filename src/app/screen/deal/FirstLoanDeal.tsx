import { useEffect, useRef, useState } from 'react';

import AgreementCard from '@/app/screen/deal/AgreementCard';
import FirstLoanCard from '@/app/screen/deal/FirstLoanCard';
import { trackPrescreenStep } from '@/lib/analytics/prescreenSteps';
import { type Deal, type DealLang, type DealSign, signDeal } from '@/lib/firstLoanDeal';

/** One small picture a group of the agreement, in its order: what I send, my promise, what Moodeng does, the loan. */
// One Moodeng a row, drawn together so they match: handing in her papers, her promise, keeping them safe, the loan.
const PICTURES = [
   '/intake-interview/agree-send.webp',
   '/intake-interview/agree-promise.webp',
   '/intake-interview/agree-safe.webp',
   '/intake-interview/agree-loan.webp'
];

/** The loan card, then the agreement they sign, then the papers (src/lib/firstLoanDeal.ts). */
export default function FirstLoanDeal({
   deal,
   lang,
   onDone,
   onBack,
   sign = signDeal
}: {
   deal: Deal;
   lang: DealLang;
   onDone: () => void;
   onBack: () => void;
   sign?: (name: string, lang: DealLang) => Promise<DealSign>;
}) {
   const [step, setStep] = useState<'card' | 'agreement'>('card');
   const failed = useRef(0);
   useEffect(() => {
      window.scrollTo(0, 0);
      trackPrescreenStep(step === 'card' ? 'first_loan' : 'papers_agreement');
   }, [step]);
   // The phone's own Back on the agreement goes to the card, not out of the page.
   useEffect(() => {
      if (step !== 'agreement') return undefined;
      window.history.pushState({ deal: true }, '');
      const onPop = () => setStep('card');
      window.addEventListener('popstate', onPop);
      return () => window.removeEventListener('popstate', onPop);
   }, [step]);

   const onSign = async (typed: string, typedLang: DealLang): Promise<DealSign> => {
      const result = await sign(typed, typedLang);
      if (result.ok || result.problem === 'name') return result;
      // One retry is shown; a second failure on our side lets them go on. It is asked again next time.
      failed.current += 1;
      trackPrescreenStep('papers_agreement_failed', { times: failed.current });
      return failed.current > 1 ? { ok: true } : result;
   };

   if (step === 'card') return <FirstLoanCard lang={lang} onBack={onBack} onNext={() => setStep('agreement')} rate={deal.rate} />;
   return (
      <AgreementCard
         initialLang={lang}
         onBack={() => setStep('card')}
         onSign={onSign}
         onSigned={() => {
            trackPrescreenStep(failed.current > 1 ? 'papers_agreement_let_through' : 'papers_agreement_signed');
            onDone();
         }}
         pictures={PICTURES}
         text={deal.text}
      />
   );
}

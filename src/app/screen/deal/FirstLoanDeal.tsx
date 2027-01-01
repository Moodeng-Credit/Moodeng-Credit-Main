import { useEffect, useRef } from 'react';

import AgreementCard from '@/app/screen/deal/AgreementCard';
import FirstLoanPrice from '@/app/screen/deal/FirstLoanPrice';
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

/** What the first loan costs and the agreement they sign, on one screen; then the papers (src/lib/firstLoanDeal.ts). */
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
   const failed = useRef(0);
   useEffect(() => {
      window.scrollTo(0, 0);
      // What the loan costs and the agreement are one screen now: both steps are counted when it is shown, so the numbers go on.
      // The agreement last: that is the screen they are on.
      trackPrescreenStep('first_loan');
      trackPrescreenStep('papers_agreement');
   }, []);

   const onSign = async (typed: string, typedLang: DealLang): Promise<DealSign> => {
      const result = await sign(typed, typedLang);
      if (result.ok || result.problem === 'name') return result;
      // One retry is shown; a second failure on our side lets them go on. It is asked again next time.
      failed.current += 1;
      trackPrescreenStep('papers_agreement_failed', { times: failed.current });
      return failed.current > 1 ? { ok: true } : result;
   };

   return (
      <AgreementCard
         initialLang={lang}
         onBack={onBack}
         onSign={onSign}
         onSigned={() => {
            trackPrescreenStep(failed.current > 1 ? 'papers_agreement_let_through' : 'papers_agreement_signed');
            onDone();
         }}
         pictures={PICTURES}
         text={deal.text}
         top={{ en: <FirstLoanPrice lang="en" rate={deal.rate} />, fil: <FirstLoanPrice lang="fil" rate={deal.rate} /> }}
      />
   );
}

import { type ReactNode, useLayoutEffect } from 'react';

import AboutYouStep from '@/components/aboutYou/AboutYouStep';
import HouseholdPledgeStep from '@/components/aboutYou/HouseholdPledgeStep';
import Loading from '@/components/Loading';
import PrivacyConsentCard from '@/components/privacy/PrivacyConsentCard';

import { type FirstQuestion, useFirstQuestions } from '@/hooks/useFirstQuestions';

import { usePrivacyConsent } from '@/lib/privacyConsent';

/** Where somebody met the questions, for the count. */
export type FirstQuestionsPlace = 'connect' | 'verify' | 'wallet' | 'screen' | 'loan_form';

const toTop = () => {
   if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
};

export function FirstQuestionStep({
   step,
   where,
   onDone
}: {
   step: Exclude<FirstQuestion, null>;
   where: FirstQuestionsPlace;
   onDone: (question: 'about' | 'pledge') => void;
}) {
   // Each one, and the page after them, starts at its top: a small phone kept the scroll of the one before, and the heading was out of sight.
   useLayoutEffect(() => {
      toTop();
      return toTop;
   }, [step]);
   // Most agreed on sign-up. Somebody whose account was made another way agrees before the first question.
   const privacy = usePrivacyConsent();
   if (step === 'wait') return <Loading />;
   if (privacy.needed) {
      return (
         <PrivacyConsentCard onDone={privacy.done} version={privacy.version} where={where === 'loan_form' ? 'loan_request' : 'prescreen'} />
      );
   }
   return step === 'about' ? (
      <AboutYouStep onDone={() => onDone('about')} where={where} />
   ) : (
      <HouseholdPledgeStep onDone={() => onDone('pledge')} where={where} />
   );
}

/** A page a new borrower only gets to after "About you" and "Just you" (src/hooks/useFirstQuestions.ts). */
export default function FirstQuestions({ where, children }: { where: FirstQuestionsPlace; children: ReactNode }) {
   const { step, done } = useFirstQuestions();
   return step === null ? children : <FirstQuestionStep onDone={done} step={step} where={where} />;
}

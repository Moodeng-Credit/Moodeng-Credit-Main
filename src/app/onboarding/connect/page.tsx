import FirstQuestions from '@/components/aboutYou/FirstQuestions';

import ConnectBeforeKyc from '@/views/onboarding/ConnectBeforeKyc';

/** A new borrower's first step: "About you" and "Just you" once, then Messenger, the interview and the call. */
export default function ConnectBeforeKycPage() {
   return (
      <FirstQuestions where="connect">
         <ConnectBeforeKyc />
      </FirstQuestions>
   );
}

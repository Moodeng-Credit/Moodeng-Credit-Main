import FirstQuestions from '@/components/aboutYou/FirstQuestions';

import VerifyFirst from '@/views/onboarding/VerifyFirst';

export default function VerifyFirstPage() {
   return (
      <FirstQuestions where="verify">
         <VerifyFirst />
      </FirstQuestions>
   );
}

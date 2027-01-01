import FirstQuestions from '@/components/aboutYou/FirstQuestions';

import ConnectWallet from '@/views/onboarding/ConnectWallet';

export default function WalletConnectPage() {
   return (
      <FirstQuestions where="wallet">
         <ConnectWallet />
      </FirstQuestions>
   );
}

import AgreementCard from '@/app/screen/deal/AgreementCard';
import type { DealLang } from '@/app/screen/deal/dealCopy';
import type { DealSign } from '@/lib/firstLoanDeal';
import type { PartnerRules } from '@/lib/partnerRules';

// The partner rules on the same sheet of paper borrowers sign (AgreementCard), with its own title and button.
// FIL: native check
const TITLE: Record<DealLang, string> = { en: 'Partner rules', fil: 'Mga patakaran para sa partner' };
const BUTTON: Record<DealLang, string> = { en: 'Sign', fil: 'Pumirma' };

export default function PartnerRulesCard({
   rules,
   locale,
   onSign,
   onSigned,
   onBack
}: {
   rules: PartnerRules;
   locale: string;
   onSign: (name: string, lang: DealLang) => Promise<DealSign>;
   onSigned: () => void;
   onBack: () => void;
}) {
   return (
      <AgreementCard
         button={BUTTON}
         initialLang={locale === 'fil' ? 'fil' : 'en'}
         onBack={onBack}
         onSign={onSign}
         onSigned={onSigned}
         text={rules}
         title={TITLE}
      />
   );
}

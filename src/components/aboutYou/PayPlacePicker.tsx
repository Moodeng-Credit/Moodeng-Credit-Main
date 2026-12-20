import { ChoiceChips, NameBox } from '@/components/aboutYou/moneyParts';

import { isAccountName, PAY_BANKS, type PayWhere } from '@/lib/payRoute';

// "Where does your pay arrive?": GCash, Maya, a bank by name, or cash. On the "How do you get paid?" card, and again
// under the papers row when they picked the wrong one (PayAccountChange).
// FIL: NEEDS A NATIVE SPEAKER CHECK.
const COPY = {
   en: {
      where: 'Where does your pay arrive?',
      whereHint: 'The first place it lands.',
      places: { gcash: 'GCash', maya: 'Maya', bank: 'Bank', cash: 'Cash' },
      bank: 'Which bank?',
      otherBank: 'Another one',
      bankName: 'Name of the bank or app',
      bankBad: 'Type its real name.'
   },
   fil: {
      where: 'Saan pumapasok ang sahod mo?',
      whereHint: 'Kung saan ito unang dumarating.',
      places: { gcash: 'GCash', maya: 'Maya', bank: 'Bangko', cash: 'Cash' },
      bank: 'Anong bangko?',
      otherBank: 'Iba pa',
      bankName: 'Pangalan ng bangko o app',
      bankBad: 'I-type ang totoong pangalan nito.'
   }
};

const OTHER = 'other';
export type PayPlace = { where: PayWhere | null; bank: string | null; bankText: string };
export const NO_PLACE: PayPlace = { where: null, bank: null, bankText: '' };
/** The bank or app by name; null for GCash, Maya and cash. Pure. */
export const placeAccount = (p: PayPlace): string | null => (p.where !== 'bank' ? null : p.bank === OTHER ? p.bankText.trim() : p.bank);
/** They typed something that is no bank's name. Pure. */
export const placeBad = (p: PayPlace): boolean => p.where === 'bank' && p.bank === OTHER && !isAccountName(p.bankText);
/** Picked, down to the bank. Pure. */
export const placeReady = (p: PayPlace): boolean => p.where != null && (p.where !== 'bank' || Boolean(placeAccount(p)));

export function PayPlacePicker({
   value,
   onChange,
   options,
   tried,
   lang,
   notBank,
   ask
}: {
   value: PayPlace;
   onChange: (next: PayPlace) => void;
   options: readonly PayWhere[];
   /** They pressed the button: say what is wrong with the typed name. */
   tried: boolean;
   lang: 'en' | 'fil';
   /** A bank left out of the list: the one they say it is not. */
   notBank?: string;
   /** Another question and hint above the places (a client abroad: "Where do you take it out?"). Default: today's. */
   ask?: { label: string; hint: string };
}) {
   const copy = COPY[lang];
   return (
      <>
         <ChoiceChips
            hint={ask?.hint ?? copy.whereHint}
            label={ask?.label ?? copy.where}
            onPick={(where) => onChange({ ...value, where })}
            options={options.map((id) => ({ id, text: copy.places[id] }))}
            testId="pay-route-where"
            value={value.where}
         />
         {value.where === 'bank' ? (
            <ChoiceChips
               label={copy.bank}
               onPick={(bank) => onChange({ ...value, bank })}
               options={[
                  ...PAY_BANKS.filter((b) => b !== notBank).map((b) => ({ id: b as string, text: b })),
                  { id: OTHER, text: copy.otherBank }
               ]}
               testId="pay-route-bank"
               value={value.bank}
            />
         ) : null}
         {value.where === 'bank' && value.bank === OTHER ? (
            <NameBox
               bad={tried && placeBad(value) ? copy.bankBad : null}
               label={copy.bankName}
               maxLength={40}
               onChange={(bankText) => onChange({ ...value, bankText })}
               testId="pay-route-bank-name"
               value={value.bankText}
            />
         ) : null}
      </>
   );
}

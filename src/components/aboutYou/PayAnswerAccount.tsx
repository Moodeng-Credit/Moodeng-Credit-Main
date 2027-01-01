import { useEffect, useRef, useState } from 'react';

import { PAY_BANKS } from '@/lib/payRoute';
import { namePayAccount } from '@/lib/payAnswerAccount';

import { NO_PLACE, type PayPlace, PayPlacePicker, placeAccount, placeBad, placeReady } from '@/components/aboutYou/PayPlacePicker';

const PLACES = ['gcash', 'maya', 'bank'] as const;
const OTHER = 'other';
// FIL: NEEDS A NATIVE SPEAKER CHECK. The other languages read the English, translated on the page (the same words as PayPlacePicker).
const COPY = {
   en: { where: 'Where does your pay arrive?', bank: 'Which bank?', other: 'Another one', name: 'Name of the bank or app', places: { gcash: 'GCash', maya: 'Maya', bank: 'Bank' } },
   fil: { where: 'Saan pumapasok ang sahod mo?', bank: 'Anong bangko?', other: 'Iba pa', name: 'Pangalan ng bangko o app', places: { gcash: 'GCash', maya: 'Maya', bank: 'Bangko' } }
};
/** A typed name is saved once she stops typing. */
const TYPED_MS = 700;

/**
 * Under "It's in another account": which one, in one tap. Saved by itself, no button: the next thing on the card is the photo. `scene` = inside the
 * interview's own look (iv.css), which is light in dark mode too; else the income card's look.
 */
export default function PayAnswerAccount({ lang, scene = false }: { lang: 'en' | 'fil'; scene?: boolean }) {
   const [place, setPlace] = useState<PayPlace>(NO_PLACE);
   const saved = useRef('');
   const copy = COPY[lang];
   useEffect(() => {
      if (!placeReady(place) || placeBad(place) || !place.where) return undefined;
      const { where } = place;
      const account = placeAccount(place);
      const key = `${where}:${account ?? ''}`;
      if (saved.current === key) return undefined;
      const timer = window.setTimeout(
         () => {
            saved.current = key;
            void namePayAccount(where, account);
         },
         place.bank === OTHER ? TYPED_MS : 0
      );
      return () => window.clearTimeout(timer);
   }, [place]);

   if (!scene)
      return (
         <div className="ph-no-capture flex flex-col gap-3" data-clarity-mask="true" data-testid="pay-answer-account">
            <PayPlacePicker lang={lang} onChange={setPlace} options={PLACES} tried={false} value={place} />
         </div>
      );
   const row = <T extends string>(label: string, options: ReadonlyArray<{ id: T; text: string }>, on: T | null, pick: (id: T) => void, wide = false) => (
      <div className="cnt rise">
         <span>{label}</span>
         <div aria-label={label} className={wide ? 'cnts two' : 'cnts three'} role="group">
            {options.map((o) => (
               <button aria-pressed={on === o.id} key={o.id} onClick={() => pick(o.id)} type="button">
                  {o.text}
               </button>
            ))}
         </div>
      </div>
   );
   return (
      <div className="ph-no-capture acct" data-clarity-mask="true" data-testid="pay-answer-account">
         {row(copy.where, PLACES.map((id) => ({ id, text: copy.places[id] })), place.where as (typeof PLACES)[number] | null, (where) => setPlace({ ...place, where }))}
         {place.where === 'bank'
            ? row(
                 copy.bank,
                 // Picked: only that one stays, so the photo button is near again. Tapped once more, all of them are back.
                 [...PAY_BANKS.map((b) => ({ id: b as string, text: b as string })), { id: OTHER, text: copy.other }].filter((b) => !place.bank || b.id === place.bank),
                 place.bank,
                 (bank) => setPlace({ ...place, bank: bank === place.bank ? null : bank }),
                 true
              )
            : null}
         {place.where === 'bank' && place.bank === OTHER ? (
            <input
               aria-label={copy.name}
               autoComplete="off"
               className="field rise"
               maxLength={40}
               onChange={(e) => setPlace({ ...place, bankText: e.target.value })}
               placeholder={copy.name}
               value={place.bankText}
            />
         ) : null}
      </div>
   );
}

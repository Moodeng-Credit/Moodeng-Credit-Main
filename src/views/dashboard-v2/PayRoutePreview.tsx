import { useState } from 'react';

import { useSearchParams } from 'react-router-dom';

import KeptPromisesStep from '@/components/aboutYou/KeptPromisesStep';
import PayRouteStep from '@/components/aboutYou/PayRouteStep';
import PayStep from '@/components/aboutYou/PayStep';

import { otherCurrency } from '@/lib/payCurrency';

/**
 * Dev only: the "How do you get paid?" card, no account and no calls. ?from=2026-11-30 opens the last screen,
 * &lang=fil for Filipino, &currency=JPY for someone in Japan, &card=pay for the "Your pay" card, &card=kept for "What you keep up". Made-up numbers.
 */
export default function PayRoutePreview() {
   const [params] = useSearchParams();
   const [done, setDone] = useState(false);
   const currency = otherCurrency(params.get('currency'));
   if (!done && params.get('card') === 'pay') return <PayStep offered={currency} onDone={() => setDone(true)} />;
   if (!done && params.get('card') === 'kept')
      return <KeptPromisesStep onDone={() => setDone(true)} preview={{ lang: params.get('lang') === 'fil' ? 'fil' : 'en' }} />;
   if (done) return <p className="p-8 text-center text-lg font-bold">Done: the loan form opens here.</p>;
   return (
      <PayRouteStep
         onDone={() => setDone(true)}
         preview={{
            state: { show: true, net: 18000, days: [30], currency },
            from: params.get('from'),
            lang: params.get('lang') === 'fil' ? 'fil' : 'en'
         }}
      />
   );
}

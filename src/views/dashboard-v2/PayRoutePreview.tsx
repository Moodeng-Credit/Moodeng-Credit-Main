import { useState } from 'react';

import { useSearchParams } from 'react-router-dom';

import PayRouteStep from '@/components/aboutYou/PayRouteStep';

/**
 * Dev only: the "How do you get paid?" card, no account and no calls. ?from=2026-11-30 opens the last screen,
 * &lang=fil for Filipino. Made-up numbers.
 */
export default function PayRoutePreview() {
   const [params] = useSearchParams();
   const [done, setDone] = useState(false);
   if (done) return <p className="p-8 text-center text-lg font-bold">Done: the loan form opens here.</p>;
   return (
      <PayRouteStep
         onDone={() => setDone(true)}
         preview={{
            state: { show: true, net: 18000, days: [30] },
            from: params.get('from'),
            lang: params.get('lang') === 'fil' ? 'fil' : 'en'
         }}
      />
   );
}

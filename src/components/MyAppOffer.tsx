import type { ReactNode } from 'react';

import { type CashoutApp, myAppName, type RepayApp } from '@/lib/myApp';
import { GoldButton } from '@/views/indonesia/ui';

/** Their app's own row, one gold button to go on with it, and a quiet way to the full list. */
export default function MyAppOffer({
   app,
   onContinue,
   onOther,
   otherClassName,
   children
}: {
   app: RepayApp | CashoutApp;
   onContinue: () => void;
   onOther: () => void;
   /** The screen's own quiet text button. */
   otherClassName: string;
   children: ReactNode;
}) {
   return (
      <>
         {children}
         <GoldButton onClick={onContinue}>{`Continue with ${myAppName(app)}`}</GoldButton>
         <button type="button" onClick={onOther} className={otherClassName}>
            Use another app
         </button>
      </>
   );
}

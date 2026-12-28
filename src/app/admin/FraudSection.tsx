'use client';

import FraudAlertQueue from '@/app/admin/FraudAlertQueue';
import MuleRiskSection from '@/app/admin/MuleRiskSection';
import { PageIcon } from '@/app/admin/PageIcon';
import SelfLendingSection from '@/app/admin/SelfLendingSection';

// Admin → Fraud alerts: the daily scan's alerts to review first, then accounts that may be lending to
// themselves, then the borrowers whose money moves like a mule's.

export default function FraudSection() {
   return (
      <section className="space-y-10">
         <div>
            <h2 className="break-words text-2xl font-black sm:text-3xl">
               <PageIcon tab="self-lending" />
               Fraud alerts
            </h2>
            <p className="mt-1.5 max-w-3xl text-base text-[#a89bb8]">
               What the daily scan found, one card per person or group. What you confirm or ignore feeds the risk check on their page.
            </p>
         </div>
         <FraudAlertQueue />
         <SelfLendingSection />
         <MuleRiskSection />
      </section>
   );
}

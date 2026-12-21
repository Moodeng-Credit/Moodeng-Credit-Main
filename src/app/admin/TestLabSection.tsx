'use client';

import OpenfortFundingTest from '@/app/admin/OpenfortFundingTest';
import StatementReaderTestCard from '@/app/admin/StatementReaderTestCard';

// Admin → More → Test lab: a place to try things for real before people do. Tools: the statement
// photo reader test and an Openfort deposit test. (The Stableyard cards were removed on 2026-12-11
// with the rest of Stableyard; the old Semaphore SMS tools on 2026-10-20.)

const cardClass = 'space-y-3 rounded-2xl border border-[#2a1453] bg-[#1c0a3a] p-4 sm:p-5';

export default function TestLabSection() {
   return (
      <div className="space-y-6">
         <StatementReaderTestCard />
         <div className={cardClass}>
            <p className="text-base font-bold text-white">Openfort deposit (test)</p>
            <p className="text-sm text-[#a89bb8]">
               Not shown to borrowers. Openfort gives one address per network. Money sent there should arrive in YOUR Moodeng wallet as USDC
               on Base. Uses real money: try a few dollars.
            </p>
            <div className="rounded-2xl bg-[#f5f4fa] p-3">
               <OpenfortFundingTest />
            </div>
         </div>
      </div>
   );
}

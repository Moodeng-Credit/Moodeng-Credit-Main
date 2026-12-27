import { useCallback, useEffect, useState } from 'react';

import { useNavigate } from 'react-router-dom';

import Loading from '@/components/Loading';

import { openMyPapers } from '@/lib/nextStepApi';
import { CONNECT_HIPPOS, ConnectHero, PrimaryButton } from '@/views/dashboard/components/connectKit';

/**
 * moodeng.app/papers: where "Send them" on the Home card goes when our team can't decide yet because papers are missing.
 * It opens the one link that asks for all of them (/proof/TOKEN), after signing in when needed. Nothing is missing any
 * more: their dashboard. The address says nothing about anyone.
 */
export default function MyPapersPage() {
   const navigate = useNavigate();
   const [failed, setFailed] = useState(false);
   const open = useCallback(async () => {
      setFailed(false);
      const token = await openMyPapers();
      if (token === undefined) return setFailed(true);
      navigate(token ? `/proof/${token}` : '/dashboard', { replace: true });
   }, [navigate]);
   useEffect(() => void open(), [open]);

   if (!failed) return <Loading />;
   return (
      <div className="min-h-screen bg-dv2-page px-4 py-10" data-testid="papers-failed">
         <div className="mx-auto flex max-w-[440px] flex-col gap-4 rounded-[20px] bg-white px-5 py-5 dark:bg-dv2-card" role="alert">
            <ConnectHero image={CONNECT_HIPPOS.missed} subtitle="Check your connection and try again." title="This page did not open" />
            <PrimaryButton onClick={() => void open()}>Try again</PrimaryButton>
         </div>
      </div>
   );
}

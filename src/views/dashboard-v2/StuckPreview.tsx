import { useEffect } from 'react';

import { useSearchParams } from 'react-router-dom';

// The guard on the real admin pages loads this one.
import '@/app/admin/adminFigmaLook.css';
import { applyAdminLook } from '@/app/admin/adminLook';
import AfterCallPreview from '@/app/admin/calls/AfterCallPreview';
import ClosePreview from '@/app/admin/close/ClosePreview';
import { STUCK_FIXTURES, STUCK_NOW, STUCK_PATHS } from '@/app/admin/stuck/stuckFixtures';
import StuckLine from '@/app/admin/stuck/StuckLine';
import type { Checklist } from '@/app/admin/stuck/stuckModel';
import StuckPeopleSection from '@/app/admin/stuck/StuckPeopleSection';

// Made-up people: one waits for our yes or no, one for papers.
const ANA: Checklist = {
   answer: 'us',
   line: '',
   lines: [
      { key: 'id', label: 'ID', state: 'later', text: 'checked on the loan form' },
      { key: 'job', label: 'Job', state: 'done', text: 'on their payslip' },
      { key: 'pay', label: 'Pay', state: 'done', text: 'payslips for the whole month: here' },
      { key: 'history', label: 'Money history', state: 'done', text: 'here' },
      {
         key: 'betting',
         label: 'Betting',
         state: 'person',
         text: 'betting seen in what they sent',
         warn: ['betting seen in what they sent']
      },
      { key: 'loans', label: 'Other loans', state: 'done', text: 'none seen' },
      { key: 'bills', label: 'Bills', state: 'none', text: 'no bill asked for yet' }
   ],
   betting: [{ src: 'statement', at: '2026-12-22T05:00:00Z', php: 680, open: false, names: ['Made-up Bingo'] }],
   decided: null
};
const FAYE: Checklist = {
   answer: 'them',
   line: '',
   lines: [
      { key: 'id', label: 'ID', state: 'done', text: 'checked' },
      { key: 'job', label: 'Job', state: 'later', text: 'only what they told us, their pay papers will show it' },
      { key: 'pay', label: 'Pay', state: 'missing', text: 'payslips for the whole month: not here yet' },
      { key: 'history', label: 'Money history', state: 'done', text: 'here' },
      { key: 'betting', label: 'Betting', state: 'done', text: 'none seen' },
      { key: 'loans', label: 'Other loans', state: 'seen', text: 'borrowing to repay other loans (a person has said yes since)' },
      { key: 'bills', label: 'Bills', state: 'missing', text: 'electric bill: not here yet' }
   ],
   betting: [],
   decided: { what: 'call', by: 'Rosa', at: '2026-12-08T05:00:00Z' }
};

/**
 * Dev only: Approvals → Stuck people with made-up people, no account and no calls.
 * ?state=rows (default) | empty | off (the database does not have the list yet) | person (the person
 * page's line) | nodots (the dots could not be read) | close, close-loading, close-empty, close-failed, close-old (the last
 * check failed, the list from before stays): the new "Who is close to a loan" box, &ai=our AI for the other name. The page's own links work here too: &list=them | system | us,
 * &step=payslip, &person=u-bea. &claude=1: as an admin with Claude on the computer. after, after-empty: Calls, After the call.
 */
export default function StuckPreview() {
   const [params] = useSearchParams();
   useEffect(() => applyAdminLook(), []);
   const state = params.get('state');
   const claude = params.get('claude') ? '/made/up' : undefined;
   const preview = { facts: STUCK_FIXTURES, now: STUCK_NOW, paths: STUCK_PATHS, claude };
   if (state?.startsWith('close')) return <ClosePreview aiName={params.get('ai') ?? 'our AI'} state={state} />;
   if (state?.startsWith('after')) return <AfterCallPreview empty={state === 'after-empty'} />;
   return (
      <main className="min-h-screen bg-[#120429] px-4 py-6 text-white">
         {state === 'person' ? (
            <div className="mx-auto max-w-5xl space-y-4">
               <section className="rounded-2xl border border-[#2a1453] bg-[#1a0838] p-5">
                  <h1 className="break-words text-2xl font-bold text-white">Ana Reyes</h1>
                  <p className="mt-0.5 text-sm text-[#a89bb8]">@borrower-a, joined Dec 21, PH</p>
                  <StuckLine preview={{ ...preview, checklist: ANA, path: STUCK_PATHS['u-ana'] }} userId="u-ana" />
               </section>
               <section className="rounded-2xl border border-[#2a1453] bg-[#1a0838] p-5">
                  <h1 className="break-words text-2xl font-bold text-white">Faye Villanueva</h1>
                  <p className="mt-0.5 text-sm text-[#a89bb8]">@borrower-f, joined Nov 20, PH</p>
                  <StuckLine preview={{ ...preview, checklist: FAYE, path: STUCK_PATHS['u-faye'] }} userId="u-faye" />
               </section>
            </div>
         ) : (
            <StuckPeopleSection
               preview={{
                  facts: state === 'off' ? null : state === 'empty' ? [] : STUCK_FIXTURES,
                  now: STUCK_NOW,
                  paths: state === 'nodots' ? null : state === 'first' ? {} : STUCK_PATHS,
                  // The list is here, the dots are still on their way.
                  waiting: state === 'first' ? STUCK_FIXTURES.map((f) => f.user_id) : undefined,
                  claude
               }}
            />
         )}
      </main>
   );
}

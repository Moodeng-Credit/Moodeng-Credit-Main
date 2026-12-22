import { useCallback, useMemo, useRef, useState } from 'react';

import CompanyApp from '@/components/agency/CompanyApp';
import { useRecordPageHead } from '@/components/creditRecord/useRecordPageHead';

import type { CompanyActions, CompanyPage, LateReply, LimitReply, RowReply, SentReply, StaffReply } from '@/lib/agency/company';
import { applyDemo, type DemoAction, demoPage } from '@/lib/agency/demo';
import { manilaToday } from '@/lib/creditRecord';

// The public demo of the company page: moodeng.app/company/demo. A made-up company with made-up staff and
// amounts (lib/agency/demo.ts). It asks the server nothing and saves nothing: every tap changes a copy in
// memory, and "Start again" or a reload puts it back. Same screen, same rules as the real page.

const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export default function CompanyDemoPage({ today, startAt }: { today?: string; startAt?: 'staff' | 'lists' | 'activity' }) {
   const [round, setRound] = useState(0);
   const [page, setPage] = useState<CompanyPage>(() => demoPage(today ?? manilaToday()));
   const latest = useRef(page);
   useRecordPageHead('Company page demo | Moodeng Credit', { typefaces: false });

   const tap = useCallback(async (action: DemoAction) => {
      await pause(260);
      const out = applyDemo(latest.current, action, new Date().toISOString());
      latest.current = out.page;
      setPage(out.page);
      return out.reply;
   }, []);

   const actions = useMemo<CompanyActions>(
      () => ({
         confirmStaff: async (key, paydayDays) => (await tap({ type: 'confirm', key, paydayDays })) as StaffReply,
         notWithUs: async (key) => (await tap({ type: 'not_with_us', key })) as StaffReply,
         staffLeft: async (key) => (await tap({ type: 'left', key })) as StaffReply,
         setRow: async (key, take, reason) => (await tap({ type: 'row', key, take, reason })) as RowReply,
         payLate: async (listKey, newDay) => (await tap({ type: 'late', listKey, newDay })) as LateReply,
         markSent: async (listKey, sentOn, total, reference) =>
            (await tap({ type: 'sent', listKey, sentOn, total, reference })) as SentReply,
         setLimit: async (limit) => (await tap({ type: 'limit', limit })) as LimitReply
      }),
      [tap]
   );

   const restart = () => {
      const fresh = demoPage(today ?? manilaToday());
      latest.current = fresh;
      setPage(fresh);
      setRound((n) => n + 1);
   };

   return <CompanyApp actions={actions} demo={{ onRestart: restart }} key={round} page={page} startAt={startAt} />;
}

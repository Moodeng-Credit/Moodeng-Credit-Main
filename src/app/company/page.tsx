import { useEffect, useMemo, useState } from 'react';

import { useQuery, useQueryClient } from '@tanstack/react-query';

import CompanyApp, { CompanyShell } from '@/components/agency/CompanyApp';
import { useRecordPageHead } from '@/components/creditRecord/useRecordPageHead';

import {
   COMPANY_COPY,
   COMPANY_PAGE_QUERY_KEY,
   companyActions,
   type CompanyPage as CompanyPageData,
   fetchCompanyPage,
   isLinkSecret
} from '@/lib/agency/company';
import { onCompanyLink, readCompanyLink } from '@/lib/agency/link';

// A company's own page: moodeng.app/company#SECRET (the secret never reaches the address bar's history or
// analytics: see lib/agency/link.ts). No sign-in, no menu. It shows only what public.agency_page() returns.
// An unknown, expired or turned-off link, and the switch being off, all look the same: "This link is not open."
// Nothing on this page is recorded: ph-no-capture + data-clarity-mask on the root, and the calls' bodies are
// redacted in lib/analytics/replayMasking.ts.

function Closed() {
   return (
      <CompanyShell>
         <div className="cx-shell-card">
            <b>{COMPANY_COPY.closedTitle}</b>
            <p>{COMPANY_COPY.closedBody}</p>
            <a href="/companies">{COMPANY_COPY.whatIs}</a>
         </div>
      </CompanyShell>
   );
}

export default function CompanyPage({ preview }: { preview?: CompanyPageData | null }) {
   const isPreview = preview !== undefined;
   const [secret, setSecret] = useState(() => (isPreview ? null : readCompanyLink()));
   const queryClient = useQueryClient();
   // A link pasted into this tab while the page is open: read it and load its page.
   useEffect(() => {
      if (isPreview) return undefined;
      return onCompanyLink(() => {
         setSecret(readCompanyLink());
         void queryClient.invalidateQueries({ queryKey: COMPANY_PAGE_QUERY_KEY });
      });
   }, [isPreview, queryClient]);
   const canRead = !isPreview && isLinkSecret(secret);
   const { data, isPending, isError, refetch, isFetching } = useQuery({
      // The secret is not part of the key: one tab holds one link, and keys can end up in tools and logs.
      queryKey: COMPANY_PAGE_QUERY_KEY,
      queryFn: () => fetchCompanyPage(readCompanyLink()),
      enabled: canRead,
      staleTime: 30_000,
      refetchInterval: 120_000,
      refetchOnWindowFocus: true,
      retry: 1
   });
   const actions = useMemo(() => (canRead ? companyActions(secret) : null), [canRead, secret]);
   useRecordPageHead('Your company page | Moodeng Credit', { typefaces: false });

   if (canRead && isPending) {
      return (
         <CompanyShell>
            <div aria-busy="true" className="cx-shell-card cx-wait" />
         </CompanyShell>
      );
   }
   if (canRead && isError && !data) {
      return (
         <CompanyShell>
            <div className="cx-shell-card">
               <b>{COMPANY_COPY.failed}</b>
               <button className="cx-btn cx-btn--go" disabled={isFetching} onClick={() => refetch()} type="button">
                  {COMPANY_COPY.tryAgain}
               </button>
            </div>
         </CompanyShell>
      );
   }

   const page = isPreview ? preview : (data ?? null);
   if (!page || (!isPreview && !actions)) return <Closed />;

   return (
      <div className="ph-no-capture" data-clarity-mask="true">
         <CompanyApp actions={actions ?? PREVIEW_ACTIONS} onChanged={isPreview ? undefined : () => refetch()} page={page} />
      </div>
   );
}

/** Preview screens change nothing. */
const PREVIEW_ACTIONS = {
   confirmStaff: async () => 'closed' as const,
   notWithUs: async () => 'closed' as const,
   setLimit: async () => 'closed' as const,
   staffLeft: async () => 'closed' as const,
   setRow: async () => 'closed' as const,
   payLate: async () => ({ status: 'closed' as const }),
   markSent: async () => ({ status: 'closed' as const })
};

import { Navigate, useParams, useSearchParams } from 'react-router-dom';

import ProofRequestPage, { type ProofPagePreview } from '@/app/proof/page';
import {
   PROOF_PAGE_AGENT_SAMPLE,
   PROOF_PAGE_ASKED_AGAIN_SAMPLE,
   PROOF_PAGE_BETTING_SAMPLE,
   PROOF_PAGE_LINK_LOCKED_SAMPLE,
   PROOF_PAGE_LOCKED_SAMPLE,
   PROOF_PAGE_LOCKED_SENT_SAMPLE,
   PROOF_PAGE_PAPERS_READY_SAMPLE,
   PROOF_PAGE_PAPERS_SAMPLE,
   PROOF_PAGE_PROMISE_SAMPLE,
   PROOF_PAGE_QUESTIONS_SAMPLE,
   PROOF_PAGE_SAMPLE,
   PROOF_PAGE_SENDING_SAMPLE,
   PROOF_PAGE_SENT_MORE_CLOSED_SAMPLE,
   PROOF_PAGE_SENT_MORE_SAMPLE,
   PROOF_PAGE_SENT_OK_SAMPLE,
   PROOF_PAGE_SENT_READING_SAMPLE,
   PROOF_PAGE_SENT_SAMPLE,
   PROOF_PAGE_TWO_MONTHS_SAMPLE,
   PROOF_PAGE_WEB_PAY_SAMPLE
} from '@/app/proof/sample';
import { useBadPhone } from '@/views/dashboard-v2/badPhone';
import { doorPapers, doorRow } from '@/views/dashboard-v2/doorStates';

const SAMPLES: Record<string, ProofPagePreview> = {
   agent: PROOF_PAGE_AGENT_SAMPLE,
   'asked-again': PROOF_PAGE_ASKED_AGAIN_SAMPLE,
   betting: PROOF_PAGE_BETTING_SAMPLE,
   'link-locked': PROOF_PAGE_LINK_LOCKED_SAMPLE,
   locked: PROOF_PAGE_LOCKED_SAMPLE,
   'locked-sent': PROOF_PAGE_LOCKED_SENT_SAMPLE,
   papers: PROOF_PAGE_PAPERS_SAMPLE,
   'papers-ready': PROOF_PAGE_PAPERS_READY_SAMPLE,
   promise: PROOF_PAGE_PROMISE_SAMPLE,
   questions: PROOF_PAGE_QUESTIONS_SAMPLE,
   sending: PROOF_PAGE_SENDING_SAMPLE,
   sent: PROOF_PAGE_SENT_SAMPLE,
   'sent-more': PROOF_PAGE_SENT_MORE_SAMPLE,
   'sent-more-closed': PROOF_PAGE_SENT_MORE_CLOSED_SAMPLE,
   'sent-ok': PROOF_PAGE_SENT_OK_SAMPLE,
   'sent-reading': PROOF_PAGE_SENT_READING_SAMPLE,
   'two-months': PROOF_PAGE_TWO_MONTHS_SAMPLE,
   'web-pay': PROOF_PAGE_WEB_PAY_SAMPLE
};

/** /proof-preview and /proof-preview/<name> (design check only): its own file, so the samples reach no borrower. */
export default function ProofPreview() {
   const { name } = useParams();
   const [params] = useSearchParams();
   useBadPhone();
   // ?row=<name> (doorStates.ts): signed in, and that paper was not enough.
   const row = doorRow(params.get('row'));
   const sent = name?.startsWith('sent-') ? SAMPLES[name] : undefined;
   // On a sent link the row stands next to the others. ?plain = as the page looks when the server has no word for the papers.
   if (sent)
      return (
         <ProofRequestPage
            preview={{
               ...sent,
               papers: row ? doorPapers(params.get('row')) : undefined,
               request: { ...sent.request!, rows: params.has('plain') ? undefined : sent.request!.rows }
            }}
         />
      );
   if (row)
      return (
         <ProofRequestPage
            preview={{
               ...PROOF_PAGE_TWO_MONTHS_SAMPLE,
               papers: doorPapers(params.get('row')),
               request: {
                  ...PROOF_PAGE_TWO_MONTHS_SAMPLE.request!,
                  items: [{ id: row.id, kind: 'proof', label: row.label, hint: row.hint }]
               }
            }}
         />
      );
   const sample = name ? SAMPLES[name] : PROOF_PAGE_SAMPLE;
   return sample ? <ProofRequestPage preview={sample} /> : <Navigate to="/" replace />;
}

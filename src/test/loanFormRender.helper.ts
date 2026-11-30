// Renders a LoanRequestModal with every outside dependency stood in (no network, no store), for the
// "all switches off = staging's markup" fixture (loanFormOrder.test.ts). Made-up borrower.
import { type ComponentType, createElement, createRef } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';

const answer = { data: null, error: null };
const chain: Record<string, unknown> = {};
for (const k of ['select', 'eq', 'neq', 'is', 'in', 'gte', 'lte', 'order', 'limit', 'not', 'or', 'match']) chain[k] = () => chain;
chain.maybeSingle = async () => answer;
chain.single = async () => answer;
chain.then = (r: (v: unknown) => unknown) => Promise.resolve(answer).then(r);

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async () => answer,
      from: () => chain,
      functions: { invoke: async () => answer },
      auth: {
         getSession: async () => ({ data: { session: null } }),
         onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      },
      storage: { from: () => ({ upload: async () => answer }) }
   }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('react-redux', () => ({ useDispatch: () => () => undefined, useSelector: () => undefined }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: () => undefined }) }));
vi.mock('@/components/verification/VerifyYourselfModal', () => ({
   useVerifyYourself: () => ({ open: () => undefined, modal: null }),
   default: () => null
}));
vi.mock('@/hooks/useVerificationJourney', () => ({ useVerificationJourney: () => ({ onboarding: false, stage: 'done' }) }));
vi.mock('posthog-js', () => ({ default: { capture: () => undefined } }));

export const BORROWER = {
   id: '00000000-0000-0000-0000-00000000a001',
   createdAt: '2026-11-01T00:00:00Z',
   cs: 20,
   name: 'Sample Borrower',
   email: 'sample@example.com',
   is_world_id: 'ACTIVE',
   is_didit: 'ACTIVE',
   loan_access_status: 'approved'
};

export const renderLoanForm = (Modal: ComponentType<Record<string, unknown>>, extra: Record<string, unknown> = {}) => {
   const noop = () => undefined;
   const props = {
      clickOutsideRef: createRef(),
      isOpen: true,
      onClose: noop,
      showVerify: false,
      user: BORROWER,
      loanAmount: '20',
      setLoanAmount: noop,
      totalRepaymentAmount: '22',
      setTotalRepaymentAmount: noop,
      reason: 'School supplies for my kids',
      setReason: noop,
      days: '30',
      today: '2026-12-10',
      handleDays: noop,
      handleSubmit: noop,
      isSubmitting: false,
      availableCreditLimit: 20,
      requireBorrowerContextStep: false,
      startOnReferralStep: false,
      ...extra
   };
   const client = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
   return renderToStaticMarkup(
      createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(Modal, props)))
   );
};

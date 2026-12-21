// The Discord posts that wait for a decision (the pre-screening card, a proof of income) get the outcome written on
// them, whoever decided and wherever: a Telegram tap, the admin page or an automatic rule. Never throws.
import { stampDecisionCards } from './adminCards.ts';
import { short } from './teamCard.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

const when = (at?: string | null) => (at && Number.isFinite(Date.parse(at)) ? new Date(at) : new Date());

/** A good fit can still be overruled later, so its post stays remembered; a "not a fit" is the end. */
export const stampPreScreenPost = (svc: Svc, id: string, decision: 'good' | 'not_fit', by: string | null, at?: string | null, reason?: string | null) =>
   stampDecisionCards(
      svc,
      'prescreen',
      id,
      decision === 'good' ? '✅ GOOD FIT (pre-screening only, not approved to borrow yet)' : '❌ NOT A FIT',
      { by, at: when(at), detail: reason ? `Reason: ${short(reason, 200)}` : null, final: decision === 'not_fit' }
   );

/** Approved, declined, or asked to send it again. */
export const stampIncomePost = (svc: Svc, id: string, kind: 'approved' | 'declined' | 'resend', by: string | null, at?: string | null, reason?: string | null) =>
   stampDecisionCards(
      svc,
      'income_doc',
      id,
      kind === 'approved' ? '✅ PROOF OK (this alone doesn’t let them borrow)' : kind === 'declined' ? '❌ REJECTED' : '↩️ ASKED TO SEND IT AGAIN',
      { by, at: when(at), detail: reason ? `Reason: ${short(reason, 200)}` : null, final: kind !== 'resend' }
   );

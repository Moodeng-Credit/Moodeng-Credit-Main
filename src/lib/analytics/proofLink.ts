import posthog from 'posthog-js';

// What happens on moodeng.app/proof/<token>: until 2026-12-25 that page sent no event at all, so nobody could see where
// people stop. Which things were asked (our own short codes) and how many files, never a name, a file name, an amount,
// the words they type. PostHog adds the page's address by itself: secretAddress.ts takes the token out of it.
export type ProofLinkEvent =
   // The slide that sends: pushed over, tapped, let go early.
   | 'proof_send_slide'
   | 'proof_link_shown'
   | 'proof_link_pick'
   | 'proof_link_cant'
   | 'proof_link_not_ready'
   | 'proof_link_send'
   | 'proof_link_sent'
   | 'proof_link_more_opened'
   // After a send: how many papers are enough, need more, are being read, or they can't get; and a tap on "add" of one that needs more.
   | 'proof_rows_seen'
   | 'proof_row_more_tap'
   | 'proof_link_failed';

const KNOWN_Q = new Set(['q_job', 'q_payday', 'q_abroad', 'q_company', 'q_contact']);

/** Our own code for a thing asked ("wallet", "papers_electric"). One the team typed by hand has a random id: "custom". Pure. */
export const askedCode = (id: string): string => (/^[pq]_[a-z0-9]{1,6}$/.test(id) && !KNOWN_Q.has(id) ? 'custom' : id.slice(0, 40));

export const trackProofLink = (event: ProofLinkEvent, props: Record<string, unknown> = {}) => {
   try {
      posthog.capture(event, { place: 'proof_link', ...props });
   } catch {
      // Analytics unavailable: the page still works.
   }
};

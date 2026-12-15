// Session replay records what borrowers type (loan reasons, bios, contacts) so the team can see
// exactly where and why a form stops people. Credentials are the exception: passwords, one-time
// codes, card fields, and anything a component marks with data-ph-mask="true" / .ph-mask stay
// masked. Rendered secrets (the Instant Wallet private key) are blocked outright with the
// `ph-no-capture` class instead, since they are text, not inputs.
export const isSensitiveReplayInput = (element?: HTMLElement | null): boolean => {
   // No element to inspect: mask rather than guess.
   if (!element) return true;
   if ((element as HTMLInputElement).type === 'password') return true;
   const autocomplete = (element.getAttribute('autocomplete') ?? '').toLowerCase();
   if (autocomplete.includes('password') || autocomplete.includes('one-time-code') || autocomplete.startsWith('cc-')) return true;
   return Boolean(element.closest('[data-ph-mask="true"], .ph-mask'));
};

// "Someone is sick" answers (@/lib/sickReason): the borrower is told only the team sees them, so the calls that carry
// them never put a body in a recording. The card itself is blocked with `ph-no-capture` + data-clarity-mask.
export const isHealthAnswerUrl = (url: string): boolean =>
   /\/rest\/v1\/rpc\/(save_loan_sick_answers|admin_loan_sick_answers|admin_borrower_tier_panel)\b/.test(url);

// Surprise video questions (@/lib/videoQuestions): the question, a typed answer, what the paper says and the links to the
// clips. Only the team sees them, so their calls never put a body in a recording either.
export const isVideoAnswerUrl = (url: string): boolean =>
   /\/functions\/v1\/check-loan-input\b|\/rest\/v1\/rpc\/admin_video_answers\b|\/storage\/v1\/object\/(?:upload\/)?sign\/video-answers\//.test(url);

// "How do you get paid?" (@/lib/payRoute): the bank, the amount and the employer's or a family member's name. The card is
// blocked with `ph-no-capture` too; these are the calls that carry the answer. my_papers names their bank.
// A `users` row carries it as well: `pay_route` is one of the keys main.tsx blanks in every body.
export const isPayAnswerUrl = (url: string): boolean =>
   /\/rest\/v1\/rpc\/(save_pay_route|pay_route_state|my_papers|admin_user_dossier)\b/.test(url);

export const maskReplayInput = (text: string, element?: HTMLElement | null): string =>
   isSensitiveReplayInput(element) ? '*'.repeat(text.length) : text;

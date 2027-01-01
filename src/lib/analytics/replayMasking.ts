import { withoutKeys } from '@/lib/analytics/secretAddress';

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
   /\/functions\/v1\/check-loan-input\b|\/rest\/v1\/rpc\/admin_video_answers\b|\/storage\/v1\/object\/(?:upload\/)?sign\/video-answers\//.test(
      url
   );

// "How do you get paid?" (@/lib/payRoute): the bank, the amount and the employer's or a family member's name. The card is
// blocked with `ph-no-capture` too; these are the calls that carry the answer. my_papers names their bank.
// The notes they write next to a paper (save_paper_note), and why they can't get one (say_cant_get_paper, say_other_proof,
// say_no_electric_bill), are for the team only, so they go with them.
// A `users` row carries it as well: `pay_route` is one of the keys redactBody blanks.
// The "How do we reach you?" card (@/lib/reach) goes with them: its calls carry their phone number, and `reach` / `reach_at`
// travel with every `users` row. So does "Can't pay on time?" (@/lib/reminderAnswers): the number we would call, and why.
// And the team's "Call today" page (@/lib/callQueue): names, numbers and the call notes (p_note), also on the helper's Calls tab.
// Claude's answers (admin_claude_reads) hold names, pay and what their papers show; admin_claude_line names who waits for the batch.
// admin_claude_skill is the text of the rules Claude follows, for the team only.
// Whose betting it is (bet_whose) carries what they told us about their family, word for word.
// The line of dots and the update to a stuck person (@/app/admin/stuck): who misses which paper, and the message itself.
// "Who is close to a loan" on Home (@/app/admin/close): names, jobs, what is missing, and the questions we ask our AI about them.
// Admin → Collect saves what was said on a call in the team's log (admin_audit_logs), so that table goes with them.
// What people wrote on Messenger about paying back (admin_chat_promises) is in their own words.
// The second contact number typed at the end of a loan request (@/lib/secondContact): save_my_second_contact, and `second_contact_number`
// with every `users` row.
// admin_web_pay_papers carries whole money histories (@/app/admin/user/webPayApi).
// The extension contract (@/lib/reminderAnswers) carries what they owe, and the full name they sign with.
export const isPayAnswerUrl = (url: string): boolean =>
   /\/rest\/v1\/(?:admin_audit_logs|bet_whose)\b|\/functions\/v1\/(?:person-update|close-people)\b|\/rest\/v1\/rpc\/(admin_people_paths|admin_people_standing|admin_stuck_now|admin_stuck_page|admin_stuck_people|admin_stuck_person|admin_stuck_saved|save_pay_route|pay_route_state|save_reach|reach_state|admin_user_reach|reminder_answer_state|answer_reminder|my_extension_contract|sign_my_extension|my_papers|my_papers_for|my_sent_papers|say_cant_get_paper|say_other_proof|say_no_electric_bill|save_paper_note|my_paper_notes|admin_paper_notes|admin_user_dossier|call_queue_list|followup_call_list|call_queue_mark|call_queue_number_right|admin_team_notes|admin_team_note_add|admin_team_note_done|admin_open_team_notes|admin_team_note_remind|admin_claude_reads|admin_claude_line|admin_claude_skill|admin_judge_claude_read|admin_chat_promises|admin_web_pay_papers|save_my_second_contact)\b/.test(
      url
   );

export const maskReplayInput = (text: string, element?: HTMLElement | null): string =>
   isSensitiveReplayInput(element) ? '*'.repeat(text.length) : withoutKeys(text);

/**
 * The recorder asks maskReplayInput only for the kinds named here (seen on posthog-js 1.447.3, 2026-12-25: with password
 * alone, one-time codes and data-ph-mask boxes were recorded as typed). So every kind is named, and maskReplayInput decides.
 */
export const REPLAY_INPUT_KINDS = {
   color: true,
   date: true,
   'datetime-local': true,
   email: true,
   month: true,
   number: true,
   range: true,
   search: true,
   tel: true,
   text: true,
   time: true,
   url: true,
   week: true,
   textarea: true,
   select: true,
   password: true
};

/** The recorded page's own links (href, src, …) without the key in them. Styles and packed pictures pass untouched. */
export const maskReplayAttribute = (name: string, value: string): string =>
   name === 'style' || name === '_cssText' || name.startsWith('rr_') || value.startsWith('data:') ? value : withoutKeys(value);

// Headers that carry credentials — never let these into a replay.
const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'set-cookie', 'apikey', 'x-api-key', 'x-client-info', 'x-supabase-auth']);

// JSON body keys whose values are secrets/PII — redact wherever they appear. pay_route, pay_route_at and
// pay_route_check travel with every `users` row.
const SENSITIVE_BODY_KEY =
   /(password|token|secret|api[-_]?key|refresh_token|access_token|otp|code|private[-_]?key|seed|mnemonic|ssn|email|phone|pay_route|second_contact|\breach)/i;

// URL fragments for endpoints whose bodies are all-credential — drop the body wholesale.
const CREDENTIAL_URL = /\/auth\/v1\/(token|signup|verify|recover|otp|user)|\/functions\/v1\/(withdraw|repay|lend|fund)/i;

// Proof link, send link and interview: these calls carry its key, or the folder that holds it, under names that say nothing
// (p_files[].path, the storage reply's Key, a bare text). Their bodies stay out whole.
const LINK_KEY_URL =
   /\/rpc\/(submit_proof_request|add_proof_files|add_more_proof|answer_proof_question|my_send_link|get_send_link|submit_send_link|pre_screening_[a-z_]+)\b|\/storage\/v1\/(?:object|upload)\/[^?]*(proof-requests|pre-screenings|\/link-)/i;
// And a key anywhere else in a body: 24 to 64 letters a-f and digits in one piece. Ids have dashes, wallets start with 0x.
const BARE_KEY = /(^|[^0-9A-Za-z])[0-9a-f]{24,64}(?![0-9A-Za-z])/g;
const cleanText = (text: string): string => withoutKeys(text).replace(BARE_KEY, '$1[link]');

export const redactHeaders = (headers?: Record<string, string>) => {
   if (!headers) return headers;
   const out: Record<string, string> = {};
   for (const [key, value] of Object.entries(headers)) {
      out[key] = SENSITIVE_HEADERS.has(key.toLowerCase()) ? '[redacted]' : value;
   }
   return out;
};

// The team helper's follow-up board and contact log: other borrowers' names, numbers, what they owe and notes.
// Also her contract and the name she signs it with. And /recruit: the pages of people who did not ask to be on a list.
const FOLLOW_UP_URL =
   /\/rpc\/(my_followup_board|admin_followup_board|log_followup_contact|save_followup_result|sign_followup_contract|team_followup_updates|followup_mahjid_list|followup_mahjid_save|my_recruit_board|admin_recruit_board|recruit_[a-z_]+|sign_recruiter_contract)\b/i;

// The agency flow (@/lib/agency): the company page's calls carry the private link's secret (p_token) and come
// back with staff names and amounts; the worker's calls carry her staff code and the words she agreed to; the
// team's board carries all of it, and a new link's secret. None of it may sit in a recording.
const AGENCY_URL = /\/rpc\/(agency_[a-z_]+|my_agency|admin_agency_[a-z_]+)\b/i;

export const redactBody = (body: unknown, url: string): unknown => {
   if (body == null) return body;
   if (FOLLOW_UP_URL.test(url) || AGENCY_URL.test(url)) return '[redacted body]';
   if (LINK_KEY_URL.test(url)) return '[redacted body]';
   if (CREDENTIAL_URL.test(url) || isHealthAnswerUrl(url) || isVideoAnswerUrl(url) || isPayAnswerUrl(url)) return '[redacted body]';
   if (typeof body !== 'string') return body;
   try {
      const parsed = JSON.parse(body);
      const walk = (node: unknown): unknown => {
         if (Array.isArray(node)) return node.map(walk);
         if (node && typeof node === 'object') {
            const obj: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
               obj[cleanText(k)] = SENSITIVE_BODY_KEY.test(k) ? '[redacted]' : walk(v);
            }
            return obj;
         }
         return typeof node === 'string' ? cleanText(node) : node;
      };
      return JSON.stringify(walk(parsed));
   } catch {
      // Not JSON — if it smells like a credential payload, drop it rather than leak it.
      return SENSITIVE_BODY_KEY.test(body) ? '[redacted body]' : cleanText(body);
   }
};
